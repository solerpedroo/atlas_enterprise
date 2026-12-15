ALTER TABLE membership DROP CONSTRAINT membership_role_check;
ALTER TABLE membership ADD CONSTRAINT membership_role_check CHECK(role IN ('ADMIN','AUDITOR','WAREHOUSE','SCHEDULER','CUSTOMER'));
CREATE TABLE customer_account (
 tenant_id uuid, subject uuid, customer_id uuid NOT NULL,
 PRIMARY KEY(tenant_id,subject), FOREIGN KEY(tenant_id,subject) REFERENCES membership,
 FOREIGN KEY(tenant_id,customer_id) REFERENCES partner
);
CREATE TABLE sales_order (
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), customer_id uuid NOT NULL, site_id uuid NOT NULL,
 promised_on date NOT NULL, priority smallint NOT NULL CHECK(priority BETWEEN 1 AND 5),
 mode text NOT NULL CHECK(mode IN ('DOMESTIC','EXPORT')), terms varchar(400) NOT NULL CHECK(length(trim(terms))>0),
 partial boolean NOT NULL, stage text NOT NULL DEFAULT 'DRAFT' CHECK(stage IN ('DRAFT','CONFIRMED','CANCELLED')),
 version bigint NOT NULL DEFAULT 1 CHECK(version>0), created_at timestamptz NOT NULL DEFAULT now(), confirmed_at timestamptz,
 cancelled_at timestamptz,
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,customer_id) REFERENCES partner,
 FOREIGN KEY(tenant_id,site_id) REFERENCES site, UNIQUE(tenant_id,id,site_id),
 CHECK(stage<>'CONFIRMED' OR confirmed_at IS NOT NULL),CHECK((stage='CANCELLED')=(cancelled_at IS NOT NULL))
);
CREATE INDEX order_recent ON sales_order(tenant_id,created_at DESC,id);
CREATE INDEX customer_orders ON sales_order(tenant_id,customer_id,created_at DESC);
CREATE INDEX supply_queue ON sales_order(tenant_id,site_id,stage,promised_on);
CREATE TABLE order_line(
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), order_id uuid NOT NULL, site_id uuid NOT NULL,
 product_id uuid NOT NULL, quantity bigint NOT NULL CHECK(quantity BETWEEN 1 AND 1000000000),
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,order_id,site_id) REFERENCES sales_order(tenant_id,id,site_id),
 FOREIGN KEY(tenant_id,product_id) REFERENCES product, UNIQUE(tenant_id,order_id,product_id),
 UNIQUE(tenant_id,id,site_id,product_id)
);
ALTER TABLE reservation ADD COLUMN order_line_id uuid,
 ADD FOREIGN KEY(tenant_id,order_line_id,site_id,product_id) REFERENCES order_line(tenant_id,id,site_id,product_id);
CREATE INDEX reserved_for_line ON reservation(tenant_id,order_line_id) WHERE order_line_id IS NOT NULL AND released_at IS NULL;
CREATE VIEW order_position AS
 SELECT l.*,p.sku,p.uom,coalesce(a.allocated,0)::bigint allocated,
 CASE WHEN o.stage='CONFIRMED' THEN l.quantity-coalesce(a.allocated,0)::bigint ELSE 0 END backorder
 FROM order_line l JOIN sales_order o ON o.tenant_id=l.tenant_id AND o.id=l.order_id
 JOIN product p ON p.tenant_id=l.tenant_id AND p.id=l.product_id
 LEFT JOIN LATERAL (SELECT sum(r.quantity) allocated FROM reservation r
 WHERE r.tenant_id=l.tenant_id AND r.order_line_id=l.id AND r.released_at IS NULL) a ON true;
CREATE VIEW order_summary AS
 SELECT o.*,s.code origin,d.code destination,c.site_id destination_id,d.name customer,
 CASE WHEN o.stage<>'CONFIRMED' THEN o.stage
 WHEN totals.missing=0 THEN 'ALLOCATED'
 WHEN totals.allocated>0 THEN 'PARTIALLY_ALLOCATED'
 ELSE 'CONFIRMED' END status
 FROM sales_order o JOIN partner c ON c.tenant_id=o.tenant_id AND c.id=o.customer_id
 JOIN site s ON s.tenant_id=o.tenant_id AND s.id=o.site_id JOIN site d ON d.tenant_id=c.tenant_id AND d.id=c.site_id
 CROSS JOIN LATERAL(SELECT sum(l.allocated) allocated,sum(l.backorder) missing FROM order_position l
 WHERE l.tenant_id=o.tenant_id AND l.order_id=o.id) totals;
CREATE TABLE domain_outbox(
 tenant_id uuid REFERENCES organization, event_id uuid DEFAULT gen_random_uuid(), aggregate_id uuid NOT NULL,
 aggregate_version bigint NOT NULL, event_type text NOT NULL, correlation_id uuid NOT NULL, causation_id uuid NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(), payload jsonb NOT NULL,
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),retry_at timestamptz NOT NULL DEFAULT now(),published_at timestamptz,
 PRIMARY KEY(tenant_id,event_id),UNIQUE(tenant_id,aggregate_id,aggregate_version,event_type)
);
CREATE INDEX domain_pending ON domain_outbox(retry_at) WHERE published_at IS NULL;
GRANT SELECT ON order_summary,order_position,customer_account TO atlas_app;
GRANT SELECT,INSERT ON sales_order,order_line,domain_outbox TO atlas_app;
GRANT UPDATE(stage,version,confirmed_at,cancelled_at) ON sales_order TO atlas_app;
GRANT UPDATE(attempts,retry_at,published_at) ON domain_outbox TO atlas_app;
