package com.atlas.storage;

import static org.springframework.http.HttpStatus.*;

import com.atlas.identity.Access;
import java.security.*;
import java.time.Instant;
import java.util.*;
import org.springframework.http.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/files")
public class Exports {
  private final Access access;
  private final JdbcClient db;
  private final ObjectsStore storage;

  public Exports(Access access, JdbcClient db, ObjectsStore storage) {
    this.access = access;
    this.db = db;
    this.storage = storage;
  }

  public record Snapshot(
      UUID id, String sha256, int byteCount, int page, Instant createdAt, Instant expiresAt) {}

  private String checksum(byte[] bytes) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public Snapshot store(UUID tenant, UUID actor, int page, byte[] csv) {
    UUID id = UUID.randomUUID();
    var result =
        db.sql(
                """
 insert into export_file(tenant_id,id,actor,sha256,byte_count,page) values(?,?,?,?,?,?)
 returning id,sha256,byte_count,page,created_at,expires_at
 """)
            .params(tenant, id, actor, checksum(csv), csv.length, page)
            .query(Snapshot.class)
            .single();
    storage.put(tenant, id, csv);
    return result;
  }

  private static final String VISIBLE =
      """
 select id,sha256,byte_count,page,created_at,expires_at from export_file
 where tenant_id=? and actor=? and expires_at>now() and purged_at is null
 """;

  @GetMapping
  List<Snapshot> files(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, true);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(VISIBLE + " order by created_at desc,id limit 50 offset ?")
        .params(tenant, UUID.fromString(jwt.getSubject()), page * 50)
        .query(Snapshot.class)
        .list();
  }

  @GetMapping(value = "/{id}", produces = "text/csv")
  @Transactional
  public ResponseEntity<byte[]> download(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id) {
    access.require(jwt, tenant, true);
    var file =
        db.sql(VISIBLE + " and id=? for share")
            .params(tenant, UUID.fromString(jwt.getSubject()), id)
            .query(Snapshot.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    byte[] bytes = storage.get(tenant, id, file.byteCount);
    if (!file.sha256.equals(checksum(bytes)))
      throw new ResponseStatusException(SERVICE_UNAVAILABLE);
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .header("Content-Disposition", "attachment; filename=produtos-" + id + ".csv")
        .header("X-Checksum-SHA256", file.sha256)
        .body(bytes);
  }

  record Expired(UUID tenantId, UUID id) {}

  @Scheduled(fixedDelay = 60000)
  @Transactional
  public void purge() {
    var expired =
        db.sql(
                "select tenant_id,id from export_file where expires_at<=now() and purged_at is null order by expires_at limit 50 for update skip locked")
            .query(Expired.class)
            .list();
    for (var file : expired) {
      storage.remove(file.tenantId, file.id);
      db.sql("update export_file set purged_at=now() where tenant_id=? and id=?")
          .params(file.tenantId, file.id)
          .update();
    }
  }
}
