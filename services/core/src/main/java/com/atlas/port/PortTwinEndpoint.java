package com.atlas.port;

import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

/** Normalized operational snapshot for TWIN-05 Port Digital Twin. */
@RestController
@RequestMapping("/api/v1/port/twin")
class PortTwinEndpoint {
  private final JdbcClient db;
  private final PortAccess access;

  PortTwinEndpoint(JdbcClient db, PortAccess access) {
    this.db = db;
    this.access = access;
  }

  record BlockSpec(
      UUID id,
      String code,
      int bays,
      int rows,
      int tiers,
      int feet,
      int maxGrossG,
      int maxHeightMm) {}

  record AssetSpec(
      UUID id,
      String kind,
      String code,
      Integer lanes,
      Integer lengthMm,
      Integer liftG,
      Integer teu) {}

  record ContainerPose(
      UUID containerId,
      String code,
      int feet,
      int heightMm,
      int grossG,
      String stage,
      UUID blockId,
      String block,
      Integer bay,
      Integer row,
      Integer tier,
      UUID berthId,
      UUID craneId,
      UUID vesselId,
      UUID callId,
      boolean blocked) {}

  record GateTruck(
      UUID appointmentId,
      UUID gateId,
      String gate,
      int channel,
      String vehicle,
      String container,
      String position,
      Long queueNumber,
      Instant arrivedAt,
      Instant checkedAt) {}

  record BerthVessel(
      UUID callId,
      String callCode,
      UUID berthId,
      UUID craneId,
      UUID vesselId,
      String vessel,
      int lengthMm,
      int teu,
      Instant startsAt,
      Instant endsAt,
      String voyageStage) {}

  record PortTwinSnapshot(
      String sceneId,
      UUID siteId,
      String context,
      long revision,
      Instant time,
      List<BlockSpec> blocks,
      List<AssetSpec> assets,
      List<ContainerPose> containers,
      List<GateTruck> gateTrucks,
      List<BerthVessel> berthVessels) {}

  @GetMapping
  @Transactional(readOnly = true, timeout = 5)
  PortTwinSnapshot snapshot(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId) {
    access.require(jwt, tenant, siteId, false);
    long rev =
        db.sql(
                """
 select (select count(*) from terminal_move where tenant_id=? and site_id=?)
      + (select count(*) from gate_event where tenant_id=? and terminal_id=?)
      + (select count(*) from quay_booking where tenant_id=? and site_id=?)
      + (select count(*) from voyage_event where tenant_id=? and (origin_site_id=? or destination_site_id=?))
 """)
            .params(tenant, siteId, tenant, siteId, tenant, siteId, tenant, siteId, siteId)
            .query(Long.class)
            .single();
    var blocks =
        db.sql(
                "select id,code,bays,rows,tiers,feet,max_gross_g,max_height_mm from port_block where tenant_id=? and site_id=? order by code")
            .params(tenant, siteId)
            .query(BlockSpec.class)
            .list();
    var assets =
        db.sql(
                "select id,kind,code,lanes,length_mm,lift_g,teu from port_asset where tenant_id=? and site_id=? order by kind,code")
            .params(tenant, siteId)
            .query(AssetSpec.class)
            .list();
    var containers =
        db.sql(
                """
 select c.id container_id,c.code,c.feet,c.height_mm,c.gross_g,cc.stage,
 cc.block_id,b.code block,cc.bay,cc.row_no row,cc.tier,
 qb.berth_id,qb.crane_id,qb.vessel_id,cc.call_id,
 coalesce(exists(select from yard_slot u where u.tenant_id=c.tenant_id and u.site_id=c.site_id
 and u.block_id=cc.block_id and u.bay=cc.bay and u.row_no=cc.row_no and u.tier=cc.tier+1),false) blocked
 from port_container c join container_custody cc on cc.tenant_id=c.tenant_id and cc.container_id=c.id
 left join port_block b on b.tenant_id=cc.tenant_id and b.id=cc.block_id
 left join quay_booking qb on qb.tenant_id=cc.tenant_id and qb.call_id=cc.call_id
 where c.tenant_id=? and (c.site_id=? or cc.destination_site_id=?)
 order by c.code
 """)
            .params(tenant, siteId, siteId)
            .query(ContainerPose.class)
            .list();
    var trucks =
        db.sql(
                """
 select e.id appointment_id,e.gate_id,g.code gate,e.channel,v.code vehicle,c.code container,
 t.position,t.queue_number,t.arrived_at,t.checked_at
 from gate_transit t join export_appointment e on (e.tenant_id,e.id)=(t.tenant_id,t.appointment_id)
 join port_asset g on g.tenant_id=e.tenant_id and g.id=e.gate_id
 join fleet_resource v on v.tenant_id=e.tenant_id and v.id=e.vehicle_id
 join port_container c on c.tenant_id=e.tenant_id and c.id=e.container_id
 where e.tenant_id=? and e.terminal_id=? and t.gate_out_at is null
 order by g.code,e.channel,coalesce(t.queue_number,9999),e.starts_at
 """)
            .params(tenant, siteId)
            .query(GateTruck.class)
            .list();
    var vessels =
        db.sql(
                """
 select qb.call_id,pc.code call_code,qb.berth_id,qb.crane_id,qb.vessel_id,v.code vessel,
 v.length_mm,v.teu,qb.starts_at,qb.ends_at,
 case when exists(select from voyage_event e where e.tenant_id=qb.tenant_id and e.call_id=qb.call_id and e.kind='ARRIVE_DEST') then 'AT_DESTINATION'
      when exists(select from voyage_event e where e.tenant_id=qb.tenant_id and e.call_id=qb.call_id and e.kind='SAIL') then 'IN_TRANSIT'
      else 'AT_BERTH' end voyage_stage
 from quay_booking qb join port_call pc on pc.tenant_id=qb.tenant_id and pc.id=qb.call_id
 join port_asset v on v.tenant_id=qb.tenant_id and v.id=qb.vessel_id
 where qb.tenant_id=? and qb.site_id=?
 order by qb.starts_at,qb.call_id
 """)
            .params(tenant, siteId)
            .query(BerthVessel.class)
            .list();
    return new PortTwinSnapshot(
        "port-" + siteId,
        siteId,
        "OPERATIONAL",
        rev,
        Instant.now(),
        blocks,
        assets,
        containers,
        trucks,
        vessels);
  }
}
