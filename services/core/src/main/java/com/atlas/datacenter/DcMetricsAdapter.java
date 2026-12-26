package com.atlas.datacenter;

import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Strictly read-only, allowlisted telemetry adapter for the Data Center Digital Twin (DC-02, DC-03,
 * DC-05, SEC3D-03). Never exposes shell execution, container restart, Docker socket, hostnames,
 * IPs, or secrets. Distinguishes OBSERVED (real live probes), ESTIMATED (explicit formula),
 * SIMULATED, and STATIC.
 */
@Service
public class DcMetricsAdapter {
  private final MeterRegistry meters;
  private final JdbcClient db;
  private final HttpClient http;
  private final String engineHealthUri;

  DcMetricsAdapter(
      MeterRegistry meters,
      JdbcClient db,
      @Value("${atlas.engine.health-url:http://engine:8000/health}") String engineHealthUri) {
    this.meters = meters;
    this.db = db;
    this.engineHealthUri = engineHealthUri;
    this.http = HttpClient.newBuilder().connectTimeout(Duration.ofMillis(900)).build();
  }

  public record DcMetricReading(
      String serviceKey,
      String metricKey,
      String label,
      Double value,
      String unit,
      String provenance,
      String freshness,
      String observedAtIso,
      String definition) {}

  public List<DcMetricReading> readAllowlistedMetrics() {
    String nowIso = Instant.now().toString();
    List<DcMetricReading> list = new ArrayList<>();

    // 1. Core JVM CPU & Memory & Uptime (OBSERVED from Micrometer)
    Double cpuFrac = readGauge("process.cpu.usage");
    list.add(
        new DcMetricReading(
            "atlas-core",
            "cpu_pct",
            "CPU Processo Core",
            cpuFrac == null ? null : round2(cpuFrac * 100.0),
            "%",
            "OBSERVED",
            cpuFrac == null ? "NA" : "LIVE",
            cpuFrac == null ? null : nowIso,
            "Micrometer process.cpu.usage * 100 (somente leitura)"));

    Double heapUsed = readGaugeSum("jvm.memory.used");
    Double heapMax = readGaugeSum("jvm.memory.max");
    Double heapMb = heapUsed == null ? null : round2(heapUsed / (1024.0 * 1024.0));
    list.add(
        new DcMetricReading(
            "atlas-core",
            "memory_mb",
            "Memória JVM Core",
            heapMb,
            "MiB",
            "OBSERVED",
            heapMb == null ? "NA" : "LIVE",
            heapMb == null ? null : nowIso,
            "Micrometer jvm.memory.used agregado"));

    Double uptimeS = readGauge("process.uptime");
    list.add(
        new DcMetricReading(
            "atlas-core",
            "uptime_s",
            "Uptime Core",
            uptimeS == null ? null : round2(uptimeS),
            "s",
            "OBSERVED",
            uptimeS == null ? "NA" : "LIVE",
            uptimeS == null ? null : nowIso,
            "Micrometer process.uptime"));

    // 2. Hikari connection pool & PostgreSQL health (OBSERVED)
    Double poolActive = readGauge("hikaricp.connections.active");
    list.add(
        new DcMetricReading(
            "atlas-db",
            "db_pool_active",
            "Conexões Hikari Ativas",
            poolActive == null ? null : round2(poolActive),
            "conn",
            "OBSERVED",
            poolActive == null ? "NA" : "LIVE",
            poolActive == null ? null : nowIso,
            "Micrometer hikaricp.connections.active"));

    long t0 = System.nanoTime();
    Double dbLatencyMs = null;
    try {
      db.sql("select 1").query(Integer.class).single();
      dbLatencyMs = round2((System.nanoTime() - t0) / 1_000_000.0);
    } catch (Exception ignored) {
      dbLatencyMs = null;
    }
    list.add(
        new DcMetricReading(
            "atlas-db",
            "db_ping_ms",
            "Latência SQL Core->DB",
            dbLatencyMs,
            "ms",
            "OBSERVED",
            dbLatencyMs == null ? "OFFLINE" : "LIVE",
            dbLatencyMs == null ? null : nowIso,
            "Sonda somente leitura SELECT 1 no PostgreSQL"));

    // 3. Python Engine health probe (allowlisted internal URI, no SSRF)
    Double engineUp = null;
    Double engineLatencyMs = null;
    long te0 = System.nanoTime();
    try {
      URI uri = URI.create(engineHealthUri);
      if ("http".equals(uri.getScheme())
          && ("engine".equals(uri.getHost()) || "localhost".equals(uri.getHost()))) {
        HttpRequest req =
            HttpRequest.newBuilder(uri).GET().timeout(Duration.ofMillis(1100)).build();
        HttpResponse<Void> resp = http.send(req, HttpResponse.BodyHandlers.discarding());
        engineUp = resp.statusCode() >= 200 && resp.statusCode() < 300 ? 1.0 : 0.0;
        engineLatencyMs = round2((System.nanoTime() - te0) / 1_000_000.0);
      }
    } catch (Exception ignored) {
      engineUp = 0.0;
    }
    list.add(
        new DcMetricReading(
            "atlas-engine",
            "service_up",
            "Saúde Motor Otimização",
            engineUp,
            "up",
            "OBSERVED",
            engineUp == null ? "NA" : engineUp > 0.5 ? "LIVE" : "OFFLINE",
            nowIso,
            "Sonda HTTP interna somente leitura em /health"));
    list.add(
        new DcMetricReading(
            "atlas-engine",
            "health_latency_ms",
            "Latência Health Engine",
            engineLatencyMs,
            "ms",
            "OBSERVED",
            engineLatencyMs == null ? "NA" : "LIVE",
            engineLatencyMs == null ? null : nowIso,
            "Tempo de resposta HTTP /health do motor Python"));

    // 4. Honest N/A for unavailable physical hardware sensors (never fabricate random values!
    // DC-03)
    list.add(
        new DcMetricReading(
            "atlas-broker",
            "broker_queue_depth",
            "Profundidade Fila Broker",
            null,
            "msgs",
            "OBSERVED",
            "NA",
            null,
            "Métrica RabbitMQ management API não exposta neste perfil; exibida como N/A"));

    // 5. Explicit ESTIMATED derivation (formula clearly documented)
    double utilFactor = cpuFrac == null ? 0.35 : Math.min(1.0, Math.max(0.15, cpuFrac + 0.25));
    double estimatedWatts = round2(1850.0 * utilFactor);
    list.add(
        new DcMetricReading(
            "ups-main-01",
            "estimated_rack_power_w",
            "Potência Estimada Rack A01",
            estimatedWatts,
            "W",
            "ESTIMATED",
            "LIVE",
            nowIso,
            "Derivação explícita: P_nominal(1850W) * clamp(cpu+0.25, 0.15..1.0); não é medidor elétrico real"));

    // 6. Explicit memory ratio for transparency
    if (heapUsed != null && heapMax != null && heapMax > 0) {
      list.add(
          new DcMetricReading(
              "atlas-core",
              "heap_ratio_pct",
              "Ocupação Memória JVM",
              round2((heapUsed / heapMax) * 100.0),
              "%",
              "ESTIMATED",
              "LIVE",
              nowIso,
              "Razão (jvm.memory.used / jvm.memory.max) * 100"));
    }

    return list;
  }

  private Double readGauge(String name) {
    Gauge g = meters.find(name).gauge();
    if (g == null) return null;
    double v = g.value();
    return Double.isFinite(v) && v >= 0 ? v : null;
  }

  private Double readGaugeSum(String name) {
    Collection<Gauge> gauges = meters.find(name).gauges();
    if (gauges.isEmpty()) return null;
    double sum = 0;
    boolean any = false;
    for (Gauge g : gauges) {
      double v = g.value();
      if (Double.isFinite(v) && v >= 0) {
        sum += v;
        any = true;
      }
    }
    return any ? sum : null;
  }

  private static double round2(double v) {
    return Math.round(v * 100.0) / 100.0;
  }
}
