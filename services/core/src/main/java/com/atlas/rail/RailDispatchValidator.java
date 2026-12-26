package com.atlas.rail;

import java.util.*;

/**
 * Independent deterministic validator for railway block reservations, consist length clearance,
 * switch/block closure interlocking, and parked-only coupling (RAIL-02, RAIL-03, DT-S07).
 * Experimental simulation logic; not certified railway signaling.
 */
public final class RailDispatchValidator {
  private RailDispatchValidator() {}

  public record RailExistingReservation(
      UUID id, UUID blockId, UUID trainId, int startsAtS, int endsAtS, double consistLengthM) {}

  public record RailReservationCheck(
      boolean allowed,
      String code,
      String message,
      int requiredClearanceS,
      Integer suggestedStartS) {}

  /**
   * Computes minimum clearance time across a block including tail clearance of the entire consist:
   * duration = ceil((blockLengthM + consistLengthM) / maxSpeedMs).
   */
  public static int computeClearanceSeconds(
      double blockLengthM, double consistLengthM, double maxSpeedMs) {
    if (blockLengthM <= 0 || consistLengthM <= 0 || maxSpeedMs <= 0) {
      throw new IllegalArgumentException("Parâmetros físicos ferroviários devem ser positivos.");
    }
    return (int) Math.ceil((blockLengthM + consistLengthM) / maxSpeedMs);
  }

  public static RailReservationCheck validateBlockReservation(
      String blockCode,
      String blockStatus,
      double blockLengthM,
      double maxSpeedMs,
      UUID requestingTrainId,
      double consistLengthM,
      int requestedStartS,
      int requestedEndS,
      List<RailExistingReservation> existingActive) {
    if (!"OPEN".equalsIgnoreCase(blockStatus)) {
      return new RailReservationCheck(
          false,
          "BLOCK_CLOSED",
          "Bloco/desvio " + blockCode + " fechado ou interditado; replaneje por via alternativa.",
          0,
          null);
    }
    if (requestedStartS < 0 || requestedEndS <= requestedStartS) {
      return new RailReservationCheck(
          false,
          "INVALID_WINDOW",
          "Janela temporal ferroviária inválida (fim deve ser maior que início).",
          0,
          null);
    }
    int minClearance = computeClearanceSeconds(blockLengthM, consistLengthM, maxSpeedMs);
    if (requestedEndS - requestedStartS < minClearance) {
      return new RailReservationCheck(
          false,
          "INSUFFICIENT_CLEARANCE_WINDOW",
          "Janela insuficiente para liberação da cauda da composição (mínimo "
              + minClearance
              + " s para "
              + Math.round(consistLengthM)
              + " m).",
          minClearance,
          requestedStartS);
    }

    int earliestFree = requestedStartS;
    List<RailExistingReservation> sorted =
        existingActive.stream()
            .sorted(Comparator.comparingInt(RailExistingReservation::startsAtS))
            .toList();

    for (RailExistingReservation res : sorted) {
      if (res.trainId().equals(requestingTrainId)) continue;
      boolean overlaps = requestedStartS < res.endsAtS() && requestedEndS > res.startsAtS();
      if (overlaps) {
        // Compute earliest non-overlapping start after busy intervals
        int candidate = res.endsAtS();
        for (RailExistingReservation other : sorted) {
          if (other.trainId().equals(requestingTrainId)) continue;
          if (candidate < other.endsAtS() && candidate + minClearance > other.startsAtS()) {
            candidate = other.endsAtS();
          }
        }
        return new RailReservationCheck(
            false,
            "BLOCK_CONFLICT",
            "Conflito de reserva exclusiva no bloco "
                + blockCode
                + " entre "
                + res.startsAtS()
                + "s e "
                + res.endsAtS()
                + "s.",
            minClearance,
            candidate);
      }
      if (res.endsAtS() > earliestFree && res.startsAtS() <= earliestFree) {
        earliestFree = res.endsAtS();
      }
    }

    return new RailReservationCheck(
        true, "OK", "Reserva exclusiva de bloco válida.", minClearance, null);
  }

  public static String validateCoupling(
      String trainState, UUID currentWagonTrainId, UUID targetTrainId) {
    if (!"PARKED".equalsIgnoreCase(trainState)) {
      return "Acoplamento/desacoplamento permitido somente com trem parado (PARKED).";
    }
    if (currentWagonTrainId != null && !currentWagonTrainId.equals(targetTrainId)) {
      return "Vagão já está acoplado a outra composição ativa (unicidade violada).";
    }
    return null;
  }
}
