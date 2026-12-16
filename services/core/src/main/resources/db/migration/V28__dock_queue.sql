CREATE TABLE dock_slot (
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),site_id uuid NOT NULL,dock_id uuid NOT NULL,
 starts_at timestamptz NOT NULL,ends_at timestamptz NOT NULL,
 max_gross_g bigint NOT NULL CHECK(max_gross_g BETWEEN 1 AND 1000000000000),
 max_volume_mm3 bigint NOT NULL CHECK(max_volume_mm3 BETWEEN 1 AND 9000000000000000),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),cancelled boolean NOT NULL DEFAULT false,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,dock_id) REFERENCES warehouse_place, FOREIGN KEY(tenant_id,site_id) REFERENCES warehouse_floor,
 CHECK(starts_at<ends_at AND ends_at<=starts_at+interval '24 hours')
);
CREATE INDEX dock_interval ON dock_slot(tenant_id,dock_id,starts_at,ends_at) WHERE NOT cancelled;
CREATE INDEX dock_calendar ON dock_slot(tenant_id,site_id,starts_at,id);
CREATE FUNCTION guard_dock_interval() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 PERFORM FROM warehouse_place WHERE tenant_id=NEW.tenant_id AND site_id=NEW.site_id AND id=NEW.dock_id AND kind='DOCK' FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT FROM dock_slot w WHERE w.tenant_id=NEW.tenant_id AND w.dock_id=NEW.dock_id
 AND NOT w.cancelled AND w.starts_at<NEW.ends_at AND NEW.starts_at<w.ends_at)
 THEN RAISE EXCEPTION 'invalid dock or interval' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_dock_interval BEFORE INSERT ON dock_slot FOR EACH ROW EXECUTE FUNCTION guard_dock_interval();
CREATE FUNCTION guard_reserved_dock() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT FROM dock_slot WHERE tenant_id=NEW.tenant_id AND dock_id=NEW.id AND NOT cancelled AND ends_at>now())
 THEN RAISE EXCEPTION 'dock in use' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_reserved_dock BEFORE UPDATE ON warehouse_place FOR EACH ROW WHEN(OLD.kind='DOCK') EXECUTE FUNCTION guard_reserved_dock();
CREATE TABLE dock_visit (
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),site_id uuid NOT NULL,slot_id uuid NOT NULL,order_id uuid NOT NULL,
 state text NOT NULL DEFAULT 'QUEUED' CHECK(state IN ('QUEUED','READY','CANCELLED','INVALID')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,site_id,slot_id) REFERENCES dock_slot(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,order_id,site_id) REFERENCES sales_order(tenant_id,id,site_id)
);
CREATE UNIQUE INDEX visit_order ON dock_visit(tenant_id,order_id) WHERE state IN ('QUEUED','READY');
CREATE UNIQUE INDEX visit_slot ON dock_visit(tenant_id,slot_id) WHERE state IN ('QUEUED','READY');
CREATE INDEX visit_history ON dock_visit(tenant_id,site_id,created_at DESC);
CREATE TABLE dock_check (
 tenant_id uuid,site_id uuid NOT NULL,visit_id uuid,unit_id uuid,unit_version integer NOT NULL CHECK(unit_version>0),
 verified_at timestamptz,actor uuid,PRIMARY KEY(tenant_id,visit_id,unit_id),
 FOREIGN KEY(tenant_id,site_id,visit_id) REFERENCES dock_visit(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,site_id,unit_id) REFERENCES handling_unit(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership,CHECK((actor IS NULL)=(verified_at IS NULL))
);
CREATE INDEX dock_check_unit ON dock_check(tenant_id,unit_id);
GRANT SELECT,INSERT ON dock_slot,dock_visit,dock_check TO atlas_app;
GRANT UPDATE(version,cancelled) ON dock_slot TO atlas_app;
GRANT UPDATE(state,version) ON dock_visit TO atlas_app;
GRANT UPDATE(verified_at,actor) ON dock_check TO atlas_app;

CREATE FUNCTION invalidate_dock_visit() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 WITH changed AS (
 UPDATE dock_visit v SET state='INVALID',version=v.version+1 FROM dock_check c
 WHERE c.tenant_id=NEW.tenant_id AND c.unit_id=NEW.id AND v.tenant_id=c.tenant_id AND v.id=c.visit_id
 AND v.state IN ('QUEUED','READY') RETURNING v.tenant_id,v.id,v.version,v.site_id)
 INSERT INTO domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 SELECT tenant_id,id,version,'DockVisitInvalidated',current_setting('atlas.correlation_id')::uuid,NEW.id,
 jsonb_build_object('siteId',site_id,'packageId',NEW.id) FROM changed;
 RETURN NEW;
END $$;
CREATE TRIGGER invalidate_dock_visit AFTER UPDATE OF state ON handling_unit FOR EACH ROW
 WHEN(OLD.state='SEALED' AND NEW.state IN ('VOID','REOPENED')) EXECUTE FUNCTION invalidate_dock_visit();

CREATE VIEW dock_candidate AS
 SELECT o.tenant_id,o.site_id,o.id order_id,o.destination,o.version order_version,o.promised_on,
 count(*) packages,sum(h.gross_g)::bigint gross_g,sum(h.width_mm::bigint*h.depth_mm*h.height_mm)::bigint volume_mm3,
 min(b.valid_until) valid_until
 FROM order_summary o JOIN handling_unit h ON h.tenant_id=o.tenant_id AND h.order_id=o.id AND h.state='SEALED'
 JOIN site w ON w.tenant_id=o.tenant_id AND w.id=o.site_id
 CROSS JOIN LATERAL (
 SELECT bool_and(a.packed=r.quantity) reconciled,min(least(r.expires_at,a.shelf_end)) valid_until
 FROM order_line l JOIN reservation r ON r.tenant_id=l.tenant_id AND r.order_line_id=l.id AND r.released_at IS NULL
 CROSS JOIN LATERAL (SELECT coalesce(sum(s.packed),0) packed,min((s.expires_on+1)::timestamp AT TIME ZONE w.zone) shelf_end
 FROM pack_source s WHERE s.tenant_id=r.tenant_id AND s.reservation_id=r.id) a
 WHERE l.tenant_id=o.tenant_id AND l.order_id=o.id) b
 WHERE o.status='ALLOCATED' AND b.reconciled AND b.valid_until>now()
 GROUP BY o.tenant_id,o.site_id,o.id,o.destination,o.version,o.promised_on
 HAVING count(*) BETWEEN 1 AND 200 AND sum(h.width_mm::bigint*h.depth_mm*h.height_mm)<=9000000000000000;
GRANT SELECT ON dock_candidate TO atlas_app;
