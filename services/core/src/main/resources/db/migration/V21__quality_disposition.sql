-- The original inspection and each subsequent decision remain immutable.
CREATE TABLE quality_action(
 tenant_id uuid, order_id uuid, version integer CHECK(version>0),
 action text NOT NULL CHECK(action IN ('REWORK','FINISH_REWORK','ACCEPT','REJECT_AGAIN','SCRAP')),
 actor uuid NOT NULL, reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 200),
 cost_cents bigint NOT NULL CHECK(cost_cents BETWEEN 0 AND 1000000000000),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,order_id,version),
 FOREIGN KEY(tenant_id,order_id) REFERENCES quality_incident,
 FOREIGN KEY(tenant_id,actor) REFERENCES membership,
 CHECK(action='FINISH_REWORK' OR cost_cents=0)
);
GRANT SELECT, INSERT ON quality_action TO atlas_app;
CREATE VIEW last_quality_action AS
 SELECT DISTINCT ON (tenant_id,order_id) tenant_id,order_id,action,version
 FROM quality_action ORDER BY tenant_id,order_id,version DESC;
GRANT SELECT ON last_quality_action TO atlas_app;

-- A rejected lot is written off in one ledger event. It never becomes free stock.
ALTER TABLE stock_movement DROP CONSTRAINT stock_movement_check;
ALTER TABLE stock_movement ADD CONSTRAINT stock_movement_check CHECK(CASE
 WHEN kind IN ('RECEIVE','PRODUCE','RETURN','TRANSFER_IN') THEN physical_delta>0 AND reserved_delta=0 AND blocked_delta BETWEEN 0 AND physical_delta
 WHEN kind IN ('CONSUME','SHIP','TRANSFER_OUT') THEN physical_delta<0 AND reserved_delta=0 AND blocked_delta=0
 WHEN kind='SCRAP' THEN physical_delta<0 AND reserved_delta=0 AND blocked_delta IN (0,physical_delta)
 WHEN kind='SUPPLIER_RETURN' THEN physical_delta<0 AND reserved_delta=0 AND blocked_delta BETWEEN physical_delta AND 0
 WHEN kind='ADJUST' THEN physical_delta<>0 AND reserved_delta=0 AND blocked_delta=0
 WHEN kind='RESERVE' THEN reserved_delta>0 AND physical_delta=0 AND blocked_delta=0
 WHEN kind='RELEASE' THEN reserved_delta<0 AND physical_delta=0 AND blocked_delta=0
 WHEN kind='BLOCK' THEN blocked_delta>0 AND physical_delta=0 AND reserved_delta=0
 WHEN kind='UNBLOCK' THEN blocked_delta<0 AND physical_delta=0 AND reserved_delta=0
 ELSE false END);
CREATE OR REPLACE FUNCTION protect_production_stock() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF NEW.kind='SCRAP' AND NEW.blocked_delta<0 THEN
  IF NOT EXISTS(SELECT FROM production_output o JOIN last_quality_action a USING(tenant_id,order_id)
    WHERE o.tenant_id=NEW.tenant_id AND o.stock_id=NEW.stock_id AND o.order_id=NEW.reference
      AND a.action='SCRAP' AND -NEW.physical_delta=o.good)
  THEN RAISE EXCEPTION 'invalid quality scrap' USING ERRCODE='23514'; END IF;
 ELSIF (NEW.blocked_delta<0 OR NEW.physical_delta<>0) AND EXISTS(
   SELECT FROM production_output o LEFT JOIN production_inspection i USING(tenant_id,order_id)
   LEFT JOIN last_quality_action a USING(tenant_id,order_id)
   WHERE o.tenant_id=NEW.tenant_id AND o.stock_id=NEW.stock_id AND i.verdict IS DISTINCT FROM 'PASSED'
     AND a.action IS DISTINCT FROM 'ACCEPT')
 OR NEW.kind='RETURN' AND EXISTS(
   SELECT FROM production_input p WHERE p.tenant_id=NEW.tenant_id AND p.consume_id=NEW.reference)
 THEN RAISE EXCEPTION 'controlled production movement' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

CREATE FUNCTION reconcile_dispositions() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE recover bigint; discard bigint; waiting bigint;
BEGIN
 SELECT coalesce(sum(o.good) FILTER(WHERE a.action='ACCEPT'),0),
        coalesce(sum(o.good) FILTER(WHERE a.action='SCRAP'),0),
        coalesce(sum(o.good) FILTER(WHERE a.action='FINISH_REWORK'),0)
 INTO recover,discard,waiting
 FROM production_output o JOIN last_quality_action a USING(tenant_id,order_id)
 JOIN work_order w ON w.id=o.order_id AND w.tenant_id=o.tenant_id
 WHERE o.tenant_id=NEW.tenant_id AND w.site_id=NEW.site_id;
 NEW.totals:=jsonb_build_object('passed',(NEW.totals->>'passed')::bigint+recover,
  'scrap',(NEW.totals->>'scrap')::bigint+discard,
  'pending',(NEW.totals->>'pending')::bigint+waiting,
  'failed',(NEW.totals->>'failed')::bigint-recover-discard-waiting);
 RETURN NEW;
END $$;
CREATE TRIGGER disposition_totals BEFORE INSERT ON factory_frame
 FOR EACH ROW EXECUTE FUNCTION reconcile_dispositions();
CREATE CONSTRAINT TRIGGER quality_change AFTER INSERT ON domain_outbox DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW WHEN(NEW.event_type IN ('ReworkStarted','ReworkFinished','ReinspectionPassed','ReinspectionFailed','QualityScrapped'))
 EXECUTE FUNCTION factory_changed();
