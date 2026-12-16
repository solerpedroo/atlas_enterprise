CREATE TABLE operation_execution(
 tenant_id uuid, step_id uuid, site_id uuid NOT NULL, machine text NOT NULL,
 started_at timestamptz NOT NULL DEFAULT clock_timestamp(), paused_at timestamptz,
 paused_ms bigint NOT NULL DEFAULT 0 CHECK(paused_ms>=0),
 finished_at timestamptz, PRIMARY KEY(tenant_id,step_id),
 FOREIGN KEY(tenant_id,step_id) REFERENCES machine_booking,
 FOREIGN KEY(tenant_id,site_id,machine) REFERENCES machine,
 CHECK(finished_at IS NULL OR (finished_at>=started_at AND paused_at IS NULL))
);
CREATE UNIQUE INDEX running_per_machine ON operation_execution(tenant_id,site_id,machine) WHERE finished_at IS NULL;
CREATE TABLE production_input(
 tenant_id uuid, hold_id uuid, release_id uuid NOT NULL, consume_id uuid,
 unit_cents bigint NOT NULL CHECK(unit_cents>=0), product_version bigint NOT NULL,
 PRIMARY KEY(tenant_id,hold_id), UNIQUE(tenant_id,release_id), UNIQUE(tenant_id,consume_id),
 FOREIGN KEY(tenant_id,hold_id) REFERENCES work_hold,
 FOREIGN KEY(tenant_id,release_id) REFERENCES stock_movement,
 FOREIGN KEY(tenant_id,consume_id) REFERENCES stock_movement
);
CREATE TABLE production_output(
 tenant_id uuid, order_id uuid, stock_id uuid, movement_id uuid,
 good integer NOT NULL CHECK(good>=0), scrap integer NOT NULL CHECK(scrap>=0),
 material_cents bigint NOT NULL CHECK(material_cents>=0), conversion_cents bigint NOT NULL CHECK(conversion_cents>=0),
 closed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,order_id), UNIQUE(tenant_id,stock_id), UNIQUE(tenant_id,movement_id),
 FOREIGN KEY(tenant_id,order_id) REFERENCES production_release,
 FOREIGN KEY(tenant_id,stock_id) REFERENCES stock,
 FOREIGN KEY(tenant_id,movement_id) REFERENCES stock_movement,
 CHECK(good+scrap>0 AND (good>0)=(stock_id IS NOT NULL) AND (good>0)=(movement_id IS NOT NULL))
);
CREATE TABLE production_inspection(
 tenant_id uuid, order_id uuid, inspector uuid NOT NULL, verdict text NOT NULL CHECK(verdict IN ('PASSED','FAILED')),
 reason text NOT NULL, inspected_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,order_id), FOREIGN KEY(tenant_id,order_id) REFERENCES production_output,
 FOREIGN KEY(tenant_id,inspector) REFERENCES membership
);
CREATE TABLE quality_incident(
 tenant_id uuid, order_id uuid, id uuid NOT NULL DEFAULT gen_random_uuid(), reason text NOT NULL,
 opened_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(tenant_id,order_id), UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,order_id) REFERENCES production_inspection
);
-- Inspection is the only transition that can free a new production lot.
CREATE FUNCTION protect_production_stock() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF (NEW.blocked_delta<0 OR NEW.physical_delta<>0) AND EXISTS(
   SELECT FROM production_output o LEFT JOIN production_inspection i USING(tenant_id,order_id)
   WHERE o.tenant_id=NEW.tenant_id AND o.stock_id=NEW.stock_id AND i.verdict IS DISTINCT FROM 'PASSED')
 OR NEW.kind='RETURN' AND EXISTS(
   SELECT FROM production_input p WHERE p.tenant_id=NEW.tenant_id AND p.consume_id=NEW.reference)
 THEN RAISE EXCEPTION 'controlled production movement' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER production_guard BEFORE INSERT ON stock_movement FOR EACH ROW EXECUTE FUNCTION protect_production_stock();
GRANT SELECT,INSERT ON operation_execution,production_input,production_output,production_inspection,quality_incident TO atlas_app;
GRANT UPDATE(paused_at,paused_ms,finished_at) ON operation_execution TO atlas_app;
