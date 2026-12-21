-- Physical origin is established by dispatch. Neither a booking nor a clock tick moves a box.
CREATE VIEW inland_container AS
 SELECT t.tenant_id,t.id trip_id,e.id appointment_id,e.container_id,t.load_id,t.dispatched_at,
 'INLAND'::text position
 FROM transport_trip t JOIN route_run r ON (r.tenant_id,r.id)=(t.tenant_id,t.run_id)
 JOIN export_appointment e ON (e.tenant_id,e.id)=(r.tenant_id,r.appointment_id)
 JOIN transport_load l ON (l.tenant_id,l.id)=(t.tenant_id,t.load_id)
 WHERE t.state IN ('DISPATCHED','IN_TRANSIT') AND t.dispatched_at IS NOT NULL
 AND l.state='SHIPPED' AND e.state='SCHEDULED';
GRANT SELECT ON inland_container TO atlas_app;

-- A booked gate trip must be operable by its assigned driver and may never produce domestic proof.
CREATE FUNCTION check_inland_dispatch() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT FROM route_run WHERE tenant_id=NEW.tenant_id AND id=NEW.run_id AND appointment_id IS NOT NULL)
 AND NOT EXISTS(
 SELECT FROM gate_duty g JOIN driver_account a ON a.tenant_id=g.tenant_id AND a.driver_id=NEW.driver_id
 JOIN membership m ON m.tenant_id=a.tenant_id AND m.subject=a.subject AND m.role='DRIVER' AND m.enabled
 JOIN export_appointment e ON e.tenant_id=g.tenant_id AND e.id=g.appointment_id
 WHERE g.tenant_id=NEW.tenant_id AND g.trip_id=NEW.id AND e.load_id=NEW.load_id AND e.cargo_id=NEW.cargo_id
 AND e.vehicle_id=NEW.vehicle_id AND e.ends_at>clock_timestamp() FOR SHARE OF m)
 THEN RAISE EXCEPTION 'missing active export assignment or driver account' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_inland_dispatch BEFORE UPDATE ON transport_trip FOR EACH ROW
 WHEN(NEW.state='DISPATCHED') EXECUTE FUNCTION check_inland_dispatch();

CREATE FUNCTION guard_inland_execution() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT FROM transport_trip t JOIN route_run r ON r.tenant_id=t.tenant_id AND r.id=t.run_id
 WHERE t.tenant_id=NEW.tenant_id AND t.id=NEW.trip_id AND r.appointment_id IS NOT NULL)
 THEN RAISE EXCEPTION 'port handoff required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_inland_execution BEFORE INSERT ON trip_execution FOR EACH ROW
 WHEN(NEW.action<>'DEPART') EXECUTE FUNCTION guard_inland_execution();
CREATE TRIGGER guard_inland_retime BEFORE INSERT ON trip_retime FOR EACH ROW EXECUTE FUNCTION guard_inland_execution();
CREATE TRIGGER guard_inland_failure BEFORE INSERT ON trip_failure FOR EACH ROW EXECUTE FUNCTION guard_inland_execution();
