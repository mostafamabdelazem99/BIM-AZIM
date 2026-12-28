import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolBridge } from "../bridge/engine-client.js";
import { toToolResponse, withAudit } from "./types.js";
import {
  parseXerFile,
  getActivities,
  getWbs,
  getRelationships,
  getProjectNames,
  type P6Activity,
} from "../bridge/primavera-xer.js";

/**
 * Primavera P6 — a file-based bridge (XER export/import), not a live connection. See the long
 * honesty note at the top of bridge/primavera-xer.ts for why: P6 Professional has no automation
 * API at all, live or otherwise. You export a .xer from P6 (File > Export > XER) and point these
 * tools at that file; bimazim_sync_schedule_to_timeliner is the "linked with every other program
 * BIM-AZIM controls" part, pushing selected activities into Navisworks TimeLiner using the
 * existing, already-working navis_timeliner_* tools — no new Navisworks plugin code needed.
 *
 * Not built: P6 EPPM's REST API (needs an enterprise license + web server most users won't have),
 * and writing a .xer back out for P6 to re-import (so right now this is P6 -> BIM-AZIM only, not
 * round-trip) — both flagged as real follow-up work, not silently skipped.
 */

function loadDoc(filePath: string) {
  try {
    return parseXerFile(filePath);
  } catch (err) {
    throw new Error(
      `Could not read '${filePath}' as a Primavera XER file: ${err instanceof Error ? err.message : String(err)}. ` +
      "Export one from P6 via File > Export > XER first.",
    );
  }
}

function activitySummary(a: P6Activity) {
  return {
    taskId: a.taskId,
    code: a.code,
    name: a.name,
    status: a.statusCode,
    percentComplete: a.physCompletePct,
    plannedStart: a.plannedStart,
    plannedEnd: a.plannedEnd,
    actualStart: a.actualStart,
    actualEnd: a.actualEnd,
    totalFloatHours: a.totalFloatHours,
  };
}

