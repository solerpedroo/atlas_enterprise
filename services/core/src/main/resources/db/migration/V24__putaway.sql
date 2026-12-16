-- One queue entry per receiving balance. Reservations and quarantine remain in MAIN.
CREATE TABLE putaway_task (
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), site_id uuid NOT NULL, stock_id uuid NOT NULL,
 version integer NOT NULL DEFAULT 1 CHECK(version>0), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,stock_id), FOREIGN KEY(tenant_id,stock_id) REFERENCES stock,
 FOREIGN KEY(tenant_id,site_id) REFERENCES site
);
CREATE INDEX putaway_queue ON putaway_task(tenant_id,site_id,created_at,id);
CREATE TABLE putaway_choice (
 tenant_id uuid, task_id uuid, version integer, actor uuid NOT NULL, action text NOT NULL CHECK(action IN ('ACCEPT','REJECT','RESET')),
 stock_version bigint NOT NULL, layout_revision integer NOT NULL, destination uuid, quantity bigint NOT NULL,
 transfer_id uuid, reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200), occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,task_id,version), FOREIGN KEY(tenant_id,task_id) REFERENCES putaway_task,
 FOREIGN KEY(tenant_id,actor) REFERENCES membership, FOREIGN KEY(tenant_id,destination) REFERENCES warehouse_place,
 FOREIGN KEY(tenant_id,transfer_id) REFERENCES transfer, UNIQUE(tenant_id,transfer_id),
 CHECK((action='ACCEPT')=(transfer_id IS NOT NULL)),
 CHECK(CASE WHEN action='RESET' THEN destination IS NULL AND quantity=0 ELSE destination IS NOT NULL AND quantity>0 END)
);
GRANT SELECT ON putaway_task,putaway_choice TO atlas_app;
GRANT UPDATE(version) ON putaway_task TO atlas_app;
GRANT INSERT ON putaway_choice TO atlas_app;

CREATE VIEW receiving_balance AS
 SELECT s.tenant_id,s.id stock_id,s.site_id,s.lot_id,s.physical,s.reserved,s.blocked,s.version stock_version,
 p.id product_id,p.sku,l.code lot,l.expires_on,p.temperature,p.width_mm,p.depth_mm,p.height_mm,p.mass_g,
 CASE WHEN p.active AND (l.expires_on IS NULL OR l.expires_on>=(now() AT TIME ZONE f.zone)::date)
 THEN s.physical-s.reserved-s.blocked ELSE 0 END available
 FROM stock s JOIN location b ON b.tenant_id=s.tenant_id AND b.id=s.location_id
 JOIN site f ON f.tenant_id=s.tenant_id AND f.id=s.site_id
 JOIN inventory_lot l ON l.tenant_id=s.tenant_id AND l.id=s.lot_id
 JOIN product p ON p.tenant_id=l.tenant_id AND p.id=l.product_id
 WHERE b.code='MAIN' AND f.kind IN ('FACTORY','DC') AND s.physical>0;
GRANT SELECT ON receiving_balance TO atlas_app;
INSERT INTO putaway_task(tenant_id,site_id,stock_id) SELECT tenant_id,site_id,stock_id FROM receiving_balance;
CREATE FUNCTION open_putaway() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 INSERT INTO putaway_task(tenant_id,site_id,stock_id)
 SELECT tenant_id,site_id,stock_id FROM receiving_balance WHERE tenant_id=NEW.tenant_id AND stock_id=NEW.id
 ON CONFLICT(tenant_id,stock_id) DO NOTHING;
 RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION open_putaway() FROM PUBLIC;
CREATE TRIGGER receiving_queue AFTER UPDATE OF physical ON stock FOR EACH ROW
 WHEN(NEW.physical>OLD.physical) EXECUTE FUNCTION open_putaway();

CREATE VIEW putaway_open AS
 SELECT t.id,t.version,t.created_at,r.*,coalesce(f.revision,0) layout_revision
 FROM putaway_task t JOIN receiving_balance r USING(tenant_id,site_id,stock_id)
 LEFT JOIN warehouse_floor f USING(tenant_id,site_id);
GRANT SELECT ON putaway_open TO atlas_app;
