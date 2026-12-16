CREATE TABLE warehouse_floor (
 tenant_id uuid, site_id uuid, width_mm integer NOT NULL CHECK(width_mm BETWEEN 1000 AND 200000),
 depth_mm integer NOT NULL CHECK(depth_mm BETWEEN 1000 AND 200000),
 height_mm integer NOT NULL CHECK(height_mm BETWEEN 1000 AND 30000),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 PRIMARY KEY(tenant_id,site_id), FOREIGN KEY(tenant_id,site_id) REFERENCES site
);
CREATE TABLE warehouse_place (
 tenant_id uuid, site_id uuid, id uuid, code varchar(32) NOT NULL CHECK(code ~ '^[A-Z0-9_-]+$' AND code<>'MAIN'),
 kind text NOT NULL CHECK(kind IN ('BIN','STAGING','DOCK','AISLE')),
 area varchar(32) NOT NULL CHECK(area ~ '^[A-Z0-9_-]+$'),
 rack varchar(32), tier integer, location_id uuid,
 x_mm integer NOT NULL CHECK(x_mm BETWEEN 0 AND 200000),
 z_mm integer NOT NULL CHECK(z_mm BETWEEN 0 AND 200000),
 y_mm integer NOT NULL CHECK(y_mm BETWEEN 0 AND 30000),
 width_mm integer NOT NULL CHECK(width_mm BETWEEN 1 AND 200000),
 depth_mm integer NOT NULL CHECK(depth_mm BETWEEN 1 AND 200000),
 height_mm integer NOT NULL CHECK(height_mm BETWEEN 1 AND 30000),
 max_mass_g bigint, temperature text, product_id uuid,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,site_id,code), UNIQUE(tenant_id,site_id,rack,tier),
 FOREIGN KEY(tenant_id,site_id) REFERENCES warehouse_floor,
 FOREIGN KEY(tenant_id,site_id,location_id) REFERENCES location(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,product_id) REFERENCES product,
 CHECK(CASE WHEN kind='BIN' THEN rack IS NOT NULL AND rack ~ '^[A-Z0-9_-]+$' AND tier IS NOT NULL AND tier BETWEEN 1 AND 100
        ELSE rack IS NULL AND tier IS NULL AND y_mm=0 END),
 CHECK(CASE WHEN kind IN ('BIN','STAGING') THEN location_id IS NOT NULL AND location_id=id AND
  max_mass_g IS NOT NULL AND max_mass_g BETWEEN 1 AND 1000000000000 AND temperature IS NOT NULL AND temperature IN ('AMBIENT','CHILLED','FROZEN')
  ELSE location_id IS NULL AND max_mass_g IS NULL AND temperature IS NULL AND product_id IS NULL END)
);
GRANT SELECT,INSERT ON warehouse_floor,warehouse_place TO atlas_app;
GRANT UPDATE(width_mm,depth_mm,height_mm,revision) ON warehouse_floor TO atlas_app;
GRANT UPDATE(area,rack,tier,x_mm,z_mm,y_mm,width_mm,depth_mm,height_mm,max_mass_g,temperature,product_id) ON warehouse_place TO atlas_app;

CREATE FUNCTION validate_place() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE f warehouse_floor%ROWTYPE;
BEGIN
 SELECT * INTO STRICT f FROM warehouse_floor WHERE tenant_id=NEW.tenant_id AND site_id=NEW.site_id FOR UPDATE;
 IF NEW.x_mm+NEW.width_mm>f.width_mm OR NEW.z_mm+NEW.depth_mm>f.depth_mm OR NEW.y_mm+NEW.height_mm>f.height_mm
 OR EXISTS(SELECT FROM warehouse_place p WHERE p.tenant_id=NEW.tenant_id AND p.site_id=NEW.site_id AND p.id<>NEW.id
 AND ((p.x_mm<NEW.x_mm+NEW.width_mm AND NEW.x_mm<p.x_mm+p.width_mm
 AND p.z_mm<NEW.z_mm+NEW.depth_mm AND NEW.z_mm<p.z_mm+p.depth_mm
 AND (p.kind<>'BIN' OR NEW.kind<>'BIN' OR (p.y_mm<NEW.y_mm+NEW.height_mm AND NEW.y_mm<p.y_mm+p.height_mm)))
 OR (p.rack=NEW.rack AND ((p.x_mm,p.z_mm,p.width_mm,p.depth_mm)<>(NEW.x_mm,NEW.z_mm,NEW.width_mm,NEW.depth_mm)
 OR (p.tier<NEW.tier)<>(p.y_mm<NEW.y_mm))))) THEN
  RAISE EXCEPTION 'invalid warehouse geometry' USING ERRCODE='23514';
 END IF;
 IF NEW.location_id IS NOT NULL AND EXISTS(SELECT FROM stock WHERE tenant_id=NEW.tenant_id AND location_id=NEW.location_id AND physical>0)
 THEN RAISE EXCEPTION 'occupied position' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER place_geometry BEFORE INSERT OR UPDATE ON warehouse_place FOR EACH ROW EXECUTE FUNCTION validate_place();