export function registerPrimaveraTools(server: McpServer, navisClient: ToolBridge) {
  server.tool(
    "primavera_import_schedule",
    "Read a Primavera P6 schedule from a .xer file you've already exported from P6 (File > Export > " +
      "XER) and return a summary: project name(s), activity count, WBS count, and the overall date " +
      "range. This is a one-time file read, not a live P6 connection — P6 Professional has no " +
      "automation API to connect to live.",
    { filePath: z.string().describe("Absolute path to the .xer file") },
    withAudit("primavera_import_schedule", async (args) => {
      try {
        const doc = loadDoc(args.filePath);
        const activities = getActivities(doc);
        const wbs = getWbs(doc);
        const projects = getProjectNames(doc);
        const dates = activities.flatMap((a) => [a.plannedStart, a.plannedEnd, a.actualStart, a.actualEnd]).filter((d): d is string => !!d).sort();
        return toToolResponse({
          ok: true,
          data: {
            projects,
            activityCount: activities.length,
            wbsCount: wbs.length,
            dateRange: dates.length ? { earliest: dates[0], latest: dates[dates.length - 1] } : null,
          },
        });
      } catch (err) {
        return toToolResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );

  server.tool(
    "primavera_list_activities",
    "List activities from a Primavera P6 .xer export, optionally filtered by WBS or status " +
      "(e.g. 'TK_Active', 'TK_Complete', 'TK_NotStart').",
    {
      filePath: z.string().describe("Absolute path to the .xer file"),
      wbsId: z.string().optional().describe("Only activities under this WBS node ID (see primavera_list_wbs)"),
      statusCode: z.string().optional(),
      limit: z.number().optional().describe("Default 500"),
    },
    withAudit("primavera_list_activities", async (args) => {
      try {
        const doc = loadDoc(args.filePath);
        let activities = getActivities(doc);
        if (args.wbsId) activities = activities.filter((a) => a.wbsId === args.wbsId);
        if (args.statusCode) activities = activities.filter((a) => a.statusCode === args.statusCode);
        const limit = args.limit ?? 500;
        return toToolResponse({
          ok: true,
          data: { total: activities.length, returned: Math.min(activities.length, limit), activities: activities.slice(0, limit).map(activitySummary) },
        });
      } catch (err) {
        return toToolResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );

  server.tool(
    "primavera_get_activity",
    "Get one activity's full detail from a Primavera P6 .xer export, including its predecessor and successor relationships.",
    {
      filePath: z.string().describe("Absolute path to the .xer file"),
      activityId: z.string().optional().describe("P6 task_id"),
      activityCode: z.string().optional().describe("P6 task_code, used if activityId is omitted"),
    },
    withAudit("primavera_get_activity", async (args) => {
      try {
        const doc = loadDoc(args.filePath);
        const activities = getActivities(doc);
        const activity = activities.find((a) => (args.activityId && a.taskId === args.activityId) || (args.activityCode && a.code === args.activityCode));
        if (!activity) {
          return toToolResponse({ ok: false, error: `No activity matching ${args.activityId ? `id '${args.activityId}'` : `code '${args.activityCode}'`}. Pass activityId or activityCode.` });
        }
        const rels = getRelationships(doc);
        const predecessors = rels.filter((r) => r.taskId === activity.taskId).map((r) => ({ activityId: r.predTaskId, type: r.type, lagHours: r.lagHours }));
        const successors = rels.filter((r) => r.predTaskId === activity.taskId).map((r) => ({ activityId: r.taskId, type: r.type, lagHours: r.lagHours }));
        return toToolResponse({ ok: true, data: { ...activitySummary(activity), predecessors, successors } });
      } catch (err) {
        return toToolResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );

  server.tool(
    "primavera_list_wbs",
    "List the Work Breakdown Structure (WBS) hierarchy from a Primavera P6 .xer export.",
    { filePath: z.string().describe("Absolute path to the .xer file") },
    withAudit("primavera_list_wbs", async (args) => {
      try {
        const doc = loadDoc(args.filePath);
        const wbs = getWbs(doc);
        return toToolResponse({ ok: true, data: { count: wbs.length, wbs } });
      } catch (err) {
        return toToolResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );

  server.tool(
    "bimazim_sync_schedule_to_timeliner",
    "Push selected Primavera P6 activities (from a .xer export) into Navisworks TimeLiner as 4D " +
      "tasks, each attached to a model selection/search set you've already created — the 'P6 linked " +
      "with everything else BIM-AZIM controls' bridge. Matches by activity code or name against any " +
      "existing TimeLiner task of the same name: creates a new task if none exists, updates it " +
      "(dates/progress/attached set) if one already does, so re-running this after a P6 update " +
      "doesn't create duplicates. One-directional (P6 -> Navisworks) — this does not write back to P6.",
    {
      filePath: z.string().describe("Absolute path to the .xer file"),
      mappings: z.array(z.object({
        activityCode: z.string().describe("P6 task_code to pull dates/progress/name from"),
        navisSet: z.string().describe("Navisworks selection or search set name to attach the task to"),
        taskType: z.string().optional().describe("TimeLiner task type, e.g. Construct/Demolish (default Construct)"),
      })).min(1),
    },
    withAudit("bimazim_sync_schedule_to_timeliner", async (args) => {
      try {
        const doc = loadDoc(args.filePath);
        const activities = getActivities(doc);
        const existing = await navisClient.callTool<{ tasks: { name: string }[] }>("navis_timeliner_list_tasks", {});
        const existingNames = new Set((existing.ok ? existing.data?.tasks ?? [] : []).map((t) => t.name));

        const results: { activityCode: string; action: string; detail?: string }[] = [];
        for (const m of args.mappings) {
          const activity = activities.find((a) => a.code === m.activityCode);
          if (!activity) {
            results.push({ activityCode: m.activityCode, action: "skipped", detail: "No matching P6 activity code in this .xer" });
            continue;
          }
          const payload = {
            name: activity.name || activity.code,
            displayId: activity.code,
            plannedStart: activity.plannedStart ?? undefined,
            plannedEnd: activity.plannedEnd ?? undefined,
            actualStart: activity.actualStart ?? undefined,
            actualEnd: activity.actualEnd ?? undefined,
            progressPercent: activity.physCompletePct,
            taskType: m.taskType ?? "Construct",
            selectionSet: m.navisSet,
          };
          if (existingNames.has(payload.name)) {
            const res = await navisClient.callTool("navis_timeliner_update_task", { task: payload.name, ...payload });
            results.push({ activityCode: m.activityCode, action: res.ok ? "updated" : "failed", detail: res.ok ? undefined : res.error });
          } else {
            const res = await navisClient.callTool("navis_timeliner_add_task", payload);
            results.push({ activityCode: m.activityCode, action: res.ok ? "created" : "failed", detail: res.ok ? undefined : res.error });
          }
        }
        return toToolResponse({ ok: true, data: { requested: args.mappings.length, results } });
      } catch (err) {
        return toToolResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );
}
