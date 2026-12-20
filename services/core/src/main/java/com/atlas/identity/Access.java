package com.atlas.identity;

import static org.springframework.http.HttpStatus.*;

import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
public class Access {
  private final JdbcClient db;

  public Access(JdbcClient db) {
    this.db = db;
  }

  public record Membership(UUID tenantId, String name, String role, long version) {}

  @GetMapping("/api/v1/memberships")
  public List<Membership> memberships(@AuthenticationPrincipal Jwt jwt) {
    return db.sql(
            "select tenant_id,name,role,version from membership join organization on id=tenant_id where subject=? and enabled and role<>'SCHEDULER' order by name")
        .param(UUID.fromString(jwt.getSubject()))
        .query(Membership.class)
        .list();
  }

  public Membership require(Jwt jwt, UUID tenant, boolean admin) {
    var membership = context(jwt, tenant);
    if (Set.of("CUSTOMER", "DRIVER", "PORT_OPERATOR").contains(membership.role())
        || admin && !membership.role().equals("ADMIN"))
      throw new ResponseStatusException(FORBIDDEN);
    return membership;
  }

  public Membership context(Jwt jwt, UUID tenant) {
    return memberships(jwt).stream()
        .filter(m -> m.tenantId().equals(tenant))
        .findFirst()
        .orElseThrow(() -> new ResponseStatusException(FORBIDDEN));
  }
}
