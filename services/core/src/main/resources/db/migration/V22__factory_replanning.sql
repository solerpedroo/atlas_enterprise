ALTER TABLE machine ADD COLUMN capacity_version integer NOT NULL DEFAULT 1 CHECK(capacity_version>0);
GRANT UPDATE(capacity,capacity_version) ON machine TO atlas_app;
CREATE TABLE factory_replan(
 tenant_id uuid, id uuid, site_id uuid NOT NULL, machine text NOT NULL,
 actor uuid NOT NULL, cause text NOT NULL CHECK(cause IN ('FAULT','MAINTENANCE','CAPACITY')),
 reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 affected uuid[] NOT NULL, frozen uuid[] NOT NULL,
 status text NOT NULL CHECK(status IN ('PENDING','PROPOSED','APPLIED','REVIEW','LIMIT','STALE')),
 run_id uuid, PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,run_id),
 FOREIGN KEY(tenant_id,site_id,machine) REFERENCES machine,
 FOREIGN KEY(tenant_id,actor) REFERENCES membership,
 FOREIGN KEY(tenant_id,site_id,run_id) REFERENCES schedule_run(tenant_id,site_id,id),
 CHECK((status IN ('PROPOSED','APPLIED'))=(run_id IS NOT NULL))
);
CREATE INDEX replans_waiting ON factory_replan(created_at) WHERE status='PENDING';
CREATE INDEX replans_recent ON factory_replan(tenant_id,site_id,created_at DESC);
CREATE TABLE booking_revision(
 tenant_id uuid, run_id uuid, site_id uuid, step_id uuid, prior_machine text NOT NULL,
 prior_start timestamptz NOT NULL, prior_end timestamptz NOT NULL,prior_setup integer NOT NULL,
 PRIMARY KEY(tenant_id,run_id,step_id),
 FOREIGN KEY(tenant_id,site_id,run_id) REFERENCES schedule_approval(tenant_id,site_id,run_id),
 FOREIGN KEY(tenant_id,step_id) REFERENCES machine_booking
);
GRANT SELECT,INSERT ON factory_replan,booking_revision TO atlas_app;
GRANT UPDATE(status,run_id) ON factory_replan TO atlas_app;
GRANT UPDATE(machine,starts_at,ends_at,setup_s) ON machine_booking TO atlas_app;

CREATE FUNCTION lock_started_booking() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM work_order w WHERE w.tenant_id=OLD.tenant_id AND w.id=OLD.order_id AND w.stage='RELEASED')
 THEN RAISE EXCEPTION 'order in execution' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER preserve_execution BEFORE UPDATE ON machine_booking FOR EACH ROW EXECUTE FUNCTION lock_started_booking();
CREATE CONSTRAINT TRIGGER capacity_changed AFTER INSERT ON domain_outbox DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW WHEN(NEW.event_type='CapacityChanged') EXECUTE FUNCTION factory_changed();
