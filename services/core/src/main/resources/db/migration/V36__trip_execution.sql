-- Actual milestones are separate from the immutable schedule.
ALTER TABLE transport_trip DROP CONSTRAINT transport_trip_state_check,DROP CONSTRAINT dispatch_time,
 ADD CONSTRAINT transport_trip_state_check CHECK(state IN ('PLANNED','CANCELLED','APPROVED','DISPATCHED','IN_TRANSIT','COMPLETED')),
 ADD CONSTRAINT dispatch_time CHECK((state IN ('DISPATCHED','IN_TRANSIT','COMPLETED'))=(dispatched_at IS NOT NULL)
 AND (dispatched_at IS NULL OR (starts_at<=dispatched_at AND dispatched_at<ends_at)));
ALTER TABLE trip_stop DROP CONSTRAINT trip_stop_state_check,
 ADD CONSTRAINT trip_stop_state_check CHECK(state IN ('PENDING','ARRIVED','SERVICING','FAILED','DELIVERED'));
ALTER TABLE sales_order DROP CONSTRAINT sales_order_stage_check,
 ADD CONSTRAINT sales_order_stage_check CHECK(stage IN ('DRAFT','CONFIRMED','CANCELLED','FULFILLING','PARTIALLY_DELIVERED','DELIVERED'));
GRANT UPDATE(state) ON trip_stop TO atlas_app;

CREATE TABLE trip_execution(
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),trip_id uuid NOT NULL,trip_version int NOT NULL CHECK(trip_version>=4),
 actor uuid NOT NULL,seq int,action text NOT NULL CHECK(action IN ('DEPART','ARRIVE','SERVICE','FAIL','DELIVER','COMPLETE')),
 reason varchar(200) NOT NULL CHECK(length(trim(reason))>0), proof varchar(64),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,trip_id,trip_version),
 FOREIGN KEY(tenant_id,actor) REFERENCES driver_account,
 FOREIGN KEY(tenant_id,trip_id) REFERENCES transport_trip,
 FOREIGN KEY(tenant_id,trip_id,seq) REFERENCES trip_stop,
 CHECK((seq IS NULL)=(action IN ('DEPART','COMPLETE'))),
 CHECK((proof IS NOT NULL)=(action='DELIVER') AND (proof IS NULL OR proof ~ '^POD-[A-Z0-9-]{4,60}$')),
 UNIQUE(tenant_id,proof)
);
CREATE TABLE delivery_unit(
 tenant_id uuid,unit_id uuid,execution_id uuid NOT NULL,
 PRIMARY KEY(tenant_id,unit_id),
 FOREIGN KEY(tenant_id,execution_id) REFERENCES trip_execution,
 FOREIGN KEY(tenant_id,unit_id) REFERENCES handling_unit
);
CREATE INDEX delivery_receipt ON delivery_unit(tenant_id,execution_id);
GRANT SELECT,INSERT ON trip_execution,delivery_unit TO atlas_app;

CREATE VIEW delivered_line AS
 SELECT r.tenant_id,r.order_line_id,sum(p.quantity)::bigint delivered
 FROM delivery_unit d JOIN packed_line p ON p.tenant_id=d.tenant_id AND p.unit_id=d.unit_id
 JOIN pick_task t ON t.tenant_id=p.tenant_id AND t.id=p.task_id
 JOIN reservation r ON r.tenant_id=t.tenant_id AND r.id=t.reservation_id
 GROUP BY r.tenant_id,r.order_line_id;
GRANT SELECT ON delivered_line TO atlas_app;

CREATE FUNCTION guard_delivery_unit() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM trip_execution e JOIN transport_trip t ON e.tenant_id=t.tenant_id AND e.trip_id=t.id
 JOIN trip_stop s ON e.tenant_id=s.tenant_id AND e.trip_id=s.trip_id AND e.seq=s.seq
 JOIN transport_load_unit u ON u.tenant_id=t.tenant_id AND u.load_id=t.load_id AND u.visit_id=s.visit_id
 JOIN handling_unit h ON u.tenant_id=h.tenant_id AND u.unit_id=h.id
 WHERE e.tenant_id=NEW.tenant_id AND e.id=NEW.execution_id AND e.action='DELIVER'
 AND t.state='IN_TRANSIT' AND e.trip_version=t.version+1 AND s.kind='DROPOFF' AND s.state='SERVICING'
 AND u.unit_id=NEW.unit_id AND u.released AND h.state='SHIPPED'
 AND EXISTS(SELECT FROM packed_line p WHERE p.tenant_id=h.tenant_id AND p.unit_id=h.id))
 THEN RAISE EXCEPTION 'unit not on this delivery' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_delivery_unit BEFORE INSERT ON delivery_unit FOR EACH ROW EXECUTE FUNCTION guard_delivery_unit();

