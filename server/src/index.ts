#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ENGINES } from "./config.js";
import { EngineClient, ToolBridge } from "./bridge/engine-client.js";
import { TcpEngineClient } from "./bridge/tcp-engine-client.js";
import { makeBridgeHandler, ToolDefinition, withAudit } from "./tools/types.js";
import { registerDiagnoseTool, DiagnoseTarget } from "./tools/diagnose.js";
import { registerQtoTools } from "./tools/qto.js";
import { teklaTools } from "./tools/tekla.js";
import { revitTools } from "./tools/revit.js";
import { navisworksTools } from "./tools/navisworks.js";
import { revitAiTools } from "./tools/revit-ai.js";
import { revitIntegrationTools } from "./tools/revit-integrations.js";
import { revitBuildersWorkTools } from "./tools/revit-builders-work.js";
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
import { registerNavisClashTrixTools } from "./tools/navis-clashtrix.js";
import { registerPrimaveraTools } from "./tools/primavera.js";
import { accTools } from "./tools/acc.js";
import { AccClient } from "./bridge/acc-client.js";
import { trimbleTools } from "./tools/trimble.js";
import { TrimbleClient } from "./bridge/trimble-client.js";
import { procoreTools } from "./tools/procore.js";
import { ProcoreClient } from "./bridge/procore-client.js";
import { speckleTools } from "./tools/speckle.js";
import { SpeckleClient } from "./bridge/speckle-client.js";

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
// Cloud services, not local bridges — no port, no local process. See each *-client.ts.
const accClient = new AccClient();
const trimbleClient = new TrimbleClient();
const procoreClient = new ProcoreClient();
const speckleClient = new SpeckleClient();

function registerAll(client: ToolBridge, tools: readonly ToolDefinition[]) {
  for (const tool of tools) {
    server.tool(tool.name, tool.description, tool.inputShape, makeBridgeHandler(client, tool));
  }
}

registerAll(revitClient, revitTools);
registerAll(revitClient, revitAiTools);
registerAll(revitClient, revitIntegrationTools);
registerAll(revitClient, revitDocumentationTools);
registerAll(revitClient, revitBuildersWorkTools);
registerAll(navisClient, navisworksTools);
registerAll(navisClient, navisAiTools);
registerAll(navisClient, navisDashboardTools);
registerNavisClashTrixTools(server, navisClient);
registerPrimaveraTools(server, navisClient);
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
registerAll(trimbleClient, trimbleTools);
registerAll(procoreClient, procoreTools);
registerAll(speckleClient, speckleTools);
registerOfficeTools(server);
registerQtoTools(server);
registerBridgeTools(server, revitClient, {
  sap2000: sap2000Client,
  etabs: etabsClient,
  safe: safeClient,
  robot: robotClient,
});

server.tool(
  "bimazim_engine_status",
  "Check which of the BIM-AZIM engine bridges (Revit, Navisworks Manage, Tekla Structures, AutoCAD, SketchUp, 3ds Max, SAP2000, ETABS, SAFE, Robot Structural Analysis, ETAP, EPANET, IES VE, ArchiCAD, Vectorworks, AGi32, Bentley HAMMER, Autodesk Construction Cloud, Trimble Connect, Procore, Speckle) are currently reachable.",
  {},
  withAudit("bimazim_engine_status", async () => {
    const [revit, navisworks, tekla, autocad, sketchup, max, sap2000, etabs, safe, robot, etap, epanet, iesve, archicad, vectorworks, agi32, hammer, acc, trimble, procore, speckle] = await Promise.all([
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
      trimbleClient.health(),
      procoreClient.health(),
      speckleClient.health(),
    ]);
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(
            { revit, navisworks, tekla, autocad, sketchup, max, sap2000, etabs, safe, robot, etap, epanet, iesve, archicad, vectorworks, agi32, hammer, acc, trimble, procore, speckle },
            null,
            2,
          ),
        },
      ],
    };
  }),
);

