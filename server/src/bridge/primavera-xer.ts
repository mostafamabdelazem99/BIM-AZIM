import fs from "node:fs";

/**
 * Primavera P6 integration — honesty note up front, same convention as the rest of this repo:
 * P6 Professional (the desktop client almost everyone actually has) exposes NO live automation
 * API at all — no COM, no REST, nothing a plugin can attach to the way Revit/Navisworks/Tekla
 * expose theirs. The only universal, documented integration surface is the XER export/import
 * file format (File > Export > XER in P6), which has been stable across P6 versions for over a
 * decade. P6 EPPM (the enterprise web edition) does have a real REST API, but that needs an
 * enterprise license and a web server most users won't have — NOT implemented here, flagged as
 * follow-up, the same honest-non-implementation pattern as Trimble's push_model_version.
 *
 * So this is a file-based bridge: parse a .xer the user already exported from P6, read activities/
 * WBS/relationships out of it, and (via server/src/tools/primavera.ts's bimazim_sync_schedule_to_
 * timeliner) push selected activities into Navisworks TimeLiner using the TimeLiner tools that
 * already exist and already work (navis_timeliner_add_task/update_task) — "linked with every other
 * program BIM-AZIM controls" without needing a second, separate integration for that part.
 *
 * XER format (stable, plain text, tab-delimited):
 *   ERMHDR  <version> <date> <...header fields...>
 *   %T      <TABLE_NAME>              -- starts a table section
 *   %F      <field1>  <field2> ...    -- column names for the current table
 *   %R      <value1>  <value2> ...    -- one data row (as many %R lines as there are rows)
 *   %E                                -- end of file (some exports omit this)
 * Repeated for every table the export included (PROJECT, PROJWBS, TASK, TASKPRED, CALENDAR, ...).
 */

export interface XerDocument {
  header: string;
  tables: Record<string, Record<string, string>[]>;
}

export function parseXerFile(filePath: string): XerDocument {
  const raw = fs.readFileSync(filePath, "latin1"); // P6 XER exports are typically Windows-1252/Latin-1, not UTF-8
  return parseXerText(raw);
}

export function parseXerText(text: string): XerDocument {
  const lines = text.split(/\r\n|\r|\n/);
  const tables: Record<string, Record<string, string>[]> = {};
  let header = "";
  let currentTable: string | null = null;
  let currentFields: string[] = [];

  for (const line of lines) {
    if (line.length === 0) continue;
    const tab = line.indexOf("\t");
    const tag = tab === -1 ? line : line.slice(0, tab);

    if (tag === "ERMHDR") {
      header = line;
    } else if (tag === "%T") {
      currentTable = line.slice(3).trim();
      if (!tables[currentTable]) tables[currentTable] = [];
      currentFields = [];
    } else if (tag === "%F") {
      currentFields = line.split("\t").slice(1);
    } else if (tag === "%R") {
      if (!currentTable) continue;
      const values = line.split("\t").slice(1);
      const row: Record<string, string> = {};
      currentFields.forEach((field, i) => { row[field] = values[i] ?? ""; });
      tables[currentTable].push(row);
    }
    // %E (end of file) and anything else: ignored
  }

  return { header, tables };
}

export interface P6Activity {
  taskId: string;
  projectId: string;
  wbsId: string;
  code: string;
  name: string;
  statusCode: string;
  taskType: string;
  physCompletePct: number;
  plannedStart: string | null;
  plannedEnd: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  totalFloatHours: number | null;
}

export interface P6WbsNode {
  wbsId: string;
  projectId: string;
  parentWbsId: string | null;
  name: string;
}

export interface P6Relationship {
  taskId: string;
  predTaskId: string;
  type: string; // PR_FS, PR_SS, PR_FF, PR_SF
  lagHours: number;
}

/** P6 date fields look like "2026-03-01 08:00" or "2026-03-01"; this keeps just the date part. */
function toIsoDate(raw: string | undefined): string | null {
  if (!raw) return null;
  const m = raw.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

function toNumber(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isNaN(n) ? null : n;
}

export function getActivities(doc: XerDocument): P6Activity[] {
  const rows = doc.tables["TASK"] ?? [];
  return rows.map((r) => ({
    taskId: r["task_id"] ?? "",
    projectId: r["proj_id"] ?? "",
    wbsId: r["wbs_id"] ?? "",
    code: r["task_code"] ?? "",
    name: r["task_name"] ?? "",
    statusCode: r["status_code"] ?? "",
    taskType: r["task_type"] ?? "",
    physCompletePct: toNumber(r["phys_complete_pct"]) ?? 0,
    plannedStart: toIsoDate(r["target_start_date"]),
    plannedEnd: toIsoDate(r["target_end_date"]),
    actualStart: toIsoDate(r["act_start_date"]),
    actualEnd: toIsoDate(r["act_end_date"]),
    totalFloatHours: toNumber(r["total_float_hr_cnt"]),
  }));
}

export function getWbs(doc: XerDocument): P6WbsNode[] {
  const rows = doc.tables["PROJWBS"] ?? [];
  return rows.map((r) => ({
    wbsId: r["wbs_id"] ?? "",
    projectId: r["proj_id"] ?? "",
    parentWbsId: r["parent_wbs_id"] || null,
    name: r["wbs_name"] ?? "",
  }));
}

export function getRelationships(doc: XerDocument): P6Relationship[] {
  const rows = doc.tables["TASKPRED"] ?? [];
  return rows.map((r) => ({
    taskId: r["task_id"] ?? "",
    predTaskId: r["pred_task_id"] ?? "",
    type: r["pred_type"] ?? "",
    lagHours: toNumber(r["lag_hr_cnt"]) ?? 0,
  }));
}

export function getProjectNames(doc: XerDocument): { projectId: string; shortName: string }[] {
  const rows = doc.tables["PROJECT"] ?? [];
  return rows.map((r) => ({ projectId: r["proj_id"] ?? "", shortName: r["proj_short_name"] ?? "" }));
}
