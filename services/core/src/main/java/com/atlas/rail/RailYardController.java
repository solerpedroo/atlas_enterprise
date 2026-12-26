package com.atlas.rail;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.Access;
import com.atlas.rail.RailDispatchValidator.RailExistingReservation;
import com.atlas.rail.RailDispatchValidator.RailReservationCheck;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.*;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * Rail Yard operational & simulation extension API (RAIL-01..06, E3D-12, E3D-13, DT-S07). Provides
 * terminal track graph, exclusive block reservations, consist coupling, switch control, and
 * idempotent multimodal road-rail-port container custody transfers.
 */
@RestController
@RequestMapping("/api/v1/rail")
class RailYardController {
  private final JdbcClient db;
  private final Access access;
  private final Journal journal;
  private final ObjectMapper json;

  RailYardController(JdbcClient db, Access access, Journal journal, ObjectMapper json) {
    this.db = db;
    this.access = access;
    this.journal = journal;
    this.json = json;
  }

  record RailTerminalView(
      UUID id, String code, String name, int maxConsistLengthM, boolean active) {}

  record RailNodeView(UUID id, String code, String kind, double xM, double yM, double zM) {}

  record RailBlockView(
      UUID id,
      String code,
      UUID fromNodeId,
      UUID toNodeId,
      double lengthM,
      double maxSpeedMs,
      String direction,
      String switchState,
      String status,
      List<List<Double>> geometryPoints) {}

  record RailWagonView(
      UUID id,
      String code,
      String kind,
      double lengthM,
      int tareKg,
      int maxPayloadKg,
      UUID activeTrainId,
      Integer consistPosition,
      String containerCode) {}

  record RailTrainView(
      UUID id,
      String code,
      double locomotiveLengthM,
      double totalConsistLengthM,
      int wagonCount,
      String state,
      UUID currentBlockId,
      double positionM) {}

  record RailReservationView(
      UUID id,
      UUID blockId,
      String blockCode,
      UUID trainId,
      String trainCode,
      int startsAtS,
      int endsAtS,
      double consistLengthM,
      String state,
      String reason) {}

  record RailTransferView(
      UUID id,
      String containerCode,
      String fromMode,
      String toMode,
      UUID wagonId,
      long tariffCents,
      String status,
      String note,
      Instant occurredAt) {}

  record RailOverviewView(
      String disclaimer,
      RailTerminalView terminal,
      List<RailNodeView> nodes,
      List<RailBlockView> blocks,
      List<RailTrainView> trains,
      List<RailWagonView> wagons,
      List<RailReservationView> reservations,
      List<RailTransferView> transfers) {}

  record RailBlockStatusCommand(
      @NotBlank @Pattern(regexp = "OPEN|CLOSED") String status,
      @Pattern(regexp = "MAIN|DIVERGE|LOCKED") String switchState,
      @NotBlank @Size(max = 200) String reason) {}

  record RailReservationCommand(
      @NotNull UUID blockId,
      @NotNull UUID trainId,
      @Min(0) @Max(86400) int startsAtS,
      @Min(1) @Max(86400) int endsAtS,
      @NotBlank @Size(max = 200) String reason) {}

  record RailCoupleCommand(
      @NotNull UUID wagonId,
      @Min(1) @Max(40) Integer position,
      @NotBlank @Size(max = 200) String reason) {}

  record RailTransferCommand(
      @NotBlank @Size(max = 64) String containerCode,
      @NotBlank @Pattern(regexp = "ROAD|YARD|RAIL|PORT") String fromMode,
      @NotBlank @Pattern(regexp = "ROAD|YARD|RAIL|PORT") String toMode,
      UUID wagonId,
      @Min(0) @Max(10000000) Long tariffCents,
      @NotBlank @Size(max = 200) String note) {}

