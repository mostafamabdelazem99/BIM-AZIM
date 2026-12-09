import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import ExcelJS from "exceljs";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolBridge } from "../bridge/engine-client.js";
import { toToolResponse, withAudit } from "./types.js";

/**
 * Clash-coordination workflow tools modeled on Clashtrix (clashtrix.com), a well-known commercial
 * Navisworks add-in. Clashtrix is Navisworks-only (its own site: "Works with Navisworks Manage
 * 2019-2027") — these are registered as navis_* tools, not Revit ones, for the same reason.
 *
 * Scope, honestly: Clashtrix ships ~40 functions across 7 named tools. This covers the 4 that are
 * genuinely new orchestration value and buildable as pure server-side logic over the existing
 * navis_* bridge tools (no new interactive UI, which an MCP tool call can't provide anyway):
 *   - Group Clashes      -> navis_group_clashes
 *   - Bulk Actions       -> navis_bulk_update_clash_tests
 *   - Auto Update        -> navis_auto_update_clashes
 *   - Clash Matrix       -> navis_clash_matrix (exports a real colored .xlsx, like Clashtrix's own)
 * Two are deliberately NOT built here:
 *   - "Annotate Pro" is a continuous mouse-hover property readout inside the Navisworks viewport —
 *     there's no way to replicate a hover-driven live UI through a request/response MCP tool call.
 *     The closest real equivalent already exists: navis_get_item_properties (query-based, not
 *     hover-based).
 *   - "Test Sets Builder" (CSV -> bulk selection sets + clash tests) is skipped because the
 *     existing navis_create_search_set only supports ANDed conditions, so it can't produce
 *     Clashtrix's "combine multiple categories into one set" (an OR) without a deeper change to
 *     that tool first — flagged as follow-up work rather than shipped half-right.
 *
 * All four tools below call the existing navis_* bridge tools (navis_get_clash_results,
 * navis_set_clash_status, navis_edit_clash_results, navis_update_clash_test,
 * navis_get_item_properties) — no new Navisworks plugin C# was needed for them. The one plugin-side
 * change that WAS needed is upstream of all four: navis_get_clash_results previously returned only
 * {id, name, status, distance, description} per result — none of these tools work without the two
 * clashing items and a spatial location, so ResultJson (NavisCommandExecutor.cs) now also returns
 * item1/item2 (displayId, class, revitCategory, sourceModel) and a location {x,y,z} center point.
 */

interface ClashItemRef {
  displayId?: string;
  displayName?: string;
  class?: string;
  revitCategory?: string;
  sourceModel?: string;
  revitElementId?: string;
}

interface ClashResultRow {
  id: string;
  name: string;
  status: string;
  distance: number;
  description: string;
  assignedTo?: string;
  approvedBy?: string;
  item1?: ClashItemRef;
  item2?: ClashItemRef;
  location?: { x: number; y: number; z: number };
}

interface ClashResultsResponse {
  test: string;
  total: number;
  returned: number;
  filteredOut: number;
  results: ClashResultRow[];
}

async function fetchResults(
  navisClient: ToolBridge,
  test: string,
  statusFilter: string | undefined,
  limit: number,
): Promise<ClashResultsResponse> {
  const res = await navisClient.callTool<ClashResultsResponse>("navis_get_clash_results", {
    test,
    limit,
    ...(statusFilter ? { statusFilter } : {}),
  });
  if (!res.ok || !res.data) throw new Error(res.error || `Could not fetch clash results for '${test}'.`);
  return res.data;
}

function itemLabel(item: ClashItemRef | undefined): string {
  if (!item) return "(unknown)";
  return item.revitCategory || item.class || item.displayName || "(unknown)";
}

function distanceFeet(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2);
}

function defaultExportDir(): string {
  return path.join(os.homedir(), "Documents", "BIM-AZIM Exports");
}

function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, "_").trim().slice(0, 120) || "Clash-Matrix";
}

function resolveOutputPath(outputPath: string | undefined, fallbackFileName: string): string {
  const resolved = outputPath && outputPath.trim().length > 0 ? outputPath : path.join(defaultExportDir(), fallbackFileName);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  return resolved;
}

function deriveDiscipline(item: ClashItemRef | undefined, source: "sourceModel" | "revitCategory"): string {
  if (!item) return "Unknown";
  if (source === "revitCategory") return item.revitCategory || item.class || "Unknown";
  const name = item.sourceModel || item.revitCategory || item.class || "Unknown";
  const match = name.match(/^[^-_ ]+/);
  return (match ? match[0] : name).trim() || "Unknown";
}

