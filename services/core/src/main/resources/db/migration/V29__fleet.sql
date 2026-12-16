ALTER TABLE membership DROP CONSTRAINT membership_role_check;
ALTER TABLE membership ADD CONSTRAINT membership_role_check
 CHECK(role IN ('ADMIN','AUDITOR','WAREHOUSE','SCHEDULER','CUSTOMER','BUYER','PLANNER','SUPERVISOR','TRANSPORT'));

CREATE TABLE fleet_resource (
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), site_id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[A-Z0-9_-]{1,32}$'),
 kind text NOT NULL CHECK(kind IN ('VEHICLE','DRIVER')),
 vehicle_class text NOT NULL CHECK(vehicle_class IN ('VAN','UTILITY','TRUCK')),
 ownership text CHECK(ownership IN ('OWN','CONTRACTED')),
 width_mm integer CHECK(width_mm BETWEEN 1 AND 5000),
 height_mm integer CHECK(height_mm BETWEEN 1 AND 5000),
 depth_mm integer CHECK(depth_mm BETWEEN 1 AND 30000),
 payload_g bigint CHECK(payload_g BETWEEN 1 AND 100000000),
 temperature text CHECK(temperature IN ('AMBIENT','CHILLED','FROZEN')),
 fixed_cents bigint CHECK(fixed_cents BETWEEN 0 AND 100000000),
 km_cents bigint CHECK(km_cents BETWEEN 0 AND 1000000),
 hour_cents bigint CHECK(hour_cents BETWEEN 0 AND 1000000),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,site_id,id), UNIQUE(tenant_id,code),
 FOREIGN KEY(tenant_id,site_id) REFERENCES site,
 CHECK(num_nonnulls(ownership,width_mm,height_mm,depth_mm,payload_g,temperature,fixed_cents,km_cents,hour_cents)
 =CASE WHEN kind='VEHICLE' THEN 9 ELSE 0 END)
);
CREATE INDEX fleet_list ON fleet_resource(tenant_id,site_id,kind,code);

CREATE TABLE fleet_calendar (
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), site_id uuid NOT NULL, resource_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('SHIFT','ABSENCE','MAINTENANCE')),
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
 break_start timestamptz, break_end timestamptz,
 cancelled boolean NOT NULL DEFAULT false,
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,site_id,resource_id) REFERENCES fleet_resource(tenant_id,site_id,id),
 CHECK(ends_at>starts_at AND ends_at<=starts_at+CASE WHEN kind='SHIFT' THEN interval '24 hours' ELSE interval '8760 hours' END),
 CHECK((break_start IS NULL AND break_end IS NULL) OR (kind='SHIFT' AND break_start IS NOT NULL AND break_end IS NOT NULL
 AND starts_at<break_start AND break_start<break_end AND break_end<ends_at))
);
CREATE INDEX fleet_intervals ON fleet_calendar(tenant_id,resource_id,kind,starts_at,ends_at) WHERE NOT cancelled;
CREATE INDEX fleet_history ON fleet_calendar(tenant_id,resource_id,starts_at DESC,id);
CREATE FUNCTION guard_fleet_calendar() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 PERFORM FROM fleet_resource WHERE tenant_id=NEW.tenant_id AND site_id=NEW.site_id AND id=NEW.resource_id
 AND (kind='VEHICLE')=(NEW.kind='MAINTENANCE') FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT FROM fleet_calendar w WHERE w.tenant_id=NEW.tenant_id AND w.resource_id=NEW.resource_id
 AND w.kind=NEW.kind AND NOT w.cancelled AND w.starts_at<NEW.ends_at AND NEW.starts_at<w.ends_at)
 THEN RAISE EXCEPTION 'invalid resource or overlap' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_fleet_calendar BEFORE INSERT ON fleet_calendar FOR EACH ROW EXECUTE FUNCTION guard_fleet_calendar();
GRANT SELECT,INSERT ON fleet_resource,fleet_calendar TO atlas_app;
GRANT UPDATE(version) ON fleet_resource TO atlas_app;
GRANT UPDATE(cancelled) ON fleet_calendar TO atlas_app;

CREATE VIEW fleet_status AS
 SELECT r.*,s.code location,r.width_mm::bigint*r.height_mm*r.depth_mm volume_mm3,
 CASE WHEN NOT s.active THEN 'INACTIVE'
 WHEN b.kind IS NOT NULL THEN b.kind
 WHEN r.kind='VEHICLE' THEN 'AVAILABLE'
 WHEN w.id IS NULL THEN 'OFF_SHIFT'
 WHEN now()>=w.break_start AND now()<w.break_end THEN 'BREAK'
 ELSE 'AVAILABLE' END availability
 FROM fleet_resource r JOIN site s ON s.tenant_id=r.tenant_id AND s.id=r.site_id
 LEFT JOIN fleet_calendar b ON b.tenant_id=r.tenant_id AND b.resource_id=r.id AND b.kind IN ('MAINTENANCE','ABSENCE')
 AND NOT b.cancelled AND b.starts_at<=now() AND b.ends_at>now()
 LEFT JOIN fleet_calendar w ON w.tenant_id=r.tenant_id AND w.resource_id=r.id AND w.kind='SHIFT'
 AND NOT w.cancelled AND w.starts_at<=now() AND w.ends_at>now();
GRANT SELECT ON fleet_status TO atlas_app;
