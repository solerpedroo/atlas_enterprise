package com.atlas.transport;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/transport/trips/{id}/failure")
class TripFailures {
  private final JdbcClient db;
  private final TransportAccess access;
  private final Journal journal;

  TripFailures(JdbcClient db, TransportAccess access, Journal journal) {
    this.db = db;
    this.access = access;
    this.journal = journal;
  }

  record ActiveRoad(String source, String target) {}

  @GetMapping("/roads")
  @Transactional(readOnly = true, timeout = 8)
  List<ActiveRoad> activeRoads(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @PathVariable UUID id) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            """
      select source,target from disruption_edge where tenant_id=? and site_id=? and trip_id=? order by position
      """)
        .params(tenant, siteId, id)
        .query(ActiveRoad.class)
        .list();
  }

  @com.fasterxml.jackson.annotation.JsonInclude(
      com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
  record FailTrip(
      UUID reportId,
      @Size(max = 100) String blockedFrom,
      @Size(max = 100) String blockedTo,
      @NotNull UUID siteId,
      @Positive int version,
      @NotNull @Size(max = 64) List<@NotNull @Min(1) @Max(128) Integer> skipped,
      @NotEmpty @Size(max = 200) List<@NotNull UUID> retained,
      @NotBlank @Size(max = 200) String reason) {}

  @PostMapping
  @Transactional(timeout = 10)
  Journal.Receipt failTrip(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody FailTrip c) {
    var actor = access.require(jwt, tenant, c.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "TripFailed",
        c.reason,
        List.of(id, c),
        () -> {
          var version =
              db.sql(
                      "select version from transport_trip where tenant_id=? and site_id=? and id=? for update")
                  .params(tenant, c.siteId, id)
                  .query(Integer.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if (version != c.version) throw new ResponseStatusException(CONFLICT);
          String stops =
              c.skipped.stream().sorted().map(Object::toString).collect(Collectors.joining(","));
          String units =
              c.retained.stream().map(UUID::toString).sorted().collect(Collectors.joining(","));
          db.sql(
                  """
        insert into trip_failure(tenant_id,trip_id,actor,trip_version,reason,skipped,retained,cause_report,blocked_from,blocked_to)
        values(?,?,?,?,?,string_to_array(?,',')::integer[],string_to_array(?,',')::uuid[],?,?,?)
        """)
              .params(
                  tenant,
                  id,
                  actor,
                  version + 1,
                  c.reason.trim(),
                  stops,
                  units,
                  c.reportId,
                  c.blockedFrom,
                  c.blockedTo)
              .update();
          int skipped =
              db.sql(
                      "update trip_stop set state='SKIPPED' where tenant_id=? and trip_id=? and kind='DROPOFF' and state='PENDING'")
                  .params(tenant, id)
                  .update();
          if (skipped != c.skipped.size()) throw new ResponseStatusException(CONFLICT);
          db.sql(
                  "update transport_trip set state='FAILED',version=version+1 where tenant_id=? and id=?")
              .params(tenant, id)
              .update();
          db.sql(
                  """
        insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
        values(?,?,?,'TripFailed',current_setting('atlas.correlation_id')::uuid,?,
          jsonb_build_object('state','FAILED','siteId',?::uuid,'skipped',?::int,'retained',?::int))
        """)
              .params(tenant, id, version + 1, key, c.siteId, skipped, c.retained.size())
              .update();
          return new Journal.Change(
              id,
              Map.of("state", "IN_TRANSIT", "version", version),
              Map.of(
                  "state",
                  "FAILED",
                  "version",
                  version + 1,
                  "skipped",
                  skipped,
                  "retained",
                  c.retained.size()));
        });
  }
}
