BEGIN;
SET LOCAL search_path=operations,public;
INSERT INTO site(tenant_id,id,code,name,kind,coordinates,zone)
SELECT o.id,md5(o.id::text||x.code)::uuid,x.code,x.name,x.kind,st_setsrid(st_makepoint(x.lon,x.lat),4326),'America/Sao_Paulo'
FROM organization o CROSS JOIN (VALUES
 ('FAB-01','Fábrica Campinas','FACTORY',-47.08,-22.91),
 ('CD-01','CD Valinhos','DC',-46.99,-22.97),
 ('PORT-01','Terminal Santos','TERMINAL',-46.31,-23.95),
 ('DEST-01','Destino regional','DESTINATION',-47.2,-22.8)
) x(code,name,kind,lon,lat) WHERE o.name IN ('Atlas Demo Industries','Atlas Isolation Lab') ON CONFLICT DO NOTHING;
INSERT INTO site_grant SELECT m.tenant_id,m.subject,s.id FROM membership m JOIN site s USING(tenant_id)
 WHERE m.version=1 AND m.subject IN ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003')
 AND s.code IN ('FAB-01','CD-01','PORT-01','DEST-01') ON CONFLICT DO NOTHING;
INSERT INTO location(tenant_id,id,site_id,code)
 SELECT tenant_id,md5(id::text||'MAIN')::uuid,id,'MAIN' FROM site WHERE code IN ('FAB-01','CD-01','PORT-01','DEST-01') ON CONFLICT DO NOTHING;
INSERT INTO product(tenant_id,id,sku,name,uom,mass_g,width_mm,height_mm,depth_mm,cost_cents,safety,lead_days,packaging,max_stack_g,temperature,perishable)
 SELECT o.id,md5(o.id::text||sku)::uuid,sku,label,'UN',mass,100,100,100,cost,0,2,'Caixa',5000,'AMBIENT',false
 FROM organization o CROSS JOIN (VALUES ('COMP-A','Componente A',200,500),('COMP-B','Componente B',600,1000),
 ('KIT-A','Kit de montagem A',1000,2500),('PKG-01','Caixa pequena',40,120),('PKG-02','Caixa média',70,145),
 ('PAD-01','Proteção lateral',50,30),('TAG-01','Etiqueta',1,10),('TAPE-01','Fita',80,250)) x(sku,label,mass,cost)
 WHERE o.name IN ('Atlas Demo Industries','Atlas Isolation Lab') ON CONFLICT DO NOTHING;
INSERT INTO inventory_lot(tenant_id,id,product_id,code)
 SELECT tenant_id,md5(id::text||'OPEN')::uuid,id,'ABERTURA' FROM product WHERE sku IN ('COMP-A','COMP-B') ON CONFLICT DO NOTHING;
INSERT INTO stock(tenant_id,id,site_id,location_id,lot_id)
 SELECT l.tenant_id,md5(l.id::text||'MAIN')::uuid,s.id,p.id,l.id FROM inventory_lot l JOIN site s USING(tenant_id)
 JOIN location p ON p.tenant_id=s.tenant_id AND p.site_id=s.id WHERE s.code='FAB-01' AND p.code='MAIN' AND l.code='ABERTURA' ON CONFLICT DO NOTHING;
INSERT INTO stock_movement(tenant_id,id,stock_id,reference,kind,physical_delta,reason)
 SELECT s.tenant_id,md5(s.id::text||'OPEN')::uuid,s.id,l.id,'RECEIVE',CASE p.sku WHEN 'COMP-A' THEN 10 ELSE 5 END,'Saldo de abertura'
 FROM stock s JOIN inventory_lot l ON l.tenant_id=s.tenant_id AND l.id=s.lot_id
 JOIN product p ON p.tenant_id=s.tenant_id AND p.id=l.product_id
 WHERE l.code='ABERTURA' AND s.id=md5(l.id::text||'MAIN')::uuid AND p.sku IN ('COMP-A','COMP-B') ON CONFLICT DO NOTHING;
INSERT INTO site_grant SELECT m.tenant_id,m.subject,s.id FROM membership m JOIN site s USING(tenant_id)
 WHERE m.version=1 AND s.code='FAB-01' AND
 ((m.tenant_id='20000000-0000-4000-8000-000000000001' AND m.subject='10000000-0000-4000-8000-000000000004')
 OR (m.tenant_id='20000000-0000-4000-8000-000000000002' AND m.subject='10000000-0000-4000-8000-000000000005'))
 ON CONFLICT DO NOTHING;
COMMIT;
