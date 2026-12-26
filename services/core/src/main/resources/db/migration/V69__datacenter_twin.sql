-- Wave 3D-12: Data Center Digital Twin (DC-01..05, SEC3D-03, E3D-14, DT-S09).
-- Logical synthetic rack/equipment inventory mapped to read-only observed Atlas telemetry.

CREATE TABLE dc_rack (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 code text NOT NULL CHECK(code ~ '^[A-Za-z0-9._-]{1,40}$'),
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
 total_u integer NOT NULL DEFAULT 42 CHECK(total_u BETWEEN 12 AND 48),
 aisle_kind text NOT NULL DEFAULT 'COLD' CHECK(aisle_kind IN ('COLD','HOT')),
 pos_x_m double precision NOT NULL DEFAULT 0,
 pos_z_m double precision NOT NULL DEFAULT 0,
 max_power_w integer NOT NULL DEFAULT 12000 CHECK(max_power_w BETWEEN 1000 AND 50000),
 synthetic_inventory boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,code)
);

CREATE TABLE dc_equipment (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 rack_id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[A-Za-z0-9._-]{1,40}$'),
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
 kind text NOT NULL CHECK(kind IN ('SERVER','SWITCH','UPS','CRAC')),
 u_start integer NOT NULL CHECK(u_start >= 1),
 u_height integer NOT NULL CHECK(u_height BETWEEN 1 AND 12),
 depth_mm integer NOT NULL DEFAULT 740 CHECK(depth_mm BETWEEN 200 AND 1100),
 rated_power_w integer NOT NULL DEFAULT 450 CHECK(rated_power_w BETWEEN 20 AND 15000),
 service_key text NOT NULL CHECK(service_key ~ '^[a-z0-9._-]{1,64}$'),
 asset_ref text NOT NULL DEFAULT 'dc-server-2u',
 provenance text NOT NULL DEFAULT 'STATIC' CHECK(provenance IN ('STATIC','OBSERVED','SIMULATED')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,code),
 FOREIGN KEY(tenant_id,rack_id) REFERENCES dc_rack(tenant_id,id)
);

-- Reject overlapping U-slot installations or installations exceeding rack total_u (DC-01)
CREATE FUNCTION guard_dc_u_slot() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE
 rack_u integer;
 new_end integer;
BEGIN
 SELECT total_u INTO STRICT rack_u FROM operations.dc_rack
  WHERE tenant_id=NEW.tenant_id AND id=NEW.rack_id;
 new_end := NEW.u_start + NEW.u_height - 1;
 IF new_end > rack_u THEN
  RAISE EXCEPTION 'equipment exceeds rack U height' USING ERRCODE='23514';
 END IF;
 IF EXISTS(
  SELECT 1 FROM operations.dc_equipment e
  WHERE e.tenant_id=NEW.tenant_id
    AND e.rack_id=NEW.rack_id
    AND e.id <> NEW.id
    AND NOT (new_end < e.u_start OR NEW.u_start > (e.u_start + e.u_height - 1))
 ) THEN
  RAISE EXCEPTION 'rack U-slot collision detected' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_dc_u_slot BEFORE INSERT OR UPDATE ON dc_equipment
 FOR EACH ROW EXECUTE FUNCTION guard_dc_u_slot();

CREATE TABLE dc_link (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 from_equipment_id uuid NOT NULL,
 to_equipment_id uuid NOT NULL,
 link_kind text NOT NULL CHECK(link_kind IN ('NETWORK','POWER','DATA')),
 bandwidth_gbps integer NOT NULL DEFAULT 10 CHECK(bandwidth_gbps BETWEEN 1 AND 400),
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,from_equipment_id) REFERENCES dc_equipment(tenant_id,id),
 FOREIGN KEY(tenant_id,to_equipment_id) REFERENCES dc_equipment(tenant_id,id),
 CHECK(from_equipment_id <> to_equipment_id)
);

GRANT SELECT,INSERT,UPDATE,DELETE ON dc_rack,dc_equipment,dc_link TO atlas_app;
