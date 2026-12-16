CREATE TABLE handling_unit (
 tenant_id uuid,id uuid,site_id uuid NOT NULL,staging uuid NOT NULL,order_id uuid,
 kind text NOT NULL CHECK(kind IN ('BOX','PALLET')),
 width_mm integer NOT NULL CHECK(width_mm BETWEEN 1 AND 20000),
 height_mm integer NOT NULL CHECK(height_mm BETWEEN 1 AND 20000),
 depth_mm integer NOT NULL CHECK(depth_mm BETWEEN 1 AND 20000),
 tare_g bigint NOT NULL CHECK(tare_g>0),gross_g bigint NOT NULL CHECK(gross_g>tare_g),
 max_gross_g bigint NOT NULL CHECK(max_gross_g BETWEEN gross_g AND 1000000000),
 fragile boolean NOT NULL,orientation text NOT NULL CHECK(orientation IN ('FIXED','UPRIGHT','FREE')),
 max_stack_g bigint NOT NULL CHECK(max_stack_g BETWEEN 0 AND 1000000000 AND (NOT fragile OR max_stack_g=0)),
 temperature text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 state text NOT NULL DEFAULT 'SEALED' CHECK(state IN ('SEALED','REOPENED','VOID')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),closed_at timestamptz,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,site_id,staging) REFERENCES location(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,order_id,site_id) REFERENCES sales_order(tenant_id,id,site_id),
 CHECK((state='SEALED')=(closed_at IS NULL))
);
CREATE INDEX handling_unit_recent ON handling_unit(tenant_id,site_id,created_at DESC,id);
CREATE INDEX handling_unit_order ON handling_unit(tenant_id,order_id) WHERE state='SEALED';
CREATE TABLE packed_line (
 tenant_id uuid,unit_id uuid,task_id uuid,quantity bigint NOT NULL CHECK(quantity BETWEEN 1 AND 10000),
 unit_mass_g integer NOT NULL CHECK(unit_mass_g>0),product_version bigint NOT NULL,
 PRIMARY KEY(tenant_id,unit_id,task_id),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES handling_unit, FOREIGN KEY(tenant_id,task_id) REFERENCES pick_task
);
CREATE INDEX packed_by_task ON packed_line(tenant_id,task_id);
GRANT SELECT,INSERT ON handling_unit,packed_line TO atlas_app;
GRANT UPDATE(state,version,closed_at) ON handling_unit TO atlas_app;

CREATE VIEW pack_source AS
 SELECT t.tenant_id,t.site_id,t.id task_id,t.version,t.reservation_id,t.staged_stock,
 l.order_id,s.location_id staging,b.code location,p.sku,k.code lot,k.expires_on,p.uom,
 p.mass_g,p.width_mm,p.height_mm,p.depth_mm,p.max_stack_g,p.temperature,p.version product_version,
 t.quantity,coalesce(x.packed,0)::bigint packed
 FROM pick_task t JOIN stock s ON s.tenant_id=t.tenant_id AND s.id=t.staged_stock
 JOIN location b ON b.tenant_id=s.tenant_id AND b.id=s.location_id
 JOIN inventory_lot k ON k.tenant_id=s.tenant_id AND k.id=s.lot_id
 JOIN product p ON p.tenant_id=k.tenant_id AND p.id=k.product_id
 JOIN site w ON w.tenant_id=t.tenant_id AND w.id=t.site_id
 JOIN reservation r ON r.tenant_id=t.tenant_id AND r.id=t.reservation_id
 LEFT JOIN order_line l ON l.tenant_id=r.tenant_id AND l.id=r.order_line_id
 LEFT JOIN LATERAL (SELECT sum(i.quantity) packed FROM packed_line i JOIN handling_unit h
 ON h.tenant_id=i.tenant_id AND h.id=i.unit_id WHERE i.tenant_id=t.tenant_id AND i.task_id=t.id AND h.state='SEALED') x ON true
 WHERE t.state='STAGED' AND r.released_at IS NULL AND r.expires_at>clock_timestamp() AND s.reserved>=t.quantity
 AND p.active AND (k.expires_on IS NULL OR k.expires_on>=(now() AT TIME ZONE w.zone)::date);
GRANT SELECT ON pack_source TO atlas_app;

CREATE FUNCTION validate_packed_line() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 PERFORM FROM pick_task WHERE tenant_id=NEW.tenant_id AND id=NEW.task_id FOR UPDATE;
 IF NOT EXISTS(SELECT FROM pack_source s JOIN handling_unit h ON h.tenant_id=s.tenant_id AND h.id=NEW.unit_id
  WHERE s.tenant_id=NEW.tenant_id AND s.task_id=NEW.task_id AND h.site_id=s.site_id AND h.staging=s.staging
  AND h.order_id IS NOT DISTINCT FROM s.order_id AND h.temperature=s.temperature AND h.state='SEALED'
  AND s.mass_g=NEW.unit_mass_g AND s.product_version=NEW.product_version AND s.quantity-s.packed>=NEW.quantity)
 THEN RAISE EXCEPTION 'packing quantity or origin conflict' USING ERRCODE='23514'; END IF;
 UPDATE pick_task SET version=version+1 WHERE tenant_id=NEW.tenant_id AND id=NEW.task_id;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_packed_line BEFORE INSERT ON packed_line FOR EACH ROW EXECUTE FUNCTION validate_packed_line();

CREATE FUNCTION void_released_unit() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 WITH affected AS (
 UPDATE handling_unit h SET state='VOID',closed_at=clock_timestamp(),version=h.version+1
 FROM packed_line i WHERE i.tenant_id=NEW.tenant_id AND i.task_id=NEW.id AND h.tenant_id=i.tenant_id
 AND h.id=i.unit_id AND h.state='SEALED' RETURNING h.tenant_id,h.id,h.version,h.site_id)
 INSERT INTO domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 SELECT tenant_id,id,version,'PackageVoided',current_setting('atlas.correlation_id')::uuid,NEW.reservation_id,
 jsonb_build_object('siteId',site_id,'taskId',NEW.id) FROM affected;
 RETURN NEW;
END $$;
CREATE TRIGGER void_released_unit AFTER UPDATE OF state ON pick_task FOR EACH ROW
 WHEN(OLD.state='STAGED' AND NEW.state='CANCELLED') EXECUTE FUNCTION void_released_unit();
