-- Wave 9: Financial Reconciliation (FIN-01..03) & Control Tower / Reports / Alerts (REP-01..03).

CREATE TABLE fin_tariff (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 scope_kind text NOT NULL CHECK(scope_kind IN ('PURCHASE','PRODUCTION','STORAGE','TRANSPORT','HANDLING','WAITING','SCRAP')),
 code text NOT NULL CHECK(code ~ '^[A-Za-z0-9._-]{1,40}$'),
 version integer NOT NULL CHECK(version>=1),
 unit_cents bigint NOT NULL CHECK(unit_cents>=0 AND unit_cents<=1000000000),
 currency text NOT NULL DEFAULT 'BRL' CHECK(currency='BRL'),
 effective_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 actor uuid,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200),
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,scope_kind,code,version),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);

-- Seed version 1 default managerial tariffs per organization (fictional lab values).
INSERT INTO fin_tariff(tenant_id,scope_kind,code,version,unit_cents,currency,reason)
SELECT o.id,t.scope_kind,t.code,1,t.unit_cents,'BRL','Tarifa gerencial base v1 do laboratório'
FROM organization o
CROSS JOIN (VALUES
 ('PURCHASE','COMP-A',500),
 ('PURCHASE','COMP-B',1000),
 ('PRODUCTION','KIT-A',500),
 ('STORAGE','STANDARD',200),
 ('TRANSPORT','ROAD',300),
 ('HANDLING','PORT',15000),
 ('WAITING','PORT',8000),
 ('SCRAP','STANDARD',1000)
) AS t(scope_kind,code,unit_cents)
ON CONFLICT (tenant_id,scope_kind,code,version) DO NOTHING;

CREATE TABLE fin_cost_close (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 scope_kind text NOT NULL CHECK(scope_kind IN ('ORDER','TRIP','PERIOD')),
 scope_ref text NOT NULL CHECK(length(trim(scope_ref)) BETWEEN 1 AND 80),
 state text NOT NULL DEFAULT 'CLOSED' CHECK(state IN ('CLOSED','REOPENED')),
 planned_cents bigint NOT NULL DEFAULT 0,
 actual_cents bigint NOT NULL DEFAULT 0,
 variance_cents bigint NOT NULL DEFAULT 0,
 entry_count integer NOT NULL DEFAULT 0 CHECK(entry_count>=0),
 closed_by uuid NOT NULL,
 closed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 reopened_by uuid,
 reopened_at timestamptz,
 reopen_reason text,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200),
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,closed_by) REFERENCES membership,
 FOREIGN KEY(tenant_id,reopened_by) REFERENCES membership,
 CHECK(reopened_by IS NULL OR reopened_by <> closed_by)
);
CREATE UNIQUE INDEX fin_cost_close_active ON fin_cost_close(tenant_id,scope_kind,scope_ref) WHERE state='CLOSED';
CREATE INDEX fin_cost_close_tenant ON fin_cost_close(tenant_id,closed_at DESC,id);

CREATE TABLE fin_cost_entry (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 category text NOT NULL CHECK(category IN ('PURCHASE','PRODUCTION','STORAGE','TRANSPORT','HANDLING','WAITING','SCRAP','ADJUSTMENT')),
 nature text NOT NULL CHECK(nature IN ('PLANNED','ACTUAL')),
 ref_kind text NOT NULL CHECK(ref_kind IN ('ORDER','TRIP','WORK_ORDER','CONTAINER','PERIOD')),
 ref_id text NOT NULL CHECK(length(trim(ref_id)) BETWEEN 1 AND 80),
 site_id uuid,
 product_id uuid,
 quantity integer NOT NULL CHECK(quantity>=1),
 tariff_version integer NOT NULL DEFAULT 1 CHECK(tariff_version>=1),
 unit_cents bigint NOT NULL CHECK(unit_cents>=-1000000000 AND unit_cents<=1000000000),
 amount_cents bigint NOT NULL CHECK(amount_cents = quantity::bigint * unit_cents),
 currency text NOT NULL DEFAULT 'BRL' CHECK(currency='BRL'),
 is_internal_transfer boolean NOT NULL DEFAULT false,
 close_id uuid,
 actor uuid NOT NULL,
 note text NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 200),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,site_id) REFERENCES site(tenant_id,id),
 FOREIGN KEY(tenant_id,product_id) REFERENCES product(tenant_id,id),
 FOREIGN KEY(tenant_id,close_id) REFERENCES fin_cost_close(tenant_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership,
 CHECK(NOT (is_internal_transfer AND category='PURCHASE')),
 CHECK(category='ADJUSTMENT' OR (unit_cents>=0 AND amount_cents>=0))
);
CREATE INDEX fin_cost_entry_scope ON fin_cost_entry(tenant_id,ref_kind,ref_id,occurred_at DESC);
CREATE INDEX fin_cost_entry_nature ON fin_cost_entry(tenant_id,nature,category);

