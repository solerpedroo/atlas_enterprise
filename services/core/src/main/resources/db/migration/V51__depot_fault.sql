-- A depot fault affects only vehicles physically at the depot before dispatch.
CREATE TABLE depot_fault(
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),site_id uuid NOT NULL,vehicle_id uuid NOT NULL,
 source_trip uuid NOT NULL,source_version int NOT NULL CHECK(source_version>0),
 actor uuid NOT NULL,reason varchar(200) NOT NULL CHECK(length(trim(reason))>0),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,source_trip),
 FOREIGN KEY(tenant_id,source_trip) REFERENCES transport_trip,
 FOREIGN KEY(tenant_id,site_id,vehicle_id) REFERENCES fleet_resource(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
CREATE INDEX depot_fault_vehicle ON depot_fault(tenant_id,vehicle_id);
CREATE INDEX depot_fault_recent ON depot_fault(tenant_id,site_id,occurred_at DESC,id);
CREATE TABLE depot_impact(
 tenant_id uuid,fault_id uuid NOT NULL,trip_id uuid,prior_state text NOT NULL CHECK(prior_state IN ('PLANNED','APPROVED')),
 prior_version int NOT NULL CHECK(prior_version>0),
 PRIMARY KEY(tenant_id,trip_id),FOREIGN KEY(tenant_id,fault_id) REFERENCES depot_fault,
 FOREIGN KEY(tenant_id,trip_id) REFERENCES transport_trip
);
CREATE INDEX depot_impact_list ON depot_impact(tenant_id,fault_id,trip_id);
CREATE TABLE depot_proposal(
 tenant_id uuid,trip_id uuid,original_id uuid NOT NULL,actor uuid NOT NULL,
 PRIMARY KEY(tenant_id,trip_id),FOREIGN KEY(tenant_id,trip_id) REFERENCES transport_trip,
 FOREIGN KEY(tenant_id,original_id) REFERENCES depot_impact,FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
CREATE INDEX depot_proposal_list ON depot_proposal(tenant_id,original_id);
CREATE TABLE depot_repair(
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),fault_id uuid NOT NULL,actor uuid NOT NULL,
 revision int NOT NULL CHECK(revision>0),decision text NOT NULL CHECK(decision IN ('PROPOSE','APPROVE','REJECT')),
 evidence varchar(60) NOT NULL CHECK(evidence ~ '^OS-[A-Z0-9-]{4,57}$'),
 reason varchar(200) NOT NULL CHECK(length(trim(reason))>0),recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,fault_id,revision),
 FOREIGN KEY(tenant_id,fault_id) REFERENCES depot_fault,FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
CREATE UNIQUE INDEX depot_clearance ON depot_repair(tenant_id,fault_id) WHERE decision='APPROVE';
CREATE UNIQUE INDEX depot_work_order ON depot_repair(tenant_id,evidence) WHERE decision='APPROVE';
GRANT SELECT,INSERT ON depot_fault,depot_repair TO atlas_app;
GRANT SELECT ON depot_impact,depot_proposal TO atlas_app;

CREATE VIEW vehicle_breakdown AS
 SELECT tenant_id,vehicle_id FROM open_incident WHERE kind='BREAKDOWN'
 UNION ALL
 SELECT f.tenant_id,f.vehicle_id FROM depot_fault f WHERE NOT EXISTS(
 SELECT FROM depot_repair r WHERE r.tenant_id=f.tenant_id AND r.fault_id=f.id AND r.decision='APPROVE');
GRANT SELECT ON vehicle_breakdown TO atlas_app;

CREATE FUNCTION guard_depot_fault() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 PERFORM FROM fleet_resource v JOIN site s ON s.tenant_id=v.tenant_id AND s.id=v.site_id AND s.active
 JOIN site_grant g ON g.tenant_id=s.tenant_id AND g.site_id=s.id
 JOIN membership u ON u.tenant_id=g.tenant_id AND u.subject=g.subject AND u.enabled AND u.role IN ('ADMIN','TRANSPORT')
 WHERE v.tenant_id=NEW.tenant_id AND v.site_id=NEW.site_id AND v.id=NEW.vehicle_id AND v.kind='VEHICLE'
 AND u.subject=NEW.actor FOR UPDATE OF v FOR SHARE OF s;
 IF NOT FOUND OR EXISTS(SELECT FROM vehicle_breakdown WHERE tenant_id=NEW.tenant_id AND vehicle_id=NEW.vehicle_id)
 OR EXISTS(SELECT FROM custody_hold WHERE tenant_id=NEW.tenant_id AND vehicle_id=NEW.vehicle_id)
 OR EXISTS(SELECT FROM rescue_duty WHERE tenant_id=NEW.tenant_id AND vehicle_id=NEW.vehicle_id)
 OR EXISTS(SELECT FROM rescue_review r WHERE r.tenant_id=NEW.tenant_id AND r.vehicle_id=NEW.vehicle_id
 AND r.decision='APPROVE' AND r.ends_at>clock_timestamp() AND NOT EXISTS(
 SELECT FROM rescue_release x WHERE x.tenant_id=r.tenant_id AND x.review_id=r.id))
 OR EXISTS(SELECT FROM transport_trip WHERE tenant_id=NEW.tenant_id AND vehicle_id=NEW.vehicle_id
 AND state IN ('DISPATCHED','IN_TRANSIT'))
 THEN RAISE EXCEPTION 'vehicle not available at depot' USING ERRCODE='23514'; END IF;
 NEW.occurred_at:=clock_timestamp();
 RETURN NEW;
END $$;
CREATE TRIGGER guard_depot_fault BEFORE INSERT ON depot_fault FOR EACH ROW EXECUTE FUNCTION guard_depot_fault();

-- A conflicting dispatch locks the load before it locks the vehicle. Fail fast rather than wait in a cycle.
CREATE FUNCTION suspend_depot_trips() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE hit record; changed int; found_source boolean:=false;
BEGIN
 FOR hit IN SELECT t.id,t.version,t.state,t.load_id,l.version load_version
 FROM transport_trip t JOIN transport_load l ON l.tenant_id=t.tenant_id AND l.id=t.load_id
 WHERE t.tenant_id=NEW.tenant_id AND t.vehicle_id=NEW.vehicle_id AND t.state IN ('PLANNED','APPROVED')
 ORDER BY t.load_id FOR UPDATE OF l,t NOWAIT
 LOOP
  IF hit.id=NEW.source_trip AND hit.version=NEW.source_version THEN found_source:=true; END IF;
  INSERT INTO depot_impact(tenant_id,fault_id,trip_id,prior_state,prior_version)
  VALUES(NEW.tenant_id,NEW.id,hit.id,hit.state,hit.version);
  UPDATE transport_load SET state='CANCELLED',version=version+1 WHERE tenant_id=NEW.tenant_id
   AND id=hit.load_id AND state='DRAFT' AND version=hit.load_version RETURNING version INTO changed;
  IF NOT FOUND THEN RAISE EXCEPTION 'stale depot load' USING ERRCODE='23514'; END IF;
  INSERT INTO domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
  VALUES(NEW.tenant_id,hit.load_id,changed,'TransportLoadCancelled',current_setting('atlas.correlation_id')::uuid,NEW.id,
   jsonb_build_object('siteId',NEW.site_id,'faultId',NEW.id,'tripId',hit.id));
 END LOOP;
 IF NOT found_source THEN RAISE EXCEPTION 'stale pre-dispatch trip' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION suspend_depot_trips() FROM PUBLIC;
CREATE TRIGGER suspend_depot_trips AFTER INSERT ON depot_fault FOR EACH ROW EXECUTE FUNCTION suspend_depot_trips();

CREATE FUNCTION guard_depot_repair() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE prior depot_repair%ROWTYPE; assigned uuid;
BEGIN
 SELECT v.id INTO assigned FROM depot_fault f JOIN fleet_resource v ON v.tenant_id=f.tenant_id AND v.id=f.vehicle_id
 JOIN membership m ON m.tenant_id=f.tenant_id AND m.subject=NEW.actor AND m.enabled AND m.role IN ('ADMIN','TRANSPORT')
 JOIN site_grant g ON g.tenant_id=f.tenant_id AND g.site_id=f.site_id AND g.subject=m.subject
 WHERE f.tenant_id=NEW.tenant_id AND f.id=NEW.fault_id FOR UPDATE OF v;
 IF NOT FOUND THEN RAISE EXCEPTION 'repair role' USING ERRCODE='23514'; END IF;
 SELECT * INTO prior FROM depot_repair WHERE tenant_id=NEW.tenant_id AND fault_id=NEW.fault_id ORDER BY revision DESC LIMIT 1;
 NEW.recorded_at:=clock_timestamp();
 IF prior.decision='APPROVE' OR NEW.revision<>coalesce(prior.revision,0)+1
 OR (NEW.decision='PROPOSE')<>(coalesce(prior.decision,'REJECT')='REJECT')
 OR (NEW.decision<>'PROPOSE' AND (prior.actor=NEW.actor OR prior.evidence<>NEW.evidence))
 OR (NEW.decision='APPROVE' AND EXISTS(SELECT FROM fleet_calendar c WHERE c.tenant_id=NEW.tenant_id AND c.resource_id=assigned
 AND NOT c.cancelled AND c.kind='MAINTENANCE' AND c.starts_at<=NEW.recorded_at AND c.ends_at>NEW.recorded_at))
 THEN RAISE EXCEPTION 'invalid depot repair' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_depot_repair BEFORE INSERT ON depot_repair FOR EACH ROW EXECUTE FUNCTION guard_depot_repair();

-- A second vehicle must carry exactly the original sealed manifest, without splitting or merging.
CREATE FUNCTION link_depot_proposal() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE old_trip transport_trip%ROWTYPE; maker uuid;
BEGIN
 IF TG_OP='INSERT' THEN
  SELECT t.* INTO old_trip FROM transport_load_unit u
  JOIN transport_load_unit h ON h.tenant_id=u.tenant_id AND h.unit_id=u.unit_id AND h.released
  JOIN transport_trip t ON t.tenant_id=h.tenant_id AND t.load_id=h.load_id
  JOIN depot_impact i ON i.tenant_id=t.tenant_id AND i.trip_id=t.id
  JOIN depot_fault f ON f.tenant_id=i.tenant_id AND f.id=i.fault_id
  WHERE u.tenant_id=NEW.tenant_id AND u.load_id=NEW.load_id
  ORDER BY f.occurred_at DESC,t.id LIMIT 1;
  IF NOT FOUND THEN RETURN NEW; END IF;
  maker:=current_setting('atlas.trip_actor',true)::uuid;
  IF maker IS NULL OR NEW.vehicle_id=old_trip.vehicle_id OR NEW.run_id=old_trip.run_id
  OR ARRAY(SELECT ROW(unit_id,visit_id,visit_version) FROM transport_load_unit WHERE tenant_id=NEW.tenant_id AND load_id=old_trip.load_id ORDER BY unit_id)
  IS DISTINCT FROM ARRAY(SELECT ROW(unit_id,visit_id,visit_version) FROM transport_load_unit WHERE tenant_id=NEW.tenant_id AND load_id=NEW.load_id ORDER BY unit_id)
  THEN RAISE EXCEPTION 'replacement must match affected manifest' USING ERRCODE='23514'; END IF;
  INSERT INTO depot_proposal(tenant_id,trip_id,original_id,actor) VALUES(NEW.tenant_id,NEW.id,old_trip.id,maker);
 ELSE
  SELECT actor INTO maker FROM depot_proposal WHERE tenant_id=NEW.tenant_id AND trip_id=NEW.id;
  IF FOUND AND (nullif(current_setting('atlas.trip_actor',true),'') IS NULL OR maker=current_setting('atlas.trip_actor')::uuid)
  THEN RAISE EXCEPTION 'replacement needs independent approval' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION link_depot_proposal() FROM PUBLIC;
CREATE TRIGGER link_depot_proposal AFTER INSERT OR UPDATE OF state ON transport_trip FOR EACH ROW
 WHEN(NEW.state IN ('PLANNED','APPROVED')) EXECUTE FUNCTION link_depot_proposal();

CREATE OR REPLACE FUNCTION block_failed_vehicle() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT FROM vehicle_breakdown WHERE tenant_id=NEW.tenant_id AND vehicle_id=NEW.vehicle_id)
 THEN RAISE EXCEPTION 'vehicle failure' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE VIEW cargo_ready AS
 SELECT l.tenant_id,l.site_id,l.id,l.version,r.id vehicle_id,r.width_mm,r.height_mm,r.depth_mm,r.payload_g,r.temperature
 FROM transport_load l JOIN site s ON s.tenant_id=l.tenant_id AND s.id=l.site_id AND s.active
 JOIN fleet_resource r ON r.tenant_id=l.tenant_id AND r.id=l.vehicle_id AND r.version=l.vehicle_version
 WHERE l.state='DRAFT' AND NOT EXISTS(SELECT FROM vehicle_breakdown b
 WHERE b.tenant_id=l.tenant_id AND b.vehicle_id=l.vehicle_id) AND EXISTS(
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
 IF EXISTS(SELECT FROM vehicle_breakdown WHERE tenant_id=NEW.tenant_id AND vehicle_id=NEW.vehicle_id)
 THEN RAISE EXCEPTION 'load vehicle unavailable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER block_depot_rescue AFTER INSERT ON rescue_review FOR EACH ROW
 WHEN(NEW.decision IN ('PROPOSE','APPROVE')) EXECUTE FUNCTION block_failed_vehicle();
