package com.atlas.manufacturing;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.Access;
import com.atlas.identity.SiteAccess;
import com.atlas.manufacturing.MaterialRuns.*;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalDate;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/manufacturing/runs/{runId}/needs")
class MaterialNeeds {
  private final JdbcClient db;
  private final ObjectMapper json;
  private final Journal journal;
  private final Access access;
  private final SiteAccess sites;

  MaterialNeeds(
      JdbcClient db, ObjectMapper json, Journal journal, Access access, SiteAccess sites) {
    this.db = db;
    this.json = json;
    this.journal = journal;
    this.access = access;
    this.sites = sites;
  }

  record ReleaseNeed(
      @NotNull @Pattern(regexp = "[A-Z0-9_-]{1,40}") String sku,
      @NotNull @Min(0) @Max(365) Integer day,
      @NotBlank @Size(max = 200) String reason) {}

  record PublishedNeed(UUID id, String sku, LocalDate dueOn, long quantity) {}

  record Source(String snapshot, String result, boolean fresh) {}

  private UUID authorize(Jwt jwt, UUID tenant, UUID run) {
    if (!Set.of("ADMIN", "PLANNER").contains(access.require(jwt, tenant, false).role()))
      throw new ResponseStatusException(FORBIDDEN);
    var site =
        db.sql("select site_id from material_run where tenant_id=? and id=? and actor=?")
            .params(tenant, run, UUID.fromString(jwt.getSubject()))
            .query(UUID.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    return sites.require(jwt, tenant, site, false);
  }

  @GetMapping
  List<PublishedNeed> releasedNeeds(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID runId) {
    authorize(jwt, tenant, runId);
    return db.sql(
            """
     select n.id,p.sku,n.due_on,n.quantity from material_need n join product p on p.tenant_id=n.tenant_id and p.id=n.product_id
     where n.tenant_id=? and n.run_id=? order by n.due_on,p.sku
     """)
        .params(tenant, runId)
        .query(PublishedNeed.class)
        .list();
  }

  @PostMapping
  Journal.Receipt releaseNeed(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID runId,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody ReleaseNeed r) {
    UUID actor = authorize(jwt, tenant, runId);
    return journal.run(
        tenant,
        actor,
        key,
        "MaterialNeedReleased",
        r.reason,
        List.of(runId, r),
        () -> release(tenant, runId, actor, key, r));
  }

  private Journal.Change release(UUID tenant, UUID run, UUID actor, UUID key, ReleaseNeed r) {
    db.sql("select set_config('statement_timeout','5s',true)").query(String.class).single();
    var source =
        db.sql(
                """
     select o.payload->>'snapshot' snapshot,r.result::text result,
      (material_snapshot(r.tenant_id,r.site_id,r.product_id,r.horizon,r.actor)::text is not distinct from o.payload->>'snapshot') fresh
     from material_run r join domain_outbox o on o.tenant_id=r.tenant_id and o.event_id=r.request_event
     where r.tenant_id=? and r.id=? and r.actor=? and r.state='SUCCEEDED' and r.result->>'status'='CALCULATED'
     """)
            .params(tenant, run, actor)
            .query(Source.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(CONFLICT));
    if (!source.fresh) throw new ResponseStatusException(CONFLICT, "Cálculo desatualizado.");
    MaterialBalance.Snapshot input;
    Calculation result;
    try {
      input = json.readValue(source.snapshot, MaterialBalance.Snapshot.class);
      result = json.readValue(source.result, Calculation.class);
      MaterialDelivery.validate(result, input.horizon());
      MaterialBalance.verify(input, result);
    } catch (JsonProcessingException | IllegalArgumentException | ArithmeticException e) {
      throw new ResponseStatusException(
          CONFLICT, "Resultado incompatível com os dados congelados.");
    }
    var row =
        result.periods().stream()
            .filter(
                x ->
                    x.sku().equals(r.sku)
                        && x.day() == r.day
                        && x.kind().equals("BUY")
                        && x.planned() > 0
                        && x.planned() <= 1000000)
            .findFirst()
            .orElseThrow(() -> new ResponseStatusException(UNPROCESSABLE_ENTITY));
    var item = input.items().stream().filter(x -> x.sku().equals(r.sku)).findFirst().orElseThrow();
    var due = input.start().plusDays(row.day());
    var id =
        db.sql(
                """
     insert into material_need(tenant_id,run_id,product_id,due_on,quantity) values(?,?,?,?,?) returning id
     """)
            .params(tenant, run, item.productId(), due, row.planned())
            .query(UUID.class)
            .single();
    db.sql(
            """
    insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
    select n.tenant_id,n.id,1,'MaterialNeedReleased',current_setting('atlas.correlation_id')::uuid,?,
      jsonb_build_object('runId',n.run_id,'siteId',r.site_id,'productId',n.product_id,'quantity',n.quantity,'dueOn',n.due_on)
    from material_need n join material_run r on r.tenant_id=n.tenant_id and r.id=n.run_id where n.tenant_id=? and n.id=?
    """)
        .params(key, tenant, id)
        .update();
    return new Journal.Change(id, null, new PublishedNeed(id, r.sku, due, row.planned()));
  }
}
