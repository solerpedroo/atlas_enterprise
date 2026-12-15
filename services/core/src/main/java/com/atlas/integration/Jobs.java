package com.atlas.integration;

import static org.springframework.http.HttpStatus.*;

import com.atlas.identity.Access;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;
import org.slf4j.MDC;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/jobs")
class Jobs {
  private final JdbcClient db;
  private final Access access;

  Jobs(JdbcClient db, Access access) {
    this.db = db;
    this.access = access;
  }

  record Smoke(
      @NotNull @Size(min = 1, max = 100) List<@NotNull @Min(1) @Max(1000000000) Integer> massesG) {}

  record Job(
      UUID id,
      String state,
      Instant createdAt,
      String algorithm,
      String inputHash,
      Long totalG,
      Long durationMs,
      String failure) {}

  static final String SELECT =
      "select id,state,created_at,algorithm,input_hash,total_g,duration_ms,failure from job where tenant_id=?";

  @GetMapping
  List<Job> recent(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, false);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(SELECT + " order by created_at desc,id limit 20 offset ?")
        .params(tenant, page * 20)
        .query(Job.class)
        .list();
  }

  @GetMapping("/{id}")
  Job get(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id) {
    access.require(jwt, tenant, false);
    return db.sql(SELECT + " and id=?")
        .params(tenant, id)
        .query(Job.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @PostMapping("/smoke")
  @Transactional
  @ResponseStatus(ACCEPTED)
  Job submit(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody Smoke request)
      throws NoSuchAlgorithmException {
    access.require(jwt, tenant, true);
    var csv = request.massesG.stream().map(String::valueOf).collect(Collectors.joining(","));
    var hash =
        HexFormat.of()
            .formatHex(
                MessageDigest.getInstance("SHA-256").digest(csv.getBytes(StandardCharsets.UTF_8)));
    db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
        .param(tenant.toString())
        .query((r, n) -> true)
        .single();
    var existing =
        db.sql(SELECT + " and command_key=?").params(tenant, key).query(Job.class).optional();
    if (existing.isPresent()) {
      if (!existing.get().inputHash.equals(hash)) throw new ResponseStatusException(CONFLICT);
      return existing.get();
    }
    if (db.sql("select count(*) from job where tenant_id=? and state='QUEUED'")
            .param(tenant)
            .query(Long.class)
            .single()
        >= 10) throw new ResponseStatusException(TOO_MANY_REQUESTS);
    UUID id = UUID.randomUUID();
    db.sql(
            "insert into job(id,tenant_id,actor,command_key,input_hash,masses) values(?,?,?,?,?,string_to_array(?,',')::integer[])")
        .params(id, tenant, UUID.fromString(jwt.getSubject()), key, hash, csv)
        .update();
    db.sql("insert into outbox(event_id,tenant_id,job_id,correlation_id) values(?,?,?,?)")
        .params(UUID.randomUUID(), tenant, id, UUID.fromString(MDC.get("correlationId")))
        .update();
    return get(jwt, tenant, id);
  }
}
