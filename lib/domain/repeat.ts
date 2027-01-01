import type { CanonicalItem, PurchaseEvent } from "./types";

export interface RepeatDraftLine {
  itemId: string; displayName: string; quantity: number; unit: string;
  storeId: string | null; storeName: string; selected: boolean; isRecurring: boolean;
  purchaseIds: string[];
}

export function calendarDayInTimezone(date: Date, timezone = "Europe/Ljubljana"): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

export function buildRepeatDraft(day: string, purchases: PurchaseEvent[], items: CanonicalItem[]): RepeatDraftLine[] {
  const itemById = new Map(items.map((item) => [item.id, item]));
  const grouped = new Map<string, RepeatDraftLine>();
  for (const purchase of purchases.filter((entry) => entry.calendarDay === day)) {
    const key = `${purchase.itemId}:${purchase.storeId ?? "none"}:${purchase.unit}`;
    const item = itemById.get(purchase.itemId);
    const existing = grouped.get(key);
    if (existing) {
      existing.quantity += purchase.quantity;
      existing.purchaseIds.push(purchase.id);
    } else {
      grouped.set(key, {
        itemId: purchase.itemId,
        displayName: purchase.displayName,
        quantity: purchase.quantity,
        unit: purchase.unit,
        storeId: purchase.storeId,
        storeName: purchase.storeName,
        selected: Boolean(item?.isRecurring),
        isRecurring: Boolean(item?.isRecurring),
        purchaseIds: [purchase.id],
      });
    }
  }
  return [...grouped.values()].sort((a, b) => a.storeName.localeCompare(b.storeName, "sl") || a.displayName.localeCompare(b.displayName, "sl"));
}

export function usualIntervalDays(itemId: string, purchases: PurchaseEvent[]): number | null {
  const days = [...new Set(purchases.filter((purchase) => purchase.itemId === itemId).map((purchase) => purchase.calendarDay))].sort();
  if (days.length < 2) return null;
  const gaps: number[] = [];
  for (let i = 1; i < days.length; i++) {
    gaps.push(Math.round((Date.parse(days[i]) - Date.parse(days[i - 1])) / 86_400_000));
  }
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}
