import { expect, it } from "vitest";
import { share, perDelivery, kilometers } from "./transportMetrics";
it("distingue ausência de base de comparação de valor zero", () => {
  expect(share(0, 0)).toBe("N/A");
  expect(share(0, 2)).toBe("0%");
  expect(share(2, 3)).toBe("66,67%");
  expect(perDelivery(0, 0)).toBe("N/A");
});
it("converte metros e arredonda apenas a média final em BRL", () => {
  expect(kilometers(120)).toBe("0,12 km");
  expect(kilometers(1)).toBe("0,001 km");
  expect(perDelivery(2145, 2)).toMatch(/^R\$\s10,73$/);
});
