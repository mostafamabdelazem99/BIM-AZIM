import { z } from "zod";
import { defineTool } from "./types.js";

/**
 * IES Virtual Environment tool catalog (HVAC/building-performance analysis).
 *
 * Forwards to plugins/IESVE/bimazim_iesve.py, run from inside IES VE's own embedded Python
 * console — IES VE doesn't document an idle-callback hook the way 3ds Max's pymxs does, so this
 * runs as a blocking loop you start manually in that console rather than an always-on background
 * service. See plugins/IESVE/bimazim_iesve.py for the full caveat.
 */
export const iesveTools = [
  defineTool({
    name: "iesve_get_model_info",
    description: "Get the open IES VE project's name and connection status.",
    inputShape: {},
    bridgeToolName: "get_model_info",
  }),

  defineTool({
    name: "iesve_get_rooms",
    description: "List rooms in the current project with their floor area.",
    inputShape: {},
    bridgeToolName: "get_rooms",
  }),

  defineTool({
    name: "iesve_get_room_value",
    description: "Get an HVAC-relevant value (e.g. design_cooling_load, design_heating_load) for a named room — unverified against IES VE's real Python API, see plugins/IESVE/bimazim_iesve.py.",
    inputShape: {
      roomName: z.string(),
      parameter: z.string().describe('e.g. "design_cooling_load", "design_heating_load".'),
    },
    bridgeToolName: "get_room_value",
  }),
] as const;
