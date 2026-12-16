package com.atlas.inventory;

import static org.springframework.http.HttpStatus.*;

import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Service
@Transactional(propagation = Propagation.MANDATORY)
public class PickStock {
  private final Ledger ledger;
  private final JdbcClient db;

  PickStock(Ledger ledger, JdbcClient db) {
    this.ledger = ledger;
    this.db = db;
  }

  public record Staged(UUID transfer, UUID stock) {}

  public record Load(UUID source, UUID reservation, long quantity, long stockVersion) {}

  public void lock(UUID tenant, UUID site, List<UUID> reservations) {
    var ids = new TreeSet<>(reservations);
    var held =
        db.sql(
                "select id from reservation where tenant_id=:tenant and site_id=:site and id in (:ids) and released_at is null and expires_at>clock_timestamp() order by id for update")
            .param("tenant", tenant)
            .param("site", site)
            .param("ids", ids)
            .query(UUID.class)
            .list();
    if (held.size() != ids.size()) throw new ResponseStatusException(CONFLICT);
  }

  private Ledger.Position check(UUID tenant, UUID site, Load load) {
    var s = ledger.lock(tenant, site, load.source);
    if (s.version() != load.stockVersion
        || s.reserved() < load.quantity
        || !ledger.fresh(tenant, load.source)) throw new ResponseStatusException(CONFLICT);
    return s;
  }

  public Staged stage(UUID tenant, UUID site, Load load, UUID destination, String reason) {
    var s = check(tenant, site, load);
    ledger.move(tenant, s.id(), load.reservation, "RELEASE", 0, -load.quantity, 0, reason);
    UUID transfer =
        ledger.send(tenant, site, s.id(), destination, load.quantity, s.version() + 1, reason).id();
    ledger.arrive(tenant, site, transfer, load.quantity, reason);
    UUID target =
        db.sql(
                "select stock_id from stock_movement where tenant_id=? and reference=? and kind='TRANSFER_IN'")
            .params(tenant, transfer)
            .query(UUID.class)
            .single();
    ledger.move(tenant, target, load.reservation, "RESERVE", 0, load.quantity, 0, reason);
    return new Staged(transfer, target);
  }

  public UUID report(
      UUID tenant, UUID site, Load load, long found, long counted, UUID actor, String reason) {
    var s = check(tenant, site, load);
    if (counted != s.physical() - (load.quantity - found))
      throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    return db.sql(
            """
 insert into count_session(tenant_id,id,stock_id,opened_by,expected,stock_version,counted,reason,state)
 values(?,gen_random_uuid(),?,?,?,?,?,?,'COUNTED') returning id
 """)
        .params(tenant, s.id(), actor, s.physical(), s.version(), counted, reason)
        .query(UUID.class)
        .single();
  }
}
