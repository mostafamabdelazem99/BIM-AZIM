import { z } from "zod";
import { defineTool } from "./types.js";

/**
 * Autodesk Construction Cloud / BIM 360 tool catalog (CDE — common data environment).
 *
 * Forwards directly to Autodesk Platform Services' public REST API (server/src/bridge/acc-client.ts)
 * — no local plugin or bridge process, since ACC is a cloud service. Requires BIMAZIM_ACC_TOKEN
 * (an Autodesk Platform Services access token for your ACC/BIM 360 account) to be set as an
 * environment variable on the MCP server — see plugins/ACC/README.md for how to obtain one.
 *
 * This is the one addition in this batch aimed squarely at BIM coordination/management workflows
 * rather than authoring/analysis: a real BIM department's day-to-day issue tracking, document
 * control, and project/folder browsing lives in ACC, not in any single desktop tool.
 */
export const accTools = [
  defineTool({
    name: "acc_list_hubs",
    description: "List the Autodesk Construction Cloud / BIM 360 hubs (accounts) this token has access to.",
    inputShape: {},
    bridgeToolName: "list_hubs",
  }),

  defineTool({
    name: "acc_list_projects",
    description: "List the projects in a given hub.",
    inputShape: {
      hubId: z.string().describe("Hub ID, from acc_list_hubs."),
    },
    bridgeToolName: "list_projects",
  }),

  defineTool({
    name: "acc_list_top_folders",
    description: "List the top-level folders (e.g. \"Project Files\", \"Plans\") of a project.",
    inputShape: {
      hubId: z.string(),
      projectId: z.string().describe("Project ID, from acc_list_projects."),
    },
    bridgeToolName: "list_top_folders",
  }),

  defineTool({
    name: "acc_list_folder_contents",
    description: "List the files and subfolders inside a given folder.",
    inputShape: {
      projectId: z.string(),
      folderId: z.string().describe("Folder ID (URN), from acc_list_top_folders or a previous acc_list_folder_contents call."),
    },
    bridgeToolName: "list_folder_contents",
  }),

  defineTool({
    name: "acc_list_issues",
    description: "List issues in a project, optionally filtered by status.",
    inputShape: {
      projectId: z.string(),
      status: z.enum(["draft", "open", "pending", "in_review", "in_dispute", "resolved", "closed", "void"]).optional()
        .describe("ACC issue status filter; omit to get every status."),
      limit: z.number().int().optional(),
    },
    bridgeToolName: "list_issues",
  }),

  defineTool({
    name: "acc_create_issue",
    description: "Create a new issue in a project.",
    inputShape: {
      projectId: z.string(),
      title: z.string(),
      description: z.string().optional(),
      issueSubtypeId: z.string().describe("Issue subtype ID — see acc_list_issue_types for the IDs configured on this project."),
      status: z.enum(["draft", "open"]).default("open"),
      dueDate: z.string().optional().describe("ISO date, e.g. \"2026-12-01\"."),
      assignedTo: z.string().optional().describe("User or role ID to assign the issue to."),
      dryRun: z.boolean().default(false).describe("If true, report exactly what WOULD be posted without creating the issue."),
    },
    bridgeToolName: "create_issue",
  }),

  defineTool({
    name: "acc_update_issue_status",
    description: "Change an existing issue's status (e.g. mark it resolved or closed).",
    inputShape: {
      projectId: z.string(),
      issueId: z.string(),
      status: z.enum(["draft", "open", "pending", "in_review", "in_dispute", "resolved", "closed", "void"]),
      dryRun: z.boolean().default(false).describe("If true, report what status change WOULD happen without applying it."),
    },
    bridgeToolName: "update_issue_status",
  }),

  defineTool({
    name: "acc_list_issue_types",
    description: "List the issue types and subtypes configured for a project (needed to get a valid issueSubtypeId for acc_create_issue).",
    inputShape: {
      projectId: z.string(),
    },
    bridgeToolName: "list_issue_types",
  }),
] as const;
