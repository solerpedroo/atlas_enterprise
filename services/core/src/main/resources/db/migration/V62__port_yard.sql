-- Yard custody, 3D stack invariants (support & non-blocked removal), gate-out and ALG-07-YARD runs.
ALTER TABLE gate_event DROP CONSTRAINT gate_event_kind_check;
ALTER TABLE gate_event ADD CONSTRAINT gate_event_kind_check CHECK(kind IN ('ARRIVE','CHECK_IN','GATE_OUT'));

CREATE OR REPLACE VIEW gate_transit AS
 SELECT i.tenant_id,i.trip_id,i.appointment_id,i.container_id,i.load_id,i.dispatched_at,
 CASE WHEN o.id IS NOT NULL THEN 'IN_YARD'
      WHEN a.id IS NULL THEN 'INLAND'
      ELSE 'AT_GATE' END position,
 a.occurred_at arrived_at,k.occurred_at checked_at,
 CASE WHEN a.id IS NOT NULL AND k.id IS NULL AND o.id IS NULL THEN
 row_number() OVER(PARTITION BY e.tenant_id,e.gate_id,e.channel,(a.id IS NOT NULL AND k.id IS NULL AND o.id IS NULL)
 ORDER BY a.occurred_at,a.id) END queue_number,
 o.occurred_at gate_out_at
 FROM dispatched_container i JOIN export_appointment e ON (e.tenant_id,e.id)=(i.tenant_id,i.appointment_id)
 LEFT JOIN gate_event a ON a.tenant_id=e.tenant_id AND a.appointment_id=e.id AND a.kind='ARRIVE'
 LEFT JOIN gate_event k ON k.tenant_id=e.tenant_id AND k.appointment_id=e.id AND k.kind='CHECK_IN'
 LEFT JOIN gate_event o ON o.tenant_id=e.tenant_id AND o.appointment_id=e.id AND o.kind='GATE_OUT';

CREATE OR REPLACE FUNCTION guard_gate_event() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE
 booking export_appointment%ROWTYPE;
 current_trip uuid;
 earliest timestamptz;
 service interval;
 checked timestamptz;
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
 IF NEW.kind='ARRIVE' AND EXISTS(SELECT FROM gate_event WHERE tenant_id=NEW.tenant_id AND appointment_id=NEW.appointment_id AND kind='GATE_OUT')
 THEN RAISE EXCEPTION 'appointment already gated out' USING ERRCODE='23514'; END IF;
 IF NEW.kind='CHECK_IN' AND (
 NEW.occurred_at<booking.starts_at OR NEW.occurred_at+service>booking.ends_at
 OR NOT EXISTS(SELECT FROM gate_transit WHERE tenant_id=NEW.tenant_id AND appointment_id=NEW.appointment_id
 AND arrived_at<=NEW.occurred_at AND gate_out_at IS NULL AND queue_number=1)
 OR EXISTS(SELECT FROM gate_transit t JOIN export_appointment a ON (a.tenant_id,a.id)=(t.tenant_id,t.appointment_id)
 WHERE a.tenant_id=NEW.tenant_id AND a.gate_id=booking.gate_id AND a.channel=booking.channel
 AND t.checked_at IS NOT NULL AND t.gate_out_at IS NULL))
 THEN RAISE EXCEPTION 'gate queue, resource or service window unavailable' USING ERRCODE='23514'; END IF;
 IF NEW.kind='GATE_OUT' THEN
  SELECT occurred_at INTO checked FROM gate_event
  WHERE tenant_id=NEW.tenant_id AND appointment_id=NEW.appointment_id AND kind='CHECK_IN';
  IF checked IS NULL OR NEW.occurred_at<checked
  THEN RAISE EXCEPTION 'gate-out requires prior check-in' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;

