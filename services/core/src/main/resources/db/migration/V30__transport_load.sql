-- A draft claims sealed units, not the vehicle, driver or inventory.
CREATE TABLE transport_load (
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), site_id uuid NOT NULL, vehicle_id uuid NOT NULL,
 vehicle_version integer NOT NULL CHECK(vehicle_version>0),
 state text NOT NULL DEFAULT 'DRAFT' CHECK(state IN ('DRAFT','INVALID','CANCELLED')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,site_id,vehicle_id) REFERENCES fleet_resource(tenant_id,site_id,id)
);
CREATE INDEX transport_load_recent ON transport_load(tenant_id,site_id,created_at DESC,id);
CREATE INDEX transport_load_vehicle ON transport_load(tenant_id,vehicle_id);

CREATE TABLE transport_load_unit (
 tenant_id uuid, site_id uuid NOT NULL, load_id uuid, visit_id uuid NOT NULL,
 visit_version integer NOT NULL CHECK(visit_version>0), unit_id uuid, released boolean NOT NULL DEFAULT false,
 PRIMARY KEY(tenant_id,load_id,unit_id),
 FOREIGN KEY(tenant_id,site_id,load_id) REFERENCES transport_load(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,site_id,visit_id) REFERENCES dock_visit(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,visit_id,unit_id) REFERENCES dock_check
);
CREATE UNIQUE INDEX transport_claim ON transport_load_unit(tenant_id,unit_id) WHERE NOT released;
CREATE INDEX transport_visit ON transport_load_unit(tenant_id,visit_id,unit_id);
GRANT SELECT,INSERT ON transport_load,transport_load_unit TO atlas_app;
GRANT UPDATE(state,version) ON transport_load TO atlas_app;
GRANT UPDATE(released) ON transport_load_unit TO atlas_app;

CREATE FUNCTION release_transport_units() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 UPDATE transport_load_unit SET released=true
 WHERE tenant_id=NEW.tenant_id AND load_id=NEW.id AND NOT released;
 RETURN NEW;
END $$;
CREATE TRIGGER release_transport_units AFTER UPDATE OF state ON transport_load FOR EACH ROW
 WHEN(OLD.state='DRAFT' AND NEW.state<>'DRAFT') EXECUTE FUNCTION release_transport_units();

CREATE FUNCTION invalidate_transport_load() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 WITH changed AS (
 UPDATE transport_load t SET state='INVALID',version=t.version+1
 WHERE t.tenant_id=NEW.tenant_id AND t.state='DRAFT' AND EXISTS (
 SELECT FROM transport_load_unit u WHERE u.tenant_id=t.tenant_id AND u.load_id=t.id
 AND u.visit_id=NEW.id AND NOT u.released)
 RETURNING t.tenant_id,t.id,t.version,t.site_id)
 INSERT INTO domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 SELECT tenant_id,id,version,'TransportLoadInvalidated',current_setting('atlas.correlation_id')::uuid,NEW.id,
 jsonb_build_object('siteId',site_id,'visitId',NEW.id) FROM changed;
 RETURN NEW;
END $$;
CREATE TRIGGER invalidate_transport_load AFTER UPDATE OF state ON dock_visit FOR EACH ROW
 WHEN(OLD.state='READY' AND NEW.state<>'READY') EXECUTE FUNCTION invalidate_transport_load();

CREATE VIEW transport_candidate AS
 SELECT v.tenant_id,v.site_id,v.id visit_id,v.version,v.order_id,c.destination,c.promised_on,
 o.priority,o.mode,d.code dock,w.starts_at,w.ends_at,c.packages,c.gross_g,c.volume_mm3
 FROM dock_visit v JOIN dock_slot w ON w.tenant_id=v.tenant_id AND w.id=v.slot_id
 JOIN warehouse_place d ON d.tenant_id=w.tenant_id AND d.id=w.dock_id
 JOIN dock_candidate c ON c.tenant_id=v.tenant_id AND c.order_id=v.order_id
 JOIN sales_order o ON o.tenant_id=v.tenant_id AND o.id=v.order_id
 WHERE v.state='READY' AND NOT w.cancelled AND w.ends_at>now() AND c.valid_until>=w.ends_at
 AND c.packages=(SELECT count(*) FROM dock_check k
 JOIN handling_unit h ON h.tenant_id=k.tenant_id AND h.id=k.unit_id
 WHERE k.tenant_id=v.tenant_id AND k.visit_id=v.id AND k.verified_at IS NOT NULL
 AND h.state='SEALED' AND h.version=k.unit_version AND h.order_id=v.order_id
 AND NOT EXISTS(SELECT FROM transport_load_unit u WHERE u.tenant_id=k.tenant_id AND u.unit_id=k.unit_id AND NOT u.released));
GRANT SELECT ON transport_candidate TO atlas_app;
