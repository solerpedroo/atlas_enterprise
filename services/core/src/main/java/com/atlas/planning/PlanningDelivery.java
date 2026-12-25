package com.atlas.planning;

import com.atlas.planning.PlanningValidation.*;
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
class PlanningDelivery {
  private final JdbcClient db;
  private final ObjectMapper mapper;

  PlanningDelivery(JdbcClient db, ObjectMapper mapper) {
    this.db = db;
    this.mapper = mapper;
  }

  @Bean
  Queue planningResults() {
    return QueueBuilder.durable("atlas.planning.result")
        .deadLetterExchange("")
        .deadLetterRoutingKey("atlas.dead")
        .build();
  }

  record PlanningEnvelope(
      UUID eventId,
      String type,
      int schemaVersion,
      UUID tenantId,
      UUID aggregateId,
      int aggregateVersion,
      Instant occurredAt,
      UUID correlationId,
      UUID causationId,
      PlanResult payload) {}

  record PendingPlan(String state, UUID responseEvent, String snapshot) {}

  @RabbitListener(queues = "atlas.planning.result")
  @Transactional
  public void complete(Message message) throws Exception {
    if (message.getBody().length > 2_200_000)
      throw new IllegalArgumentException("oversize planning response");
    var e =
        mapper
            .readerFor(PlanningEnvelope.class)
            .with(com.fasterxml.jackson.core.JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
            .without(DeserializationFeature.ACCEPT_FLOAT_AS_INT)
            .with(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .with(DeserializationFeature.FAIL_ON_MISSING_CREATOR_PROPERTIES)
            .with(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
            .with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .<PlanningEnvelope>readValue(message.getBody());
    if (e.schemaVersion != 1
        || e.aggregateVersion != 2
        || e.eventId == null
        || e.occurredAt == null
        || !"PlanningCalculated".equals(e.type))
      throw new IllegalArgumentException("planning envelope");
    var p = e.payload;
    var job =
        db.sql(
                """
   select r.state,r.response_event,o.payload->>'snapshot' snapshot
   from planning_run r join domain_outbox o on o.tenant_id=r.tenant_id and o.event_id=r.request_event
   where r.tenant_id=? and r.id=? and r.input_hash=? and o.event_id=? and o.correlation_id=?
   and o.aggregate_id=r.id and o.event_type='PlanningRequested'
   and r.input_hash=encode(sha256(convert_to(o.payload->>'snapshot','UTF8')),'hex') for update of r
   """)
            .params(e.tenantId, e.aggregateId, p.inputHash(), e.causationId, e.correlationId)
            .query(PendingPlan.class)
            .single();
    if (e.eventId.equals(job.responseEvent)) return;
    if (job.state.equals("CANCEL_REQUESTED")
        || job.state.equals("CANCELLED")
        || (job.state.equals("TIMED_OUT") && job.responseEvent == null)) {
      if (job.state.equals("CANCEL_REQUESTED")) {
        db.sql(
                "update planning_run set state='CANCELLED',finished_at=clock_timestamp() where tenant_id=? and id=?")
            .params(e.tenantId, e.aggregateId)
            .update();
      }
      db.sql("insert into domain_inbox(tenant_id,event_id) values(?,?) on conflict do nothing")
          .params(e.tenantId, e.causationId)
          .update();
      return;
    }
    if (!job.state.equals("QUEUED") && !job.state.equals("COMPUTING"))
      throw new IllegalArgumentException("terminal planning run");

    PlanningValidation.verify(mapper.readValue(job.snapshot, PlanSnapshot.class), p);

    db.sql(
            """
   update planning_run set state='READY',finished_at=clock_timestamp(),response_event=?,result=?::jsonb
   where tenant_id=? and id=?
   """)
        .params(e.eventId, mapper.writeValueAsString(p), e.tenantId, e.aggregateId)
        .update();
    db.sql("insert into domain_inbox(tenant_id,event_id) values(?,?) on conflict do nothing")
        .params(e.tenantId, e.causationId)
        .update();
    db.sql(
            """
   insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
   values(?,?,2,'PlanComputed',?,?,jsonb_build_object('algorithmId','ALG-09','inputHash',?::text,'status',?::text,'selected',?::text))
   """)
        .params(
            e.tenantId,
            e.aggregateId,
            e.correlationId,
            e.eventId,
            p.inputHash(),
            p.status(),
            p.selected() == null ? "NONE" : p.selected())
        .update();
  }

  @Scheduled(fixedDelay = 10000)
  @Transactional
  public void expire() {
    db.sql(
            """
   with expired as (update planning_run r set state='TIMED_OUT',finished_at=clock_timestamp()
   from domain_outbox o where o.tenant_id=r.tenant_id and o.event_id=r.request_event
   and r.state in ('QUEUED','COMPUTING')
   and (o.dead_at is not null or r.created_at<clock_timestamp()-interval '6 minutes')
   returning r.tenant_id,r.id,r.request_event,r.input_hash,o.correlation_id)
   insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
   select tenant_id,id,2,'JobFailed',correlation_id,request_event,jsonb_build_object('algorithmId','ALG-09','inputHash',input_hash,'state','TIMED_OUT') from expired
   """)
        .update();
  }
}
