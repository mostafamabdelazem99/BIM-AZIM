#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ENGINES } from "./config.js";
import { EngineClient, ToolBridge } from "./bridge/engine-client.js";
import { TcpEngineClient } from "./bridge/tcp-engine-client.js";
import { makeBridgeHandler, ToolDefinition } from "./tools/types.js";
import { teklaTools } from "./tools/tekla.js";
import { revitTools } from "./tools/revit.js";
import { navisworksTools } from "./tools/navisworks.js";
import { revitAiTools } from "./tools/revit-ai.js";
import { revitIntegrationTools } from "./tools/revit-integrations.js";
import { revitDocumentationTools } from "./tools/revit-documentation.js";
import { navisAiTools } from "./tools/navis-ai.js";
import { navisDashboardTools } from "./tools/navis-dashboard.js";
import { registerOfficeTools } from "./tools/office.js";
import { autocadTools } from "./tools/autocad.js";
import { sketchupTools } from "./tools/sketchup.js";
import { maxTools } from "./tools/max.js";
import { sap2000Tools } from "./tools/sap2000.js";
import { etabsTools } from "./tools/etabs.js";
import { safeTools } from "./tools/safe.js";
import { robotTools } from "./tools/robot.js";
import { etapTools } from "./tools/etap.js";
import { epanetTools } from "./tools/epanet.js";
import { iesveTools } from "./tools/iesve.js";
import { archicadTools } from "./tools/archicad.js";
import { ArchicadClient } from "./bridge/archicad-client.js";
import { vectorworksTools } from "./tools/vectorworks.js";
import { agi32Tools } from "./tools/agi32.js";
import { hammerTools } from "./tools/hammer.js";
import { registerBridgeTools } from "./tools/bridges.js";
import { accTools } from "./tools/acc.js";
import { AccClient } from "./bridge/acc-client.js";

const server = new McpServer({
  name: "bim-azim-server",
  version: "0.1.0",
});

// Revit/Navisworks plugins (ported from BIM-Bot) speak a length-prefixed TCP JSON-RPC protocol;
// the Tekla bridge speaks plain HTTP (see docs/ARCHITECTURE.md for why they differ).
const revitClient = new TcpEngineClient(ENGINES.revit, "service-revit.json", 8082);
const navisClient = new TcpEngineClient(ENGINES.navisworks, "service-navis.json", 8093);
const teklaClient = new EngineClient(ENGINES.tekla);
const autocadClient = new TcpEngineClient(ENGINES.autocad, "service-autocad.json", 8094);
const sketchupClient = new TcpEngineClient(ENGINES.sketchup, "service-sketchup.json", 8095);
const maxClient = new TcpEngineClient(ENGINES.max, "service-max.json", 8096);
// SAP2000/ETABS/SAFE/Robot are all out-of-process HTTP bridges, same as Tekla.
const sap2000Client = new EngineClient(ENGINES.sap2000);
const etabsClient = new EngineClient(ENGINES.etabs);
const safeClient = new EngineClient(ENGINES.safe);
const robotClient = new EngineClient(ENGINES.robot);
const etapClient = new EngineClient(ENGINES.etap);
const epanetClient = new EngineClient(ENGINES.epanet);
const iesveClient = new TcpEngineClient(ENGINES.iesve, "service-iesve.json", 8103);
const archicadClient = new ArchicadClient(ENGINES.archicad);
const vectorworksClient = new TcpEngineClient(ENGINES.vectorworks, "service-vectorworks.json", 8104);
const agi32Client = new EngineClient(ENGINES.agi32);
const hammerClient = new EngineClient(ENGINES.hammer);
// Cloud service, not a local bridge — no port, no local process. See acc-client.ts.
const accClient = new AccClient();

function registerAll(client: ToolBridge, tools: readonly ToolDefinition[]) {
  for (const tool of tools) {
    server.tool(tool.name, tool.description, tool.inputShape, makeBridgeHandler(client, tool));
  }
}

registerAll(revitClient, revitTools);
registerAll(revitClient, revitAiTools);
registerAll(revitClient, revitIntegrationTools);
registerAll(revitClient, revitDocumentationTools);
registerAll(navisClient, navisworksTools);
registerAll(navisClient, navisAiTools);
registerAll(navisClient, navisDashboardTools);
registerAll(teklaClient, teklaTools);
registerAll(autocadClient, autocadTools);
registerAll(sketchupClient, sketchupTools);
registerAll(maxClient, maxTools);
registerAll(sap2000Client, sap2000Tools);
registerAll(etabsClient, etabsTools);
registerAll(safeClient, safeTools);
registerAll(robotClient, robotTools);
registerAll(etapClient, etapTools);
registerAll(epanetClient, epanetTools);
registerAll(iesveClient, iesveTools);
registerAll(archicadClient, archicadTools);
registerAll(vectorworksClient, vectorworksTools);
registerAll(agi32Client, agi32Tools);
registerAll(hammerClient, hammerTools);
registerAll(accClient, accTools);
registerOfficeTools(server);
registerBridgeTools(server, revitClient, {
  sap2000: sap2000Client,
  etabs: etabsClient,
  safe: safeClient,
  robot: robotClient,
});

server.tool(
  "bimazim_engine_status",
  "Check which of the BIM-AZIM engine bridges (Revit, Navisworks Manage, Tekla Structures, AutoCAD, SketchUp, 3ds Max, SAP2000, ETABS, SAFE, Robot Structural Analysis, ETAP, EPANET, IES VE, ArchiCAD, Vectorworks, AGi32, Bentley HAMMER, Autodesk Construction Cloud) are currently reachable.",
  {},
  async () => {
    const [revit, navisworks, tekla, autocad, sketchup, max, sap2000, etabs, safe, robot, etap, epanet, iesve, archicad, vectorworks, agi32, hammer, acc] = await Promise.all([
      revitClient.health(),
      navisClient.health(),
      teklaClient.health(),
      autocadClient.health(),
      sketchupClient.health(),
      maxClient.health(),
      sap2000Client.health(),
      etabsClient.health(),
      safeClient.health(),
      robotClient.health(),
      etapClient.health(),
      epanetClient.health(),
      iesveClient.health(),
      archicadClient.health(),
      vectorworksClient.health(),
      agi32Client.health(),
      hammerClient.health(),
      accClient.health(),
    ]);
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(
            { revit, navisworks, tekla, autocad, sketchup, max, sap2000, etabs, safe, robot, etap, epanet, iesve, archicad, vectorworks, agi32, hammer, acc },
            null,
            2,
          ),
        },
      ],
    };
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("BIM-AZIM MCP server running on stdio.");
}

main().catch((err) => {
  console.error("BIM-AZIM MCP server failed to start:", err);
  process.exit(1);
});
