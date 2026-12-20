-- Execute an approved recovery without reopening the failed trip or debiting stock.
CREATE TABLE recovery_execution(
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),plan_id uuid NOT NULL,actor uuid NOT NULL,
 version int NOT NULL CHECK(version BETWEEN 1 AND 194),seq int CHECK(seq BETWEEN 1 AND 128),
 action text NOT NULL CHECK(action IN ('DEPART','ARRIVE','SERVICE','DELIVER','COMPLETE')),
 reason varchar(200) NOT NULL CHECK(length(trim(reason))>0),proof varchar(64),
 labels text[] NOT NULL DEFAULT '{}',occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,plan_id,version), UNIQUE(tenant_id,plan_id,seq,action),
 FOREIGN KEY(tenant_id,plan_id) REFERENCES recovery_review,
 FOREIGN KEY(tenant_id,actor) REFERENCES driver_account,
 CHECK((seq IS NULL)=(action IN ('DEPART','COMPLETE'))),
 CHECK((proof IS NOT NULL)=(action='DELIVER') AND (proof IS NULL OR proof ~ '^POD-[A-Z0-9-]{4,60}$')),
 CHECK((action='DELIVER')=(cardinality(labels)>0) AND cardinality(labels)<=200)
);
GRANT SELECT,INSERT ON recovery_execution TO atlas_app;

-- Serialize proof codes across both kinds of receipt, including historical data.
CREATE TABLE delivery_proof(
 tenant_id uuid,proof varchar(64),execution_id uuid,recovery_id uuid,
 PRIMARY KEY(tenant_id,proof),CHECK(num_nonnulls(execution_id,recovery_id)=1),
 FOREIGN KEY(tenant_id,execution_id) REFERENCES trip_execution,
 FOREIGN KEY(tenant_id,recovery_id) REFERENCES recovery_execution
);
INSERT INTO delivery_proof(tenant_id,proof,execution_id)
 SELECT tenant_id,proof,id FROM trip_execution WHERE action='DELIVER';
GRANT SELECT ON delivery_proof TO atlas_app;
CREATE FUNCTION index_delivery_proof() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 INSERT INTO delivery_proof(tenant_id,proof,execution_id,recovery_id)
 VALUES(NEW.tenant_id,NEW.proof,CASE WHEN TG_TABLE_NAME='trip_execution' THEN NEW.id END,
 CASE WHEN TG_TABLE_NAME='recovery_execution' THEN NEW.id END);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION index_delivery_proof() FROM PUBLIC;
CREATE TRIGGER index_trip_proof AFTER INSERT ON trip_execution FOR EACH ROW
 WHEN(NEW.action='DELIVER') EXECUTE FUNCTION index_delivery_proof();
CREATE TRIGGER index_recovery_proof AFTER INSERT ON recovery_execution FOR EACH ROW
 WHEN(NEW.action='DELIVER') EXECUTE FUNCTION index_delivery_proof();

-- Both paths use the same tenant + handling unit primary key and delivered_line.
ALTER TABLE delivery_unit ALTER COLUMN execution_id DROP NOT NULL,ADD COLUMN recovery_id uuid,
 ADD FOREIGN KEY(tenant_id,recovery_id) REFERENCES recovery_execution,
 ADD CHECK(num_nonnulls(execution_id,recovery_id)=1);
CREATE INDEX recovery_receipt ON delivery_unit(tenant_id,recovery_id) WHERE recovery_id IS NOT NULL;
DROP TRIGGER guard_delivery_unit ON delivery_unit;
CREATE TRIGGER guard_delivery_unit BEFORE INSERT ON delivery_unit FOR EACH ROW
 WHEN(NEW.execution_id IS NOT NULL) EXECUTE FUNCTION guard_delivery_unit();

