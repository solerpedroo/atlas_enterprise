package com.atlas.integration;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.slf4j.*;
import org.springframework.amqp.core.*;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
class Delivery {
  private static final Logger log = LoggerFactory.getLogger(Delivery.class);
  private final JdbcClient db;
  private final RabbitTemplate rabbit;
  private final ObjectMapper mapper;

  Delivery(JdbcClient db, RabbitTemplate rabbit, ObjectMapper mapper) {
    this.db = db;
    this.rabbit = rabbit;
    this.mapper = mapper;
  }

  @Bean
  Declarables queues() {
    return new Declarables(new Queue("atlas.dead"), queue("atlas.request"), queue("atlas.result"));
  }

  private Queue queue(String name) {
    return QueueBuilder.durable(name)
        .deadLetterExchange("")
        .deadLetterRoutingKey("atlas.dead")
        .build();
  }

  record Pending(UUID eventId, UUID jobId, UUID correlationId, String body, int attempts) {}

  @Scheduled(fixedDelay = 500)
  @Transactional
  public void publish() {
    var candidates =
        db.sql(
                """
 select o.event_id,o.job_id,o.correlation_id,o.attempts,jsonb_build_object(
 'type','SmokeRequested','schemaVersion',1,'eventId',o.event_id,
 'tenantId',o.tenant_id,'aggregateId',o.job_id,'aggregateVersion',1,
 'occurredAt',o.created_at,'correlationId',o.correlation_id,'causationId',j.command_key,
 'payload',jsonb_build_object('massesG',j.masses,'inputHash',j.input_hash))::text body
 from outbox o join job j on o.job_id=j.id and j.tenant_id=o.tenant_id
 where published_at is null and retry_at<=now() and attempts<8
 order by retry_at limit 1 for update of o skip locked
 """)
            .query(Pending.class)
            .list();
    for (var p : candidates) {
      try {
        var confirm = new CorrelationData(p.eventId.toString());
        rabbit.convertAndSend("", "atlas.request", p.body, confirm);
        if (!confirm.getFuture().get(4, TimeUnit.SECONDS).isAck() || confirm.getReturned() != null)
          throw new IllegalStateException();
        db.sql("update outbox set published_at=now() where event_id=?").param(p.eventId).update();
        log.info("published job={} correlationId={}", p.jobId, p.correlationId);
      } catch (Exception e) {
        if (e instanceof InterruptedException) Thread.currentThread().interrupt();
        db.sql(
                "update outbox set attempts=attempts+1,retry_at=now()+interval '1 second'*power(2,attempts) where event_id=?")
            .param(p.eventId)
            .update();
        if (p.attempts >= 7)
          db.sql(
                  "update job set state='FAILED',failure='PUBLISH_LIMIT' where id=? and state='QUEUED'")
              .param(p.jobId)
              .update();
        log.warn(
            "publish failed job={} attempt={} reason={}",
            p.jobId,
            p.attempts + 1,
            e.getClass().getSimpleName());
      }
    }
  }

  record Result(
      UUID eventId,
      String type,
      int schemaVersion,
      UUID tenantId,
      UUID aggregateId,
      int aggregateVersion,
      Instant occurredAt,
      UUID correlationId,
      UUID causationId,
      Payload payload) {}

  record Payload(String inputHash, String algorithm, Long totalG, Long durationMs) {}

  @RabbitListener(queues = "atlas.result")
  @Transactional
  public void complete(Message message) throws Exception {
    var r = mapper.readValue(message.getBody(), Result.class);
    if (!"JobCompleted".equals(r.type)
        || r.schemaVersion != 1
        || r.aggregateVersion != 2
        || r.occurredAt == null
        || r.payload.durationMs < 0) throw new IllegalArgumentException("invalid envelope");
    int inserted =
        db.sql(
                """
 insert into inbox(event_id,tenant_id,job_id)
 select ?,j.tenant_id,j.id from job j join outbox o on j.id=o.job_id
 where j.tenant_id=? and j.id=? and o.event_id=? and o.correlation_id=?
 and j.input_hash=? and j.algorithm=? and (select sum(x) from unnest(j.masses) x)=?
 on conflict do nothing
 """)
            .params(
                r.eventId,
                r.tenantId,
                r.aggregateId,
                r.causationId,
                r.correlationId,
                r.payload.inputHash,
                r.payload.algorithm,
                r.payload.totalG)
            .update();
    if (inserted == 0) {
      if (!db.sql(
              "select exists(select 1 from inbox where event_id=? and tenant_id=? and job_id=?)")
          .params(r.eventId, r.tenantId, r.aggregateId)
          .query(Boolean.class)
          .single()) throw new IllegalArgumentException("unknown result");
      return;
    }
    int changed =
        db.sql(
                "update job set state='SUCCEEDED',total_g=?,duration_ms=? where tenant_id=? and id=? and state='QUEUED'")
            .params(r.payload.totalG, r.payload.durationMs, r.tenantId, r.aggregateId)
            .update();
    if (changed != 1) throw new IllegalStateException("terminal job");
    log.info("completed job={} correlationId={}", r.aggregateId, r.correlationId);
  }
}
