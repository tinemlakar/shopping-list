export type RunningLowState = "none" | "running_low" | "out_now";
export type EntryStatus = "active" | "bought" | "removed";
export type Outcome = "bought" | "unavailable" | "skipped";
export type SuggestionStatus = "pending" | "accepted" | "edited_accepted" | "snoozed" | "rejected" | "expired";

export interface Member { id: string; displayName: string }
export interface Store { id: string; displayName: string; normalizedName: string; aliases: string[]; createdAt: string }
export interface CanonicalItem {
  id: string; displayName: string; normalizedName: string; aliases: string[];
  category: string; defaultQuantity: number; defaultUnit: string;
  preferredStoreId: string | null; fallbackStoreIds: string[];
  isRecurring: boolean; runningLowState: RunningLowState; runningLowSince: string | null;
  createdAt: string;
}
export interface ListEntry {
  id: string; itemId: string; originalText: string; displayName: string;
  quantity: number; unit: string; preferredStoreId: string | null; fallbackStoreIds: string[];
  note: string; urgent: boolean; status: EntryStatus;
  lastOutcome: Outcome | null; lastOutcomeAt: string | null;
  addedBy: string; addedVia: "app" | "mcp_agent" | "suggestion" | "repeat_day" | "seed";
  createdAt: string; updatedAt: string;
}
export interface PurchaseEvent {
  id: string; itemId: string; listEntryId: string | null; displayName: string;
  storeId: string | null; storeName: string; quantity: number; unit: string;
  buyerId: string; buyerName: string; purchasedAt: string; calendarDay: string;
  source: "app" | "mcp_agent" | "receipt" | "seed";
  unitPrice?: number | null; totalPrice?: number | null; discount?: number | null;
  currency?: string | null; receiptId?: string | null; matchConfidence?: number | null;
}
export interface Suggestion {
  id: string; itemId: string; displayName: string; quantity: number; unit: string;
  storeId: string | null; reason: string; confidence: number; sourceAgent: string;
  status: SuggestionStatus; snoozedUntil: string | null;
  decisionBy: string | null; decisionAt: string | null; createdAt: string;
}
export interface CleanupProposal {
  id: string; kind: "item" | "store"; sourceId: string; targetId: string;
  sourceName: string; targetName: string; reason: string;
  status: "pending" | "merged" | "kept_separate" | "dismissed"; createdAt: string;
}
export interface AuditEvent {
  id: string; actorType: "user" | "agent"; actorId: string; actorName: string;
  action: string; entityType: string; entityId: string; createdAt: string;
  before?: unknown; after?: unknown; undoOf?: string | null;
}
export interface Operation {
  id: string; type: string; payload: Record<string, unknown>;
  actorId: string; createdAt: string; synced: boolean;
}
export interface HouseholdState {
  version: 1; householdName: string; timezone: string; locale: "sl" | "en";
  currentMemberId: string; members: Member[]; stores: Store[]; items: CanonicalItem[];
  entries: ListEntry[]; purchases: PurchaseEvent[]; suggestions: Suggestion[];
  cleanup: CleanupProposal[]; audit: AuditEvent[]; operations: Operation[];
  seededStaples: boolean;
}
