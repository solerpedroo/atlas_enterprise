ALTER TABLE product ADD UNIQUE(tenant_id,id,uom);

CREATE TABLE bom_version (
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), site_id uuid NOT NULL,
 product_id uuid NOT NULL, uom text NOT NULL, version integer NOT NULL CHECK(version>0),
 effective_from date NOT NULL, yield_bps integer NOT NULL CHECK(yield_bps BETWEEN 1 AND 10000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,site_id,product_id,version),
 FOREIGN KEY(tenant_id,site_id) REFERENCES site,
 FOREIGN KEY(tenant_id,product_id,uom) REFERENCES product(tenant_id,id,uom)
);

CREATE TABLE bom_component (
 tenant_id uuid, bom_id uuid, component_id uuid, uom text NOT NULL,
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 1000000),
 PRIMARY KEY(tenant_id,bom_id,component_id),
 FOREIGN KEY(tenant_id,bom_id) REFERENCES bom_version,
 FOREIGN KEY(tenant_id,component_id,uom) REFERENCES product(tenant_id,id,uom)
);

-- A later publication on the same date supersedes the older one for new plans only.
CREATE VIEW bom_period AS
 SELECT b.*,daterange(effective_from,lead(effective_from) OVER (
   PARTITION BY tenant_id,site_id,product_id ORDER BY effective_from,version),'[)') AS validity
 FROM bom_version b;

GRANT SELECT,INSERT ON bom_version,bom_component TO atlas_app;
GRANT SELECT ON bom_period TO atlas_app;
