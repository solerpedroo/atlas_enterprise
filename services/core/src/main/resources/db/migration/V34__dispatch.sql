ALTER TABLE sales_order DROP CONSTRAINT sales_order_stage_check,
 ADD CONSTRAINT sales_order_stage_check CHECK(stage IN ('DRAFT','CONFIRMED','CANCELLED','FULFILLING'));
ALTER TABLE pick_task DROP CONSTRAINT pick_task_state_check,DROP CONSTRAINT pick_task_check1,
 ADD CONSTRAINT pick_task_state_check CHECK(state IN ('READY','STAGED','SHORT','CANCELLED','SHIPPED')),
 ADD CONSTRAINT pick_task_transfer_state CHECK(state='CANCELLED' OR (state IN ('STAGED','SHIPPED'))=(transfer_id IS NOT NULL));
ALTER TABLE handling_unit DROP CONSTRAINT handling_unit_state_check,
 ADD CONSTRAINT handling_unit_state_check CHECK(state IN ('SEALED','REOPENED','VOID','SHIPPED'));
ALTER TABLE dock_visit DROP CONSTRAINT dock_visit_state_check,
 ADD CONSTRAINT dock_visit_state_check CHECK(state IN ('QUEUED','READY','CANCELLED','INVALID','SHIPPED'));
ALTER TABLE transport_load DROP CONSTRAINT transport_load_state_check,
 ADD CONSTRAINT transport_load_state_check CHECK(state IN ('DRAFT','CANCELLED','INVALID','SHIPPED'));
ALTER TABLE transport_trip DROP CONSTRAINT transport_trip_state_check,
 ADD CONSTRAINT transport_trip_state_check CHECK(state IN ('PLANNED','CANCELLED','APPROVED','DISPATCHED')),
 ADD COLUMN dispatched_at timestamptz,
 ADD CONSTRAINT dispatch_time CHECK((state='DISPATCHED')=(dispatched_at IS NOT NULL) AND
 (dispatched_at IS NULL OR (starts_at<=dispatched_at AND dispatched_at<ends_at)));
GRANT UPDATE(dispatched_at) ON transport_trip TO atlas_app;

-- SHIP is irreversible through cancellation. Every dispatched pick has exactly one debit.
CREATE TABLE trip_shipment (
 tenant_id uuid, trip_id uuid NOT NULL, task_id uuid, movement_id uuid NOT NULL,
 PRIMARY KEY(tenant_id,task_id),UNIQUE(tenant_id,movement_id),
 FOREIGN KEY(tenant_id,trip_id) REFERENCES transport_trip,
 FOREIGN KEY(tenant_id,task_id) REFERENCES pick_task,
 FOREIGN KEY(tenant_id,movement_id) REFERENCES stock_movement
);
CREATE INDEX shipment_trip ON trip_shipment(tenant_id,trip_id);
CREATE UNIQUE INDEX shipment_once ON stock_movement(tenant_id,reference) WHERE kind='SHIP';
GRANT SELECT,INSERT ON trip_shipment TO atlas_app;

CREATE OR REPLACE FUNCTION release_pick_tasks() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 UPDATE pick_task SET state='CANCELLED',version=version+1 WHERE tenant_id=NEW.tenant_id
 AND reservation_id=NEW.id AND state NOT IN ('CANCELLED','SHIPPED');
 RETURN NEW;
END $$;

-- Preserve V33 checks on all other transitions. Active custody is checked separately from the booked interval.
CREATE OR REPLACE VIEW fleet_assignment AS
 SELECT tenant_id,vehicle_id resource_id,starts_at,
 ends_at,id trip_id
 FROM transport_trip WHERE state IN ('APPROVED','DISPATCHED')
 UNION ALL
 SELECT tenant_id,driver_id,starts_at,ends_at,id
 FROM transport_trip WHERE state IN ('APPROVED','DISPATCHED');
DROP TRIGGER guard_trip ON transport_trip;
CREATE TRIGGER guard_trip BEFORE INSERT OR UPDATE ON transport_trip FOR EACH ROW
 WHEN(NEW.state<>'DISPATCHED') EXECUTE FUNCTION guard_trip();
CREATE FUNCTION guard_dispatch() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF TG_OP<>'UPDATE' OR OLD.state<>'APPROVED' OR NEW.version<>OLD.version+1
 THEN RAISE EXCEPTION 'invalid dispatch transition' USING ERRCODE='23514'; END IF;
 PERFORM FROM fleet_resource WHERE tenant_id=NEW.tenant_id AND id IN (NEW.vehicle_id,NEW.driver_id) ORDER BY id FOR UPDATE;
 NEW.dispatched_at:=clock_timestamp();
 IF NOT EXISTS(SELECT FROM route_pair p
 JOIN fleet_resource v ON v.tenant_id=p.tenant_id AND v.id=p.vehicle_id AND v.version=p.vehicle_version
 JOIN fleet_resource d ON d.tenant_id=p.tenant_id AND d.id=p.driver_id AND d.version=p.driver_version
 JOIN fleet_calendar w ON w.tenant_id=p.tenant_id AND w.id=p.shift_id AND NOT w.cancelled
 WHERE p.tenant_id=NEW.tenant_id AND p.run_id=NEW.run_id AND p.vehicle_id=NEW.vehicle_id AND p.driver_id=NEW.driver_id)
 OR NOT EXISTS(SELECT FROM trip_stop WHERE tenant_id=NEW.tenant_id AND trip_id=NEW.id AND kind='PICKUP')
 OR EXISTS(SELECT FROM trip_stop p JOIN dock_visit v ON v.tenant_id=p.tenant_id AND v.id=p.visit_id
 JOIN dock_slot w ON w.tenant_id=v.tenant_id AND w.id=v.slot_id
 WHERE p.tenant_id=NEW.tenant_id AND p.trip_id=NEW.id AND p.kind='PICKUP'
 AND (v.state<>'READY' OR w.cancelled OR NEW.dispatched_at<w.starts_at OR NEW.dispatched_at>=w.ends_at))
 OR NEW.dispatched_at >= (SELECT max(ends_at) FROM trip_stop WHERE tenant_id=NEW.tenant_id AND trip_id=NEW.id AND kind='PICKUP')
 OR EXISTS(SELECT FROM transport_trip WHERE tenant_id=NEW.tenant_id AND state='DISPATCHED'
 AND (driver_id=NEW.driver_id OR vehicle_id=NEW.vehicle_id))
 OR EXISTS(SELECT FROM fleet_assignment a WHERE a.tenant_id=NEW.tenant_id AND a.trip_id<>NEW.id
 AND a.resource_id IN (NEW.driver_id,NEW.vehicle_id) AND a.starts_at<NEW.ends_at AND a.ends_at>NEW.starts_at)
 THEN RAISE EXCEPTION 'dispatch outside of valid window' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_dispatch BEFORE INSERT OR UPDATE ON transport_trip FOR EACH ROW
 WHEN(NEW.state='DISPATCHED') EXECUTE FUNCTION guard_dispatch();
