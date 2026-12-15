CREATE TABLE export_file(
 tenant_id uuid NOT NULL, id uuid NOT NULL, actor uuid NOT NULL,
 sha256 varchar(64) NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 byte_count integer NOT NULL CHECK(byte_count BETWEEN 1 AND 262144),
 page integer NOT NULL CHECK(page>=0),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours',
 purged_at timestamptz,
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,actor) REFERENCES membership,
 CHECK(created_at<expires_at)
);
CREATE INDEX own_exports ON export_file(tenant_id,actor,created_at DESC);
CREATE INDEX pending_purge ON export_file(expires_at) WHERE purged_at IS NULL;
GRANT SELECT,INSERT ON export_file TO atlas_app;
GRANT UPDATE(purged_at) ON export_file TO atlas_app;
