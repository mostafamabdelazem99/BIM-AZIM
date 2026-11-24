import { z } from "zod";
import { defineTool } from "./types.js";

/**
 * EPANET tool catalog (water distribution network modeling — plumbing/civil).
 *
 * Forwards to plugins/EPANET/bimazim_epanet_bridge.py, a small stdlib-only Python HTTP service
 * wrapping the open-source EPANET Toolkit (epanet2.dll/.so/.dylib) via ctypes. Unlike every other
 * bridge in this repo, EPANET's C API is fully open-source and publicly documented — no COM/OLE
 * guesswork involved, just a stable, versioned function table. See plugins/EPANET/README.md.
 */
export const epanetTools = [
  defineTool({
    name: "epanet_get_model_info",
    description: "Get the loaded .inp file path and node/link counts, or connection status if nothing is loaded yet.",
    inputShape: {},
    bridgeToolName: "get_model_info",
  }),

  defineTool({
    name: "epanet_open_network",
    description: "Open an EPANET .inp network file for analysis.",
    inputShape: {
      inpPath: z.string().describe("Absolute path to the .inp network file."),
      rptPath: z.string().optional().describe("Optional path for the text report file."),
      outPath: z.string().optional().describe("Optional path for the binary output file."),
    },
    bridgeToolName: "open_network",
  }),

  defineTool({
    name: "epanet_close_network",
    description: "Close the currently open EPANET network.",
    inputShape: {},
    bridgeToolName: "close_network",
  }),

  defineTool({
    name: "epanet_get_node_value",
    description: "Read a node property (elevation, base demand, demand, head, pressure, or quality) by node ID.",
    inputShape: {
      nodeId: z.string(),
      parameter: z.enum(["elevation", "basedemand", "demand", "head", "pressure", "quality"]),
    },
    bridgeToolName: "get_node_value",
  }),

  defineTool({
    name: "epanet_set_node_value",
    description: "Set a node property (elevation or base demand, typically) by node ID.",
    inputShape: {
      nodeId: z.string(),
      parameter: z.enum(["elevation", "basedemand", "demand", "head", "pressure", "quality"]),
      value: z.number(),
    },
    bridgeToolName: "set_node_value",
  }),

  defineTool({
    name: "epanet_get_link_value",
    description: "Read a link (pipe/pump/valve) property (diameter, length, roughness, flow, velocity, headloss, or status) by link ID.",
    inputShape: {
      linkId: z.string(),
      parameter: z.enum(["diameter", "length", "roughness", "flow", "velocity", "headloss", "status"]),
    },
    bridgeToolName: "get_link_value",
  }),

  defineTool({
    name: "epanet_run_hydraulic_analysis",
    description: "Run the full hydraulic simulation and return a time-series of every node's pressure and demand at each reported time step.",
    inputShape: {},
    bridgeToolName: "run_hydraulic_analysis",
  }),

  defineTool({
    name: "epanet_run_quality_analysis",
    description: "Run water-quality propagation (chlorine decay, age, or a tracer, per the .inp file's [QUALITY] section) and return a time-series of every node's quality value. Requires hydraulics to already be solvable from the open network.",
    inputShape: {},
    bridgeToolName: "run_quality_analysis",
  }),

  defineTool({
    name: "epanet_get_pattern_value",
    description: "Get a time-pattern's multiplier value for a given period (1-indexed).",
    inputShape: {
      patternId: z.string(),
      period: z.number().int(),
    },
    bridgeToolName: "get_pattern_value",
  }),

  defineTool({
    name: "epanet_set_pattern_value",
    description: "Set a time-pattern's multiplier value for a given period (1-indexed).",
    inputShape: {
      patternId: z.string(),
      period: z.number().int(),
      value: z.number(),
    },
    bridgeToolName: "set_pattern_value",
  }),
] as const;
