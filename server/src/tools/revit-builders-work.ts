import { z } from "zod";
import { defineTool } from "./types.js";

/**
 * Builders Work Automation — Phase 1 (MEP Element Scanner) only. See
 * docs/BUILDERS_WORK_PLAN.md for the full 9-phase plan; this is the one piece nothing else in
 * that plan can start without (real MEP geometry: numeric size, a location curve, a level —
 * none of which any existing tool returned before this).
 *
 * Deliberately narrow scope: Pipes and Ducts only (plain MEPCurve elements, which have a
 * LocationCurve). Pipe/Duct Fittings, Cable Trays, and Conduits are a documented follow-up
 * (Phase 6) — fittings are FamilyInstance elements with a LocationPoint, not a curve, and need
 * their own geometry handling this pass doesn't build.
 */
export const revitBuildersWorkTools = [
  defineTool({
    name: "revit_scan_mep_penetration_candidates",
    description:
      "Builders Work Automation, Phase 1: scan Pipes and Ducts (host model and/or loaded links) " +
      "with real geometry — shape (Round/Rectangular/Oval), diameter or width/height in millimeters, " +
      "a start/end point in host-model coordinates (already transformed from link space), and the " +
      "Reference Level name. This is read-only — it finds candidate MEP elements for the Builders " +
      "Work pipeline, it does not test them against any wall/floor yet (that's the intersection " +
      "engine, a separate, not-yet-built phase — see docs/BUILDERS_WORK_PLAN.md). Pipe/Duct " +
      "Fittings, Cable Trays, and Conduits are not covered yet either.",
    inputShape: {
      categories: z.array(z.enum(["Pipes", "Ducts"])).optional().describe("Default: both Pipes and Ducts"),
      levelName: z.string().optional().describe("Only elements whose Reference Level matches this name"),
      includeLinks: z.boolean().optional().describe("Also scan loaded MEP Revit Links, not just the host model"),
      linkNames: z.array(z.string()).optional().describe("Specific link names to scan (requires includeLinks); omit for all loaded links"),
      limit: z.number().optional().describe("Max elements returned across all requested categories (default 500)"),
    },
    bridgeToolName: "scan_mep_penetration_candidates",
  }),
];
