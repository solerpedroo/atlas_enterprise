package com.atlas.warehouse;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.OperationalDatabase;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;

class WarehouseIT {
  @Test
  void repeatableLayoutAndLedgerConstraints() throws Exception {
    try (var database = new OperationalDatabase()) {
      var db =
          JdbcClient.create(
              database.open("identity", "stock", "network", "demo", "warehouse", "warehouse"));
      assertEquals(
          120,
          db.sql(
                  "select count(*) from warehouse_place p join organization o on o.id=p.tenant_id where o.name='Atlas Demo Industries' and p.kind='BIN'")
              .query(Integer.class)
              .single());
      var tenant = java.util.UUID.fromString("20000000-0000-4000-8000-000000000001");
      var bin =
          db.sql(
                  "select p.id from warehouse_place p join site s on s.id=p.site_id and s.tenant_id=p.tenant_id where p.tenant_id=? and p.code='R1-N1' and s.code='FAB-01'")
              .param(tenant)
              .query(java.util.UUID.class)
              .single();
      var stock =
          db.sql(
                  """
   insert into stock(tenant_id,site_id,location_id,lot_id)
   select b.tenant_id,b.site_id,b.id,l.id from warehouse_place b join inventory_lot l using(tenant_id)
   join product p on p.tenant_id=l.tenant_id and p.id=l.product_id where b.tenant_id=? and b.id=? and p.sku='COMP-B' returning id
   """)
              .params(tenant, bin)
              .query(java.util.UUID.class)
              .single();
      var movement =
          "insert into stock_movement(tenant_id,stock_id,reference,kind,physical_delta,reason) values(?,?,gen_random_uuid(),'RECEIVE',?,'Teste de posição')";
      db.sql(movement).params(tenant, stock, 833).update();
      assertThrows(
          DataIntegrityViolationException.class,
          () -> db.sql(movement).params(tenant, stock, 1).update());
      assertEquals(
          499800,
          db.sql("select mass_g from warehouse_load where stock_id=?")
              .param(stock)
              .query(Integer.class)
              .single());
      assertThrows(
          DataIntegrityViolationException.class,
          () ->
              db.sql("update product set mass_g=601 where tenant_id=? and sku='COMP-B'")
                  .param(tenant)
                  .update());
      assertThrows(
          DataIntegrityViolationException.class,
          () ->
              db.sql("update warehouse_place set max_mass_g=650000 where id=?")
                  .param(bin)
                  .update());
      assertThrows(
          DataIntegrityViolationException.class,
          () ->
              db.sql("update warehouse_floor set width_mm=3000 where tenant_id=?")
                  .param(tenant)
                  .update());
      assertThrows(
          DataIntegrityViolationException.class,
          () ->
              db.sql("update warehouse_place set x_mm=200 where code='D-01' and tenant_id=?")
                  .param(tenant)
                  .update());
      assertEquals(
          0,
          db.sql("select physical_gap from reconciliation where id=?")
              .param(stock)
              .query(Integer.class)
              .single());
    }
  }
}
