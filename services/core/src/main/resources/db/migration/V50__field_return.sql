-- A field repair authorizes an empty return, not another shipment.
CREATE TABLE field_return(
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),review_id uuid NOT NULL,repair_id uuid NOT NULL,
 actor uuid NOT NULL,action text NOT NULL CHECK(action IN ('DEPART','ARRIVE','RECEIVE')),
 vertices text[] NOT NULL CHECK(cardinality(vertices) BETWEEN 1 AND 256),
 meters int NOT NULL CHECK(meters>=0),seconds int NOT NULL CHECK(seconds BETWEEN 0 AND 86400),
 reason varchar(200) NOT NULL CHECK(length(trim(reason))>0),occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,review_id,action),UNIQUE(tenant_id,repair_id,action),
 FOREIGN KEY(tenant_id,review_id) REFERENCES rescue_release(tenant_id,review_id),
 FOREIGN KEY(tenant_id,repair_id) REFERENCES incident_review,FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
GRANT SELECT,INSERT ON field_return TO atlas_app;

-- Preserve completed missions when the corresponding breakdown is closed.
CREATE OR REPLACE VIEW rescue_mission AS
 SELECT a.tenant_id,a.id review_id,a.report_id,t.id trip_id,t.run_id,t.driver_id original_driver,
 a.driver_id,a.vehicle_id,a.site_id,s.code base,s.zone,v.code vehicle,a.starts_at,a.ends_at,
 l.point,l.vertices,l.meters,l.seconds,l.occurred_at located_at,d.occurred_at departed_at,x.occurred_at arrived_at
 FROM rescue_review a JOIN driver_report r ON r.tenant_id=a.tenant_id AND r.id=a.report_id
 JOIN transport_trip t ON t.tenant_id=r.tenant_id AND t.id=r.trip_id
 JOIN site s ON s.tenant_id=a.tenant_id AND s.id=a.site_id
 JOIN fleet_resource v ON v.tenant_id=a.tenant_id AND v.id=a.vehicle_id
 LEFT JOIN rescue_step l ON l.tenant_id=a.tenant_id AND l.review_id=a.id AND l.action='LOCATE'
 LEFT JOIN rescue_step d ON d.tenant_id=a.tenant_id AND d.review_id=a.id AND d.action='DEPART'
 LEFT JOIN rescue_step x ON x.tenant_id=a.tenant_id AND x.review_id=a.id AND x.action='ARRIVE'
 WHERE a.decision='APPROVE' AND r.kind='BREAKDOWN' AND t.state='FAILED'
 AND NOT EXISTS(SELECT FROM rescue_review b WHERE b.tenant_id=a.tenant_id AND b.report_id=a.report_id AND b.revision>a.revision);

CREATE VIEW field_repair AS
 SELECT m.tenant_id,m.review_id,m.report_id,m.trip_id,m.site_id,m.original_driver,m.point,m.base,t.vehicle_id,
 p.id repair_id,p.recorded_at repaired_at,d.occurred_at departed_at,a.occurred_at arrived_at,x.occurred_at received_at
 FROM rescue_mission m JOIN rescue_release u USING(tenant_id,review_id)
 JOIN transport_trip t ON t.tenant_id=m.tenant_id AND t.id=m.trip_id
 LEFT JOIN incident_review p ON p.tenant_id=m.tenant_id AND p.report_id=m.report_id AND p.decision='APPROVE'
 LEFT JOIN field_return d ON d.tenant_id=m.tenant_id AND d.review_id=m.review_id AND d.action='DEPART'
 LEFT JOIN field_return a ON a.tenant_id=m.tenant_id AND a.review_id=m.review_id AND a.action='ARRIVE'
 LEFT JOIN field_return x ON x.tenant_id=m.tenant_id AND x.review_id=m.review_id AND x.action='RECEIVE';
GRANT SELECT ON field_repair TO atlas_app;

CREATE OR REPLACE VIEW open_incident AS
 SELECT r.* FROM driver_report r WHERE r.kind<>'CUSTODY' AND NOT EXISTS(
 SELECT FROM incident_review a WHERE a.tenant_id=r.tenant_id AND a.report_id=r.id AND a.decision='APPROVE'
 AND NOT EXISTS(SELECT FROM field_repair f WHERE f.tenant_id=r.tenant_id AND f.report_id=r.id AND f.received_at IS NULL));

