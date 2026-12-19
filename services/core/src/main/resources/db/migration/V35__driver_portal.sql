ALTER TABLE membership DROP CONSTRAINT membership_role_check;
ALTER TABLE membership ADD CONSTRAINT membership_role_check
 CHECK(role IN ('ADMIN','AUDITOR','WAREHOUSE','SCHEDULER','CUSTOMER','BUYER','PLANNER','SUPERVISOR','TRANSPORT','DRIVER'));
CREATE TABLE driver_account (
 tenant_id uuid, subject uuid, driver_id uuid NOT NULL,
 PRIMARY KEY(tenant_id,subject),UNIQUE(tenant_id,driver_id),UNIQUE(tenant_id,subject,driver_id),
 FOREIGN KEY(tenant_id,subject) REFERENCES membership,
 FOREIGN KEY(tenant_id,driver_id) REFERENCES fleet_resource
);
ALTER TABLE transport_trip ADD UNIQUE(tenant_id,id,driver_id,vehicle_id);
CREATE TABLE driver_report (
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),trip_id uuid NOT NULL,actor uuid NOT NULL,
 driver_id uuid NOT NULL,vehicle_id uuid NOT NULL,trip_version integer NOT NULL CHECK(trip_version>=3),
 kind text NOT NULL CHECK(kind IN ('CUSTODY','DELAY','BREAKDOWN','ROAD_CLOSED')),
 reason varchar(200) NOT NULL CHECK(length(trim(reason))>0),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,actor,driver_id) REFERENCES driver_account(tenant_id,subject,driver_id),
 FOREIGN KEY(tenant_id,trip_id,driver_id,vehicle_id) REFERENCES transport_trip(tenant_id,id,driver_id,vehicle_id)
);
CREATE UNIQUE INDEX driver_custody ON driver_report(tenant_id,trip_id) WHERE kind='CUSTODY';
CREATE UNIQUE INDEX failed_vehicle ON driver_report(tenant_id,vehicle_id) WHERE kind='BREAKDOWN';
CREATE INDEX driver_history ON driver_report(tenant_id,trip_id,occurred_at DESC,id);
GRANT SELECT ON driver_account TO atlas_app;
GRANT SELECT,INSERT ON driver_report TO atlas_app;

-- Serialize a reported failure and any attempt to reuse the vehicle.
CREATE FUNCTION guard_driver_report() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 PERFORM FROM transport_trip t JOIN fleet_resource r ON r.tenant_id=t.tenant_id AND r.id=t.driver_id AND r.kind='DRIVER'
 JOIN membership m ON m.tenant_id=t.tenant_id AND m.subject=NEW.actor AND m.enabled AND m.role='DRIVER'
 WHERE t.tenant_id=NEW.tenant_id AND t.id=NEW.trip_id AND t.state='DISPATCHED'
 AND t.version=NEW.trip_version FOR UPDATE OF t;
 IF NOT FOUND THEN RAISE EXCEPTION 'trip not dispatched to driver' USING ERRCODE='23514'; END IF;
 IF NEW.kind='BREAKDOWN' THEN
 PERFORM FROM fleet_resource WHERE tenant_id=NEW.tenant_id AND id=NEW.vehicle_id FOR UPDATE;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_driver_report BEFORE INSERT ON driver_report FOR EACH ROW EXECUTE FUNCTION guard_driver_report();

CREATE FUNCTION block_failed_vehicle() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT FROM driver_report WHERE tenant_id=NEW.tenant_id AND vehicle_id=NEW.vehicle_id AND kind='BREAKDOWN')
 THEN RAISE EXCEPTION 'vehicle failure' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
-- AFTER the V33/V34 triggers have locked the fleet rows.
CREATE TRIGGER block_failed_vehicle AFTER INSERT OR UPDATE OF state ON transport_trip
 FOR EACH ROW WHEN(NEW.state IN ('PLANNED','APPROVED','DISPATCHED')) EXECUTE FUNCTION block_failed_vehicle();
