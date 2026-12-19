-- Preserve every driver's report. Only a reviewed repair at the origin can
-- release a mechanical hold, and never the dispatch itself.
CREATE TABLE incident_review(
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),report_id uuid NOT NULL,
 revision int NOT NULL CHECK(revision>0),actor uuid NOT NULL,
 decision text NOT NULL CHECK(decision IN ('PROPOSE','APPROVE','REJECT')),
 evidence varchar(60) NOT NULL CHECK(evidence ~ '^OS-[A-Z0-9-]{4,57}$'),
 reason varchar(200) NOT NULL CHECK(length(trim(reason))>0),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,report_id,revision),
 FOREIGN KEY(tenant_id,report_id) REFERENCES driver_report,
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
CREATE UNIQUE INDEX incident_clearance ON incident_review(tenant_id,report_id) WHERE decision='APPROVE';
CREATE UNIQUE INDEX repair_evidence ON incident_review(tenant_id,evidence) WHERE decision='APPROVE';
CREATE INDEX trip_incidents ON driver_report(tenant_id,occurred_at DESC,id) WHERE kind<>'CUSTODY';
CREATE VIEW open_incident AS
 SELECT r.* FROM driver_report r WHERE r.kind<>'CUSTODY' AND NOT EXISTS(
 SELECT FROM incident_review a WHERE a.tenant_id=r.tenant_id AND a.report_id=r.id AND a.decision='APPROVE');
GRANT SELECT,INSERT ON incident_review TO atlas_app;
GRANT SELECT ON open_incident TO atlas_app;

CREATE FUNCTION guard_incident_review() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE
 previous incident_review%ROWTYPE;
 vehicle uuid;
BEGIN
 SELECT t.vehicle_id INTO vehicle FROM driver_report r
 JOIN transport_trip t ON t.tenant_id=r.tenant_id AND t.id=r.trip_id
 JOIN membership m ON m.tenant_id=r.tenant_id AND m.subject=NEW.actor AND m.enabled AND m.role IN ('ADMIN','TRANSPORT')
 JOIN site s ON t.tenant_id=s.tenant_id AND t.site_id=s.id
 WHERE r.tenant_id=NEW.tenant_id AND r.id=NEW.report_id AND r.kind='BREAKDOWN'
 AND t.state='DISPATCHED' AND t.version=r.trip_version AND s.active
 AND NOT EXISTS(SELECT FROM trip_stop p WHERE p.tenant_id=t.tenant_id AND p.trip_id=t.id AND p.state<>'PENDING')
 FOR UPDATE OF t FOR SHARE OF s;
 IF NOT FOUND THEN RAISE EXCEPTION 'not an origin repair' USING ERRCODE='23514'; END IF;
 PERFORM FROM fleet_resource WHERE tenant_id=NEW.tenant_id AND id=vehicle FOR UPDATE;
 SELECT * INTO previous FROM incident_review WHERE tenant_id=NEW.tenant_id AND report_id=NEW.report_id
 ORDER BY revision DESC LIMIT 1;
 IF NEW.revision<>coalesce(previous.revision,0)+1 OR previous.decision='APPROVE'
 OR (NEW.decision='PROPOSE')<>(coalesce(previous.decision,'REJECT')='REJECT')
 OR (NEW.decision<>'PROPOSE' AND (NEW.actor=previous.actor OR NEW.evidence<>previous.evidence))
 OR (NEW.decision='APPROVE' AND EXISTS(SELECT FROM fleet_calendar c WHERE c.tenant_id=NEW.tenant_id
 AND c.resource_id=vehicle AND c.kind='MAINTENANCE' AND NOT c.cancelled
 AND c.starts_at<=clock_timestamp() AND c.ends_at>clock_timestamp()))
 THEN RAISE EXCEPTION 'invalid incident review' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_incident_review BEFORE INSERT ON incident_review FOR EACH ROW EXECUTE FUNCTION guard_incident_review();