-- Preserve the original handover manifest even after a recovery receipt.
CREATE OR REPLACE VIEW rescue_manifest AS
 SELECT m.tenant_id,m.review_id,h.id unit_id,c.unit_version,h.gross_g,
 (pose->>'x')::int+(v.width_mm-o.width_mm)/2 x,(pose->>'y')::int y,(pose->>'z')::int z,
 (pose->>'widthMm')::int width_mm,(pose->>'heightMm')::int height_mm,
 (pose->>'depthMm')::int depth_mm,pose->>'rotation' rotation,position_no
 FROM rescue_mission m JOIN transport_trip t ON t.tenant_id=m.tenant_id AND t.id=m.trip_id
 JOIN trip_failure f ON f.tenant_id=t.tenant_id AND f.trip_id=t.id
 JOIN fleet_resource v ON v.tenant_id=m.tenant_id AND v.id=m.vehicle_id
 JOIN fleet_resource o ON o.tenant_id=m.tenant_id AND o.id=t.vehicle_id
 JOIN cargo_run a ON a.tenant_id=t.tenant_id AND a.id=t.cargo_id AND a.load_id=t.load_id AND a.state='SUCCEEDED'
 CROSS JOIN LATERAL jsonb_array_elements(a.result#>'{proposal,placements}') WITH ORDINALITY p(pose,position_no)
 JOIN transport_load_unit u ON u.tenant_id=t.tenant_id AND u.load_id=t.load_id AND u.unit_id=(pose->>'id')::uuid AND u.released
 JOIN dock_check c ON c.tenant_id=u.tenant_id AND c.visit_id=u.visit_id AND c.unit_id=u.unit_id AND c.verified_at IS NOT NULL
 JOIN handling_unit h ON h.tenant_id=c.tenant_id AND h.id=c.unit_id AND h.state='SHIPPED' AND h.version=c.unit_version+1
 WHERE h.id=ANY(f.retained) AND h.temperature=v.temperature AND v.temperature=o.temperature
 AND v.width_mm>=o.width_mm AND v.height_mm>=o.height_mm AND v.depth_mm>=o.depth_mm AND v.payload_g>=o.payload_g
 AND NOT EXISTS(SELECT FROM jsonb_array_elements_text(pose->'supportIds') support WHERE NOT (support::uuid=ANY(f.retained)))
 AND NOT EXISTS(SELECT FROM delivery_unit d WHERE d.tenant_id=h.tenant_id AND d.unit_id=h.id AND d.execution_id IS NOT NULL);

CREATE VIEW recovery_parcel AS
 SELECT m.tenant_id,m.review_id,m.unit_id,p.seq,v.order_id,
 concat('ATLAS-HU-',m.unit_id,'-V',m.unit_version) label,d.recovery_id receipt
 FROM rescue_manifest m JOIN rescue_mission r USING(tenant_id,review_id)
 JOIN transport_trip t ON t.tenant_id=m.tenant_id AND t.id=r.trip_id
 JOIN transport_load_unit u ON u.tenant_id=m.tenant_id AND u.load_id=t.load_id AND u.unit_id=m.unit_id AND u.released
 JOIN recovery_stop p ON p.tenant_id=m.tenant_id AND p.review_id=m.review_id AND p.visit_id=u.visit_id
 JOIN dock_visit v ON v.tenant_id=p.tenant_id AND v.id=p.visit_id
 LEFT JOIN delivery_unit d ON d.tenant_id=m.tenant_id AND d.unit_id=m.unit_id;

CREATE VIEW recovery_next AS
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
 WHEN stop IS NULL THEN 'COMPLETE' WHEN action='ARRIVE' THEN 'SERVICE'
 WHEN action='SERVICE' THEN 'DELIVER' ELSE 'ARRIVE' END next_action,
 CASE WHEN action IS NOT NULL THEN (stop->>'seq')::int END seq,
 CASE WHEN action IS NULL THEN departure WHEN action='COMPLETE' THEN NULL
 WHEN stop IS NULL THEN occurred_at+make_interval(secs=>coalesce((plan#>>'{back,seconds}')::int,0))
 WHEN action='ARRIVE' THEN greatest(occurred_at,(stop->>'serviceAt')::timestamptz)
 WHEN action='SERVICE' THEN occurred_at+((stop->>'endsAt')::timestamptz-(stop->>'serviceAt')::timestamptz)
 ELSE occurred_at+make_interval(secs=>(stop#>>'{path,seconds}')::int) END earliest,
 coalesce((stop->>'packages')::int,0) packages
 FROM stage;
GRANT SELECT ON recovery_parcel,recovery_next TO atlas_app;

CREATE FUNCTION guard_recovery_execution() RETURNS trigger LANGUAGE plpgsql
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
 ((trip_id=m.trip_id AND kind='ROAD_CLOSED') OR (vehicle_id=m.vehicle_id AND kind='BREAKDOWN')))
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
CREATE TRIGGER guard_recovery_execution BEFORE INSERT ON recovery_execution FOR EACH ROW EXECUTE FUNCTION guard_recovery_execution();

CREATE FUNCTION guard_recovery_unit() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM recovery_execution e JOIN recovery_review a ON a.tenant_id=e.tenant_id AND a.id=e.plan_id
 JOIN recovery_parcel p ON p.tenant_id=a.tenant_id AND p.review_id=a.review_id AND p.seq=e.seq
 WHERE e.tenant_id=NEW.tenant_id AND e.id=NEW.recovery_id AND e.action='DELIVER' AND p.unit_id=NEW.unit_id
 AND p.label=ANY(e.labels) AND p.receipt IS NULL)
 THEN RAISE EXCEPTION 'wrong recovery receipt' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_recovery_unit BEFORE INSERT ON delivery_unit FOR EACH ROW
 WHEN(NEW.recovery_id IS NOT NULL) EXECUTE FUNCTION guard_recovery_unit();
