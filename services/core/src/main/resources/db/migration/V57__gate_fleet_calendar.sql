-- Preserve the trip-only projection, including retimes, rescue releases and extensions.
ALTER VIEW fleet_assignment RENAME TO trip_assignment;
CREATE VIEW fleet_assignment AS
 SELECT tenant_id,resource_id,starts_at,ends_at,trip_id,NULL::uuid appointment_id FROM trip_assignment
 UNION ALL
 SELECT tenant_id,vehicle_id,starts_at,ends_at,NULL::uuid,id FROM export_appointment WHERE state='SCHEDULED';
GRANT SELECT ON fleet_assignment TO atlas_app;

-- All writers of a vehicle interval take this same row lock before testing overlaps.
CREATE FUNCTION guard_gate_fleet() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 PERFORM FROM fleet_resource WHERE tenant_id=NEW.tenant_id AND id=NEW.vehicle_id FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT FROM trip_assignment WHERE tenant_id=NEW.tenant_id AND resource_id=NEW.vehicle_id
 AND starts_at<NEW.ends_at AND ends_at>NEW.starts_at)
 OR EXISTS(SELECT FROM fleet_calendar WHERE tenant_id=NEW.tenant_id AND resource_id=NEW.vehicle_id
 AND NOT cancelled AND kind='MAINTENANCE' AND starts_at<NEW.ends_at AND ends_at>NEW.starts_at)
 THEN RAISE EXCEPTION 'gate vehicle unavailable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_gate_fleet BEFORE INSERT ON export_appointment FOR EACH ROW EXECUTE FUNCTION guard_gate_fleet();

-- Existing extensions compare trip identifiers. An unbound appointment has no trip identifier.
CREATE FUNCTION check_gate_extension() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE vehicle uuid;
BEGIN
 IF TG_TABLE_NAME='trip_retime' THEN
 SELECT vehicle_id INTO STRICT vehicle FROM transport_trip WHERE tenant_id=NEW.tenant_id AND id=NEW.trip_id;
 ELSE
 SELECT vehicle_id INTO STRICT vehicle FROM rescue_review WHERE tenant_id=NEW.tenant_id AND id=NEW.review_id;
 END IF;
 PERFORM FROM fleet_resource WHERE tenant_id=NEW.tenant_id AND id=vehicle FOR UPDATE;
 IF EXISTS(SELECT FROM export_appointment a JOIN trip_assignment b
 ON a.tenant_id=b.tenant_id AND a.vehicle_id=b.resource_id AND a.starts_at<b.ends_at AND b.starts_at<a.ends_at
 WHERE a.tenant_id=NEW.tenant_id AND a.vehicle_id=vehicle AND a.state='SCHEDULED')
 THEN RAISE EXCEPTION 'extension overlaps gate reservation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_gate_retime AFTER INSERT ON trip_retime FOR EACH ROW EXECUTE FUNCTION check_gate_extension();
CREATE TRIGGER check_gate_rescue AFTER INSERT ON recovery_permit FOR EACH ROW
 WHEN(NEW.kind='EXTEND') EXECUTE FUNCTION check_gate_extension();

-- Never silently import a pre-existing calendar conflict.
DO $$
BEGIN
 IF EXISTS(SELECT FROM export_appointment a JOIN trip_assignment b ON a.tenant_id=b.tenant_id AND a.vehicle_id=b.resource_id
 WHERE a.state='SCHEDULED' AND a.starts_at<b.ends_at AND b.starts_at<a.ends_at)
 OR EXISTS(SELECT FROM export_appointment a JOIN fleet_calendar b ON a.tenant_id=b.tenant_id AND a.vehicle_id=b.resource_id
 WHERE a.state='SCHEDULED' AND NOT b.cancelled AND b.kind='MAINTENANCE' AND a.starts_at<b.ends_at AND b.starts_at<a.ends_at)
 THEN RAISE EXCEPTION 'resolve gate calendar conflicts before migrating'; END IF;
END $$;
