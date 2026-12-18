-- The immutable route and packing results provide geometry and placement history.
ALTER TABLE cargo_run ADD UNIQUE(tenant_id,site_id,load_id,id);
ALTER TABLE route_pair ADD UNIQUE(tenant_id,site_id,run_id,vehicle_id,driver_id);
CREATE TABLE transport_trip(
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), site_id uuid NOT NULL,
 run_id uuid NOT NULL, alternative text NOT NULL CHECK(alternative IN ('BASELINE','OR_TOOLS')),
 vehicle_id uuid NOT NULL, driver_id uuid NOT NULL, load_id uuid NOT NULL, cargo_id uuid NOT NULL,
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 state text NOT NULL DEFAULT 'PLANNED' CHECK(state IN ('PLANNED','APPROVED','CANCELLED')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,id,run_id),
 FOREIGN KEY(tenant_id,site_id,run_id,vehicle_id,driver_id)
 REFERENCES route_pair(tenant_id,site_id,run_id,vehicle_id,driver_id),
 FOREIGN KEY(tenant_id,site_id,load_id,cargo_id) REFERENCES cargo_run(tenant_id,site_id,load_id,id),
 CHECK(ends_at>starts_at AND ends_at<=starts_at+interval '24 hours')
);
CREATE UNIQUE INDEX trip_active_load ON transport_trip(tenant_id,load_id) WHERE state<>'CANCELLED';
CREATE INDEX trip_recent ON transport_trip(tenant_id,site_id,created_at DESC,id);
CREATE INDEX trip_by_driver ON transport_trip(tenant_id,driver_id,starts_at,ends_at) WHERE state='APPROVED';
CREATE INDEX trip_by_vehicle ON transport_trip(tenant_id,vehicle_id,starts_at,ends_at) WHERE state='APPROVED';
CREATE TABLE trip_stop(
 tenant_id uuid,trip_id uuid,run_id uuid NOT NULL,seq integer CHECK(seq BETWEEN 1 AND 128),
 visit_id uuid NOT NULL,kind text NOT NULL CHECK(kind IN ('PICKUP','DROPOFF')),
 site_code text NOT NULL,arrival_at timestamptz NOT NULL,service_at timestamptz NOT NULL,ends_at timestamptz NOT NULL,
 state text NOT NULL DEFAULT 'PENDING' CHECK(state='PENDING'),
 PRIMARY KEY(tenant_id,trip_id,seq),UNIQUE(tenant_id,trip_id,visit_id,kind),
 FOREIGN KEY(tenant_id,trip_id,run_id) REFERENCES transport_trip(tenant_id,id,run_id),
 FOREIGN KEY(tenant_id,run_id,visit_id) REFERENCES route_visit(tenant_id,run_id,visit_id),
 CHECK(arrival_at<=service_at AND service_at<ends_at)
);
CREATE VIEW fleet_assignment AS
 SELECT tenant_id,vehicle_id resource_id,starts_at,ends_at,id trip_id FROM transport_trip WHERE state='APPROVED'
 UNION ALL
 SELECT tenant_id,driver_id,starts_at,ends_at,id FROM transport_trip WHERE state='APPROVED';
GRANT SELECT,INSERT ON transport_trip,trip_stop TO atlas_app;
GRANT UPDATE(state,version) ON transport_trip TO atlas_app;
GRANT SELECT ON fleet_assignment TO atlas_app;

