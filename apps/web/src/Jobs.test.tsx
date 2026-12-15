import { expect, test } from "vitest";
import { parseMasses } from "./Jobs";
test("preserva gramas inteiras", () =>
  expect(parseMasses("1, 25,1000000000")).toEqual([1, 25, 1000000000]));
test.each([
  "",
  "-1",
  "1.2",
  "1e3",
  "0",
  "1000000001",
  "1,",
  Array(101).fill("1").join(","),
])("rejeita entrada inválida %s", (value) =>
  expect(() => parseMasses(value)).toThrow(),
);
