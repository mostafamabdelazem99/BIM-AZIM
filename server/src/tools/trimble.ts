import { z } from "zod";
import { defineTool } from "./types.js";

/**
 * Trimble Connect tool catalog (BIM coordination — the natural CDE for Tekla-centric projects).
 *
 * Forwards directly to Trimble Connect's public REST API (server/src/bridge/trimble-client.ts) —
 * no local plugin or bridge process, same shape as acc.ts. Requires BIMAZIM_TRIMBLE_TOKEN — see
 * plugins/TrimbleConnect/README.md. This is also what `tekla_push_to_trimble_connect` (previously
 * a stub) has been waiting on since the Tekla bridge was first built.
 */
export const trimbleTools = [
  defineTool({
    name: "trimble_list_projects",
    description: "List the Trimble Connect projects this token has access to.",
    inputShape: {},
    bridgeToolName: "list_projects",
  }),

  defineTool({
    name: "trimble_list_folder_items",
    description: "List the files and sub-folders inside a given folder.",
    inputShape: {
      projectId: z.string(),
      folderId: z.string(),
    },
    bridgeToolName: "list_folder_items",
  }),

  defineTool({
    name: "trimble_list_todos",
    description: "List ToDos (Trimble Connect's issue-tracking feature) in a project, optionally filtered by status.",
    inputShape: {
      projectId: z.string(),
      status: z.string().optional().describe("e.g. \"open\", \"closed\" — exact values unverified, see plugins/TrimbleConnect/README.md."),
    },
    bridgeToolName: "list_todos",
  }),

  defineTool({
    name: "trimble_create_todo",
    description: "Create a new ToDo in a project.",
    inputShape: {
      projectId: z.string(),
      title: z.string(),
      description: z.string().optional(),
      status: z.string().default("open"),
      dueDate: z.string().optional().describe("ISO date."),
      dryRun: z.boolean().default(false).describe("If true, report exactly what WOULD be posted without creating the ToDo."),
    },
    bridgeToolName: "create_todo",
  }),

  defineTool({
    name: "trimble_push_model_version",
    description:
      "NOT YET IMPLEMENTED — always returns a clear error. Trimble Connect's file-upload flow needs a separate " +
      "upload-URL negotiation step this bridge doesn't do yet. See plugins/TrimbleConnect/README.md.",
    inputShape: {
      projectId: z.string(),
      folderId: z.string(),
      filePath: z.string(),
    },
    bridgeToolName: "push_model_version",
  }),
] as const;
