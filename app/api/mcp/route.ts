import { NextResponse } from "next/server";
import { McpAuthError, McpSetupError, callMcpTool, mcpInitializeResult, mcpToolsListResult, resolveMcpContext } from "@/lib/mcp/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type JsonRpcRequest = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};

function result(id: JsonRpcRequest["id"], value: unknown) {
  return NextResponse.json({ jsonrpc: "2.0", id: id ?? null, result: value });
}
function rpcError(id: JsonRpcRequest["id"], code: number, message: string, status = 200) {
  return NextResponse.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, { status });
}

export async function GET() {
  return NextResponse.json({
    name: "supershop-shopping-list",
    transport: "streamable-http",
    endpoint: "/api/mcp",
    methods: ["initialize", "tools/list", "tools/call"],
    permission: "manage_except_delete",
    note: "POST JSON-RPC requests. Data tools require a Bearer agent token and configured Supabase server credentials.",
  });
}

export async function POST(request: Request) {
  let payload: JsonRpcRequest;
  try {
    payload = await request.json() as JsonRpcRequest;
  } catch {
    return rpcError(null, -32700, "Parse error", 400);
  }
  const id = payload.id ?? null;
  const method = payload.method;
  const params = payload.params ?? {};

  if (!method) return rpcError(id, -32600, "Invalid Request: missing method", 400);
  if (method.startsWith("notifications/")) return new NextResponse(null, { status: 202 });
  if (method === "initialize") {
    return result(id, mcpInitializeResult(typeof params.protocolVersion === "string" ? params.protocolVersion : undefined));
  }
  if (method === "ping") return result(id, {});
  if (method === "tools/list") return result(id, mcpToolsListResult());
  if (method !== "tools/call") return rpcError(id, -32601, `Method not found: ${method}`);

  const toolName = typeof params.name === "string" ? params.name : "";
  const args = params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
    ? params.arguments as Record<string, unknown>
    : {};
  if (!toolName) return rpcError(id, -32602, "Invalid params: missing tool name");

  try {
    const context = await resolveMcpContext(request.headers.get("authorization"));
    const value = await callMcpTool(context, toolName, args);
    return result(id, {
      content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
      structuredContent: value,
      isError: false,
    });
  } catch (error) {
    if (error instanceof McpSetupError) return rpcError(id, -32001, error.message);
    if (error instanceof McpAuthError) return rpcError(id, -32002, error.message, 401);
    const message = error instanceof Error ? error.message : "Unknown MCP tool error";
    return result(id, {
      content: [{ type: "text", text: message }],
      isError: true,
    });
  }
}
