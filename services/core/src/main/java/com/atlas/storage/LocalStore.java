package com.atlas.storage;

import static org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE;

import java.io.*;
import java.nio.file.*;
import java.util.UUID;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.*;
import org.springframework.web.server.ResponseStatusException;

@Component
class LocalStore implements ObjectsStore {
  private final Path root = Path.of("/var/lib/atlas");

  private Path path(UUID tenant, UUID id) {
    return root.resolve(tenant + "-" + id + ".csv");
  }

  public void put(UUID tenant, UUID id, byte[] bytes) {
    if (!TransactionSynchronizationManager.isActualTransactionActive())
      throw new IllegalStateException("transaction required");
    Path file = path(tenant, id);
    try {
      Files.createFile(file);
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
              if (status == STATUS_ROLLED_BACK) remove(tenant, id);
            }
          });
      Files.write(
          file,
          bytes,
          StandardOpenOption.WRITE,
          StandardOpenOption.SYNC,
          LinkOption.NOFOLLOW_LINKS);
    } catch (IOException e) {
      throw new ResponseStatusException(SERVICE_UNAVAILABLE);
    }
  }

  public byte[] get(UUID tenant, UUID id, int expectedLength) {
    try (var in = Files.newInputStream(path(tenant, id), LinkOption.NOFOLLOW_LINKS)) {
      byte[] bytes = in.readNBytes(expectedLength + 1);
      if (bytes.length != expectedLength) throw new ResponseStatusException(SERVICE_UNAVAILABLE);
      return bytes;
    } catch (IOException e) {
      throw new ResponseStatusException(SERVICE_UNAVAILABLE);
    }
  }

  public void remove(UUID tenant, UUID id) {
    try {
      Files.deleteIfExists(path(tenant, id));
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }
}
