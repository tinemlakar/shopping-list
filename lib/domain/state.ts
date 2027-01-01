import { inferCategory, normalizeName } from "./normalize";
import { calendarDayInTimezone } from "./repeat";
import type { CanonicalItem, HouseholdState, PurchaseEvent, Store } from "./types";

export function uid(prefix = "id"): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2);
  return `${prefix}_${random}`;
}
export function nowIso(): string { return new Date().toISOString(); }

export function emptyState(): HouseholdState {
  return {
    version: 1,
    householdName: "Naše gospodinjstvo",
    timezone: "Europe/Ljubljana",
    locale: "sl",
    currentMemberId: "member_tine",
    members: [
      { id: "member_tine", displayName: "Tine" },
      { id: "member_partner", displayName: "Žena" },
    ],
    stores: [], items: [], entries: [], purchases: [], suggestions: [],
    cleanup: [], audit: [], operations: [], seededStaples: false,
  };
}

export const STAPLE_NAMES = ["Mleko", "Kruh", "Jajca", "Jogurt", "Maslo", "Sir", "Sadje", "Zelenjava", "Plenice", "Robčki", "Toaletni papir", "Pralni prašek", "Kava", "Testenine", "Riž"];

export function makeStore(displayName: string): Store {
  return { id: uid("store"), displayName: displayName.trim(), normalizedName: normalizeName(displayName), aliases: [], createdAt: nowIso() };
}
export function makeItem(displayName: string, preferredStoreId: string | null = null, isRecurring = false): CanonicalItem {
  return {
    id: uid("item"), displayName, normalizedName: normalizeName(displayName), aliases: [],
    category: inferCategory(displayName), defaultQuantity: 1, defaultUnit: "kos",
    preferredStoreId, fallbackStoreIds: [], isRecurring,
    runningLowState: "none", runningLowSince: null, createdAt: nowIso(),
  };
}

export function sampleState(): HouseholdState {
  const state = emptyState();
  const mercator = makeStore("Mercator");
  const tosama = makeStore("Tosama");
  const lidl = makeStore("Lidl");
  state.stores = [mercator, tosama, lidl];
  const milk = { ...makeItem("Mleko 1 l", mercator.id, true), fallbackStoreIds: [lidl.id] };
  const bread = makeItem("Kruh", mercator.id, true);
  const diapers = makeItem("Plenice", tosama.id, true);
  const wipes = makeItem("Robčki", tosama.id, true);
  const chocolate = makeItem("Čokolada", lidl.id, false);
  state.items = [milk, bread, diapers, wipes, chocolate];
  const yesterday = new Date(Date.now() - 86_400_000);
  const day = calendarDayInTimezone(yesterday, state.timezone);
  const purchase = (item: CanonicalItem, store: Store, quantity: number, unit: string): PurchaseEvent => ({
    id: uid("purchase"), itemId: item.id, listEntryId: null, displayName: item.displayName,
    storeId: store.id, storeName: store.displayName, quantity, unit,
    buyerId: "member_tine", buyerName: "Tine", purchasedAt: yesterday.toISOString(), calendarDay: day, source: "seed",
  });
  state.purchases = [
    purchase(milk, mercator, 2, "kos"), purchase(bread, mercator, 1, "kos"),
    purchase(diapers, tosama, 2, "paketa"), purchase(chocolate, lidl, 1, "kos"),
  ];
  state.entries = [{
    id: uid("entry"), itemId: wipes.id, originalText: "nujno: robčki", displayName: "Robčki",
    quantity: 2, unit: "paketa", preferredStoreId: tosama.id, fallbackStoreIds: [mercator.id],
    note: "", urgent: true, status: "active", lastOutcome: null, lastOutcomeAt: null,
    addedBy: "member_partner", addedVia: "seed", createdAt: nowIso(), updatedAt: nowIso(),
  }];
  state.suggestions = [{
    id: uid("suggestion"), itemId: diapers.id, displayName: "Plenice", quantity: 2, unit: "paketa",
    storeId: tosama.id, reason: "Primer predloga agenta: zadnji nakup je bil včeraj, izdelek pa je označen kot reden. Predlog se ne doda brez potrditve.",
    confidence: 0.72, sourceAgent: "Primer agenta", status: "pending", snoozedUntil: null,
    decisionBy: null, decisionAt: null, createdAt: nowIso(),
  }];
  state.seededStaples = true;
  return state;
}
