package com.atlas.port;

import static org.springframework.http.HttpStatus.*;

import com.atlas.identity.Access;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
record PortAccess(Access access, JdbcClient db) {
  UUID actor(Jwt jwt, UUID tenant, boolean write) {
    String role = access.context(jwt, tenant).role();
    if (!Set.of("ADMIN", "PORT_OPERATOR").contains(role)
        && (write || !Set.of("AUDITOR", "PLANNER").contains(role)))
      throw new ResponseStatusException(FORBIDDEN);
    return UUID.fromString(jwt.getSubject());
  }

  UUID require(Jwt jwt, UUID tenant, UUID site, boolean write) {
    UUID actor = actor(jwt, tenant, write);
    boolean active =
        db.sql(
                """
 select s.active from site s join site_grant g on g.tenant_id=s.tenant_id and g.site_id=s.id
 where s.tenant_id=? and s.id=? and g.subject=? and s.kind='TERMINAL'
 """)
            .params(tenant, site, actor)
            .query(Boolean.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    if (write && !active) throw new ResponseStatusException(CONFLICT);
    return actor;
  }

  void lockTerminal(UUID tenant, UUID site) {
    if (!db.sql("select active and kind='TERMINAL' from site where tenant_id=? and id=? for share")
        .params(tenant, site)
        .query(Boolean.class)
        .single()) throw new ResponseStatusException(CONFLICT);
  }
}