-- V35 allowed a single failure over a vehicle's lifetime. Preserve uniqueness
-- for open incidents under the same trip and vehicle locks as dispatch.
CREATE INDEX breakdown_history ON driver_report(tenant_id,vehicle_id) WHERE kind='BREAKDOWN';
CREATE OR REPLACE FUNCTION guard_driver_report() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 PERFORM FROM transport_trip t JOIN fleet_resource r ON r.tenant_id=t.tenant_id AND r.id=t.driver_id AND r.kind='DRIVER'
 JOIN membership m ON m.tenant_id=t.tenant_id AND m.subject=NEW.actor AND m.enabled AND m.role='DRIVER'
 WHERE t.tenant_id=NEW.tenant_id AND t.id=NEW.trip_id AND (t.state='DISPATCHED' OR (t.state='IN_TRANSIT' AND NEW.kind<>'CUSTODY'))
 AND t.version=NEW.trip_version FOR UPDATE OF t;
 IF NOT FOUND THEN RAISE EXCEPTION 'trip not dispatched to driver' USING ERRCODE='23514'; END IF;
 IF NEW.kind='BREAKDOWN' THEN
 PERFORM FROM fleet_resource WHERE tenant_id=NEW.tenant_id AND id=NEW.vehicle_id FOR UPDATE;
 IF EXISTS(SELECT FROM open_incident WHERE tenant_id=NEW.tenant_id AND vehicle_id=NEW.vehicle_id AND kind='BREAKDOWN')
 THEN RAISE EXCEPTION 'mechanical hold already open' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
DROP INDEX failed_vehicle;

CREATE OR REPLACE FUNCTION block_failed_vehicle() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT FROM open_incident WHERE tenant_id=NEW.tenant_id AND vehicle_id=NEW.vehicle_id AND kind='BREAKDOWN')
 THEN RAISE EXCEPTION 'vehicle failure' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION guard_execution() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF TG_OP<>'UPDATE' OR OLD.state NOT IN ('DISPATCHED','IN_TRANSIT') OR NEW.version<>OLD.version+1
 OR NEW.dispatched_at IS DISTINCT FROM OLD.dispatched_at
 OR NOT EXISTS(SELECT FROM driver_report WHERE tenant_id=NEW.tenant_id AND trip_id=NEW.id AND kind='CUSTODY')
 OR EXISTS(SELECT FROM open_incident WHERE tenant_id=NEW.tenant_id AND vehicle_id=NEW.vehicle_id AND kind='BREAKDOWN')
 OR NOT EXISTS(SELECT FROM trip_execution e JOIN driver_account a ON a.tenant_id=e.tenant_id AND a.subject=e.actor
 JOIN membership m ON m.tenant_id=a.tenant_id AND m.subject=a.subject AND m.enabled AND m.role='DRIVER'
 WHERE e.tenant_id=NEW.tenant_id AND e.trip_id=NEW.id AND e.trip_version=NEW.version AND a.driver_id=NEW.driver_id
 AND (e.action='DEPART')=(OLD.state='DISPATCHED') AND (e.action='COMPLETE')=(NEW.state='COMPLETED'))
 OR EXISTS(SELECT FROM trip_stop WHERE tenant_id=NEW.tenant_id AND trip_id=NEW.id AND state<>'DELIVERED'
 AND (kind='PICKUP' OR NEW.state='COMPLETED'))
 OR (NEW.state='COMPLETED' AND EXISTS(SELECT FROM transport_load_unit u WHERE u.tenant_id=NEW.tenant_id
 AND u.load_id=NEW.load_id AND NOT EXISTS(SELECT FROM delivery_unit d WHERE d.tenant_id=u.tenant_id AND d.unit_id=u.unit_id)))
 THEN RAISE EXCEPTION 'invalid trip execution' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE VIEW cargo_ready AS
 SELECT l.tenant_id,l.site_id,l.id,l.version,r.id vehicle_id,r.width_mm,r.height_mm,r.depth_mm,r.payload_g,r.temperature
 FROM transport_load l JOIN site s ON s.tenant_id=l.tenant_id AND s.id=l.site_id AND s.active
 JOIN fleet_resource r ON r.tenant_id=l.tenant_id AND r.id=l.vehicle_id AND r.version=l.vehicle_version
 WHERE l.state='DRAFT' AND NOT EXISTS(SELECT FROM open_incident b
 WHERE b.tenant_id=l.tenant_id AND b.vehicle_id=l.vehicle_id AND b.kind='BREAKDOWN') AND EXISTS(
 SELECT FROM transport_load_unit u
 JOIN dock_visit v ON v.tenant_id=u.tenant_id AND v.id=u.visit_id
 JOIN dock_slot w ON w.tenant_id=v.tenant_id AND w.id=v.slot_id
 JOIN dock_check k ON k.tenant_id=u.tenant_id AND k.visit_id=u.visit_id AND k.unit_id=u.unit_id
 JOIN handling_unit h ON h.tenant_id=u.tenant_id AND h.id=u.unit_id
 LEFT JOIN dock_candidate c ON c.tenant_id=v.tenant_id AND c.order_id=v.order_id
 WHERE u.tenant_id=l.tenant_id AND u.load_id=l.id
 HAVING count(*) BETWEEN 1 AND 200 AND bool_and(NOT u.released AND v.state='READY' AND v.version=u.visit_version
 AND NOT w.cancelled AND w.ends_at>now() AND c.order_id IS NOT NULL AND c.valid_until>=w.ends_at
 AND k.verified_at IS NOT NULL AND h.state='SEALED' AND h.version=k.unit_version AND h.order_id=v.order_id));
