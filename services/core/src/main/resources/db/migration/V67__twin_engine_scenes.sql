-- Wave 3D-01: Shared Twin Engine Scene Layouts, Versioning, Bindings, Events & Asset Registry
-- Covers INT-01..INT-08, PROD-03..04, EDT-05..06, SEC3D-01..02.

CREATE TABLE twin_scene_layout (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 site_id uuid,
 scene_type text NOT NULL
  CHECK(scene_type IN ('WORLD','FACTORY','WAREHOUSE','CARGO','PORT','RAIL','DATACENTER','CUSTOM')),
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
 layout_version text NOT NULL CHECK(length(trim(layout_version)) BETWEEN 1 AND 64),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>=1),
 state text NOT NULL DEFAULT 'DRAFT'
  CHECK(state IN ('DRAFT','VALIDATED','PENDING_APPROVAL','PUBLISHED','ARCHIVED')),
 coordinate_frame_id text NOT NULL CHECK(length(trim(coordinate_frame_id)) BETWEEN 1 AND 120),
 asset_manifest_version text NOT NULL DEFAULT 'atlas-3d-v1'
  CHECK(length(trim(asset_manifest_version)) BETWEEN 1 AND 64),
 bounds_m jsonb NOT NULL,
 entities jsonb NOT NULL DEFAULT '[]'::jsonb,
 zones jsonb NOT NULL DEFAULT '[]'::jsonb,
 nav_graph jsonb NOT NULL DEFAULT '{"nodes":[],"edges":[]}'::jsonb,
 validation_report jsonb NOT NULL DEFAULT '{"valid":false,"hardViolations":[],"warnings":[]}'::jsonb,
 checksum text NOT NULL CHECK(checksum ~ '^[0-9a-f]{64}$'),
 parent_layout_id uuid,
 created_by uuid NOT NULL,
 updated_by uuid NOT NULL,
 approved_by uuid,
 published_by uuid,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 approved_at timestamptz,
 published_at timestamptz,
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,site_id) REFERENCES site(tenant_id,id),
 FOREIGN KEY(tenant_id,parent_layout_id) REFERENCES twin_scene_layout(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES membership,
 FOREIGN KEY(tenant_id,updated_by) REFERENCES membership,
 FOREIGN KEY(tenant_id,approved_by) REFERENCES membership,
 FOREIGN KEY(tenant_id,published_by) REFERENCES membership,
 CHECK(approved_by IS NULL OR approved_by <> created_by)
);
CREATE INDEX twin_scene_layout_site ON twin_scene_layout(tenant_id,site_id,scene_type,state,updated_at DESC);
CREATE UNIQUE INDEX twin_scene_layout_published_site
 ON twin_scene_layout(tenant_id,site_id,scene_type)
 WHERE state='PUBLISHED' AND site_id IS NOT NULL;

CREATE TABLE twin_scene_binding (
 tenant_id uuid NOT NULL,
 layout_id uuid NOT NULL,
 entity_id text NOT NULL CHECK(length(trim(entity_id)) BETWEEN 1 AND 80),
 domain_type text NOT NULL CHECK(length(trim(domain_type)) BETWEEN 1 AND 64),
 domain_id uuid NOT NULL,
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,layout_id,entity_id),
 FOREIGN KEY(tenant_id,layout_id) REFERENCES twin_scene_layout(tenant_id,id)
);
CREATE INDEX twin_scene_binding_domain ON twin_scene_binding(tenant_id,domain_type,domain_id) WHERE active;

CREATE TABLE twin_scene_event (
 tenant_id uuid NOT NULL,
 site_id uuid,
 aggregate_id text NOT NULL CHECK(length(trim(aggregate_id)) BETWEEN 1 AND 120),
 sequence bigint NOT NULL CHECK(sequence>=1),
 event_id text NOT NULL,
 event_type text NOT NULL CHECK(event_type IN (
  'LayoutDraftCreated','LayoutDraftUpdated','LayoutValidated','LayoutSubmitted',
  'LayoutApproved','LayoutVersionPublished','LayoutArchived',
  'EntityAdded','EntityRemoved','PoseChanged','MotionStarted','MotionCompleted',
  'MotionInterrupted','ResourceStateChanged','CargoAttached','CargoDetached',
  'ZoneEntered','ZoneExited','RailBlockReserved','RailBlockReleased',
  'AssetVersionChanged','ScenarioCheckpointCreated'
 )),
 schema_version integer NOT NULL DEFAULT 2 CHECK(schema_version>=2),
 context text NOT NULL CHECK(context IN ('OPERATIONAL','SIMULATION','EDITOR_DRAFT')),
 run_id uuid,
 logical_time_ms bigint NOT NULL CHECK(logical_time_ms>=0),
 layout_version text NOT NULL,
 asset_manifest_version text NOT NULL,
 correlation_id uuid NOT NULL,
 payload jsonb NOT NULL DEFAULT '{}'::jsonb,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,aggregate_id,sequence),
 UNIQUE(tenant_id,event_id),
 FOREIGN KEY(tenant_id,site_id) REFERENCES site(tenant_id,id)
);
CREATE INDEX twin_scene_event_site_seq ON twin_scene_event(tenant_id,site_id,sequence DESC);

CREATE FUNCTION guard_twin_scene_event() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 RAISE EXCEPTION 'twin_scene_event is append-only' USING ERRCODE='23514';
END $$;
CREATE TRIGGER guard_twin_scene_event BEFORE UPDATE OR DELETE ON twin_scene_event
 FOR EACH ROW EXECUTE FUNCTION guard_twin_scene_event();

CREATE TABLE twin_asset_registry (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 asset_ref text NOT NULL CHECK(asset_ref ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
 version text NOT NULL CHECK(version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
 family_group text NOT NULL CHECK(family_group IN (
  'INDUSTRIAL','WAREHOUSE','ROAD','PORT','RAIL','DATACENTER','ENVIRONMENT','CUSTOM'
 )),
 display_name text NOT NULL CHECK(length(trim(display_name)) BETWEEN 1 AND 120),
 license text NOT NULL CHECK(length(trim(license)) BETWEEN 1 AND 80),
 checksum text NOT NULL CHECK(checksum ~ '^[0-9a-f]{64}$'),
 format text NOT NULL CHECK(format IN ('GLB','JSON')),
 size_bytes integer NOT NULL CHECK(size_bytes BETWEEN 1 AND 26214400),
 triangle_count integer NOT NULL CHECK(triangle_count BETWEEN 1 AND 250000),
 bbox_m jsonb NOT NULL,
 sockets jsonb NOT NULL DEFAULT '[]'::jsonb,
 collider_proxy jsonb NOT NULL DEFAULT '{}'::jsonb,
 metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,asset_ref,version),
 FOREIGN KEY(tenant_id,created_by) REFERENCES membership
);

GRANT SELECT,INSERT,UPDATE ON twin_scene_layout,twin_scene_binding,twin_asset_registry TO atlas_app;
GRANT SELECT,INSERT ON twin_scene_event TO atlas_app;
