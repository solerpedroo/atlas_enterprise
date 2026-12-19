-- Reserve a relief team. The failed trip and its physical custody remain unchanged.
CREATE TABLE rescue_review(
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),report_id uuid NOT NULL,site_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision BETWEEN 1 AND 100),actor uuid NOT NULL,
 decision text NOT NULL CHECK(decision IN ('PROPOSE','APPROVE','REJECT')),
 vehicle_id uuid NOT NULL,driver_id uuid NOT NULL,starts_at timestamptz NOT NULL,ends_at timestamptz NOT NULL,
 reason varchar(200) NOT NULL CHECK(length(trim(reason))>0),recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,report_id,revision),
 FOREIGN KEY(tenant_id,report_id) REFERENCES driver_report,
 FOREIGN KEY(tenant_id,site_id,vehicle_id) REFERENCES fleet_resource(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,site_id,driver_id) REFERENCES fleet_resource(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership,
 CHECK(ends_at>starts_at AND ends_at<=starts_at+interval '24 hours')
);
CREATE INDEX relief_vehicle ON rescue_review(tenant_id,vehicle_id,ends_at) WHERE decision='APPROVE';
CREATE INDEX relief_driver ON rescue_review(tenant_id,driver_id,ends_at) WHERE decision='APPROVE';
GRANT SELECT,INSERT ON rescue_review TO atlas_app;

CREATE OR REPLACE VIEW fleet_assignment AS
 SELECT t.tenant_id,resource.id resource_id,t.starts_at,a.ends_at,t.id trip_id
 FROM transport_trip t JOIN trip_schedule a USING(tenant_id,id)
 CROSS JOIN LATERAL (VALUES(t.vehicle_id),(t.driver_id)) resource(id)
 WHERE t.state IN ('APPROVED','DISPATCHED','IN_TRANSIT')
 UNION ALL
 SELECT a.tenant_id,resource.id,a.starts_at,a.ends_at,r.trip_id
 FROM rescue_review a JOIN driver_report r ON r.tenant_id=a.tenant_id AND r.id=a.report_id
 CROSS JOIN LATERAL (VALUES(a.vehicle_id),(a.driver_id)) resource(id)
 WHERE a.decision='APPROVE';

CREATE FUNCTION guard_rescue_review() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE previous rescue_review%ROWTYPE; original uuid;
BEGIN
 SELECT t.vehicle_id INTO original FROM open_incident r
 JOIN transport_trip t ON t.tenant_id=r.tenant_id AND t.id=r.trip_id
 JOIN trip_failure f ON f.tenant_id=t.tenant_id AND f.trip_id=t.id
 JOIN site s ON s.tenant_id=t.tenant_id AND s.id=t.site_id AND s.active
 JOIN membership m ON m.tenant_id=t.tenant_id AND m.subject=NEW.actor AND m.enabled AND m.role IN ('ADMIN','TRANSPORT')
 JOIN site_grant g ON g.tenant_id=m.tenant_id AND g.subject=m.subject AND g.site_id=s.id
 WHERE r.tenant_id=NEW.tenant_id AND r.id=NEW.report_id AND r.kind='BREAKDOWN'
 AND t.site_id=NEW.site_id AND t.state='FAILED' AND t.vehicle_id<>NEW.vehicle_id AND t.driver_id<>NEW.driver_id
 FOR UPDATE OF t FOR SHARE OF s;
 IF NOT FOUND THEN RAISE EXCEPTION 'no open recovery' USING ERRCODE='23514'; END IF;
 SELECT * INTO previous FROM rescue_review WHERE tenant_id=NEW.tenant_id AND report_id=NEW.report_id
 ORDER BY revision DESC LIMIT 1;
 IF NEW.revision<>coalesce(previous.revision,0)+1
 OR (NEW.decision='PROPOSE')=(coalesce(previous.decision,'REJECT')='PROPOSE')
 OR (previous.decision='APPROVE' AND previous.ends_at>clock_timestamp())
 OR (NEW.decision<>'PROPOSE' AND (NEW.actor=previous.actor OR
 (NEW.vehicle_id,NEW.driver_id,NEW.starts_at,NEW.ends_at)<>(previous.vehicle_id,previous.driver_id,previous.starts_at,previous.ends_at)))
 THEN RAISE EXCEPTION 'invalid rescue review' USING ERRCODE='23514'; END IF;
 IF NEW.decision='REJECT' THEN RETURN NEW; END IF;

 PERFORM FROM fleet_resource WHERE tenant_id=NEW.tenant_id AND id IN (NEW.vehicle_id,NEW.driver_id) ORDER BY id FOR UPDATE;
 IF NEW.starts_at<=clock_timestamp() OR NOT EXISTS(
 SELECT FROM fleet_resource v JOIN fleet_resource d ON d.tenant_id=v.tenant_id AND d.site_id=v.site_id
 JOIN fleet_resource o ON o.tenant_id=v.tenant_id AND o.id=original
 JOIN driver_account a ON a.tenant_id=d.tenant_id AND a.driver_id=d.id
 JOIN membership m ON m.tenant_id=a.tenant_id AND m.subject=a.subject AND m.enabled AND m.role='DRIVER'
 JOIN fleet_calendar w ON w.tenant_id=d.tenant_id AND w.resource_id=d.id AND w.kind='SHIFT' AND NOT w.cancelled
 WHERE v.tenant_id=NEW.tenant_id AND v.site_id=NEW.site_id AND v.id=NEW.vehicle_id AND v.kind='VEHICLE'
 AND d.id=NEW.driver_id AND d.kind='DRIVER' AND d.vehicle_class=v.vehicle_class
 AND v.temperature=o.temperature AND v.width_mm>=o.width_mm AND v.depth_mm>=o.depth_mm
 AND v.height_mm>=o.height_mm AND v.payload_g>=o.payload_g
 AND w.starts_at<=NEW.starts_at AND w.ends_at>=NEW.ends_at
 AND (w.break_start IS NULL OR w.break_start>=NEW.ends_at OR w.break_end<=NEW.starts_at))
 OR EXISTS(SELECT FROM fleet_calendar WHERE tenant_id=NEW.tenant_id AND resource_id IN (NEW.vehicle_id,NEW.driver_id)
 AND NOT cancelled AND kind IN ('MAINTENANCE','ABSENCE') AND starts_at<NEW.ends_at AND ends_at>NEW.starts_at)
 OR EXISTS(SELECT FROM fleet_assignment WHERE tenant_id=NEW.tenant_id AND resource_id IN (NEW.vehicle_id,NEW.driver_id)
 AND starts_at<NEW.ends_at AND ends_at>NEW.starts_at)
 OR EXISTS(SELECT FROM transport_trip WHERE tenant_id=NEW.tenant_id AND state IN ('DISPATCHED','IN_TRANSIT','FAILED')
 AND (vehicle_id=NEW.vehicle_id OR driver_id=NEW.driver_id))
 OR EXISTS(SELECT FROM open_incident WHERE tenant_id=NEW.tenant_id AND vehicle_id=NEW.vehicle_id AND kind='BREAKDOWN')
 THEN RAISE EXCEPTION 'relief team unavailable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_rescue_review BEFORE INSERT ON rescue_review FOR EACH ROW EXECUTE FUNCTION guard_rescue_review();