GRANT SELECT ON cargo_ready TO atlas_app;

-- Draft creation and a driver failure share the same resource lock.
CREATE OR REPLACE FUNCTION guard_load_vehicle() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 PERFORM FROM fleet_resource WHERE tenant_id=NEW.tenant_id AND id=NEW.vehicle_id FOR UPDATE;
 IF EXISTS(SELECT FROM open_incident WHERE tenant_id=NEW.tenant_id AND vehicle_id=NEW.vehicle_id AND kind='BREAKDOWN')
 THEN RAISE EXCEPTION 'load vehicle unavailable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE VIEW telemetry_leg AS
 SELECT t.tenant_id,t.id trip_id,p.seq+1 leg,p.site_code origin,coalesce(n.site_code,s.code) destination,
 extract(epoch from (coalesce(n.arrival_at,t.ends_at)-p.ends_at))::int seconds,
 extract(epoch from (p.ends_at-t.starts_at))::int sequence_base,x.occurred_at departed_at,
 (SELECT min(r.occurred_at) FROM open_incident r WHERE r.tenant_id=t.tenant_id AND r.trip_id=t.id AND r.kind='BREAKDOWN') blocked_at
 FROM transport_trip t JOIN site s ON t.tenant_id=s.tenant_id AND t.site_id=s.id
 JOIN trip_stop p ON t.tenant_id=p.tenant_id AND t.id=p.trip_id
 LEFT JOIN trip_stop n ON t.tenant_id=n.tenant_id AND t.id=n.trip_id AND n.seq=p.seq+1
 JOIN trip_execution x ON t.tenant_id=x.tenant_id AND t.id=x.trip_id
 AND ((p.kind='PICKUP' AND x.action='DEPART') OR (p.kind='DROPOFF' AND x.seq=p.seq AND x.action='DELIVER'))
 JOIN domain_outbox q ON t.tenant_id=q.tenant_id AND t.id=q.aggregate_id AND x.trip_version=q.aggregate_version
 AND q.event_type IN ('TripDeparted','DeliveryCompleted')
 WHERE t.state IN ('IN_TRANSIT','COMPLETED') AND p.state='DELIVERED' AND coalesce(n.arrival_at,t.ends_at)>p.ends_at;
