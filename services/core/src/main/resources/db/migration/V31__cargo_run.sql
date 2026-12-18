CREATE TABLE cargo_run(
 tenant_id uuid, id uuid, site_id uuid NOT NULL, actor uuid NOT NULL,
 load_id uuid NOT NULL, load_version integer NOT NULL CHECK(load_version>0),
 destinations text[] NOT NULL CHECK(cardinality(destinations) BETWEEN 1 AND 32),
 request_event uuid NOT NULL,response_event uuid, input_hash text NOT NULL CHECK(input_hash ~ '^[0-9a-f]{64}$'),
 state text NOT NULL DEFAULT 'QUEUED' CHECK(state IN ('QUEUED','SUCCEEDED','PARTIAL','TIMED_OUT')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),finished_at timestamptz,result jsonb,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,request_event), UNIQUE(tenant_id,response_event),
 FOREIGN KEY(tenant_id,site_id,load_id) REFERENCES transport_load(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership,
 FOREIGN KEY(tenant_id,request_event) REFERENCES domain_outbox,
 CHECK((state='QUEUED')=(finished_at IS NULL)),CHECK((response_event IS NULL)=(result IS NULL)),
 CHECK((state='QUEUED' AND result IS NULL) OR (state='TIMED_OUT' AND result IS NULL)
 OR (result IS NOT NULL AND (result->>'inputHash'=input_hash AND result->>'status'=CASE state
 WHEN 'SUCCEEDED' THEN 'FEASIBLE' WHEN 'PARTIAL' THEN 'PARTIAL' WHEN 'TIMED_OUT' THEN 'UNKNOWN' END) IS TRUE))
);
CREATE UNIQUE INDEX cargo_pending ON cargo_run(tenant_id,load_id) WHERE state='QUEUED';
CREATE INDEX cargo_recent ON cargo_run(tenant_id,site_id,load_id,created_at DESC,id);
GRANT SELECT,INSERT ON cargo_run TO atlas_app;
GRANT UPDATE(state,result,finished_at,response_event) ON cargo_run TO atlas_app;

-- Check the entire draft, including reservations and time windows, on every read.
CREATE VIEW cargo_ready AS
 SELECT l.tenant_id,l.site_id,l.id,l.version,r.id vehicle_id,r.width_mm,r.height_mm,r.depth_mm,r.payload_g,r.temperature
 FROM transport_load l JOIN site s ON s.tenant_id=l.tenant_id AND s.id=l.site_id AND s.active
 JOIN fleet_resource r ON r.tenant_id=l.tenant_id AND r.id=l.vehicle_id AND r.version=l.vehicle_version
 WHERE l.state='DRAFT' AND EXISTS(
 SELECT FROM transport_load_unit u
 JOIN dock_visit v ON v.tenant_id=u.tenant_id AND v.id=u.visit_id
 JOIN dock_slot w ON w.tenant_id=v.tenant_id AND w.id=v.slot_id
 JOIN dock_check k ON k.tenant_id=u.tenant_id AND k.visit_id=u.visit_id AND k.unit_id=u.unit_id
 JOIN handling_unit h ON h.tenant_id=u.tenant_id AND h.id=u.unit_id
 LEFT JOIN dock_candidate c ON c.tenant_id=v.tenant_id AND c.order_id=v.order_id
 WHERE u.tenant_id=l.tenant_id AND u.load_id=l.id
 HAVING count(*) BETWEEN 1 AND 200 AND bool_and(NOT u.released AND v.state='READY' AND v.version=u.visit_version
 AND NOT w.cancelled AND w.ends_at>now() AND c.order_id IS NOT NULL AND c.valid_until>=w.ends_at
 AND k.verified_at IS NOT NULL AND h.state='SEALED' AND h.version=k.unit_version AND h.order_id=v.order_id));
GRANT SELECT ON cargo_ready TO atlas_app;