  private Access.Membership authorize(Jwt jwt, UUID tenant, boolean write) {
    Access.Membership m = access.context(jwt, tenant);
    if (Set.of("CUSTOMER", "DRIVER").contains(m.role())) {
      throw new ResponseStatusException(FORBIDDEN);
    }
    if (write && !Set.of("ADMIN", "PLANNER", "TRANSPORT", "PORT_OPERATOR").contains(m.role())) {
      throw new ResponseStatusException(FORBIDDEN);
    }
    return m;
  }

  private UUID ensureSeedTerminal(UUID tenant) {
    var existing =
        db.sql("select id from rail_terminal where tenant_id=? order by code limit 1")
            .params(tenant)
            .query(UUID.class)
            .optional();
    if (existing.isPresent()) return existing.get();

    // Idempotent synthetic lab rail yard seed (Campinas - Terminal Porto intermodal corridor)
    UUID termId =
        db.sql(
                """
                insert into rail_terminal(tenant_id, code, name, max_consist_length_m)
                values (?, 'RAIL-CAMP-01', 'Pátio Ferroviário Intermodal Campinas–Porto (Lab)', 320)
                on conflict (tenant_id, code) do update set active=true
                returning id
                """)
            .params(tenant)
            .query(UUID.class)
            .single();

    UUID nWest = insertNode(tenant, termId, "N-WEST", "ENDPOINT", -65, 0, 0);
    UUID nSw1 = insertNode(tenant, termId, "N-SW1", "SWITCH", -30, 0, 0);
    UUID nSw2 = insertNode(tenant, termId, "N-SW2", "SWITCH", 30, 0, 0);
    UUID nSiding = insertNode(tenant, termId, "N-SIDING", "SIDING", 0, 0, 12);
    UUID nPort = insertNode(tenant, termId, "N-PORT", "PLATFORM", 68, 0, -4);

    UUID bApproach =
        insertBlock(
            tenant,
            termId,
            "BLK-APPROACH",
            nWest,
            nSw1,
            35.0,
            8.0,
            List.of(List.of(-65d, 0d, 0d), List.of(-48d, 0d, 0d), List.of(-30d, 0d, 0d)));
    insertBlock(
        tenant,
        termId,
        "BLK-MAIN",
        nSw1,
        nSw2,
        60.0,
        10.0,
        List.of(List.of(-30d, 0d, 0d), List.of(0d, 0d, 0d), List.of(30d, 0d, 0d)));
    insertBlock(
        tenant,
        termId,
        "BLK-SIDING",
        nSw1,
        nSiding,
        36.0,
        6.0,
        List.of(
            List.of(-30d, 0d, 0d),
            List.of(-18d, 0d, 6.5d),
            List.of(-6d, 0d, 11.5d),
            List.of(0d, 0d, 12d)));
    insertBlock(
        tenant,
        termId,
        "BLK-SIDING-OUT",
        nSiding,
        nSw2,
        36.0,
        6.0,
        List.of(
            List.of(0d, 0d, 12d),
            List.of(12d, 0d, 11d),
            List.of(22d, 0d, 5.5d),
            List.of(30d, 0d, 0d)));
    UUID bPort =
        insertBlock(
            tenant,
            termId,
            "BLK-PORT",
            nSw2,
            nPort,
            39.0,
            7.0,
            List.of(List.of(30d, 0d, 0d), List.of(48d, 0d, -1.8d), List.of(68d, 0d, -4d)));

    UUID t1 =
        db.sql(
                """
                insert into rail_train(tenant_id, terminal_id, code, locomotive_length_m, state, current_block_id, position_m)
                values (?, ?, 'TRN-01', 15.5, 'PARKED', ?, 6.0)
                on conflict (tenant_id, code) do update set updated_at=clock_timestamp()
                returning id
                """)
            .params(tenant, termId, bApproach)
            .query(UUID.class)
            .single();
    UUID t2 =
        db.sql(
                """
                insert into rail_train(tenant_id, terminal_id, code, locomotive_length_m, state, current_block_id, position_m)
                values (?, ?, 'TRN-02', 15.5, 'PARKED', ?, 4.0)
                on conflict (tenant_id, code) do update set updated_at=clock_timestamp()
                returning id
                """)
            .params(tenant, termId, bPort)
            .query(UUID.class)
            .single();

    for (int i = 1; i <= 10; i++) {
      String wCode = String.format("WAG-%02d", i);
      UUID trainId = i <= 4 ? t1 : i <= 7 ? t2 : null;
      Integer pos = i <= 4 ? i : i <= 7 ? i - 4 : null;
      String cont = i == 1 ? "CX-RAIL-01" : i == 2 ? "CX-RAIL-02" : null;
      db.sql(
              """
              insert into rail_wagon(tenant_id, terminal_id, code, kind, length_m, active_train_id, consist_position, container_code)
              values (?, ?, ?, 'FLATCAR_40', 14.2, ?, ?, ?)
              on conflict (tenant_id, code) do nothing
              """)
          .params(tenant, termId, wCode, trainId, pos, cont)
          .update();
    }
    return termId;
  }

