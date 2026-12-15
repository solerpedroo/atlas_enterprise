ALTER TABLE membership DROP CONSTRAINT membership_role_check;
ALTER TABLE membership ADD CONSTRAINT membership_role_check
 CHECK(role IN ('ADMIN','AUDITOR','WAREHOUSE','SCHEDULER','CUSTOMER','BUYER'));

CREATE TABLE supplier_offer(
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), supplier_id uuid NOT NULL, product_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0), lead_days integer NOT NULL CHECK(lead_days BETWEEN 0 AND 730),
 minimum bigint NOT NULL CHECK(minimum>0), multiple bigint NOT NULL CHECK(multiple>0),
 daily_limit bigint NOT NULL CHECK(daily_limit BETWEEN minimum AND 1000000 AND multiple<=daily_limit),
 unit_cents bigint NOT NULL CHECK(unit_cents BETWEEN 1 AND 1000000000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,supplier_id,product_id,revision),
 FOREIGN KEY(tenant_id,supplier_id) REFERENCES partner, FOREIGN KEY(tenant_id,product_id) REFERENCES product,
 CHECK(((minimum+multiple-1)/multiple)*multiple<=daily_limit)
);
CREATE VIEW current_offer AS
 SELECT DISTINCT ON(tenant_id,supplier_id,product_id) * FROM supplier_offer
 ORDER BY tenant_id,supplier_id,product_id,revision DESC;

CREATE TABLE purchase_order(
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), offer_id uuid NOT NULL, site_id uuid NOT NULL,
 quantity bigint NOT NULL CHECK(quantity BETWEEN 1 AND 1000000), due_on date NOT NULL,
 stage text NOT NULL DEFAULT 'DRAFT' CHECK(stage IN ('DRAFT','APPROVED','ORDERED','CANCELLED')),
 requested_by uuid NOT NULL, approved_by uuid, ordered_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), version bigint NOT NULL DEFAULT 1 CHECK(version>0),
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,offer_id) REFERENCES supplier_offer,
 FOREIGN KEY(tenant_id,site_id) REFERENCES site, FOREIGN KEY(tenant_id,requested_by) REFERENCES membership,
 FOREIGN KEY(tenant_id,approved_by) REFERENCES membership,
 CHECK(approved_by IS DISTINCT FROM requested_by),
 CHECK(stage NOT IN ('APPROVED','ORDERED') OR approved_by IS NOT NULL),
 CHECK(stage<>'ORDERED' OR ordered_at IS NOT NULL)
);
CREATE INDEX purchase_due ON purchase_order(tenant_id,due_on,offer_id) WHERE stage='ORDERED';
CREATE INDEX purchases_recent ON purchase_order(tenant_id,created_at DESC,id);
CREATE INDEX purchase_arrivals ON purchase_order(tenant_id,site_id,due_on) WHERE stage='ORDERED';

-- Preserve all original ledger checks and add a distinct outbound supplier return.
ALTER TABLE stock_movement DROP CONSTRAINT stock_movement_check;
ALTER TABLE stock_movement ADD CONSTRAINT stock_movement_check CHECK(CASE
 WHEN kind IN ('RECEIVE','PRODUCE','RETURN','TRANSFER_IN') THEN physical_delta>0 AND reserved_delta=0 AND blocked_delta BETWEEN 0 AND physical_delta
 WHEN kind IN ('CONSUME','SHIP','SCRAP','TRANSFER_OUT') THEN physical_delta<0 AND reserved_delta=0 AND blocked_delta=0
 WHEN kind='SUPPLIER_RETURN' THEN physical_delta<0 AND reserved_delta=0 AND blocked_delta BETWEEN physical_delta AND 0
 WHEN kind='ADJUST' THEN physical_delta<>0 AND reserved_delta=0 AND blocked_delta=0
 WHEN kind='RESERVE' THEN reserved_delta>0 AND physical_delta=0 AND blocked_delta=0
 WHEN kind='RELEASE' THEN reserved_delta<0 AND physical_delta=0 AND blocked_delta=0
 WHEN kind='BLOCK' THEN blocked_delta>0 AND physical_delta=0 AND reserved_delta=0
 WHEN kind='UNBLOCK' THEN blocked_delta<0 AND physical_delta=0 AND reserved_delta=0
 ELSE false END);
CREATE TABLE purchase_entry(
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), purchase_id uuid NOT NULL,
 document varchar(64) NOT NULL CHECK(document ~ '^[A-Z0-9_-]{1,64}$'), movement_id uuid NOT NULL,
 reverses uuid, quantity bigint NOT NULL CHECK(abs(quantity) BETWEEN 1 AND 1000000),
 unit_cents bigint NOT NULL CHECK(unit_cents BETWEEN 1 AND 1000000000),
 amount_cents bigint GENERATED ALWAYS AS (quantity*unit_cents) STORED,
 currency text NOT NULL DEFAULT 'BRL' CHECK(currency='BRL'),
 reason varchar(200) NOT NULL CHECK(length(trim(reason))>0), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,purchase_id,document), UNIQUE(tenant_id,movement_id),
 UNIQUE(tenant_id,purchase_id,id), FOREIGN KEY(tenant_id,purchase_id) REFERENCES purchase_order,
 FOREIGN KEY(tenant_id,movement_id) REFERENCES stock_movement,
 FOREIGN KEY(tenant_id,purchase_id,reverses) REFERENCES purchase_entry(tenant_id,purchase_id,id),
 CHECK((quantity<0)=(reverses IS NOT NULL))
);
CREATE INDEX purchase_compensation ON purchase_entry(tenant_id,reverses) WHERE reverses IS NOT NULL;
CREATE VIEW purchase_position AS
 SELECT o.*,f.product_id,f.supplier_id,f.unit_cents,f.revision,p.sku,p.uom,
 w.code destination,v.code supplier,v.id supplier_site_id,
 x.received,x.returned,x.total_cents,x.completed_at,
 CASE WHEN stage<>'ORDERED' THEN stage WHEN x.received=o.quantity THEN 'RECEIVED'
 WHEN x.received>0 THEN 'PARTIAL_RECEIPT' ELSE 'ORDERED' END status
 FROM purchase_order o JOIN supplier_offer f ON o.tenant_id=f.tenant_id AND o.offer_id=f.id
 JOIN partner a ON f.tenant_id=a.tenant_id AND f.supplier_id=a.id
 JOIN product p ON p.tenant_id=f.tenant_id AND p.id=f.product_id
 JOIN site w ON w.tenant_id=o.tenant_id AND w.id=o.site_id
 JOIN site v ON v.tenant_id=a.tenant_id AND v.id=a.site_id
 CROSS JOIN LATERAL (SELECT coalesce(sum(quantity) FILTER(WHERE quantity>0),0)::bigint received,
 coalesce(-sum(quantity) FILTER(WHERE quantity<0),0)::bigint returned,
 coalesce(sum(amount_cents),0)::bigint total_cents,max(created_at) FILTER(WHERE quantity>0) completed_at
 FROM purchase_entry e WHERE e.tenant_id=o.tenant_id AND e.purchase_id=o.id) x;
GRANT SELECT,INSERT ON supplier_offer,purchase_order,purchase_entry TO atlas_app;
GRANT UPDATE(stage,approved_by,ordered_at,version) ON purchase_order TO atlas_app;
GRANT SELECT ON current_offer,purchase_position TO atlas_app;
