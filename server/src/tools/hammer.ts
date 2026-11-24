import { defineTool } from "./types.js";

/**
 * Bentley HAMMER tool catalog (plumbing/civil — transient/surge pipe network analysis).
 *
 * Forwards to plugins/BentleyHammer/BimAzim.HammerBridge, which is deliberately a documented
 * skeleton rather than a working integration — Bentley's OpenFlows SDK is required to build a
 * real one, and I don't have confident enough knowledge of its object model to write plausible
 * calls without fabricating an API. This single tool exists so bimazim_engine_status and the
 * tool catalog are honest about what exists (a real HTTP server, reachable, but not yet wired to
 * HAMMER itself) rather than silently omitting the engine the user asked for.
 */
export const hammerTools = [
  defineTool({
    name: "hammer_get_model_info",
    description: "Always returns a clear error: Bentley HAMMER automation is not implemented (needs the real Bentley OpenFlows SDK — see plugins/BentleyHammer/README.md).",
    inputShape: {},
    bridgeToolName: "get_model_info",
  }),
] as const;
