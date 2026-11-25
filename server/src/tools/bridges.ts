import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ToolBridge } from "../bridge/engine-client.js";
import { withAudit } from "./types.js";

/**
 * Cross-engine bridge tools: BIM authoring (Revit) -> structural-analysis software
 * (SAP2000/ETABS/SAFE/Robot) and back. Unlike every other tool in this repo, these call TWO
 * engine clients from inside one handler, so they can't use the defineTool/registerAll single-
 * bridge pattern — they're registered directly here via registerBridgeTools(server, clients).
 *
 * Scope, deliberately: this is the one real, broadly useful cross-engine workflow (push structural
 * geometry out for analysis, pull results back) — NOT an attempt to wire all 18 engines to each
 * other pairwise, which would mostly be meaningless (e.g. EPANET has no reason to talk to AGi32).
 *
 * Honesty notes:
 * - Revit's `revit_get_structural_framing_geometry` returns points in Revit's internal decimal-feet
 *   units (a stable, documented Revit API fact) — `unitScale` here converts feet to whatever units
 *   the target engine's model is already set up in (default 0.3048 for feet -> meters; pass 1 if
 *   your SAP2000/ETABS/SAFE/Robot model uses feet). There is no automatic unit *detection* on the
 *   target side — get this wrong and your structural model will be the wrong size.
 * - Section/profile names are NOT translated from Revit type names — you pass an existing section
 *   name already defined in the target model (e.g. via sap2000_define_frame_section first). This
 *   bridge moves geometry, not full cross-platform section libraries.
 * - CSI's `Results.*` ref-array calls and RobotOM's results API both carry the same unverified-on-
 *   real-hardware caveat documented in plugins/CSI and plugins/Robot — pulling results back
 *   through this bridge inherits that risk.
 */

const FEET_TO_METERS = 0.3048;

interface StructuralEngineClients {
  sap2000: ToolBridge;
  etabs: ToolBridge;
  safe: ToolBridge;
  robot: ToolBridge;
}

interface RevitLikeClient {
  callTool<T = unknown>(toolName: string, args: Record<string, unknown>): Promise<{ ok: boolean; data?: T; error?: string }>;
}

function textResult(payload: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }] };
}

