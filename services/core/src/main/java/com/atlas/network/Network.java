package com.atlas.network;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.audit.Journal.*;
import com.atlas.identity.Access;
import com.atlas.identity.SiteAccess;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class Network {
  private final JdbcClient db;
  private final Journal journal;
  private final Access access;
  private final SiteAccess scope;

  Network(JdbcClient db, Journal journal, Access access, SiteAccess scope) {
    this.db = db;
    this.journal = journal;
    this.access = access;
    this.scope = scope;
  }

  record Partner(UUID id, UUID siteId, String name, String code, boolean active) {}

  record Schedule(
      @Positive long version,
      @NotBlank @Size(max = 120) String name,
      @NotNull @Min(-180) @Max(180) Double longitude,
      @NotNull @Min(-90) @Max(90) Double latitude,
      @NotBlank String zone,
      @Positive int capacityKg,
      @NotNull @Pattern(regexp = "[1-7]{1,7}") String weekdays,
      @NotNull LocalTime opens,
      @NotNull LocalTime closes,
      boolean active,
      @NotBlank @Size(max = 200) String reason) {}

  record Lane(
      UUID id,
      UUID source,
      UUID destination,
      String mode,
      int durationS,
      int capacityKg,
      long costCents,
      boolean active,
      long version,
      boolean eligible) {}

  record Link(
      @NotNull UUID source,
      @NotNull UUID destination,
      @NotNull @Pattern(regexp = "ROAD|SEA") String mode,
      @Positive int durationS,
      @Positive int capacityKg,
      @PositiveOrZero long costCents) {}

  record Update(
      @Positive long version,
      @Positive int durationS,
      @Positive int capacityKg,
      @PositiveOrZero long costCents,
      boolean active,
      @NotBlank @Size(max = 200) String reason) {}

  private int offset(int page) {
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return page * 50;
  }

  @GetMapping("/{type:suppliers|customers}")
  List<Partner> partners(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable String type,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, false);
    return db.sql(
            """
 select p.id,p.site_id,s.name,s.code,s.active from partner p join site s on s.tenant_id=p.tenant_id and s.id=p.site_id
 join site_grant g on s.id=g.site_id and g.tenant_id=s.tenant_id
 where s.tenant_id=? and g.subject=? and p.kind=? order by s.code limit 50 offset ?
 """)
        .params(
            tenant,
            UUID.fromString(jwt.getSubject()),
            type.equals("customers") ? "CUSTOMER" : "SUPPLIER",
            offset(page))
        .query(Partner.class)
        .list();
  }

  @PostMapping("/sites/{id}/configure")
  Receipt configure(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody Schedule r) {
    access.require(jwt, tenant, true);
    var actor = scope.require(jwt, tenant, id, false);
    if (!r.opens.isBefore(r.closes)
        || !ZoneId.getAvailableZoneIds().contains(r.zone)
        || r.weekdays.chars().distinct().count() != r.weekdays.length())
      throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    return journal.run(
        tenant,
        actor,
        key,
        "SiteConfigured",
        r.reason,
        List.of(id, r),
        () -> {
          var previous =
              db.sql(
                      "select to_jsonb(s)-'coordinates'||jsonb_build_object('longitude',st_x(coordinates),'latitude',st_y(coordinates)) as data from site s where tenant_id=? and id=? for update")
                  .params(tenant, id)
                  .query(String.class)
                  .single();
          if (!r.active
              && db.sql(
                      """
 select exists(select 1 from stock where tenant_id=? and site_id=? and physical>0)
 or exists(select 1 from transfer t join location l on l.tenant_id=t.tenant_id and t.destination=l.id
 where t.tenant_id=? and l.site_id=? and t.quantity>t.arrived)
 """)
                  .params(tenant, id, tenant, id)
                  .query(Boolean.class)
                  .single()) throw new ResponseStatusException(CONFLICT);
          int changed =
              db.sql(
                      """
 update site set name=?,coordinates=st_setsrid(st_makepoint(?,?),4326),zone=?,capacity_kg=?,weekdays=?,opens=?,closes=?,active=?,version=version+1
 where tenant_id=? and id=? and version=?
 """)
                  .params(
                      r.name,
                      r.longitude,
                      r.latitude,
                      r.zone,
                      r.capacityKg,
                      r.weekdays,
                      r.opens,
                      r.closes,
                      r.active,
                      tenant,
                      id,
                      r.version)
                  .update();
          if (changed != 1) throw new ResponseStatusException(CONFLICT);
          return new Change(id, previous, r);
        });
  }

  @GetMapping("/lanes")
  List<Lane> lanes(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, false);
    var subject = UUID.fromString(jwt.getSubject());
    return db.sql(
            """
 select l.*,l.active and src.active and dst.active eligible from lane l
 join site src on src.id=l.source and src.tenant_id=l.tenant_id
 join site dst on dst.id=l.destination and dst.tenant_id=l.tenant_id
 join site_grant a on a.tenant_id=l.tenant_id and a.site_id=l.source and a.subject=?
 join site_grant b on b.tenant_id=l.tenant_id and b.site_id=l.destination and b.subject=?
 where l.tenant_id=? order by src.code,dst.code,l.mode limit 50 offset ?
 """)
        .params(subject, subject, tenant, offset(page))
        .query(Lane.class)
        .list();
  }

  @PostMapping("/lanes")
  Receipt link(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody Link r) {
    access.require(jwt, tenant, true);
    var actor = scope.require(jwt, tenant, r.source, true);
    scope.require(jwt, tenant, r.destination, true);
    if (r.source.equals(r.destination)) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    return journal.run(
        tenant,
        actor,
        key,
        "LaneCreated",
        "Cadastro de ligação",
        r,
        () -> {
          var sites =
              db.sql(
                      "select kind from site where tenant_id=? and id in (?,?) and active order by id for share")
                  .params(tenant, r.source, r.destination)
                  .query(String.class)
                  .list();
          if (sites.size() != 2
              || r.mode.equals("SEA") && sites.stream().anyMatch(k -> !k.equals("TERMINAL")))
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          var id = UUID.randomUUID();
          db.sql(
                  "insert into lane(tenant_id,id,source,destination,mode,duration_s,capacity_kg,cost_cents) values(?,?,?,?,?,?,?,?)")
              .params(
                  tenant,
                  id,
                  r.source,
                  r.destination,
                  r.mode,
                  r.durationS,
                  r.capacityKg,
                  r.costCents)
              .update();
          return new Change(id, null, r);
        });
  }

  @PostMapping("/lanes/{id}/configure")
  Receipt update(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody Update r) {
    access.require(jwt, tenant, true);
    var previous =
        db.sql("select l.*,active eligible from lane l where tenant_id=? and id=?")
            .params(tenant, id)
            .query(Lane.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    var actor = scope.require(jwt, tenant, previous.source, false);
    scope.require(jwt, tenant, previous.destination, false);
    return journal.run(
        tenant,
        actor,
        key,
        "LaneConfigured",
        r.reason,
        List.of(id, r),
        () -> {
          if (db.sql(
                      "update lane set duration_s=?,capacity_kg=?,cost_cents=?,active=?,version=version+1 where tenant_id=? and id=? and version=?")
                  .params(r.durationS, r.capacityKg, r.costCents, r.active, tenant, id, r.version)
                  .update()
              != 1) throw new ResponseStatusException(CONFLICT);
          return new Change(id, previous, r);
        });
  }
}
