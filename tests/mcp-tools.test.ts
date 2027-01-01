import assert from "node:assert/strict";
import test from "node:test";
import { MCP_TOOLS, assertManageExceptDeleteSurface } from "../lib/mcp/tools.ts";

test("MCP exposes the required manage-except-delete tools", () => {
  const names = MCP_TOOLS.map((tool) => tool.name);
  for (const required of [
    "get_household_context", "list_stores", "create_store", "get_shopping_list",
    "search_items", "add_item", "update_list_entry", "mark_item_outcome",
    "mark_running_low", "get_purchase_history", "get_restock_context",
    "create_suggestion", "list_suggestions", "repeat_day", "get_cleanup_queue", "propose_cleanup",
  ]) assert.ok(names.includes(required), `missing ${required}`);
});
test("MCP exposes no delete or household-admin tools", () => {
  assert.doesNotThrow(() => assertManageExceptDeleteSurface());
  assert.equal(MCP_TOOLS.some((tool) => /delete|invite|revoke|admin|ownership/i.test(tool.name)), false);
});
test("create_suggestion requires an explanation", () => {
  const tool = MCP_TOOLS.find((candidate) => candidate.name === "create_suggestion");
  assert.deepEqual(tool?.inputSchema.required, ["reason"]);
  assert.match(tool?.description ?? "", /never adds directly/i);
});
