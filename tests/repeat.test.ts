import assert from "node:assert/strict";
import test from "node:test";
import { buildRepeatDraft, calendarDayInTimezone } from "../lib/domain/repeat.ts";
import type { CanonicalItem, PurchaseEvent } from "../lib/domain/types.ts";

const items = [
  { id: "milk", isRecurring: true },
  { id: "chocolate", isRecurring: false },
 ] as unknown as CanonicalItem[];
const purchases = [
  { id: "p1", itemId: "milk", displayName: "Mleko", quantity: 1, unit: "kos", storeId: "mercator", storeName: "Mercator", calendarDay: "2026-12-31" },
  { id: "p2", itemId: "milk", displayName: "Mleko", quantity: 1, unit: "kos", storeId: "mercator", storeName: "Mercator", calendarDay: "2026-12-31" },
  { id: "p3", itemId: "chocolate", displayName: "Čokolada", quantity: 1, unit: "kos", storeId: "lidl", storeName: "Lidl", calendarDay: "2026-12-31" },
  { id: "p4", itemId: "milk", displayName: "Mleko", quantity: 9, unit: "kos", storeId: "mercator", storeName: "Mercator", calendarDay: "2026-12-30" },
 ] as unknown as PurchaseEvent[];

test("repeat draft includes whole day across stores", () => {
  const draft = buildRepeatDraft("2026-12-31", purchases, items);
  assert.equal(draft.length, 2);
  assert.deepEqual(draft.map((line) => line.storeName).sort(), ["Lidl", "Mercator"]);
});
test("recurring items are preselected and one-offs are not", () => {
  const draft = buildRepeatDraft("2026-12-31", purchases, items);
  assert.equal(draft.find((line) => line.itemId === "milk")?.selected, true);
  assert.equal(draft.find((line) => line.itemId === "milk")?.quantity, 2);
  assert.equal(draft.find((line) => line.itemId === "chocolate")?.selected, false);
});
test("calendar day uses household timezone", () => {
  assert.equal(calendarDayInTimezone(new Date("2026-12-31T23:30:00Z"), "Europe/Ljubljana"), "2027-01-01");
});
