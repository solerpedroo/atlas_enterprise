package com.atlas.warehouse;

import com.google.zxing.*;
import com.google.zxing.qrcode.QRCodeWriter;
import java.util.*;

final class PackageCode {
  static String value(UUID id, int version) {
    return "ATLAS-HU-" + id + "-V" + version;
  }

  static List<String> rows(String value) {
    try {
      var pixels =
          new QRCodeWriter()
              .encode(
                  value, BarcodeFormat.QR_CODE, 0, 0, Map.of(EncodeHintType.ERROR_CORRECTION, "M"));
      var rows = new ArrayList<String>();
      for (int y = 0; y < pixels.getHeight(); y++) {
        var row = new StringBuilder();
        for (int x = 0; x < pixels.getWidth(); x++) row.append(pixels.get(x, y) ? '1' : '0');
        rows.add(row.toString());
      }
      return rows;
    } catch (WriterException ex) {
      throw new IllegalStateException(ex);
    }
  }
}
