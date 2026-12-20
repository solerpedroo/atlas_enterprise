-- The substitute may leave duty only after the approved empty return to base.
-- Keep rescue_mission intact for history and to prevent a second rescue of the same load.
CREATE TABLE rescue_release(
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),review_id uuid NOT NULL,completion_id uuid NOT NULL,
 actor uuid NOT NULL,reason varchar(200) NOT NULL CHECK(length(trim(reason))>0),
 released_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,review_id),UNIQUE(tenant_id,completion_id),
 FOREIGN KEY(tenant_id,review_id) REFERENCES rescue_review,
 FOREIGN KEY(tenant_id,completion_id) REFERENCES recovery_execution,
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
GRANT SELECT,INSERT ON rescue_release TO atlas_app;

CREATE VIEW rescue_duty AS
 SELECT m.* FROM rescue_mission m WHERE m.departed_at IS NOT NULL
 AND NOT EXISTS(SELECT FROM rescue_release a WHERE a.tenant_id=m.tenant_id AND a.review_id=m.review_id);
GRANT SELECT ON rescue_duty TO atlas_app;

CREATE FUNCTION guard_rescue_release() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE m rescue_duty%ROWTYPE; units int;
BEGIN
 SELECT a.* INTO m FROM rescue_duty a JOIN transport_trip t ON t.tenant_id=a.tenant_id AND t.id=a.trip_id
 WHERE a.tenant_id=NEW.tenant_id AND a.review_id=NEW.review_id FOR UPDATE OF t;
 IF NOT FOUND OR NOT EXISTS(SELECT FROM membership u JOIN site_grant g USING(tenant_id,subject)
 JOIN site s ON s.tenant_id=g.tenant_id AND s.id=g.site_id AND s.active
 WHERE u.tenant_id=m.tenant_id AND u.subject=NEW.actor AND g.site_id=m.site_id AND u.enabled AND u.role IN ('ADMIN','TRANSPORT'))
 THEN RAISE EXCEPTION 'invalid relief release authority or duty' USING ERRCODE='23514'; END IF;
 PERFORM FROM fleet_resource WHERE tenant_id=m.tenant_id AND id IN(m.vehicle_id,m.driver_id) ORDER BY id FOR UPDATE;
 NEW.released_at:=clock_timestamp();
 SELECT packages INTO units FROM rescue_custody WHERE tenant_id=m.tenant_id AND review_id=m.review_id AND transferred_at IS NOT NULL;
 IF units IS NULL OR units<1 OR NOT EXISTS(
 SELECT FROM recovery_execution e JOIN recovery_review p ON p.tenant_id=e.tenant_id AND p.id=e.plan_id
 JOIN recovery_next n ON n.tenant_id=p.tenant_id AND n.plan_id=p.id AND n.version=e.version
 WHERE p.tenant_id=m.tenant_id AND p.review_id=m.review_id AND p.decision='APPROVE'
 AND p.plan#>>'{back,vertices,-1}'=m.base AND e.id=NEW.completion_id AND e.action='COMPLETE'
 AND e.occurred_at<=NEW.released_at AND n.next_action IS NULL)
 OR units<>(SELECT count(receipt) FROM recovery_parcel WHERE tenant_id=m.tenant_id AND review_id=m.review_id)
 OR EXISTS(SELECT FROM recovery_parcel WHERE tenant_id=m.tenant_id AND review_id=m.review_id AND receipt IS NULL)
 THEN RAISE EXCEPTION 'return or receipts missing' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_rescue_release BEFORE INSERT ON rescue_release FOR EACH ROW EXECUTE FUNCTION guard_rescue_release();

-- Limit the occupied interval without rewriting the approved end of the mission.
CREATE OR REPLACE VIEW fleet_assignment AS
 SELECT t.tenant_id,resource.id resource_id,t.starts_at,a.ends_at,t.id trip_id
 FROM transport_trip t JOIN trip_schedule a USING(tenant_id,id)
 CROSS JOIN LATERAL (VALUES(t.vehicle_id),(t.driver_id)) resource(id)
 WHERE t.state IN ('APPROVED','DISPATCHED','IN_TRANSIT')
 UNION ALL
 SELECT a.tenant_id,resource.id,a.starts_at,least(a.ends_at,x.released_at),r.trip_id
 FROM rescue_review a JOIN driver_report r ON r.tenant_id=a.tenant_id AND r.id=a.report_id
 LEFT JOIN rescue_release x ON x.tenant_id=a.tenant_id AND x.review_id=a.id
 CROSS JOIN LATERAL (VALUES(a.vehicle_id),(a.driver_id)) resource(id)
 WHERE a.decision='APPROVE';

-- Same V45 validation, excluding returned teams from the concurrent departure check.
CREATE OR REPLACE FUNCTION guard_rescue_step() RETURNS trigger LANGUAGE plpgsql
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
  OR EXISTS(SELECT FROM rescue_duty WHERE tenant_id=m.tenant_id
   AND (vehicle_id=m.vehicle_id OR driver_id=m.driver_id))
  THEN RAISE EXCEPTION 'relief departure unavailable' USING ERRCODE='23514'; END IF;
 ELSIF m.departed_at IS NULL OR m.arrived_at IS NOT NULL OR NEW.occurred_at<m.departed_at+make_interval(secs=>m.seconds)
 THEN RAISE EXCEPTION 'early relief arrival' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION protect_rescue_duty() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT FROM rescue_duty m WHERE m.tenant_id=NEW.tenant_id
 AND (m.driver_id=NEW.driver_id OR m.vehicle_id=NEW.vehicle_id))
 OR (TG_TABLE_NAME='rescue_review' AND EXISTS(SELECT FROM rescue_mission m
 WHERE m.tenant_id=NEW.tenant_id AND m.departed_at IS NOT NULL AND m.report_id=(to_jsonb(NEW)->>'report_id')::uuid))
 THEN RAISE EXCEPTION 'relief already underway' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
