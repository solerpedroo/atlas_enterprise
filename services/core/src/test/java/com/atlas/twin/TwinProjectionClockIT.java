package com.atlas.twin;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.OperationalDatabase;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

class TwinProjectionClockIT {
  private static long cursor(JdbcClient db, UUID site) {
    return db.sql("select coalesce(max(cursor_value),0) from twin_site_clock where site_id=?")
        .param(site)
        .query(Long.class)
        .single();
  }

  @Test
  void cursorFollowsCommitsNotRowCountOrAbortedTransactions() throws Exception {
    try (var database = new OperationalDatabase()) {
      var source = database.open("identity", "stock");
      var db = JdbcClient.create(source);
      var transaction = new TransactionTemplate(new DataSourceTransactionManager(source));
      transaction.setTimeout(8);
      var sites =
          db.sql("select id from site where code='FAB-01' order by tenant_id")
              .query(UUID.class)
              .list();
      assertEquals(2, sites.size());
      UUID a = sites.get(0);
      UUID b = sites.get(1);
      long startA = cursor(db, a);
      long startB = cursor(db, b);
      String change = "update warehouse_floor set revision=revision+1 where site_id=?";
      transaction.executeWithoutResult(
          status -> {
            assertEquals(
                2,
                db.sql(
                        """
            insert into warehouse_floor(tenant_id,site_id,width_mm,depth_mm,height_mm)
            select tenant_id,id,16000,14000,5000 from site where code='FAB-01'
            """)
                    .update());
            assertEquals(1, db.sql(change).param(a).update());
            assertEquals(startA, cursor(db, a));
            assertEquals(startB, cursor(db, b));
          });
      assertEquals(startA + 1, cursor(db, a));
      assertEquals(startB + 1, cursor(db, b));
      transaction.executeWithoutResult(
          status -> {
            assertEquals(1, db.sql(change).param(a).update());
            db.sql("set constraints all immediate").update();
            assertEquals(startA + 2, cursor(db, a));
            status.setRollbackOnly();
          });
      assertEquals(startA + 1, cursor(db, a));
      transaction.executeWithoutResult(
          status -> {
            assertEquals(1, db.sql(change).param(a).update());
            assertEquals(1, db.sql(change).param(a).update());
          });
      assertEquals(startA + 2, cursor(db, a));
      assertEquals(startB + 1, cursor(db, b));
      var denied =
          assertThrows(
              DataAccessException.class,
              () ->
                  db.sql("update twin_site_clock set cursor_value=99 where site_id=?")
                      .param(a)
                      .update());
      assertEquals(
          "42501",
          assertInstanceOf(java.sql.SQLException.class, denied.getMostSpecificCause())
              .getSQLState());
    }
  }
}
