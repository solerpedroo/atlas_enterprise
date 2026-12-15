package com.atlas.inventory;

import static org.junit.jupiter.api.Assertions.*;

import com.github.dockerjava.api.model.*;
import java.nio.file.*;
import java.sql.*;
import java.util.*;
import net.jqwik.api.*;
import net.jqwik.api.constraints.IntRange;
import net.jqwik.api.lifecycle.*;
import org.flywaydb.core.Flyway;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.*;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.MountableFile;

class LedgerIT {
  static final UUID tenant = UUID.fromString("20000000-0000-4000-8000-000000000001");
  static final String password = UUID.randomUUID().toString();
  static GenericContainer<?> postgres;
  static SingleConnectionDataSource source;
  static JdbcClient sql;
  static Ledger ledger;
  static TransactionTemplate tx;
  static UUID fab, dc, location, destination, product, stock;

  @BeforeContainer
  static void start() throws Exception {
    var root = Path.of("../..").toAbsolutePath().normalize();
    String image =
        Files.readAllLines(root.resolve("compose.yaml")).stream()
            .map(String::trim)
            .filter(s -> s.startsWith("image: docker.io/postgis/postgis@sha256:"))
            .findFirst()
            .orElseThrow()
            .substring(7);
    postgres =
        new GenericContainer<>(image)
            .withEnv("POSTGRES_DB", "atlas")
            .withExposedPorts(5432)
            .withCreateContainerCmdModifier(
                cmd ->
                    Objects.requireNonNull(cmd.getHostConfig())
                        .withPortBindings(
                            new PortBinding(
                                Ports.Binding.bindIp("127.0.0.1"), ExposedPort.tcp(5432))))
            .withCopyFileToContainer(
                MountableFile.forHostPath(root.resolve("infra/db/init.sh"), 0755),
                "/docker-entrypoint-initdb.d/20-atlas.sh")
            .waitingFor(Wait.forListeningPort());
    for (String key : List.of("POSTGRES", "MIGRATION", "RUNTIME", "ENGINE", "AUTH"))
      postgres.withEnv(key + "_PASSWORD", password);
    postgres.start();
    var url =
        "jdbc:postgresql://" + postgres.getHost() + ":" + postgres.getMappedPort(5432) + "/atlas";
    Flyway.configure()
        .dataSource(url, "migrator", password)
        .defaultSchema("operations")
        .load()
        .migrate();
    try (var conn = DriverManager.getConnection(url, "postgres", password);
        var stmt = conn.createStatement()) {
      for (String name : List.of("identity", "stock", "network"))
        stmt.execute(Files.readString(root.resolve("data/seed/" + name + ".sql")));
    }
    source = new SingleConnectionDataSource(url, "atlas_app", password, true);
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
    if (source != null) source.destroy();
    if (postgres != null) postgres.close();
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
