-- A released requirement is an immutable hand-off, never an order or a receipt.
CREATE TABLE material_need (
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), run_id uuid NOT NULL,
 product_id uuid NOT NULL, due_on date NOT NULL, quantity bigint NOT NULL CHECK(quantity BETWEEN 1 AND 1000000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,run_id,product_id,due_on),
 FOREIGN KEY(tenant_id,run_id) REFERENCES material_run,
 FOREIGN KEY(tenant_id,product_id) REFERENCES product
);
CREATE TABLE purchase_origin (
 tenant_id uuid, purchase_id uuid, need_id uuid NOT NULL,
 PRIMARY KEY(tenant_id,purchase_id), UNIQUE(tenant_id,need_id),
 FOREIGN KEY(tenant_id,need_id) REFERENCES material_need,
 FOREIGN KEY(tenant_id,purchase_id) REFERENCES purchase_order
);
CREATE INDEX material_need_recent ON material_need(tenant_id,created_at DESC,id);
CREATE INDEX material_need_date ON material_need(tenant_id,product_id,due_on);
CREATE VIEW material_queue AS
 SELECT n.tenant_id,n.id,n.run_id,r.site_id,n.product_id,s.code AS destination,p.sku,p.uom,
 n.quantity,n.due_on,n.created_at,r.input_hash,r.actor,r.horizon,r.product_id root_id
 FROM material_need n JOIN material_run r ON r.tenant_id=n.tenant_id AND r.id=n.run_id
 JOIN product p ON p.tenant_id=n.tenant_id AND p.id=n.product_id
 JOIN site s ON s.tenant_id=r.tenant_id AND s.id=r.site_id
 WHERE s.active AND p.active AND NOT EXISTS(SELECT FROM purchase_origin x WHERE x.tenant_id=n.tenant_id AND x.need_id=n.id);
GRANT SELECT,INSERT ON material_need,purchase_origin TO atlas_app;
GRANT SELECT ON material_queue TO atlas_app;
