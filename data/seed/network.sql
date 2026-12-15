BEGIN;
SET LOCAL search_path=operations,public;
INSERT INTO partner(tenant_id,id,site_id,kind)
 SELECT tenant_id,md5(id::text||'customer')::uuid,id,'CUSTOMER' FROM site
 WHERE code='DEST-01' AND kind='DESTINATION' ON CONFLICT DO NOTHING;
INSERT INTO lane(tenant_id,id,source,destination,mode,duration_s,capacity_kg,cost_cents)
 SELECT s.tenant_id,md5(s.id::text||d.id::text)::uuid,s.id,d.id,'ROAD',x.seconds,10000,x.cents
 FROM (VALUES ('FAB-01','CD-01',2400,20000),('CD-01','PORT-01',12600,150000),('CD-01','DEST-01',3600,30000)) x(src,dst,seconds,cents)
 JOIN site s ON s.code=x.src JOIN site d ON d.tenant_id=s.tenant_id AND d.code=x.dst
 WHERE s.tenant_id IN ('20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002') ON CONFLICT DO NOTHING;
COMMIT;
