ALTER TABLE membership DROP CONSTRAINT membership_role_check;
ALTER TABLE membership ADD CONSTRAINT membership_role_check
 CHECK(role IN ('ADMIN','AUDITOR','WAREHOUSE','SCHEDULER','CUSTOMER','BUYER','PLANNER','SUPERVISOR'));

CREATE TABLE work_center(
 tenant_id uuid, site_id uuid, code text CHECK(code ~ '^[A-Z0-9_-]{1,32}$'),
 PRIMARY KEY(tenant_id,site_id,code), FOREIGN KEY(tenant_id,site_id) REFERENCES site
);
CREATE TABLE machine(
 id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
 tenant_id uuid, site_id uuid, code text CHECK(code ~ '^[A-Z0-9_-]{1,32}$'),
 center text NOT NULL, capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 1000000),
 family text CHECK(family ~ '^[A-Z0-9_-]{1,32}$'),
 PRIMARY KEY(tenant_id,site_id,code),
 FOREIGN KEY(tenant_id,site_id,center) REFERENCES work_center
);
CREATE TABLE machine_shift(
 tenant_id uuid, site_id uuid, machine text, weekday integer CHECK(weekday BETWEEN 1 AND 7),
 start_min integer CHECK(start_min BETWEEN 0 AND 1439),
 end_min integer NOT NULL CHECK(end_min BETWEEN start_min+1 AND 1440),
 PRIMARY KEY(tenant_id,site_id,machine,weekday,start_min),
 FOREIGN KEY(tenant_id,site_id,machine) REFERENCES machine
);
CREATE TABLE machine_stop(
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), site_id uuid NOT NULL, machine text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('FAULT','MAINTENANCE')),
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL CHECK(ends_at>starts_at),
 reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 200),
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,site_id,machine) REFERENCES machine
);
CREATE INDEX machine_calendar ON machine_stop(tenant_id,site_id,machine,ends_at);
ALTER TABLE bom_version ADD UNIQUE(tenant_id,site_id,id);
CREATE TABLE work_order(
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), site_id uuid NOT NULL, bom_id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[A-Z0-9_-]{1,32}$'),
 family text NOT NULL CHECK(family ~ '^[A-Z0-9_-]{1,32}$'),
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 1000000),
 release_at timestamptz NOT NULL, due_at timestamptz NOT NULL CHECK(due_at>release_at),
 hard_due boolean NOT NULL, stage text NOT NULL DEFAULT 'DRAFT'
 CHECK(stage IN ('DRAFT','RELEASED','IN_PROGRESS','PAUSED','COMPLETED','CANCELLED')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,site_id,id), UNIQUE(tenant_id,site_id,code),
 FOREIGN KEY(tenant_id,site_id,bom_id) REFERENCES bom_version(tenant_id,site_id,id)
);
CREATE TABLE work_step(
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), site_id uuid NOT NULL, order_id uuid NOT NULL,
 position integer NOT NULL CHECK(position BETWEEN 1 AND 32), center text NOT NULL,
 unit_s integer NOT NULL CHECK(unit_s BETWEEN 1 AND 86400),
 setup_s integer NOT NULL CHECK(setup_s BETWEEN 0 AND 86400),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,order_id,position),
 FOREIGN KEY(tenant_id,site_id,order_id) REFERENCES work_order(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,site_id,center) REFERENCES work_center
);
CREATE TABLE schedule_run(
 tenant_id uuid, id uuid, site_id uuid NOT NULL, actor uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0), origin timestamptz NOT NULL,
 request_event uuid NOT NULL, response_event uuid UNIQUE, input_hash char(64) NOT NULL,
 state text NOT NULL DEFAULT 'QUEUED' CHECK(state IN ('QUEUED','SUCCEEDED','TIMED_OUT','INFEASIBLE')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), finished_at timestamptz, result jsonb,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,site_id,revision), UNIQUE(tenant_id,request_event),
 FOREIGN KEY(tenant_id,site_id) REFERENCES site, FOREIGN KEY(tenant_id,actor) REFERENCES membership,
 FOREIGN KEY(tenant_id,request_event) REFERENCES domain_outbox(tenant_id,event_id),
 CHECK((state='QUEUED')=(finished_at IS NULL)),
 CHECK((result IS NULL)=(response_event IS NULL)),
 CHECK(state IN ('QUEUED','TIMED_OUT') OR result IS NOT NULL)
);
CREATE INDEX schedule_pending ON schedule_run(tenant_id,created_at) WHERE state='QUEUED';
GRANT SELECT,INSERT ON work_center,machine,machine_shift,machine_stop,work_order,work_step,schedule_run TO atlas_app;
GRANT UPDATE(state,finished_at,response_event,result) ON schedule_run TO atlas_app;
