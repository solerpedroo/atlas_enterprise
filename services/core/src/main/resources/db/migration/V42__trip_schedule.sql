-- Wait at the next destination. Do not rewrite the original route or the driver's events.
CREATE TABLE trip_retime(
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),trip_id uuid NOT NULL,revision integer NOT NULL CHECK(revision BETWEEN 1 AND 100),
 trip_version integer NOT NULL CHECK(trip_version>=4),seq integer NOT NULL,
 wait_s integer NOT NULL CHECK(wait_s BETWEEN 1 AND 86400),actor uuid NOT NULL,
 reason varchar(200) NOT NULL CHECK(length(trim(reason))>0),
 approved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,trip_id,revision),
 FOREIGN KEY(tenant_id,trip_id,seq) REFERENCES trip_stop, FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
CREATE VIEW trip_schedule AS
 SELECT t.tenant_id,t.id,t.starts_at,t.ends_at+make_interval(secs=>r.delay_s) ends_at,r.revision
 FROM transport_trip t CROSS JOIN LATERAL (
 SELECT coalesce(sum(a.wait_s),0) delay_s,coalesce(max(a.revision),0) revision
 FROM trip_retime a WHERE a.tenant_id=t.tenant_id AND a.trip_id=t.id) r;
CREATE VIEW scheduled_stop AS
 SELECT s.tenant_id,s.trip_id,s.run_id,s.seq,s.visit_id,s.kind,s.site_code,s.state,
 s.arrival_at+make_interval(secs=>r.before_s) arrival_at,
 s.service_at+make_interval(secs=>r.delay_s) service_at,s.ends_at+make_interval(secs=>r.delay_s) ends_at
 FROM trip_stop s CROSS JOIN LATERAL (
 SELECT coalesce(sum(a.wait_s) FILTER(WHERE a.seq<s.seq),0) before_s,coalesce(sum(a.wait_s),0) delay_s
 FROM trip_retime a WHERE a.tenant_id=s.tenant_id AND a.trip_id=s.trip_id AND a.seq<=s.seq) r;
CREATE OR REPLACE VIEW fleet_assignment AS
 SELECT t.tenant_id,resource.id resource_id,t.starts_at,a.ends_at,t.id trip_id
 FROM transport_trip t JOIN trip_schedule a USING(tenant_id,id)
 CROSS JOIN LATERAL (VALUES(t.vehicle_id),(t.driver_id)) resource(id)
 WHERE t.state IN ('APPROVED','DISPATCHED','IN_TRANSIT');
GRANT SELECT,INSERT ON trip_retime TO atlas_app;
GRANT SELECT ON trip_schedule,scheduled_stop TO atlas_app;

CREATE FUNCTION guard_trip_retime() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE
 t transport_trip%ROWTYPE;
 a trip_schedule%ROWTYPE;
 extra interval := make_interval(secs=>NEW.wait_s);
 finish timestamptz;
