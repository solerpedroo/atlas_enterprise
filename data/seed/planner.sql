BEGIN;
SET LOCAL search_path=operations,public;
INSERT INTO membership(tenant_id,subject,role,display_name)
 VALUES('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000008','PLANNER','planejamento.demo')
 ON CONFLICT DO NOTHING;
INSERT INTO site_grant
 SELECT m.tenant_id,m.subject,s.id FROM membership m JOIN site s USING(tenant_id)
 WHERE m.subject='10000000-0000-4000-8000-000000000008' AND m.version=1 AND s.code IN ('FAB-01','CD-01','DEST-01') ON CONFLICT DO NOTHING;
COMMIT;