const diagnoseTargets: DiagnoseTarget[] = [
  { id: "revit", label: "Autodesk Revit", check: () => revitClient.health(), hint: "Is Revit running with the BIM-AZIM add-in loaded? Restart Revit if you just installed it." },
  { id: "navisworks", label: "Navisworks Manage", check: () => navisClient.health(), hint: "Is Navisworks running with the BIM-AZIM add-in loaded (Add-ins tab)?" },
  { id: "tekla", label: "Tekla Structures", check: () => teklaClient.health(), hint: "Start plugins/Tekla/BimAzim.TeklaBridge/BimAzim.TeklaBridge.exe with Tekla Structures running and a model open." },
  { id: "autocad", label: "AutoCAD", check: () => autocadClient.health(), hint: "Is AutoCAD running with the BIM-AZIM bundle loaded (type BIMAZIM on the command line to check)?" },
  { id: "sketchup", label: "SketchUp", check: () => sketchupClient.health(), hint: "Is SketchUp running with the BIM-AZIM extension enabled (Extension Manager)?" },
  { id: "max", label: "3ds Max", check: () => maxClient.health(), hint: "Is 3ds Max running? Check the MAXScript listener for 'BIM-AZIM: 3ds Max plugin loaded'." },
  { id: "sap2000", label: "CSI SAP2000", check: () => sap2000Client.health(), hint: "Start plugins/CSI/BimAzim.CsiBridge/BimAzim.CsiBridge.exe with BIMAZIM_CSI_PRODUCT=sap2000, SAP2000 running with a model open." },
  { id: "etabs", label: "CSI ETABS", check: () => etabsClient.health(), hint: "Start plugins/CSI/BimAzim.CsiBridge/BimAzim.CsiBridge.exe with BIMAZIM_CSI_PRODUCT=etabs, ETABS running with a model open." },
  { id: "safe", label: "CSI SAFE", check: () => safeClient.health(), hint: "Start plugins/CSI/BimAzim.CsiBridge/BimAzim.CsiBridge.exe with BIMAZIM_CSI_PRODUCT=safe, SAFE running with a model open." },
  { id: "robot", label: "Robot Structural Analysis", check: () => robotClient.health(), hint: "Start plugins/Robot/BimAzim.RobotBridge/BimAzim.RobotBridge.exe with Robot running and a project open." },
  { id: "etap", label: "ETAP", check: () => etapClient.health(), hint: "Start plugins/ETAP/BimAzim.EtapBridge/BimAzim.EtapBridge.exe with ETAP running — see plugins/ETAP/README.md, this is the lowest-confidence bridge in the repo." },
  { id: "epanet", label: "EPANET", check: () => epanetClient.health(), hint: "Run plugins/EPANET/bimazim_epanet_bridge.py with BIMAZIM_EPANET_DLL pointed at your epanet2 Toolkit library." },
  { id: "iesve", label: "IES Virtual Environment", check: () => iesveClient.health(), hint: "Run bimazim_iesve.py from inside IES VE's own Python console — it's a manual blocking script, not an always-on service." },
  { id: "archicad", label: "ArchiCAD", check: () => archicadClient.health(), hint: "Enable the JSON command interface in ArchiCAD (Options > Work Environment), default port 19723." },
  { id: "vectorworks", label: "Vectorworks", check: () => vectorworksClient.health(), hint: "Run bimazim_vectorworks.py from Vectorworks' Script palette — it's a manual blocking script." },
  { id: "agi32", label: "AGi32", check: () => agi32Client.health(), hint: "Start plugins/AGi32/BimAzim.Agi32Bridge/BimAzim.Agi32Bridge.exe with AGi32 running and a project open." },
  { id: "hammer", label: "Bentley HAMMER", check: () => hammerClient.health(), hint: "This bridge is a documented skeleton, not a working integration — see plugins/BentleyHammer/README.md. 'Unreachable' here just means the skeleton process itself isn't running." },
  { id: "acc", label: "Autodesk Construction Cloud", check: () => accClient.health(), hint: "Set the BIMAZIM_ACC_TOKEN environment variable to a real Autodesk Platform Services access token — see plugins/ACC/README.md for how to obtain one." },
  { id: "trimble", label: "Trimble Connect", check: () => trimbleClient.health(), hint: "Set the BIMAZIM_TRIMBLE_TOKEN environment variable to a real Trimble Connect access token — see plugins/TrimbleConnect/README.md." },
  { id: "procore", label: "Procore", check: () => procoreClient.health(), hint: "Set BIMAZIM_PROCORE_TOKEN and BIMAZIM_PROCORE_COMPANY_ID — see plugins/Procore/README.md." },
  { id: "speckle", label: "Speckle", check: () => speckleClient.health(), hint: "Set the BIMAZIM_SPECKLE_TOKEN environment variable to a real Speckle personal access token — see plugins/Speckle/README.md." },
];
registerDiagnoseTool(server, diagnoseTargets);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("BIM-AZIM MCP server running on stdio.");
}

main().catch((err) => {
  console.error("BIM-AZIM MCP server failed to start:", err);
  process.exit(1);
});
