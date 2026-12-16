package com.atlas.manufacturing;

import com.atlas.manufacturing.MaterialRuns.Calculation;
import com.fasterxml.jackson.databind.*;
import java.time.Instant;
import java.util.*;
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
class MaterialDelivery {
  private final JdbcClient db;
  private final ObjectMapper json;

  MaterialDelivery(JdbcClient db, ObjectMapper json) {
    this.db = db;
    this.json = json;
  }

  @Bean
  Queue materialResults() {
    return QueueBuilder.durable("atlas.material.result")
        .deadLetterExchange("")
        .deadLetterRoutingKey("atlas.dead")
        .build();
  }

  record Envelope(
      UUID eventId,
      String type,
      int schemaVersion,
      UUID tenantId,
      UUID aggregateId,
      int aggregateVersion,
      Instant occurredAt,
      UUID correlationId,
      UUID causationId,
      Calculation payload) {}

  record RequestState(String state, int horizon, UUID responseEvent, UUID actor, String snapshot) {}

  @RabbitListener(queues = "atlas.material.result")
  @Transactional
  public void complete(Message message) throws Exception {
    if (message.getBody().length > 10000000)
      throw new IllegalArgumentException("oversize material result");
    var e =
        json.readerFor(Envelope.class)
            .with(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .with(DeserializationFeature.FAIL_ON_MISSING_CREATOR_PROPERTIES)
            .with(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
            .<Envelope>readValue(message.getBody());
    var payload = e.payload;
    if (e.schemaVersion != 1
        || e.aggregateVersion != 2
        || e.eventId == null
        || e.occurredAt == null
        || !"MaterialCalculated".equals(e.type)
        || !"ALG-01".equals(payload.algorithmId())
        || payload.version() != 1
        || payload.durationMs() < 0
        || !Set.of("CALCULATED", "REVIEW", "UNKNOWN").contains(payload.status()))
      throw new IllegalArgumentException("invalid material response");
    var run =
        db.sql(
                """
     select r.state,r.horizon,r.response_event,r.actor,o.payload->>'snapshot' snapshot from material_run r join domain_outbox o
     on o.tenant_id=r.tenant_id and r.request_event=o.event_id
     where r.tenant_id=? and r.id=? and r.input_hash=? and r.request_event=? and o.correlation_id=?
     for update of r
     """)
            .params(e.tenantId, e.aggregateId, payload.inputHash(), e.causationId, e.correlationId)
            .query(RequestState.class)
            .single();
    if (e.eventId.equals(run.responseEvent) || run.state.equals("TIMED_OUT")) return;
    if (!run.state.equals("QUEUED")) throw new IllegalArgumentException("terminal job");
    validate(payload, run.horizon);
    MaterialBalance.verify(json.readValue(run.snapshot, MaterialBalance.Snapshot.class), payload);
    String state =
        payload.reason() == null
            ? "SUCCEEDED"
            : "TIME_LIMIT".equals(payload.reason()) ? "TIMED_OUT" : "FAILED";
    db.sql(
            """
    update material_run set state=?,result=?::jsonb,response_event=?,finished_at=clock_timestamp(),failure=?
    where tenant_id=? and id=? and state='QUEUED'
    """)
        .params(
            state,
            json.writeValueAsString(payload),
            e.eventId,
            payload.reason(),
            e.tenantId,
            e.aggregateId)
        .update();
    db.sql("insert into domain_inbox(tenant_id,event_id) values(?,?)")
        .params(e.tenantId, e.causationId)
        .update();
    db.sql(
            """
    insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
    values(?,?,2,?,?,?,jsonb_build_object('inputHash',?::text,'state',?::text,'algorithmId','ALG-01','periods',?::integer))
    """)
        .params(
            e.tenantId,
            e.aggregateId,
            state.equals("SUCCEEDED") ? "PlanComputed" : "JobFailed",
            e.correlationId,
            e.eventId,
            payload.inputHash(),
            state,
            payload.periods().size())
        .update();
  }

  static void validate(Calculation result, int horizon) {
    if (result.status().equals("UNKNOWN")) {
      if (!result.periods().isEmpty()
          || !Set.of("CYCLIC_HORIZON", "QUANTITY_LIMIT", "TIME_LIMIT").contains(result.reason()))
        throw new IllegalArgumentException("invalid failure");
      return;
    }
    if (result.reason() != null || result.periods().size() > 20000)
      throw new IllegalArgumentException("invalid result");
    var keys = new HashSet<String>();
    boolean warnings = false;
    for (var row : result.periods()) {
      if (row.sku() == null
          || !row.sku().matches("[A-Z0-9_-]{1,40}")
          || row.day() < 0
          || row.day() >= horizon
          || !keys.add(row.sku() + ":" + row.day())
          || !Set.of("BUY", "MAKE", "NONE").contains(row.kind()))
        throw new IllegalArgumentException("invalid period");
      for (long n :
          new long[] {
            row.opening(),
            row.expired(),
            row.planned(),
            row.scheduled(),
            row.gross(),
            row.closing(),
            row.net(),
            row.unmet(),
            row.starts()
          }) if (n < 0 || n > 9007199254740991L) throw new IllegalArgumentException("quantity");
      if (row.unmet() > row.gross()
          || row.expired() > row.opening()
          || row.opening() - row.expired() + row.scheduled() + row.planned()
              != row.closing() + row.gross() - row.unmet())
        throw new IllegalArgumentException("material conservation");
      if (row.warning() != null) {
        if (!Set.of("LEAD_TIME", "NO_EFFECTIVE_BOM").contains(row.warning()))
          throw new IllegalArgumentException("reason");
        warnings = true;
      }
    }
    if (warnings != result.status().equals("REVIEW"))
      throw new IllegalArgumentException("inconsistent status");
  }

  @Scheduled(fixedDelay = 10000)
  @Transactional
  public void expire() {
    db.sql(
            """
    update material_run r set state='TIMED_OUT',failure='DELIVERY_TIMEOUT',finished_at=clock_timestamp()
     from domain_outbox o where o.tenant_id=r.tenant_id and o.event_id=r.request_event and r.state='QUEUED'
      and (o.dead_at is not null or r.created_at<clock_timestamp()-interval '6 minutes')
    """)
        .update();
  }
}
