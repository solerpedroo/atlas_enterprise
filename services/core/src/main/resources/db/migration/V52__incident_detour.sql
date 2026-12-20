-- Preserve the original shipment, stop sequence and route snapshot.
ALTER TABLE trip_failure
 ADD COLUMN cause_report uuid,
 ADD COLUMN blocked_from text,
 ADD COLUMN blocked_to text,
 ADD FOREIGN KEY (tenant_id,cause_report) REFERENCES driver_report,
 ADD CONSTRAINT directed_closure CHECK ((blocked_from IS NULL)=(blocked_to IS NULL) AND blocked_from<>blocked_to);
CREATE UNIQUE INDEX failure_report ON trip_failure(tenant_id,cause_report) WHERE cause_report IS NOT NULL;

-- Only the last leg actually started by the assigned driver is eligible.
CREATE VIEW disruption_edge AS
 SELECT t.tenant_id,t.site_id,t.id trip_id,i.ord::int position,
 path->'vertices'->>(i.ord-1) source,path->'vertices'->>i.ord target
 FROM transport_trip t JOIN route_run r ON r.tenant_id=t.tenant_id AND r.id=t.run_id
 JOIN LATERAL(SELECT * FROM telemetry_leg l WHERE l.tenant_id=t.tenant_id AND l.trip_id=t.id
 ORDER BY l.leg DESC LIMIT 1) leg ON true
 CROSS JOIN LATERAL jsonb_array_elements(r.result->'geometry') path
 CROSS JOIN LATERAL generate_series(1,jsonb_array_length(path->'vertices')-1) i(ord)
 WHERE path->>'source'=leg.origin AND path->>'target'=leg.destination AND (path->>'seconds')::int=leg.seconds;
GRANT SELECT ON disruption_edge TO atlas_app;

CREATE VIEW rescue_cause AS
 SELECT r.tenant_id,r.trip_id,r.id report_id,r.kind,f.blocked_from,f.blocked_to
 FROM trip_failure f JOIN driver_report r ON r.tenant_id=f.tenant_id AND r.trip_id=f.trip_id
 WHERE r.id=f.cause_report OR (f.cause_report IS NULL AND r.kind='BREAKDOWN'
 AND NOT EXISTS (SELECT FROM incident_review a WHERE a.tenant_id=r.tenant_id AND a.report_id=r.id
 AND a.decision='APPROVE' AND a.recorded_at<=f.recorded_at));
