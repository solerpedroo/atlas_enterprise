package com.atlas.manufacturing;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.OperationalDatabase;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;

class MaterialsIT {
  @Test
  void snapshotFromSeed() throws Exception {
    try (var database = new OperationalDatabase()) {
      var db =
          JdbcClient.create(
              database.open(
                  "identity",
                  "stock",
                  "network",
                  "demo",
                  "procurement",
                  "planner",
                  "manufacturing",
                  "manufacturing"));
      var mapper = new ObjectMapper();
      var snapshot =
          db.sql(
                  """
    select material_snapshot(w.tenant_id,w.id,p.id,14,'10000000-0000-4000-8000-000000000001')::text
    from site w join product p using(tenant_id) where w.code='FAB-01' and p.sku='KIT-A'
    and w.tenant_id='20000000-0000-4000-8000-000000000001'
    """)
              .query(String.class)
              .single();
      var items = mapper.readTree(snapshot).required("items");
      assertEquals(3, items.size());
      assertEquals(10, items.at("/0/lots/0/free").intValue());
      assertEquals(5, items.at("/1/lots/0/free").intValue());
      assertEquals(2, items.at("/2/recipes/0/components/COMP-A").intValue());
      assertEquals(1, items.at("/2/recipes/0/components/COMP-B").intValue());
      assertFalse(
          db.sql(
                  "select has_table_privilege('atlas_app','bom_component','UPDATE') or has_table_privilege('atlas_app','bom_version','DELETE')")
              .query(Boolean.class)
              .single());
    }
  }
}
