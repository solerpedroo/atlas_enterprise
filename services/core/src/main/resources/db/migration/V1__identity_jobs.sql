CREATE TABLE organization (
 id uuid PRIMARY KEY, name text NOT NULL UNIQUE
);
CREATE TABLE membership (
 tenant_id uuid REFERENCES organization, subject uuid NOT NULL,
 role text NOT NULL CHECK (role IN ('ADMIN','AUDITOR')),
 PRIMARY KEY (tenant_id,subject)
);
CREATE TABLE job (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, actor uuid NOT NULL,
 command_key uuid NOT NULL, input_hash char(64) NOT NULL, masses integer[] NOT NULL,
 state text NOT NULL DEFAULT 'QUEUED' CHECK (state IN ('QUEUED','SUCCEEDED','FAILED')),
 created_at timestamptz NOT NULL DEFAULT now(), duration_ms bigint, total_g bigint,
 algorithm text NOT NULL DEFAULT 'mass-sum/1', failure text,
 UNIQUE(tenant_id,command_key), UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership,
 CHECK ((state='SUCCEEDED') = (total_g IS NOT NULL))
);
CREATE INDEX job_recent ON job(tenant_id,created_at DESC,id);
CREATE TABLE outbox (
 event_id uuid PRIMARY KEY, tenant_id uuid NOT NULL, job_id uuid NOT NULL UNIQUE,
 correlation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 published_at timestamptz, attempts integer NOT NULL DEFAULT 0,
 retry_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,job_id) REFERENCES job(tenant_id,id)
);
CREATE INDEX outbox_pending ON outbox(retry_at) WHERE published_at IS NULL;
CREATE TABLE inbox (
 event_id uuid PRIMARY KEY, tenant_id uuid NOT NULL, job_id uuid NOT NULL UNIQUE,
 received_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,job_id) REFERENCES job(tenant_id,id)
);
GRANT SELECT ON membership, organization TO atlas_app;
GRANT SELECT, INSERT ON job, outbox, inbox TO atlas_app;
GRANT UPDATE (state, duration_ms, total_g, failure) ON job TO atlas_app;
GRANT UPDATE (published_at, attempts, retry_at) ON outbox TO atlas_app;
