package com.atlas.warehouse;

import static org.junit.jupiter.api.Assertions.*;

import com.google.zxing.*;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class PackingTest {
  @Test
  void exactFitAndLimits() {
    var pair = List.of(new UnitFit.Item(40, 50, 60, 700, 700, 2));
    assertEquals(1500, UnitFit.gross(40, 100, 60, 100, 1500, false, pair));
    assertThrows(
        ResponseStatusException.class, () -> UnitFit.gross(40, 100, 60, 100, 1499, false, pair));
    assertThrows(
        ResponseStatusException.class, () -> UnitFit.gross(40, 100, 60, 100, 1500, true, pair));
    assertThrows(
        ResponseStatusException.class,
        () ->
            UnitFit.gross(
                40, 100, 60, 100, 1500, false, List.of(new UnitFit.Item(40, 50, 60, 700, 699, 2))));
    assertEquals(1500, UnitFit.gross(80, 50, 60, 100, 1500, true, pair));
    assertThrows(
        ResponseStatusException.class, () -> UnitFit.gross(79, 50, 60, 100, 1500, true, pair));
  }

  @Test
  void combineOnlyIdenticalHandlingProfiles() {
    var a = new UnitFit.Item(100, 100, 100, 100, 200, 8);
    var b = new UnitFit.Item(100, 100, 100, 100, 200, 4);
    assertEquals(1260, UnitFit.gross(200, 300, 200, 60, 1260, false, List.of(a, b)));
    assertThrows(
        ResponseStatusException.class,
        () ->
            UnitFit.gross(
                200,
                300,
                200,
                60,
                1260,
                false,
                List.of(a, new UnitFit.Item(100, 100, 100, 100, 199, 4))));
  }

  @Test
  void offlineQrRoundtrip() throws Exception {
    // Includes 869668f8-3af3-bb56-2d50-c1da048efcd4, missed by the detector with ECC L.
    var source = new Random(42);
    for (int i = 0; i < 400; i++) checkLabel(new UUID(source.nextLong(), source.nextLong()));
  }

  private void checkLabel(UUID id) throws Exception {
    var value = PackageCode.value(id, 1);
    var rows = PackageCode.rows(value);
    int n = rows.size() * 6;
    int[] pixels = new int[n * n];
    for (int i = 0; i < pixels.length; i++)
      pixels[i] = rows.get(i / n / 6).charAt(i % n / 6) == '1' ? 0 : 0xffffff;
    var input = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(n, n, pixels)));
    assertEquals(value, new QRCodeReader().decode(input).getText());
  }
}
