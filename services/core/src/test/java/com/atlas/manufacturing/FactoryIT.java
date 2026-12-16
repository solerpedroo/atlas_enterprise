package com.atlas.manufacturing;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.OperationalDatabase;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;

class FactoryIT {
  @Test
  void referenceCalendars() throws Exception {
    for (boolean demo : new boolean[] {false, true}) {
      try (var database = new OperationalDatabase()) {
        var files = new java.util.ArrayList<>(java.util.List.of("identity", "stock", "network"));
        if (demo) files.add("demo");
        files.addAll(java.util.List.of("manufacturing", "factory", "factory"));
        var db = JdbcClient.create(database.open(files.toArray(String[]::new)));
        int n = demo ? 12 : 2;
        assertEquals(n, db.sql("select count(*) from machine").query(Integer.class).single());
        assertEquals(
            10 * n, db.sql("select count(*) from machine_shift").query(Integer.class).single());
        assertEquals(
            demo ? 2 : 1,
            db.sql(
                    "select count(*) from membership join site_grant using(tenant_id,subject) where role='SUPERVISOR'")
                .query(Integer.class)
                .single());
        assertEquals(
            demo ? 2 : 1,
            db.sql("select count(*) from factory_frame").query(Integer.class).single());
        assertEquals(
            n,
            db.sql(
                    "select sum(jsonb_array_length(machines)) from factory_frame where revision=1 and totals->>'pending'='0'")
                .query(Integer.class)
                .single());
        assertFalse(
            db.sql(
                    "select has_table_privilege('atlas_app','factory_frame','INSERT,UPDATE,DELETE') or has_function_privilege('atlas_app','record_factory(uuid,uuid,text,timestamptz)','EXECUTE')")
                .query(Boolean.class)
                .single());
        assertFalse(
            db.sql(
                    "select has_table_privilege('atlas_app','work_step','UPDATE') or has_table_privilege('atlas_app','work_order','DELETE') or has_column_privilege('atlas_app','schedule_run','input_hash','UPDATE')")
                .query(Boolean.class)
                .single());
      }
    }
  }
}