-- Block posting into a currently CLOSED scope (must reopen with approval first) and prevent editing/deleting entries.
CREATE FUNCTION guard_fin_cost_entry() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF TG_OP IN ('UPDATE','DELETE') THEN
  RAISE EXCEPTION 'financial cost entries are append-only' USING ERRCODE='23514';
 END IF;
 IF EXISTS(
  SELECT FROM fin_cost_close c
  WHERE c.tenant_id=NEW.tenant_id AND c.scope_kind=NEW.ref_kind AND c.scope_ref=NEW.ref_id AND c.state='CLOSED'
 ) THEN
  RAISE EXCEPTION 'cannot post cost entry into closed scope' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_fin_cost_entry BEFORE INSERT OR UPDATE OR DELETE ON fin_cost_entry
 FOR EACH ROW EXECUTE FUNCTION guard_fin_cost_entry();

CREATE TABLE fin_cost_allocation (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 cost_entry_id uuid NOT NULL,
 policy text NOT NULL CHECK(policy IN ('QUANTITY','WEIGHT','VOLUME','VALUE')),
 target_ref text NOT NULL CHECK(length(trim(target_ref)) BETWEEN 1 AND 80),
 weight_num bigint NOT NULL CHECK(weight_num>=1),
 allocated_cents bigint NOT NULL,
 seq integer NOT NULL CHECK(seq>=1),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,cost_entry_id,seq),
 FOREIGN KEY(tenant_id,cost_entry_id) REFERENCES fin_cost_entry(tenant_id,id)
);
CREATE INDEX fin_cost_alloc_entry ON fin_cost_allocation(tenant_id,cost_entry_id,seq);

CREATE TABLE alert_rule (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 code text NOT NULL CHECK(code ~ '^[A-Z0-9_-]{2,40}$'),
 kind text NOT NULL CHECK(kind IN ('STOCKOUT','DELAY','MACHINE_STOP','OVERLOAD','DOCK_FULL','INVALID_CAPACITY')),
 severity text NOT NULL CHECK(severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
 threshold_value integer NOT NULL DEFAULT 0 CHECK(threshold_value>=0),
 dedup_window_min integer NOT NULL DEFAULT 60 CHECK(dedup_window_min BETWEEN 1 AND 1440),
 active boolean NOT NULL DEFAULT true,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,code)
);

INSERT INTO alert_rule(tenant_id,code,kind,severity,threshold_value,dedup_window_min)
SELECT o.id,r.code,r.kind,r.severity,r.thr,r.win
FROM organization o
CROSS JOIN (VALUES
 ('R-STOCKOUT','STOCKOUT','HIGH',1,60),
 ('R-DELAY','DELAY','HIGH',1,60),
 ('R-MACH-STOP','MACHINE_STOP','CRITICAL',1,30),
 ('R-OVERLOAD','OVERLOAD','MEDIUM',90,60),
 ('R-DOCK-FULL','DOCK_FULL','MEDIUM',1,60),
 ('R-INV-CAP','INVALID_CAPACITY','CRITICAL',1,60)
) AS r(code,kind,severity,thr,win)
ON CONFLICT (tenant_id,code) DO NOTHING;

CREATE TABLE alert_event (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 rule_code text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('STOCKOUT','DELAY','MACHINE_STOP','OVERLOAD','DOCK_FULL','INVALID_CAPACITY')),
 severity text NOT NULL CHECK(severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
 entity_type text NOT NULL CHECK(length(trim(entity_type)) BETWEEN 1 AND 40),
 entity_ref text NOT NULL CHECK(length(trim(entity_ref)) BETWEEN 1 AND 80),
 site_id uuid,
 message text NOT NULL CHECK(length(trim(message)) BETWEEN 1 AND 300),
 state text NOT NULL DEFAULT 'OPEN' CHECK(state IN ('OPEN','ACKNOWLEDGED','RESOLVED')),
 dedup_key text NOT NULL CHECK(length(trim(dedup_key)) BETWEEN 1 AND 160),
 bucket_start timestamptz NOT NULL,
 first_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 last_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 hit_count integer NOT NULL DEFAULT 1 CHECK(hit_count>=1),
 ack_by uuid,
 ack_at timestamptz,
 resolved_by uuid,
 resolved_at timestamptz,
 resolution_note text,
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,dedup_key,bucket_start),
 FOREIGN KEY(tenant_id,site_id) REFERENCES site(tenant_id,id),
 FOREIGN KEY(tenant_id,ack_by) REFERENCES membership,
 FOREIGN KEY(tenant_id,resolved_by) REFERENCES membership
);
CREATE INDEX alert_event_tenant_state ON alert_event(tenant_id,state,last_seen_at DESC);

CREATE TABLE report_export (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK(kind IN ('CONTROL_TOWER','COSTS','ALERTS','PLANNING','SIMULATION')),
 format text NOT NULL CHECK(format IN ('CSV','JSON')),
 actor uuid NOT NULL,
 row_count integer NOT NULL CHECK(row_count>=0),
 content_text text NOT NULL,
 content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
CREATE INDEX report_export_tenant ON report_export(tenant_id,created_at DESC,id);

GRANT SELECT,INSERT,UPDATE ON fin_cost_close,alert_rule,alert_event TO atlas_app;
GRANT SELECT,INSERT ON fin_tariff,fin_cost_entry,fin_cost_allocation,report_export TO atlas_app;
