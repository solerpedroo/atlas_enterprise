package com.atlas.audit;

import static org.springframework.http.HttpStatus.*;

import com.atlas.identity.Access;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;
import org.slf4j.MDC;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
public class Journal {
  private final JdbcClient db;
  private final ObjectMapper json;
  private final Access access;

  public Journal(JdbcClient db, ObjectMapper json, Access access) {
    this.db = db;
    this.json = json;
    this.access = access;
  }

  public record Entry(
      UUID id,
      UUID actor,
      String action,
      UUID resource,
      String reason,
      Instant occurredAt,
      UUID correlationId,
      String beforeData,
      String afterData) {}

  @GetMapping("/api/v1/audit")
  List<Entry> recent(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(required = false) String action,
      @RequestParam(required = false) UUID correlationId,
      @RequestParam(defaultValue = "0") int page) {
    var member = access.require(jwt, tenant, false);
    if (!Set.of("ADMIN", "AUDITOR").contains(member.role()))
      throw new ResponseStatusException(FORBIDDEN);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(
            """
 select id,actor,action,resource,reason,occurred_at,correlation_id,before_data::text,after_data::text
 from audit_entry where tenant_id=? and action=coalesce(?::text,action)
 and correlation_id=coalesce(?::uuid,correlation_id)
 and (? or actor=? or action in ('ProductsImported','ProductCreated','ProductRevised','JobQueued','JobSucceeded','JobFailed'))
 order by occurred_at desc,id limit 50 offset ?
 """)
        .params(
            tenant,
            action,
            correlationId,
            member.role().equals("ADMIN"),
            UUID.fromString(jwt.getSubject()),
            page * 50)
        .query(Entry.class)
        .list();
  }

  public record Receipt(UUID id) {}

  public record Change(UUID id, Object before, Object after) {}

  private String encode(Object data) {
    try {
      return json.writeValueAsString(data);
    } catch (JsonProcessingException e) {
      throw new IllegalArgumentException("invalid journal data", e);
    }
  }

  record Prior(UUID resource, boolean same) {}

  @Transactional
  public Receipt run(
      UUID tenant,
      UUID actor,
      UUID key,
      String action,
      String reason,
      Object payload,
      Supplier<Change> work) {
    var body = encode(payload);
    db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
        .param(tenant + action + key)
        .query((r, n) -> true)
        .single();
    var existing =
        db.sql(
                "select resource, actor=? and after_data->'request'=?::jsonb as same from audit_entry where tenant_id=? and action=? and command_key=?")
            .params(actor, body, tenant, action, key)
            .query(Prior.class)
            .optional();
    if (existing.isPresent()) {
      if (!existing.get().same) throw new ResponseStatusException(CONFLICT);
      return new Receipt(existing.get().resource);
    }
    String correlation =
        Optional.ofNullable(MDC.get("correlationId")).orElseGet(() -> UUID.randomUUID().toString());
    db.sql("select set_config('atlas.correlation_id',?,true)")
        .param(correlation)
        .query(String.class)
        .single();
    Change effect = work.get();
    db.sql(
            """
 insert into audit_entry(tenant_id,actor,action,command_key,resource,correlation_id,before_data,after_data,reason)
 values(?,?,?,?,?,?::uuid,?::jsonb,jsonb_build_object('request',?::jsonb,'result',?::jsonb),?)
 """)
        .params(
            tenant,
            actor,
            action,
            key,
            effect.id,
            correlation,
            encode(effect.before),
            body,
            encode(effect.after),
            reason)
        .update();
    return new Receipt(effect.id);
  }
}
