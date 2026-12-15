CREATE TABLE site (
 tenant_id uuid REFERENCES organization, id uuid DEFAULT gen_random_uuid(), code varchar(32) NOT NULL,
 name varchar(120) NOT NULL, kind text NOT NULL CHECK(kind IN ('FACTORY','DC','TERMINAL','DESTINATION','SUPPLIER')),
 coordinates geometry(Point,4326) NOT NULL, zone text NOT NULL, active boolean NOT NULL DEFAULT true,
 version bigint NOT NULL DEFAULT 1, PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,code),
 CHECK(st_x(coordinates) BETWEEN -180 AND 180 AND st_y(coordinates) BETWEEN -90 AND 90)
);
CREATE TABLE site_grant (
 tenant_id uuid, subject uuid, site_id uuid,
 PRIMARY KEY(tenant_id,subject,site_id),
 FOREIGN KEY(tenant_id,subject) REFERENCES membership,
 FOREIGN KEY(tenant_id,site_id) REFERENCES site
);
CREATE TABLE product (
 tenant_id uuid REFERENCES organization, id uuid DEFAULT gen_random_uuid(),
 sku varchar(40) NOT NULL, name varchar(120) NOT NULL, uom text NOT NULL CHECK(uom IN ('UN','G','ML')),
 mass_g integer NOT NULL CHECK(mass_g>0), width_mm integer NOT NULL CHECK(width_mm>0),
 height_mm integer NOT NULL CHECK(height_mm>0), depth_mm integer NOT NULL CHECK(depth_mm>0),
 cost_cents bigint NOT NULL CHECK(cost_cents>=0), safety bigint NOT NULL CHECK(safety>=0),
 lead_days integer NOT NULL CHECK(lead_days>=0), packaging text NOT NULL,
 max_stack_g bigint NOT NULL CHECK(max_stack_g>=0), temperature text NOT NULL,
 perishable boolean NOT NULL, version bigint NOT NULL DEFAULT 1,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,sku)
);
CREATE TABLE location (
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), site_id uuid NOT NULL, code text NOT NULL,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,site_id,code), UNIQUE(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,site_id) REFERENCES site
);
CREATE TABLE inventory_lot (
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), product_id uuid NOT NULL,
 code varchar(64) NOT NULL, expires_on date, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,product_id) REFERENCES product,
 UNIQUE(tenant_id,product_id,code)
);
CREATE TABLE stock (
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), site_id uuid NOT NULL,
 location_id uuid NOT NULL, lot_id uuid NOT NULL, physical bigint NOT NULL DEFAULT 0,
 reserved bigint NOT NULL DEFAULT 0, blocked bigint NOT NULL DEFAULT 0, version bigint NOT NULL DEFAULT 0,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,location_id,lot_id),
 FOREIGN KEY(tenant_id,site_id,location_id) REFERENCES location(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,lot_id) REFERENCES inventory_lot,
 CHECK(reserved>=0 AND blocked>=0 AND physical>=reserved+blocked)
);
CREATE INDEX stock_lookup ON stock(tenant_id,site_id,lot_id);
CREATE TABLE reservation (
 tenant_id uuid, id uuid, site_id uuid NOT NULL, product_id uuid NOT NULL,
 quantity bigint NOT NULL CHECK(quantity>0), expires_at timestamptz NOT NULL, released_at timestamptz,
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,product_id) REFERENCES product,
 FOREIGN KEY(tenant_id,site_id) REFERENCES site
);
CREATE INDEX expiring ON reservation(expires_at) WHERE released_at IS NULL;
CREATE TABLE transfer (
 tenant_id uuid, id uuid, source uuid NOT NULL, destination uuid NOT NULL, quantity bigint NOT NULL,
 arrived bigint NOT NULL DEFAULT 0, PRIMARY KEY(tenant_id,id),
 CHECK(quantity>0 AND arrived BETWEEN 0 AND quantity),
 FOREIGN KEY(tenant_id,source) REFERENCES stock,
 FOREIGN KEY(tenant_id,destination) REFERENCES location
);
CREATE TABLE stock_movement (
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), stock_id uuid NOT NULL, reference uuid NOT NULL,
 kind text NOT NULL, physical_delta bigint NOT NULL DEFAULT 0, reserved_delta bigint NOT NULL DEFAULT 0,
 blocked_delta bigint NOT NULL DEFAULT 0, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 reason varchar(200) NOT NULL CHECK(length(trim(reason))>0),
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,stock_id) REFERENCES stock,
 CHECK(CASE
 WHEN kind IN ('RECEIVE','PRODUCE','RETURN','TRANSFER_IN') THEN physical_delta>0 AND reserved_delta=0 AND blocked_delta BETWEEN 0 AND physical_delta
 WHEN kind IN ('CONSUME','SHIP','SCRAP','TRANSFER_OUT') THEN physical_delta<0 AND reserved_delta=0 AND blocked_delta=0
 WHEN kind='ADJUST' THEN physical_delta<>0 AND reserved_delta=0 AND blocked_delta=0
 WHEN kind='RESERVE' THEN reserved_delta>0 AND physical_delta=0 AND blocked_delta=0
 WHEN kind='RELEASE' THEN reserved_delta<0 AND physical_delta=0 AND blocked_delta=0
 WHEN kind='BLOCK' THEN blocked_delta>0 AND physical_delta=0 AND reserved_delta=0
 WHEN kind='UNBLOCK' THEN blocked_delta<0 AND physical_delta=0 AND reserved_delta=0
 ELSE false END)
);
CREATE INDEX stock_history ON stock_movement(tenant_id,stock_id,occurred_at DESC);
CREATE INDEX movement_reference ON stock_movement(tenant_id,reference);
CREATE FUNCTION apply_movement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 UPDATE operations.stock SET physical=physical+NEW.physical_delta,reserved=reserved+NEW.reserved_delta,
 blocked=blocked+NEW.blocked_delta,version=version+1 WHERE tenant_id=NEW.tenant_id AND id=NEW.stock_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'stock missing'; END IF;
 RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION apply_movement() FROM PUBLIC;
