import { z } from "zod";
import { defineTool } from "./types.js";

/**
 * Autodesk Robot Structural Analysis tool catalog.
 *
 * Every tool here forwards to the BimAzim.RobotBridge .NET service (plugins/Robot), which
 * attaches to a running Robot session via RobotOM — a distinct object model from CSI's OAPI
 * (nodes/bars rather than points/frames, integer-numbered rather than auto-named). See
 * docs/ARCHITECTURE.md.
 */
export const robotTools = [
  defineTool({
    name: "robot_get_model_info",
    description: "Get the file name and node/bar counts of the currently open Robot Structural Analysis project.",
    inputShape: {},
    bridgeToolName: "get_model_info",
  }),

  defineTool({
    name: "robot_add_node",
    description: "Add a node at the given coordinates.",
    inputShape: {
      x: z.number(),
      y: z.number(),
      z: z.number(),
      number: z.number().int().optional().describe("Explicit node number; otherwise the next unused number is assigned."),
    },
    bridgeToolName: "add_node",
  }),

  defineTool({
    name: "robot_add_bar",
    description: "Add a bar (beam/column/brace) between two existing nodes.",
    inputShape: {
      startNode: z.number().int(),
      endNode: z.number().int(),
      number: z.number().int().optional().describe("Explicit bar number; otherwise the next unused number is assigned."),
      sectionName: z.string().optional().describe("Name of an existing section label to assign to the bar."),
    },
    bridgeToolName: "add_bar",
  }),

  defineTool({
    name: "robot_delete_objects",
    description: "Delete nodes and/or bars by number.",
    inputShape: {
      nodeNumbers: z.array(z.number().int()).optional(),
      barNumbers: z.array(z.number().int()).optional(),
    },
    bridgeToolName: "delete_objects",
  }),

  defineTool({
    name: "robot_define_load_case",
    description: "Define a simple load case (Dead, Live, Wind, Seismic) with a given number and name.",
    inputShape: {
      number: z.number().int(),
      name: z.string(),
      nature: z.enum(["Dead", "Live", "Wind", "Seismic"]).default("Live"),
    },
    bridgeToolName: "define_load_case",
  }),

  defineTool({
    name: "robot_assign_nodal_load",
    description: "Assign a concentrated force to a node under a given load case.",
    inputShape: {
      caseNumber: z.number().int(),
      nodeNumber: z.number().int(),
      force: z.object({ fx: z.number().optional(), fy: z.number().optional(), fz: z.number().optional() }),
    },
    bridgeToolName: "assign_nodal_load",
  }),

  defineTool({
    name: "robot_assign_bar_load",
    description: "Assign a uniformly distributed load to a bar under a given load case.",
    inputShape: {
      caseNumber: z.number().int(),
      barNumber: z.number().int(),
      valuePerLength: z.number(),
    },
    bridgeToolName: "assign_bar_load",
  }),

  defineTool({
    name: "robot_run_analysis",
    description: "Run the structural calculation on the current project.",
    inputShape: {},
    bridgeToolName: "run_analysis",
  }),

  defineTool({
    name: "robot_get_node_displacements",
    description: "Get displacement results for a node under a given load case.",
    inputShape: {
      caseNumber: z.number().int(),
      nodeNumber: z.number().int(),
    },
    bridgeToolName: "get_node_displacements",
  }),

  defineTool({
    name: "robot_get_bar_forces",
    description: "Get internal force/moment results at a position along a bar under a given load case.",
    inputShape: {
      caseNumber: z.number().int(),
      barNumber: z.number().int(),
      position: z.number().min(0).max(1).default(0).describe("Normalized position along the bar, 0 (start) to 1 (end)."),
    },
    bridgeToolName: "get_bar_forces",
  }),

  defineTool({
    name: "robot_get_node_reactions",
    description: "Get support reaction forces/moments at a node under a given load case.",
    inputShape: {
      caseNumber: z.number().int(),
      nodeNumber: z.number().int(),
    },
    bridgeToolName: "get_node_reactions",
  }),

  defineTool({
    name: "robot_get_node_list",
    description: "List the numbers of every node currently defined in the structure.",
    inputShape: {
      maxNumber: z.number().int().optional().describe("Upper bound to scan up to (default 10000)."),
    },
    bridgeToolName: "get_node_list",
  }),

  defineTool({
    name: "robot_get_bar_list",
    description: "List the numbers of every bar currently defined in the structure.",
    inputShape: {
      maxNumber: z.number().int().optional().describe("Upper bound to scan up to (default 10000)."),
    },
    bridgeToolName: "get_bar_list",
  }),

  defineTool({
    name: "robot_get_node_coordinates",
    description: "Get the X/Y/Z coordinates of a node by number.",
    inputShape: {
      number: z.number().int(),
    },
    bridgeToolName: "get_node_coordinates",
  }),

  defineTool({
    name: "robot_assign_node_support",
    description: "Assign a named support definition (e.g. \"Fixed\", \"Pinned\") to a node.",
    inputShape: {
      number: z.number().int(),
      supportLabel: z.string().default("Fixed"),
    },
    bridgeToolName: "assign_node_support",
  }),

  defineTool({
    name: "robot_save_file",
    description: "Save the current project, optionally to a new path.",
    inputShape: {
      path: z.string().optional(),
    },
    bridgeToolName: "save_file",
  }),

  defineTool({
    name: "robot_open_file",
    description: "Open an existing Robot Structural Analysis project file (.rtd).",
    inputShape: {
      path: z.string(),
    },
    bridgeToolName: "open_file",
  }),
] as const;
