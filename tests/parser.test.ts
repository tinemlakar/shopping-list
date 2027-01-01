import assert from "node:assert/strict";
import test from "node:test";
import { parseItemText } from "../lib/domain/parser.ts";

test("parses multiplier and package size", () => {
  assert.deepEqual(parseItemText("2x mleko 1 l"), {
    originalText: "2x mleko 1 l", displayName: "Mleko 1 l", quantity: 2, unit: "kos", urgent: false, storeHint: null,
  });
});
test("parses leading weight", () => {
  const parsed = parseItemText("500 g skute");
  assert.equal(parsed.displayName, "Skute");
  assert.equal(parsed.quantity, 500);
  assert.equal(parsed.unit, "g");
});
test("parses Slovenian package count", () => {
  const parsed = parseItemText("3 paketi plenic");
  assert.equal(parsed.displayName, "Plenic");
  assert.equal(parsed.quantity, 3);
  assert.equal(parsed.unit, "paketi");
});
test("parses urgent marker and preserves original", () => {
  const parsed = parseItemText("nujno: robčki");
  assert.equal(parsed.originalText, "nujno: robčki");
  assert.equal(parsed.displayName, "Robčki");
  assert.equal(parsed.urgent, true);
});
test("extracts a store hint", () => {
  const parsed = parseItemText("plenice za Tosamo");
  assert.equal(parsed.displayName, "Plenice");
  assert.equal(parsed.storeHint, "Tosamo");
});
