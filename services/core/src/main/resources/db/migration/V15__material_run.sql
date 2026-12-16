CREATE TABLE material_run (
 tenant_id uuid, id uuid, site_id uuid NOT NULL, product_id uuid NOT NULL,
 actor uuid NOT NULL, request_event uuid NOT NULL, response_event uuid UNIQUE,
 input_hash char(64) NOT NULL, horizon integer NOT NULL CHECK(horizon BETWEEN 1 AND 366),
 state text NOT NULL DEFAULT 'QUEUED' CHECK(state IN ('QUEUED','SUCCEEDED','TIMED_OUT','FAILED')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), finished_at timestamptz,
 result jsonb, failure text,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,request_event),
 FOREIGN KEY(tenant_id,request_event) REFERENCES domain_outbox(tenant_id,event_id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership,
 FOREIGN KEY(tenant_id,site_id) REFERENCES site,
 FOREIGN KEY(tenant_id,product_id) REFERENCES product,
 CHECK((state='QUEUED')=(finished_at IS NULL)),
 CHECK((state IN ('FAILED','TIMED_OUT'))=(failure IS NOT NULL)),
 CHECK(state<>'SUCCEEDED' OR (result IS NOT NULL AND response_event IS NOT NULL))
);
CREATE INDEX material_history ON material_run(tenant_id,site_id,product_id,created_at DESC,id);
CREATE INDEX material_pending ON material_run(tenant_id,created_at) WHERE state='QUEUED';
GRANT SELECT,INSERT ON material_run TO atlas_app;
GRANT UPDATE(state,finished_at,response_event,result,failure) ON material_run TO atlas_app;

