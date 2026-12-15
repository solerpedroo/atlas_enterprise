BEGIN;
SET LOCAL search_path=operations,public;
CREATE TEMP TABLE demo ON COMMIT DROP AS
 SELECT id AS tenant_id, :seed::integer AS seed FROM organization
 WHERE id='20000000-0000-4000-8000-000000000001';
CREATE TEMP TABLE nodes ON COMMIT DROP AS
 SELECT * FROM (VALUES
 ('FAB-02','Fábrica Jundiaí','FACTORY',-46.88,-23.18,'America/Sao_Paulo'),
 ('CD-02','CD Limeira','DC',-47.40,-22.56,'America/Sao_Paulo'),
 ('PORT-02','Terminal de destino','TERMINAL',-56.21,-34.90,'America/Montevideo'),
 ('FOR-01','Insumos da Serra','SUPPLIER',-46.84,-22.76,'America/Sao_Paulo'),
 ('FOR-02','Metais do Vale','SUPPLIER',-47.31,-22.73,'America/Sao_Paulo'),
 ('FOR-03','Embalagens do Interior','SUPPLIER',-47.45,-22.71,'America/Sao_Paulo')
 ) n(code,name,kind,lon,lat,zone)
 UNION ALL
 SELECT 'DEST-'||lpad(i::text,2,'0'),'Cliente regional '||i,'DESTINATION',
 -47.52+mod(i*137+seed,630)*0.001,-23.23+mod(i*97+seed,650)*0.001,'America/Sao_Paulo'
 FROM demo CROSS JOIN generate_series(2,30) i;
INSERT INTO site(tenant_id,id,code,name,kind,coordinates,zone)
 SELECT tenant_id,md5(tenant_id::text||code)::uuid,code,name,kind,st_setsrid(st_makepoint(lon,lat),4326),zone
 FROM demo CROSS JOIN nodes ORDER BY code ON CONFLICT DO NOTHING;
CREATE TEMP TABLE added ON COMMIT DROP AS
 SELECT s.tenant_id,s.id,s.code,s.kind FROM demo JOIN site s USING(tenant_id) JOIN nodes USING(code,kind)
 WHERE s.id=md5(s.tenant_id::text||s.code)::uuid;
DO $$ BEGIN
 IF (SELECT count(*) FROM added)<>35 THEN RAISE EXCEPTION 'demo site key collision'; END IF;
END $$;
INSERT INTO location(tenant_id,id,site_id,code)
 SELECT tenant_id,md5(id::text||'MAIN')::uuid,id,'MAIN' FROM added ON CONFLICT DO NOTHING;
INSERT INTO site_grant
 SELECT m.tenant_id,m.subject,a.id FROM membership m JOIN added a USING(tenant_id)
 WHERE m.version=1 AND m.subject IN ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003')
 ON CONFLICT DO NOTHING;
INSERT INTO partner(tenant_id,id,site_id,kind)
 SELECT tenant_id,md5(id::text||'partner')::uuid,id,CASE WHEN kind='SUPPLIER' THEN kind ELSE 'CUSTOMER' END
 FROM added WHERE kind IN ('SUPPLIER','DESTINATION') ON CONFLICT DO NOTHING;
WITH legs AS (
 SELECT * FROM (VALUES
 ('FOR-01','FAB-01','ROAD',4200,32000),('FOR-02','FAB-01','ROAD',3600,31500),('FOR-03','FAB-02','ROAD',5400,42000),
 ('FAB-02','CD-02','ROAD',7200,62000),('CD-02','PORT-01','ROAD',14400,160000),
 ('PORT-01','PORT-02','SEA',172800,680000)
 ) t(src,dst,mode,seconds,cents)
 UNION ALL SELECT CASE WHEN code<'DEST-15' THEN 'CD-01' ELSE 'CD-02' END,code,'ROAD',
 1800+code_number*120,15000+code_number*500
 FROM (SELECT code,right(code,2)::integer code_number FROM added WHERE kind='DESTINATION') d
)
INSERT INTO lane(tenant_id,id,source,destination,mode,duration_s,capacity_kg,cost_cents)
 SELECT a.tenant_id,md5(a.id::text||b.id::text)::uuid,a.id,b.id,mode,seconds,
 CASE WHEN mode='SEA' THEN 2000000 ELSE 10000 END,cents
 FROM demo d CROSS JOIN legs JOIN site a ON a.code=src JOIN site b ON b.tenant_id=a.tenant_id AND b.code=dst
 WHERE d.tenant_id=a.tenant_id ORDER BY src,dst ON CONFLICT DO NOTHING;
INSERT INTO product(tenant_id,id,sku,name,uom,mass_g,width_mm,height_mm,depth_mm,cost_cents,safety,lead_days,packaging,max_stack_g,temperature,perishable)
 SELECT tenant_id,md5(tenant_id::text||sku)::uuid,sku,'Peça industrial '||i,'UN',200+mod(i*257+seed,3000),
 80+mod(i,5)*20,100+mod(i,7)*10,60+mod(i,4)*10,400+mod(i*131+seed,5000),mod(i,10),1+mod(i,12),'Caixa',15000,
 CASE WHEN mod(i,9)=0 THEN 'CHILLED' ELSE 'AMBIENT' END,mod(i,9)=0
 FROM demo CROSS JOIN (SELECT i,'SKU-'||lpad(i::text,3,'0') AS sku FROM generate_series(1,72) i) t
 ORDER BY i ON CONFLICT DO NOTHING;
DO $$ BEGIN
 IF (SELECT count(*) FROM product p JOIN demo USING(tenant_id) WHERE p.sku ~ '^SKU-0[0-9]{2}$'
 AND p.id=md5(p.tenant_id::text||p.sku)::uuid)<>72 THEN RAISE EXCEPTION 'demo SKU key collision'; END IF;
END $$;
COMMIT;
