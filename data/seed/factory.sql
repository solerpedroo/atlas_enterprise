BEGIN;
SET LOCAL search_path=operations,public;
INSERT INTO membership(tenant_id,subject,role,display_name)
 VALUES('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000009','SUPERVISOR','producao.demo')
 ON CONFLICT DO NOTHING;
INSERT INTO site_grant
 SELECT m.tenant_id,m.subject,s.id FROM membership m JOIN site s USING(tenant_id)
 WHERE m.subject='10000000-0000-4000-8000-000000000009' AND m.version=1 AND s.code IN ('FAB-01','FAB-02')
 ON CONFLICT DO NOTHING;
INSERT INTO work_center
 SELECT s.tenant_id,s.id,c.code FROM site s JOIN organization o ON o.id=s.tenant_id
 CROSS JOIN (VALUES ('PROCESSO'),('MONTAGEM')) c(code)
 WHERE o.name='Atlas Demo Industries' AND s.kind='FACTORY' AND s.code IN ('FAB-01','FAB-02')
 ON CONFLICT DO NOTHING;
WITH added AS (
 INSERT INTO machine(tenant_id,site_id,code,center,capacity)
 SELECT w.tenant_id,w.site_id,left(w.code,3)||'-0'||n,w.code,500
 FROM work_center w JOIN site s ON s.tenant_id=w.tenant_id AND s.id=w.site_id
 CROSS JOIN generate_series(1,CASE WHEN EXISTS(
  SELECT FROM site WHERE tenant_id=w.tenant_id AND code='FAB-02') THEN 3 ELSE 1 END) n
 WHERE w.tenant_id='20000000-0000-4000-8000-000000000001' AND s.code IN ('FAB-01','FAB-02')
 AND w.code IN ('PROCESSO','MONTAGEM') ON CONFLICT DO NOTHING RETURNING *
)
INSERT INTO machine_shift
 SELECT tenant_id,site_id,code,d,begin_min,finish_min FROM added
 CROSS JOIN generate_series(1,5) d CROSS JOIN (VALUES(360,840),(840,1320)) t(begin_min,finish_min);
COMMIT;