  private UUID insertNode(
      UUID tenant, UUID terminalId, String code, String kind, double x, double y, double z) {
    return db.sql(
            """
            insert into rail_track_node(tenant_id, terminal_id, code, kind, x_m, y_m, z_m)
            values (?, ?, ?, ?, ?, ?, ?)
            on conflict (tenant_id, terminal_id, code) do update set x_m=excluded.x_m
            returning id
            """)
        .params(tenant, terminalId, code, kind, x, y, z)
        .query(UUID.class)
        .single();
  }

  private UUID insertBlock(
      UUID tenant,
      UUID terminalId,
      String code,
      UUID fromId,
      UUID toId,
      double lengthM,
      double maxSpeedMs,
      List<List<Double>> points) {
    return db.sql(
            """
            insert into rail_track_block(tenant_id, terminal_id, code, from_node_id, to_node_id, length_m, max_speed_ms, geometry_points)
            values (?, ?, ?, ?, ?, ?, ?, ?::jsonb)
            on conflict (tenant_id, terminal_id, code) do update set length_m=excluded.length_m
            returning id
            """)
        .params(tenant, terminalId, code, fromId, toId, lengthM, maxSpeedMs, encode(points))
        .query(UUID.class)
        .single();
  }

  @GetMapping("/overview")
  RailOverviewView overview(
      @AuthenticationPrincipal Jwt jwt, @RequestHeader("X-Tenant-ID") UUID tenant) {
    authorize(jwt, tenant, false);
    UUID termId = ensureSeedTerminal(tenant);

    RailTerminalView terminal =
        db.sql(
                "select id, code, name, max_consist_length_m, active from rail_terminal where tenant_id=? and id=?")
            .params(tenant, termId)
            .query(RailTerminalView.class)
            .single();

    List<RailNodeView> nodes =
        db.sql(
                "select id, code, kind, x_m, y_m, z_m from rail_track_node where tenant_id=? and terminal_id=? order by code")
            .params(tenant, termId)
            .query(RailNodeView.class)
            .list();

    List<RailBlockView> blocks =
        db.sql(
                """
                select id, code, from_node_id, to_node_id, length_m, max_speed_ms, direction, switch_state, status, geometry_points::text
                from rail_track_block where tenant_id=? and terminal_id=? order by code
                """)
            .params(tenant, termId)
            .query(
                (rs, n) ->
                    new RailBlockView(
                        rs.getObject("id", UUID.class),
                        rs.getString("code"),
                        rs.getObject("from_node_id", UUID.class),
                        rs.getObject("to_node_id", UUID.class),
                        rs.getDouble("length_m"),
                        rs.getDouble("max_speed_ms"),
                        rs.getString("direction"),
                        rs.getString("switch_state"),
                        rs.getString("status"),
                        decode(
                            rs.getString("geometry_points"),
                            new TypeReference<List<List<Double>>>() {})))
            .list();

    List<RailWagonView> wagons =
        db.sql(
                """
                select id, code, kind, length_m, tare_kg, max_payload_kg, active_train_id, consist_position, container_code
                from rail_wagon where tenant_id=? and terminal_id=? order by code
                """)
            .params(tenant, termId)
            .query(RailWagonView.class)
            .list();

    List<RailTrainView> trains =
        db.sql(
                """
                select t.id, t.code, t.locomotive_length_m,
                       t.locomotive_length_m + coalesce(sum(w.length_m), 0) as total_consist_length_m,
                       count(w.id)::int as wagon_count,
                       t.state, t.current_block_id, t.position_m
                from rail_train t
                left join rail_wagon w on w.tenant_id=t.tenant_id and w.active_train_id=t.id
                where t.tenant_id=? and t.terminal_id=?
                group by t.id, t.code, t.locomotive_length_m, t.state, t.current_block_id, t.position_m
                order by t.code
                """)
            .params(tenant, termId)
            .query(RailTrainView.class)
            .list();

    List<RailReservationView> reservations =
        db.sql(
                """
                select r.id, r.block_id, b.code as block_code, r.train_id, t.code as train_code,
                       r.starts_at_s, r.ends_at_s, r.consist_length_m, r.state, r.reason
                from rail_block_reservation r
                join rail_track_block b on b.tenant_id=r.tenant_id and b.id=r.block_id
                join rail_train t on t.tenant_id=r.tenant_id and t.id=r.train_id
                where r.tenant_id=? and r.terminal_id=?
                order by r.starts_at_s, r.id
                """)
            .params(tenant, termId)
            .query(RailReservationView.class)
            .list();

    List<RailTransferView> transfers =
        db.sql(
                """
                select id, container_code, from_mode, to_mode, wagon_id, tariff_cents, status, note, occurred_at
                from rail_transfer where tenant_id=? and terminal_id=? order by occurred_at desc limit 50
                """)
            .params(tenant, termId)
            .query(RailTransferView.class)
            .list();

    return new RailOverviewView(
        "Operação ferroviária sintética em laboratório · Não substitui sinalização ferroviária certificada.",
        terminal,
        nodes,
        blocks,
        trains,
        wagons,
        reservations,
        transfers);
  }