const BRAND_ACCENT = "0D7A73";

export function registerNavisClashTrixTools(server: McpServer, navisClient: ToolBridge) {
  // ── Group Clashes ──
  server.tool(
    "navis_group_clashes",
    "Group clash results across one or more clash tests, the way Clashtrix's 'Group Clashes' does: by " +
      "spatial proximity (finds high-density clash zones) or by the pair of element types/categories " +
      "involved. Reads results via navis_get_clash_results (now including a location point and the two " +
      "clashing items) — no changes are made to the model or the clash tests.",
    {
      tests: z.array(z.string()).min(1).describe("Clash test names or GUIDs to pull results from"),
      by: z.enum(["location", "type"]).default("location").describe("Group by spatial proximity or by element-type pair"),
      locationToleranceFeet: z.number().default(5).describe("Cluster radius for by=location, in model units (feet if imperial)"),
      statusFilter: z.string().optional().describe("Only consider results in this status (New/Active/Reviewed/Approved/Resolved)"),
      limitPerTest: z.number().default(300).describe("Max results pulled per test"),
      minClusterSize: z.number().default(2).describe("Omit clusters/groups smaller than this from the output"),
    },
    withAudit("navis_group_clashes", async (args) => {
      try {
        type Member = { test: string; id: string; name: string };
        const locClusters: { center: { x: number; y: number; z: number }; members: Member[] }[] = [];
        const typeGroups = new Map<string, { label: string; members: Member[] }>();
        let consideredTotal = 0;

        for (const test of args.tests) {
          const data = await fetchResults(navisClient, test, args.statusFilter, args.limitPerTest);
          for (const r of data.results) {
            consideredTotal++;
            const member: Member = { test: data.test, id: r.id, name: r.name };

            if (args.by === "location") {
              if (!r.location) continue;
              let placed = false;
              for (const cluster of locClusters) {
                if (distanceFeet(cluster.center, r.location) <= args.locationToleranceFeet) {
                  const n = cluster.members.length;
                  cluster.center = {
                    x: (cluster.center.x * n + r.location.x) / (n + 1),
                    y: (cluster.center.y * n + r.location.y) / (n + 1),
                    z: (cluster.center.z * n + r.location.z) / (n + 1),
                  };
                  cluster.members.push(member);
                  placed = true;
                  break;
                }
              }
              if (!placed) locClusters.push({ center: { ...r.location }, members: [member] });
            } else {
              const a = itemLabel(r.item1);
              const b = itemLabel(r.item2);
              const key = [a, b].sort().join(" <-> ");
              const existing = typeGroups.get(key);
              if (existing) existing.members.push(member);
              else typeGroups.set(key, { label: key, members: [member] });
            }
          }
        }

        if (args.by === "location") {
          const clusters = locClusters
            .filter((c) => c.members.length >= args.minClusterSize)
            .sort((a, b) => b.members.length - a.members.length)
            .map((c) => ({
              center: c.center,
              count: c.members.length,
              highDensity: c.members.length >= 3,
              members: c.members,
            }));
          return toToolResponse({
            ok: true,
            data: { groupedBy: "location", toleranceFeet: args.locationToleranceFeet, consideredTotal, clusterCount: clusters.length, clusters },
          });
        }

        const groups = Array.from(typeGroups.values())
          .filter((g) => g.members.length >= args.minClusterSize)
          .sort((a, b) => b.members.length - a.members.length)
          .map((g) => ({ pair: g.label, count: g.members.length, members: g.members }));
        return toToolResponse({ ok: true, data: { groupedBy: "type", consideredTotal, groupCount: groups.length, groups } });
      } catch (err) {
        return toToolResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );

  // ── Bulk Actions ──
  server.tool(
    "navis_bulk_update_clash_tests",
    "Apply the same settings change to many Clash Detective tests at once, the way Clashtrix's 'Bulk " +
      "Actions' does — tolerance, test type, or composite-object clashing, across every test you list. " +
      "Calls navis_update_clash_test once per test; one failure doesn't stop the rest.",
    {
      tests: z.array(z.string()).min(1).describe("Clash test names or GUIDs to update"),
      tolerance: z.number().optional().describe("New tolerance, model units"),
      testType: z.enum(["Hard", "HardConservative", "Clearance", "Duplicates"]).optional(),
      mergeComposites: z.boolean().optional(),
    },
    withAudit("navis_bulk_update_clash_tests", async (args) => {
      const patch: Record<string, unknown> = {};
      if (args.tolerance !== undefined) patch.tolerance = args.tolerance;
      if (args.testType !== undefined) patch.testType = args.testType;
      if (args.mergeComposites !== undefined) patch.mergeComposites = args.mergeComposites;
      if (Object.keys(patch).length === 0) {
        return toToolResponse({ ok: false, error: "Nothing to update — pass at least one of tolerance/testType/mergeComposites." });
      }
      const results: { test: string; ok: boolean; error?: string }[] = [];
      for (const test of args.tests) {
        const res = await navisClient.callTool("navis_update_clash_test", { test, ...patch });
        results.push({ test, ok: res.ok, error: res.ok ? undefined : res.error });
      }
      const updated = results.filter((r) => r.ok).length;
      return toToolResponse({ ok: true, data: { requested: args.tests.length, updated, failed: results.filter((r) => !r.ok) } });
    }),
  );

  // ── Auto Update ──
  const ruleShape = z.object({
    name: z.string().optional().describe("Label for this rule, shown in the result summary"),
    when: z.object({
      minDistanceFeet: z.number().optional(),
      maxDistanceFeet: z.number().optional(),
      minZFeet: z.number().optional().describe("Clash location's Z at or above this (e.g. 'above a height')"),
      maxZFeet: z.number().optional(),
      eitherClassContains: z.string().optional().describe("Matches if item1 OR item2's class/category contains this (case-insensitive)"),
      bothClassContain: z.array(z.string()).length(2).optional().describe("[a,b]: item1 contains a AND item2 contains b, or vice versa"),
      propertyTab: z.string().optional().describe("With propertyName/propertyEquals|Contains: checks this property on both items"),
      propertyName: z.string().optional(),
      propertyEquals: z.string().optional(),
      propertyContains: z.string().optional(),
    }),
    then: z.object({
      status: z.enum(["New", "Active", "Reviewed", "Approved", "Resolved"]).optional(),
      assignedTo: z.string().optional(),
      approvedBy: z.string().optional(),
      comment: z.string().optional(),
    }),
  });

  server.tool(
    "navis_auto_update_clashes",
    "Rule-based bulk triage of clash results, the way Clashtrix's 'Auto Update' does: define rules " +
      "(distance, clash-location height, element type/category, or an item property match) and an " +
      "action (set status / assignedTo / approvedBy / add a comment). Rules are evaluated in order, " +
      "first match wins per clash. Defaults to dryRun so you can see what would change before anything " +
      "is actually written — pass dryRun:false to apply.",
    {
      tests: z.array(z.string()).min(1),
      statusFilter: z.string().optional().describe("Only evaluate results currently in this status (e.g. 'New')"),
      limitPerTest: z.number().default(500),
      rules: z.array(ruleShape).min(1),
      dryRun: z.boolean().default(true),
    },
    withAudit("navis_auto_update_clashes", async (args) => {
      try {
        const propCache = new Map<string, Record<string, Record<string, string>>>();
        async function getProps(displayId: string | undefined): Promise<Record<string, Record<string, string>> | null> {
          if (!displayId) return null;
          const cached = propCache.get(displayId);
          if (cached) return cached;
          const res = await navisClient.callTool<{ items: { properties: Record<string, Record<string, string>> }[] }>(
            "navis_get_item_properties",
            { displayIds: [displayId], limit: 1 },
          );
          const props = res.ok ? res.data?.items?.[0]?.properties ?? {} : {};
          propCache.set(displayId, props);
          return props;
        }
        function propMatches(props: Record<string, Record<string, string>> | null, tab: string, name: string, equals?: string, contains?: string): boolean {
          if (!props) return false;
          const tabObj = props[tab];
          if (!tabObj) return false;
          const val = tabObj[name];
          if (val === undefined) return false;
          if (equals !== undefined) return val.toLowerCase() === equals.toLowerCase();
          if (contains !== undefined) return val.toLowerCase().includes(contains.toLowerCase());
          return true;
        }

        const matchCounts = args.rules.map((r, i) => ({ index: i, name: r.name || `Rule ${i + 1}`, count: 0 }));
        // Batched by (test, action-signature) so each distinct action across all matched clashes in a
        // test is applied with as few bridge calls as possible.
        const pendingStatus = new Map<string, { test: string; status: string; clashIds: string[] }>();
        const pendingEdit = new Map<string, { test: string; clashIds: string[]; assignedTo?: string; approvedBy?: string; comment?: string }>();
        let evaluated = 0;
        let unmatched = 0;

        for (const test of args.tests) {
          const data = await fetchResults(navisClient, test, args.statusFilter, args.limitPerTest);
          for (const r of data.results) {
            evaluated++;
            let matchedRuleIndex = -1;
            for (let i = 0; i < args.rules.length && matchedRuleIndex < 0; i++) {
              const w = args.rules[i].when;
              let ok = true;
              if (ok && w.minDistanceFeet !== undefined) ok = r.distance >= w.minDistanceFeet;
              if (ok && w.maxDistanceFeet !== undefined) ok = r.distance <= w.maxDistanceFeet;
              if (ok && w.minZFeet !== undefined) ok = (r.location?.z ?? -Infinity) >= w.minZFeet;
              if (ok && w.maxZFeet !== undefined) ok = (r.location?.z ?? Infinity) <= w.maxZFeet;
              if (ok && w.eitherClassContains) {
                const needle = w.eitherClassContains.toLowerCase();
                ok = itemLabel(r.item1).toLowerCase().includes(needle) || itemLabel(r.item2).toLowerCase().includes(needle);
              }
              if (ok && w.bothClassContain) {
                const [a, b] = w.bothClassContain.map((s) => s.toLowerCase());
                const l1 = itemLabel(r.item1).toLowerCase();
                const l2 = itemLabel(r.item2).toLowerCase();
                ok = (l1.includes(a) && l2.includes(b)) || (l1.includes(b) && l2.includes(a));
              }
              if (ok && w.propertyName) {
                const tab = w.propertyTab || "Element";
                const p1 = await getProps(r.item1?.displayId);
                const p2 = await getProps(r.item2?.displayId);
                ok = propMatches(p1, tab, w.propertyName, w.propertyEquals, w.propertyContains)
                  || propMatches(p2, tab, w.propertyName, w.propertyEquals, w.propertyContains);
              }
              if (ok) matchedRuleIndex = i;
            }

            if (matchedRuleIndex < 0) {
              unmatched++;
              continue;
            }
            matchCounts[matchedRuleIndex].count++;
            const action = args.rules[matchedRuleIndex].then;

            if (action.status) {
              const key = `${test}::${action.status}`;
              const bucket = pendingStatus.get(key) ?? { test, status: action.status, clashIds: [] };
              bucket.clashIds.push(r.id);
              pendingStatus.set(key, bucket);
            }
            if (action.assignedTo || action.approvedBy || action.comment) {
              const key = `${test}::${action.assignedTo ?? ""}::${action.approvedBy ?? ""}::${action.comment ?? ""}`;
              const bucket = pendingEdit.get(key) ?? { test, clashIds: [], assignedTo: action.assignedTo, approvedBy: action.approvedBy, comment: action.comment };
              bucket.clashIds.push(r.id);
              pendingEdit.set(key, bucket);
            }
          }
        }

        const plannedActions = [
          ...Array.from(pendingStatus.values()).map((b) => ({ type: "setStatus", test: b.test, status: b.status, count: b.clashIds.length })),
          ...Array.from(pendingEdit.values()).map((b) => ({
            type: "edit", test: b.test, count: b.clashIds.length,
            assignedTo: b.assignedTo, approvedBy: b.approvedBy, comment: b.comment,
          })),
        ];

        if (!args.dryRun) {
          for (const b of pendingStatus.values()) {
            await navisClient.callTool("navis_set_clash_status", { test: b.test, clashIds: b.clashIds, status: b.status });
          }
          for (const b of pendingEdit.values()) {
            await navisClient.callTool("navis_edit_clash_results", {
              test: b.test, clashIds: b.clashIds,
              ...(b.assignedTo ? { assignedTo: b.assignedTo } : {}),
              ...(b.approvedBy ? { approvedBy: b.approvedBy } : {}),
              ...(b.comment ? { comment: b.comment } : {}),
            });
          }
        }

        return toToolResponse({
          ok: true,
          data: { dryRun: args.dryRun, evaluated, unmatched, byRule: matchCounts, actions: plannedActions },
        });
      } catch (err) {
        return toToolResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );

  // ── Clash Matrix ──
  server.tool(
    "navis_clash_matrix",
    "Export clash results from one or more tests as a colored discipline cross-tab in a real .xlsx " +
      "file, the way Clashtrix's 'Clash Matrix' does. Discipline is derived either from each clashing " +
      "item's source model name (text before the first '-'/'_'/space — the usual ARC-xxx.nwc/STR-xxx.nwc " +
      "convention) or its Revit category; this is a heuristic; always worth a glance against real " +
      "model names first. A lighter scope than Clashtrix's own matrix: no test tolerance/selection " +
      "columns, just counts by discipline pair plus a per-test status summary.",
    {
      tests: z.array(z.string()).min(1),
      statusFilter: z.string().optional(),
      limitPerTest: z.number().default(1000),
      disciplineSource: z.enum(["sourceModel", "revitCategory"]).default("sourceModel"),
      fileName: z.string().optional().describe("Defaults to Clash-Matrix.xlsx"),
      outputPath: z.string().optional().describe("Absolute .xlsx path. Defaults to Documents/BIM-AZIM Exports/<fileName>"),
    },
    withAudit("navis_clash_matrix", async (args) => {
      try {
        const matrix = new Map<string, Map<string, number>>();
        const disciplines = new Set<string>();
        const perTestSummary: { test: string; total: number; byStatus: Record<string, number> }[] = [];

        function bump(a: string, b: string) {
          disciplines.add(a);
          disciplines.add(b);
          for (const [x, y] of [[a, b], [b, a]] as const) {
            const row = matrix.get(x) ?? new Map<string, number>();
            row.set(y, (row.get(y) ?? 0) + 1);
            matrix.set(x, row);
          }
        }

        for (const test of args.tests) {
          const data = await fetchResults(navisClient, test, args.statusFilter, args.limitPerTest);
          const byStatus: Record<string, number> = {};
          for (const r of data.results) {
            byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
            const a = deriveDiscipline(r.item1, args.disciplineSource);
            const b = deriveDiscipline(r.item2, args.disciplineSource);
            bump(a, b);
          }
          perTestSummary.push({ test: data.test, total: data.total, byStatus });
        }

        const disciplineList = Array.from(disciplines).sort();
        const maxCount = Math.max(1, ...disciplineList.flatMap((a) => disciplineList.map((b) => matrix.get(a)?.get(b) ?? 0)));

        const workbook = new ExcelJS.Workbook();
        workbook.creator = "BIM-AZIM";
        workbook.created = new Date();

        const matrixSheet = workbook.addWorksheet("Discipline Matrix");
        matrixSheet.addRow(["", ...disciplineList]);
        matrixSheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
        matrixSheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${BRAND_ACCENT}` } };
        for (const a of disciplineList) {
          const row = matrixSheet.addRow([a, ...disciplineList.map((b) => matrix.get(a)?.get(b) ?? 0)]);
          row.getCell(1).font = { bold: true };
          disciplineList.forEach((b, i) => {
            const count = matrix.get(a)?.get(b) ?? 0;
            const cell = row.getCell(i + 2);
            if (count === 0) return;
            const intensity = Math.min(1, count / maxCount);
            const shade = Math.round(255 - intensity * 180).toString(16).padStart(2, "0").toUpperCase();
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${shade}E8E3` } };
          });
        }
        matrixSheet.columns.forEach((col) => { col.width = 16; });

        const summarySheet = workbook.addWorksheet("Summary");
        const statusCols = ["New", "Active", "Reviewed", "Approved", "Resolved"];
        summarySheet.addRow(["Test", "Total", ...statusCols]);
        summarySheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
        summarySheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${BRAND_ACCENT}` } };
        for (const s of perTestSummary) {
          summarySheet.addRow([s.test, s.total, ...statusCols.map((c) => s.byStatus[c] ?? 0)]);
        }
        summarySheet.columns.forEach((col) => { col.width = 18; });

        const fileName = sanitizeFileName(args.fileName ?? "Clash-Matrix") + ".xlsx";
        const outPath = resolveOutputPath(args.outputPath, fileName);
        await workbook.xlsx.writeFile(outPath);

        return toToolResponse({
          ok: true,
          data: { path: outPath, disciplines: disciplineList, testsProcessed: args.tests.length, summary: perTestSummary },
        });
      } catch (err) {
        return toToolResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );
}