CREATE VIEW warehouse_load AS
 SELECT s.tenant_id,s.location_id,s.id stock_id,s.lot_id,l.product_id,p.sku,l.code lot,l.expires_on,
 s.physical,s.reserved,s.blocked,p.temperature,p.width_mm,p.depth_mm,p.height_mm,
 s.physical::numeric*p.mass_g mass_g,s.physical::numeric*p.width_mm*p.depth_mm*p.height_mm volume_mm3
 FROM stock s JOIN inventory_lot l ON l.tenant_id=s.tenant_id AND l.id=s.lot_id
 JOIN product p ON p.tenant_id=l.tenant_id AND p.id=l.product_id WHERE s.physical>0;
GRANT SELECT ON warehouse_load TO atlas_app;

-- Serialize gains across all lots in one location, even when stock rows differ.
CREATE FUNCTION warehouse_capacity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE b warehouse_place%ROWTYPE;
BEGIN
 SELECT * INTO b FROM warehouse_place WHERE tenant_id=NEW.tenant_id AND id=NEW.location_id FOR UPDATE;
 IF NOT FOUND THEN RETURN NEW; END IF;
 PERFORM FROM product p JOIN inventory_lot l ON p.tenant_id=l.tenant_id AND p.id=l.product_id
 WHERE l.tenant_id=NEW.tenant_id AND l.id=NEW.lot_id FOR SHARE OF p;
 IF EXISTS(SELECT FROM warehouse_load v WHERE v.tenant_id=NEW.tenant_id AND v.location_id=NEW.location_id
 HAVING sum(v.mass_g)>b.max_mass_g OR sum(v.volume_mm3)>b.width_mm::bigint*b.depth_mm*b.height_mm
 OR bool_or(v.temperature<>b.temperature OR (b.product_id IS NOT NULL AND v.product_id<>b.product_id)
 OR v.width_mm>b.width_mm OR v.depth_mm>b.depth_mm OR v.height_mm>b.height_mm))
 THEN RAISE EXCEPTION 'incompatible storage' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION warehouse_capacity() FROM PUBLIC;
CREATE TRIGGER bin_load AFTER UPDATE OF physical ON stock FOR EACH ROW
 WHEN (NEW.physical>OLD.physical) EXECUTE FUNCTION warehouse_capacity();

CREATE FUNCTION protect_stored_product() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT FROM inventory_lot l JOIN stock s ON s.tenant_id=l.tenant_id AND s.lot_id=l.id
 JOIN warehouse_place p ON p.tenant_id=s.tenant_id AND p.location_id=s.location_id
 WHERE l.tenant_id=NEW.tenant_id AND l.product_id=NEW.id AND s.physical>0)
 THEN RAISE EXCEPTION 'product already stored' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER stored_product BEFORE UPDATE ON product FOR EACH ROW
 WHEN ((OLD.mass_g,OLD.width_mm,OLD.height_mm,OLD.depth_mm,OLD.temperature) IS DISTINCT FROM
       (NEW.mass_g,NEW.width_mm,NEW.height_mm,NEW.depth_mm,NEW.temperature))
 EXECUTE FUNCTION protect_stored_product();

CREATE FUNCTION protect_floor() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT FROM warehouse_place p WHERE p.tenant_id=NEW.tenant_id AND p.site_id=NEW.site_id
 AND (p.x_mm+p.width_mm>NEW.width_mm OR p.z_mm+p.depth_mm>NEW.depth_mm OR p.y_mm+p.height_mm>NEW.height_mm))
 THEN RAISE EXCEPTION 'floor too small' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER floor_bounds BEFORE UPDATE OF width_mm,depth_mm,height_mm ON warehouse_floor
 FOR EACH ROW EXECUTE FUNCTION protect_floor();
