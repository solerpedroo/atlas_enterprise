BEGIN;
SET LOCAL search_path=operations,public;
-- Install the original recipe once, only for an empty factory.
WITH inserted AS (
 INSERT INTO bom_version(tenant_id,id,site_id,product_id,uom,version,effective_from,yield_bps)
 SELECT s.tenant_id,md5(s.id::text||'KIT-A-v1')::uuid,s.id,p.id,p.uom,1,DATE '2020-01-01',10000
 FROM site s JOIN product p USING(tenant_id) JOIN organization o ON o.id=s.tenant_id
 WHERE o.name='Atlas Demo Industries' AND s.code='FAB-01' AND p.sku='KIT-A'
 AND NOT EXISTS (SELECT 1 FROM bom_version v WHERE v.tenant_id=s.tenant_id AND v.site_id=s.id)
 ON CONFLICT DO NOTHING RETURNING tenant_id,id
)
INSERT INTO bom_component(tenant_id,bom_id,component_id,uom,quantity)
 SELECT b.tenant_id,b.id,p.id,p.uom,CASE p.sku WHEN 'COMP-A' THEN 2 ELSE 1 END
 FROM inserted b JOIN product p USING(tenant_id) WHERE p.sku IN ('COMP-A','COMP-B');
COMMIT;
