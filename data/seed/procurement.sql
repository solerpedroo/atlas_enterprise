BEGIN;
SET LOCAL search_path=operations,public;
INSERT INTO membership(tenant_id,subject,role,display_name)
 VALUES('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000007','BUYER','compras.demo')
 ON CONFLICT DO NOTHING;
INSERT INTO site_grant
 SELECT m.tenant_id,m.subject,s.id FROM membership m JOIN site s USING(tenant_id)
 WHERE m.subject='10000000-0000-4000-8000-000000000007' AND m.version=1
 AND s.code IN ('FAB-01','CD-01','FOR-01','FOR-02','FOR-03') ON CONFLICT DO NOTHING;
INSERT INTO supplier_offer(tenant_id,id,supplier_id,product_id,revision,lead_days,minimum,multiple,daily_limit,unit_cents)
 SELECT s.tenant_id,md5(a.id::text||p.id::text||'v1')::uuid,a.id,p.id,1,t.days,t.moq,t.step,t.cap,p.cost_cents+t.extra
 FROM (VALUES ('FOR-01',2,5,5,500,0),('FOR-02',1,1,1,100,50),('FOR-03',4,10,10,1000,-20)) t(code,days,moq,step,cap,extra)
 JOIN site s ON s.code=t.code JOIN partner a ON a.tenant_id=s.tenant_id AND a.site_id=s.id AND a.kind='SUPPLIER'
 JOIN product p ON p.tenant_id=s.tenant_id AND p.sku IN ('COMP-A','COMP-B')
 WHERE s.tenant_id='20000000-0000-4000-8000-000000000001' AND p.cost_cents+t.extra>0 ON CONFLICT DO NOTHING;
COMMIT;