CREATE FUNCTION guard_trip() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF (TG_OP='INSERT' AND (NEW.state<>'PLANNED' OR NEW.version<>1)) OR
 (TG_OP='UPDATE' AND (NEW.version<>OLD.version+1 OR NOT
 ((OLD.state='PLANNED' AND NEW.state='APPROVED') OR
 (OLD.state IN ('PLANNED','APPROVED') AND NEW.state='CANCELLED'))))
 THEN RAISE EXCEPTION 'invalid trip transition' USING ERRCODE='23514'; END IF;
 IF NEW.state='CANCELLED' THEN RETURN NEW; END IF;
 -- Consistent order shared with calendar writers. Recheck after obtaining locks.
 PERFORM FROM fleet_resource WHERE tenant_id=NEW.tenant_id AND id IN (NEW.vehicle_id,NEW.driver_id) ORDER BY id FOR UPDATE;
 IF NEW.starts_at<=clock_timestamp() OR NOT EXISTS(
 SELECT FROM route_pair p
 JOIN fleet_resource v ON v.tenant_id=p.tenant_id AND v.id=p.vehicle_id AND v.version=p.vehicle_version
 JOIN fleet_resource d ON d.tenant_id=p.tenant_id AND d.id=p.driver_id AND d.version=p.driver_version
 JOIN fleet_calendar w ON w.tenant_id=p.tenant_id AND w.id=p.shift_id AND w.resource_id=p.driver_id
 JOIN cargo_ready c ON c.tenant_id=p.tenant_id AND c.vehicle_id=v.id AND c.id=NEW.load_id
 JOIN cargo_run r ON r.tenant_id=c.tenant_id AND r.load_id=c.id AND r.load_version=c.version AND r.id=NEW.cargo_id
 WHERE p.tenant_id=NEW.tenant_id AND p.run_id=NEW.run_id AND p.vehicle_id=NEW.vehicle_id AND p.driver_id=NEW.driver_id
 AND v.kind='VEHICLE' AND d.kind='DRIVER' AND r.state='SUCCEEDED'
 AND w.kind='SHIFT' AND NOT w.cancelled AND w.starts_at<=NEW.starts_at AND w.ends_at>=NEW.ends_at
 AND (w.break_start IS NULL OR w.break_start>=NEW.ends_at OR w.break_end<=NEW.starts_at))
 OR EXISTS(SELECT FROM fleet_calendar WHERE tenant_id=NEW.tenant_id AND resource_id IN (NEW.vehicle_id,NEW.driver_id)
 AND NOT cancelled AND kind IN ('MAINTENANCE','ABSENCE') AND starts_at<NEW.ends_at AND ends_at>NEW.starts_at)
 OR EXISTS(SELECT FROM fleet_assignment WHERE tenant_id=NEW.tenant_id AND resource_id IN (NEW.vehicle_id,NEW.driver_id)
 AND starts_at<NEW.ends_at AND ends_at>NEW.starts_at)
 THEN RAISE EXCEPTION 'trip unavailable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_trip BEFORE INSERT OR UPDATE ON transport_trip FOR EACH ROW EXECUTE FUNCTION guard_trip();

CREATE FUNCTION protect_trip_calendar() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF (NEW.kind='SHIFT' AND NEW.cancelled) OR (NEW.kind<>'SHIFT' AND NOT NEW.cancelled) THEN
 PERFORM FROM fleet_resource WHERE tenant_id=NEW.tenant_id AND id=NEW.resource_id FOR UPDATE;
 IF EXISTS(SELECT FROM fleet_assignment WHERE tenant_id=NEW.tenant_id AND resource_id=NEW.resource_id
 AND starts_at<NEW.ends_at AND ends_at>NEW.starts_at)
 THEN RAISE EXCEPTION 'resource assigned' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_trip_calendar BEFORE INSERT OR UPDATE ON fleet_calendar FOR EACH ROW EXECUTE FUNCTION protect_trip_calendar();

CREATE FUNCTION cancel_load_trips() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 WITH changed AS (
 UPDATE transport_trip SET state='CANCELLED',version=version+1
 WHERE tenant_id=NEW.tenant_id AND load_id=NEW.id AND state IN ('PLANNED','APPROVED')
 RETURNING tenant_id,id,version,site_id)
 INSERT INTO domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 SELECT tenant_id,id,version,'TripCancelled',current_setting('atlas.correlation_id')::uuid,NEW.id,
 jsonb_build_object('siteId',site_id,'loadId',NEW.id,'state','CANCELLED','cause',NEW.state) FROM changed;
 RETURN NEW;
END $$;
CREATE TRIGGER cancel_load_trips AFTER UPDATE OF state ON transport_load FOR EACH ROW
 WHEN(OLD.state='DRAFT' AND NEW.state IN ('INVALID','CANCELLED')) EXECUTE FUNCTION cancel_load_trips();
