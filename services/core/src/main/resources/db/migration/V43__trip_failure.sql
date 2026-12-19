-- The shipment remains debited and physically in custody until a separate recovery.
ALTER TABLE transport_trip DROP CONSTRAINT transport_trip_state_check,DROP CONSTRAINT dispatch_time,
 ADD CONSTRAINT transport_trip_state_check CHECK(state IN ('PLANNED','CANCELLED','APPROVED','DISPATCHED','IN_TRANSIT','COMPLETED','FAILED')),
 ADD CONSTRAINT dispatch_time CHECK((state IN ('DISPATCHED','IN_TRANSIT','COMPLETED','FAILED'))=(dispatched_at IS NOT NULL)
 AND (dispatched_at IS NULL OR (starts_at<=dispatched_at AND dispatched_at<ends_at)));
ALTER TABLE trip_stop DROP CONSTRAINT trip_stop_state_check,
 ADD CONSTRAINT trip_stop_state_check CHECK(state IN ('PENDING','ARRIVED','SERVICING','FAILED','DELIVERED','SKIPPED'));
CREATE TABLE trip_failure(
 tenant_id uuid,trip_id uuid,actor uuid NOT NULL,trip_version integer NOT NULL CHECK(trip_version>=5),
 reason varchar(200) NOT NULL CHECK(length(trim(reason))>0),skipped integer[] NOT NULL,
 retained uuid[] NOT NULL CHECK(cardinality(retained)>0),recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,trip_id), FOREIGN KEY(tenant_id,trip_id) REFERENCES transport_trip,
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
CREATE VIEW custody_hold AS
 SELECT t.tenant_id,t.id trip_id,t.vehicle_id,t.driver_id FROM transport_trip t WHERE t.state='FAILED';
CREATE INDEX trip_hold_vehicle ON transport_trip(tenant_id,vehicle_id) WHERE state='FAILED';
CREATE INDEX trip_hold_driver ON transport_trip(tenant_id,driver_id) WHERE state='FAILED';
GRANT SELECT,INSERT ON trip_failure TO atlas_app;
GRANT SELECT ON custody_hold TO atlas_app;

CREATE FUNCTION guard_trip_failure() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE t transport_trip%ROWTYPE;
BEGIN
 SELECT * INTO STRICT t FROM transport_trip WHERE tenant_id=NEW.tenant_id AND id=NEW.trip_id FOR UPDATE;
 PERFORM FROM fleet_resource WHERE tenant_id=t.tenant_id AND id IN (t.vehicle_id,t.driver_id) ORDER BY id FOR UPDATE;
 IF t.state<>'IN_TRANSIT' OR NEW.trip_version<>t.version+1
 OR NOT EXISTS(SELECT FROM membership m JOIN site_grant g USING(tenant_id,subject)
   WHERE m.tenant_id=t.tenant_id AND m.subject=NEW.actor AND m.enabled AND m.role IN ('ADMIN','TRANSPORT') AND g.site_id=t.site_id)
 OR NOT EXISTS(SELECT FROM driver_report WHERE tenant_id=t.tenant_id AND trip_id=t.id AND kind='CUSTODY')
 OR EXISTS(SELECT FROM trip_stop WHERE tenant_id=t.tenant_id AND trip_id=t.id AND
    ((kind='PICKUP' AND state<>'DELIVERED') OR state IN ('ARRIVED','SERVICING','SKIPPED')))
 OR (NOT EXISTS(SELECT FROM open_incident WHERE tenant_id=t.tenant_id AND trip_id=t.id AND kind='BREAKDOWN')
   AND NOT EXISTS(SELECT FROM trip_stop WHERE tenant_id=t.tenant_id AND trip_id=t.id AND state='FAILED'))
 OR NEW.skipped IS DISTINCT FROM ARRAY(SELECT seq FROM trip_stop WHERE tenant_id=t.tenant_id AND trip_id=t.id
    AND kind='DROPOFF' AND state='PENDING' ORDER BY seq)
 OR NEW.retained IS DISTINCT FROM ARRAY(SELECT u.unit_id FROM transport_load_unit u WHERE u.tenant_id=t.tenant_id
    AND u.load_id=t.load_id AND u.released AND NOT EXISTS(SELECT FROM delivery_unit d
      WHERE d.tenant_id=u.tenant_id AND d.unit_id=u.unit_id) ORDER BY u.unit_id)
 THEN RAISE EXCEPTION 'failure requires evidence, authorization and exact custody' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_trip_failure BEFORE INSERT ON trip_failure FOR EACH ROW EXECUTE FUNCTION guard_trip_failure();

