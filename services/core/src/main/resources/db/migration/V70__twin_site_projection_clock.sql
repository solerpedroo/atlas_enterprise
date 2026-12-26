-- A site invalidation cursor is separate from revisions of individual aggregates.
-- Existing data forms snapshot zero. No replay or rewrite of domain facts.
CREATE TABLE twin_site_clock (
 tenant_id uuid NOT NULL,
 site_id uuid NOT NULL,
 cursor_value bigint NOT NULL CHECK (cursor_value > 0),
 writer xid8 NOT NULL,
 changed_at timestamptz NOT NULL,
 PRIMARY KEY (tenant_id, site_id),
 FOREIGN KEY (tenant_id, site_id) REFERENCES site
);
GRANT SELECT ON twin_site_clock TO atlas_app;

CREATE FUNCTION advance_twin_site_clock() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE
 t uuid;
 s uuid;
BEGIN
 IF TG_TABLE_NAME='twin_scene_layout' THEN
   IF NEW.state IS DISTINCT FROM 'PUBLISHED' AND OLD.state IS DISTINCT FROM 'PUBLISHED' THEN
     RETURN NULL;
   END IF;
 END IF;
 t := coalesce(NEW.tenant_id,OLD.tenant_id);
 CASE TG_TABLE_NAME
   WHEN 'gate_event','export_appointment' THEN s := coalesce(NEW.terminal_id, OLD.terminal_id);
   WHEN 'voyage_event' THEN s := coalesce(NEW.origin_site_id, OLD.origin_site_id);
   WHEN 'destination_release' THEN
     SELECT site_id INTO s FROM port_container WHERE tenant_id=t AND id=coalesce(NEW.container_id,OLD.container_id);
   WHEN 'transport_trip' THEN
     IF NEW.dispatched_at IS NULL AND OLD.dispatched_at IS NULL THEN RETURN NULL; END IF;
     SELECT e.terminal_id INTO s FROM route_run r JOIN export_appointment e
       ON (e.tenant_id,e.id)=(r.tenant_id,r.appointment_id)
       WHERE r.tenant_id=t AND r.id=coalesce(NEW.run_id,OLD.run_id);
   ELSE s := coalesce(NEW.site_id, OLD.site_id);
 END CASE;
 IF s IS NOT NULL THEN
   INSERT INTO operations.twin_site_clock AS c
     VALUES(t,s,1,pg_current_xact_id(),clock_timestamp())
   ON CONFLICT(tenant_id, site_id) DO UPDATE
     SET cursor_value=c.cursor_value+1, writer=excluded.writer, changed_at=excluded.changed_at
     WHERE c.writer<>excluded.writer;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION advance_twin_site_clock() FROM PUBLIC;

-- Defer until after domain locks. A transaction advancing several sources at the
-- same site produces one invalidation. A rollback never consumes a cursor.
DO $$
DECLARE source text;
BEGIN
 FOREACH source IN ARRAY ARRAY['factory_frame','inventory_cursor','warehouse_floor',
   'warehouse_place','port_asset','port_container','yard_slot','twin_scene_layout',
   'quay_lift_execution','gate_event','voyage_event','destination_release',
   'export_appointment','transport_trip'] LOOP
   EXECUTE format('CREATE CONSTRAINT TRIGGER twin_site_changed
     AFTER INSERT OR UPDATE OR DELETE ON operations.%I
     DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
     EXECUTE FUNCTION operations.advance_twin_site_clock()',source);
 END LOOP;
END $$;
