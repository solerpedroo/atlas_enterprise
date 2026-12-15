CREATE TABLE domain_inbox(
 tenant_id uuid, event_id uuid, received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,event_id), FOREIGN KEY(tenant_id,event_id) REFERENCES domain_outbox
);
ALTER TABLE domain_outbox ADD COLUMN dead_at timestamptz;
GRANT UPDATE(dead_at) ON domain_outbox TO atlas_app;
GRANT SELECT,INSERT ON domain_inbox TO atlas_app;
CREATE VIEW domain_message AS SELECT tenant_id,event_id,
 jsonb_build_object('eventId',event_id,'type',event_type,'schemaVersion',1,
 'tenantId',tenant_id,'aggregateId',aggregate_id,'aggregateVersion',aggregate_version,
 'occurredAt',to_char(occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
 'correlationId',correlation_id,'causationId',causation_id,'payload',payload) AS body
 FROM domain_outbox;
GRANT SELECT ON domain_message TO atlas_app;

CREATE FUNCTION publish_inventory_event() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 INSERT INTO operations.domain_outbox(tenant_id,event_id,aggregate_id,aggregate_version,event_type,
 correlation_id,causation_id,occurred_at,payload)
 SELECT NEW.tenant_id,NEW.event_id,NEW.stock_id,NEW.stock_version,NEW.event_type,
 NEW.correlation_id,NEW.causation_id,NEW.occurred_at,
 jsonb_build_object('siteId',NEW.site_id,'kind',m.kind,'physicalDelta',m.physical_delta,
 'reservedDelta',m.reserved_delta,'blockedDelta',m.blocked_delta)
 FROM operations.stock_movement m WHERE m.tenant_id=NEW.tenant_id AND m.id=NEW.event_id;
 RETURN NEW;
END $$;
CREATE TRIGGER relay_inventory AFTER INSERT ON inventory_event FOR EACH ROW EXECUTE FUNCTION publish_inventory_event();

-- Capture each version while applying the movement, before deferred cursor publication.
ALTER TABLE stock_movement ADD COLUMN balance_version bigint;
CREATE FUNCTION next_balance_version() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 SELECT version+1 INTO STRICT NEW.balance_version FROM operations.stock
 WHERE tenant_id=NEW.tenant_id AND id=NEW.stock_id FOR UPDATE;
 RETURN NEW;
END $$;
CREATE TRIGGER stock_sequence BEFORE INSERT ON stock_movement FOR EACH ROW EXECUTE FUNCTION next_balance_version();
CREATE OR REPLACE FUNCTION queue_inventory_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE location_site uuid; next_revision bigint;
BEGIN
 SELECT site_id INTO STRICT location_site FROM operations.stock WHERE tenant_id=NEW.tenant_id AND id=NEW.stock_id;
 INSERT INTO operations.inventory_cursor(tenant_id,site_id,revision) VALUES(NEW.tenant_id,location_site,1)
 ON CONFLICT(tenant_id,site_id) DO UPDATE SET revision=inventory_cursor.revision+1 RETURNING revision INTO next_revision;
 INSERT INTO operations.inventory_event VALUES(NEW.tenant_id,location_site,next_revision,NEW.id,NEW.stock_id,NEW.balance_version,
 CASE NEW.kind WHEN 'RESERVE' THEN 'StockReserved' WHEN 'RELEASE' THEN 'StockReleased'
 WHEN 'RECEIVE' THEN 'GoodsReceived' ELSE 'StockMoved' END,
 NEW.occurred_at,coalesce(nullif(current_setting('atlas.correlation_id',true),'')::uuid,NEW.id),NEW.reference);
 RETURN NEW;
END $$;