  @PostMapping("/blocks/{blockId}/status")
  RailBlockView updateBlockStatus(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID blockId,
      @Valid @RequestBody RailBlockStatusCommand cmd) {
    authorize(jwt, tenant, true);
    int updated =
        db.sql(
                """
                update rail_track_block
                set status=?, switch_state=coalesce(?, switch_state)
                where tenant_id=? and id=?
                """)
            .params(cmd.status(), cmd.switchState(), tenant, blockId)
            .update();
    if (updated == 0) throw new ResponseStatusException(NOT_FOUND);
    return db.sql(
            """
            select id, code, from_node_id, to_node_id, length_m, max_speed_ms, direction, switch_state, status, geometry_points::text
            from rail_track_block where tenant_id=? and id=?
            """)
        .params(tenant, blockId)
        .query(
            (rs, n) ->
                new RailBlockView(
                    rs.getObject("id", UUID.class),
                    rs.getString("code"),
                    rs.getObject("from_node_id", UUID.class),
                    rs.getObject("to_node_id", UUID.class),
                    rs.getDouble("length_m"),
                    rs.getDouble("max_speed_ms"),
                    rs.getString("direction"),
                    rs.getString("switch_state"),
                    rs.getString("status"),
                    decode(
                        rs.getString("geometry_points"),
                        new TypeReference<List<List<Double>>>() {})))
        .single();
  }

