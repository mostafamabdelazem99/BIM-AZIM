import { z } from "zod";
import { defineTool } from "./types.js";

/**
 * ArchiCAD tool catalog (architecture).
 *
 * Forwards to ArchiCAD's own built-in JSON command interface (see
 * server/src/bridge/archicad-client.ts) — ArchiCAD hosts the listener itself, so there is no
 * separate BIM-AZIM bridge process to run, just ArchiCAD with the JSON command interface turned
 * on (Options > Work Environment). bridgeToolName here is the bare command name without the
 * "API." prefix (ArchicadClient adds it back) to match Graphisoft's published JSON command names.
 */
export const archicadTools = [
  defineTool({
    name: "archicad_get_model_info",
    description: "Get ArchiCAD's product/version info and confirm the JSON command interface is reachable.",
    inputShape: {},
    bridgeToolName: "GetProductInfo",
  }),

  defineTool({
    name: "archicad_get_all_elements",
    description: "Get the GUIDs of every element in the project, optionally filtered by element type (Wall, Column, Slab, Door, Window, ...).",
    inputShape: {
      elementType: z.string().optional().describe('ArchiCAD element type filter, e.g. "Wall", "Column", "Slab".'),
    },
    bridgeToolName: "GetAllElements",
  }),

  defineTool({
    name: "archicad_get_element_details",
    description: "Get detailed properties (geometry, floor, layer) for one or more elements by GUID.",
    inputShape: {
      guids: z.array(z.string()).min(1),
    },
    bridgeToolName: "GetDetailsOfElements",
  }),

  defineTool({
    name: "archicad_create_walls",
    description: "Create one or more straight walls from start/end points.",
    inputShape: {
      walls: z.array(z.object({
        startPoint: z.object({ x: z.number(), y: z.number() }),
        endPoint: z.object({ x: z.number(), y: z.number() }),
        thickness: z.number().default(0.2),
        height: z.number().default(3.0),
      })).min(1),
    },
    bridgeToolName: "CreateWalls",
  }),

  defineTool({
    name: "archicad_create_columns",
    description: "Create one or more columns at given points.",
    inputShape: {
      columns: z.array(z.object({
        position: z.object({ x: z.number(), y: z.number() }),
        height: z.number().default(3.0),
      })).min(1),
    },
    bridgeToolName: "CreateColumns",
  }),

  defineTool({
    name: "archicad_create_slabs",
    description: "Create one or more slabs (floors/roofs) from polygon outlines.",
    inputShape: {
      slabs: z.array(z.object({
        polygon: z.array(z.object({ x: z.number(), y: z.number() })).min(3),
        thickness: z.number().default(0.3),
      })).min(1),
    },
    bridgeToolName: "CreateSlabs",
  }),

  defineTool({
    name: "archicad_get_selected_elements",
    description: "Get the GUIDs of elements currently selected in ArchiCAD.",
    inputShape: {},
    bridgeToolName: "GetSelectedElements",
  }),

  defineTool({
    name: "archicad_create_objects",
    description:
      "Place one or more library part instances (generic objects — furniture, fixtures, generic components) " +
      "at given points. Doors and windows are NOT covered by this tool: they're hosted elements that need a " +
      "host wall GUID and a position along it, which is a different (unimplemented) command shape — this only " +
      "covers freestanding library parts.",
    inputShape: {
      objects: z.array(z.object({
        libraryPartName: z.string().describe("Name of an existing library part (object) in the project's loaded libraries."),
        position: z.object({ x: z.number(), y: z.number() }),
        rotationDegrees: z.number().default(0),
      })).min(1),
    },
    bridgeToolName: "CreateObjects",
  }),

  defineTool({
    name: "archicad_get_2d_bounding_boxes",
    description: "Get the 2D bounding box (in the current floor plan view) for one or more elements by GUID.",
    inputShape: {
      guids: z.array(z.string()).min(1),
    },
    bridgeToolName: "Get2DBoundingBoxes",
  }),

  defineTool({
    name: "archicad_publish_publisher_set",
    description: "Run an existing Publisher Set (a saved batch export/print definition) by name.",
    inputShape: {
      publisherSetName: z.string(),
    },
    bridgeToolName: "PublishPublisherSet",
  }),
] as const;
