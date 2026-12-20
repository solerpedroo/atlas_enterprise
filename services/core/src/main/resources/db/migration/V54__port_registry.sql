ALTER TABLE membership DROP CONSTRAINT membership_role_check;
ALTER TABLE membership ADD CONSTRAINT membership_role_check CHECK(role IN
 ('ADMIN','AUDITOR','WAREHOUSE','SCHEDULER','CUSTOMER','BUYER','PLANNER','SUPERVISOR','TRANSPORT','DRIVER','PORT_OPERATOR'));

-- Parent type and terminal are part of the reference, including for seeded data.
ALTER TABLE site ADD UNIQUE(tenant_id,id,kind);
CREATE TABLE port_asset (
 tenant_id uuid, site_id uuid NOT NULL, id uuid DEFAULT gen_random_uuid(),
 site_kind text GENERATED ALWAYS AS ('TERMINAL'::text) STORED,
 kind text NOT NULL, code text NOT NULL CHECK(code ~ '^[A-Z0-9_-]{1,32}$'),
 lanes integer CHECK(lanes BETWEEN 1 AND 64),
 length_mm integer CHECK(length_mm BETWEEN 1000 AND 1000000),
 lift_g integer CHECK(lift_g BETWEEN 1 AND 200000000),
 teu integer CHECK(teu BETWEEN 1 AND 50000),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,site_id,kind,code), UNIQUE(tenant_id,site_id,kind,id),
 FOREIGN KEY(tenant_id,site_id,site_kind) REFERENCES site(tenant_id,id,kind),
 CHECK(kind IN ('YARD','GATE','BERTH','CRANE','VESSEL')),
 CHECK((kind='GATE')=(lanes IS NOT NULL)),
 CHECK((kind IN ('BERTH','VESSEL'))=(length_mm IS NOT NULL)),
 CHECK((kind='CRANE')=(lift_g IS NOT NULL)),
 CHECK((kind='VESSEL')=(teu IS NOT NULL))
);
CREATE UNIQUE INDEX port_vessel_code ON port_asset(tenant_id,code) WHERE kind='VESSEL';

CREATE TABLE port_block (
 tenant_id uuid, site_id uuid NOT NULL, id uuid DEFAULT gen_random_uuid(),
 yard_kind text GENERATED ALWAYS AS ('YARD'::text) STORED, yard_id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[A-Z0-9_-]{1,32}$'),
 bays integer NOT NULL CHECK(bays BETWEEN 1 AND 100),
 rows integer NOT NULL CHECK(rows BETWEEN 1 AND 32),
 tiers integer NOT NULL CHECK(tiers BETWEEN 1 AND 10),
 slots integer GENERATED ALWAYS AS (bays*rows*tiers) STORED,
 feet integer NOT NULL CHECK(feet IN (20,40)),
 max_gross_g integer NOT NULL CHECK(max_gross_g BETWEEN 1 AND 100000000),
 max_height_mm integer NOT NULL CHECK(max_height_mm BETWEEN 2591 AND 4000),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,site_id,id), UNIQUE(tenant_id,site_id,code),
 FOREIGN KEY(tenant_id,site_id,yard_kind,yard_id) REFERENCES port_asset(tenant_id,site_id,kind,id)
);

CREATE TABLE port_container (
 tenant_id uuid, site_id uuid NOT NULL, id uuid DEFAULT gen_random_uuid(),
 site_kind text GENERATED ALWAYS AS ('TERMINAL'::text) STORED,
 code text NOT NULL CHECK(code ~ '^CX-[A-Z0-9_-]{1,29}$'),
 feet integer NOT NULL CHECK(feet IN (20,40)),
 length_mm integer GENERATED ALWAYS AS (CASE feet WHEN 20 THEN 6058 ELSE 12192 END) STORED,
 width_mm integer GENERATED ALWAYS AS (2438) STORED,
 height_mm integer NOT NULL CHECK(height_mm IN (2591,2896)),
 tare_g integer NOT NULL CHECK(tare_g>0),
 gross_g integer NOT NULL CHECK(gross_g BETWEEN tare_g AND 100000000),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,site_id,id), UNIQUE(tenant_id,code),
 FOREIGN KEY(tenant_id,site_id,site_kind) REFERENCES site(tenant_id,id,kind)
);
CREATE INDEX port_container_site ON port_container(tenant_id,site_id,code);

-- A call is a requested time window. It does not allocate a berth or a crane.
CREATE TABLE port_call (
 tenant_id uuid, site_id uuid NOT NULL, id uuid DEFAULT gen_random_uuid(),
 vessel_kind text GENERATED ALWAYS AS ('VESSEL'::text) STORED, vessel_id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[A-Z0-9_-]{1,32}$'),
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
 CHECK(ends_at>starts_at AND ends_at-starts_at<=interval '30 days'),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,site_id,id), UNIQUE(tenant_id,site_id,code),
 FOREIGN KEY(tenant_id,site_id,vessel_kind,vessel_id) REFERENCES port_asset(tenant_id,site_id,kind,id)
);
GRANT SELECT,INSERT ON port_asset,port_block,port_container,port_call TO atlas_app;
