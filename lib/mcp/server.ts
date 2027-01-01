import { createHash, timingSafeEqual } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { inferCategory, normalizeName } from "@/lib/domain/normalize";
import { parseItemText } from "@/lib/domain/parser";
import { calendarDayInTimezone, usualIntervalDays } from "@/lib/domain/repeat";
import { MCP_TOOLS, assertManageExceptDeleteSurface } from "./tools";

type JsonRecord = Record<string, unknown>;
type Db = SupabaseClient;
type DbRow = Record<string, unknown> & { id: string; [key: string]: unknown };
type RepeatDraftRow = { item_id: unknown; display_name: unknown; quantity: number; unit: unknown; store_id: unknown; store_name: unknown; selected: boolean; is_recurring: boolean };

export interface McpContext {
  db: Db;
  householdId: string;
  agentName: string;
  agentConnectionId: string | null;
}

export class McpSetupError extends Error {}
export class McpAuthError extends Error {}

function env(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value || undefined;
}
function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
function serviceClient(): Db | null {
  const url = env("NEXT_PUBLIC_SUPABASE_URL") ?? env("SUPABASE_URL");
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function resolveMcpContext(authorization: string | null): Promise<McpContext> {
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  const db = serviceClient();
  const envToken = env("MCP_AGENT_TOKEN");
  const envHousehold = env("MCP_HOUSEHOLD_ID");

  if (!db) {
    throw new McpSetupError("MCP data access is not configured. Set NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, MCP_HOUSEHOLD_ID, and MCP_AGENT_TOKEN on the server, run the Supabase migration, and create the household first.");
  }
  if (!token) throw new McpAuthError("Missing Bearer token for MCP agent access.");

  if (envToken && safeEqual(token, envToken)) {
    if (!envHousehold) throw new McpSetupError("MCP_HOUSEHOLD_ID is not configured for the environment agent token.");
    return { db, householdId: envHousehold, agentName: env("MCP_AGENT_NAME") ?? "MCP agent", agentConnectionId: null };
  }

  const { data: connection, error } = await db
    .from("agent_connections")
    .select("id, household_id, name, permission, revoked_at")
    .eq("token_hash", sha256(token))
    .maybeSingle();
  if (error) throw new Error(`Could not verify agent connection: ${error.message}`);
  if (!connection || connection.revoked_at || connection.permission !== "manage_except_delete") {
    throw new McpAuthError("Invalid, revoked, or insufficient MCP agent token.");
  }
  await db.from("agent_connections").update({ last_used_at: new Date().toISOString() }).eq("id", connection.id);
  return { db, householdId: connection.household_id, agentName: connection.name, agentConnectionId: connection.id };
}

async function audit(ctx: McpContext, action: string, entityType: string, entityId: string | null, after?: unknown) {
  await ctx.db.from("audit_events").insert({
    household_id: ctx.householdId,
    actor_type: "agent",
    actor_agent_id: ctx.agentConnectionId,
    actor_name: ctx.agentName,
    action,
    entity_type: entityType,
    entity_id: entityId,
    after_data: after ?? null,
  });
}

function requireString(args: JsonRecord, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || !value.trim()) throw new Error(`Missing required string argument: ${key}`);
  return value.trim();
}
function optionalString(args: JsonRecord, key: string): string | null {
  const value = args[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
function optionalNumber(args: JsonRecord, key: string): number | null {
  const value = args[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

async function ensureStore(ctx: McpContext, name: string) {
  const normalized = normalizeName(name);
  const { data: existing, error } = await ctx.db.from("stores").select("*")
    .eq("household_id", ctx.householdId).eq("normalized_name", normalized).is("archived_at", null).maybeSingle();
  if (error) throw new Error(error.message);
  if (existing) return existing;
  const { data, error: insertError } = await ctx.db.from("stores")
    .insert({ household_id: ctx.householdId, display_name: name.trim(), normalized_name: normalized, aliases: [] })
    .select("*").single();
  if (insertError) throw new Error(insertError.message);
  await audit(ctx, "store_created", "store", data.id, data);
  return data;
}

async function ensureItem(ctx: McpContext, displayName: string, preferredStoreId: string | null) {
  const normalized = normalizeName(displayName);
  const { data: existing, error } = await ctx.db.from("canonical_items").select("*")
    .eq("household_id", ctx.householdId).eq("normalized_name", normalized).is("archived_at", null).maybeSingle();
  if (error) throw new Error(error.message);
  if (existing) return existing;
  const { data, error: insertError } = await ctx.db.from("canonical_items").insert({
    household_id: ctx.householdId,
    display_name: displayName,
    normalized_name: normalized,
    aliases: [],
    category: inferCategory(displayName),
    preferred_store_id: preferredStoreId,
  }).select("*").single();
  if (insertError) throw new Error(insertError.message);
  await audit(ctx, "item_created", "canonical_item", data.id, data);
  return data;
}

async function fallbackMap(ctx: McpContext, entryIds: string[]) {
  if (!entryIds.length) return new Map<string, string[]>();
  const { data, error } = await ctx.db.from("list_entry_fallback_stores")
    .select("entry_id, store_id").eq("household_id", ctx.householdId).in("entry_id", entryIds);
  if (error) throw new Error(error.message);
  const map = new Map<string, string[]>();
  for (const row of data ?? []) map.set(row.entry_id, [...(map.get(row.entry_id) ?? []), row.store_id]);
  return map;
}

export async function callMcpTool(ctx: McpContext, name: string, args: JsonRecord = {}): Promise<unknown> {
  assertManageExceptDeleteSurface();
  const db = ctx.db;
  const householdId = ctx.householdId;

  switch (name) {
    case "get_household_context": {
      const [{ data: household, error }, { data: members }, { data: stores }, { count: activeCount }, { count: suggestionCount }] = await Promise.all([
        db.from("households").select("*").eq("id", householdId).single(),
        db.from("household_members").select("user_id, role, joined_at, profiles(display_name)").eq("household_id", householdId),
        db.from("stores").select("*").eq("household_id", householdId).is("archived_at", null).order("display_name"),
        db.from("list_entries").select("id", { count: "exact", head: true }).eq("household_id", householdId).eq("status", "active"),
        db.from("suggestions").select("id", { count: "exact", head: true }).eq("household_id", householdId).eq("status", "pending"),
      ]);
      if (error) throw new Error(error.message);
      return { household, members: members ?? [], stores: stores ?? [], active_entry_count: activeCount ?? 0, pending_suggestion_count: suggestionCount ?? 0, permission: "manage_except_delete", agent: ctx.agentName };
    }
    case "list_stores": {
      const { data, error } = await db.from("stores").select("*").eq("household_id", householdId).is("archived_at", null).order("display_name");
      if (error) throw new Error(error.message);
      return { stores: data ?? [] };
    }
    case "create_store": {
      const store = await ensureStore(ctx, requireString(args, "name"));
      return { store };
    }
    case "get_shopping_list": {
      let query = db.from("list_entries").select("*").eq("household_id", householdId).eq("status", "active").order("urgent", { ascending: false }).order("created_at");
      if (args.urgent_only === true) query = query.eq("urgent", true);
      if (args.unassigned_only === true) query = query.is("preferred_store_id", null);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      const fallbacks = await fallbackMap(ctx, (data ?? []).map((entry: DbRow) => entry.id));
      let entries: Array<DbRow & { fallback_store_ids: string[] }> = (data ?? []).map((entry: DbRow) => ({ ...entry, fallback_store_ids: fallbacks.get(entry.id) ?? [] }));
      const storeId = optionalString(args, "store_id");
      if (storeId) entries = entries.filter((entry) => entry.preferred_store_id === storeId || entry.fallback_store_ids.includes(storeId));
      return { entries };
    }
    case "search_items": {
      const queryText = normalizeName(requireString(args, "query"));
      const { data, error } = await db.from("canonical_items").select("*")
        .eq("household_id", householdId).is("archived_at", null)
        .ilike("normalized_name", `%${queryText}%`).order("display_name").limit(50);
      if (error) throw new Error(error.message);
      return { items: data ?? [] };
    }
    case "add_item": {
      const parsed = parseItemText(requireString(args, "text"));
      const store = optionalString(args, "store_id")
        ? { id: optionalString(args, "store_id") }
        : optionalString(args, "store_name") || parsed.storeHint
          ? await ensureStore(ctx, optionalString(args, "store_name") ?? parsed.storeHint!)
          : null;
      const item = await ensureItem(ctx, parsed.displayName, store?.id ?? null);
      const { data: entry, error } = await db.from("list_entries").insert({
        household_id: householdId,
        item_id: item.id,
        original_text: parsed.originalText,
        display_name: String(item.display_name),
        quantity: optionalNumber(args, "quantity") ?? parsed.quantity,
        unit: optionalString(args, "unit") ?? parsed.unit,
        preferred_store_id: store?.id ?? item.preferred_store_id,
        note: optionalString(args, "note") ?? "",
        urgent: typeof args.urgent === "boolean" ? args.urgent : parsed.urgent,
        status: "active",
        added_via: "mcp_agent",
        agent_name: ctx.agentName,
      }).select("*").single();
      if (error) throw new Error(error.message);
      const fallbackIds = Array.isArray(args.fallback_store_ids) ? args.fallback_store_ids.filter((id): id is string => typeof id === "string") : [];
      if (fallbackIds.length) {
        const { error: fallbackError } = await db.from("list_entry_fallback_stores")
          .insert(fallbackIds.map((storeId) => ({ household_id: householdId, entry_id: entry.id, store_id: storeId })));
        if (fallbackError) throw new Error(fallbackError.message);
      }
      await audit(ctx, "item_added", "list_entry", entry.id, entry);
      return { entry: { ...entry, fallback_store_ids: fallbackIds }, item, parsed };
    }
    case "update_list_entry": {
      const entryId = requireString(args, "entry_id");
      const patch: JsonRecord = { updated_at: new Date().toISOString() };
      for (const key of ["quantity", "unit", "note", "urgent"]) if (key in args) patch[key] = args[key];
      if ("store_id" in args) patch.preferred_store_id = optionalString(args, "store_id");
      const { data: entry, error } = await db.from("list_entries").update(patch)
        .eq("household_id", householdId).eq("id", entryId).select("*").single();
      if (error) throw new Error(error.message);
      if (Array.isArray(args.fallback_store_ids)) {
        await db.from("list_entry_fallback_stores").delete().eq("household_id", householdId).eq("entry_id", entryId);
        const fallbackIds = args.fallback_store_ids.filter((id): id is string => typeof id === "string");
        if (fallbackIds.length) {
          const { error: fallbackError } = await db.from("list_entry_fallback_stores")
            .insert(fallbackIds.map((storeId) => ({ household_id: householdId, entry_id: entryId, store_id: storeId })));
          if (fallbackError) throw new Error(fallbackError.message);
        }
      }
      await audit(ctx, "entry_updated", "list_entry", entry.id, entry);
      return { entry };
    }
    case "mark_item_outcome": {
      const entryId = requireString(args, "entry_id");
      const outcome = requireString(args, "outcome");
      if (!["bought", "unavailable", "skipped"].includes(outcome)) throw new Error("outcome must be bought, unavailable, or skipped");
      const { data: entry, error } = await db.from("list_entries").select("*")
        .eq("household_id", householdId).eq("id", entryId).single();
      if (error) throw new Error(error.message);
      const now = new Date();
      const patch: JsonRecord = { last_outcome: outcome, last_outcome_at: now.toISOString(), updated_at: now.toISOString() };
      if (outcome === "bought") patch.status = "bought";
      const { data: updated, error: updateError } = await db.from("list_entries").update(patch)
        .eq("household_id", householdId).eq("id", entryId).select("*").single();
      if (updateError) throw new Error(updateError.message);
      let purchase = null;
      if (outcome === "bought") {
        const storeId = optionalString(args, "store_id") ?? entry.preferred_store_id;
        const { data: store } = storeId ? await db.from("stores").select("display_name").eq("id", storeId).maybeSingle() : { data: null };
        const { data: household } = await db.from("households").select("timezone").eq("id", householdId).single();
        let buyerId = optionalString(args, "buyer_user_id");
        if (!buyerId) {
          const { data: member } = await db.from("household_members").select("user_id").eq("household_id", householdId).order("joined_at").limit(1).maybeSingle();
          buyerId = member?.user_id ?? null;
        }
        const { data: buyer } = buyerId ? await db.from("profiles").select("display_name").eq("id", buyerId).maybeSingle() : { data: null };
        const { data, error: purchaseError } = await db.from("purchase_events").insert({
          household_id: householdId,
          item_id: entry.item_id,
          list_entry_id: entry.id,
          display_name: entry.display_name,
          store_id: storeId,
          store_name: store?.display_name ?? "Brez trgovine",
          quantity: entry.quantity,
          unit: entry.unit,
          buyer_user_id: buyerId,
          buyer_name: buyer?.display_name ?? ctx.agentName,
          purchased_at: now.toISOString(),
          calendar_day: calendarDayInTimezone(now, household?.timezone ?? "Europe/Ljubljana"),
          source: "mcp_agent",
        }).select("*").single();
        if (purchaseError) throw new Error(purchaseError.message);
        purchase = data;
        if (entry.item_id) await db.from("canonical_items").update({ running_low_state: "none", running_low_since: null }).eq("id", entry.item_id);
      }
      await audit(ctx, `outcome_${outcome}`, "list_entry", entry.id, { entry: updated, purchase });
      return { entry: updated, purchase };
    }
    case "mark_running_low": {
      const itemId = requireString(args, "item_id");
      const state = requireString(args, "state");
      if (!["none", "running_low", "out_now"].includes(state)) throw new Error("state must be none, running_low, or out_now");
      const { data, error } = await db.from("canonical_items")
        .update({ running_low_state: state, running_low_since: state === "none" ? null : new Date().toISOString() })
        .eq("household_id", householdId).eq("id", itemId).select("*").single();
      if (error) throw new Error(error.message);
      await audit(ctx, `running_low_${state}`, "canonical_item", itemId, data);
      return { item: data };
    }
    case "get_purchase_history": {
      let query = db.from("purchase_events").select("*").eq("household_id", householdId).order("purchased_at", { ascending: false });
      if (optionalString(args, "item_id")) query = query.eq("item_id", optionalString(args, "item_id"));
      if (optionalString(args, "store_id")) query = query.eq("store_id", optionalString(args, "store_id"));
      if (optionalString(args, "buyer_user_id")) query = query.eq("buyer_user_id", optionalString(args, "buyer_user_id"));
      if (optionalString(args, "from_day")) query = query.gte("calendar_day", optionalString(args, "from_day"));
      if (optionalString(args, "to_day")) query = query.lte("calendar_day", optionalString(args, "to_day"));
      query = query.limit(Math.min(optionalNumber(args, "limit") ?? 200, 1000));
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return { purchases: data ?? [] };
    }
    case "get_restock_context": {
      const [{ data: items }, { data: entries }, { data: purchases }, { data: suggestions }, { data: stores }] = await Promise.all([
        db.from("canonical_items").select("*").eq("household_id", householdId).is("archived_at", null).order("display_name"),
        db.from("list_entries").select("*").eq("household_id", householdId).eq("status", "active"),
        db.from("purchase_events").select("*").eq("household_id", householdId).order("purchased_at", { ascending: false }).limit(500),
        db.from("suggestions").select("*").eq("household_id", householdId).order("created_at", { ascending: false }).limit(100),
        db.from("stores").select("*").eq("household_id", householdId).is("archived_at", null),
      ]);
      const purchaseEvents = (purchases ?? []).map((purchase: DbRow) => ({
        ...purchase,
        itemId: String(purchase.item_id),
        calendarDay: String(purchase.calendar_day),
      }));
      const itemContext = (items ?? []).map((item: DbRow) => {
        const itemPurchases = (purchases ?? []).filter((purchase: DbRow) => purchase.item_id === item.id);
        return {
          ...item,
          last_purchase: itemPurchases[0] ?? null,
          usual_interval_days: usualIntervalDays(item.id, purchaseEvents as never),
          usual_quantity: itemPurchases.length ? itemPurchases.reduce((sum: number, purchase: DbRow) => sum + Number(purchase.quantity), 0) / itemPurchases.length : null,
          purchase_count: itemPurchases.length,
        };
      });
      return {
        generated_at: new Date().toISOString(),
        stores: stores ?? [],
        active_entries: entries ?? [],
        items: itemContext,
        running_low_items: itemContext.filter((item: DbRow) => item.running_low_state !== "none"),
        recent_purchases: purchases ?? [],
        pending_suggestions: (suggestions ?? []).filter((suggestion: DbRow) => suggestion.status === "pending"),
        recent_suggestion_decisions: (suggestions ?? []).filter((suggestion: DbRow) => suggestion.status !== "pending").slice(0, 50),
        instruction: "Create pending suggestions with create_suggestion. Do not add suggested restocks directly to the active list.",
      };
    }
    case "create_suggestion": {
      const reason = requireString(args, "reason");
      let itemId = optionalString(args, "item_id");
      let item: DbRow | null = null;
      if (itemId) {
        const { data, error } = await db.from("canonical_items").select("*").eq("household_id", householdId).eq("id", itemId).single();
        if (error) throw new Error(error.message);
        item = data;
      } else {
        const itemName = requireString(args, "item_name");
        const resolvedItem = await ensureItem(ctx, itemName, optionalString(args, "store_id")) as DbRow;
        item = resolvedItem;
        itemId = resolvedItem.id;
      }
      if (!item) throw new Error("Item could not be resolved");
      const { data: active } = await db.from("list_entries").select("id").eq("household_id", householdId).eq("item_id", itemId).eq("status", "active").limit(1);
      if (active?.length) return { duplicate: true, reason: "Item is already active on the shopping list.", item };
      const { data: pending } = await db.from("suggestions").select("*").eq("household_id", householdId).eq("item_id", itemId).eq("status", "pending").limit(1);
      if (pending?.length) return { duplicate: true, suggestion: pending[0] };
      const confidence = Math.max(0, Math.min(1, optionalNumber(args, "confidence") ?? 0.5));
      const { data: suggestion, error } = await db.from("suggestions").insert({
        household_id: householdId,
        item_id: itemId,
        display_name: String(item.display_name),
        quantity: optionalNumber(args, "quantity") ?? (typeof item.default_quantity === "number" ? item.default_quantity : 1),
        unit: optionalString(args, "unit") ?? (typeof item.default_unit === "string" ? item.default_unit : "kos"),
        store_id: optionalString(args, "store_id") ?? (typeof item.preferred_store_id === "string" ? item.preferred_store_id : null),
        reason,
        confidence,
        source_agent: ctx.agentName,
        source_agent_id: ctx.agentConnectionId,
        status: "pending",
      }).select("*").single();
      if (error) throw new Error(error.message);
      await audit(ctx, "suggestion_created", "suggestion", suggestion.id, suggestion);
      return { suggestion };
    }
    case "list_suggestions": {
      let query = db.from("suggestions").select("*").eq("household_id", householdId).order("created_at", { ascending: false });
      if (optionalString(args, "status")) query = query.eq("status", optionalString(args, "status"));
      const { data, error } = await query.limit(200);
      if (error) throw new Error(error.message);
      return { suggestions: data ?? [] };
    }
    case "repeat_day": {
      const day = requireString(args, "day");
      const [{ data: purchases, error }, { data: items }] = await Promise.all([
        db.from("purchase_events").select("*").eq("household_id", householdId).eq("calendar_day", day).order("purchased_at"),
        db.from("canonical_items").select("id, is_recurring").eq("household_id", householdId),
      ]);
      if (error) throw new Error(error.message);
      const recurring = new Map((items ?? []).map((item: DbRow) => [item.id, item.is_recurring]));
      const grouped = new Map<string, RepeatDraftRow>();
      for (const purchase of purchases ?? []) {
        const key = `${purchase.item_id}:${purchase.store_id ?? "none"}:${purchase.unit}`;
        const existing = grouped.get(key);
        if (existing) existing.quantity += Number(purchase.quantity);
        else grouped.set(key, {
          item_id: purchase.item_id, display_name: purchase.display_name, quantity: Number(purchase.quantity),
          unit: purchase.unit, store_id: purchase.store_id, store_name: purchase.store_name,
          selected: Boolean(recurring.get(purchase.item_id)), is_recurring: Boolean(recurring.get(purchase.item_id)),
        });
      }
      return { day, draft: [...grouped.values()], note: "Draft only. A human confirms it in the app before entries become active." };
    }
    case "get_cleanup_queue": {
      const { data, error } = await db.from("cleanup_proposals").select("*")
        .eq("household_id", householdId).eq("status", "pending").order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return { proposals: data ?? [] };
    }
    case "propose_cleanup": {
      const kind = requireString(args, "kind");
      const sourceId = requireString(args, "source_id");
      const targetId = requireString(args, "target_id");
      const table = kind === "item" ? "canonical_items" : kind === "store" ? "stores" : null;
      if (!table) throw new Error("kind must be item or store");
      const [{ data: source }, { data: target }] = await Promise.all([
        db.from(table).select("display_name").eq("household_id", householdId).eq("id", sourceId).single(),
        db.from(table).select("display_name").eq("household_id", householdId).eq("id", targetId).single(),
      ]);
      const { data, error } = await db.from("cleanup_proposals").insert({
        household_id: householdId, kind, source_id: sourceId, target_id: targetId,
        source_name: source?.display_name ?? sourceId, target_name: target?.display_name ?? targetId,
        reason: requireString(args, "reason"), status: "pending", proposed_by_agent: ctx.agentName,
      }).select("*").single();
      if (error) throw new Error(error.message);
      await audit(ctx, "cleanup_proposed", "cleanup_proposal", data.id, data);
      return { proposal: data };
    }
    default:
      throw new Error(`Unknown MCP tool: ${name}`);
  }
}

export function mcpInitializeResult(requestedVersion?: string) {
  const supported = ["2025-03-26", "2024-11-05"];
  return {
    protocolVersion: requestedVersion && supported.includes(requestedVersion) ? requestedVersion : "2025-03-26",
    capabilities: { tools: { listChanged: false } },
    serverInfo: { name: "supershop-shopping-list", version: "1.0.0" },
    instructions: "Manage a household shopping list. Restock suggestions must be created as pending suggestions for human approval. Delete and household administration tools are intentionally unavailable.",
  };
}
export function mcpToolsListResult() {
  assertManageExceptDeleteSurface();
  return { tools: MCP_TOOLS };
}
