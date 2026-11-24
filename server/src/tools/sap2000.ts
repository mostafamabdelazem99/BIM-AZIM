import { z } from "zod";
import { defineTool } from "./types.js";

/**
 * CSI SAP2000 tool catalog.
 *
 * Every tool here forwards to the shared BimAzim.CsiBridge .NET service (plugins/CSI), running
 * with BIMAZIM_CSI_PRODUCT=sap2000, which attaches to a running SAP2000 session via CSI's OAPI
 * object model (SapModel). etabs.ts and safe.ts expose the identical tool set against their own
 * bridge instance, since SAP2000/ETABS/SAFE share one API. See docs/ARCHITECTURE.md.
 */
export const sap2000Tools = [
  defineTool({
    name: "sap2000_get_model_info",
    description: "Get the name, path, and connection status of the currently open SAP2000 model.",
    inputShape: {},
    bridgeToolName: "get_model_info",
  }),

  defineTool({
    name: "sap2000_add_point",
    description: "Add a point (joint) at the given global coordinates.",
    inputShape: {
      x: z.number(),
      y: z.number(),
      z: z.number(),
      userName: z.string().optional().describe("Optional user-assigned point name; otherwise SAP2000 auto-names it."),
    },
    bridgeToolName: "add_point",
  }),

  defineTool({
    name: "sap2000_add_frame",
    description: "Add a frame object (beam/column/brace) between two points by coordinates.",
    inputShape: {
      start: z.object({ x: z.number(), y: z.number(), z: z.number() }),
      end: z.object({ x: z.number(), y: z.number(), z: z.number() }),
      sectionName: z.string().default("Default").describe("Name of a frame section already defined via sap2000_define_frame_section."),
      userName: z.string().optional(),
    },
    bridgeToolName: "add_frame",
  }),

  defineTool({
    name: "sap2000_delete_objects",
    description: "Delete points and/or frame objects by name.",
    inputShape: {
      pointNames: z.array(z.string()).optional(),
      frameNames: z.array(z.string()).optional(),
    },
    bridgeToolName: "delete_objects",
  }),

  defineTool({
    name: "sap2000_define_material",
    description: "Define a material property (steel, concrete, etc.) by name and type.",
    inputShape: {
      name: z.string(),
      materialType: z.enum(["Steel", "Concrete", "Aluminum", "ColdFormed", "Rebar", "Tendon"]).default("Steel"),
    },
    bridgeToolName: "define_material",
  }),

  defineTool({
    name: "sap2000_define_frame_section",
    description: "Define a frame section property — a rectangular or circular solid section referencing an existing material.",
    inputShape: {
      name: z.string(),
      shape: z.enum(["rectangle", "circle"]).default("rectangle"),
      materialName: z.string(),
      depth: z.number().optional().describe("Required for shape=rectangle."),
      width: z.number().optional().describe("Required for shape=rectangle."),
      diameter: z.number().optional().describe("Required for shape=circle."),
    },
    bridgeToolName: "define_frame_section",
  }),

  defineTool({
    name: "sap2000_assign_frame_section",
    description: "Assign a defined frame section property to an existing frame object.",
    inputShape: {
      frameName: z.string(),
      sectionName: z.string(),
    },
    bridgeToolName: "assign_frame_section",
  }),

  defineTool({
    name: "sap2000_define_load_pattern",
    description: "Define a load pattern (Dead, Live, Wind, Seismic) by name.",
    inputShape: {
      name: z.string(),
      patternType: z.enum(["Dead", "Live", "Wind", "Seismic"]).default("Live"),
      selfWeightMultiplier: z.number().optional().describe("Self-weight multiplier; defaults to 1.0 for Dead, 0.0 otherwise."),
    },
    bridgeToolName: "define_load_pattern",
  }),

  defineTool({
    name: "sap2000_assign_point_load",
    description: "Assign a concentrated force/moment load to a point under a given load pattern.",
    inputShape: {
      pointName: z.string(),
      loadPattern: z.string(),
      force: z.array(z.number()).min(3).max(6).describe("[Fx, Fy, Fz] or [Fx, Fy, Fz, Mx, My, Mz] in the model's force/moment units."),
    },
    bridgeToolName: "assign_point_load",
  }),

  defineTool({
    name: "sap2000_assign_frame_load",
    description: "Assign a uniformly distributed load to a frame object under a given load pattern.",
    inputShape: {
      frameName: z.string(),
      loadPattern: z.string(),
      valuePerLength: z.number(),
      direction: z.number().int().optional().describe("CSI load direction code; defaults to global gravity (-Z)."),
    },
    bridgeToolName: "assign_frame_load",
  }),

  defineTool({
    name: "sap2000_run_analysis",
    description: "Run the structural analysis on the current model.",
    inputShape: {},
    bridgeToolName: "run_analysis",
  }),

  defineTool({
    name: "sap2000_get_joint_displacements",
    description: "Get joint (point) displacement results for a point, optionally scoped to one load case.",
    inputShape: {
      pointName: z.string(),
      loadCase: z.string().optional(),
    },
    bridgeToolName: "get_joint_displacements",
  }),

  defineTool({
    name: "sap2000_get_frame_forces",
    description: "Get internal frame force/moment results along a frame object, optionally scoped to one load case.",
    inputShape: {
      frameName: z.string(),
      loadCase: z.string().optional(),
    },
    bridgeToolName: "get_frame_forces",
  }),

  defineTool({
    name: "sap2000_get_base_reactions",
    description: "Get base reaction totals for the current model, optionally scoped to one load case.",
    inputShape: {
      loadCase: z.string().optional(),
    },
    bridgeToolName: "get_base_reactions",
  }),

  defineTool({
    name: "sap2000_get_point_list",
    description: "List the names of every point (joint) object in the model.",
    inputShape: {},
    bridgeToolName: "get_point_list",
  }),

  defineTool({
    name: "sap2000_get_frame_list",
    description: "List the names of every frame object in the model.",
    inputShape: {},
    bridgeToolName: "get_frame_list",
  }),

  defineTool({
    name: "sap2000_get_point_coordinates",
    description: "Get the global X/Y/Z coordinates of a point by name.",
    inputShape: {
      pointName: z.string(),
    },
    bridgeToolName: "get_point_coordinates",
  }),

  defineTool({
    name: "sap2000_assign_point_restraint",
    description: "Assign a support restraint to a point — fully fixed by default, or a specific 6-DOF [UX,UY,UZ,RX,RY,RZ] pattern.",
    inputShape: {
      pointName: z.string(),
      fixed: z.boolean().optional().describe("True for a fully fixed support (default); ignored if restraint is given."),
      restraint: z.array(z.boolean()).length(6).optional().describe("Explicit 6-element [UX, UY, UZ, RX, RY, RZ] restraint pattern."),
    },
    bridgeToolName: "assign_point_restraint",
  }),

  defineTool({
    name: "sap2000_add_area",
    description: "Add an area object (slab/wall/shell) from an ordered polygon of 3+ points.",
    inputShape: {
      polygon: z.array(z.object({ x: z.number(), y: z.number(), z: z.number() })).min(3),
      sectionName: z.string().default("Default").describe("Name of an existing area (shell) section."),
      userName: z.string().optional(),
    },
    bridgeToolName: "add_area",
  }),

  defineTool({
    name: "sap2000_assign_area_load",
    description: "Assign a uniform pressure load to an area object under a given load pattern.",
    inputShape: {
      areaName: z.string(),
      loadPattern: z.string(),
      value: z.number(),
      direction: z.number().int().optional().describe("CSI load direction code; defaults to global gravity (-Z)."),
    },
    bridgeToolName: "assign_area_load",
  }),

  defineTool({
    name: "sap2000_unlock_model",
    description: "Unlock the model after an analysis run so geometry/load edits are possible again (this invalidates existing results until you re-run the analysis).",
    inputShape: {},
    bridgeToolName: "unlock_model",
  }),

  defineTool({
    name: "sap2000_save_file",
    description: "Save the current model, optionally to a new path.",
    inputShape: {
      path: z.string().optional(),
    },
    bridgeToolName: "save_file",
  }),

  defineTool({
    name: "sap2000_open_file",
    description: "Open an existing SAP2000 model file (.sdb).",
    inputShape: {
      path: z.string(),
    },
    bridgeToolName: "open_file",
  }),
] as const;
