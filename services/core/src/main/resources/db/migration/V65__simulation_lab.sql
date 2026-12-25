-- Wave 8: Simulation Lab & Integrated Digital Twin (ALG-08, SIM-01..06, TWIN-06, S00-S09).
-- Strictly isolated simulation tables; engine connects only to 'results' DB and never touches operational tables.

CREATE TABLE sim_scenario (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
 scenario_code text NOT NULL CHECK(scenario_code IN ('S00','S01','S02','S03','S04','S05','S06','S07','S08','S09','CUSTOM')),
 actor uuid NOT NULL,
 horizon_hours integer NOT NULL CHECK(horizon_hours BETWEEN 4 AND 720),
 seed integer NOT NULL DEFAULT 42,
 replicas integer NOT NULL DEFAULT 1 CHECK(replicas BETWEEN 1 AND 30),
 operational_fingerprint text NOT NULL CHECK(operational_fingerprint ~ '^[0-9a-f]{64}$'),
 snapshot jsonb NOT NULL,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
CREATE INDEX sim_scenario_tenant_created ON sim_scenario(tenant_id,created_at DESC,id);

CREATE TABLE sim_run (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 scenario_id uuid NOT NULL,
 actor uuid NOT NULL,
 request_event uuid NOT NULL,
 response_event uuid,
 state text NOT NULL DEFAULT 'QUEUED'
  CHECK(state IN ('QUEUED','COMPUTING','COMPLETED','FAILED','CANCELLED','TIMED_OUT')),
 input_hash text NOT NULL CHECK(input_hash ~ '^[0-9a-f]{64}$'),
 operational_fingerprint text NOT NULL CHECK(operational_fingerprint ~ '^[0-9a-f]{64}$'),
 normalized_event_hash text,
 event_count integer NOT NULL DEFAULT 0 CHECK(event_count>=0),
 duration_ms bigint NOT NULL DEFAULT 0 CHECK(duration_ms>=0),
 result jsonb,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 finished_at timestamptz,
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,request_event),
 FOREIGN KEY(tenant_id,scenario_id) REFERENCES sim_scenario(tenant_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
CREATE INDEX sim_run_tenant_created ON sim_run(tenant_id,created_at DESC,id);

CREATE TABLE sim_checkpoint (
 tenant_id uuid NOT NULL,
 run_id uuid NOT NULL,
 seq_idx integer NOT NULL CHECK(seq_idx>=0),
 sim_time_hours double precision NOT NULL CHECK(sim_time_hours>=0),
 last_seq integer NOT NULL CHECK(last_seq>=0),
 state_hash text NOT NULL,
 state jsonb NOT NULL,
 PRIMARY KEY(tenant_id,run_id,seq_idx),
 FOREIGN KEY(tenant_id,run_id) REFERENCES sim_run(tenant_id,id)
);
CREATE INDEX sim_checkpoint_time ON sim_checkpoint(tenant_id,run_id,sim_time_hours);

CREATE TABLE sim_event (
 tenant_id uuid NOT NULL,
 run_id uuid NOT NULL,
 seq integer NOT NULL CHECK(seq>=1),
 sim_time_hours double precision NOT NULL CHECK(sim_time_hours>=0),
 entity text NOT NULL,
 source text NOT NULL,
 kind text NOT NULL,
 site text NOT NULL,
 payload jsonb NOT NULL,
 PRIMARY KEY(tenant_id,run_id,seq),
 FOREIGN KEY(tenant_id,run_id) REFERENCES sim_run(tenant_id,id)
);
CREATE INDEX sim_event_time ON sim_event(tenant_id,run_id,sim_time_hours,seq);

GRANT SELECT,INSERT,UPDATE ON sim_run TO atlas_app;
GRANT SELECT,INSERT ON sim_scenario,sim_checkpoint,sim_event TO atlas_app;