GRANT SELECT ON rescue_cause TO atlas_app;
CREATE OR REPLACE FUNCTION guard_trip_failure() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE t transport_trip%ROWTYPE; cause text;
BEGIN
 SELECT * INTO STRICT t FROM transport_trip WHERE tenant_id=NEW.tenant_id AND id=NEW.trip_id FOR UPDATE;
 PERFORM FROM fleet_resource WHERE tenant_id=t.tenant_id AND id IN (t.vehicle_id,t.driver_id) ORDER BY id FOR UPDATE;
 IF NEW.cause_report IS NULL THEN
  SELECT id INTO NEW.cause_report FROM open_incident WHERE tenant_id=t.tenant_id AND trip_id=t.id AND kind='BREAKDOWN';
 END IF;
 SELECT kind INTO cause FROM open_incident WHERE tenant_id=t.tenant_id AND trip_id=t.id AND id=NEW.cause_report;
 IF (NEW.cause_report IS NOT NULL AND cause IS NULL)
 OR (NEW.blocked_from IS NOT NULL)<>coalesce(cause='ROAD_CLOSED',false)
 OR (cause='ROAD_CLOSED' AND NOT EXISTS(SELECT FROM disruption_edge d WHERE d.tenant_id=t.tenant_id
 AND d.trip_id=t.id AND d.source=NEW.blocked_from AND d.target=NEW.blocked_to))
 OR EXISTS(SELECT FROM open_incident o WHERE o.tenant_id=t.tenant_id AND o.trip_id=t.id
 AND o.kind IN ('BREAKDOWN','ROAD_CLOSED') AND o.id IS DISTINCT FROM NEW.cause_report)
 THEN RAISE EXCEPTION 'inconsistent disruption' USING ERRCODE='23514'; END IF;
 IF t.state<>'IN_TRANSIT' OR NEW.trip_version<>t.version+1
 OR NOT EXISTS(SELECT FROM membership m JOIN site_grant g USING(tenant_id,subject)
   WHERE m.tenant_id=t.tenant_id AND m.subject=NEW.actor AND m.enabled AND m.role IN ('ADMIN','TRANSPORT') AND g.site_id=t.site_id)
 OR NOT EXISTS(SELECT FROM driver_report WHERE tenant_id=t.tenant_id AND trip_id=t.id AND kind='CUSTODY')
 OR EXISTS(SELECT FROM trip_stop WHERE tenant_id=t.tenant_id AND trip_id=t.id AND
    ((kind='PICKUP' AND state<>'DELIVERED') OR state IN ('ARRIVED','SERVICING','SKIPPED')))
 OR (NEW.cause_report IS NULL
   AND NOT EXISTS(SELECT FROM trip_stop WHERE tenant_id=t.tenant_id AND trip_id=t.id AND state='FAILED'))
 OR NEW.skipped IS DISTINCT FROM ARRAY(SELECT seq FROM trip_stop WHERE tenant_id=t.tenant_id AND trip_id=t.id
    AND kind='DROPOFF' AND state='PENDING' ORDER BY seq)
 OR NEW.retained IS DISTINCT FROM ARRAY(SELECT u.unit_id FROM transport_load_unit u WHERE u.tenant_id=t.tenant_id
    AND u.load_id=t.load_id AND u.released AND NOT EXISTS(SELECT FROM delivery_unit d
      WHERE d.tenant_id=u.tenant_id AND d.unit_id=u.unit_id) ORDER BY u.unit_id)
 THEN RAISE EXCEPTION 'failure requires evidence, authorization and exact custody' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE VIEW telemetry_leg AS
 SELECT t.tenant_id,t.id trip_id,p.seq+1 leg,p.site_code origin,coalesce(n.site_code,s.code) destination,
 extract(epoch from (coalesce(n.arrival_at,t.ends_at)-p.ends_at))::int seconds,
 extract(epoch from (p.ends_at-t.starts_at))::int sequence_base,x.occurred_at departed_at,
 least((SELECT min(r.occurred_at) FROM open_incident r WHERE r.tenant_id=t.tenant_id AND r.trip_id=t.id AND r.kind IN ('BREAKDOWN','ROAD_CLOSED')),
 (SELECT f.recorded_at FROM trip_failure f WHERE f.tenant_id=t.tenant_id AND f.trip_id=t.id)) blocked_at
 FROM transport_trip t JOIN site s ON t.tenant_id=s.tenant_id AND t.site_id=s.id
 JOIN trip_stop p ON t.tenant_id=p.tenant_id AND t.id=p.trip_id
 LEFT JOIN trip_stop n ON t.tenant_id=n.tenant_id AND t.id=n.trip_id AND n.seq=p.seq+1
 JOIN trip_execution x ON t.tenant_id=x.tenant_id AND t.id=x.trip_id
 AND ((p.kind='PICKUP' AND x.action='DEPART') OR (p.kind='DROPOFF' AND x.seq=p.seq AND x.action='DELIVER'))
 JOIN domain_outbox q ON t.tenant_id=q.tenant_id AND t.id=q.aggregate_id AND x.trip_version=q.aggregate_version
 AND q.event_type IN ('TripDeparted','DeliveryCompleted')
 WHERE t.state IN ('IN_TRANSIT','COMPLETED','FAILED') AND p.state='DELIVERED' AND coalesce(n.arrival_at,t.ends_at)>p.ends_at;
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
 WHERE a.decision='APPROVE' AND EXISTS(SELECT FROM rescue_cause c WHERE c.tenant_id=r.tenant_id AND c.report_id=r.id) AND t.state='FAILED'
 AND NOT EXISTS(SELECT FROM rescue_review b WHERE b.tenant_id=a.tenant_id AND b.report_id=a.report_id AND b.revision>a.revision);

-- The closure is applied to a copy after the original snapshot hash is checked.
CREATE FUNCTION relief_graph(raw text,org uuid,mission uuid) RETURNS text LANGUAGE sql STABLE
 SET search_path=pg_catalog,operations,pg_temp AS $$
 SELECT CASE WHEN c.blocked_from IS NULL THEN raw ELSE
 jsonb_set(raw::jsonb,'{closed}',(raw::jsonb->'closed')||jsonb_build_array(jsonb_build_array(c.blocked_from,c.blocked_to)))::text END
 FROM rescue_mission m JOIN rescue_cause c ON c.tenant_id=m.tenant_id AND c.report_id=m.report_id
 WHERE m.tenant_id=org AND m.review_id=mission
