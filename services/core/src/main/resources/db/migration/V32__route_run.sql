CREATE TABLE route_run(
 tenant_id uuid, id uuid, site_id uuid NOT NULL, actor uuid NOT NULL, origin timestamptz NOT NULL,
 request_event uuid NOT NULL,response_event uuid,input_hash text NOT NULL CHECK(input_hash ~ '^[0-9a-f]{64}$'),
 state text NOT NULL DEFAULT 'QUEUED' CHECK(state IN ('QUEUED','SUCCEEDED','PARTIAL','TIMED_OUT')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),finished_at timestamptz,result jsonb,
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,site_id,id),UNIQUE(tenant_id,request_event),UNIQUE(tenant_id,response_event),
 FOREIGN KEY(tenant_id,site_id) REFERENCES site, FOREIGN KEY(tenant_id,actor) REFERENCES membership,
 FOREIGN KEY(tenant_id,request_event) REFERENCES domain_outbox,
 CHECK((state='QUEUED')=(finished_at IS NULL)),CHECK((response_event IS NULL)=(result IS NULL)),
 CHECK((state IN ('QUEUED','TIMED_OUT') AND result IS NULL)
 OR (result IS NOT NULL AND (result->>'inputHash'=input_hash AND result#>>'{solution,status}'=CASE state
 WHEN 'SUCCEEDED' THEN 'FEASIBLE' WHEN 'PARTIAL' THEN 'PARTIAL' WHEN 'TIMED_OUT' THEN 'UNKNOWN' END) IS TRUE))
);
CREATE INDEX route_recent ON route_run(tenant_id,site_id,created_at DESC,id);
CREATE INDEX route_pending ON route_run(tenant_id,created_at) WHERE state='QUEUED';
CREATE TABLE route_pair(
 tenant_id uuid, site_id uuid NOT NULL, run_id uuid,vehicle_id uuid, driver_id uuid NOT NULL,shift_id uuid NOT NULL,
 vehicle_version integer NOT NULL CHECK(vehicle_version>0),driver_version integer NOT NULL CHECK(driver_version>0),
 PRIMARY KEY(tenant_id,run_id,vehicle_id), UNIQUE(tenant_id,run_id,driver_id),UNIQUE(tenant_id,run_id,shift_id),
 FOREIGN KEY(tenant_id,site_id,run_id) REFERENCES route_run(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,site_id,vehicle_id) REFERENCES fleet_resource(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,site_id,driver_id) REFERENCES fleet_resource(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,shift_id) REFERENCES fleet_calendar(tenant_id,id)
);
CREATE TABLE route_visit(
 tenant_id uuid,site_id uuid NOT NULL,run_id uuid,visit_id uuid,visit_version integer NOT NULL CHECK(visit_version>0),
 delivery_day date NOT NULL,
 PRIMARY KEY(tenant_id,run_id,visit_id),
 FOREIGN KEY(tenant_id,site_id,run_id) REFERENCES route_run(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,site_id,visit_id) REFERENCES dock_visit(tenant_id,site_id,id)
);
GRANT SELECT,INSERT ON route_run,route_pair,route_visit TO atlas_app;
GRANT UPDATE(state,result,finished_at,response_event) ON route_run TO atlas_app;
