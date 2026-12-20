-- One loading and one stock debit. Plan the remaining service from accepted custody.
CREATE VIEW recovery_stop AS
 SELECT m.tenant_id,m.review_id,s.seq,s.visit_id,s.site_code,v.delivery_day,count(*)::int packages
 FROM rescue_mission m JOIN rescue_custody c USING(tenant_id,review_id)
 JOIN transport_trip t ON t.tenant_id=m.tenant_id AND t.id=m.trip_id
 JOIN trip_stop s ON s.tenant_id=t.tenant_id AND s.trip_id=t.id
 JOIN route_visit v ON v.tenant_id=s.tenant_id AND v.run_id=s.run_id AND v.visit_id=s.visit_id
 JOIN transport_load_unit u ON u.tenant_id=t.tenant_id AND u.load_id=t.load_id AND u.visit_id=s.visit_id
 JOIN rescue_manifest h ON h.tenant_id=m.tenant_id AND h.review_id=m.review_id AND h.unit_id=u.unit_id
 WHERE c.transferred_at IS NOT NULL AND s.kind='DROPOFF' AND s.state IN ('FAILED','SKIPPED')
 GROUP BY m.tenant_id,m.review_id,s.seq,s.visit_id,s.site_code,v.delivery_day;

CREATE TABLE recovery_review(
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),review_id uuid NOT NULL,actor uuid NOT NULL,
 revision int NOT NULL CHECK(revision BETWEEN 1 AND 100),
 decision text NOT NULL CHECK(decision IN ('PROPOSE','APPROVE','REJECT')),
 departure timestamptz NOT NULL,finish timestamptz NOT NULL CHECK(finish>departure),
 plan jsonb NOT NULL CHECK((jsonb_typeof(plan->'stops')='array' AND jsonb_array_length(plan->'stops') BETWEEN 1 AND 64
 AND (plan->>'costCents')::bigint>=0 AND (plan->>'missionMeters')::int BETWEEN 0 AND 2000000) IS TRUE),
 reason varchar(200) NOT NULL CHECK(length(trim(reason))>0),recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,review_id,revision),
 FOREIGN KEY(tenant_id,review_id) REFERENCES rescue_review,FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
CREATE UNIQUE INDEX single_recovery_plan ON recovery_review(tenant_id,review_id) WHERE decision='APPROVE';
GRANT SELECT ON recovery_stop TO atlas_app;
GRANT SELECT,INSERT ON recovery_review TO atlas_app;

CREATE FUNCTION guard_recovery_review() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE m rescue_mission%ROWTYPE; prior recovery_review%ROWTYPE; remaining int;
BEGIN
 SELECT a.* INTO m FROM rescue_mission a JOIN transport_trip t ON t.tenant_id=a.tenant_id AND t.id=a.trip_id
 JOIN rescue_custody c ON c.tenant_id=a.tenant_id AND c.review_id=a.review_id
 JOIN membership u ON u.tenant_id=t.tenant_id AND u.subject=NEW.actor AND u.enabled AND u.role IN ('ADMIN','TRANSPORT')
 JOIN site_grant g ON g.tenant_id=u.tenant_id AND g.subject=u.subject AND g.site_id=t.site_id
 WHERE a.tenant_id=NEW.tenant_id AND a.review_id=NEW.review_id AND c.transferred_at IS NOT NULL FOR UPDATE OF t;
 IF NOT FOUND THEN RAISE EXCEPTION 'recovery needs transferred custody' USING ERRCODE='23514'; END IF;
 SELECT * INTO prior FROM recovery_review WHERE tenant_id=m.tenant_id AND review_id=m.review_id ORDER BY revision DESC LIMIT 1;
 IF NEW.revision<>coalesce(prior.revision,0)+1 OR prior.decision='APPROVE'
 OR (NEW.decision='PROPOSE')<>(coalesce(prior.decision,'REJECT')='REJECT')
 OR (NEW.decision<>'PROPOSE' AND (prior.actor=NEW.actor OR
 (NEW.departure,NEW.finish,NEW.plan) IS DISTINCT FROM (prior.departure,prior.finish,prior.plan)))
 THEN RAISE EXCEPTION 'invalid recovery revision' USING ERRCODE='23514'; END IF;
 NEW.recorded_at:=clock_timestamp();
 IF NEW.decision='REJECT' THEN RETURN NEW; END IF;
 PERFORM FROM fleet_resource WHERE tenant_id=m.tenant_id AND id IN (m.driver_id,m.vehicle_id) ORDER BY id FOR UPDATE;
 SELECT packages INTO STRICT remaining FROM rescue_custody WHERE tenant_id=m.tenant_id AND review_id=m.review_id;
 IF NEW.departure<=clock_timestamp() OR NEW.finish>m.ends_at
 OR (NEW.plan->>'departure')::timestamptz IS DISTINCT FROM NEW.departure
 OR (NEW.plan->>'finish')::timestamptz IS DISTINCT FROM NEW.finish
 OR NEW.plan#>>'{stops,0,path,source}' IS DISTINCT FROM m.point
 OR (SELECT sum((p->>'packages')::int) FROM jsonb_array_elements(NEW.plan->'stops') p) IS DISTINCT FROM remaining
 OR ARRAY(SELECT jsonb_build_array(p->'seq',p#>'{path,target}',p->'packages') FROM jsonb_array_elements(NEW.plan->'stops') p)
 IS DISTINCT FROM ARRAY(SELECT jsonb_build_array(s.seq,s.site_code,s.packages) FROM recovery_stop s
 WHERE s.tenant_id=m.tenant_id AND s.review_id=m.review_id ORDER BY s.seq)
 OR NOT EXISTS(SELECT FROM driver_account a JOIN membership u USING(tenant_id,subject) WHERE a.tenant_id=m.tenant_id
 AND a.driver_id=m.driver_id AND u.enabled AND u.role='DRIVER')
 OR NOT EXISTS(SELECT FROM fleet_calendar WHERE tenant_id=m.tenant_id AND resource_id=m.driver_id AND kind='SHIFT'
 AND NOT cancelled AND starts_at<=m.departed_at AND ends_at>=NEW.finish
 AND (break_start IS NULL OR break_end<=m.departed_at OR break_start>=NEW.finish))
 OR EXISTS(SELECT FROM fleet_calendar WHERE tenant_id=m.tenant_id AND resource_id IN (m.vehicle_id,m.driver_id)
 AND NOT cancelled AND kind IN ('MAINTENANCE','ABSENCE') AND starts_at<NEW.finish AND ends_at>m.departed_at)
 OR EXISTS(SELECT FROM fleet_assignment WHERE tenant_id=m.tenant_id AND resource_id IN (m.vehicle_id,m.driver_id)
 AND trip_id<>m.trip_id AND starts_at<NEW.finish AND ends_at>m.departed_at)
 OR EXISTS(SELECT FROM open_incident WHERE tenant_id=m.tenant_id AND
 ((trip_id=m.trip_id AND kind='ROAD_CLOSED') OR (vehicle_id=m.vehicle_id AND kind='BREAKDOWN')))
 THEN RAISE EXCEPTION 'invalid recovery route or duty' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_recovery_review BEFORE INSERT ON recovery_review FOR EACH ROW EXECUTE FUNCTION guard_recovery_review();
