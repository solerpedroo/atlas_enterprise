package com.atlas.warehouse;

import com.atlas.warehouse.PickValidation.*;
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
class PickingDelivery {
  private final JdbcClient db;
  private final ObjectMapper mapper;

  PickingDelivery(JdbcClient db, ObjectMapper mapper) {
    this.db = db;
    this.mapper = mapper;
  }

  @Bean
  Queue pickingResults() {
    return QueueBuilder.durable("atlas.picking.result")
        .deadLetterExchange("")
        .deadLetterRoutingKey("atlas.dead")
        .build();
  }

  record Response(
      UUID eventId,
      String type,
      int schemaVersion,
      UUID tenantId,
      UUID aggregateId,
      int aggregateVersion,
      Instant occurredAt,
      UUID correlationId,
      UUID causationId,
      PickResult payload) {}

  record Pending(String state, UUID responseEvent, String snapshot) {}

  @RabbitListener(queues = "atlas.picking.result")
  @Transactional
  public void complete(Message message) throws Exception {
    if (message.getBody().length > 1048576)
      throw new IllegalArgumentException("oversize picking response");
    var e =
        mapper
            .readerFor(Response.class)
            .with(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .with(DeserializationFeature.FAIL_ON_MISSING_CREATOR_PROPERTIES)
            .with(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
            .with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .<Response>readValue(message.getBody());
    if (e.schemaVersion != 1
        || e.aggregateVersion != 2
        || e.eventId == null
        || e.occurredAt == null
        || !"PickingCalculated".equals(e.type))
      throw new IllegalArgumentException("picking envelope");
    var p = e.payload;
    var job =
        db.sql(
                """
   select r.state,r.response_event,o.payload->>'snapshot' snapshot from picking_run r join domain_outbox o on o.tenant_id=r.tenant_id and o.event_id=r.request_event
   where r.tenant_id=? and r.id=? and r.input_hash=? and o.event_id=? and o.correlation_id=?
   and o.aggregate_id=r.id and o.event_type='PickingRequested'
   and r.input_hash=encode(sha256(convert_to(o.payload->>'snapshot','UTF8')),'hex') for update of r
   """)
            .params(e.tenantId, e.aggregateId, p.inputHash(), e.causationId, e.correlationId)
            .query(Pending.class)
            .single();
    if (e.eventId.equals(job.responseEvent) || job.state.equals("TIMED_OUT")) return;
    if (!job.state.equals("QUEUED")) throw new IllegalArgumentException("terminal picking");
    PickValidation.verify(mapper.readValue(job.snapshot, Walkway.Graph.class), p);
    String state =
        switch (p.status()) {
          case "UNKNOWN" -> "TIMED_OUT";
          case "PARTIAL" -> "PARTIAL";
          default -> "SUCCEEDED";
        };
    db.sql(
            """
   update picking_run set state=?,finished_at=clock_timestamp(),response_event=?,result=?::jsonb where tenant_id=? and id=?
   """)
        .params(state, e.eventId, mapper.writeValueAsString(p), e.tenantId, e.aggregateId)
        .update();
    db.sql("insert into domain_inbox(tenant_id,event_id) values(?,?)")
        .params(e.tenantId, e.causationId)
        .update();
    db.sql(
            """
   insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
   values(?,?,2,?,?,?,jsonb_build_object('inputHash',?::text,'state',?::text,'algorithmId','ALG-06','tours',?::int))
   """)
        .params(
            e.tenantId,
            e.aggregateId,
            !state.equals("TIMED_OUT") ? "PlanComputed" : "JobFailed",
            e.correlationId,
            e.eventId,
            p.inputHash(),
            state,
            p.proposal() == null ? 0 : p.proposal().tours().size())
        .update();
  }

  @Scheduled(fixedDelay = 10000)
  @Transactional
  public void expire() {
    db.sql(
            """
   update picking_run r set state='TIMED_OUT',finished_at=clock_timestamp()
   from domain_outbox o where o.tenant_id=r.tenant_id and o.event_id=r.request_event and r.state='QUEUED'
   and (o.dead_at is not null or r.created_at<clock_timestamp()-interval '6 minutes')
   """)
        .update();
  }
}
