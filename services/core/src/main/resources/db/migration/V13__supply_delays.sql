-- Keep contractual deadlines immutable for OTIF. A missed ETA has no usable arrival date.
CREATE TABLE supply_delay(
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),purchase_id uuid NOT NULL,
 purchase_version bigint NOT NULL CHECK(purchase_version>1),
 deadline date NOT NULL, expected_on date, reason varchar(200) NOT NULL CHECK(length(trim(reason))>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,purchase_id,purchase_version),
 FOREIGN KEY(tenant_id,purchase_id) REFERENCES purchase_order,
 CHECK(expected_on IS NULL OR expected_on>deadline)
);
CREATE VIEW purchase_schedule AS
 SELECT p.*,d.id incident_id,d.reason delay_reason,
 CASE WHEN d.id IS NULL THEN p.due_on ELSE d.expected_on END expected_on,
 d.id IS NOT NULL AND p.status IN ('ORDERED','PARTIAL_RECEIPT') AS delayed
 FROM purchase_position p
 LEFT JOIN LATERAL (
  SELECT id,reason,expected_on FROM supply_delay
  WHERE tenant_id=p.tenant_id AND purchase_id=p.id ORDER BY purchase_version DESC LIMIT 1
 ) d ON true;
CREATE VIEW supply_risk AS
 SELECT p.tenant_id,p.id purchase_id,l.order_id,l.id line_id,l.backorder,
 p.product_id,p.site_id,p.incident_id,p.expected_on,o.promised_on
 FROM purchase_schedule p JOIN order_position l
 ON l.tenant_id=p.tenant_id AND l.site_id=p.site_id AND l.product_id=p.product_id
 JOIN sales_order o ON o.tenant_id=l.tenant_id AND o.id=l.order_id
 WHERE p.delayed AND l.backorder>0 AND (p.expected_on IS NULL OR o.promised_on<p.expected_on);
GRANT SELECT,INSERT ON supply_delay TO atlas_app;
GRANT SELECT ON purchase_schedule,supply_risk TO atlas_app;
