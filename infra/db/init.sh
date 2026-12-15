#!/usr/bin/env bash
set -euo pipefail
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" <<'SQL'
\getenv migration MIGRATION_PASSWORD
\getenv runtime RUNTIME_PASSWORD
\getenv engine ENGINE_PASSWORD
\getenv auth AUTH_PASSWORD
CREATE ROLE migrator LOGIN PASSWORD :'migration';
CREATE ROLE atlas_app LOGIN PASSWORD :'runtime';
CREATE ROLE engine LOGIN PASSWORD :'engine';
CREATE ROLE keycloak LOGIN PASSWORD :'auth';
REVOKE ALL ON DATABASE atlas FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE atlas TO migrator, atlas_app;
CREATE SCHEMA operations AUTHORIZATION migrator;
GRANT USAGE ON SCHEMA operations TO atlas_app;
ALTER ROLE migrator SET search_path = operations, public;
ALTER ROLE atlas_app SET search_path = operations, public;
CREATE DATABASE identity OWNER keycloak;
REVOKE ALL ON DATABASE identity FROM PUBLIC;
CREATE DATABASE results OWNER engine;
REVOKE ALL ON DATABASE results FROM PUBLIC;
\connect results
CREATE TABLE engine_inbox (
 event_id uuid PRIMARY KEY, tenant_id uuid NOT NULL, job_id uuid NOT NULL,
 response jsonb NOT NULL, completed_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON engine_inbox TO engine;
SQL
