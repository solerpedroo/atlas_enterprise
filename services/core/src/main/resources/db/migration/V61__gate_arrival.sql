-- Each command records one physical observation. No timestamp is accepted from the browser.
CREATE TABLE gate_event (
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),terminal_id uuid NOT NULL,appointment_id uuid NOT NULL,
 actor uuid NOT NULL,kind text NOT NULL CHECK(kind IN ('ARRIVE','CHECK_IN')),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,appointment_id,kind),
 FOREIGN KEY(tenant_id,terminal_id,appointment_id) REFERENCES export_appointment(tenant_id,terminal_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
GRANT SELECT,INSERT ON gate_event TO atlas_app;

ALTER VIEW inland_container RENAME TO dispatched_container;
CREATE VIEW gate_transit AS
 SELECT i.tenant_id,i.trip_id,i.appointment_id,i.container_id,i.load_id,i.dispatched_at,
 CASE WHEN a.id IS NULL THEN 'INLAND' ELSE 'AT_GATE' END position,
 a.occurred_at arrived_at,k.occurred_at checked_at,
 CASE WHEN a.id IS NOT NULL AND k.id IS NULL THEN
 row_number() OVER(PARTITION BY e.tenant_id,e.gate_id,e.channel,(a.id IS NOT NULL AND k.id IS NULL)
 ORDER BY a.occurred_at,a.id) END queue_number
 FROM dispatched_container i JOIN export_appointment e ON (e.tenant_id,e.id)=(i.tenant_id,i.appointment_id)
 LEFT JOIN gate_event a ON a.tenant_id=e.tenant_id AND a.appointment_id=e.id AND a.kind='ARRIVE'
 LEFT JOIN gate_event k ON k.tenant_id=e.tenant_id AND k.appointment_id=e.id AND k.kind='CHECK_IN';
CREATE VIEW inland_container AS SELECT tenant_id,trip_id,appointment_id,container_id,load_id,dispatched_at,position
 FROM gate_transit WHERE position='INLAND';
GRANT SELECT ON gate_transit,inland_container TO atlas_app;

CREATE FUNCTION guard_gate_event() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE
 booking export_appointment%ROWTYPE;
 current_trip uuid;
 earliest timestamptz;
 service interval;
BEGIN
 SELECT * INTO STRICT booking FROM export_appointment WHERE tenant_id=NEW.tenant_id AND id=NEW.appointment_id;
 PERFORM pg_advisory_xact_lock(hashtextextended('gate:'||booking.gate_id::text||':'||booking.channel::text,0));
 SELECT t.id INTO current_trip FROM dispatched_container i JOIN transport_trip t
 ON (t.tenant_id,t.id)=(i.tenant_id,i.trip_id)
 WHERE i.tenant_id=NEW.tenant_id AND i.appointment_id=NEW.appointment_id AND t.state='IN_TRANSIT' FOR UPDATE OF t;
 IF NOT FOUND OR NOT EXISTS(SELECT FROM membership m JOIN site_grant g USING(tenant_id,subject)
 JOIN site s ON (s.tenant_id,s.id)=(g.tenant_id,g.site_id)
 WHERE m.tenant_id=NEW.tenant_id AND m.subject=NEW.actor AND m.enabled AND m.role IN ('ADMIN','PORT_OPERATOR')
 AND s.active AND s.id=booking.terminal_id)
 OR EXISTS(SELECT FROM open_incident WHERE tenant_id=NEW.tenant_id AND trip_id=current_trip AND kind IN ('BREAKDOWN','ROAD_CLOSED'))
 THEN RAISE EXCEPTION 'gate trip or operator unavailable' USING ERRCODE='23514'; END IF;
 SELECT x.occurred_at+(min(s.arrival_at) FILTER(WHERE s.kind='DROPOFF')-max(s.ends_at) FILTER(WHERE s.kind='PICKUP')),
 max(s.ends_at-s.service_at) FILTER(WHERE s.kind='DROPOFF') INTO earliest,service
 FROM trip_execution x JOIN trip_stop s USING(tenant_id,trip_id)
 WHERE x.tenant_id=NEW.tenant_id AND x.trip_id=current_trip AND x.action='DEPART' GROUP BY x.occurred_at;
 NEW.occurred_at:=clock_timestamp();
 IF earliest IS NULL OR service IS NULL OR NEW.occurred_at<earliest
 THEN RAISE EXCEPTION 'gate arrival before road travel' USING ERRCODE='23514'; END IF;
 IF NEW.kind='CHECK_IN' AND (
 NEW.occurred_at<booking.starts_at OR NEW.occurred_at+service>booking.ends_at
 OR NOT EXISTS(SELECT FROM gate_transit WHERE tenant_id=NEW.tenant_id AND appointment_id=NEW.appointment_id
 AND arrived_at<=NEW.occurred_at AND queue_number=1)
 OR EXISTS(SELECT FROM gate_transit t JOIN export_appointment a ON (a.tenant_id,a.id)=(t.tenant_id,t.appointment_id)
 WHERE a.tenant_id=NEW.tenant_id AND a.gate_id=booking.gate_id AND a.channel=booking.channel AND t.checked_at IS NOT NULL))
 THEN RAISE EXCEPTION 'gate queue, resource or service window unavailable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_gate_event BEFORE INSERT ON gate_event FOR EACH ROW EXECUTE FUNCTION guard_gate_event();
