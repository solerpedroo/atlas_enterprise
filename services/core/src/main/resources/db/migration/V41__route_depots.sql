-- A run keeps its initiating site; each pair and visit belongs to one participating depot.
CREATE TABLE route_depot (
 tenant_id uuid, run_id uuid, site_id uuid,
 PRIMARY KEY (tenant_id,run_id,site_id),
 FOREIGN KEY (tenant_id,run_id) REFERENCES route_run(tenant_id,id),
 FOREIGN KEY (tenant_id,site_id) REFERENCES site(tenant_id,id)
);
INSERT INTO route_depot(tenant_id,run_id,site_id)
 SELECT tenant_id,id,site_id FROM route_run;
CREATE INDEX route_depot_history ON route_depot(tenant_id,site_id,run_id);

ALTER TABLE route_run ADD CONSTRAINT route_initiating_depot
 FOREIGN KEY (tenant_id,id,site_id) REFERENCES route_depot(tenant_id,run_id,site_id)
 DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE route_pair DROP CONSTRAINT route_pair_tenant_id_site_id_run_id_fkey,
 ADD FOREIGN KEY (tenant_id,run_id,site_id) REFERENCES route_depot(tenant_id,run_id,site_id);
ALTER TABLE route_visit DROP CONSTRAINT route_visit_tenant_id_site_id_run_id_fkey,
 ADD FOREIGN KEY (tenant_id,run_id,site_id) REFERENCES route_depot(tenant_id,run_id,site_id);
GRANT SELECT,INSERT ON route_depot TO atlas_app;
