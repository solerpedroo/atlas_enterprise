CREATE TABLE quay_run (
 tenant_id uuid, id uuid, site_id uuid NOT NULL, actor uuid NOT NULL,
 origin_at timestamptz NOT NULL, request_event uuid NOT NULL, response_event uuid,
 input_hash text NOT NULL CHECK(input_hash ~ '^[0-9a-f]{64}$'),
 state text NOT NULL DEFAULT 'QUEUED' CHECK(state IN ('QUEUED','SUCCEEDED','INFEASIBLE','TIMED_OUT')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),finished_at timestamptz,result jsonb,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,site_id,id), UNIQUE(tenant_id,request_event), UNIQUE(tenant_id,response_event),
 FOREIGN KEY(tenant_id,site_id) REFERENCES site,
 FOREIGN KEY(tenant_id,actor) REFERENCES membership,
 FOREIGN KEY(tenant_id,request_event) REFERENCES domain_outbox,
 CHECK((state='QUEUED')=(finished_at IS NULL)),CHECK((response_event IS NULL)=(result IS NULL)),
 CHECK((state IN ('QUEUED','TIMED_OUT') AND result IS NULL) OR
 (result IS NOT NULL AND (result->>'inputHash'=input_hash AND CASE state
 WHEN 'SUCCEEDED' THEN result->>'status' IN ('OPTIMAL','FEASIBLE')
 WHEN 'INFEASIBLE' THEN result->>'status'='INFEASIBLE'
 WHEN 'TIMED_OUT' THEN result->>'status'='UNKNOWN' ELSE false END) IS TRUE))
);
CREATE INDEX quay_recent ON quay_run(tenant_id,site_id,created_at DESC,id);
CREATE UNIQUE INDEX quay_pending ON quay_run(tenant_id,site_id) WHERE state='QUEUED';

CREATE TABLE quay_booking (
 tenant_id uuid,site_id uuid NOT NULL,call_id uuid,run_id uuid NOT NULL,
 berth_id uuid NOT NULL,crane_id uuid NOT NULL,vessel_id uuid NOT NULL,
 berth_kind text GENERATED ALWAYS AS ('BERTH'::text) STORED,
 crane_kind text GENERATED ALWAYS AS ('CRANE'::text) STORED,
 vessel_kind text GENERATED ALWAYS AS ('VESSEL'::text) STORED,
 starts_at timestamptz NOT NULL,ends_at timestamptz NOT NULL CHECK(ends_at>starts_at),
 PRIMARY KEY(tenant_id,call_id),UNIQUE(tenant_id,site_id,call_id),
 FOREIGN KEY(tenant_id,site_id,run_id) REFERENCES quay_run(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,site_id,call_id) REFERENCES port_call(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,site_id,berth_kind,berth_id) REFERENCES port_asset(tenant_id,site_id,kind,id),
 FOREIGN KEY(tenant_id,site_id,crane_kind,crane_id) REFERENCES port_asset(tenant_id,site_id,kind,id),
 FOREIGN KEY(tenant_id,site_id,vessel_kind,vessel_id) REFERENCES port_asset(tenant_id,site_id,kind,id)
);
CREATE INDEX quay_occupied ON quay_booking(tenant_id,site_id,ends_at,starts_at);
CREATE INDEX quay_run_booked ON quay_booking(tenant_id,run_id);

CREATE TABLE quay_lift (
 tenant_id uuid,site_id uuid NOT NULL,call_id uuid,seq integer CHECK(seq BETWEEN 1 AND 500),
 container_id uuid NOT NULL,seconds integer NOT NULL CHECK(seconds BETWEEN 1 AND 86400),
 PRIMARY KEY(tenant_id,call_id,seq), UNIQUE(tenant_id,container_id),
 FOREIGN KEY(tenant_id,site_id,call_id) REFERENCES quay_booking(tenant_id,site_id,call_id),
 FOREIGN KEY(tenant_id,site_id,container_id) REFERENCES port_container(tenant_id,site_id,id)
);

CREATE FUNCTION guard_quay_booking() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('quay:'||NEW.tenant_id::text||':'||NEW.site_id::text,0));
 IF NEW.starts_at<=clock_timestamp() OR NOT EXISTS(
 SELECT FROM port_call c JOIN port_asset v ON v.tenant_id=c.tenant_id AND v.id=c.vessel_id
 JOIN port_asset b ON b.tenant_id=c.tenant_id AND b.id=NEW.berth_id
 JOIN quay_run r ON r.tenant_id=c.tenant_id AND r.id=NEW.run_id AND r.state='SUCCEEDED'
 WHERE c.tenant_id=NEW.tenant_id AND c.id=NEW.call_id AND c.vessel_id=NEW.vessel_id
 AND v.length_mm<=b.length_mm AND NEW.starts_at>=c.starts_at AND NEW.ends_at<=c.ends_at)
 OR EXISTS(SELECT FROM quay_booking x WHERE x.tenant_id=NEW.tenant_id AND x.site_id=NEW.site_id
 AND x.starts_at<NEW.ends_at AND x.ends_at>NEW.starts_at
 AND (x.vessel_id=NEW.vessel_id OR x.berth_id=NEW.berth_id OR x.crane_id=NEW.crane_id))
 THEN RAISE EXCEPTION 'invalid quay assignment' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_quay_booking BEFORE INSERT ON quay_booking FOR EACH ROW EXECUTE FUNCTION guard_quay_booking();
GRANT SELECT,INSERT ON quay_run,quay_booking,quay_lift TO atlas_app;
GRANT UPDATE(state,result,finished_at,response_event) ON quay_run TO atlas_app;
