package com.atlas.identity;

import static org.springframework.http.HttpStatus.*;

import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class SiteAccess {
  private final JdbcClient db;
  private final Access access;

  public SiteAccess(JdbcClient db, Access access) {
    this.db = db;
    this.access = access;
  }

  public UUID require(Jwt jwt, UUID tenant, UUID site, boolean write) {
    var membership = access.require(jwt, tenant, false);
    if (write && !java.util.Set.of("ADMIN", "WAREHOUSE").contains(membership.role()))
      throw new ResponseStatusException(FORBIDDEN);
    var actor = UUID.fromString(jwt.getSubject());
    boolean active =
        db.sql(
                "select active from site s join site_grant g on s.tenant_id=g.tenant_id and s.id=g.site_id where s.tenant_id=? and s.id=? and subject=?")
            .params(tenant, site, actor)
            .query(Boolean.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    if (write && !active) throw new ResponseStatusException(CONFLICT);
    return actor;
  }
}
