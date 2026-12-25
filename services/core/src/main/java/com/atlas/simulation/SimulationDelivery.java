package com.atlas.simulation;

import com.atlas.simulation.SimulationValidation.*;
import com.fasterxml.jackson.databind.*;
import java.time.Instant;
import java.util.UUID;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.Queue;
import org.springframework.amqp.core.QueueBuilder;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
class SimulationDelivery {
  private final JdbcClient db;
  private final ObjectMapper mapper;

  SimulationDelivery(JdbcClient db, ObjectMapper mapper) {
    this.db = db;
    this.mapper = mapper;
  }

  @Bean
  Queue simulationResults() {
    return QueueBuilder.durable("atlas.simulation.result")
        .deadLetterExchange("")
        .deadLetterRoutingKey("atlas.dead")
        .build();
  }

  record SimulationEnvelope(
      UUID eventId,
      String type,
      int schemaVersion,
      UUID tenantId,
      UUID aggregateId,
      int aggregateVersion,
      Instant occurredAt,
      UUID correlationId,
      UUID causationId,
      SimResult payload) {}

  record PendingSim(String state, UUID responseEvent, String snapshot) {}

  @RabbitListener(queues = "atlas.simulation.result")
  @Transactional
  public void complete(Message message) throws Exception {
    if (message.getBody().length > 4_000_000)
      throw new IllegalArgumentException("oversize simulation response");
    var e =
        mapper
            .readerFor(SimulationEnvelope.class)
            .with(com.fasterxml.jackson.core.JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
            .without(DeserializationFeature.ACCEPT_FLOAT_AS_INT)
            .with(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .with(DeserializationFeature.FAIL_ON_MISSING_CREATOR_PROPERTIES)
            .with(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
            .with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .<SimulationEnvelope>readValue(message.getBody());
    if (e.schemaVersion != 1
        || e.aggregateVersion != 2
        || e.eventId == null
        || e.occurredAt == null
        || !"SimulationCalculated".equals(e.type))
      throw new IllegalArgumentException("simulation envelope");

    var p = e.payload;
    var job =
        db.sql(
                """
   select r.state,r.response_event,o.payload->>'snapshot' snapshot
   from sim_run r join domain_outbox o on o.tenant_id=r.tenant_id and o.event_id=r.request_event
   where r.tenant_id=? and r.id=? and r.input_hash=? and o.event_id=? and o.correlation_id=?
   and o.aggregate_id=r.id and o.event_type='SimulationRequested'
   and r.input_hash=encode(sha256(convert_to(o.payload->>'snapshot','UTF8')),'hex') for update of r
   """)
            .params(e.tenantId, e.aggregateId, p.inputHash(), e.causationId, e.correlationId)
            .query(PendingSim.class)
            .single();
    if (e.eventId.equals(job.responseEvent)) return;
    if (job.state.equals("CANCELLED")
        || (job.state.equals("TIMED_OUT") && job.responseEvent == null)) {
      db.sql("insert into domain_inbox(tenant_id,event_id) values(?,?) on conflict do nothing")
          .params(e.tenantId, e.causationId)
          .update();
      return;
    }
    if (!job.state.equals("QUEUED") && !job.state.equals("COMPUTING"))
      throw new IllegalArgumentException("terminal simulation run");

    SimulationValidation.verify(mapper.readValue(job.snapshot, SimSnapshot.class), p);

    // Store summary + checkpoints + events strictly in sim_* tables (ZERO operational writes!)
    db.sql(
            """
   update sim_run set state='COMPLETED',finished_at=clock_timestamp(),response_event=?,
   normalized_event_hash=?,event_count=?,duration_ms=?,result=?::jsonb
   where tenant_id=? and id=?
   """)
        .params(
            e.eventId,
            p.normalizedEventHash(),
            p.eventCount(),
            p.durationMs(),
            mapper.writeValueAsString(p),
            e.tenantId,
            e.aggregateId)
        .update();

    int cpIdx = 0;
    for (var cp : p.checkpoints()) {
      db.sql(
              """
     insert into sim_checkpoint(tenant_id,run_id,seq_idx,sim_time_hours,last_seq,state_hash,state)
     values(?,?,?,?,?,?,?::jsonb) on conflict do nothing
     """)
          .params(
              e.tenantId,
              e.aggregateId,
              cpIdx++,
              cp.simTimeHours(),
              cp.lastSeq(),
              cp.stateHash(),
              mapper.writeValueAsString(cp))
          .update();
    }
    for (var ev : p.events()) {
      db.sql(
              """
     insert into sim_event(tenant_id,run_id,seq,sim_time_hours,entity,source,kind,site,payload)
     values(?,?,?,?,?,?,?,?,?::jsonb) on conflict do nothing
     """)
          .params(
              e.tenantId,
              e.aggregateId,
              ev.seq(),
              ev.simTimeHours(),
              ev.entity(),
              ev.source(),
              ev.kind(),
              ev.site(),
              mapper.writeValueAsString(ev.payload()))
          .update();
    }
    db.sql("insert into domain_inbox(tenant_id,event_id) values(?,?) on conflict do nothing")
        .params(e.tenantId, e.causationId)
        .update();
    db.sql(
            """
   insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
   values(?,?,2,'SimulationCompleted',?,?,jsonb_build_object('algorithmId','ALG-08','scenario',?::text,'hash',?::text,'events',?::int))
   """)
        .params(
            e.tenantId,
            e.aggregateId,
            e.correlationId,
            e.eventId,
            p.scenarioCode(),
            p.normalizedEventHash(),
            p.eventCount())
        .update();
  }

  @Scheduled(fixedDelay = 10000)
  @Transactional
  public void expire() {
    db.sql(
            """
   with expired as (update sim_run r set state='TIMED_OUT',finished_at=clock_timestamp()
   from domain_outbox o where o.tenant_id=r.tenant_id and o.event_id=r.request_event
   and r.state in ('QUEUED','COMPUTING')
   and (o.dead_at is not null or r.created_at<clock_timestamp()-interval '6 minutes')
   returning r.tenant_id,r.id,r.request_event,r.input_hash,o.correlation_id)
   insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
   select tenant_id,id,2,'JobFailed',correlation_id,request_event,jsonb_build_object('algorithmId','ALG-08','inputHash',input_hash,'state','TIMED_OUT') from expired
   """)
        .update();
  }
}