CREATE OR REPLACE VIEW custody_hold AS
 SELECT t.tenant_id,t.id trip_id,t.vehicle_id,t.driver_id FROM transport_trip t WHERE t.state='FAILED'
 AND NOT EXISTS(SELECT FROM field_repair f WHERE f.tenant_id=t.tenant_id AND f.trip_id=t.id AND f.received_at IS NOT NULL);

-- A field order follows the same maker/checker rule as the origin repair.
CREATE OR REPLACE FUNCTION guard_incident_review() RETURNS trigger LANGUAGE plpgsql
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
 AND s.active AND EXISTS(SELECT FROM site_grant g WHERE g.tenant_id=m.tenant_id AND g.subject=m.subject AND g.site_id=s.id)
 AND ((t.state='DISPATCHED' AND t.version=r.trip_version
 AND NOT EXISTS(SELECT FROM trip_stop p WHERE p.tenant_id=t.tenant_id AND p.trip_id=t.id AND p.state<>'PENDING'))
 OR (t.state='FAILED' AND EXISTS(SELECT FROM field_repair f WHERE f.tenant_id=r.tenant_id
 AND f.report_id=r.id AND f.trip_id=t.id AND f.repair_id IS NULL)))
 FOR UPDATE OF t FOR SHARE OF s;
 IF NOT FOUND THEN RAISE EXCEPTION 'repair unavailable' USING ERRCODE='23514'; END IF;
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

-- A historical failure blocks re-use only while its custody or return is pending.
CREATE OR REPLACE FUNCTION guard_rescue_review() RETURNS trigger LANGUAGE plpgsql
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
 OR EXISTS(SELECT FROM transport_trip WHERE tenant_id=NEW.tenant_id AND (state IN ('DISPATCHED','IN_TRANSIT') OR EXISTS(SELECT FROM custody_hold h
   WHERE h.tenant_id=transport_trip.tenant_id AND h.trip_id=transport_trip.id))
 AND (vehicle_id=NEW.vehicle_id OR driver_id=NEW.driver_id))
 OR EXISTS(SELECT FROM open_incident WHERE tenant_id=NEW.tenant_id AND vehicle_id=NEW.vehicle_id AND kind='BREAKDOWN')
 THEN RAISE EXCEPTION 'relief team unavailable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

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
   AND (state IN ('DISPATCHED','IN_TRANSIT') OR EXISTS(SELECT FROM custody_hold h
   WHERE h.tenant_id=transport_trip.tenant_id AND h.trip_id=transport_trip.id)))
  OR EXISTS(SELECT FROM open_incident WHERE tenant_id=m.tenant_id AND
   ((trip_id=m.trip_id AND kind='ROAD_CLOSED') OR (vehicle_id=m.vehicle_id AND kind='BREAKDOWN')))
  OR EXISTS(SELECT FROM rescue_duty WHERE tenant_id=m.tenant_id
   AND (vehicle_id=m.vehicle_id OR driver_id=m.driver_id))
  THEN RAISE EXCEPTION 'relief departure unavailable' USING ERRCODE='23514'; END IF;
 ELSIF m.departed_at IS NULL OR m.arrived_at IS NOT NULL OR NEW.occurred_at<m.departed_at+make_interval(secs=>m.seconds)
 THEN RAISE EXCEPTION 'early relief arrival' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

