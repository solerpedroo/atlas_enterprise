ALTER TABLE schedule_run ADD UNIQUE(tenant_id,site_id,id);
ALTER TABLE work_step ADD UNIQUE(tenant_id,site_id,order_id,id);
CREATE TABLE schedule_approval(
 tenant_id uuid, run_id uuid, site_id uuid NOT NULL, approver uuid NOT NULL,
 approved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,run_id), UNIQUE(tenant_id,site_id,run_id),
 FOREIGN KEY(tenant_id,site_id,run_id) REFERENCES schedule_run(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,approver) REFERENCES membership
);
CREATE TABLE production_release(
 tenant_id uuid, order_id uuid, site_id uuid NOT NULL, run_id uuid NOT NULL,
 released_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,order_id), UNIQUE(tenant_id,site_id,order_id),
 FOREIGN KEY(tenant_id,site_id,order_id) REFERENCES work_order(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,site_id,run_id) REFERENCES schedule_approval(tenant_id,site_id,run_id)
);
CREATE INDEX released_by_run ON production_release(tenant_id,run_id);
CREATE TABLE machine_booking(
 tenant_id uuid, step_id uuid, site_id uuid NOT NULL, order_id uuid NOT NULL, machine text NOT NULL,
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL CHECK(ends_at>starts_at),
 setup_s integer NOT NULL CHECK(setup_s BETWEEN 0 AND 86400),
 PRIMARY KEY(tenant_id,step_id),
 FOREIGN KEY(tenant_id,site_id,order_id) REFERENCES production_release(tenant_id,site_id,order_id),
 FOREIGN KEY(tenant_id,site_id,order_id,step_id) REFERENCES work_step(tenant_id,site_id,order_id,id),
 FOREIGN KEY(tenant_id,site_id,machine) REFERENCES machine
);
CREATE INDEX machine_load ON machine_booking(tenant_id,site_id,machine,ends_at);
CREATE TABLE work_hold(
 tenant_id uuid, movement_id uuid, site_id uuid NOT NULL, order_id uuid NOT NULL,
 PRIMARY KEY(tenant_id,movement_id),
 FOREIGN KEY(tenant_id,movement_id) REFERENCES stock_movement,
 FOREIGN KEY(tenant_id,site_id,order_id) REFERENCES production_release(tenant_id,site_id,order_id)
);
CREATE INDEX material_by_order ON work_hold(tenant_id,order_id);
CREATE VIEW factory_calendar AS
 SELECT tenant_id,site_id,id,machine,kind,starts_at,ends_at,reason FROM machine_stop
 UNION ALL
 SELECT b.tenant_id,b.site_id,b.step_id,b.machine,'BOOKING',b.starts_at,b.ends_at,w.code
 FROM machine_booking b JOIN work_order w ON w.tenant_id=b.tenant_id AND w.id=b.order_id
 WHERE w.stage<>'CANCELLED';
GRANT SELECT ON factory_calendar TO atlas_app;
GRANT SELECT,INSERT ON schedule_approval,production_release,machine_booking,work_hold TO atlas_app;
GRANT UPDATE(stage,version) ON work_order TO atlas_app;
