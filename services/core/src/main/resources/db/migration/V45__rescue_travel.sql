-- Relief movement is separate from the failed trip, its cargo and its proof of delivery.
CREATE TABLE rescue_step(
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),review_id uuid NOT NULL,actor uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('LOCATE','DEPART','ARRIVE')),
 point text NOT NULL,vertices text[] NOT NULL CHECK(cardinality(vertices) BETWEEN 1 AND 256),
 meters int NOT NULL CHECK(meters>=0),seconds int NOT NULL CHECK(seconds BETWEEN 0 AND 86400),
 reason varchar(200) NOT NULL CHECK(length(trim(reason))>0),occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,review_id,action),
 FOREIGN KEY(tenant_id,review_id) REFERENCES rescue_review,
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
GRANT SELECT,INSERT ON rescue_step TO atlas_app;

CREATE VIEW rescue_mission AS
 SELECT a.tenant_id,a.id review_id,a.report_id,t.id trip_id,t.run_id,t.driver_id original_driver,
 a.driver_id,a.vehicle_id,a.site_id,s.code base,s.zone,v.code vehicle,a.starts_at,a.ends_at,
 l.point,l.vertices,l.meters,l.seconds,l.occurred_at located_at,d.occurred_at departed_at,x.occurred_at arrived_at
 FROM rescue_review a JOIN open_incident r ON r.tenant_id=a.tenant_id AND r.id=a.report_id
 JOIN transport_trip t ON t.tenant_id=r.tenant_id AND t.id=r.trip_id
 JOIN site s ON s.tenant_id=a.tenant_id AND s.id=a.site_id
 JOIN fleet_resource v ON v.tenant_id=a.tenant_id AND v.id=a.vehicle_id
 LEFT JOIN rescue_step l ON l.tenant_id=a.tenant_id AND l.review_id=a.id AND l.action='LOCATE'
 LEFT JOIN rescue_step d ON d.tenant_id=a.tenant_id AND d.review_id=a.id AND d.action='DEPART'
 LEFT JOIN rescue_step x ON x.tenant_id=a.tenant_id AND x.review_id=a.id AND x.action='ARRIVE'
 WHERE a.decision='APPROVE' AND r.kind='BREAKDOWN' AND t.state='FAILED'
 AND NOT EXISTS(SELECT FROM rescue_review b WHERE b.tenant_id=a.tenant_id AND b.report_id=a.report_id AND b.revision>a.revision);

