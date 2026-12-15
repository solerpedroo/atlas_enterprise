-- A submission becomes durable together with its outbox row.
CREATE FUNCTION record_job_transition() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE item operations.job%ROWTYPE; correlation uuid; prior jsonb; who uuid;
BEGIN
 IF TG_TABLE_NAME='outbox' THEN
  SELECT * INTO STRICT item FROM operations.job WHERE id=NEW.job_id AND tenant_id=NEW.tenant_id;
  correlation=NEW.correlation_id;
  who=item.actor;
 ELSE
  IF OLD.state<>'QUEUED' THEN RAISE EXCEPTION 'terminal state' USING ERRCODE='23514'; END IF;
  item=NEW;
  SELECT correlation_id INTO STRICT correlation FROM operations.outbox WHERE tenant_id=item.tenant_id AND job_id=item.id;
  prior=jsonb_build_object('state',OLD.state);
  who='00000000-0000-4000-8000-000000000001';
 END IF;
 INSERT INTO operations.audit_entry(tenant_id,actor,action,command_key,resource,correlation_id,before_data,after_data,reason)
 VALUES(item.tenant_id,who,'Job'||initcap(item.state),item.id,item.id,correlation,prior,
 jsonb_strip_nulls(jsonb_build_object('state',item.state,'inputHash',item.input_hash,
 'algorithm',item.algorithm,'durationMs',item.duration_ms,'failure',item.failure)),
 CASE WHEN item.state='QUEUED' THEN 'Solicitação do diagnóstico' ELSE 'Processamento assíncrono' END);
 RETURN NEW;
END $$;
CREATE TRIGGER audit_queued AFTER INSERT ON outbox FOR EACH ROW EXECUTE FUNCTION record_job_transition();
CREATE TRIGGER audit_finished AFTER UPDATE ON job FOR EACH ROW EXECUTE FUNCTION record_job_transition();
CREATE INDEX audit_action_lookup ON audit_entry(tenant_id,action,occurred_at DESC,id);
CREATE INDEX audit_correlation_lookup ON audit_entry(tenant_id,correlation_id);
