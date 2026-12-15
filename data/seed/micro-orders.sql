BEGIN;
SET LOCAL search_path=operations,public;
CREATE TEMP TABLE micro_orders ON COMMIT DROP AS
 SELECT w.tenant_id,md5(w.tenant_id::text||'micro/order/'||n)::uuid id,w.id site_id,a.id customer_id,p.id product_id,
 n,qty,mode,terms FROM (VALUES(1,'KIT-A',12,'DOMESTIC','Micro 01 · Entrega doméstica'),
 (2,'KIT-A',8,'EXPORT','Micro 02 · Exportação'),(3,'COMP-A',3,'DOMESTIC','Micro 03 · Cancelamento antes do despacho')) x(n,sku,qty,mode,terms)
 JOIN product p ON p.sku=x.sku JOIN site w ON w.tenant_id=p.tenant_id AND w.code='FAB-01'
 JOIN site d ON w.tenant_id=d.tenant_id AND d.code='DEST-01'
 JOIN partner a ON d.tenant_id=a.tenant_id AND a.site_id=d.id AND a.kind='CUSTOMER'
 WHERE w.tenant_id='20000000-0000-4000-8000-000000000001';
DO $$ BEGIN IF (SELECT count(*) FROM micro_orders)<>3 THEN RAISE EXCEPTION 'missing micro inputs'; END IF; END $$;
CREATE TEMP TABLE new_orders ON COMMIT DROP AS
 WITH created AS (
 INSERT INTO sales_order(tenant_id,id,customer_id,site_id,promised_on,priority,mode,terms,partial)
 SELECT tenant_id,id,customer_id,site_id,date '2098-02-03'+n,n,mode,terms,false FROM micro_orders
 ON CONFLICT DO NOTHING RETURNING tenant_id,id)
 SELECT m.* FROM micro_orders m JOIN created USING(tenant_id,id);
INSERT INTO order_line(tenant_id,id,order_id,site_id,product_id,quantity)
 SELECT tenant_id,md5(id::text||'line')::uuid,id,site_id,product_id,qty FROM new_orders;
INSERT INTO domain_outbox(tenant_id,event_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 SELECT o.tenant_id,md5(o.id::text||'created')::uuid,o.id,1,'OrderCreated',o.id,o.id,
 jsonb_build_object('siteId',o.site_id,'status',o.status,'promisedOn',o.promised_on)
 FROM order_summary o JOIN new_orders n USING(tenant_id,id);
INSERT INTO audit_entry(tenant_id,actor,action,command_key,resource,correlation_id,before_data,after_data,reason)
 SELECT tenant_id,'10000000-0000-4000-8000-000000000001','OrderCreated',id,id,id,'null'::jsonb,
 jsonb_build_object('fixture','micro','index',n,'quantity',qty,'productId',product_id),'Carga inicial micro' FROM new_orders;
COMMIT;
