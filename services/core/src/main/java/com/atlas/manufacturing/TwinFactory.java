package com.atlas.manufacturing;

import java.util.List;
import java.util.UUID;
import org.slf4j.MDC;
import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/** Read-only projection. V1 and V2 share access checks, frame history and stream capacity. */
@RestController
@RequestMapping("/api/v1/twin/factory")
class TwinFactory {
  private static final String LAYOUT = "factory-grid-v1";
  private static final String MANIFEST = "factory-procedural-v1";
  private final FactoryScene frames;

  TwinFactory(FactoryScene frames) {
    this.frames = frames;
  }

  record TwinPose(List<Double> positionM, List<Double> rotationQuat) {}

  record DomainRef(String type, UUID id) {}

  record MachineInfo(
      String metadataRef,
      String center,
      int capacity,
      boolean onShift,
      String stopReason,
      java.time.Instant stopStart,
      java.time.Instant stopEnd,
      int pending,
      long queuedUnits,
      List<FactoryScene.QueueEntry> queue) {}

  record FactoryEntity(
      UUID id,
      DomainRef domainRef,
      String assetRef,
      String assetVersion,
      String classification,
      TwinPose pose,
      List<Double> bboxM,
      String state,
      String provenance,
      long entityRevision,
      MachineInfo details) {}

  record TwinFactorySnapshot(
      int schemaVersion,
      UUID tenantId,
      UUID siteId,
      String sceneId,
      String context,
      long sceneRevision,
      String cursor,
      long logicalTimeMs,
      String layoutVersion,
      String coordinateFrameId,
      String assetManifestVersion,
      String cause,
      List<FactoryEntity> entities,
      FactoryScene.Totals totals) {}

  record TwinInvalidation(
      int schemaVersion,
      String eventId,
      UUID tenantId,
      UUID siteId,
      String aggregateId,
      String context,
      String cursor,
      long sequence,
      long logicalTimeMs,
      String layoutVersion,
      String assetManifestVersion,
      String correlationId,
      String cause) {}

  static TwinFactorySnapshot project(UUID tenant, FactoryScene.SceneSnapshot frame) {
    var entities =
        frame.entities().stream()
            .map(
                m ->
                    new FactoryEntity(
                        m.entityId(),
                        new DomainRef(m.domainType(), m.entityId()),
                        m.geometryRef(),
                        "1",
                        "OPERATIONAL",
                        new TwinPose(m.pose(), List.of(0d, 0d, 0d, 1d)),
                        m.dimensions(),
                        m.state(),
                        "OBSERVED",
                        frame.revision(),
                        new MachineInfo(
                            m.metadataRef(),
                            m.center(),
                            m.capacity(),
                            m.onShift(),
                            m.stopReason(),
                            m.stopStart(),
                            m.stopEnd(),
                            m.pending(),
                            m.queuedUnits(),
                            m.queue())))
            .toList();
    return new TwinFactorySnapshot(
        2,
        tenant,
        frame.siteId(),
        frame.sceneId(),
        frame.context(),
        frame.revision(),
        Long.toString(frame.cursor()),
        frame.time().toEpochMilli(),
        LAYOUT,
        "site/" + frame.siteId(),
        MANIFEST,
        frame.cause(),
        entities,
        frame.totals());
  }

  @GetMapping("/snapshot")
  TwinFactorySnapshot snapshot(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(required = false) Long revision) {
    return project(tenant, frames.read(jwt, tenant, siteId, revision));
  }

  @GetMapping(value = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
  SseEmitter stream(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestHeader(value = "Last-Event-ID", required = false) Long cursor) {
    String correlation = MDC.get("correlationId");
    String aggregate = "factory/" + siteId;
    return frames.subscribe(
        jwt,
        tenant,
        siteId,
        cursor,
        change ->
            new TwinInvalidation(
                2,
                tenant + "/" + aggregate + "/" + change.revision(),
                tenant,
                siteId,
                aggregate,
                "OPERATIONAL",
                Long.toString(change.revision()),
                change.revision(),
                change.time().toEpochMilli(),
                LAYOUT,
                MANIFEST,
                correlation,
                change.cause()));
  }
}
