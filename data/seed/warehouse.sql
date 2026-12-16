BEGIN;
SET LOCAL search_path=operations,public;
CREATE TEMP TABLE new_floors ON COMMIT DROP AS
WITH added AS (
 INSERT INTO warehouse_floor(tenant_id,site_id,width_mm,depth_mm,height_mm)
 SELECT tenant_id,id,16000,14000,5000 FROM site
 WHERE code IN ('FAB-01','FAB-02','CD-01','CD-02') AND kind IN ('FACTORY','DC')
 AND id=md5(tenant_id::text||code)::uuid ON CONFLICT DO NOTHING RETURNING tenant_id,site_id
) SELECT * FROM added;
CREATE TEMP TABLE seed_places ON COMMIT DROP AS
SELECT tenant_id,site_id,md5(site_id::text||'/'||code)::uuid id,d.* FROM new_floors CROSS JOIN (
 SELECT 'R'||r||'-N'||n code,'BIN' kind,CASE WHEN r<6 THEN 'A' ELSE 'B' END area,'R'||r rack,n tier,
  2500+((r-1)%5)*2200 x,2500+((r-1)/5)*4000 z,(n-1)*1300 y,2000 w,1200 d,1200 h,
  500000 mass,CASE WHEN r=10 THEN 'CHILLED' ELSE 'AMBIENT' END temp
 FROM generate_series(1,10) r CROSS JOIN generate_series(1,3) n
 UNION ALL VALUES
 ('C1','AISLE','FLUXO',NULL,NULL::integer,0,0,0,2000,10000,5000,NULL,NULL),
 ('C2','AISLE','FLUXO',NULL,NULL,2000,0,0,14000,2000,5000,NULL,NULL),
 ('C3','AISLE','FLUXO',NULL,NULL,2000,4000,0,14000,2000,5000,NULL,NULL),
 ('C4','AISLE','FLUXO',NULL,NULL,2000,8000,0,14000,2000,5000,NULL,NULL),
 ('ST-01','STAGING','EXPEDICAO',NULL,NULL,2500,10000,0,6000,4000,4000,8000000,'AMBIENT'),
 ('D-01','DOCK','EXPEDICAO',NULL,NULL,9000,10000,0,5000,4000,5000,NULL,NULL)
) d;
INSERT INTO location(tenant_id,site_id,id,code) SELECT tenant_id,site_id,id,code FROM seed_places WHERE mass IS NOT NULL;
INSERT INTO warehouse_place(tenant_id,site_id,id,code,kind,area,rack,tier,location_id,x_mm,z_mm,y_mm,width_mm,depth_mm,height_mm,max_mass_g,temperature)
 SELECT tenant_id,site_id,id,code,kind,area,rack,tier,CASE WHEN mass IS NOT NULL THEN id END,x,z,y,w,d,h,mass,temp FROM seed_places;
COMMIT;
