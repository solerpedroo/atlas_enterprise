-- Local coordinates in metres. Existing stations keep their position when a machine is added.
ALTER TABLE machine ADD COLUMN layout_order bigint GENERATED ALWAYS AS IDENTITY;
CREATE TABLE factory_frame(
 tenant_id uuid, site_id uuid, revision bigint CHECK(revision>0),
 occurred_at timestamptz NOT NULL, cause text NOT NULL,
 machines jsonb NOT NULL, totals jsonb NOT NULL,
 PRIMARY KEY(tenant_id,site_id,revision), FOREIGN KEY(tenant_id,site_id) REFERENCES site
);
CREATE TABLE factory_clock(
 tenant_id uuid, site_id uuid, revision bigint NOT NULL DEFAULT 0, due_at timestamptz, last_tx xid8 NOT NULL,
 PRIMARY KEY(tenant_id,site_id), FOREIGN KEY(tenant_id,site_id) REFERENCES site
);
CREATE INDEX factory_due ON factory_clock(due_at) WHERE due_at IS NOT NULL;
GRANT SELECT ON factory_frame TO atlas_app;

CREATE FUNCTION record_factory(t uuid,s uuid,kind text,at_time timestamptz) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE rev bigint; tz text; local_time timestamp; due timestamptz;
BEGIN
 IF kind='MachineCreated' AND EXISTS(SELECT FROM factory_clock WHERE tenant_id=t AND site_id=s AND last_tx=pg_current_xact_id()) THEN
  RETURN;
 END IF;
 SELECT zone INTO STRICT tz FROM site WHERE tenant_id=t AND id=s AND site.kind='FACTORY';
 local_time:=at_time AT TIME ZONE tz;
 SELECT min(boundary) INTO due FROM (
   SELECT unnest(ARRAY[starts_at,ends_at]) boundary FROM machine_stop
    WHERE tenant_id=t AND site_id=s AND ends_at>at_time
   UNION ALL
   SELECT (local_time::date + ((weekday-extract(isodow FROM local_time)::int+7)%7)
    + mins*interval '1 min') AT TIME ZONE tz
    FROM machine_shift CROSS JOIN LATERAL unnest(ARRAY[start_min,end_min]) mins
    WHERE tenant_id=t AND site_id=s
   UNION ALL
   SELECT (local_time::date+7 + start_min*interval '1 min') AT TIME ZONE tz
    FROM machine_shift WHERE tenant_id=t AND site_id=s AND weekday=extract(isodow FROM local_time)
 ) boundaries WHERE boundary>at_time;
 INSERT INTO factory_clock VALUES(t,s,1,due,pg_current_xact_id()) ON CONFLICT(tenant_id,site_id)
 DO UPDATE SET revision=factory_clock.revision+1,due_at=excluded.due_at,last_tx=excluded.last_tx RETURNING revision INTO rev;

 WITH resources AS (
  SELECT m.*, center='MONTAGEM' assembly,
   row_number() OVER(PARTITION BY center='MONTAGEM' ORDER BY layout_order)-1 idx
  FROM machine m WHERE tenant_id=t AND site_id=s
 ), tasks AS (
  SELECT b.machine, w.code, w.id, w.quantity, b.starts_at, p.position, e.started_at, e.paused_at
  FROM machine_booking b JOIN work_order w ON w.tenant_id=t AND w.id=b.order_id
  JOIN work_step p ON p.tenant_id=t AND p.id=b.step_id
  LEFT JOIN operation_execution e ON e.tenant_id=t AND e.step_id=b.step_id
  WHERE b.tenant_id=t AND b.site_id=s AND w.stage IN ('RELEASED','IN_PROGRESS','PAUSED') AND e.finished_at IS NULL
 ), stations AS (
  SELECT m.*, stop.kind stop_kind, stop.reason, stop.starts_at, stop.ends_at,
   EXISTS(SELECT FROM machine_shift h WHERE h.tenant_id=t AND h.site_id=s AND h.machine=m.code
    AND h.weekday=extract(isodow FROM local_time)
    AND (extract(hour FROM local_time)*60+extract(minute FROM local_time)) >= h.start_min
    AND (extract(hour FROM local_time)*60+extract(minute FROM local_time)) < h.end_min) on_shift,
   j.pending,j.active,j.paused,j.queue,j.units
  FROM resources m
  LEFT JOIN LATERAL (
    SELECT * FROM machine_stop WHERE tenant_id=t AND site_id=s AND machine=m.code
      AND starts_at<=at_time AND ends_at>at_time ORDER BY kind,ends_at DESC,id LIMIT 1
  ) stop ON true
  CROSS JOIN LATERAL (
   SELECT count(*) FILTER(WHERE started_at IS NULL) pending,
    coalesce(sum(quantity) FILTER(WHERE started_at IS NULL),0) units,
    bool_or(started_at IS NOT NULL) active,bool_or(paused_at IS NOT NULL) paused,
    coalesce(jsonb_agg(jsonb_build_object('orderId',id,'orderCode',code,'position',position,
      'quantity',quantity,'planned',starts_at,'started',started_at,'paused',paused_at)
      ORDER BY n) FILTER(WHERE n<=20),'[]') queue
   FROM (SELECT *,row_number() OVER(ORDER BY started_at NULLS LAST,starts_at,id,position) n
         FROM tasks WHERE machine=m.code) sorted
  ) j
 )
 INSERT INTO factory_frame
 SELECT t,s,rev,at_time,kind,coalesce(jsonb_agg(jsonb_build_object(
  'entityId',id,'metadataRef',code,'domainType','MACHINE',
  'geometryRef',CASE WHEN assembly THEN 'assembly' ELSE 'press' END,
  'pose',jsonb_build_array((CASE WHEN assembly THEN 1 ELSE -1 END)*(4+6*(idx/6)),0,(idx%6)*5),
  'dimensions',jsonb_build_array(3.6,3,2.6),
  'state',CASE WHEN stop_kind IS NOT NULL THEN lower(stop_kind) WHEN paused THEN 'blocked'
    WHEN active THEN 'running' WHEN NOT on_shift THEN 'blocked' ELSE 'idle' END,
  'center',center,'capacity',capacity,'onShift',on_shift,'stopReason',reason,
  'stopStart',starts_at,'stopEnd',ends_at,'pending',pending,'queuedUnits',units,'queue',queue
 ) ORDER BY layout_order),'[]'),
 (SELECT jsonb_build_object('pending',coalesce(sum(o.good) FILTER(WHERE i.verdict IS NULL),0),
  'passed',coalesce(sum(o.good) FILTER(WHERE i.verdict='PASSED'),0),
  'failed',coalesce(sum(o.good) FILTER(WHERE i.verdict='FAILED'),0),'scrap',coalesce(sum(o.scrap),0))
  FROM production_output o JOIN work_order w ON w.tenant_id=t AND w.id=o.order_id
  LEFT JOIN production_inspection i ON i.tenant_id=t AND i.order_id=o.order_id
  WHERE o.tenant_id=t AND w.site_id=s)
 FROM stations;
