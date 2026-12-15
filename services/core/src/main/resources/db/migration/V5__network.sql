ALTER TABLE site
 ADD COLUMN capacity_kg integer NOT NULL DEFAULT 10000 CHECK(capacity_kg>0),
 ADD COLUMN weekdays varchar(7) NOT NULL DEFAULT '12345' CHECK(weekdays ~ '^[1-7]{1,7}$'),
 ADD COLUMN opens time NOT NULL DEFAULT '08:00',
 ADD COLUMN closes time NOT NULL DEFAULT '18:00',
 ADD CONSTRAINT operating_hours CHECK(opens<closes);
ALTER TABLE product ADD COLUMN active boolean NOT NULL DEFAULT true;
CREATE TABLE partner (
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), site_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('CUSTOMER','SUPPLIER')),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,site_id,kind),
 FOREIGN KEY(tenant_id,site_id) REFERENCES site
);
INSERT INTO partner(tenant_id,site_id,kind)
 SELECT tenant_id,id,CASE WHEN kind='SUPPLIER' THEN kind ELSE 'CUSTOMER' END
 FROM site WHERE kind IN ('DESTINATION','SUPPLIER');
CREATE TABLE lane (
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), source uuid NOT NULL, destination uuid NOT NULL,
 mode text NOT NULL CHECK(mode IN ('ROAD','SEA')),
 duration_s integer NOT NULL CHECK(duration_s>0), capacity_kg integer NOT NULL CHECK(capacity_kg>0),
 cost_cents bigint NOT NULL CHECK(cost_cents>=0), active boolean NOT NULL DEFAULT true,
 version bigint NOT NULL DEFAULT 1, PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,source,destination,mode),
 FOREIGN KEY(tenant_id,source) REFERENCES site, FOREIGN KEY(tenant_id,destination) REFERENCES site,
 CHECK(source<>destination)
);
GRANT SELECT,INSERT ON lane,partner TO atlas_app;
GRANT UPDATE(active,version,duration_s,capacity_kg,cost_cents) ON lane TO atlas_app;
GRANT UPDATE(name,coordinates,zone,capacity_kg,weekdays,opens,closes) ON site TO atlas_app;
GRANT UPDATE(name,mass_g,width_mm,height_mm,depth_mm,cost_cents,safety,lead_days,packaging,max_stack_g,temperature,version,active) ON product TO atlas_app;

-- Serialize stock entries and pending receipts with site deactivation.
CREATE FUNCTION require_active_destination() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE target uuid;
BEGIN
 IF TG_TABLE_NAME='transfer' THEN
   SELECT site_id INTO target FROM operations.location WHERE tenant_id=NEW.tenant_id AND id=NEW.destination;
 ELSE
   SELECT site_id INTO target FROM operations.stock WHERE tenant_id=NEW.tenant_id AND id=NEW.stock_id;
 END IF;
 PERFORM 1 FROM operations.site WHERE tenant_id=NEW.tenant_id AND id=target AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'inactive destination' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_transfer BEFORE INSERT ON transfer FOR EACH ROW EXECUTE FUNCTION require_active_destination();
CREATE TRIGGER guard_movement BEFORE INSERT ON stock_movement FOR EACH ROW EXECUTE FUNCTION require_active_destination();
