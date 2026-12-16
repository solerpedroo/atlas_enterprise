package com.atlas.transport;

import static org.springframework.http.HttpStatus.FORBIDDEN;

import com.atlas.identity.Access;
import com.atlas.identity.SiteAccess;
import java.util.Set;
import java.util.UUID;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
record TransportAccess(Access access, SiteAccess sites) {
  UUID require(Jwt jwt, UUID tenant, UUID site, boolean write) {
    String role = access.require(jwt, tenant, false).role();
    if (!Set.of("ADMIN", "TRANSPORT").contains(role)
        && (write || !Set.of("AUDITOR", "PLANNER").contains(role)))
      throw new ResponseStatusException(FORBIDDEN);
    return sites.require(jwt, tenant, site, false);
  }
}