-- Read all sources at one statement snapshot. Never borrow uninspected or reserved material.
CREATE FUNCTION material_snapshot(org uuid, factory uuid, root_product uuid, days integer, principal uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,operations,pg_temp AS $$
 WITH RECURSIVE calendar AS (
  SELECT (now() AT TIME ZONE zone)::date AS first_day
  FROM site WHERE tenant_id=org AND id=factory AND active AND kind='FACTORY'
 ), versions AS (
  SELECT b.*,greatest(0,b.effective_from-first_day) AS start_day
  FROM bom_period b CROSS JOIN calendar WHERE b.tenant_id=org AND b.site_id=factory
    AND b.validity && daterange(first_day,first_day+days,'[)')
 ), scope(product_id) AS (
  SELECT root_product
  UNION
  SELECT c.component_id FROM scope s JOIN versions b ON b.product_id=s.product_id
  JOIN bom_component c ON c.tenant_id=org AND c.bom_id=b.id
 ), parts AS (
  SELECT p.* FROM scope s JOIN product p ON p.tenant_id=org AND p.id=s.product_id
 ), recipes AS (
  SELECT b.product_id,b.id,b.start_day,b.yield_bps,jsonb_object_agg(p.sku,c.quantity) AS components
  FROM versions b JOIN bom_component c ON c.tenant_id=org AND c.bom_id=b.id
  JOIN parts p ON p.id=c.component_id GROUP BY b.product_id,b.id,b.start_day,b.yield_bps
 ), stock_lots AS (
  SELECT l.product_id,least(days,coalesce(l.expires_on-first_day,days)) AS last_day,
   sum(s.physical-s.reserved-s.blocked) AS free
  FROM stock s JOIN inventory_lot l ON l.tenant_id=s.tenant_id AND l.id=s.lot_id CROSS JOIN calendar
  WHERE s.tenant_id=org AND s.site_id=factory AND s.physical>s.reserved+s.blocked
    AND (l.expires_on IS NULL OR l.expires_on>=first_day)
  GROUP BY l.product_id,2
 ), demand_sources AS (
  SELECT l.product_id,greatest(o.promised_on-first_day,0) AS day,
   sum(l.quantity) FILTER(WHERE o.promised_on>=first_day) confirmed,sum(l.backorder) outstanding,
   0 AS independent,0 AS incoming
  FROM order_position l JOIN sales_order o ON l.tenant_id=o.tenant_id AND l.order_id=o.id CROSS JOIN calendar
  WHERE l.tenant_id=org AND l.site_id=factory AND o.stage='CONFIRMED' AND o.promised_on<first_day+days
  GROUP BY l.product_id,2
  UNION ALL
  (SELECT DISTINCT ON (d.product_id,d.day) d.product_id,d.day-first_day,0,0,d.quantity,0
   FROM demand_revision d CROSS JOIN calendar WHERE d.tenant_id=org AND d.site_id=factory AND d.kind='PLAN'
   AND d.day>=first_day AND d.day<first_day+days ORDER BY d.product_id,d.day,d.version DESC)
  UNION ALL
  SELECT p.product_id,p.expected_on-first_day,0,0,0,p.quantity-p.received
  FROM purchase_schedule p CROSS JOIN calendar WHERE p.tenant_id=org AND p.site_id=factory
   AND p.status IN ('ORDERED','PARTIAL_RECEIPT') AND p.expected_on>=first_day AND p.expected_on<first_day+days
 ), buckets AS (
  SELECT product_id,day,sum(outstanding)+greatest(0,sum(independent)-coalesce(sum(confirmed),0)) AS required,
    sum(incoming) AS scheduled FROM demand_sources GROUP BY product_id,day
 ), offers AS (
  SELECT DISTINCT ON(f.product_id) f.* FROM current_offer f
   JOIN partner a ON a.tenant_id=f.tenant_id AND a.id=f.supplier_id
   JOIN site w ON w.tenant_id=a.tenant_id AND w.id=a.site_id AND w.active
   JOIN site_grant g ON g.tenant_id=w.tenant_id AND g.site_id=w.id AND g.subject=principal
   WHERE f.tenant_id=org AND NOT EXISTS(SELECT FROM versions b WHERE b.product_id=f.product_id)
   ORDER BY f.product_id,f.lead_days,f.unit_cents,f.id
 )
 SELECT jsonb_build_object('start',first_day,'horizon',days,'seed',42,'timeLimitMs',5000,
 'items',(SELECT jsonb_agg(jsonb_build_object(
   'productId',p.id,'sku',p.sku,'safety',p.safety,'leadDays',coalesce(f.lead_days,p.lead_days),
   'minimum',coalesce(f.minimum,1),'multiple',coalesce(f.multiple,1),'offerId',f.id,
   'lots',coalesce((SELECT jsonb_agg(jsonb_build_object('free',free,'lastDay',last_day)
      ORDER BY last_day) FROM stock_lots l WHERE l.product_id=p.id),'[]'),
   'demand',coalesce((SELECT jsonb_agg(jsonb_build_object('day',day,'required',required,'scheduled',scheduled)
      ORDER BY day) FROM buckets d WHERE d.product_id=p.id),'[]'),
   'recipes',coalesce((SELECT jsonb_agg(jsonb_build_object('id',b.id,'start',start_day,
      'yieldBps',yield_bps,'components',components) ORDER BY start_day) FROM recipes b WHERE b.product_id=p.id),'[]')
 ) ORDER BY p.sku) FROM parts p LEFT JOIN offers f ON f.product_id=p.id))
 FROM calendar WHERE (SELECT count(*) FROM parts) BETWEEN 1 AND 500
 AND (SELECT count(*) FROM parts)*days<=20000
 AND NOT EXISTS(SELECT FROM parts WHERE NOT active OR lead_days>3650 OR safety>9007199254740991)
 AND (SELECT count(*) FROM versions b JOIN bom_component c ON c.tenant_id=org AND c.bom_id=b.id
      JOIN parts p ON p.id=b.product_id)<=10000;
$$;
REVOKE ALL ON FUNCTION material_snapshot(uuid,uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION material_snapshot(uuid,uuid,uuid,integer,uuid) TO atlas_app;