-- Only checkpoints physically reachable before the breakdown on the last travelled leg.
CREATE VIEW rescue_checkpoint AS
 WITH leg AS (
 SELECT m.tenant_id,m.review_id,g.origin,g.destination,g.seconds,g.departed_at,g.blocked_at,
 r.result,(q.payload->>'snapshot')::jsonb input,coalesce(p.state='FAILED',false) at_stop
 FROM rescue_mission m JOIN LATERAL (
 SELECT * FROM telemetry_leg z WHERE z.tenant_id=m.tenant_id AND z.trip_id=m.trip_id
 ORDER BY z.leg DESC LIMIT 1) g ON true
 LEFT JOIN trip_stop p ON p.tenant_id=m.tenant_id AND p.trip_id=m.trip_id AND p.seq=g.leg
 JOIN route_run r ON r.tenant_id=m.tenant_id AND r.id=m.run_id
 JOIN domain_outbox q ON q.tenant_id=r.tenant_id AND q.event_id=r.request_event
 ), nodes AS (
 SELECT l.*,n.point,n.ord,lag(n.point) OVER(PARTITION BY l.tenant_id,l.review_id ORDER BY n.ord) previous
 FROM leg l CROSS JOIN LATERAL jsonb_array_elements(l.result->'geometry') path
 CROSS JOIN LATERAL jsonb_array_elements_text(path->'vertices') WITH ORDINALITY n(point,ord)
 WHERE path->>'source'=l.origin AND path->>'target'=l.destination AND (path->>'seconds')::int=l.seconds
 ), times AS (
 SELECT n.*,sum(coalesce((e->>'seconds')::int,0)) OVER(PARTITION BY n.tenant_id,n.review_id ORDER BY n.ord) elapsed
 FROM nodes n LEFT JOIN LATERAL jsonb_array_elements(n.input#>'{graph,roads}') e
 ON e->>'source'=n.previous AND e->>'target'=n.point)
 SELECT tenant_id,review_id,point,elapsed FROM times
 WHERE departed_at+make_interval(secs=>elapsed)<=blocked_at AND (NOT at_stop OR point=destination);
GRANT SELECT ON rescue_mission,rescue_checkpoint TO atlas_app;

CREATE FUNCTION guard_rescue_step() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE m rescue_mission%ROWTYPE; data jsonb; distance int; duration int; edges int;
BEGIN
 PERFORM FROM transport_trip t JOIN rescue_mission a ON a.tenant_id=t.tenant_id AND a.trip_id=t.id
 WHERE a.tenant_id=NEW.tenant_id AND a.review_id=NEW.review_id FOR UPDATE OF t;
 SELECT * INTO m FROM rescue_mission WHERE tenant_id=NEW.tenant_id AND review_id=NEW.review_id;
 IF NOT FOUND OR NOT EXISTS(SELECT FROM driver_account a JOIN membership u USING(tenant_id,subject)
 WHERE a.tenant_id=m.tenant_id AND a.subject=NEW.actor AND u.enabled AND u.role='DRIVER'
 AND a.driver_id=CASE WHEN NEW.action='LOCATE' THEN m.original_driver ELSE m.driver_id END)
 THEN RAISE EXCEPTION 'invalid relief driver' USING ERRCODE='23514'; END IF;
 PERFORM FROM fleet_resource WHERE tenant_id=m.tenant_id AND id IN (m.driver_id,m.vehicle_id) ORDER BY id FOR UPDATE;
 NEW.occurred_at:=clock_timestamp();
 IF NEW.action='LOCATE' THEN
  IF m.located_at IS NOT NULL OR NEW.occurred_at>=m.ends_at
  OR NOT EXISTS(SELECT FROM rescue_checkpoint c WHERE c.tenant_id=m.tenant_id AND c.review_id=m.review_id AND c.point=NEW.point)
  OR NEW.vertices[1] IS DISTINCT FROM m.base OR NEW.vertices[cardinality(NEW.vertices)] IS DISTINCT FROM NEW.point
  OR cardinality(NEW.vertices)<>(SELECT count(distinct x) FROM unnest(NEW.vertices) x)
  THEN RAISE EXCEPTION 'unreachable meeting point' USING ERRCODE='23514'; END IF;
  SELECT (q.payload->>'snapshot')::jsonb INTO STRICT data FROM route_run r JOIN domain_outbox q
  ON q.tenant_id=r.tenant_id AND q.event_id=r.request_event WHERE r.tenant_id=m.tenant_id AND r.id=m.run_id;
  SELECT count(*),coalesce(sum((e->>'meters')::int),0),coalesce(sum((e->>'seconds')::int),0) INTO edges,distance,duration
  FROM generate_series(2,cardinality(NEW.vertices)) i CROSS JOIN jsonb_array_elements(data#>'{graph,roads}') e
  WHERE e->>'source'=NEW.vertices[i-1] AND e->>'target'=NEW.vertices[i]
  AND NOT EXISTS(SELECT FROM jsonb_array_elements(data->'closed') c WHERE c->>0=NEW.vertices[i-1] AND c->>1=NEW.vertices[i]);
  IF edges<>cardinality(NEW.vertices)-1 OR distance<>NEW.meters OR duration<>NEW.seconds
  OR greatest(m.starts_at,NEW.occurred_at)+make_interval(secs=>duration)>=m.ends_at
  THEN RAISE EXCEPTION 'invalid access path' USING ERRCODE='23514'; END IF;
 ELSIF m.located_at IS NULL OR (NEW.point,NEW.vertices,NEW.meters,NEW.seconds) IS DISTINCT FROM (m.point,m.vertices,m.meters,m.seconds)
 THEN RAISE EXCEPTION 'meeting not confirmed' USING ERRCODE='23514';
 ELSIF NEW.action='DEPART' THEN
  IF m.departed_at IS NOT NULL OR NEW.occurred_at<m.starts_at OR NEW.occurred_at+make_interval(secs=>m.seconds)>=m.ends_at
  OR NOT EXISTS(SELECT FROM site WHERE tenant_id=m.tenant_id AND id=m.site_id AND active)
  OR NOT EXISTS(SELECT FROM fleet_calendar WHERE tenant_id=m.tenant_id AND resource_id=m.driver_id AND kind='SHIFT' AND NOT cancelled
   AND starts_at<=m.starts_at AND ends_at>=m.ends_at AND (break_start IS NULL OR break_start>=m.ends_at OR break_end<=m.starts_at))
  OR EXISTS(SELECT FROM fleet_calendar WHERE tenant_id=m.tenant_id AND resource_id IN (m.vehicle_id,m.driver_id)
   AND kind IN ('ABSENCE','MAINTENANCE') AND NOT cancelled AND starts_at<m.ends_at AND ends_at>NEW.occurred_at)
  OR EXISTS(SELECT FROM transport_trip WHERE tenant_id=m.tenant_id AND (vehicle_id=m.vehicle_id OR driver_id=m.driver_id)
   AND state IN ('DISPATCHED','IN_TRANSIT','FAILED'))
  OR EXISTS(SELECT FROM open_incident WHERE tenant_id=m.tenant_id AND
   ((trip_id=m.trip_id AND kind='ROAD_CLOSED') OR (vehicle_id=m.vehicle_id AND kind='BREAKDOWN')))
  OR EXISTS(SELECT FROM rescue_mission WHERE tenant_id=m.tenant_id AND departed_at IS NOT NULL
   AND (vehicle_id=m.vehicle_id OR driver_id=m.driver_id))
  THEN RAISE EXCEPTION 'relief departure unavailable' USING ERRCODE='23514'; END IF;
 ELSIF m.departed_at IS NULL OR m.arrived_at IS NOT NULL OR NEW.occurred_at<m.departed_at+make_interval(secs=>m.seconds)
 THEN RAISE EXCEPTION 'early relief arrival' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_rescue_step BEFORE INSERT ON rescue_step FOR EACH ROW EXECUTE FUNCTION guard_rescue_step();

-- An expired reservation does not release a team that actually left the base.
CREATE FUNCTION protect_rescue_duty() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT FROM rescue_mission m WHERE m.tenant_id=NEW.tenant_id AND m.departed_at IS NOT NULL
 AND (m.driver_id=NEW.driver_id OR m.vehicle_id=NEW.vehicle_id OR
 (TG_TABLE_NAME='rescue_review' AND m.report_id=(to_jsonb(NEW)->>'report_id')::uuid)))
 THEN RAISE EXCEPTION 'relief already underway' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_rescue_booking BEFORE INSERT ON rescue_review FOR EACH ROW
 WHEN(NEW.decision<>'REJECT') EXECUTE FUNCTION protect_rescue_duty();
CREATE TRIGGER protect_rescue_trip AFTER INSERT OR UPDATE ON transport_trip FOR EACH ROW
 WHEN(NEW.state IN ('PLANNED','APPROVED','DISPATCHED')) EXECUTE FUNCTION protect_rescue_duty();