$$;
REVOKE ALL ON FUNCTION relief_graph(text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION relief_graph(text,uuid,uuid) TO atlas_app;

ALTER TABLE incident_review DROP CONSTRAINT incident_review_evidence_check,
 ADD CONSTRAINT return_reference CHECK (length(evidence)<=60 AND evidence ~ '^(OS|RET)-[A-Z0-9-]{4,57}$');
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
 WHERE r.tenant_id=NEW.tenant_id AND r.id=NEW.report_id AND ((r.kind='BREAKDOWN' AND NEW.evidence LIKE 'OS-%')
 OR (r.kind IN ('ROAD_CLOSED','DELAY') AND t.state='FAILED' AND NEW.evidence LIKE 'RET-%'))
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
 WHERE r.tenant_id=NEW.tenant_id AND r.id=NEW.report_id AND EXISTS(SELECT FROM rescue_cause c WHERE c.tenant_id=r.tenant_id AND c.report_id=r.id)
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
CREATE OR REPLACE VIEW rescue_checkpoint AS
 WITH leg AS (
 SELECT m.tenant_id,m.review_id,c.blocked_from,c.blocked_to,g.origin,g.destination,g.seconds,g.departed_at,g.blocked_at,
 r.result,(q.payload->>'snapshot')::jsonb input,coalesce(p.state='FAILED',false) at_stop
 FROM rescue_mission m JOIN rescue_cause c ON c.tenant_id=m.tenant_id AND c.report_id=m.report_id JOIN LATERAL (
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
 WHERE NOT EXISTS(SELECT FROM nodes z WHERE z.tenant_id=times.tenant_id AND z.review_id=times.review_id
 AND z.ord<=times.ord AND z.previous=times.blocked_from AND z.point=times.blocked_to)
 AND departed_at+make_interval(secs=>elapsed)<=blocked_at AND (NOT at_stop OR point=destination);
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
  SELECT relief_graph(q.payload->>'snapshot',m.tenant_id,m.review_id)::jsonb INTO STRICT data FROM route_run r JOIN domain_outbox q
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
   ((trip_id=m.trip_id AND kind='ROAD_CLOSED' AND id<>m.report_id) OR (vehicle_id=m.vehicle_id AND kind='BREAKDOWN')))
  OR EXISTS(SELECT FROM rescue_duty WHERE tenant_id=m.tenant_id
   AND (vehicle_id=m.vehicle_id OR driver_id=m.driver_id))
  THEN RAISE EXCEPTION 'relief departure unavailable' USING ERRCODE='23514'; END IF;
 ELSIF m.departed_at IS NULL OR m.arrived_at IS NOT NULL OR NEW.occurred_at<m.departed_at+make_interval(secs=>m.seconds)
 THEN RAISE EXCEPTION 'early relief arrival' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION guard_recovery_review() RETURNS trigger LANGUAGE plpgsql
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
 IF NEW.plan#>>'{back,target}' IS DISTINCT FROM m.base
 OR EXISTS(SELECT FROM rescue_cause c CROSS JOIN LATERAL
  (SELECT v->'path' leg FROM jsonb_array_elements(NEW.plan->'stops') v UNION ALL SELECT NEW.plan->'back') paths
  CROSS JOIN LATERAL generate_series(1,jsonb_array_length(leg->'vertices')-1) j
  WHERE c.tenant_id=m.tenant_id AND c.report_id=m.report_id AND leg->'vertices'->>(j-1)=c.blocked_from AND leg->'vertices'->>j=c.blocked_to)
 OR NEW.departure<=clock_timestamp() OR NEW.finish>m.ends_at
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
 ((trip_id=m.trip_id AND kind='ROAD_CLOSED' AND id<>m.report_id) OR (vehicle_id=m.vehicle_id AND kind='BREAKDOWN')))
 THEN RAISE EXCEPTION 'invalid recovery route or duty' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION guard_recovery_execution() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE
 m rescue_mission%ROWTYPE; n recovery_next%ROWTYPE; expected text[]; doc jsonb;
 graph jsonb; origin_at timestamptz; finish_at timestamptz; stop jsonb; visit record;
BEGIN
 SELECT a.* INTO m FROM rescue_mission a JOIN transport_trip t ON t.tenant_id=a.tenant_id AND t.id=a.trip_id
 JOIN recovery_review r ON r.tenant_id=a.tenant_id AND r.review_id=a.review_id AND r.decision='APPROVE'
 WHERE r.tenant_id=NEW.tenant_id AND r.id=NEW.plan_id FOR UPDATE OF t;
 IF NOT FOUND THEN RAISE EXCEPTION 'missing approved recovery' USING ERRCODE='23514'; END IF;
 SELECT plan INTO STRICT doc FROM recovery_review WHERE tenant_id=m.tenant_id AND id=NEW.plan_id;
 SELECT * INTO STRICT n FROM recovery_next WHERE tenant_id=m.tenant_id AND plan_id=NEW.plan_id;
 IF (NEW.version,NEW.action,NEW.seq) IS DISTINCT FROM (n.version+1,n.next_action,n.seq)
 OR NOT EXISTS(SELECT FROM driver_account d JOIN membership u USING(tenant_id,subject)
 WHERE d.tenant_id=m.tenant_id AND d.driver_id=m.driver_id AND d.subject=NEW.actor AND u.enabled AND u.role='DRIVER')
 OR NOT EXISTS(SELECT FROM rescue_custody WHERE tenant_id=m.tenant_id AND review_id=m.review_id AND transferred_at IS NOT NULL)
 THEN RAISE EXCEPTION 'invalid recovery actor or step' USING ERRCODE='23514'; END IF;
 PERFORM FROM fleet_resource WHERE tenant_id=m.tenant_id AND id IN (m.driver_id,m.vehicle_id) ORDER BY id FOR UPDATE;
 PERFORM FROM site s WHERE s.tenant_id=m.tenant_id AND (s.id=m.site_id OR s.code IN (
 SELECT site_code FROM recovery_stop WHERE tenant_id=m.tenant_id AND review_id=m.review_id)) ORDER BY s.id FOR SHARE;
 NEW.occurred_at:=clock_timestamp();
 IF n.earliest IS NULL OR NEW.occurred_at<n.earliest OR NEW.occurred_at>m.ends_at
 OR NOT EXISTS(SELECT FROM site WHERE tenant_id=m.tenant_id AND id=m.site_id AND active)
 OR NOT EXISTS(SELECT FROM fleet_calendar WHERE tenant_id=m.tenant_id AND resource_id=m.driver_id AND kind='SHIFT'
 AND NOT cancelled AND starts_at<=m.starts_at AND ends_at>=m.ends_at
 AND (break_start IS NULL OR break_end<=m.starts_at OR break_start>=m.ends_at))
 OR EXISTS(SELECT FROM fleet_calendar WHERE tenant_id=m.tenant_id AND resource_id IN (m.driver_id,m.vehicle_id)
 AND NOT cancelled AND kind IN ('MAINTENANCE','ABSENCE') AND starts_at<m.ends_at AND ends_at>NEW.occurred_at)
 OR EXISTS(SELECT FROM fleet_assignment WHERE tenant_id=m.tenant_id AND resource_id IN (m.driver_id,m.vehicle_id)
 AND trip_id<>m.trip_id AND starts_at<m.ends_at AND ends_at>NEW.occurred_at)
 OR EXISTS(SELECT FROM open_incident WHERE tenant_id=m.tenant_id AND
 ((trip_id=m.trip_id AND kind='ROAD_CLOSED' AND id<>m.report_id) OR (vehicle_id=m.vehicle_id AND kind='BREAKDOWN')))
 THEN RAISE EXCEPTION 'recovery timing or duty conflict' USING ERRCODE='23514'; END IF;
 SELECT r.origin,(q.payload->>'snapshot')::jsonb INTO STRICT origin_at,graph
 FROM route_run r JOIN domain_outbox q ON q.tenant_id=r.tenant_id AND q.event_id=r.request_event
 WHERE r.tenant_id=m.tenant_id AND r.id=m.run_id;
 finish_at:=NEW.occurred_at;
 FOR stop IN SELECT value FROM jsonb_array_elements(doc->'stops') WHERE NEW.action='DEPART' OR (value->>'seq')::int>=n.seq
 LOOP
  SELECT s.*,p.delivery_day,h->'dropoff' dropoff INTO visit FROM recovery_stop p
  JOIN site s ON s.tenant_id=p.tenant_id AND s.code=p.site_code AND s.active
  JOIN LATERAL jsonb_array_elements(graph#>'{problem,shipments}') h ON h->>'id'=p.visit_id::text
  JOIN LATERAL jsonb_array_elements(graph#>'{graph,nodes}') j ON j->>'code'=s.code
  WHERE p.tenant_id=m.tenant_id AND p.review_id=m.review_id AND p.seq=(stop->>'seq')::int
  AND abs(public.st_x(s.coordinates)-(j->>'lon')::float8)<1e-7 AND abs(public.st_y(s.coordinates)-(j->>'lat')::float8)<1e-7;
  IF NOT FOUND OR position(extract(isodow from visit.delivery_day)::int::text in visit.weekdays)=0
  THEN RAISE EXCEPTION 'destination changed' USING ERRCODE='23514'; END IF;
  IF NEW.action='DEPART' OR (stop->>'seq')::int>n.seq THEN
   finish_at:=finish_at+make_interval(secs=>(stop#>>'{path,seconds}')::int);
  END IF;
  finish_at:=greatest(finish_at,(stop->>'serviceAt')::timestamptz);
  IF (finish_at AT TIME ZONE visit.zone)<visit.delivery_day+visit.opens
  THEN RAISE EXCEPTION 'destination not open' USING ERRCODE='23514'; END IF;
  IF NEW.action<>'DELIVER' OR (stop->>'seq')::int>n.seq THEN
   finish_at:=finish_at+make_interval(secs=>(visit.dropoff->>'serviceS')::int);
  END IF;
  IF (finish_at AT TIME ZONE visit.zone)>visit.delivery_day+visit.closes
   OR finish_at>origin_at+make_interval(secs=>(visit.dropoff#>>'{window,endS}')::int)
  THEN RAISE EXCEPTION 'destination closed' USING ERRCODE='23514'; END IF;
 END LOOP;
 IF NEW.action<>'COMPLETE' AND finish_at+make_interval(secs=>coalesce((doc#>>'{back,seconds}')::int,0))>m.ends_at
 THEN RAISE EXCEPTION 'cannot finish duty' USING ERRCODE='23514'; END IF;
 IF NEW.action='DELIVER' THEN
  SELECT array_agg(label ORDER BY unit_id) INTO expected FROM recovery_parcel
   WHERE tenant_id=m.tenant_id AND review_id=m.review_id AND seq=n.seq AND receipt IS NULL;
  IF NEW.labels IS DISTINCT FROM expected OR cardinality(expected)<>n.packages
  THEN RAISE EXCEPTION 'wrong delivery labels' USING ERRCODE='23514'; END IF;
 ELSIF NEW.action='COMPLETE' AND EXISTS(SELECT FROM recovery_parcel WHERE tenant_id=m.tenant_id AND review_id=m.review_id AND receipt IS NULL)
 THEN RAISE EXCEPTION 'recovery still holds parcels' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION guard_field_return() RETURNS trigger LANGUAGE plpgsql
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
  SELECT relief_graph(q.payload->>'snapshot',f.tenant_id,f.review_id)::jsonb INTO STRICT graph FROM rescue_mission m
  JOIN route_run r ON r.tenant_id=m.tenant_id AND r.id=m.run_id
  JOIN domain_outbox q ON q.tenant_id=r.tenant_id AND q.event_id=r.request_event
  WHERE m.tenant_id=f.tenant_id AND m.review_id=f.review_id;
  SELECT count(*),coalesce(sum((e->>'meters')::int),0),coalesce(sum((e->>'seconds')::int),0) INTO edges,distance,duration
  FROM generate_series(2,cardinality(NEW.vertices)) i CROSS JOIN jsonb_array_elements(graph#>'{graph,roads}') e
  WHERE e->>'source'=NEW.vertices[i-1] AND e->>'target'=NEW.vertices[i]
  AND NOT EXISTS(SELECT FROM jsonb_array_elements(graph->'closed') c WHERE c->>0=NEW.vertices[i-1] AND c->>1=NEW.vertices[i]);
  finish:=NEW.occurred_at+make_interval(secs=>NEW.seconds);
  IF edges<>cardinality(NEW.vertices)-1 OR distance<>NEW.meters OR duration<>NEW.seconds
  OR EXISTS(SELECT FROM open_incident WHERE tenant_id=f.tenant_id AND trip_id=f.trip_id AND kind='ROAD_CLOSED' AND id<>f.report_id)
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

-- No additional arrival may be recorded through a reported closure.
CREATE FUNCTION guard_closed_leg() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 PERFORM FROM transport_trip WHERE tenant_id=NEW.tenant_id AND id=NEW.trip_id FOR UPDATE;
 IF EXISTS(SELECT FROM open_incident WHERE tenant_id=NEW.tenant_id AND trip_id=NEW.trip_id AND kind='ROAD_CLOSED')
 THEN RAISE EXCEPTION 'arrival on closed road' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_closed_leg BEFORE INSERT ON trip_execution FOR EACH ROW
 WHEN(NEW.action='ARRIVE') EXECUTE FUNCTION guard_closed_leg();
