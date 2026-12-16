package com.atlas;

import com.github.dockerjava.api.model.*;
import java.nio.file.*;
import java.sql.*;
import java.util.*;
import org.flywaydb.core.Flyway;
import org.springframework.jdbc.datasource.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.MountableFile;

public final class OperationalDatabase implements AutoCloseable {
  private GenericContainer<?> postgres;
  private SingleConnectionDataSource source;

  public SingleConnectionDataSource open(String... fixtures) throws Exception {
    String password = UUID.randomUUID().toString();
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
        .connectRetries(5)
        .dataSource(url, "migrator", password)
        .defaultSchema("operations")
        .load()
        .migrate();
    try (var conn = DriverManager.getConnection(url, "postgres", password);
        var stmt = conn.createStatement()) {
      for (String name : fixtures)
        stmt.execute(
            Files.readString(root.resolve("data/seed/" + name + ".sql"))
                .replace(":seed::integer", "42::integer"));
    }
    source = new SingleConnectionDataSource(url, "atlas_app", password, true);

    return source;
  }

  @Override
  public void close() {
    if (source != null) source.destroy();
    if (postgres != null) postgres.close();
  }
}
