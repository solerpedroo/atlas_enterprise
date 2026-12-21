ALTER TABLE lane ADD UNIQUE(tenant_id,id,source,destination,mode);
CREATE TABLE export_appointment (
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),site_id uuid NOT NULL,load_id uuid NOT NULL,cargo_id uuid NOT NULL,
 terminal_id uuid NOT NULL,destination uuid NOT NULL,lane_id uuid NOT NULL,lane_version bigint NOT NULL CHECK(lane_version>0),
 mode text GENERATED ALWAYS AS ('SEA'::text) STORED,
 gate_kind text GENERATED ALWAYS AS ('GATE'::text) STORED,gate_id uuid NOT NULL,channel integer NOT NULL CHECK(channel BETWEEN 1 AND 64),
 container_id uuid NOT NULL,vehicle_id uuid NOT NULL,starts_at timestamptz NOT NULL,ends_at timestamptz NOT NULL,
 shift_x integer NOT NULL,shift_z integer NOT NULL,
 state text NOT NULL DEFAULT 'SCHEDULED' CHECK(state IN ('SCHEDULED','RELEASED')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,terminal_id,id),
 FOREIGN KEY(tenant_id,site_id,load_id,cargo_id) REFERENCES cargo_run(tenant_id,site_id,load_id,id),
 FOREIGN KEY(tenant_id,site_id,vehicle_id) REFERENCES fleet_resource(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,lane_id,terminal_id,destination,mode) REFERENCES lane(tenant_id,id,source,destination,mode),
 FOREIGN KEY(tenant_id,terminal_id,gate_kind,gate_id) REFERENCES port_asset(tenant_id,site_id,kind,id),
 FOREIGN KEY(tenant_id,terminal_id,container_id) REFERENCES port_container(tenant_id,site_id,id),
 CHECK(starts_at>created_at AND ends_at>starts_at AND ends_at<=starts_at+interval '24 hours')
);
CREATE UNIQUE INDEX export_load ON export_appointment(tenant_id,load_id) WHERE state='SCHEDULED';
CREATE UNIQUE INDEX export_box ON export_appointment(tenant_id,container_id) WHERE state='SCHEDULED';
CREATE INDEX export_gate ON export_appointment(tenant_id,terminal_id,starts_at,id);
CREATE INDEX export_vehicle ON export_appointment(tenant_id,vehicle_id,ends_at);
CREATE INDEX export_history ON export_appointment(tenant_id,load_id,created_at DESC);
GRANT SELECT,INSERT ON export_appointment TO atlas_app;
GRANT UPDATE(state) ON export_appointment TO atlas_app;

CREATE FUNCTION guard_export_appointment() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
 IF OLD.state<>'SCHEDULED' OR NEW.state<>'RELEASED' OR NOT EXISTS(
 SELECT FROM transport_load l WHERE l.tenant_id=NEW.tenant_id AND l.id=NEW.load_id AND l.state IN ('INVALID','CANCELLED'))
 THEN RAISE EXCEPTION 'export still active' USING ERRCODE='23514';END IF;
 RETURN NEW;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('export:'||NEW.tenant_id::text,0));
 IF NEW.state<>'SCHEDULED' OR NOT EXISTS(
 SELECT FROM cargo_ready l JOIN cargo_run r ON r.tenant_id=l.tenant_id AND r.load_id=l.id AND r.load_version=l.version
 JOIN port_asset g ON g.tenant_id=l.tenant_id AND g.id=NEW.gate_id
 JOIN lane n ON n.tenant_id=l.tenant_id AND n.id=NEW.lane_id AND n.active AND n.version=NEW.lane_version
 WHERE l.tenant_id=NEW.tenant_id AND l.id=NEW.load_id AND l.vehicle_id=NEW.vehicle_id
 AND r.id=NEW.cargo_id AND r.state='SUCCEEDED' AND g.lanes>=NEW.channel)
 OR EXISTS(SELECT FROM export_appointment a WHERE a.tenant_id=NEW.tenant_id AND a.state='SCHEDULED'
 AND (a.vehicle_id=NEW.vehicle_id OR (a.gate_id=NEW.gate_id AND a.channel=NEW.channel))
 AND NEW.starts_at<a.ends_at AND a.starts_at<NEW.ends_at)
 THEN RAISE EXCEPTION 'export gate or vehicle unavailable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_export_appointment BEFORE INSERT OR UPDATE ON export_appointment
 FOR EACH ROW EXECUTE FUNCTION guard_export_appointment();

CREATE FUNCTION release_export_appointment() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 WITH changed AS (UPDATE export_appointment SET state='RELEASED'
 WHERE tenant_id=NEW.tenant_id AND load_id=NEW.id AND state='SCHEDULED' RETURNING *)
 INSERT INTO domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 SELECT tenant_id,id,2,'ExportAppointmentReleased',current_setting('atlas.correlation_id')::uuid,NEW.id,
 jsonb_build_object('siteId',site_id,'terminalId',terminal_id,'loadId',load_id) FROM changed;
 RETURN NEW;
END $$;
CREATE TRIGGER release_export_appointment AFTER UPDATE OF state ON transport_load FOR EACH ROW
 WHEN(NEW.state IN ('INVALID','CANCELLED') AND OLD.state='DRAFT') EXECUTE FUNCTION release_export_appointment();
