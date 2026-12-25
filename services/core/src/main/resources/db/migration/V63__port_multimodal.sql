-- Quay lift execution (AT_BERTH -> ON_VESSEL), port tariffs/charges, maritime voyages and destination delivery.
CREATE TABLE quay_lift_execution (
 tenant_id uuid NOT NULL,
 site_id uuid NOT NULL,
 call_id uuid NOT NULL,
 seq integer NOT NULL,
 stage text NOT NULL CHECK(stage IN ('AT_BERTH','ON_VESSEL')),
 container_id uuid NOT NULL,
 berth_id uuid NOT NULL,
 crane_id uuid NOT NULL,
 vessel_id uuid NOT NULL,
 move_id uuid NOT NULL,
 actor uuid NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,call_id,seq,stage),
 UNIQUE(tenant_id,move_id),
 FOREIGN KEY(tenant_id,call_id,seq) REFERENCES quay_lift(tenant_id,call_id,seq),
 FOREIGN KEY(tenant_id,site_id,call_id) REFERENCES quay_booking(tenant_id,site_id,call_id),
 FOREIGN KEY(tenant_id,site_id,container_id) REFERENCES port_container(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,move_id) REFERENCES terminal_move(tenant_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
CREATE INDEX quay_lift_exec_container ON quay_lift_execution(tenant_id,container_id,stage);

CREATE TABLE port_tariff (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 site_id uuid NOT NULL,
 version integer NOT NULL CHECK(version>=1),
 handling_cents bigint NOT NULL CHECK(handling_cents>0 AND handling_cents<=1000000000),
 storage_day_cents bigint NOT NULL CHECK(storage_day_cents>=0 AND storage_day_cents<=1000000000),
 wait_hour_cents bigint NOT NULL CHECK(wait_hour_cents>=0 AND wait_hour_cents<=1000000000),
 currency text NOT NULL DEFAULT 'BRL' CHECK(currency='BRL'),
 effective_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 actor uuid,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200),
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,site_id,version),
 FOREIGN KEY(tenant_id,site_id) REFERENCES site(tenant_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);

-- Seed version 1 default managerial tariff for existing terminals.
INSERT INTO port_tariff(tenant_id,site_id,version,handling_cents,storage_day_cents,wait_hour_cents,currency,reason)
SELECT tenant_id,id,1,15000,5000,8000,'BRL','Tarifa gerencial inicial do laboratório'
FROM site WHERE kind='TERMINAL'
ON CONFLICT (tenant_id,site_id,version) DO NOTHING;

CREATE TABLE port_charge (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 site_id uuid NOT NULL,
 container_id uuid NOT NULL,
 call_id uuid,
 move_id uuid,
 category text NOT NULL CHECK(category IN ('HANDLING','STORAGE','WAITING')),
 tariff_version integer NOT NULL CHECK(tariff_version>=1),
 quantity integer NOT NULL CHECK(quantity>=1),
 unit_cents bigint NOT NULL CHECK(unit_cents>=0),
 amount_cents bigint NOT NULL CHECK(amount_cents=quantity*unit_cents),
 currency text NOT NULL DEFAULT 'BRL' CHECK(currency='BRL'),
 note text NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 200),
 actor uuid NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,site_id) REFERENCES site(tenant_id,id),
 FOREIGN KEY(tenant_id,site_id,container_id) REFERENCES port_container(tenant_id,site_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
CREATE INDEX port_charge_site ON port_charge(tenant_id,site_id,occurred_at DESC,id);

CREATE TABLE voyage_event (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 origin_site_id uuid NOT NULL,
 destination_site_id uuid NOT NULL,
 call_id uuid NOT NULL,
 lane_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('SAIL','ARRIVE_DEST')),
 delay_s integer NOT NULL DEFAULT 0 CHECK(delay_s>=0 AND delay_s<=604800),
 planned_eta timestamptz NOT NULL,
 actual_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 actor uuid NOT NULL,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200),
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,call_id,kind),
 FOREIGN KEY(tenant_id,origin_site_id,call_id) REFERENCES quay_booking(tenant_id,site_id,call_id),
 FOREIGN KEY(tenant_id,destination_site_id) REFERENCES site(tenant_id,id),
 FOREIGN KEY(tenant_id,lane_id) REFERENCES lane(tenant_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
CREATE INDEX voyage_event_dest ON voyage_event(tenant_id,destination_site_id,actual_at DESC);

CREATE TABLE destination_release (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 destination_site_id uuid NOT NULL,
 call_id uuid NOT NULL,
 container_id uuid NOT NULL,
 appointment_id uuid,
 proof text NOT NULL CHECK(proof ~ '^POD-[A-Z0-9-]{4,60}$'),
 actor uuid NOT NULL,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200),
 released_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,container_id),
 UNIQUE(tenant_id,proof),
 FOREIGN KEY(tenant_id,destination_site_id) REFERENCES site(tenant_id,id),
 FOREIGN KEY(tenant_id,call_id) REFERENCES quay_booking(tenant_id,call_id),
 FOREIGN KEY(tenant_id,container_id) REFERENCES port_container(tenant_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);

