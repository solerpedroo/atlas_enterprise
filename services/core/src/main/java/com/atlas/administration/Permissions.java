package com.atlas.administration;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.audit.Journal.*;
import com.atlas.identity.Access;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/permissions")
class Permissions {
  private final JdbcClient db;
  private final Access access;
  private final Journal journal;

  Permissions(JdbcClient db, Access access, Journal journal) {
    this.db = db;
    this.access = access;
    this.journal = journal;
  }

  record Account(
      UUID subject,
      String displayName,
      String role,
      boolean enabled,
      long version,
      List<UUID> sites) {}

  record Delegation(
      @Positive long version,
      @NotNull @Pattern(regexp = "AUDITOR|WAREHOUSE") String role,
      @NotNull Boolean enabled,
      @NotNull @Size(max = 500) List<@NotNull UUID> sites,
      @NotBlank @Size(max = 200) String reason) {}

  private List<Account> accounts(UUID tenant, UUID actor, UUID target, int offset) {
    return db.sql(
            """
 select m.subject,coalesce(m.display_name,m.subject::text),m.role,m.enabled,m.version,
 array(select g.site_id from site_grant g where g.tenant_id=m.tenant_id and g.subject=m.subject order by g.site_id)
 from membership m where m.tenant_id=? and m.role in ('AUDITOR','WAREHOUSE') and m.subject=coalesce(?::uuid,m.subject)
 and not exists(select from site_grant g where g.tenant_id=m.tenant_id and g.subject=m.subject
 and not exists(select from site_grant own where own.tenant_id=m.tenant_id and own.subject=? and own.site_id=g.site_id))
 order by m.display_name,m.subject limit 50 offset ?
 """)
        .params(tenant, target, actor, offset)
        .query(
            (r, i) ->
                new Account(
                    r.getObject(1, UUID.class),
                    r.getString(2),
                    r.getString(3),
                    r.getBoolean(4),
                    r.getLong(5),
                    List.of((UUID[]) r.getArray(6).getArray())))
        .list();
  }

  @GetMapping
  List<Account> list(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, true);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return accounts(tenant, UUID.fromString(jwt.getSubject()), null, page * 50);
  }

  @PostMapping("/{subject}")
  Receipt assign(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID subject,
      @Valid @RequestBody Delegation r) {
    access.require(jwt, tenant, true);
    var actor = UUID.fromString(jwt.getSubject());
    if (actor.equals(subject)) throw new ResponseStatusException(FORBIDDEN);
    if (new HashSet<>(r.sites).size() != r.sites.size())
      throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    return journal.run(
        tenant,
        actor,
        key,
        "PermissionsChanged",
        r.reason,
        List.of(subject, r),
        () -> {
          db.sql(
                  "select subject from membership where tenant_id=? and subject=? and role in ('AUDITOR','WAREHOUSE') for update")
              .params(tenant, subject)
              .query(UUID.class)
              .optional()
              .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          var current =
              accounts(tenant, actor, subject, 0).stream()
                  .findFirst()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if (current.version != r.version) throw new ResponseStatusException(CONFLICT);
          var allowed =
              new HashSet<>(
                  db.sql("select site_id from site_grant where tenant_id=? and subject=?")
                      .params(tenant, actor)
                      .query(UUID.class)
                      .list());
          if (!allowed.containsAll(r.sites)) throw new ResponseStatusException(FORBIDDEN);
          db.sql(
                  "update membership set role=?,enabled=?,version=version+1 where tenant_id=? and subject=?")
              .params(r.role, r.enabled, tenant, subject)
              .update();
          db.sql("delete from site_grant where tenant_id=? and subject=?")
              .params(tenant, subject)
              .update();
          if (!r.sites.isEmpty())
            db.sql(
                    "insert into site_grant(tenant_id,subject,site_id) select ?,?,unnest(string_to_array(?,',')::uuid[])")
                .params(
                    tenant,
                    subject,
                    String.join(",", r.sites.stream().map(UUID::toString).toList()))
                .update();
          return new Change(
              subject,
              current,
              new Account(subject, current.displayName, r.role, r.enabled, r.version + 1, r.sites));
        });
  }
}
