import { z } from "zod";
import { defineTool } from "./types.js";

/**
 * Vectorworks tool catalog (architecture).
 *
 * Forwards to plugins/Vectorworks/bimazim_vectorworks.py, run from Vectorworks' own Script
 * palette — low confidence in the exact `vs` module API surface used there, see that file's
 * header comment before trusting these against a live Vectorworks install.
 */
export const vectorworksTools = [
  defineTool({
    name: "vectorworks_get_model_info",
    description: "Get the open document's name and layer count.",
    inputShape: {},
    bridgeToolName: "get_model_info",
  }),

  defineTool({
    name: "vectorworks_get_layers",
    description: "List every layer name in the open document.",
    inputShape: {},
    bridgeToolName: "get_layers",
  }),

  defineTool({
    name: "vectorworks_create_wall",
    description: "Create a straight wall between two points (unverified against Vectorworks' real Python API — see plugins/Vectorworks/bimazim_vectorworks.py).",
    inputShape: {
      start: z.object({ x: z.number(), y: z.number() }),
      end: z.object({ x: z.number(), y: z.number() }),
    },
    bridgeToolName: "create_wall",
  }),
] as const;
