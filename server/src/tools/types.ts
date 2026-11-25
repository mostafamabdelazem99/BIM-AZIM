import { z, ZodRawShape } from "zod";
import { ToolBridge } from "../bridge/engine-client.js";
import { recordAuditEntry } from "../audit-log.js";

export interface ToolDefinition<Shape extends ZodRawShape = ZodRawShape> {
  /** MCP-facing name, e.g. "tekla_get_selected_objects". */
  name: string;
  description: string;
  inputShape: Shape;
  /** Tool name as the native bridge (Revit/Navisworks add-in, Tekla bridge) knows it. */
  bridgeToolName: string;
}

export function defineTool<Shape extends ZodRawShape>(def: ToolDefinition<Shape>): ToolDefinition<Shape> {
  return def;
}

export function emptyInput() {
  return {} as const;
}

/** Shared MCP content-array response shape, used so every engine's tools reply consistently. */
export function toToolResponse(result: { ok: boolean; data?: unknown; error?: string }) {
  if (!result.ok) {
    return {
      isError: true,
      content: [{ type: "text" as const, text: result.error ?? "Unknown bridge error." }],
    };
  }
  return {
    content: [{ type: "text" as const, text: JSON.stringify(result.data ?? {}, null, 2) }],
  };
}

export type ToolHandlerArgs<Shape extends ZodRawShape> = { [K in keyof Shape]: z.infer<Shape[K]> };

export function makeBridgeHandler<Shape extends ZodRawShape>(client: ToolBridge, def: ToolDefinition<Shape>) {
  return async (args: ToolHandlerArgs<Shape>) => {
    const start = Date.now();
    const result = await client.callTool(def.bridgeToolName, args as Record<string, unknown>);
    void recordAuditEntry(def.name, args, result.ok, Date.now() - start, result.ok ? undefined : result.error);
    return toToolResponse(result);
  };
}

/**
 * Wraps a handwritten (non-bridge) tool handler — the office.ts/bridges.ts/acc.ts style raw
 * `server.tool(name, description, shape, handler)` registrations — with the same audit logging
 * every bridge-based tool gets for free through makeBridgeHandler. Use this at every such call
 * site instead of passing the handler directly.
 */
export function withAudit<Args, Result>(toolName: string, handler: (args: Args) => Promise<Result & { isError?: boolean }>) {
  return async (args: Args) => {
    const start = Date.now();
    try {
      const result = await handler(args);
      void recordAuditEntry(toolName, args, !result?.isError, Date.now() - start);
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      void recordAuditEntry(toolName, args, false, Date.now() - start, message);
      throw err;
    }
  };
}
