CREATE VIEW pick_source AS
 SELECT r.tenant_id,r.site_id,r.id reservation_id,r.order_line_id,l.order_id,m.id movement_id,
 s.id stock_id,s.location_id,b.code location,p.sku,k.code lot,k.expires_on,m.reserved_delta quantity,
 m.reserved_delta::numeric*p.mass_g mass_g,m.reserved_delta::numeric*p.width_mm*p.height_mm*p.depth_mm volume_mm3,
 m.occurred_at,r.expires_at
 FROM reservation r JOIN stock_movement m ON m.tenant_id=r.tenant_id AND m.reference=r.id AND m.kind='RESERVE'
 JOIN stock s ON s.tenant_id=r.tenant_id AND s.id=m.stock_id AND s.site_id=r.site_id
 JOIN warehouse_place b ON b.tenant_id=s.tenant_id AND b.location_id=s.location_id AND b.kind='BIN'
 JOIN inventory_lot k ON k.tenant_id=s.tenant_id AND k.id=s.lot_id
 JOIN product p ON p.tenant_id=k.tenant_id AND p.id=k.product_id AND p.id=r.product_id
 JOIN site w ON w.tenant_id=r.tenant_id AND w.id=r.site_id
 LEFT JOIN order_line l ON l.tenant_id=r.tenant_id AND l.id=r.order_line_id
 LEFT JOIN sales_order o ON o.tenant_id=l.tenant_id AND o.id=l.order_id
 WHERE r.released_at IS NULL AND r.expires_at>now() AND s.reserved>=m.reserved_delta
 AND (r.order_line_id IS NULL OR o.stage='CONFIRMED') AND p.active AND w.active
 AND (k.expires_on IS NULL OR k.expires_on>=(now() AT TIME ZONE w.zone)::date);
CREATE TABLE picking_run(
 tenant_id uuid, id uuid, site_id uuid NOT NULL, actor uuid NOT NULL,
 layout_revision integer NOT NULL, staging uuid NOT NULL, sources jsonb NOT NULL CHECK(jsonb_typeof(sources)='array'),
 request_event uuid NOT NULL,response_event uuid, input_hash text NOT NULL CHECK(input_hash ~ '^[0-9a-f]{64}$'),
 state text NOT NULL DEFAULT 'QUEUED' CHECK(state IN ('QUEUED','SUCCEEDED','PARTIAL','TIMED_OUT')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),finished_at timestamptz,result jsonb,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,site_id,id),UNIQUE(tenant_id,request_event), UNIQUE(tenant_id,response_event),
 FOREIGN KEY(tenant_id,site_id) REFERENCES warehouse_floor, FOREIGN KEY(tenant_id,actor) REFERENCES membership,
 FOREIGN KEY(tenant_id,site_id,staging) REFERENCES location(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,request_event) REFERENCES domain_outbox,
 CHECK((state='QUEUED')=(finished_at IS NULL)),CHECK((response_event IS NULL)=(result IS NULL))
);
CREATE INDEX picking_recent ON picking_run(tenant_id,site_id,created_at DESC);
CREATE INDEX picking_pending ON picking_run(created_at) WHERE state='QUEUED';
GRANT SELECT ON pick_source TO atlas_app;
GRANT SELECT,INSERT ON picking_run TO atlas_app;
GRANT UPDATE(state,result,finished_at,response_event) ON picking_run TO atlas_app;
