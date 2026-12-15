BEGIN;
SET LOCAL search_path=operations,public;
INSERT INTO membership(tenant_id,subject,role,display_name)
 VALUES('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000006','CUSTOMER','cliente.demo')
 ON CONFLICT DO NOTHING;
INSERT INTO customer_account
 SELECT s.tenant_id,'10000000-0000-4000-8000-000000000006',p.id
 FROM site s JOIN partner p ON p.tenant_id=s.tenant_id AND p.site_id=s.id
 WHERE s.tenant_id='20000000-0000-4000-8000-000000000001' AND s.code='DEST-01' AND p.kind='CUSTOMER'
 ON CONFLICT DO NOTHING;
COMMIT;
