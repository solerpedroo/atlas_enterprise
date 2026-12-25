package com.atlas.port;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.port.YardValidation.*;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/port/yard")
class PortYard {
  private final JdbcClient db;
  private final PortAccess access;
  private final Journal journal;
  private final ObjectMapper json;

  PortYard(JdbcClient db, PortAccess access, Journal journal, ObjectMapper json) {
    this.db = db;
    this.access = access;
    this.journal = journal;
    this.json = json;
  }

  record YardSlotView(
      UUID blockId,
      String block,
      int bay,
      int row,
      int tier,
      UUID containerId,
      String container,
      int feet,
      int heightMm,
      int grossG,
      Instant placedAt,
      boolean blocked) {}

  record TerminalMoveView(
      UUID id,
      UUID containerId,
      String container,
      String kind,
      String fromStage,
      String toStage,
      String fromBlock,
      Integer fromBay,
      Integer fromRow,
      Integer fromTier,
      String toBlock,
      Integer toBay,
      Integer toRow,
      Integer toTier,
      String reason,
      Instant occurredAt) {}

  record GateOutCommand(
      @NotNull UUID siteId,
      @NotNull UUID appointmentId,
      @NotNull UUID blockId,
      @Min(1) @Max(100) int bay,
      @Min(1) @Max(32) int row,
      @Min(1) @Max(10) int tier,
      @NotBlank @Size(max = 200) String reason) {}

  record StoreCommand(
      @NotNull UUID siteId,
      @NotNull UUID containerId,
      @NotNull UUID blockId,
      @Min(1) @Max(100) int bay,
      @Min(1) @Max(32) int row,
      @Min(1) @Max(10) int tier,
      @NotBlank @Size(max = 200) String reason) {}

  record RehandleCommand(
      @NotNull UUID siteId,
      @NotNull UUID containerId,
      @NotNull UUID targetBlockId,
      @Min(1) @Max(100) int targetBay,
      @Min(1) @Max(32) int targetRow,
      @Min(1) @Max(10) int targetTier,
      @NotBlank @Size(max = 200) String reason) {}

  record YardTaskRequest(
      @NotNull @Pattern(regexp = "STORE|RETRIEVE") String kind, @NotNull UUID containerId) {}

  record YardPlanRequest(
      @NotNull UUID siteId,
      @NotEmpty @Size(max = 100) List<@NotNull @Valid YardTaskRequest> tasks,
      @Min(100) @Max(10000) int timeLimitMs,
      @NotBlank @Size(max = 200) String reason) {}

  record YardRunView(
      UUID id,
      String state,
      Instant createdAt,
      Instant finishedAt,
      String inputHash,
      YardPlan result) {}

  record RunRow(
      UUID id,
      String state,
      Instant createdAt,
      Instant finishedAt,
      String inputHash,
      String result) {}

  record SlotRow(UUID blockId, int bay, int rowNo, int tier) {}

  record GateInfo(UUID containerId) {}

  record BlockData(
      String code, int bays, int rows, int tiers, int feet, int maxGrossG, int maxHeightMm) {}

  record ContainerData(
      UUID id,
      String code,
      int feet,
      int heightMm,
      int grossG,
      String block,
      Integer bay,
      Integer rowNo,
      Integer tier) {}

  record Event(UUID eventId, String digest) {}

  record Tariff(int version, long handlingCents, long storageDayCents, long waitHourCents) {}

  private Tariff currentTariff(UUID tenant, UUID site) {
    return db.sql(
            """
 select version,handling_cents,storage_day_cents,wait_hour_cents from port_tariff
 where tenant_id=? and site_id=? order by version desc limit 1
 """)
        .params(tenant, site)
        .query(Tariff.class)
        .optional()
        .orElse(new Tariff(1, 15000, 5000, 8000));
  }

  private void chargeHandling(
      UUID tenant, UUID site, UUID containerId, UUID moveId, UUID actor, String note) {
    var t = currentTariff(tenant, site);
    db.sql(
            """
 insert into port_charge(tenant_id,site_id,container_id,move_id,category,tariff_version,quantity,unit_cents,amount_cents,note,actor)
 values(?,?,?,?,'HANDLING',?,1,?,?,?,?)
 """)
        .params(
            tenant,
            site,
            containerId,
            moveId,
            t.version,
            t.handlingCents,
            t.handlingCents,
            note,
            actor)
        .update();
  }