CREATE FUNCTION guard_field_return() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE f field_repair%ROWTYPE; graph jsonb; edges int; distance bigint; duration bigint; finish timestamptz;
BEGIN
 PERFORM FROM rescue_mission m JOIN transport_trip t ON t.tenant_id=m.tenant_id AND t.id=m.trip_id
 WHERE m.tenant_id=NEW.tenant_id AND m.review_id=NEW.review_id FOR UPDATE OF t;
 SELECT * INTO f FROM field_repair WHERE tenant_id=NEW.tenant_id AND review_id=NEW.review_id;
 IF NOT FOUND OR f.repair_id IS DISTINCT FROM NEW.repair_id OR f.received_at IS NOT NULL
 OR NOT EXISTS(SELECT FROM site WHERE tenant_id=f.tenant_id AND id=f.site_id AND active)
 THEN RAISE EXCEPTION 'field repair missing or closed' USING ERRCODE='23514'; END IF;
 PERFORM FROM fleet_resource WHERE tenant_id=f.tenant_id AND id IN(f.vehicle_id,f.original_driver) ORDER BY id FOR UPDATE;
 NEW.occurred_at:=clock_timestamp();
 IF NEW.action='RECEIVE' THEN
  IF f.arrived_at IS NULL OR NEW.occurred_at<f.arrived_at OR NOT EXISTS(
   SELECT FROM membership m JOIN site_grant g USING(tenant_id,subject)
   WHERE m.tenant_id=f.tenant_id AND m.subject=NEW.actor AND m.enabled AND m.role IN ('ADMIN','TRANSPORT') AND g.site_id=f.site_id)
  THEN RAISE EXCEPTION 'unauthorized reception or no arrival' USING ERRCODE='23514'; END IF;
 ELSIF NOT EXISTS(SELECT FROM driver_account d JOIN membership m USING(tenant_id,subject)
 WHERE d.tenant_id=f.tenant_id AND d.driver_id=f.original_driver AND d.subject=NEW.actor AND m.enabled AND m.role='DRIVER')
 THEN RAISE EXCEPTION 'invalid original driver' USING ERRCODE='23514'; END IF;
 IF NEW.action='DEPART' THEN
  IF f.departed_at IS NOT NULL OR NEW.occurred_at<f.repaired_at
  OR NEW.vertices[1] IS DISTINCT FROM f.point OR NEW.vertices[cardinality(NEW.vertices)] IS DISTINCT FROM f.base
  OR cardinality(NEW.vertices)<>(SELECT count(DISTINCT x) FROM unnest(NEW.vertices) x)
  THEN RAISE EXCEPTION 'invalid return origin' USING ERRCODE='23514'; END IF;
  SELECT (q.payload->>'snapshot')::jsonb INTO STRICT graph FROM rescue_mission m
  JOIN route_run r ON r.tenant_id=m.tenant_id AND r.id=m.run_id
  JOIN domain_outbox q ON q.tenant_id=r.tenant_id AND q.event_id=r.request_event
  WHERE m.tenant_id=f.tenant_id AND m.review_id=f.review_id;
  SELECT count(*),coalesce(sum((e->>'meters')::int),0),coalesce(sum((e->>'seconds')::int),0) INTO edges,distance,duration
  FROM generate_series(2,cardinality(NEW.vertices)) i CROSS JOIN jsonb_array_elements(graph#>'{graph,roads}') e
  WHERE e->>'source'=NEW.vertices[i-1] AND e->>'target'=NEW.vertices[i]
  AND NOT EXISTS(SELECT FROM jsonb_array_elements(graph->'closed') c WHERE c->>0=NEW.vertices[i-1] AND c->>1=NEW.vertices[i]);
  finish:=NEW.occurred_at+make_interval(secs=>NEW.seconds);
  IF edges<>cardinality(NEW.vertices)-1 OR distance<>NEW.meters OR duration<>NEW.seconds
  OR EXISTS(SELECT FROM open_incident WHERE tenant_id=f.tenant_id AND trip_id=f.trip_id AND kind='ROAD_CLOSED')
  OR NOT EXISTS(SELECT FROM fleet_calendar WHERE tenant_id=f.tenant_id AND resource_id=f.original_driver AND kind='SHIFT'
   AND NOT cancelled AND starts_at<=NEW.occurred_at AND ends_at>=finish
   AND (break_start IS NULL OR break_start>=finish OR break_end<=NEW.occurred_at))
  OR EXISTS(SELECT FROM fleet_calendar WHERE tenant_id=f.tenant_id AND resource_id IN(f.vehicle_id,f.original_driver)
   AND kind IN ('ABSENCE','MAINTENANCE') AND NOT cancelled AND starts_at<finish AND ends_at>NEW.occurred_at)
  OR EXISTS(SELECT FROM fleet_assignment WHERE tenant_id=f.tenant_id AND resource_id IN(f.vehicle_id,f.original_driver)
   AND starts_at<finish AND ends_at>NEW.occurred_at)
  THEN RAISE EXCEPTION 'route or team unavailable' USING ERRCODE='23514'; END IF;
 ELSE
  IF NOT EXISTS(SELECT FROM field_return d WHERE d.tenant_id=f.tenant_id AND d.review_id=f.review_id AND d.action='DEPART'
   AND (d.vertices,d.seconds,d.meters)=(NEW.vertices,NEW.seconds,NEW.meters)
   AND NEW.occurred_at>=d.occurred_at+make_interval(secs=>d.seconds))
  THEN RAISE EXCEPTION 'return not completed' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_field_return BEFORE INSERT ON field_return FOR EACH ROW EXECUTE FUNCTION guard_field_return();