END $$;
REVOKE EXECUTE ON FUNCTION record_factory FROM PUBLIC;

CREATE FUNCTION factory_changed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 IF TG_TABLE_NAME='machine' THEN
  PERFORM record_factory(NEW.tenant_id,NEW.site_id,'MachineCreated',clock_timestamp());
 ELSE
  PERFORM record_factory(NEW.tenant_id,(NEW.payload->>'siteId')::uuid,NEW.event_type,clock_timestamp());
 END IF;
 RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION factory_changed FROM PUBLIC;
CREATE CONSTRAINT TRIGGER machine_layout AFTER INSERT ON machine DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION factory_changed();
CREATE CONSTRAINT TRIGGER factory_change AFTER INSERT ON domain_outbox DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW WHEN (NEW.event_type IN ('MachineStopped','ProductionApplied','WorkOrderCancelled',
 'OperationStarted','OperationPaused','OperationResumed','OperationFinished','ProductionCompleted',
 'QualityPassed','QualityFailed')) EXECUTE FUNCTION factory_changed();

SELECT record_factory(tenant_id,site_id,'Initial',clock_timestamp()) FROM
 (SELECT DISTINCT tenant_id,site_id FROM machine) sites;

CREATE FUNCTION tick_factory() RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE c record;
BEGIN
 FOR c IN SELECT * FROM factory_clock WHERE due_at<=statement_timestamp()
   ORDER BY due_at,tenant_id,site_id LIMIT 32 LOOP
  IF pg_try_advisory_xact_lock(hashtextextended('factory:'||c.tenant_id||':'||c.site_id,0))
    AND EXISTS(SELECT FROM factory_clock WHERE tenant_id=c.tenant_id AND site_id=c.site_id AND revision=c.revision) THEN
   PERFORM record_factory(c.tenant_id,c.site_id,'CalendarBoundary',c.due_at);
  END IF;
 END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION tick_factory FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tick_factory TO atlas_app;
