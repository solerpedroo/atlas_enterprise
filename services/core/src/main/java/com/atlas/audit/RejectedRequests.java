package com.atlas.audit;

import jakarta.servlet.http.*;
import java.util.*;
import org.slf4j.*;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.servlet.*;
import org.springframework.web.servlet.config.annotation.*;

@Configuration
class RejectedRequests implements WebMvcConfigurer, HandlerInterceptor {
  private static final Logger log = LoggerFactory.getLogger(RejectedRequests.class);
  private final JdbcClient db;

  RejectedRequests(JdbcClient db) {
    this.db = db;
  }

  @Override
  public void addInterceptors(InterceptorRegistry registry) {
    registry.addInterceptor(this).addPathPatterns("/api/v1/**");
  }

  @Override
  public void afterCompletion(
      HttpServletRequest request, HttpServletResponse response, Object handler, Exception failure) {
    int status = response.getStatus();
    if (status < 400
        || status >= 500
        || !(request.getUserPrincipal() instanceof JwtAuthenticationToken token)) return;
    var correlation = response.getHeader("X-Correlation-ID");
    String route =
        Objects.toString(
            request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE), "unknown");
    try {
      var tenant = UUID.fromString(Objects.toString(request.getHeader("X-Tenant-ID"), ""));
      var actor = UUID.fromString(token.getToken().getSubject());
      UUID key = UUID.fromString(correlation);
      int recorded =
          db.sql(
                  """
  insert into audit_entry(tenant_id,actor,action,command_key,resource,correlation_id,after_data,reason)
  select tenant_id,subject,'RequestRejected',?,?,?,jsonb_build_object('route',?::text,'method',?::text,'status',?::int),?
  from membership where tenant_id=? and subject=? on conflict do nothing
 """)
              .params(
                  key,
                  key,
                  key,
                  route,
                  request.getMethod(),
                  status,
                  "HTTP " + status,
                  tenant,
                  actor)
              .update();
      if (recorded == 1) return;
    } catch (IllegalArgumentException ignored) {
      // An invalid selector cannot designate an organization to receive an audit record.
    }
    log.warn(
        "rejected request without scoped record status={} route={} correlationId={}",
        status,
        route,
        correlation);
  }
}
