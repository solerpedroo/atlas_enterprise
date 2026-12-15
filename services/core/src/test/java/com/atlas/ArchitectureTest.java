package com.atlas;

import org.junit.jupiter.api.Test;
import org.springframework.modulith.core.ApplicationModules;

class ArchitectureTest {
  @Test
  void verifyBoundaries() {
    ApplicationModules.of(Atlas.class).verify();
  }
}
