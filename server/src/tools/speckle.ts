import { z } from "zod";
import { defineTool } from "./types.js";

/**
 * Speckle tool catalog (open-source, API-first BIM interop hub).
 *
 * Forwards directly to a Speckle server's public GraphQL API (server/src/bridge/speckle-client.ts)
 * — no local plugin or bridge process. Requires BIMAZIM_SPECKLE_TOKEN (and optionally
 * BIMAZIM_SPECKLE_SERVER for a self-hosted server) — see plugins/Speckle/README.md.
 *
 * Only stream/branch/commit metadata is covered — genuine object send/receive needs Speckle's own
 * object hashing/decomposition format, which is NOT implemented here. This is a starting point for
 * browsing and lightweight stream management, not a full Speckle connector.
 */
export const speckleTools = [
  defineTool({
    name: "speckle_list_streams",
    description: "List the Speckle streams (projects) the authenticated user has access to.",
    inputShape: {
      limit: z.number().int().optional().describe("Max streams to return (default 25)."),
    },
    bridgeToolName: "list_streams",
  }),

  defineTool({
    name: "speckle_get_stream",
    description: "Get a stream's details and its branch names.",
    inputShape: {
      streamId: z.string(),
    },
    bridgeToolName: "get_stream",
  }),

  defineTool({
    name: "speckle_list_commits",
    description: "List commits on a branch of a stream (defaults to the \"main\" branch).",
    inputShape: {
      streamId: z.string(),
      branchName: z.string().default("main"),
      limit: z.number().int().optional().describe("Max commits to return (default 25)."),
    },
    bridgeToolName: "list_commits",
  }),

  defineTool({
    name: "speckle_create_stream",
    description: "Create a new, empty Speckle stream (project).",
    inputShape: {
      name: z.string(),
      description: z.string().optional(),
      dryRun: z.boolean().default(false).describe("If true, report exactly what WOULD be created without creating the stream."),
    },
    bridgeToolName: "create_stream",
  }),
] as const;
