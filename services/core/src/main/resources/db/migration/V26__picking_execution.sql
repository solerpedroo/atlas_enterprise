CREATE TABLE pick_task (
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), site_id uuid NOT NULL,run_id uuid NOT NULL,
 tour integer NOT NULL CHECK(tour>0),position integer NOT NULL CHECK(position>0),
 movement_id uuid NOT NULL,reservation_id uuid NOT NULL,stock_id uuid NOT NULL,
 quantity bigint NOT NULL CHECK(quantity>0),state text NOT NULL DEFAULT 'READY' CHECK(state IN ('READY','STAGED','SHORT','CANCELLED')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),transfer_id uuid,staged_stock uuid,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,run_id,tour,position), UNIQUE(tenant_id,movement_id), UNIQUE(tenant_id,transfer_id),
 FOREIGN KEY(tenant_id,site_id,run_id) REFERENCES picking_run(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,movement_id) REFERENCES stock_movement, FOREIGN KEY(tenant_id,reservation_id) REFERENCES reservation,
 FOREIGN KEY(tenant_id,stock_id) REFERENCES stock,FOREIGN KEY(tenant_id,staged_stock) REFERENCES stock,
 FOREIGN KEY(tenant_id,transfer_id) REFERENCES transfer,
 CHECK((transfer_id IS NULL)=(staged_stock IS NULL)),CHECK(state='CANCELLED' OR (state='STAGED')=(transfer_id IS NOT NULL))
);
CREATE INDEX pick_by_reservation ON pick_task(tenant_id,reservation_id);
CREATE TABLE short_pick (
 tenant_id uuid,task_id uuid,version integer,count_id uuid NOT NULL,found bigint NOT NULL CHECK(found>=0),
 PRIMARY KEY(tenant_id,task_id,version), UNIQUE(tenant_id,count_id),
 FOREIGN KEY(tenant_id,task_id) REFERENCES pick_task,FOREIGN KEY(tenant_id,count_id) REFERENCES count_session
);
GRANT SELECT,INSERT ON pick_task,short_pick TO atlas_app;
GRANT UPDATE(state,version,transfer_id,staged_stock) ON pick_task TO atlas_app;
CREATE FUNCTION release_pick_tasks() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 UPDATE pick_task SET state='CANCELLED',version=version+1 WHERE tenant_id=NEW.tenant_id AND reservation_id=NEW.id AND state<>'CANCELLED';
 RETURN NEW;
END $$;
CREATE TRIGGER release_pick AFTER UPDATE OF released_at ON reservation FOR EACH ROW
 WHEN(OLD.released_at IS NULL AND NEW.released_at IS NOT NULL) EXECUTE FUNCTION release_pick_tasks();
CREATE FUNCTION retry_stale_pick() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 UPDATE pick_task t SET state='READY',version=t.version+1 FROM short_pick e
 WHERE t.tenant_id=NEW.tenant_id AND t.tenant_id=e.tenant_id AND t.id=e.task_id AND e.count_id=NEW.id AND t.state='SHORT';
 RETURN NEW;
END $$;
CREATE TRIGGER retry_stale_pick AFTER UPDATE OF state ON count_session FOR EACH ROW
 WHEN(NEW.state='STALE') EXECUTE FUNCTION retry_stale_pick();
CREATE VIEW pick_progress AS
 SELECT t.*,m.reason,s.version stock_version,k.code lot,p.sku,b.code location,s.physical,
 c.id count_id,c.counted,c.state count_state,c.opened_by
 FROM pick_task t JOIN stock_movement m ON m.tenant_id=t.tenant_id AND m.id=t.movement_id
 JOIN stock s ON s.tenant_id=t.tenant_id AND s.id=t.stock_id
 JOIN location b ON b.tenant_id=s.tenant_id AND b.id=s.location_id
 JOIN inventory_lot k ON k.tenant_id=s.tenant_id AND k.id=s.lot_id
 JOIN product p ON p.tenant_id=s.tenant_id AND p.id=k.product_id
 LEFT JOIN LATERAL (SELECT e.count_id FROM short_pick e WHERE e.tenant_id=t.tenant_id AND e.task_id=t.id ORDER BY version DESC LIMIT 1) e ON true
 LEFT JOIN count_session c ON c.tenant_id=t.tenant_id AND c.id=e.count_id;
GRANT SELECT ON pick_progress TO atlas_app;
CREATE FUNCTION freeze_active_picking() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT FROM pick_task t WHERE t.tenant_id=NEW.tenant_id AND t.site_id=NEW.site_id AND t.state IN ('READY','SHORT'))
 THEN RAISE EXCEPTION 'active picking route' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER freeze_pick_layout BEFORE UPDATE OF revision ON warehouse_floor FOR EACH ROW EXECUTE FUNCTION freeze_active_picking();
