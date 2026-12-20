BEGIN;
SET LOCAL search_path=operations,public;
INSERT INTO membership(tenant_id,subject,role,display_name)
 VALUES('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000013','PORT_OPERATOR','porto.demo')
 ON CONFLICT DO NOTHING;
INSERT INTO site_grant
 SELECT m.tenant_id,m.subject,s.id FROM membership m JOIN site s USING(tenant_id)
 WHERE m.subject='10000000-0000-4000-8000-000000000013' AND m.version=1 AND m.role='PORT_OPERATOR'
 AND s.kind='TERMINAL' AND s.code IN ('PORT-01','PORT-02')
 ON CONFLICT DO NOTHING;

INSERT INTO port_asset(tenant_id,site_id,id,kind,code,lanes,length_mm,lift_g,teu)
 SELECT s.tenant_id,s.id,md5(s.id::text||a.kind||a.code)::uuid,a.kind,a.code,a.lanes,a.length_mm,a.lift_g,a.teu
 FROM site s CROSS JOIN (VALUES
 ('YARD','PAT-01',NULL,NULL,NULL,NULL),('GATE','G-01',2,NULL,NULL,NULL),
 ('BERTH','B-01',NULL,220000,NULL,NULL),('CRANE','Q-01',NULL,NULL,40000000,NULL),
 ('VESSEL','ATLAS-01',NULL,180000,NULL,800)
 ) a(kind,code,lanes,length_mm,lift_g,teu)
 WHERE s.tenant_id='20000000-0000-4000-8000-000000000001' AND s.kind='TERMINAL'
 AND (s.code='PORT-01' OR (s.code='PORT-02' AND :'fixture'='demo' AND a.kind<>'VESSEL'))
 ON CONFLICT DO NOTHING;
INSERT INTO port_block(tenant_id,site_id,yard_id,id,code,bays,rows,tiers,feet,max_gross_g,max_height_mm)
 SELECT s.tenant_id,s.id,y.id,md5(y.id::text||b.code)::uuid,b.code,4,3,3,b.feet,32000000,2896
 FROM site s JOIN port_asset y ON y.tenant_id=s.tenant_id AND y.site_id=s.id AND y.kind='YARD' AND y.code='PAT-01'
 CROSS JOIN (VALUES ('A20',20),('B40',40)) b(code,feet)
 WHERE s.tenant_id='20000000-0000-4000-8000-000000000001'
 AND (s.code='PORT-01' OR (s.code='PORT-02' AND :'fixture'='demo'))
 ON CONFLICT DO NOTHING;
COMMIT;