-- Link destination release to delivery_unit using the same tenant+unit_id exclusivity as V36/V48.
ALTER TABLE delivery_unit ADD COLUMN release_id uuid,
 ADD FOREIGN KEY(tenant_id,release_id) REFERENCES destination_release(tenant_id,id);
ALTER TABLE delivery_unit DROP CONSTRAINT delivery_unit_check;
ALTER TABLE delivery_unit ADD CONSTRAINT delivery_unit_source_check
 CHECK(num_nonnulls(execution_id,recovery_id,release_id)=1);
CREATE INDEX destination_receipt ON delivery_unit(tenant_id,release_id) WHERE release_id IS NOT NULL;

CREATE FUNCTION guard_destination_unit() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF NOT EXISTS(
  SELECT FROM destination_release r JOIN export_appointment e
  ON e.tenant_id=r.tenant_id AND e.id=r.appointment_id
  JOIN transport_load_unit u ON u.tenant_id=e.tenant_id AND u.load_id=e.load_id AND u.unit_id=NEW.unit_id AND u.released
  JOIN handling_unit h ON h.tenant_id=u.tenant_id AND h.id=u.unit_id AND h.state='SHIPPED'
  JOIN sales_order o ON o.tenant_id=h.tenant_id AND o.id=h.order_id AND o.mode='EXPORT'
  WHERE r.tenant_id=NEW.tenant_id AND r.id=NEW.release_id)
 THEN RAISE EXCEPTION 'invalid destination delivery unit' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_destination_unit BEFORE INSERT ON delivery_unit FOR EACH ROW
 WHEN(NEW.release_id IS NOT NULL) EXECUTE FUNCTION guard_destination_unit();

-- Unified container custody stage view across all 8 PRT-02 states.
CREATE VIEW container_custody AS
 SELECT c.tenant_id,c.site_id origin_site_id,c.id container_id,c.code,
 CASE
  WHEN dr.id IS NOT NULL THEN 'RELEASED'
  WHEN va.id IS NOT NULL THEN 'AT_DESTINATION'
  WHEN vs.id IS NOT NULL THEN 'IN_TRANSIT'
  WHEN lv.call_id IS NOT NULL THEN 'ON_VESSEL'
  WHEN tb.call_id IS NOT NULL THEN 'AT_BERTH'
  WHEN ys.container_id IS NOT NULL THEN 'IN_YARD'
  WHEN ga.id IS NOT NULL THEN 'AT_GATE'
  WHEN dc.appointment_id IS NOT NULL THEN 'INLAND'
  ELSE 'REGISTERED'
 END stage,
 ys.block_id,ys.bay,ys.row_no,ys.tier,
 coalesce(lv.call_id,tb.call_id,ql.call_id) call_id,
 coalesce(va.destination_site_id,vs.destination_site_id,ea.destination) destination_site_id
 FROM port_container c
 LEFT JOIN yard_slot ys ON ys.tenant_id=c.tenant_id AND ys.container_id=c.id
 LEFT JOIN export_appointment ea ON ea.tenant_id=c.tenant_id AND ea.container_id=c.id AND ea.state='SCHEDULED'
 LEFT JOIN dispatched_container dc ON dc.tenant_id=ea.tenant_id AND dc.appointment_id=ea.id
 LEFT JOIN gate_event ga ON ga.tenant_id=ea.tenant_id AND ga.appointment_id=ea.id AND ga.kind='ARRIVE'
 LEFT JOIN quay_lift ql ON ql.tenant_id=c.tenant_id AND ql.container_id=c.id
 LEFT JOIN quay_lift_execution tb ON tb.tenant_id=c.tenant_id AND tb.container_id=c.id AND tb.stage='AT_BERTH'
 LEFT JOIN quay_lift_execution lv ON lv.tenant_id=c.tenant_id AND lv.container_id=c.id AND lv.stage='ON_VESSEL'
 LEFT JOIN voyage_event vs ON vs.tenant_id=lv.tenant_id AND vs.call_id=lv.call_id AND vs.kind='SAIL'
 LEFT JOIN voyage_event va ON va.tenant_id=lv.tenant_id AND va.call_id=lv.call_id AND va.kind='ARRIVE_DEST'
 LEFT JOIN destination_release dr ON dr.tenant_id=c.tenant_id AND dr.container_id=c.id;

GRANT SELECT,INSERT ON quay_lift_execution,port_tariff,port_charge,voyage_event,destination_release TO atlas_app;
GRANT SELECT ON container_custody TO atlas_app;
