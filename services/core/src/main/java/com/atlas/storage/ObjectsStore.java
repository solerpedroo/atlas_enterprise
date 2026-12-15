package com.atlas.storage;

import java.util.UUID;

public interface ObjectsStore {
  void put(UUID tenant, UUID id, byte[] bytes);

  byte[] get(UUID tenant, UUID id, int expectedLength);

  void remove(UUID tenant, UUID id);
}
