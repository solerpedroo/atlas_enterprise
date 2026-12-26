package com.atlas.simulation;

import static org.springframework.http.HttpStatus.*;

import com.atlas.simulation.SimulationLab.SimScenarioCommand;
import com.atlas.simulation.SimulationValidation.*;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class SimulationInputs {
  private final JdbcClient db;
  private final ObjectMapper json;

  SimulationInputs(JdbcClient db, ObjectMapper json) {
    this.db = db;
    this.json = json;
  }

  /** Uses the same SimPy input contract as Simulation Lab. No changes to operational facts. */
  @Transactional(propagation = Propagation.MANDATORY)
  public UUID createFromLayout(UUID tenant, UUID actor, String name, String reason,
      UUID site, Set<UUID> machineIds) {
    if (machineIds.size() > 50) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    if (!machineIds.isEmpty()) {
      if (site == null || db.sql("""
          select count(*) from machine where tenant_id=:tenant and site_id=:site and id in (:ids)
          """).param("tenant", tenant).param("site",site).param("ids",machineIds)
          .query(Integer.class).single() != machineIds.size())
        throw new ResponseStatusException(UNPROCESSABLE_ENTITY, "Máquina fora da unidade do layout.");
    }
    String title = "Cenário · " + name;
    var cmd = new SimScenarioCommand(title.substring(0,Math.min(title.length(),120)),
        "CUSTOM",24,42,1,1,null,reason);
    return persist(tenant,actor,cmd,machineIds.isEmpty() ? null : machineIds.size());
  }

  UUID persist(UUID tenant, UUID actor, SimScenarioCommand cmd, Integer boundMachines) {
    String fp = operationalFingerprint(tenant);
    var snap = freezeOperationalSnapshot(tenant, cmd, boundMachines);
    if (!fp.equals(operationalFingerprint(tenant)))
      throw new ResponseStatusException(CONFLICT, "Entradas alteradas durante a leitura. Tente novamente.");
    try {
      return db.sql("""
          insert into sim_scenario(tenant_id,name,scenario_code,actor,horizon_hours,seed,replicas,
             operational_fingerprint,snapshot,reason)
          values(?,?,?,?,?,?,?,?,?::jsonb,?) returning id
          """).params(tenant,cmd.name(),cmd.scenarioCode(),actor,cmd.horizonHours(),cmd.seed(),
              cmd.replicas(),fp,json.writeValueAsString(snap),cmd.reason()).query(UUID.class).single();
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }

  String operationalFingerprint(UUID tenant) {
    String stockSig =
        db.sql(
                """
   select coalesce(string_agg(id::text||':'||physical||':'||reserved||':'||blocked||':'||version,',' order by id),'')
   from stock where tenant_id=?
   """)
            .param(tenant)
            .query(String.class)
            .single();
    String orderSig =
        db.sql(
                """
   select coalesce(string_agg(id::text||':'||stage||':'||version,',' order by id),'')
   from sales_order where tenant_id=? and stage not in ('DELIVERED','CANCELLED')
   """)
            .param(tenant)
            .query(String.class)
            .single();
    String laneSig =
        db.sql(
                """
   select coalesce(string_agg(id::text||':'||active||':'||cost_cents||':'||version,',' order by id),'')
   from lane where tenant_id=?
   """)
            .param(tenant)
            .query(String.class)
            .single();
    String machSig =
        db.sql(
                """
   select coalesce(string_agg(id::text||':'||capacity||':'||capacity_version,',' order by id),'')
   from machine where tenant_id=?
   """)
            .param(tenant)
            .query(String.class)
            .single();
    String offerSig =
        db.sql(
                """
   select coalesce(string_agg(id::text||':'||revision||':'||daily_limit||':'||unit_cents,',' order by id),'')
   from current_offer where tenant_id=?
   """)
            .param(tenant)
            .query(String.class)
            .single();
    return SimulationLab.sha256(stockSig + "|" + orderSig + "|" + laneSig + "|" + machSig + "|" + offerSig);
  }

  private static SimIntervention preset(String code, SimIntervention custom) {
    if ("CUSTOM".equals(code) && custom != null) return custom;
    return switch (code) {
      case "S01" -> new SimIntervention(48, null, 0, 0, 0, 100, 100, 0, false, false);
      case "S02" -> new SimIntervention(0, 24, 8, 0, 0, 100, 100, 0, false, false);
      case "S03" -> new SimIntervention(0, null, 0, 1, 4, 100, 100, 0, false, false);
      case "S04" -> new SimIntervention(0, null, 0, 0, 0, 140, 100, 0, false, false);
      case "S05" -> new SimIntervention(0, null, 0, 0, 0, 100, 70, 0, false, false);
      case "S06" -> new SimIntervention(0, null, 0, 0, 0, 100, 100, 12, false, false);
      case "S07" -> new SimIntervention(0, null, 0, 0, 0, 100, 100, 0, true, false);
      case "S08" -> new SimIntervention(48, 24, 8, 1, 4, 100, 100, 0, false, false);
      case "S09" -> new SimIntervention(0, null, 0, 0, 0, 100, 100, 0, false, true);
      default -> new SimIntervention(0, null, 0, 0, 0, 100, 100, 0, false, false);
    };
  }

  SimSnapshot freezeOperationalSnapshot(UUID tenant, SimScenarioCommand cmd, Integer boundMachines) {
    int liveStock =
        db.sql(
                "select coalesce(sum(greatest(0,physical-reserved-blocked)),0)::int from stock where tenant_id=?")
            .param(tenant)
            .query(Integer.class)
            .single();
    int liveMachines =
        db.sql("select count(*)::int from machine where tenant_id=?")
            .param(tenant)
            .query(Integer.class)
            .single();
    int liveVehicles =
        db.sql("select count(*)::int from fleet_resource where tenant_id=? and kind='VEHICLE'")
            .param(tenant)
            .query(Integer.class)
            .single();
    int liveBerths =
        db.sql("select count(*)::int from port_asset where tenant_id=? and kind='BERTH'")
            .param(tenant)
            .query(Integer.class)
            .single();
    int baseStock = Math.max(80, Math.min(2000, liveStock));
    int machCount = boundMachines == null ? Math.max(2, Math.min(20, liveMachines)) : boundMachines;
    int vehCount = Math.max(3, Math.min(20, liveVehicles));
    int berthCount = Math.max(2, Math.min(10, liveBerths));
    int oph = cmd.ordersPerHour() == null ? 1 : cmd.ordersPerHour();
    return new SimSnapshot(
        cmd.scenarioCode(),
        cmd.horizonHours(),
        cmd.seed(),
        cmd.replicas(),
        Math.max(1, Math.min(24, cmd.horizonHours() / 7)),
        400,
        oph,
        baseStock,
        4,
        machCount,
        4,
        vehCount,
        berthCount,
        4.0,
        18.0,
        2000,
        500,
        300,
        1500,
        preset(cmd.scenarioCode(), cmd.customIntervention()));
  }

}
