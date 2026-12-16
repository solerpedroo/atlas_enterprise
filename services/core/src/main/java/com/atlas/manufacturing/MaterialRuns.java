package com.atlas.manufacturing;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.Access;
import com.atlas.identity.SiteAccess;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/manufacturing/runs")
class MaterialRuns {
  private final JdbcClient db;
  private final Access access;
  private final SiteAccess sites;
  private final Journal journal;
  private final ObjectMapper mapper;

  MaterialRuns(
      JdbcClient db, Access access, SiteAccess sites, Journal journal, ObjectMapper mapper) {
    this.db = db;
    this.access = access;
    this.sites = sites;
    this.journal = journal;
    this.mapper = mapper;
  }

  record MaterialCommand(
      @NotNull UUID siteId,
      @NotNull UUID productId,
      @Min(1) @Max(366) int horizon,
      @NotBlank @Size(max = 200) String reason) {}

  record MaterialJob(
      UUID id,
      String state,
      String inputHash,
      UUID siteId,
      UUID productId,
      LocalDate startDay,
      int horizon,
      Instant createdAt,
      Instant finishedAt,
      String failure) {}

  record MaterialPeriod(
      String sku,
      int day,
      long opening,
      long expired,
      long scheduled,
      long gross,
      long net,
      long planned,
      long closing,
      long unmet,
      String kind,
      Integer releaseDay,
      UUID bomId,
      long starts,
      String warning) {}

  record Calculation(
      String algorithmId,
      int version,
      String inputHash,
      String status,
      String reason,
      long durationMs,
      List<MaterialPeriod> periods) {}

  record MaterialDetail(MaterialJob job, Calculation calculation) {}

  private static final String SELECT =
      """
   select r.id,r.state,r.input_hash,r.site_id,r.product_id,r.horizon,r.created_at,r.finished_at,r.failure,
   ((o.payload->>'snapshot')::jsonb->>'start')::date start_day
   from material_run r join domain_outbox o on o.tenant_id=r.tenant_id and o.event_id=r.request_event
   where r.tenant_id=? and r.actor=?
   """;

  private UUID authorize(Jwt jwt, UUID tenant) {
    if (!Set.of("ADMIN", "PLANNER").contains(access.require(jwt, tenant, false).role()))
      throw new ResponseStatusException(FORBIDDEN);
    return UUID.fromString(jwt.getSubject());
  }

  @PostMapping
  @ResponseStatus(ACCEPTED)
  MaterialJob submitMaterials(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody MaterialCommand command) {
    var actor = authorize(jwt, tenant);
    sites.require(jwt, tenant, command.siteId, false);
    var receipt =
        journal.run(
            tenant,
            actor,
            key,
            "MaterialRequested",
            command.reason,
            command,
            () -> queue(tenant, actor, key, command));
    return job(tenant, actor, receipt.id());
  }

  private Journal.Change queue(UUID tenant, UUID actor, UUID key, MaterialCommand command) {
    db.sql("select set_config('statement_timeout','5s',true)").query(String.class).single();
    db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
        .param("material-run:" + tenant)
        .query((rs, i) -> true)
        .single();
    if (db.sql("select count(*) from material_run where tenant_id=? and state='QUEUED'")
            .param(tenant)
            .query(Integer.class)
            .single()
        >= 10) throw new ResponseStatusException(TOO_MANY_REQUESTS);
    if (!db.sql(
            """
    select exists(select from site s join product p using(tenant_id)
     where s.tenant_id=? and s.id=? and p.id=? and s.active and p.active and s.kind='FACTORY')
    """)
        .params(tenant, command.siteId, command.productId)
        .query(Boolean.class)
        .single()) throw new ResponseStatusException(NOT_FOUND);
    String input =
        db.sql("select material_snapshot(?,?,?,?,?)::text")
            .params(tenant, command.siteId, command.productId, command.horizon, actor)
            .query(String.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(UNPROCESSABLE_ENTITY));
    var bytes = input.getBytes(StandardCharsets.UTF_8);
    if (bytes.length > 1048576) throw new ResponseStatusException(PAYLOAD_TOO_LARGE);
    String digest;
    try {
      digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
    UUID id = UUID.randomUUID();
    UUID event =
        db.sql(
                """
     insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
     values(?,?,1,'MaterialRequested',current_setting('atlas.correlation_id')::uuid,?,
       jsonb_build_object('inputHash',?::text,'snapshot',?::text)) returning event_id
     """)
            .params(tenant, id, key, digest, input)
            .query(UUID.class)
            .single();
    db.sql(
            """
    insert into material_run(tenant_id,id,site_id,product_id,actor,request_event,input_hash,horizon)
    values(?,?,?,?,?,?,?,?)
    """)
        .params(
            tenant, id, command.siteId, command.productId, actor, event, digest, command.horizon)
        .update();
    return new Journal.Change(id, null, job(tenant, actor, id));
  }

  private MaterialJob job(UUID tenant, UUID actor, UUID id) {
    return db.sql(SELECT + " and r.id=?")
        .params(tenant, actor, id)
        .query(MaterialJob.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @GetMapping
  List<MaterialJob> recentRuns(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam UUID productId,
      @RequestParam(defaultValue = "0") int page) {
    var actor = authorize(jwt, tenant);
    sites.require(jwt, tenant, siteId, false);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(
            SELECT
                + " and r.site_id=? and r.product_id=? order by r.created_at desc,r.id limit 20 offset ?")
        .params(tenant, actor, siteId, productId, page * 20)
        .query(MaterialJob.class)
        .list();
  }

  @GetMapping("/{id}")
  MaterialDetail materialDetail(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id)
      throws JsonProcessingException {
    var actor = authorize(jwt, tenant);
    var rec = job(tenant, actor, id);
    sites.require(jwt, tenant, rec.siteId, false);
    var calculation =
        rec.state.equals("QUEUED")
            ? null
            : db.sql("select result::text from material_run where tenant_id=? and id=? and actor=?")
                .params(tenant, id, actor)
                .query(String.class)
                .optional()
                .orElse(null);
    return new MaterialDetail(
        rec, calculation == null ? null : mapper.readValue(calculation, Calculation.class));
  }
}
