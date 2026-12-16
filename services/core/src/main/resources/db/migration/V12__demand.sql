ALTER TABLE membership DROP CONSTRAINT membership_role_check;
ALTER TABLE membership ADD CONSTRAINT membership_role_check
 CHECK(role IN ('ADMIN','AUDITOR','WAREHOUSE','SCHEDULER','CUSTOMER','BUYER','PLANNER'));
CREATE TABLE demand_revision(
 tenant_id uuid, id uuid NOT NULL DEFAULT gen_random_uuid(), site_id uuid NOT NULL, product_id uuid NOT NULL,
 day date NOT NULL, kind text NOT NULL CHECK(kind IN ('OBSERVED','PLAN')),
 quantity bigint NOT NULL CHECK(quantity BETWEEN 0 AND 1000000000),
 version integer NOT NULL CHECK(version>0), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,site_id) REFERENCES site,
 FOREIGN KEY(tenant_id,product_id) REFERENCES product, UNIQUE(tenant_id,site_id,product_id,day,kind,version)
);
GRANT SELECT,INSERT ON demand_revision TO atlas_app;
CREATE INDEX demand_by_product ON order_line(tenant_id,site_id,product_id,order_id);