CREATE OR REPLACE VIEW fleet_assignment AS
 SELECT tenant_id,vehicle_id resource_id,starts_at,ends_at,id trip_id FROM transport_trip
 WHERE state IN ('APPROVED','DISPATCHED','IN_TRANSIT')
 UNION ALL
 SELECT tenant_id,driver_id,starts_at,ends_at,id FROM transport_trip
 WHERE state IN ('APPROVED','DISPATCHED','IN_TRANSIT');
-- A booking may end before the actual return. Hold both resources until completion.
CREATE UNIQUE INDEX active_trip_vehicle ON transport_trip(tenant_id,vehicle_id) WHERE state IN ('DISPATCHED','IN_TRANSIT');
CREATE UNIQUE INDEX active_trip_driver ON transport_trip(tenant_id,driver_id) WHERE state IN ('DISPATCHED','IN_TRANSIT');

DROP TRIGGER guard_trip ON transport_trip;
CREATE TRIGGER guard_trip BEFORE INSERT OR UPDATE ON transport_trip FOR EACH ROW
 WHEN(NEW.state NOT IN ('DISPATCHED','IN_TRANSIT','COMPLETED')) EXECUTE FUNCTION guard_trip();

CREATE FUNCTION guard_execution() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF TG_OP<>'UPDATE' OR OLD.state NOT IN ('DISPATCHED','IN_TRANSIT') OR NEW.version<>OLD.version+1
 OR NEW.dispatched_at IS DISTINCT FROM OLD.dispatched_at
 OR NOT EXISTS(SELECT FROM driver_report WHERE tenant_id=NEW.tenant_id AND trip_id=NEW.id AND kind='CUSTODY')
 OR EXISTS(SELECT FROM driver_report WHERE tenant_id=NEW.tenant_id AND vehicle_id=NEW.vehicle_id AND kind='BREAKDOWN')
 OR NOT EXISTS(SELECT FROM trip_execution e JOIN driver_account a ON a.tenant_id=e.tenant_id AND a.subject=e.actor
 JOIN membership m ON m.tenant_id=a.tenant_id AND m.subject=a.subject AND m.enabled AND m.role='DRIVER'
 WHERE e.tenant_id=NEW.tenant_id AND e.trip_id=NEW.id AND e.trip_version=NEW.version AND a.driver_id=NEW.driver_id
 AND (e.action='DEPART')=(OLD.state='DISPATCHED') AND (e.action='COMPLETE')=(NEW.state='COMPLETED'))
 OR EXISTS(SELECT FROM trip_stop WHERE tenant_id=NEW.tenant_id AND trip_id=NEW.id AND state<>'DELIVERED'
 AND (kind='PICKUP' OR NEW.state='COMPLETED'))
 OR (NEW.state='COMPLETED' AND EXISTS(SELECT FROM transport_load_unit u WHERE u.tenant_id=NEW.tenant_id
 AND u.load_id=NEW.load_id AND NOT EXISTS(SELECT FROM delivery_unit d WHERE d.tenant_id=u.tenant_id AND d.unit_id=u.unit_id)))
 THEN RAISE EXCEPTION 'invalid trip execution' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_execution BEFORE INSERT OR UPDATE ON transport_trip FOR EACH ROW
 WHEN(NEW.state IN ('IN_TRANSIT','COMPLETED')) EXECUTE FUNCTION guard_execution();

CREATE OR REPLACE FUNCTION guard_driver_report() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 PERFORM FROM transport_trip t JOIN fleet_resource r ON r.tenant_id=t.tenant_id AND r.id=t.driver_id AND r.kind='DRIVER'
 JOIN membership m ON m.tenant_id=t.tenant_id AND m.subject=NEW.actor AND m.enabled AND m.role='DRIVER'
 WHERE t.tenant_id=NEW.tenant_id AND t.id=NEW.trip_id AND (t.state='DISPATCHED' OR (t.state='IN_TRANSIT' AND NEW.kind<>'CUSTODY'))
 AND t.version=NEW.trip_version FOR UPDATE OF t;
 IF NOT FOUND THEN RAISE EXCEPTION 'trip not dispatched to driver' USING ERRCODE='23514'; END IF;
 IF NEW.kind='BREAKDOWN' THEN
 PERFORM FROM fleet_resource WHERE tenant_id=NEW.tenant_id AND id=NEW.vehicle_id FOR UPDATE;
 END IF;
 RETURN NEW;
END $$;
