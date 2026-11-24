import { z } from "zod";
import { defineTool } from "./types.js";

/**
 * ETAP tool catalog (electrical/low-current power-system analysis).
 *
 * Forwards to plugins/ETAP/BimAzim.EtapBridge, a late-bound COM bridge (same pattern as
 * SAP2000/ETABS/SAFE/Robot) — but this is the least certain bridge in BIM-AZIM: unlike CSI's OAPI
 * or RobotOM, I don't have strong confidence in ETAP's exact Automation Interface method names.
 * See the class-level comment in EtapConnection.cs before trusting these against a live install.
 */
export const etapTools = [
  defineTool({
    name: "etap_get_model_info",
    description: "Get the active ETAP project name and connection status.",
    inputShape: {},
    bridgeToolName: "get_model_info",
  }),

  defineTool({
    name: "etap_run_load_flow",
    description: "Run a load-flow study on the active project (unverified against ETAP's real Automation Interface — see plugins/ETAP/README.md).",
    inputShape: {
      studyCase: z.string().optional().describe("Named study case to run; omit for the active one."),
    },
    bridgeToolName: "run_load_flow",
  }),

  defineTool({
    name: "etap_run_short_circuit",
    description: "Run a short-circuit study on the active project (unverified against ETAP's real Automation Interface — see plugins/ETAP/README.md).",
    inputShape: {
      studyCase: z.string().optional(),
    },
    bridgeToolName: "run_short_circuit",
  }),

  defineTool({
    name: "etap_get_bus_result",
    description: "Get a bus's per-unit voltage result by bus ID (unverified against ETAP's real Automation Interface — see plugins/ETAP/README.md).",
    inputShape: {
      busId: z.string(),
    },
    bridgeToolName: "get_bus_result",
  }),
] as const;
