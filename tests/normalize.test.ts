import assert from "node:assert/strict";
import test from "node:test";
import { findAmbiguousMatch, findObviousMatch, inferCategory, normalizeName } from "../lib/domain/normalize.ts";

const stores = [
  { id: "1", displayName: "Mercator Škofja Loka", normalizedName: normalizeName("Mercator Škofja Loka"), aliases: ["Mercator ŠL"] },
  { id: "2", displayName: "Tosama", normalizedName: "tosama", aliases: [] },
];

test("normalizes Slovenian diacritics and case", () => {
  assert.equal(normalizeName("  Mercator ŠKOFJA-loka "), "mercator skofja loka");
});
test("silently matches obvious store variants and aliases", () => {
  assert.equal(findObviousMatch("mercator", stores)?.id, "1");
  assert.equal(findObviousMatch("Mercator ŠL", stores)?.id, "1");
  assert.equal(findObviousMatch("TOSAMA", stores)?.id, "2");
});
test("ambiguous item names are queued, not merged", () => {
  const items = [{ id: "1", displayName: "To.to plenice", normalizedName: normalizeName("To.to plenice"), aliases: [] }];
  const match = findAmbiguousMatch("plenice 3", items);
  assert.equal(match?.candidate.id, "1");
  assert.ok((match?.score ?? 0) >= 0.55);
});
test("infers household categories", () => {
  assert.equal(inferCategory("Mleko 1 l"), "Mlečni izdelki");
  assert.equal(inferCategory("Plenice"), "Otroci");
  assert.equal(inferCategory("Pralni prašek"), "Dom in čiščenje");
});
