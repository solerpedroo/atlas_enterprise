package com.atlas.warehouse;

import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

// Colunas homogêneas em fileiras. A altura permanece no eixo Y.
final class UnitFit {
  record Item(int width, int height, int depth, int mass, long stack, int quantity) {}

  private record Profile(int width, int height, int depth, int mass, long stack) {}

  static long gross(
      int width, int height, int depth, long tare, long max, boolean fragile, List<Item> items) {
    long total = tare;
    int x = 0, z = 0, rowDepth = 0, count = 0;
    var grouped = new LinkedHashMap<Profile, Integer>();
    for (var part : items) {
      var key = new Profile(part.width, part.height, part.depth, part.mass, part.stack);
      grouped.merge(key, part.quantity, Math::addExact);
    }
    for (var item :
        grouped.entrySet().stream()
            .map(
                e -> {
                  var k = e.getKey();
                  return new Item(k.width, k.height, k.depth, k.mass, k.stack, e.getValue());
                })
            .sorted(
                Comparator.comparingInt(Item::depth)
                    .reversed()
                    .thenComparing(Comparator.comparingInt(Item::width).reversed()))
            .toList()) {
      count += item.quantity;
      require(
          count <= 10000 && item.width <= width && item.depth <= depth && item.height <= height);
      total += (long) item.quantity * item.mass;
      require(total <= max);
      long layers =
          fragile
              ? 1
              : Math.min(height / item.height, 1 + Math.min(10000L, item.stack / item.mass));
      for (long i = 0; i < item.quantity; i += layers) {
        if (x + item.width > width) {
          z += rowDepth;
          x = 0;
          rowDepth = 0;
        }
        require(z + item.depth <= depth);
        x += item.width;
        rowDepth = Math.max(rowDepth, item.depth);
      }
    }
    return total;
  }

  private static void require(boolean condition) {
    if (!condition)
      throw new ResponseStatusException(
          HttpStatus.UNPROCESSABLE_ENTITY, "Confira massa, dimensões e empilhamento.");
  }
}
