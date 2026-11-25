import { z } from "zod";
import { defineTool } from "./types.js";

/**
 * Procore tool catalog (BIM coordination — the other major construction-management CDE besides
 * ACC/BIM 360). Forwards directly to Procore's public REST API
 * (server/src/bridge/procore-client.ts) — no local plugin or bridge process. Requires
 * BIMAZIM_PROCORE_TOKEN and BIMAZIM_PROCORE_COMPANY_ID — see plugins/Procore/README.md.
 */
export const procoreTools = [
  defineTool({
    name: "procore_list_projects",
    description: "List the Procore projects under this company.",
    inputShape: {},
    bridgeToolName: "list_projects",
  }),

  defineTool({
    name: "procore_list_rfis",
    description: "List RFIs (Requests for Information) in a project.",
    inputShape: {
      projectId: z.string(),
    },
    bridgeToolName: "list_rfis",
  }),

  defineTool({
    name: "procore_create_rfi",
    description: "Create a new RFI in a project. Required fields vary by Procore's configured RFI template — this uses a minimal common shape.",
    inputShape: {
      projectId: z.string(),
      subject: z.string(),
      question: z.string().optional(),
      assigneeId: z.number().int().optional(),
      dueDate: z.string().optional().describe("ISO date."),
      dryRun: z.boolean().default(false).describe("If true, report exactly what WOULD be posted without creating the RFI."),
    },
    bridgeToolName: "create_rfi",
  }),

  defineTool({
    name: "procore_list_punch_items",
    description: "List punch list items in a project.",
    inputShape: {
      projectId: z.string(),
    },
    bridgeToolName: "list_punch_items",
  }),

  defineTool({
    name: "procore_create_punch_item",
    description: "Create a new punch list item in a project. Required fields vary by project template — this uses a minimal common shape.",
    inputShape: {
      projectId: z.string(),
      title: z.string(),
      description: z.string().optional(),
      status: z.string().default("Open"),
      dueDate: z.string().optional().describe("ISO date."),
      dryRun: z.boolean().default(false).describe("If true, report exactly what WOULD be posted without creating the punch item."),
    },
    bridgeToolName: "create_punch_item",
  }),
] as const;
