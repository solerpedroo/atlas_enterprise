-- Assign cursors under a per-site lock at commit, after balance locks.
CREATE TABLE inventory_cursor (
 tenant_id uuid, site_id uuid, revision bigint NOT NULL,
 PRIMARY KEY(tenant_id,site_id), FOREIGN KEY(tenant_id,site_id) REFERENCES site
);
CREATE TABLE inventory_event (
 tenant_id uuid, site_id uuid, revision bigint, event_id uuid NOT NULL,
 stock_id uuid NOT NULL, stock_version bigint NOT NULL, event_type text NOT NULL,
 occurred_at timestamptz NOT NULL, correlation_id uuid NOT NULL, causation_id uuid NOT NULL,
 PRIMARY KEY(tenant_id,site_id,revision), UNIQUE(tenant_id,event_id),
 FOREIGN KEY(tenant_id,event_id) REFERENCES stock_movement,
 FOREIGN KEY(tenant_id,stock_id) REFERENCES stock
);
CREATE FUNCTION queue_inventory_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE location_site uuid; next_revision bigint; aggregate_version bigint;
BEGIN
 SELECT site_id INTO STRICT location_site FROM operations.stock
 WHERE tenant_id=NEW.tenant_id AND id=NEW.stock_id;
 INSERT INTO operations.inventory_cursor(tenant_id,site_id,revision)
 VALUES(NEW.tenant_id,location_site,1) ON CONFLICT(tenant_id,site_id)
 DO UPDATE SET revision=inventory_cursor.revision+1 RETURNING revision INTO next_revision;
 SELECT version INTO STRICT aggregate_version FROM operations.stock
 WHERE tenant_id=NEW.tenant_id AND id=NEW.stock_id;
 INSERT INTO operations.inventory_event VALUES(NEW.tenant_id,location_site,next_revision,NEW.id,NEW.stock_id,aggregate_version,
 CASE NEW.kind WHEN 'RESERVE' THEN 'StockReserved' WHEN 'RELEASE' THEN 'StockReleased'
 WHEN 'RECEIVE' THEN 'GoodsReceived' ELSE 'StockMoved' END,
 NEW.occurred_at,coalesce(nullif(current_setting('atlas.correlation_id',true),'')::uuid,NEW.id),NEW.reference);
 RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION queue_inventory_event() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER queue_inventory AFTER INSERT ON stock_movement
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION queue_inventory_event();
GRANT SELECT ON inventory_cursor,inventory_event TO atlas_app;
