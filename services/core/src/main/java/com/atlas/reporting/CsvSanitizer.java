package com.atlas.reporting;

import java.util.List;

/** RFC-4180 CSV encoder with spreadsheet formula-injection neutralization (REP-02 / SEC-05). */
public final class CsvSanitizer {
  private CsvSanitizer() {}

  public static String sanitizeCell(String raw) {
    if (raw == null) return "";
    String val = raw;
    if (!val.isEmpty()) {
      char first = val.charAt(0);
      if (first == '='
          || first == '+'
          || first == '-'
          || first == '@'
          || first == '\t'
          || first == '\r') {
        val = "'" + val;
      }
    }
    boolean needsQuote =
        val.contains(",") || val.contains("\"") || val.contains("\n") || val.contains("\r");
    if (needsQuote) {
      return "\"" + val.replace("\"", "\"\"") + "\"";
    }
    return val;
  }

  public static String encode(List<String> headers, List<List<String>> rows) {
    StringBuilder sb = new StringBuilder();
    for (int i = 0; i < headers.size(); i++) {
      if (i > 0) sb.append(',');
      sb.append(sanitizeCell(headers.get(i)));
    }
    sb.append('\n');
    for (var row : rows) {
      for (int i = 0; i < row.size(); i++) {
        if (i > 0) sb.append(',');
        sb.append(sanitizeCell(row.get(i)));
      }
      sb.append('\n');
    }
    return sb.toString();
  }
}