  @PostMapping("/reservations")
  @ResponseStatus(CREATED)
  RailReservationView reserveBlock(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @Valid @RequestBody RailReservationCommand cmd) {
    authorize(jwt, tenant, true);
    UUID actor = UUID.fromString(jwt.getSubject());

    var block =
        db.sql(
                "select terminal_id, code, status, length_m, max_speed_ms from rail_track_block where tenant_id=? and id=?")
            .params(tenant, cmd.blockId())
            .query(
                (rs, n) ->
                    new Object[] {
                      rs.getObject("terminal_id", UUID.class),
                      rs.getString("code"),
                      rs.getString("status"),
                      rs.getDouble("length_m"),
                      rs.getDouble("max_speed_ms")
                    })
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND, "Bloco não encontrado."));

    var trainLen =
        db.sql(
                """
                select t.locomotive_length_m + coalesce(sum(w.length_m), 0)
                from rail_train t
                left join rail_wagon w on w.tenant_id=t.tenant_id and w.active_train_id=t.id
                where t.tenant_id=? and t.id=?
                group by t.id, t.locomotive_length_m
                """)
            .params(tenant, cmd.trainId())
            .query(Double.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND, "Trem não encontrado."));

    List<RailExistingReservation> existing =
        db.sql(
                """
                select id, block_id, train_id, starts_at_s, ends_at_s, consist_length_m
                from rail_block_reservation
                where tenant_id=? and block_id=? and state='ACTIVE'
                """)
            .params(tenant, cmd.blockId())
            .query(RailExistingReservation.class)
            .list();

    RailReservationCheck check =
        RailDispatchValidator.validateBlockReservation(
            (String) block[1],
            (String) block[2],
            (Double) block[3],
            (Double) block[4],
            cmd.trainId(),
            trainLen,
            cmd.startsAtS(),
            cmd.endsAtS(),
            existing);

    if (!check.allowed()) {
      String hint =
          check.suggestedStartS() != null
              ? " Próximo início livre sugerido: " + check.suggestedStartS() + "s."
              : "";
      throw new ResponseStatusException(CONFLICT, check.message() + hint);
    }

    UUID id =
        db.sql(
                """
                insert into rail_block_reservation(
                  tenant_id, terminal_id, block_id, train_id, starts_at_s, ends_at_s,
                  consist_length_m, state, reason, created_by
                ) values (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)
                returning id
                """)
            .params(
                tenant,
                block[0],
                cmd.blockId(),
                cmd.trainId(),
                cmd.startsAtS(),
                cmd.endsAtS(),
                trainLen,
                cmd.reason().trim(),
                actor)
            .query(UUID.class)
            .single();

    return db.sql(
            """
            select r.id, r.block_id, b.code as block_code, r.train_id, t.code as train_code,
                   r.starts_at_s, r.ends_at_s, r.consist_length_m, r.state, r.reason
            from rail_block_reservation r
            join rail_track_block b on b.tenant_id=r.tenant_id and b.id=r.block_id
            join rail_train t on t.tenant_id=r.tenant_id and t.id=r.train_id
            where r.tenant_id=? and r.id=?
            """)
        .params(tenant, id)
        .query(RailReservationView.class)
        .single();
  }

  @PostMapping("/trains/{trainId}/couple")
  RailWagonView coupleWagon(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID trainId,
      @Valid @RequestBody RailCoupleCommand cmd) {
    authorize(jwt, tenant, true);
    String trainState =
        db.sql("select state from rail_train where tenant_id=? and id=?")
            .params(tenant, trainId)
            .query(String.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));

    UUID currentTrain =
        db.sql("select active_train_id from rail_wagon where tenant_id=? and id=?")
            .params(tenant, cmd.wagonId())
            .query((rs, n) -> rs.getObject("active_train_id", UUID.class))
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));

    String err = RailDispatchValidator.validateCoupling(trainState, currentTrain, trainId);
    if (err != null) throw new ResponseStatusException(CONFLICT, err);

    int pos =
        cmd.position() != null
            ? cmd.position()
            : db.sql(
                    "select coalesce(max(consist_position), 0) + 1 from rail_wagon where tenant_id=? and active_train_id=?")
                .params(tenant, trainId)
                .query(Integer.class)
                .single();
    try {
      db.sql(
              "update rail_wagon set active_train_id=?, consist_position=? where tenant_id=? and id=?")
          .params(trainId, pos, tenant, cmd.wagonId())
          .update();
    } catch (DataIntegrityViolationException e) {
      throw new ResponseStatusException(CONFLICT, "Posição na composição já ocupada.");
    }
    return db.sql(
            """
            select id, code, kind, length_m, tare_kg, max_payload_kg, active_train_id, consist_position, container_code
            from rail_wagon where tenant_id=? and id=?
            """)
        .params(tenant, cmd.wagonId())
        .query(RailWagonView.class)
        .single();
  }

  @PostMapping("/transfers")
  @ResponseStatus(CREATED)
  RailTransferView recordTransfer(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader(value = "Idempotency-Key", required = false) UUID idempotencyKey,
      @Valid @RequestBody RailTransferCommand cmd) {
    authorize(jwt, tenant, true);
    if (cmd.fromMode().equals(cmd.toMode())) {
      throw new ResponseStatusException(
          BAD_REQUEST, "Origem e destino de transbordo devem diferir.");
    }
    UUID actor = UUID.fromString(jwt.getSubject());
    UUID termId = ensureSeedTerminal(tenant);
    long tariff = cmd.tariffCents() != null ? cmd.tariffCents() : 18500L;
    UUID key = idempotencyKey != null ? idempotencyKey : UUID.randomUUID();

    var receipt =
        journal.run(
            tenant,
            actor,
            key,
            "RailMultimodalTransfer",
            cmd.note(),
            cmd,
            () -> {
              if ("RAIL".equals(cmd.toMode()) && cmd.wagonId() != null) {
                try {
                  int updated =
                      db.sql(
                              "update rail_wagon set container_code=? where tenant_id=? and id=? and container_code is null")
                          .params(cmd.containerCode().trim(), tenant, cmd.wagonId())
                          .update();
                  if (updated == 0) {
                    throw new ResponseStatusException(
                        CONFLICT, "Vagão inexistente ou já ocupado por outro contêiner.");
                  }
                } catch (DataIntegrityViolationException e) {
                  throw new ResponseStatusException(
                      CONFLICT, "Contêiner já está carregado em outro vagão (sem duplicação).");
                }
              } else if ("RAIL".equals(cmd.fromMode())) {
                db.sql(
                        "update rail_wagon set container_code=null where tenant_id=? and container_code=?")
                    .params(tenant, cmd.containerCode().trim())
                    .update();
              }
              UUID id =
                  db.sql(
                          """
                          insert into rail_transfer(
                            tenant_id, terminal_id, container_code, from_mode, to_mode,
                            wagon_id, tariff_cents, status, note, actor
                          ) values (?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?, ?)
                          returning id
                          """)
                      .params(
                          tenant,
                          termId,
                          cmd.containerCode().trim(),
                          cmd.fromMode(),
                          cmd.toMode(),
                          cmd.wagonId(),
                          tariff,
                          cmd.note().trim(),
                          actor)
                      .query(UUID.class)
                      .single();
              return new Journal.Change(
                  id,
                  Map.of("from", cmd.fromMode()),
                  Map.of(
                      "to", cmd.toMode(), "container", cmd.containerCode(), "tariffCents", tariff));
            });

    return db.sql(
            """
            select id, container_code, from_mode, to_mode, wagon_id, tariff_cents, status, note, occurred_at
            from rail_transfer where tenant_id=? and id=?
            """)
        .params(tenant, receipt.id())
        .query(RailTransferView.class)
        .single();
  }

  private String encode(Object value) {
    try {
      return json.writeValueAsString(value);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException("JSON encode error", e);
    }
  }

  private <T> T decode(String raw, TypeReference<T> type) {
    try {
      return json.readValue(raw, type);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException("JSON decode error", e);
    }
  }
}
