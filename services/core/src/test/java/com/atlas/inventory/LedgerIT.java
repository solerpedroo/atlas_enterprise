package com.atlas.inventory;

import static org.junit.jupiter.api.Assertions.*;

import java.util.*;
import net.jqwik.api.*;
import net.jqwik.api.constraints.IntRange;
import net.jqwik.api.lifecycle.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.*;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

class LedgerIT {
  static final UUID tenant = UUID.fromString("20000000-0000-4000-8000-000000000001");
  static final com.atlas.OperationalDatabase database = new com.atlas.OperationalDatabase();
  static SingleConnectionDataSource source;
  static JdbcClient sql;
  static Ledger ledger;
  static TransactionTemplate tx;
  static UUID fab, dc, location, destination, product, stock;

  @BeforeContainer
  static void start() throws Exception {
    source = database.open("identity", "stock", "network");
    sql = JdbcClient.create(source);
    tx = new TransactionTemplate(new DataSourceTransactionManager(source));
    ledger = new Ledger(sql);
    fab = find("site", "code", "FAB-01");
    dc = find("site", "code", "CD-01");
    location = find("location", "site_id", fab);
    destination = find("location", "site_id", dc);
    product = find("product", "sku", "COMP-A");
    stock =
        sql.sql(
                "select s.id from stock s join inventory_lot l on s.tenant_id=l.tenant_id and s.lot_id=l.id where s.tenant_id=? and l.product_id=?")
            .params(tenant, product)
            .query(UUID.class)
            .single();
  }

  static UUID find(String table, String column, Object value) {
    return sql.sql("select id from " + table + " where tenant_id=? and " + column + "=?")
        .params(tenant, value)
        .query(UUID.class)
        .single();
  }

  @AfterContainer
  static void stop() {
    database.close();
  }

  @Property(tries = 75, seed = "42")
  void conservesUnits(
      @ForAll @IntRange(min = 2, max = 1000000) int amount,
      @ForAll @IntRange(min = 0, max = 100) int blockedPercent,
      @ForAll @IntRange(min = 1, max = 100) int percentage) {
    tx.executeWithoutResult(
        status -> {
          status.setRollbackOnly();
          long initial = 10L + amount;
          long blocked = (long) amount * blockedPercent / 100;
          ledger.move(
              tenant,
              stock,
              UUID.randomUUID(),
              "RECEIVE",
              amount,
              0,
              blocked,
              "Recebimento parcial");
          long eligible = initial - blocked;
          long demand = Math.max(1, eligible * percentage / 100);
          var reservation = ledger.reserve(tenant, fab, product, demand, 1);
          assertEquals(eligible - demand, ledger.lock(tenant, fab, stock).available());
          ledger.release(tenant, fab, reservation.id(), "Liberação");
          assertThrows(
              ResponseStatusException.class,
              () -> ledger.release(tenant, fab, reservation.id(), "Duplicada"));
          var ready = ledger.lock(tenant, fab, stock);
          assertEquals(eligible, ready.available());
          assertThrows(
              ResponseStatusException.class,
              () ->
                  ledger.send(
                      tenant, fab, stock, location, demand, ready.version(), "Mesmo local"));
          assertThrows(
              ResponseStatusException.class,
              () ->
                  ledger.send(
                      tenant,
                      fab,
                      stock,
                      destination,
                      demand,
                      ready.version() - 1,
                      "Versão antiga"));
          assertThrows(
              ResponseStatusException.class,
              () ->
                  ledger.send(
                      tenant, fab, stock, destination, eligible + 1, ready.version(), "Excesso"));
          var transfer =
              ledger.send(tenant, fab, stock, destination, demand, ready.version(), "Saída");
          check(initial, demand);
          long first = Math.max(1, demand / 2);
          ledger.arrive(tenant, dc, transfer.id(), first, "Parcial");
          check(initial, demand - first);
          assertThrows(
              ResponseStatusException.class,
              () -> ledger.arrive(tenant, dc, transfer.id(), demand, "Excesso"));
          if (demand > first) ledger.arrive(tenant, dc, transfer.id(), demand - first, "Final");
          check(initial, 0);
        });
    assertEquals(10, tx.execute(s -> ledger.lock(tenant, fab, stock)).physical());
  }

  static void check(long initial, long pending) {
    var physical =
        sql.sql(
                "select sum(physical) from stock s join inventory_lot l on s.tenant_id=l.tenant_id and s.lot_id=l.id where s.tenant_id=? and l.product_id=?")
            .params(tenant, product)
            .query(Long.class)
            .single();
    long transit =
        sql.sql("select sum(quantity-arrived) from transfer where tenant_id=?")
            .param(tenant)
            .query(Long.class)
            .single();
    assertEquals(pending, transit);
    assertEquals(initial, physical + transit);
    assertTrue(
        sql.sql(
                "select not exists(select from reconciliation where physical_gap<>0 or reserved_gap<>0 or blocked_gap<>0)")
            .query(Boolean.class)
            .single());
  }

  @Property(tries = 20, seed = "42")
  void rollsBackShortage(@ForAll @IntRange(min = 11, max = 10000) int request) {
    assertThrows(
        ResponseStatusException.class,
        () -> tx.execute(s -> ledger.reserve(tenant, fab, product, request, 5)));
    assertEquals(10, tx.execute(s -> ledger.lock(tenant, fab, stock)).available());
    assertEquals(
        0,
        sql.sql("select count(*) from stock_movement where kind='RESERVE'")
            .query(Integer.class)
            .single());
  }

  @Property(tries = 20, seed = "42")
  void rejectsExcessiveQuarantine(@ForAll @IntRange(min = 1, max = 1000000) int amount) {
    assertThrows(
        org.springframework.dao.DataIntegrityViolationException.class,
        () ->
            tx.execute(
                s ->
                    ledger.move(
                        tenant,
                        stock,
                        UUID.randomUUID(),
                        "RECEIVE",
                        amount,
                        0,
                        amount + 1L,
                        "Quarentena excedente")));
    assertEquals(10, tx.execute(s -> ledger.lock(tenant, fab, stock)).available());
  }
}