function errorResult(message: string) {
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

interface FramingElement {
  elementId: number;
  category: string;
  familyName: string;
  typeName: string;
  materialName: string;
  startPointFeet: { x: number; y: number; z: number };
  endPointFeet: { x: number; y: number; z: number };
}

export function registerBridgeTools(
  server: McpServer,
  revitClient: RevitLikeClient,
  structuralClients: StructuralEngineClients,
) {
  server.tool(
    "bimazim_sync_revit_to_structural",
    "Push Structural Framing (beams/braces) or Structural Columns geometry from the open Revit model into a " +
      "structural-analysis engine (SAP2000, ETABS, SAFE, or Robot Structural Analysis) as frames/bars. Returns a " +
      "mapping table (Revit element ID -> structural engine element name/number) to use later with " +
      "bimazim_pull_structural_results_to_revit. Needs Revit AND the target engine's bridge both reachable. " +
      "Section/material names are NOT translated automatically — define the section in the target model first " +
      "and pass its name via sectionName.",
    {
      targetEngine: z.enum(["sap2000", "etabs", "safe", "robot"]),
      category: z.enum(["Structural Framing", "Structural Columns"]).default("Structural Framing"),
      sectionName: z.string().optional().describe("Existing section/profile name in the target model to assign to every created member; omitted means the target engine's own default."),
      unitScale: z.number().default(FEET_TO_METERS).describe("Multiplier converting Revit's internal feet to the target model's length unit. Default 0.3048 (feet -> meters); pass 1 if the target model is also in feet."),
      dryRun: z.boolean().default(false).describe("If true, read Revit geometry and report exactly what WOULD be created (converted coordinates, element count) without creating anything in the target engine. Recommended before a real push on an unfamiliar model."),
    },
    withAudit("bimazim_sync_revit_to_structural", async ({ targetEngine, category, sectionName, unitScale, dryRun }) => {
      const framing = await revitClient.callTool<{ elements: FramingElement[] }>("get_structural_framing_geometry", { category });
      if (!framing.ok) return errorResult(`Could not read Revit geometry: ${framing.error}`);
      const elements = framing.data?.elements ?? [];
      if (elements.length === 0) return textResult({ ok: true, mapping: [], message: `No ${category} elements found in the active Revit document.` });

      if (dryRun) {
        const preview = elements.map((el) => ({
          revitElementId: el.elementId,
          materialName: el.materialName,
          typeName: el.typeName,
          start: { x: el.startPointFeet.x * unitScale, y: el.startPointFeet.y * unitScale, z: el.startPointFeet.z * unitScale },
          end: { x: el.endPointFeet.x * unitScale, y: el.endPointFeet.y * unitScale, z: el.endPointFeet.z * unitScale },
        }));
        return textResult({
          ok: true,
          dryRun: true,
          targetEngine,
          wouldCreate: preview.length,
          sectionName: sectionName ?? "(target engine default)",
          preview,
          message: "Nothing was created — dryRun was true. Re-run with dryRun: false to push this geometry for real.",
        });
      }

      const client = structuralClients[targetEngine];
      const mapping: { revitElementId: number; structuralName: string; materialName: string; typeName: string }[] = [];
      const failures: { revitElementId: number; error: string }[] = [];

      for (const el of elements) {
        const start = {
          x: el.startPointFeet.x * unitScale,
          y: el.startPointFeet.y * unitScale,
          z: el.startPointFeet.z * unitScale,
        };
        const end = {
          x: el.endPointFeet.x * unitScale,
          y: el.endPointFeet.y * unitScale,
          z: el.endPointFeet.z * unitScale,
        };

        try {
          if (targetEngine === "robot") {
            const startNode = await client.callTool<{ number: number }>("add_node", start);
            if (!startNode.ok) throw new Error(startNode.error ?? "add_node failed");
            const endNode = await client.callTool<{ number: number }>("add_node", end);
            if (!endNode.ok) throw new Error(endNode.error ?? "add_node failed");
            const bar = await client.callTool<{ number: number }>("add_bar", {
              startNode: startNode.data?.number,
              endNode: endNode.data?.number,
              sectionName,
            });
            if (!bar.ok) throw new Error(bar.error ?? "add_bar failed");
            mapping.push({ revitElementId: el.elementId, structuralName: String(bar.data?.number), materialName: el.materialName, typeName: el.typeName });
          } else {
            const frame = await client.callTool<{ name: string }>("add_frame", { start, end, sectionName: sectionName ?? "Default" });
            if (!frame.ok) throw new Error(frame.error ?? "add_frame failed");
            mapping.push({ revitElementId: el.elementId, structuralName: frame.data?.name ?? "", materialName: el.materialName, typeName: el.typeName });
          }
        } catch (err) {
          failures.push({ revitElementId: el.elementId, error: err instanceof Error ? err.message : String(err) });
        }
      }

      return textResult({
        ok: failures.length === 0,
        targetEngine,
        created: mapping.length,
        failed: failures.length,
        mapping,
        failures,
      });
    }),
  );

  server.tool(
    "bimazim_pull_structural_results_to_revit",
    "Read axial force results back from a structural-analysis engine for a set of members (from " +
      "bimazim_sync_revit_to_structural's mapping output) and write them onto the matching Revit elements as a " +
      "parameter — that parameter must already exist on those elements (create it as a project parameter in " +
      "Revit first; this tool only sets values, it doesn't define parameters). Needs Revit AND the source " +
      "engine's bridge both reachable.",
    {
      sourceEngine: z.enum(["sap2000", "etabs", "safe", "robot"]),
      mapping: z.array(z.object({ revitElementId: z.number(), structuralName: z.string() })).min(1),
      loadCase: z.string().describe("CSI load case name (sap2000/etabs/safe), or the Robot load-case number as a string."),
      parameterName: z.string().describe("Existing Revit parameter name to write the axial force into."),
      dryRun: z.boolean().default(false).describe("If true, read results and report what values WOULD be written without touching Revit. Recommended before overwriting a parameter you care about."),
    },
    withAudit("bimazim_pull_structural_results_to_revit", async ({ sourceEngine, mapping, loadCase, parameterName, dryRun }) => {
      const client = structuralClients[sourceEngine];
      let updated = 0;
      const failures: { revitElementId: number; error: string }[] = [];
      const preview: { revitElementId: number; structuralName: string; axialForce: number }[] = [];

      for (const { revitElementId, structuralName } of mapping) {
        try {
          let axialForce: number;
          if (sourceEngine === "robot") {
            const caseNumber = Number(loadCase);
            const barNumber = Number(structuralName);
            const forces = await client.callTool<{ fx: number }>("get_bar_forces", { caseNumber, barNumber, position: 0 });
            if (!forces.ok) throw new Error(forces.error ?? "get_bar_forces failed");
            axialForce = forces.data?.fx ?? 0;
          } else {
            const forces = await client.callTool<{ results: { p: number }[] }>("get_frame_forces", { frameName: structuralName, loadCase });
            if (!forces.ok) throw new Error(forces.error ?? "get_frame_forces failed");
            axialForce = forces.data?.results?.[0]?.p ?? 0;
          }

          if (dryRun) {
            preview.push({ revitElementId, structuralName, axialForce });
            continue;
          }

          const write = await revitClient.callTool("modify_element", { elementId: revitElementId, parameterName, value: axialForce });
          if (!write.ok) throw new Error(write.error ?? "modify_element failed");
          updated++;
        } catch (err) {
          failures.push({ revitElementId, error: err instanceof Error ? err.message : String(err) });
        }
      }

      if (dryRun) {
        return textResult({
          ok: failures.length === 0,
          dryRun: true,
          sourceEngine,
          wouldUpdate: preview.length,
          parameterName,
          preview,
          failures,
          message: "Nothing was written to Revit — dryRun was true. Re-run with dryRun: false to write these values for real.",
        });
      }

      return textResult({ ok: failures.length === 0, sourceEngine, updated, failed: failures.length, failures });
    }),
  );
}
