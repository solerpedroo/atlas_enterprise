package com.atlas.reporting;

import static org.junit.jupiter.api.Assertions.*;

import java.util.List;
import org.junit.jupiter.api.Test;

class CsvSanitizerTest {
  @Test
  void neutralizesFormulaInjectionPayloads() {
    assertEquals("'=cmd|'/C calc'!A0", CsvSanitizer.sanitizeCell("=cmd|'/C calc'!A0"));
    assertEquals("'+1+1", CsvSanitizer.sanitizeCell("+1+1"));
    assertEquals("'-2+3", CsvSanitizer.sanitizeCell("-2+3"));
    assertEquals("'@SUM(A1:A5)", CsvSanitizer.sanitizeCell("@SUM(A1:A5)"));
    assertEquals("\"'=A1,B2\"", CsvSanitizer.sanitizeCell("=A1,B2"));
    assertEquals("normal-text", CsvSanitizer.sanitizeCell("normal-text"));
  }

  @Test
  void encodesRowsWithEscaping() {
    String csv =
        CsvSanitizer.encode(
            List.of("id", "note"), List.of(List.of("1", "=HYPERLINK(\"http://x\")")));
    assertTrue(csv.contains("\"'=HYPERLINK(\"\"http://x\"\")\""));
  }
}