  private int offset(int page) {
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return page * 50;
  }

  private void lockYard(UUID tenant, UUID site) {
    db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
        .param("yard:" + tenant + ":" + site)
        .query((rs, i) -> true)
        .single();
    access.lockTerminal(tenant, site);
  }

  @GetMapping("/slots")
  @Transactional(readOnly = true, timeout = 5)
  List<YardSlotView> slots(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(required = false) UUID blockId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            """
 select s.block_id,b.code block,s.bay,s.row_no row,s.tier,s.container_id,c.code container,
 c.feet,c.height_mm,c.gross_g,s.placed_at,
 exists(select from yard_slot u where u.tenant_id=s.tenant_id and u.site_id=s.site_id
 and u.block_id=s.block_id and u.bay=s.bay and u.row_no=s.row_no and u.tier=s.tier+1) blocked
 from yard_slot s join port_block b on b.tenant_id=s.tenant_id and b.id=s.block_id
 join port_container c on c.tenant_id=s.tenant_id and c.id=s.container_id
 where s.tenant_id=? and s.site_id=? and (?::uuid is null or s.block_id=?)
 order by b.code,s.bay,s.row_no,s.tier limit 50 offset ?
 """)
        .params(tenant, siteId, blockId, blockId, offset(page))
        .query(YardSlotView.class)
        .list();
  }

  @GetMapping("/moves")
  @Transactional(readOnly = true, timeout = 5)
  List<TerminalMoveView> moves(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            """
 select m.id,m.container_id,c.code container,m.kind,m.from_stage,m.to_stage,
 fb.code from_block,m.from_bay,m.from_row,m.from_tier,
 tb.code to_block,m.to_bay,m.to_row,m.to_tier,m.reason,m.occurred_at
 from terminal_move m join port_container c on c.tenant_id=m.tenant_id and c.id=m.container_id
 left join port_block fb on fb.tenant_id=m.tenant_id and fb.id=m.from_block_id
 left join port_block tb on tb.tenant_id=m.tenant_id and tb.id=m.to_block_id
 where m.tenant_id=? and m.site_id=?
 order by m.occurred_at desc,m.id limit 50 offset ?
 """)
        .params(tenant, siteId, offset(page))
        .query(TerminalMoveView.class)
        .list();
  }

  @PostMapping("/gate-out")
  @Transactional(timeout = 10)
  Journal.Receipt gateOut(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody GateOutCommand cmd) {
    var actor = access.require(jwt, tenant, cmd.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "ContainerMoved",
        cmd.reason,
        cmd,
        () -> {
          lockYard(tenant, cmd.siteId);
          var info =
              db.sql(
                      """
 select container_id from export_appointment
 where tenant_id=? and terminal_id=? and id=? and state='SCHEDULED'
 """)
                  .params(tenant, cmd.siteId, cmd.appointmentId)
                  .query(GateInfo.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          db.sql(
                  "insert into gate_event(tenant_id,terminal_id,appointment_id,actor,kind) values(?,?,?,?,'GATE_OUT')")
              .params(tenant, cmd.siteId, cmd.appointmentId, actor)
              .update();
          db.sql(
                  """
 insert into yard_slot(tenant_id,site_id,block_id,bay,row_no,tier,container_id,actor)
 values(?,?,?,?,?,?,?,?)
 """)
              .params(
                  tenant,
                  cmd.siteId,
                  cmd.blockId,
                  cmd.bay,
                  cmd.row,
                  cmd.tier,
                  info.containerId,
                  actor)
              .update();
          var moveId =
              db.sql(
                      """
 insert into terminal_move(tenant_id,site_id,container_id,kind,from_stage,to_stage,
 to_block_id,to_bay,to_row,to_tier,appointment_id,actor,reason)
 values(?,?,?,'GATE_IN_YARD','AT_GATE','IN_YARD',?,?,?,?,?,?,?) returning id
 """)
                  .params(
                      tenant,
                      cmd.siteId,
                      info.containerId,
                      cmd.blockId,
                      cmd.bay,
                      cmd.row,
                      cmd.tier,
                      cmd.appointmentId,
                      actor,
                      cmd.reason.trim())
                  .query(UUID.class)
                  .single();
          chargeHandling(
              tenant, cmd.siteId, info.containerId, moveId, actor, "Entrada no pátio via portão");
          Long waitSeconds =
              db.sql(
                      """
 select greatest(0,extract(epoch from o.occurred_at - a.occurred_at))::bigint
 from gate_event a join gate_event o on o.tenant_id=a.tenant_id and o.appointment_id=a.appointment_id
 where a.tenant_id=? and a.appointment_id=? and a.kind='ARRIVE' and o.kind='GATE_OUT'
 """)
                  .params(tenant, cmd.appointmentId)
                  .query(Long.class)
                  .optional()
                  .orElse(0L);
          if (waitSeconds >= 60) {
            var tariff = currentTariff(tenant, cmd.siteId);
            int hours = (int) Math.max(1, (waitSeconds + 3599) / 3600);
            db.sql(
                    """
 insert into port_charge(tenant_id,site_id,container_id,move_id,category,tariff_version,quantity,unit_cents,amount_cents,note,actor)
 values(?,?,?,?,'WAITING',?,?,?,?,?,?)
 """)
                .params(
                    tenant,
                    cmd.siteId,
                    info.containerId,
                    moveId,
                    tariff.version,
                    hours,
                    tariff.waitHourCents,
                    hours * tariff.waitHourCents,
                    "Espera de caminhão na fila do portão",
                    actor)
                .update();
          }
          emitMove(tenant, moveId, key, cmd.siteId, info.containerId, "GATE_IN_YARD", "IN_YARD");
          return new Journal.Change(moveId, null, new Journal.Receipt(moveId));
        });
  }

  @PostMapping("/store")
  @Transactional(timeout = 10)
  Journal.Receipt store(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody StoreCommand cmd) {
    var actor = access.require(jwt, tenant, cmd.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "ContainerMoved",
        cmd.reason,
        cmd,
        () -> {
          lockYard(tenant, cmd.siteId);
          if (!db.sql(
                  """
 select exists(select from port_container c where c.tenant_id=? and c.site_id=? and c.id=?)
 and not exists(select from export_appointment e where e.tenant_id=? and e.container_id=? and e.state='SCHEDULED')
 and not exists(select from terminal_move m where m.tenant_id=? and m.container_id=?)
 """)
              .params(
                  tenant,
                  cmd.siteId,
                  cmd.containerId,
                  tenant,
                  cmd.containerId,
                  tenant,
                  cmd.containerId)
              .query(Boolean.class)
              .single()) throw new ResponseStatusException(CONFLICT);
          db.sql(
                  """
 insert into yard_slot(tenant_id,site_id,block_id,bay,row_no,tier,container_id,actor)
 values(?,?,?,?,?,?,?,?)
 """)
              .params(
                  tenant,
                  cmd.siteId,
                  cmd.blockId,
                  cmd.bay,
                  cmd.row,
                  cmd.tier,
                  cmd.containerId,
                  actor)
              .update();
          var moveId =
              db.sql(
                      """
 insert into terminal_move(tenant_id,site_id,container_id,kind,from_stage,to_stage,
 to_block_id,to_bay,to_row,to_tier,actor,reason)
 values(?,?,?,'STORE_DIRECT','REGISTERED','IN_YARD',?,?,?,?,?,?) returning id
 """)
                  .params(
                      tenant,
                      cmd.siteId,
                      cmd.containerId,
                      cmd.blockId,
                      cmd.bay,
                      cmd.row,
                      cmd.tier,
                      actor,
                      cmd.reason.trim())
                  .query(UUID.class)
                  .single();
          chargeHandling(
              tenant, cmd.siteId, cmd.containerId, moveId, actor, "Armazenagem direta no pátio");
          emitMove(tenant, moveId, key, cmd.siteId, cmd.containerId, "STORE_DIRECT", "IN_YARD");
          return new Journal.Change(moveId, null, new Journal.Receipt(moveId));
        });
  }

  @PostMapping("/rehandle")
  @Transactional(timeout = 10)
  Journal.Receipt rehandle(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody RehandleCommand cmd) {
    var actor = access.require(jwt, tenant, cmd.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "ContainerMoved",
        cmd.reason,
        cmd,
        () -> {
          lockYard(tenant, cmd.siteId);
          var from =
              db.sql(
                      """
 select block_id,bay,row_no,tier from yard_slot
 where tenant_id=? and site_id=? and container_id=? for update
 """)
                  .params(tenant, cmd.siteId, cmd.containerId)
                  .query(SlotRow.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if (from.blockId.equals(cmd.targetBlockId)
              && from.bay == cmd.targetBay
              && from.rowNo == cmd.targetRow
              && from.tier == cmd.targetTier)
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          db.sql("delete from yard_slot where tenant_id=? and site_id=? and container_id=?")
              .params(tenant, cmd.siteId, cmd.containerId)
              .update();
          db.sql(
                  """
 insert into yard_slot(tenant_id,site_id,block_id,bay,row_no,tier,container_id,actor)
 values(?,?,?,?,?,?,?,?)
 """)
              .params(
                  tenant,
                  cmd.siteId,
                  cmd.targetBlockId,
                  cmd.targetBay,
                  cmd.targetRow,
                  cmd.targetTier,
                  cmd.containerId,
                  actor)
              .update();
          var moveId =
              db.sql(
                      """
 insert into terminal_move(tenant_id,site_id,container_id,kind,from_stage,to_stage,
 from_block_id,from_bay,from_row,from_tier,to_block_id,to_bay,to_row,to_tier,actor,reason)
 values(?,?,?,'REHANDLE','IN_YARD','IN_YARD',?,?,?,?,?,?,?,?,?,?) returning id
 """)
                  .params(
                      tenant,
                      cmd.siteId,
                      cmd.containerId,
                      from.blockId,
                      from.bay,
                      from.rowNo,
                      from.tier,
                      cmd.targetBlockId,
                      cmd.targetBay,
                      cmd.targetRow,
                      cmd.targetTier,
                      actor,
                      cmd.reason.trim())
                  .query(UUID.class)
                  .single();
          chargeHandling(
              tenant, cmd.siteId, cmd.containerId, moveId, actor, "Rearranjo de pilha no pátio");
          emitMove(tenant, moveId, key, cmd.siteId, cmd.containerId, "REHANDLE", "IN_YARD");
          return new Journal.Change(moveId, null, new Journal.Receipt(moveId));
        });
  }

  private void emitMove(
      UUID tenant,
      UUID moveId,
      UUID key,
      UUID siteId,
      UUID containerId,
      String kind,
      String stage) {
    db.sql(
            """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,1,'ContainerMoved',current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('siteId',?::uuid,'containerId',?::uuid,'kind',?::text,'stage',?::text))
 """)
        .params(tenant, moveId, key, siteId, containerId, kind, stage)
        .update();
  }

  @GetMapping("/plans")
  @Transactional(readOnly = true, timeout = 5)
  List<YardRunView> plans(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db
        .sql(
            """
 select id,state,created_at,finished_at,input_hash,result::text result from yard_run
 where tenant_id=? and site_id=? order by created_at desc,id limit 10 offset ?
 """)
        .params(tenant, siteId, page * 10)
        .query(RunRow.class)
        .list()
        .stream()
        .map(
            r ->
                new YardRunView(
                    r.id,
                    r.state,
                    r.createdAt,
                    r.finishedAt,
                    r.inputHash,
                    r.result == null ? null : parsePlan(r.result)))
        .toList();
  }

  private YardPlan parsePlan(String raw) {
    try {
      return json.readValue(raw, YardPlan.class);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException("invalid yard plan history", e);
    }
  }

  @PostMapping("/plans")
  @Transactional(timeout = 10)
  Journal.Receipt computePlan(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody YardPlanRequest req) {
    var actor = access.require(jwt, tenant, req.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "YardRequested",
        req.reason,
        req,
        () -> {
          lockYard(tenant, req.siteId);
          if (db.sql(
                  "select exists(select from yard_run where tenant_id=? and site_id=? and state='QUEUED')")
              .params(tenant, req.siteId)
              .query(Boolean.class)
              .single()) throw new ResponseStatusException(CONFLICT);
          var blocks =
              db
                  .sql(
                      """
 select code,bays,rows,tiers,feet,max_gross_g,max_height_mm from port_block
 where tenant_id=? and site_id=? order by code limit 65
 """)
                  .params(tenant, req.siteId)
                  .query(BlockData.class)
                  .list()
                  .stream()
                  .map(
                      b ->
                          new YardBlock(
                              b.code, b.bays, b.rows, b.tiers, b.feet, b.maxGrossG, b.maxHeightMm))
                  .toList();
          if (blocks.isEmpty() || blocks.size() > 64)
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          var taskIds =
              req.tasks.stream()
                  .map(YardTaskRequest::containerId)
                  .collect(java.util.stream.Collectors.toSet());
          var allBoxes =
              db.sql(
                      """
 select c.id,c.code,c.feet,c.height_mm,c.gross_g,b.code block,s.bay,s.row_no,s.tier
 from port_container c left join yard_slot s on s.tenant_id=c.tenant_id and s.container_id=c.id
 left join port_block b on b.tenant_id=s.tenant_id and b.id=s.block_id
 where c.tenant_id=? and c.site_id=? and (s.container_id is not null or c.id=any(string_to_array(?,',')::uuid[]))
 order by c.code limit 10001
 """)
                  .params(
                      tenant,
                      req.siteId,
                      String.join(",", taskIds.stream().map(UUID::toString).toList()))
                  .query(ContainerData.class)
                  .list();
          if (allBoxes.size() > 10000) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          Map<UUID, ContainerData> byId = new HashMap<>();
          for (var c : allBoxes) byId.put(c.id, c);
          var units =
              allBoxes.stream()
                  .map(
                      c ->
                          new YardUnit(
                              c.code,
                              c.feet,
                              c.heightMm,
                              c.grossG,
                              c.block == null
                                  ? null
                                  : new YardPosition(c.block, c.bay, c.rowNo, c.tier)))
                  .toList();
          List<YardTask> tasks = new ArrayList<>();
          Set<String> stored = new HashSet<>();
          Set<String> seen = new HashSet<>();
          for (var u : units) {
            if (u.position() != null) {
              stored.add(u.id());
              seen.add(u.id());
            }
          }
          for (var t : req.tasks) {
            var box = byId.get(t.containerId);
            if (box == null) throw new ResponseStatusException(NOT_FOUND);
            if ("STORE".equals(t.kind)) {
              if (!seen.add(box.code)) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
              stored.add(box.code);
            } else {
              if (!stored.remove(box.code)) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
            }
            tasks.add(new YardTask(t.kind, box.code));
          }
          var input = new YardInput(blocks, units, tasks, req.timeLimitMs);
          UUID id = UUID.randomUUID();
          try {
            String snapshot = json.writeValueAsString(input);
            if (snapshot.length() > 1048576)
              throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
            var event =
                db.sql(
                        """
 with data as(select ?::text snapshot)
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 select ?,?,1,'YardRequested',current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('snapshot',snapshot,'inputHash',encode(sha256(convert_to(snapshot,'UTF8')),'hex')) from data
 returning event_id,payload->>'inputHash' digest
 """)
                    .params(snapshot, tenant, id, key)
                    .query(Event.class)
                    .single();
            db.sql(
                    "insert into yard_run(tenant_id,id,site_id,actor,request_event,input_hash) values(?,?,?,?,?,?)")
                .params(tenant, id, req.siteId, actor, event.eventId, event.digest)
                .update();
            return new Journal.Change(
                id, null, Map.of("id", id, "inputHash", event.digest, "siteId", req.siteId));
          } catch (JsonProcessingException e) {
            throw new IllegalStateException("yard snapshot", e);
          }
        });
  }
}
