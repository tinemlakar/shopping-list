export interface McpTool {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties: false;
  };
}

const string = { type: "string" } as const;
const number = { type: "number" } as const;
const boolean = { type: "boolean" } as const;
const stringArray = { type: "array", items: { type: "string" } } as const;

function tool(name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []): McpTool {
  return { name, description, inputSchema: { type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false } };
}

export const MCP_TOOLS: McpTool[] = [
  tool("get_household_context", "Read household, members, timezone, locale, stores, and current counts."),
  tool("list_stores", "List household stores."),
  tool("create_store", "Create a free-text store or return an obvious existing match.", { name: string }, ["name"]),
  tool("get_shopping_list", "Read active shopping entries, optionally filtered by store or urgency.", { store_id: string, urgent_only: boolean, unassigned_only: boolean }),
  tool("search_items", "Search canonical items and aliases.", { query: string }, ["query"]),
  tool("add_item", "Add a free-text item. Quantity and unit are parsed when omitted.", {
    text: string, quantity: number, unit: string, store_name: string, store_id: string,
    fallback_store_ids: stringArray, note: string, urgent: boolean,
  }, ["text"]),
  tool("update_list_entry", "Update quantity, unit, store, fallback stores, note, or urgency. Cannot delete.", {
    entry_id: string, quantity: number, unit: string, store_id: string,
    fallback_store_ids: stringArray, note: string, urgent: boolean,
  }, ["entry_id"]),
  tool("mark_item_outcome", "Mark bought, unavailable, or skipped. Only bought creates purchase history.", {
    entry_id: string, outcome: { type: "string", enum: ["bought", "unavailable", "skipped"] }, store_id: string, buyer_user_id: string,
  }, ["entry_id", "outcome"]),
  tool("mark_running_low", "Set running-low state for a canonical item.", {
    item_id: string, state: { type: "string", enum: ["none", "running_low", "out_now"] },
  }, ["item_id", "state"]),
  tool("get_purchase_history", "Read purchase history by item, store, buyer, or date range.", {
    item_id: string, store_id: string, buyer_user_id: string, from_day: string, to_day: string, limit: number,
  }),
  tool("get_restock_context", "Read active items, staples, running-low signals, recent purchases, intervals, pending suggestions, and recent decisions for restock reasoning."),
  tool("create_suggestion", "Create a pending restock suggestion with a reason. This never adds directly to the active list.", {
    item_id: string, item_name: string, quantity: number, unit: string, store_id: string,
    reason: string, confidence: number,
  }, ["reason"]),
  tool("list_suggestions", "List suggestions, optionally by status.", { status: string }),
  tool("repeat_day", "Build an editable repeat draft for a calendar day across all stores. Does not activate entries.", { day: string }, ["day"]),
  tool("get_cleanup_queue", "Read pending ambiguous item/store normalization proposals."),
  tool("propose_cleanup", "Propose an item/store merge or alias for human approval. Does not merge or delete.", {
    kind: { type: "string", enum: ["item", "store"] }, source_id: string, target_id: string, reason: string,
  }, ["kind", "source_id", "target_id", "reason"]),
];

export const FORBIDDEN_TOOL_PATTERNS = [/delete/i, /remove_member/i, /invite/i, /revoke/i, /admin/i, /ownership/i];
export function assertManageExceptDeleteSurface(tools: McpTool[] = MCP_TOOLS): void {
  const forbidden = tools.filter((candidate) => FORBIDDEN_TOOL_PATTERNS.some((pattern) => pattern.test(candidate.name)));
  if (forbidden.length) throw new Error(`Forbidden MCP tools exposed: ${forbidden.map((candidate) => candidate.name).join(", ")}`);
}
