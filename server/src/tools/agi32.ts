import { defineTool } from "./types.js";

/**
 * AGi32 tool catalog (electrical/low-current — lighting/photometric calculation).
 *
 * Forwards to plugins/AGi32/BimAzim.Agi32Bridge, a late-bound COM bridge in the same low-confidence
 * class as the ETAP bridge — see Agi32Connection.cs before trusting these against a live install.
 */
export const agi32Tools = [
  defineTool({
    name: "agi32_get_model_info",
    description: "Get the active AGi32 document's file name and connection status.",
    inputShape: {},
    bridgeToolName: "get_model_info",
  }),

  defineTool({
    name: "agi32_run_calculation",
    description: "Run the photometric calculation on the active document (unverified against AGi32's real API — see plugins/AGi32/README.md).",
    inputShape: {},
    bridgeToolName: "run_calculation",
  }),
] as const;
