-- Wave 7: Integrated Planning & Optimization Studio (ALG-03, ALG-09, PLN-01..06).

CREATE TABLE planning_run (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 parent_run_id uuid,
 actor uuid NOT NULL,
 request_event uuid NOT NULL,
 response_event uuid,
 state text NOT NULL DEFAULT 'QUEUED'
  CHECK(state IN ('QUEUED','COMPUTING','READY','REJECTED','APPROVED','APPLIED','STALE','FAILED','CANCEL_REQUESTED','CANCELLED','TIMED_OUT')),
 horizon_days integer NOT NULL CHECK(horizon_days BETWEEN 1 AND 90),
 freeze_days integer NOT NULL DEFAULT 0 CHECK(freeze_days BETWEEN 0 AND 30),
 max_passes integer NOT NULL DEFAULT 3 CHECK(max_passes BETWEEN 1 AND 5),
 seed integer NOT NULL DEFAULT 42,
 time_limit_ms integer NOT NULL CHECK(time_limit_ms BETWEEN 100 AND 30000),
 input_hash text NOT NULL CHECK(input_hash ~ '^[0-9a-f]{64}$'),
 state_fingerprint text NOT NULL CHECK(state_fingerprint ~ '^[0-9a-f]{64}$'),
 lease_token uuid NOT NULL DEFAULT gen_random_uuid(),
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200),
 snapshot jsonb NOT NULL,
 result jsonb,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 finished_at timestamptz,
 approved_by uuid,
 approved_at timestamptz,
 applied_by uuid,
 applied_at timestamptz,
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,request_event),
 FOREIGN KEY(tenant_id,parent_run_id) REFERENCES planning_run(tenant_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership,
 FOREIGN KEY(tenant_id,approved_by) REFERENCES membership,
 FOREIGN KEY(tenant_id,applied_by) REFERENCES membership,
 CHECK(approved_by IS NULL OR approved_by <> actor)
);
CREATE INDEX planning_run_tenant_created ON planning_run(tenant_id,created_at DESC,id);

CREATE TABLE planning_decision (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 run_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('APPROVE','REJECT','APPLY','CANCEL','STALE_CONFLICT')),
 actor uuid NOT NULL,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200),
 state_fingerprint text NOT NULL CHECK(state_fingerprint ~ '^[0-9a-f]{64}$'),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,run_id) REFERENCES planning_run(tenant_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
CREATE INDEX planning_decision_run ON planning_decision(tenant_id,run_id,occurred_at,id);

CREATE TABLE planning_applied_action (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 run_id uuid NOT NULL,
 seq integer NOT NULL CHECK(seq>=1),
 kind text NOT NULL CHECK(kind IN ('PURCHASE','PRODUCTION','TRANSFER','ALLOCATION')),
 ref_code text NOT NULL CHECK(length(trim(ref_code)) BETWEEN 1 AND 80),
 site_code text NOT NULL CHECK(length(trim(site_code)) BETWEEN 1 AND 40),
 sku text NOT NULL CHECK(length(trim(sku)) BETWEEN 1 AND 40),
 quantity integer NOT NULL CHECK(quantity>=0),
 cost_cents bigint NOT NULL CHECK(cost_cents>=0),
 payload jsonb NOT NULL,
 applied_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,run_id,seq),
 FOREIGN KEY(tenant_id,run_id) REFERENCES planning_run(tenant_id,id)
);
CREATE INDEX planning_applied_run ON planning_applied_action(tenant_id,run_id,seq);

GRANT SELECT,INSERT,UPDATE ON planning_run TO atlas_app;
GRANT SELECT,INSERT ON planning_decision,planning_applied_action TO atlas_app;