CREATE TRIGGER materialize AFTER INSERT ON stock_movement FOR EACH ROW EXECUTE FUNCTION apply_movement();
CREATE VIEW reconciliation AS
 SELECT s.tenant_id,s.id,s.physical-coalesce(sum(m.physical_delta),0) AS physical_gap,
 s.reserved-coalesce(sum(m.reserved_delta),0) AS reserved_gap,s.blocked-coalesce(sum(m.blocked_delta),0) AS blocked_gap
 FROM stock s LEFT JOIN stock_movement m ON m.tenant_id=s.tenant_id AND m.stock_id=s.id
 GROUP BY s.tenant_id,s.id;
CREATE TABLE audit_entry (
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), actor uuid NOT NULL, action text NOT NULL,
 command_key uuid NOT NULL, resource uuid NOT NULL, correlation_id uuid NOT NULL,
 before_data jsonb, after_data jsonb NOT NULL, reason text NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,action,command_key),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
CREATE INDEX audit_history ON audit_entry(tenant_id,occurred_at DESC);
GRANT SELECT,INSERT ON product,site,location,site_grant,inventory_lot,reservation,transfer,stock_movement,audit_entry TO atlas_app;
GRANT SELECT ON stock,reconciliation TO atlas_app;
GRANT INSERT (tenant_id,id,site_id,location_id,lot_id) ON stock TO atlas_app;
-- SELECT FOR UPDATE requires update permission on at least one column.
GRANT UPDATE(version) ON stock TO atlas_app;
GRANT UPDATE(released_at) ON reservation TO atlas_app;
GRANT UPDATE(arrived) ON transfer TO atlas_app;
GRANT UPDATE(active,version) ON site TO atlas_app;
