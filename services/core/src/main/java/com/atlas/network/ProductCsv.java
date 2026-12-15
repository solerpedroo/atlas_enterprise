package com.atlas.network;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.Access;
import com.atlas.network.Catalog.NewProduct;
import com.atlas.storage.Exports;
import jakarta.validation.*;
import jakarta.validation.constraints.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.apache.commons.csv.*;
import org.springframework.http.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/products")
class ProductCsv {
  static final String HEADER =
      "sku,name,uom,massG,widthMm,heightMm,depthMm,costCents,safety,leadDays,packaging,maxStackG,temperature,perishable";
  private final Access access;
  private final Catalog catalog;
  private final Validator validator;
  private final JdbcClient db;
  private final Journal journal;

  private final Exports exports;

  ProductCsv(
      Exports exports,
      Access access,
      Catalog catalog,
      Validator validator,
      JdbcClient db,
      Journal journal) {
    this.exports = exports;
    this.access = access;
    this.catalog = catalog;
    this.validator = validator;
    this.db = db;
    this.journal = journal;
  }

  record Batch(@NotBlank @Size(max = 131072) String csv) {}

  record Issue(long line, String detail) {}

  record Report(int rows, boolean applied, List<Issue> issues, UUID batchId) {}

  static String safe(String cell) {
    String stripped = cell.stripLeading();
    if (!stripped.isEmpty() && "=+-@".indexOf(stripped.charAt(0)) >= 0
        || cell.startsWith("\t")
        || cell.startsWith("\r")
        || cell.startsWith("\n")) return "'" + cell;
    return cell;
  }

  @GetMapping(value = "/export", produces = "text/csv")
  ResponseEntity<String> export(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(defaultValue = "0") int page)
      throws IOException {
    var buffer = new StringWriter();
    buffer.append(HEADER).append("\r\n");
    try (var csv = new CSVPrinter(buffer, CSVFormat.RFC4180)) {
      for (var p : catalog.products(jwt, tenant, page))
        csv.printRecord(
            safe(p.sku()),
            safe(p.name()),
            p.uom(),
            p.massG(),
            p.widthMm(),
            p.heightMm(),
            p.depthMm(),
            p.costCents(),
            p.safety(),
            p.leadDays(),
            safe(p.packaging()),
            p.maxStackG(),
            p.temperature(),
            p.perishable());
    }
    return ResponseEntity.ok()
        .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
        .header("Content-Disposition", "attachment; filename=products.csv")
        .body(buffer.toString());
  }

  record ExportPage(@NotNull @Min(0) @Max(10000) Integer page) {}

  @PostMapping("/exports")
  Journal.Receipt archive(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody ExportPage page) {
    access.require(jwt, tenant, true);
    var actor = UUID.fromString(jwt.getSubject());
    return journal.run(
        tenant,
        actor,
        key,
        "CatalogArchived",
        "Arquivo CSV do catálogo",
        page,
        () -> {
          try {
            var csv =
                Objects.requireNonNull(export(jwt, tenant, page.page).getBody())
                    .getBytes(StandardCharsets.UTF_8);
            var file = exports.store(tenant, actor, page.page, csv);
            return new Journal.Change(file.id(), null, file);
          } catch (IOException e) {
            throw new UncheckedIOException(e);
          }
        });
  }

  static int number(CSVRecord row, int n) {
    return Integer.parseInt(row.get(n));
  }

  static long amount(CSVRecord row, int n) {
    return Long.parseLong(row.get(n));
  }

  static NewProduct parse(CSVRecord row) {
    if (row.size() != 14 || !Set.of("true", "false").contains(row.get(13)))
      throw new IllegalArgumentException();
    return new NewProduct(
        row.get(0),
        row.get(1),
        row.get(2),
        number(row, 3),
        number(row, 4),
        number(row, 5),
        number(row, 6),
        amount(row, 7),
        amount(row, 8),
        number(row, 9),
        row.get(10),
        amount(row, 11),
        row.get(12),
        Boolean.parseBoolean(row.get(13)));
  }

  @PostMapping("/import")
  Report ingest(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @RequestParam(defaultValue = "true") boolean dryRun,
      @Valid @RequestBody Batch batch) {
    access.require(jwt, tenant, true);
    if (batch.csv.getBytes(StandardCharsets.UTF_8).length > 131072)
      throw new ResponseStatusException(PAYLOAD_TOO_LARGE);
    var rows = new ArrayList<NewProduct>();
    var issues = new ArrayList<Issue>();
    var seen = new HashSet<String>();
    int count = 0;
    try (var parser = CSVParser.parse(batch.csv.replaceFirst("^\uFEFF", ""), CSVFormat.RFC4180)) {
      var iter = parser.iterator();
      if (!iter.hasNext() || !String.join(",", iter.next()).equals(HEADER))
        return new Report(0, false, List.of(new Issue(1, "Cabeçalho diferente do modelo")), null);
      while (iter.hasNext()) {
        var row = iter.next();
        if (++count > 500) throw new ResponseStatusException(PAYLOAD_TOO_LARGE);
        long line = row.getRecordNumber();
        try {
          var p = parse(row);
          var violations = validator.validate(p);
          if (!violations.isEmpty()) {
            var fields =
                violations.stream().map(v -> v.getPropertyPath().toString()).sorted().toList();
            issues.add(new Issue(line, "Campos inválidos: " + String.join(", ", fields)));
          } else if (!seen.add(p.sku())) issues.add(new Issue(line, "SKU repetido no arquivo"));
          else if (dryRun
              && db.sql("select exists(select 1 from product where tenant_id=? and sku=?)")
                  .params(tenant, p.sku())
                  .query(Boolean.class)
                  .single()) issues.add(new Issue(line, "SKU já cadastrado"));
          else rows.add(p);
        } catch (IllegalArgumentException ex) {
          issues.add(new Issue(line, "Confira as 14 colunas, números inteiros e true/false"));
        }
      }
    } catch (IOException | UncheckedIOException ex) {
      issues.add(new Issue(count + 2, "CSV malformado"));
    }
    if (count == 0) issues.add(new Issue(2, "Informe ao menos um produto"));
    if (!issues.isEmpty() || dryRun) return new Report(count, false, issues, null);
    var receipt =
        journal.run(
            tenant,
            UUID.fromString(jwt.getSubject()),
            key,
            "ProductsImported",
            "Importação CSV",
            rows,
            () -> {
              UUID id = UUID.randomUUID();
              var effects = new ArrayList<UUID>();
              for (var row : rows)
                effects.add(catalog.createProduct(jwt, tenant, UUID.randomUUID(), row).id());
              return new Journal.Change(id, null, effects);
            });
    return new Report(count, true, List.of(), receipt.id());
  }
}
