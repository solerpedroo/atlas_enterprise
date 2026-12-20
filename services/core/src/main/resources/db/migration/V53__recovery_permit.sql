-- Keep attempts and supervisor decisions immutable, separate from receipts.
ALTER TABLE recovery_execution DROP CONSTRAINT recovery_execution_action_check,
 DROP CONSTRAINT recovery_execution_version_check,
 DROP CONSTRAINT recovery_execution_tenant_id_plan_id_seq_action_key,
 ADD CHECK(action IN ('DEPART','ARRIVE','SERVICE','REFUSED','DELIVER','COMPLETE')),
 ADD CHECK(version BETWEEN 1 AND 450);
CREATE UNIQUE INDEX one_recovery_stop_event ON recovery_execution(tenant_id,plan_id,seq,action)
 WHERE action NOT IN ('REFUSED','SERVICE');

CREATE TABLE recovery_permit(
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),plan_id uuid NOT NULL,review_id uuid NOT NULL,
 actor uuid NOT NULL,revision int NOT NULL CHECK(revision BETWEEN 1 AND 256),
 execution_version int NOT NULL CHECK(execution_version BETWEEN 0 AND 449),
 kind text NOT NULL CHECK(kind IN ('EXTEND','RETRY')),ends_at timestamptz NOT NULL,
 reason varchar(200) NOT NULL CHECK(length(trim(reason))>0),recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,plan_id,revision),
 FOREIGN KEY(tenant_id,plan_id) REFERENCES recovery_review,
 FOREIGN KEY(tenant_id,review_id) REFERENCES rescue_review,
 FOREIGN KEY(tenant_id,actor) REFERENCES membership);
CREATE UNIQUE INDEX one_retry ON recovery_permit(tenant_id,plan_id,execution_version) WHERE kind='RETRY';
CREATE INDEX extension_by_mission ON recovery_permit(tenant_id,review_id,ends_at) WHERE kind='EXTEND';
GRANT SELECT,INSERT ON recovery_permit TO atlas_app;

CREATE VIEW rescue_interval AS
 SELECT a.tenant_id,a.id,coalesce((SELECT max(x.ends_at) FROM recovery_permit x WHERE x.tenant_id=a.tenant_id
 AND x.review_id=a.id AND x.kind='EXTEND'),a.ends_at) ends_at FROM rescue_review a;
GRANT SELECT ON rescue_interval TO atlas_app;
CREATE OR REPLACE VIEW rescue_mission AS
 SELECT a.tenant_id,a.id review_id,a.report_id,t.id trip_id,t.run_id,t.driver_id original_driver,
 a.driver_id,a.vehicle_id,a.site_id,s.code base,s.zone,v.code vehicle,a.starts_at,i.ends_at,
 l.point,l.vertices,l.meters,l.seconds,l.occurred_at located_at,d.occurred_at departed_at,x.occurred_at arrived_at
 FROM rescue_review a JOIN rescue_interval i USING(tenant_id,id) JOIN driver_report r ON r.tenant_id=a.tenant_id AND r.id=a.report_id
 JOIN transport_trip t ON t.tenant_id=r.tenant_id AND t.id=r.trip_id
 JOIN site s ON s.tenant_id=a.tenant_id AND s.id=a.site_id
 JOIN fleet_resource v ON v.tenant_id=a.tenant_id AND v.id=a.vehicle_id
 LEFT JOIN rescue_step l ON l.tenant_id=a.tenant_id AND l.review_id=a.id AND l.action='LOCATE'
 LEFT JOIN rescue_step d ON d.tenant_id=a.tenant_id AND d.review_id=a.id AND d.action='DEPART'
 LEFT JOIN rescue_step x ON x.tenant_id=a.tenant_id AND x.review_id=a.id AND x.action='ARRIVE'
 WHERE a.decision='APPROVE' AND EXISTS(SELECT FROM rescue_cause c WHERE c.tenant_id=r.tenant_id AND c.report_id=r.id) AND t.state='FAILED'
 AND NOT EXISTS(SELECT FROM rescue_review b WHERE b.tenant_id=a.tenant_id AND b.report_id=a.report_id AND b.revision>a.revision);
