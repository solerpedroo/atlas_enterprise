CREATE OR REPLACE VIEW cargo_ready AS
 SELECT l.tenant_id,l.site_id,l.id,l.version,r.id vehicle_id,r.width_mm,r.height_mm,r.depth_mm,r.payload_g,r.temperature
 FROM transport_load l JOIN site s ON s.tenant_id=l.tenant_id AND s.id=l.site_id AND s.active
 JOIN fleet_resource r ON r.tenant_id=l.tenant_id AND r.id=l.vehicle_id AND r.version=l.vehicle_version
 WHERE l.state='DRAFT' AND NOT EXISTS(SELECT FROM driver_report b
 WHERE b.tenant_id=l.tenant_id AND b.vehicle_id=l.vehicle_id AND b.kind='BREAKDOWN') AND EXISTS(
 SELECT FROM transport_load_unit u
 JOIN dock_visit v ON v.tenant_id=u.tenant_id AND v.id=u.visit_id
 JOIN dock_slot w ON w.tenant_id=v.tenant_id AND w.id=v.slot_id
 JOIN dock_check k ON k.tenant_id=u.tenant_id AND k.visit_id=u.visit_id AND k.unit_id=u.unit_id
 JOIN handling_unit h ON h.tenant_id=u.tenant_id AND h.id=u.unit_id
 LEFT JOIN dock_candidate c ON c.tenant_id=v.tenant_id AND c.order_id=v.order_id
 WHERE u.tenant_id=l.tenant_id AND u.load_id=l.id
 HAVING count(*) BETWEEN 1 AND 200 AND bool_and(NOT u.released AND v.state='READY' AND v.version=u.visit_version
 AND NOT w.cancelled AND w.ends_at>now() AND c.order_id IS NOT NULL AND c.valid_until>=w.ends_at
 AND k.verified_at IS NOT NULL AND h.state='SEALED' AND h.version=k.unit_version AND h.order_id=v.order_id));
GRANT SELECT ON cargo_ready TO atlas_app;

-- Draft creation and a driver failure share the same resource lock.
CREATE FUNCTION guard_load_vehicle() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 PERFORM FROM fleet_resource WHERE tenant_id=NEW.tenant_id AND id=NEW.vehicle_id FOR UPDATE;
 IF EXISTS(SELECT FROM driver_report WHERE tenant_id=NEW.tenant_id AND vehicle_id=NEW.vehicle_id AND kind='BREAKDOWN')
 THEN RAISE EXCEPTION 'load vehicle unavailable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_load_vehicle BEFORE INSERT ON transport_load FOR EACH ROW EXECUTE FUNCTION guard_load_vehicle();
