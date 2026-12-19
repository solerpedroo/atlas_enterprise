BEGIN;
SET LOCAL search_path=operations,public;
INSERT INTO membership(tenant_id,subject,role,display_name)
 VALUES('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000010','TRANSPORT','transporte.demo')
 ON CONFLICT DO NOTHING;
INSERT INTO site_grant
 SELECT m.tenant_id,m.subject,s.id FROM membership m JOIN site s USING(tenant_id)
 WHERE m.subject='10000000-0000-4000-8000-000000000010' AND m.version=1 AND s.code IN ('FAB-01','FAB-02','CD-01','CD-02')
 ON CONFLICT DO NOTHING;
CREATE TEMP TABLE fleet_seed ON COMMIT DROP AS
 SELECT s.tenant_id,s.id site_id,n,lpad(n::text,2,'0') suffix,
 (ARRAY['VAN','TRUCK','UTILITY'])[(n-1)%3+1] vehicle_class
 FROM generate_series(1,CASE WHEN :'fixture'='micro' THEN 2 ELSE 20 END) n
 JOIN site s ON s.tenant_id='20000000-0000-4000-8000-000000000001'
 AND s.code=CASE WHEN n<=8 THEN 'FAB-01' WHEN n<=12 THEN 'FAB-02' WHEN n<=16 THEN 'CD-01' ELSE 'CD-02' END;
INSERT INTO fleet_resource(tenant_id,id,site_id,code,kind,vehicle_class,ownership,width_mm,height_mm,depth_mm,payload_g,
 temperature,fixed_cents,km_cents,hour_cents)
 SELECT tenant_id,md5(tenant_id::text||'VEH-'||suffix)::uuid,site_id,'VEH-'||suffix,'VEHICLE',vehicle_class,
 CASE WHEN n%4=0 THEN 'CONTRACTED' ELSE 'OWN' END,
 (ARRAY[1600,2400,1350])[(n-1)%3+1],(ARRAY[1800,2450,1350])[(n-1)%3+1],(ARRAY[3100,7500,2000])[(n-1)%3+1],
 (ARRAY[1400000,12000000,700000])[(n-1)%3+1],
 CASE WHEN n%10=0 THEN 'FROZEN' WHEN n%5=0 THEN 'CHILLED' ELSE 'AMBIENT' END,
 (ARRAY[8000,25000,5000])[(n-1)%3+1],(ARRAY[240,580,170])[(n-1)%3+1],(ARRAY[3500,6500,2700])[(n-1)%3+1]
 FROM fleet_seed ORDER BY n ON CONFLICT DO NOTHING;
INSERT INTO fleet_resource(tenant_id,id,site_id,code,kind,vehicle_class)
 SELECT tenant_id,md5(tenant_id::text||'DRV-'||suffix)::uuid,site_id,'DRV-'||suffix,'DRIVER',vehicle_class
 FROM fleet_seed ORDER BY n ON CONFLICT DO NOTHING;
INSERT INTO membership(tenant_id,subject,role,display_name) VALUES
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000011','DRIVER','motorista.demo'),
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000012','DRIVER','motorista2.demo')
 ON CONFLICT DO NOTHING;
INSERT INTO driver_account(tenant_id,subject,driver_id)
 SELECT r.tenant_id,m.subject,r.id FROM fleet_resource r JOIN membership m USING(tenant_id)
 WHERE r.tenant_id='20000000-0000-4000-8000-000000000001' AND m.role='DRIVER' AND r.kind='DRIVER'
 AND ((m.subject='10000000-0000-4000-8000-000000000011' AND r.code='DRV-01')
 OR (m.subject='10000000-0000-4000-8000-000000000012' AND r.code='DRV-02'))
 ON CONFLICT DO NOTHING;
COMMIT;