CREATE TABLE yard_slot (
 tenant_id uuid NOT NULL,
 site_id uuid NOT NULL,
 block_id uuid NOT NULL,
 bay integer NOT NULL CHECK(bay BETWEEN 1 AND 100),
 row_no integer NOT NULL CHECK(row_no BETWEEN 1 AND 32),
 tier integer NOT NULL CHECK(tier BETWEEN 1 AND 10),
 container_id uuid NOT NULL,
 placed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 actor uuid NOT NULL,
 PRIMARY KEY(tenant_id,site_id,block_id,bay,row_no,tier),
 UNIQUE(tenant_id,container_id),
 FOREIGN KEY(tenant_id,site_id,block_id) REFERENCES port_block(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,site_id,container_id) REFERENCES port_container(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
CREATE INDEX yard_slot_site ON yard_slot(tenant_id,site_id,block_id,bay,row_no,tier);

CREATE FUNCTION guard_yard_slot_place() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE
 blk port_block%ROWTYPE;
 box port_container%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('yard:'||NEW.tenant_id::text||':'||NEW.site_id::text,0));
 SELECT * INTO STRICT blk FROM port_block WHERE tenant_id=NEW.tenant_id AND site_id=NEW.site_id AND id=NEW.block_id;
 SELECT * INTO STRICT box FROM port_container WHERE tenant_id=NEW.tenant_id AND site_id=NEW.site_id AND id=NEW.container_id;
 IF NEW.bay>blk.bays OR NEW.row_no>blk.rows OR NEW.tier>blk.tiers
 OR box.feet<>blk.feet OR box.gross_g>blk.max_gross_g OR box.height_mm>blk.max_height_mm
 THEN RAISE EXCEPTION 'container incompatible with block or address out of bounds' USING ERRCODE='23514'; END IF;
 IF NEW.tier>1 AND NOT EXISTS(
  SELECT FROM yard_slot s WHERE s.tenant_id=NEW.tenant_id AND s.site_id=NEW.site_id
  AND s.block_id=NEW.block_id AND s.bay=NEW.bay AND s.row_no=NEW.row_no AND s.tier=NEW.tier-1)
 THEN RAISE EXCEPTION 'unsupported yard tier without container below' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_yard_slot_place BEFORE INSERT ON yard_slot FOR EACH ROW EXECUTE FUNCTION guard_yard_slot_place();

CREATE FUNCTION guard_yard_slot_remove() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('yard:'||OLD.tenant_id::text||':'||OLD.site_id::text,0));
 IF EXISTS(
  SELECT FROM yard_slot s WHERE s.tenant_id=OLD.tenant_id AND s.site_id=OLD.site_id
  AND s.block_id=OLD.block_id AND s.bay=OLD.bay AND s.row_no=OLD.row_no AND s.tier=OLD.tier+1)
 THEN RAISE EXCEPTION 'cannot remove container under occupied tier' USING ERRCODE='23514'; END IF;
 RETURN OLD;
END $$;
CREATE TRIGGER guard_yard_slot_remove BEFORE DELETE ON yard_slot FOR EACH ROW EXECUTE FUNCTION guard_yard_slot_remove();

CREATE TABLE terminal_move (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 site_id uuid NOT NULL,
 container_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('STORE_DIRECT','GATE_IN_YARD','REHANDLE','TO_BERTH','LOAD_VESSEL')),
 from_stage text NOT NULL CHECK(from_stage IN ('REGISTERED','AT_GATE','IN_YARD','AT_BERTH')),
 to_stage text NOT NULL CHECK(to_stage IN ('IN_YARD','AT_BERTH','ON_VESSEL')),
 from_block_id uuid, from_bay integer, from_row integer, from_tier integer,
 to_block_id uuid, to_bay integer, to_row integer, to_tier integer,
 appointment_id uuid,
 call_id uuid,
 berth_id uuid,
 crane_id uuid,
 actor uuid NOT NULL,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,site_id,container_id) REFERENCES port_container(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
CREATE INDEX terminal_move_site ON terminal_move(tenant_id,site_id,occurred_at DESC,id);
CREATE INDEX terminal_move_container ON terminal_move(tenant_id,container_id,occurred_at,id);

CREATE TABLE yard_run (
 tenant_id uuid, id uuid, site_id uuid NOT NULL, actor uuid NOT NULL,
 request_event uuid NOT NULL, response_event uuid,
 input_hash text NOT NULL CHECK(input_hash ~ '^[0-9a-f]{64}$'),
 state text NOT NULL DEFAULT 'QUEUED' CHECK(state IN ('QUEUED','SUCCEEDED','UNKNOWN','TIMED_OUT')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), finished_at timestamptz, result jsonb,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,site_id,id), UNIQUE(tenant_id,request_event), UNIQUE(tenant_id,response_event),
 FOREIGN KEY(tenant_id,site_id) REFERENCES site,
 FOREIGN KEY(tenant_id,actor) REFERENCES membership,
 FOREIGN KEY(tenant_id,request_event) REFERENCES domain_outbox,
 CHECK((state='QUEUED')=(finished_at IS NULL)),
 CHECK((response_event IS NULL)=(result IS NULL)),
 CHECK((state IN ('QUEUED','TIMED_OUT') AND result IS NULL) OR
 (result IS NOT NULL AND (result->>'inputHash'=input_hash AND CASE state
 WHEN 'SUCCEEDED' THEN result->>'status'='FEASIBLE'
 WHEN 'UNKNOWN' THEN result->>'status'='UNKNOWN'
 WHEN 'TIMED_OUT' THEN result->>'status'='UNKNOWN' ELSE false END) IS TRUE))
);
CREATE INDEX yard_recent ON yard_run(tenant_id,site_id,created_at DESC,id);
CREATE UNIQUE INDEX yard_pending ON yard_run(tenant_id,site_id) WHERE state='QUEUED';

GRANT SELECT,INSERT,DELETE ON yard_slot TO atlas_app;
GRANT SELECT,INSERT ON terminal_move,yard_run TO atlas_app;
GRANT UPDATE(state,result,finished_at,response_event) ON yard_run TO atlas_app;