CREATE FUNCTION guard_skipped_stop() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF OLD.state<>'PENDING' OR NEW.kind<>'DROPOFF' OR NEW.state<>'SKIPPED'
 OR NOT EXISTS(SELECT FROM trip_failure f WHERE f.tenant_id=NEW.tenant_id AND f.trip_id=NEW.trip_id AND NEW.seq=ANY(f.skipped))
 THEN RAISE EXCEPTION 'unauthorized skipped stop' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_skipped_stop BEFORE UPDATE OF state ON trip_stop FOR EACH ROW
 WHEN (NEW.state='SKIPPED' OR OLD.state='SKIPPED') EXECUTE FUNCTION guard_skipped_stop();

DROP TRIGGER guard_trip ON transport_trip;
CREATE TRIGGER guard_trip BEFORE INSERT OR UPDATE ON transport_trip FOR EACH ROW
 WHEN(NEW.state NOT IN ('DISPATCHED','IN_TRANSIT','COMPLETED','FAILED')) EXECUTE FUNCTION guard_trip();
CREATE FUNCTION guard_custody() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF NEW.state='FAILED' THEN
  IF TG_OP<>'UPDATE' OR OLD.state<>'IN_TRANSIT' OR NEW.version<>OLD.version+1
   OR NEW.dispatched_at IS DISTINCT FROM OLD.dispatched_at
   OR NOT EXISTS(SELECT FROM trip_failure f WHERE f.tenant_id=NEW.tenant_id AND f.trip_id=NEW.id AND f.trip_version=NEW.version)
   OR EXISTS(SELECT FROM trip_stop WHERE tenant_id=NEW.tenant_id AND trip_id=NEW.id AND state NOT IN ('DELIVERED','SKIPPED','FAILED'))
  THEN RAISE EXCEPTION 'invalid terminal failure' USING ERRCODE='23514'; END IF;
 ELSIF NEW.state IN ('PLANNED','APPROVED','DISPATCHED') AND EXISTS(SELECT FROM custody_hold h
  WHERE h.tenant_id=NEW.tenant_id AND (h.vehicle_id=NEW.vehicle_id OR h.driver_id=NEW.driver_id))
 THEN RAISE EXCEPTION 'resource holding cargo' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_custody AFTER INSERT OR UPDATE ON transport_trip FOR EACH ROW EXECUTE FUNCTION guard_custody();

CREATE OR REPLACE VIEW telemetry_leg AS
 SELECT t.tenant_id,t.id trip_id,p.seq+1 leg,p.site_code origin,coalesce(n.site_code,s.code) destination,
 extract(epoch from (coalesce(n.arrival_at,t.ends_at)-p.ends_at))::int seconds,
 extract(epoch from (p.ends_at-t.starts_at))::int sequence_base,x.occurred_at departed_at,
 least((SELECT min(r.occurred_at) FROM open_incident r WHERE r.tenant_id=t.tenant_id AND r.trip_id=t.id AND r.kind='BREAKDOWN'),
 (SELECT f.recorded_at FROM trip_failure f WHERE f.tenant_id=t.tenant_id AND f.trip_id=t.id)) blocked_at
 FROM transport_trip t JOIN site s ON t.tenant_id=s.tenant_id AND t.site_id=s.id
 JOIN trip_stop p ON t.tenant_id=p.tenant_id AND t.id=p.trip_id
 LEFT JOIN trip_stop n ON t.tenant_id=n.tenant_id AND t.id=n.trip_id AND n.seq=p.seq+1
 JOIN trip_execution x ON t.tenant_id=x.tenant_id AND t.id=x.trip_id
 AND ((p.kind='PICKUP' AND x.action='DEPART') OR (p.kind='DROPOFF' AND x.seq=p.seq AND x.action='DELIVER'))
 JOIN domain_outbox q ON t.tenant_id=q.tenant_id AND t.id=q.aggregate_id AND x.trip_version=q.aggregate_version
 AND q.event_type IN ('TripDeparted','DeliveryCompleted')
 WHERE t.state IN ('IN_TRANSIT','COMPLETED','FAILED') AND p.state='DELIVERED' AND coalesce(n.arrival_at,t.ends_at)>p.ends_at;
