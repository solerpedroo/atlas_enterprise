package com.atlas.demand;

import static com.atlas.demand.DemandProjection.*;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.Test;

class DemandProjectionTest {
  private final LocalDate today = LocalDate.of(2026, 12, 15);

  @Test
  void usesOnlyEarlierDaysForTheBacktest() {
    var observed =
        List.of(
            new Revision(today.minusDays(4), 10, 1),
            new Revision(today.minusDays(3), 20, 1),
            new Revision(today.minusDays(2), 30, 1),
            new Revision(today.minusDays(1), 10, 1));
    var result = project(today, 2, 3, 4, observed, List.of(), List.of(), Map.of(), Map.of());
    assertThat(result.comparisons()).isEqualTo(2);
    assertThat(result.mae()).isEqualTo(15);
    assertThat(result.wape()).isEqualTo(0.75);
    assertThat(result.history())
        .extracting(History::forecast)
        .containsExactly(null, null, 15.0, 25.0);
    assertThat(result.buckets()).extracting(Bucket::baseline).containsOnly(20.0);
  }

  @Test
  void distinguishesSilenceFromZero() {
    var recorded =
        List.of(new Revision(today.minusDays(3), 20, 1), new Revision(today.minusDays(2), 0, 1));
    var result = project(today, 1, 1, 3, recorded, List.of(), List.of(), Map.of(), Map.of());
    assertThat(result.wape()).isNull();
    assertThat(result.mae()).isEqualTo(20);
    assertThat(result.buckets().getFirst().baseline()).isNull();
    assertThat(result.history().getLast().observed()).isNull();
    assertThat(result.history().getLast().forecast()).isZero();
  }

  @Test
  void consumesForecastReservationsAndOverdueBacklogOnce() {
    var result =
        project(
            today,
            1,
            2,
            1,
            List.of(new Revision(today.minusDays(1), 10, 1)),
            List.of(new Revision(today.plusDays(1), 3, 2)),
            List.of(
                new Sales(today.minusDays(1), 6, 4),
                new Sales(today, 7, 4),
                new Sales(today.plusDays(1), 8, 2)),
            Map.of(LocalDate.MAX, 5L),
            Map.of(today.plusDays(1), 7L));
    assertThat(result.buckets().getFirst())
        .isEqualTo(new Bucket(today, 10.0, null, 0, 7, 4, 2, 3, 8, 0, 5, 3, 0));
    assertThat(result.buckets().getLast())
        .isEqualTo(new Bucket(today.plusDays(1), 10.0, 3L, 2, 8, 2, 0, 0, 6, 7, 7, 0, 1));
  }

  @Test
  void expiresUnusedLotsAndDoesNotBorrowFromTomorrow() {
    var result =
        project(
            today,
            1,
            3,
            1,
            List.of(new Revision(today.minusDays(1), 5, 1)),
            List.of(),
            List.of(),
            Map.of(today, 7L, LocalDate.MAX, 3L),
            Map.of(today.plusDays(2), 8L));
    assertThat(result.buckets()).extracting(Bucket::shortage).containsExactly(0L, 2L, 0L);
    assertThat(result.buckets()).extracting(Bucket::remaining).containsExactly(5L, 0L, 3L);
  }
}
