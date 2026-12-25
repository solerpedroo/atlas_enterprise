package com.atlas.integration;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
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
class DomainDelivery {
  private static final Logger log = LoggerFactory.getLogger(DomainDelivery.class);
  private final JdbcClient db;
  private final RabbitTemplate rabbit;
  private final ObjectMapper json;

  DomainDelivery(JdbcClient db, RabbitTemplate rabbit, ObjectMapper json) {
    this.db = db;
    this.rabbit = rabbit;
    this.json = json;
  }

  @Bean
  Queue domainEvents() {
    return QueueBuilder.durable("atlas.domain")
        .deadLetterExchange("")
        .deadLetterRoutingKey("atlas.dead")
        .build();
  }

  record Pending(UUID tenantId, UUID eventId, String body, String eventType, int attempts) {}

  @Transactional
  @Scheduled(fixedDelay = 400)
  public void publish() {
    var batch =
        db.sql(
                """
 select o.tenant_id,o.event_id,m.body::text body,o.event_type,o.attempts
 from domain_outbox o join domain_message m using(tenant_id,event_id)
 where published_at is null and dead_at is null and retry_at<=now()
 order by retry_at,occurred_at,event_id limit 20 for update of o skip locked
 """)
            .query(Pending.class)
            .list();
    for (var event : batch) {
      boolean success = false;
      try {
        var confirmation = new CorrelationData(event.eventId.toString());
        var message =
            MessageBuilder.withBody(event.body.getBytes(StandardCharsets.UTF_8))
                .setMessageId(event.eventId.toString())
                .setDeliveryMode(MessageDeliveryMode.PERSISTENT)
                .setContentType(MessageProperties.CONTENT_TYPE_JSON)
                .build();
        rabbit.send(
            "",
            java.util.Set.of(
                        "MaterialRequested",
                        "ScheduleRequested",
                        "PickingRequested",
                        "CargoRequested",
                        "QuayRequested",
                        "YardRequested",
                        "PlanningRequested",
                        "SimulationRequested",
                        "RouteRequested")
                    .contains(event.eventType)
                ? "atlas.request"
                : "atlas.domain",
            message,
            confirmation);
        success =
            confirmation.getFuture().get(3, TimeUnit.SECONDS).isAck()
                && confirmation.getReturned() == null;
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        return;
      } catch (Exception e) {
        log.warn(
            "domain publish failed eventId={} attempt={} error={}",
            event.eventId,
            event.attempts + 1,
            e.getClass().getSimpleName());
      }
      if (success) {
        db.sql(
                "update domain_outbox set published_at=clock_timestamp() where tenant_id=? and event_id=?")
            .params(event.tenantId, event.eventId)
            .update();
      } else {
        db.sql(
                """
 update domain_outbox set attempts=attempts+1,retry_at=now()+interval '1 second'*power(2,attempts),
 dead_at=case when attempts>=7 then clock_timestamp() end where tenant_id=? and event_id=?
 """)
            .params(event.tenantId, event.eventId)
            .update();
        break;
      }
    }
  }

  @RabbitListener(queues = "atlas.domain")
  @Transactional
  public void record(Message message) throws Exception {
    var bytes = message.getBody();
    if (bytes.length > 65536) throw new IllegalArgumentException("oversized event");
    var event = json.readTree(bytes);
    var tenant = UUID.fromString(event.required("tenantId").asText());
    var id = UUID.fromString(event.required("eventId").asText());
    if (!id.toString().equals(message.getMessageProperties().getMessageId()))
      throw new IllegalArgumentException("invalid event identity");
    boolean matches =
        db.sql(
                "select exists(select from domain_message where tenant_id=? and event_id=? and body=?::jsonb)")
            .params(tenant, id, new String(bytes, StandardCharsets.UTF_8))
            .query(Boolean.class)
            .single();
    if (!matches) throw new IllegalArgumentException("unrecognized event");
    db.sql("insert into domain_inbox(tenant_id,event_id) values(?,?) on conflict do nothing")
        .params(tenant, id)
        .update();
  }
}