CREATE OR REPLACE VIEW fleet_assignment AS
 SELECT t.tenant_id,resource.id resource_id,t.starts_at,a.ends_at,t.id trip_id
 FROM transport_trip t JOIN trip_schedule a USING(tenant_id,id)
 CROSS JOIN LATERAL (VALUES(t.vehicle_id),(t.driver_id)) resource(id)
 WHERE t.state IN ('APPROVED','DISPATCHED','IN_TRANSIT')
 UNION ALL
 SELECT a.tenant_id,resource.id,a.starts_at,least(i.ends_at,x.released_at),r.trip_id
 FROM rescue_review a JOIN rescue_interval i USING(tenant_id,id) JOIN driver_report r ON r.tenant_id=a.tenant_id AND r.id=a.report_id
 LEFT JOIN rescue_release x ON x.tenant_id=a.tenant_id AND x.review_id=a.id
 CROSS JOIN LATERAL (VALUES(a.vehicle_id),(a.driver_id)) resource(id)
 WHERE a.decision='APPROVE';
CREATE OR REPLACE VIEW recovery_next AS
 WITH progress AS (
 SELECT a.tenant_id,a.id plan_id,a.review_id,a.departure,a.plan,
 coalesce(x.version,0) version,x.action,x.occurred_at,
 (SELECT count(*)::int FROM recovery_execution e WHERE e.tenant_id=a.tenant_id AND e.plan_id=a.id AND e.action='DELIVER') done
 FROM recovery_review a LEFT JOIN LATERAL (
 SELECT * FROM recovery_execution e WHERE e.tenant_id=a.tenant_id AND e.plan_id=a.id ORDER BY e.version DESC LIMIT 1
 ) x ON true WHERE a.decision='APPROVE'
 ), stage AS (
 SELECT p.*,plan->'stops'->done stop FROM progress p
 )
 SELECT tenant_id,plan_id,review_id,version,
 CASE WHEN action IS NULL THEN 'DEPART' WHEN action='COMPLETE' THEN NULL
 WHEN stop IS NULL THEN 'COMPLETE' WHEN action IN ('ARRIVE','REFUSED') THEN 'SERVICE'
 WHEN action='SERVICE' THEN 'DELIVER' ELSE 'ARRIVE' END next_action,
 CASE WHEN action IS NOT NULL THEN (stop->>'seq')::int END seq,
 CASE WHEN action IS NULL THEN departure WHEN action='COMPLETE' THEN NULL
 WHEN stop IS NULL THEN occurred_at+make_interval(secs=>coalesce((plan#>>'{back,seconds}')::int,0))
 WHEN action IN ('ARRIVE','REFUSED') THEN greatest(occurred_at,(stop->>'serviceAt')::timestamptz)
 WHEN action='SERVICE' THEN occurred_at+((stop->>'endsAt')::timestamptz-(stop->>'serviceAt')::timestamptz)
 ELSE occurred_at+make_interval(secs=>(stop#>>'{path,seconds}')::int) END earliest,
 coalesce((stop->>'packages')::int,0) packages,
 coalesce(action='REFUSED' AND NOT EXISTS(SELECT FROM recovery_permit a WHERE a.tenant_id=stage.tenant_id
 AND a.plan_id=stage.plan_id AND a.kind='RETRY' AND a.execution_version=stage.version),false) retry_required
 FROM stage;

-- An extension covers the same driver, vehicle, route and original customer windows.
CREATE FUNCTION guard_recovery_permit() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE m rescue_duty%ROWTYPE; n recovery_next%ROWTYPE;
BEGIN
 PERFORM FROM transport_trip t JOIN rescue_duty d ON d.tenant_id=t.tenant_id AND d.trip_id=t.id
 WHERE d.tenant_id=NEW.tenant_id AND d.review_id=NEW.review_id FOR UPDATE OF t;
 SELECT * INTO m FROM rescue_duty WHERE tenant_id=NEW.tenant_id AND review_id=NEW.review_id;
 IF NOT FOUND OR NOT EXISTS(SELECT FROM membership u JOIN site_grant g USING(tenant_id,subject)
 JOIN site s ON s.tenant_id=g.tenant_id AND s.id=g.site_id AND s.active
 WHERE u.tenant_id=m.tenant_id AND g.site_id=m.site_id AND u.subject=NEW.actor AND u.enabled AND u.role IN ('ADMIN','TRANSPORT'))
 THEN RAISE EXCEPTION 'no permission for mission' USING ERRCODE='23514'; END IF;
 SELECT * INTO n FROM recovery_next WHERE tenant_id=m.tenant_id AND review_id=m.review_id AND plan_id=NEW.plan_id;
 IF NOT FOUND OR n.next_action IS NULL OR NEW.execution_version<>n.version OR NEW.revision<>1+(
 SELECT count(*) FROM recovery_permit WHERE tenant_id=m.tenant_id AND plan_id=n.plan_id)
 OR (NEW.kind='RETRY' AND (NOT n.retry_required OR NEW.ends_at<>m.ends_at))
 OR (NEW.kind='EXTEND' AND NEW.ends_at<=m.ends_at)
 THEN RAISE EXCEPTION 'invalid execution or permit version' USING ERRCODE='23514'; END IF;
 PERFORM FROM fleet_resource WHERE tenant_id=m.tenant_id AND id IN (m.vehicle_id,m.driver_id) ORDER BY id FOR UPDATE;
 NEW.recorded_at:=clock_timestamp();
 IF NEW.ends_at<=greatest(NEW.recorded_at,n.earliest) OR NEW.ends_at>m.starts_at+interval '24 hours'
 OR NOT EXISTS(SELECT FROM driver_account d JOIN membership u USING(tenant_id,subject)
 WHERE d.tenant_id=m.tenant_id AND d.driver_id=m.driver_id AND u.enabled AND u.role='DRIVER')
 OR NOT EXISTS(SELECT FROM fleet_calendar WHERE tenant_id=m.tenant_id AND resource_id=m.driver_id AND kind='SHIFT'
 AND NOT cancelled AND starts_at<=m.starts_at AND ends_at>=NEW.ends_at
 AND (break_start IS NULL OR break_end<=m.starts_at OR break_start>=NEW.ends_at))
 OR EXISTS(SELECT FROM fleet_calendar WHERE tenant_id=m.tenant_id AND resource_id IN (m.driver_id,m.vehicle_id)
 AND NOT cancelled AND kind IN ('MAINTENANCE','ABSENCE') AND starts_at<NEW.ends_at AND ends_at>m.starts_at)
 OR EXISTS(SELECT FROM fleet_assignment WHERE tenant_id=m.tenant_id AND resource_id IN (m.driver_id,m.vehicle_id)
 AND trip_id<>m.trip_id AND starts_at<NEW.ends_at AND ends_at>m.starts_at)
 OR EXISTS(SELECT FROM vehicle_breakdown WHERE tenant_id=m.tenant_id AND vehicle_id=m.vehicle_id)
 THEN RAISE EXCEPTION 'relief team unavailable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_recovery_permit BEFORE INSERT ON recovery_permit FOR EACH ROW EXECUTE FUNCTION guard_recovery_permit();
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
 IF n.retry_required OR (NEW.version,CASE WHEN NEW.action='REFUSED' THEN 'DELIVER' ELSE NEW.action END,NEW.seq) IS DISTINCT FROM (n.version+1,n.next_action,n.seq)
 OR NOT EXISTS(SELECT FROM driver_account d JOIN membership u USING(tenant_id,subject)
 WHERE d.tenant_id=m.tenant_id AND d.driver_id=m.driver_id AND d.subject=NEW.actor AND u.enabled AND u.role='DRIVER')
 OR NOT EXISTS(SELECT FROM rescue_custody WHERE tenant_id=m.tenant_id AND review_id=m.review_id AND transferred_at IS NOT NULL)
 THEN RAISE EXCEPTION 'invalid recovery actor or step' USING ERRCODE='23514'; END IF;
 PERFORM FROM fleet_resource WHERE tenant_id=m.tenant_id AND id IN (m.driver_id,m.vehicle_id) ORDER BY id FOR UPDATE;
 PERFORM FROM site s WHERE s.tenant_id=m.tenant_id AND (s.id=m.site_id OR s.code IN (
 SELECT site_code FROM recovery_stop WHERE tenant_id=m.tenant_id AND review_id=m.review_id)) ORDER BY s.id FOR SHARE;
 NEW.occurred_at:=clock_timestamp();
 -- A refusal records a fact at the current destination even when the remaining schedule is infeasible.
 IF NEW.action='REFUSED' THEN
  IF n.earliest IS NULL OR NEW.occurred_at<n.earliest OR (SELECT count(*) FROM recovery_execution
   WHERE tenant_id=m.tenant_id AND plan_id=n.plan_id AND action='REFUSED')>=128
  THEN RAISE EXCEPTION 'attempt too early or limit reached' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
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
