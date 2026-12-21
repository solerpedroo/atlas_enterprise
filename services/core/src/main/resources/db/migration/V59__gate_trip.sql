-- The appointment remains independently auditable. Cancelling the trip restores the original hold.
CREATE VIEW gate_duty AS
 SELECT t.tenant_id,t.id trip_id,r.appointment_id,t.vehicle_id,e.starts_at,e.ends_at
 FROM transport_trip t JOIN route_run r ON (r.tenant_id,r.id)=(t.tenant_id,t.run_id)
 JOIN export_appointment e ON (e.tenant_id,e.id)=(r.tenant_id,r.appointment_id)
 WHERE e.state='SCHEDULED' AND t.state IN ('APPROVED','DISPATCHED','IN_TRANSIT');
GRANT SELECT ON gate_duty TO atlas_app;

CREATE OR REPLACE VIEW fleet_assignment AS
 SELECT a.tenant_id,a.resource_id,least(a.starts_at,g.starts_at) starts_at,greatest(a.ends_at,g.ends_at) ends_at,
 a.trip_id,g.appointment_id FROM trip_assignment a LEFT JOIN gate_duty g
 ON (a.tenant_id,a.trip_id,a.resource_id)=(g.tenant_id,g.trip_id,g.vehicle_id)
 UNION ALL
 SELECT e.tenant_id,e.vehicle_id,e.starts_at,e.ends_at,NULL::uuid,e.id FROM export_appointment e
 WHERE e.state='SCHEDULED' AND NOT EXISTS(
 SELECT FROM gate_duty g WHERE g.tenant_id=e.tenant_id AND g.appointment_id=e.id);

-- Preserve V33 calendar, state and version guards. Only the exact unattached hold may overlap.
CREATE OR REPLACE FUNCTION guard_trip() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE booking uuid;
BEGIN
 IF (TG_OP='INSERT' AND (NEW.state<>'PLANNED' OR NEW.version<>1)) OR
 (TG_OP='UPDATE' AND (NEW.version<>OLD.version+1 OR NOT
 ((OLD.state='PLANNED' AND NEW.state='APPROVED') OR
 (OLD.state IN ('PLANNED','APPROVED') AND NEW.state='CANCELLED'))))
 THEN RAISE EXCEPTION 'invalid trip transition' USING ERRCODE='23514'; END IF;
 IF NEW.state='CANCELLED' THEN RETURN NEW; END IF;
 -- Consistent order shared with calendar writers. Recheck after obtaining locks.
 PERFORM FROM fleet_resource WHERE tenant_id=NEW.tenant_id AND id IN (NEW.vehicle_id,NEW.driver_id) ORDER BY id FOR UPDATE;
 SELECT appointment_id INTO booking FROM route_run WHERE tenant_id=NEW.tenant_id AND id=NEW.run_id;
 IF booking IS NOT NULL AND NOT EXISTS(
 SELECT FROM export_appointment a JOIN lane n ON n.tenant_id=a.tenant_id AND n.id=a.lane_id
 WHERE a.tenant_id=NEW.tenant_id AND a.id=booking AND a.state='SCHEDULED'
 AND a.site_id=NEW.site_id AND a.load_id=NEW.load_id AND a.cargo_id=NEW.cargo_id
 AND a.vehicle_id=NEW.vehicle_id AND n.active AND n.version=a.lane_version
 AND NEW.starts_at<a.ends_at AND NEW.ends_at>a.starts_at
 AND (NEW.state='PLANNED' OR (
  EXISTS(SELECT FROM trip_stop s WHERE s.tenant_id=a.tenant_id AND s.trip_id=NEW.id AND s.kind='DROPOFF')
  AND NOT EXISTS(SELECT FROM trip_stop s JOIN site t ON t.tenant_id=s.tenant_id AND t.id=a.terminal_id
   WHERE s.tenant_id=a.tenant_id AND s.trip_id=NEW.id AND s.kind='DROPOFF'
   AND (s.site_code<>t.code OR s.service_at<a.starts_at OR s.ends_at>a.ends_at OR NOT t.active)))))
 THEN RAISE EXCEPTION 'invalid gate trip' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT FROM transport_load_unit u JOIN dock_visit v ON v.tenant_id=u.tenant_id AND v.id=u.visit_id
 JOIN sales_order o ON o.tenant_id=v.tenant_id AND o.id=v.order_id
 WHERE u.tenant_id=NEW.tenant_id AND u.load_id=NEW.load_id AND (o.mode='EXPORT')<>(booking IS NOT NULL))
 THEN RAISE EXCEPTION 'trip mode mismatch' USING ERRCODE='23514'; END IF;
 IF NEW.starts_at<=clock_timestamp() OR NOT EXISTS(
 SELECT FROM route_pair p
 JOIN fleet_resource v ON v.tenant_id=p.tenant_id AND v.id=p.vehicle_id AND v.version=p.vehicle_version
 JOIN fleet_resource d ON d.tenant_id=p.tenant_id AND d.id=p.driver_id AND d.version=p.driver_version
 JOIN fleet_calendar w ON w.tenant_id=p.tenant_id AND w.id=p.shift_id AND w.resource_id=p.driver_id
 JOIN cargo_ready c ON c.tenant_id=p.tenant_id AND c.vehicle_id=v.id AND c.id=NEW.load_id
 JOIN cargo_run r ON r.tenant_id=c.tenant_id AND r.load_id=c.id AND r.load_version=c.version AND r.id=NEW.cargo_id
 WHERE p.tenant_id=NEW.tenant_id AND p.run_id=NEW.run_id AND p.vehicle_id=NEW.vehicle_id AND p.driver_id=NEW.driver_id
 AND v.kind='VEHICLE' AND d.kind='DRIVER' AND r.state='SUCCEEDED'
 AND w.kind='SHIFT' AND NOT w.cancelled AND w.starts_at<=NEW.starts_at AND w.ends_at>=NEW.ends_at
 AND (w.break_start IS NULL OR w.break_start>=NEW.ends_at OR w.break_end<=NEW.starts_at))
 OR EXISTS(SELECT FROM fleet_calendar WHERE tenant_id=NEW.tenant_id AND resource_id IN (NEW.vehicle_id,NEW.driver_id)
 AND NOT cancelled AND kind IN ('MAINTENANCE','ABSENCE') AND starts_at<NEW.ends_at AND ends_at>NEW.starts_at)
 OR EXISTS(SELECT FROM fleet_assignment WHERE tenant_id=NEW.tenant_id AND resource_id IN (NEW.vehicle_id,NEW.driver_id)
 AND (booking IS NULL OR appointment_id IS DISTINCT FROM booking OR trip_id IS NOT NULL)
 AND starts_at<NEW.ends_at AND ends_at>NEW.starts_at)
 THEN RAISE EXCEPTION 'trip unavailable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION check_gate_extension() RETURNS trigger LANGUAGE plpgsql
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
 WHERE a.tenant_id=NEW.tenant_id AND a.vehicle_id=vehicle AND a.state='SCHEDULED'
 AND NOT EXISTS(SELECT FROM gate_duty g WHERE g.tenant_id=b.tenant_id AND g.trip_id=b.trip_id AND g.appointment_id=a.id))
 THEN RAISE EXCEPTION 'extension overlaps gate reservation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