BEGIN
 SELECT * INTO STRICT t FROM transport_trip WHERE tenant_id=NEW.tenant_id AND id=NEW.trip_id FOR UPDATE;
 PERFORM FROM fleet_resource WHERE tenant_id=t.tenant_id AND id IN (t.vehicle_id,t.driver_id) ORDER BY id FOR UPDATE;
 SELECT * INTO STRICT a FROM trip_schedule WHERE tenant_id=t.tenant_id AND id=t.id;
 finish:=a.ends_at+extra;
 IF t.state<>'IN_TRANSIT' OR t.version<>NEW.trip_version OR a.revision+1<>NEW.revision
 OR NOT EXISTS(SELECT FROM membership m JOIN site_grant g USING(tenant_id,subject)
   WHERE m.tenant_id=t.tenant_id AND m.subject=NEW.actor AND m.enabled AND m.role IN ('ADMIN','TRANSPORT') AND g.site_id=t.site_id)
 OR NOT EXISTS(SELECT FROM scheduled_stop s WHERE s.tenant_id=t.tenant_id AND s.trip_id=t.id
   AND s.seq=NEW.seq AND s.kind='DROPOFF' AND s.state='PENDING' AND s.service_at+extra>clock_timestamp())
 OR EXISTS(SELECT FROM trip_stop s WHERE s.tenant_id=t.tenant_id AND s.trip_id=t.id AND
   ((s.seq<NEW.seq AND s.state<>'DELIVERED') OR (s.seq>=NEW.seq AND (s.kind<>'DROPOFF' OR s.state<>'PENDING'))))
 THEN RAISE EXCEPTION 'stale schedule or executed stop' USING ERRCODE='23514'; END IF;

 IF finish>t.starts_at+interval '24 hours'
 OR EXISTS(SELECT FROM open_incident WHERE tenant_id=t.tenant_id AND trip_id=t.id AND kind IN ('BREAKDOWN','ROAD_CLOSED'))
 OR NOT EXISTS(SELECT FROM route_pair p JOIN fleet_calendar w ON w.tenant_id=p.tenant_id AND w.id=p.shift_id
   WHERE p.tenant_id=t.tenant_id AND p.run_id=t.run_id AND p.vehicle_id=t.vehicle_id AND p.driver_id=t.driver_id
   AND w.resource_id=t.driver_id AND w.kind='SHIFT' AND NOT w.cancelled AND w.starts_at<=t.starts_at AND w.ends_at>=finish
   AND (w.break_start IS NULL OR w.break_start>=finish OR w.break_end<=t.starts_at))
 OR EXISTS(SELECT FROM fleet_calendar WHERE tenant_id=t.tenant_id AND resource_id IN (t.driver_id,t.vehicle_id)
   AND NOT cancelled AND kind IN ('MAINTENANCE','ABSENCE') AND starts_at<finish AND ends_at>t.starts_at)
 OR EXISTS(SELECT FROM fleet_assignment WHERE tenant_id=t.tenant_id AND trip_id<>t.id AND resource_id IN (t.driver_id,t.vehicle_id)
   AND starts_at<finish AND ends_at>t.starts_at)
 THEN RAISE EXCEPTION 'schedule conflict' USING ERRCODE='23514'; END IF;

 -- Both the frozen window and the current receiving hours must allow the revised service.
 PERFORM FROM site s JOIN trip_stop p ON p.tenant_id=s.tenant_id AND p.site_code=s.code
 WHERE p.tenant_id=t.tenant_id AND p.trip_id=t.id AND p.seq>=NEW.seq ORDER BY s.id FOR SHARE OF s;
 IF EXISTS(
 SELECT FROM scheduled_stop p WHERE p.tenant_id=t.tenant_id AND p.trip_id=t.id AND p.seq>=NEW.seq AND NOT EXISTS(
   SELECT FROM site s JOIN route_visit v ON v.tenant_id=s.tenant_id AND v.visit_id=p.visit_id AND v.run_id=t.run_id
   JOIN route_run r ON r.tenant_id=v.tenant_id AND r.id=v.run_id
   JOIN domain_outbox q ON q.tenant_id=r.tenant_id AND q.event_id=r.request_event
   CROSS JOIN LATERAL jsonb_array_elements((q.payload->>'snapshot')::jsonb#>'{problem,shipments}') h
   WHERE s.tenant_id=t.tenant_id AND s.code=p.site_code AND s.active AND h->>'id'=p.visit_id::text
   AND p.ends_at+extra<=r.origin+make_interval(secs=>(h#>>'{dropoff,window,endS}')::int)
   AND position(extract(isodow from v.delivery_day)::int::text in s.weekdays)>0
   AND ((p.service_at+extra) AT TIME ZONE s.zone)>=v.delivery_day+s.opens
   AND ((p.ends_at+extra) AT TIME ZONE s.zone)<=v.delivery_day+s.closes))
 THEN RAISE EXCEPTION 'destination closed' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_trip_retime BEFORE INSERT ON trip_retime FOR EACH ROW EXECUTE FUNCTION guard_trip_retime();
