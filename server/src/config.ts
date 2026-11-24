export type EngineId =
  | "revit"
  | "navisworks"
  | "tekla"
  | "autocad"
  | "sketchup"
  | "max"
  | "sap2000"
  | "etabs"
  | "safe"
  | "robot"
  | "etap"
  | "epanet"
  | "iesve"
  | "archicad"
  | "vectorworks"
  | "agi32"
  | "hammer";

export interface EngineConfig {
  id: EngineId;
  label: string;
  /** Base URL of the engine's local bridge (in-process add-in or out-of-process service). */
  baseUrl: string;
  /** Whether the native plugin/add-in for this engine runs inside the host app's own process. */
  inProcess: boolean;
}

function portFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const ENGINES: Record<EngineId, EngineConfig> = {
  revit: {
    id: "revit",
    // Deliberately NOT 8080 (BIM-Bot's default) — so BIM-AZIM's plugin can run side by side with
    // a BIM-Bot install on the same machine without a port collision.
    label: "Autodesk Revit",
    baseUrl: `tcp://127.0.0.1:${portFromEnv("BIMAZIM_REVIT_PORT", 8082)}`,
    inProcess: true,
  },
  navisworks: {
    id: "navisworks",
    label: "Navisworks Manage",
    baseUrl: `tcp://127.0.0.1:${portFromEnv("BIMAZIM_NAVIS_PORT", 8093)}`,
    inProcess: true,
  },
  tekla: {
    id: "tekla",
    label: "Tekla Structures",
    baseUrl: `http://127.0.0.1:${portFromEnv("BIMAZIM_TEKLA_PORT", 8092)}`,
    inProcess: false,
  },
  autocad: {
    id: "autocad",
    label: "Autodesk AutoCAD",
    baseUrl: `tcp://127.0.0.1:${portFromEnv("BIMAZIM_AUTOCAD_PORT", 8094)}`,
    inProcess: true,
  },
  sketchup: {
    id: "sketchup",
    label: "Trimble SketchUp",
    baseUrl: `tcp://127.0.0.1:${portFromEnv("BIMAZIM_SKETCHUP_PORT", 8095)}`,
    inProcess: true,
  },
  max: {
    id: "max",
    label: "Autodesk 3ds Max",
    baseUrl: `tcp://127.0.0.1:${portFromEnv("BIMAZIM_MAX_PORT", 8096)}`,
    inProcess: true,
  },
  sap2000: {
    id: "sap2000",
    label: "CSI SAP2000",
    // Shared BimAzim.CsiBridge (plugins/CSI) — one process per product, selected at launch via
    // BIMAZIM_CSI_PRODUCT. Same out-of-process HTTP contract as the Tekla bridge.
    baseUrl: `http://127.0.0.1:${portFromEnv("BIMAZIM_SAP2000_PORT", 8097)}`,
    inProcess: false,
  },
  etabs: {
    id: "etabs",
    label: "CSI ETABS",
    baseUrl: `http://127.0.0.1:${portFromEnv("BIMAZIM_ETABS_PORT", 8098)}`,
    inProcess: false,
  },
  safe: {
    id: "safe",
    label: "CSI SAFE",
    baseUrl: `http://127.0.0.1:${portFromEnv("BIMAZIM_SAFE_PORT", 8099)}`,
    inProcess: false,
  },
  robot: {
    id: "robot",
    label: "Autodesk Robot Structural Analysis",
    // plugins/Robot/BimAzim.RobotBridge — separate project (RobotOM, not CSI's OAPI), same
    // out-of-process HTTP contract.
    baseUrl: `http://127.0.0.1:${portFromEnv("BIMAZIM_ROBOT_PORT", 8100)}`,
    inProcess: false,
  },
  etap: {
    id: "etap",
    label: "ETAP",
    // plugins/ETAP/BimAzim.EtapBridge — late-bound COM, same shape as CSI/Robot but with real
    // uncertainty about ETAP's automation surface itself (see EtapConnection.cs).
    baseUrl: `http://127.0.0.1:${portFromEnv("BIMAZIM_ETAP_PORT", 8102)}`,
    inProcess: false,
  },
  epanet: {
    id: "epanet",
    label: "EPANET",
    // plugins/EPANET/bimazim_epanet_bridge.py — Python ctypes wrapper over the open-source
    // EPANET Toolkit DLL, same out-of-process HTTP contract as the .NET bridges.
    baseUrl: `http://127.0.0.1:${portFromEnv("BIMAZIM_EPANET_PORT", 8101)}`,
    inProcess: false,
  },
  iesve: {
    id: "iesve",
    label: "IES Virtual Environment",
    // plugins/IESVE/bimazim_iesve.py — runs inside IES VE's own embedded Python console (no idle
    // callback available, so it's a blocking loop you start manually), same TCP JSON-RPC wire
    // protocol as Revit/Navisworks/AutoCAD/SketchUp/3ds Max.
    baseUrl: `tcp://127.0.0.1:${portFromEnv("BIMAZIM_IESVE_PORT", 8103)}`,
    inProcess: true,
  },
  archicad: {
    id: "archicad",
    label: "Graphisoft ArchiCAD",
    // ArchiCAD hosts its own JSON command interface directly — see
    // server/src/bridge/archicad-client.ts. Default port per Graphisoft's published JSON API.
    baseUrl: `http://127.0.0.1:${portFromEnv("BIMAZIM_ARCHICAD_PORT", 19723)}`,
    inProcess: false,
  },
  vectorworks: {
    id: "vectorworks",
    label: "Vectorworks",
    // plugins/Vectorworks/bimazim_vectorworks.py — same in-process Python/TCP pattern as IES VE,
    // same caveat: low confidence in the exact `vs` module API surface, see that file's header.
    baseUrl: `tcp://127.0.0.1:${portFromEnv("BIMAZIM_VECTORWORKS_PORT", 8104)}`,
    inProcess: true,
  },
  agi32: {
    id: "agi32",
    label: "AGi32",
    // plugins/AGi32/BimAzim.Agi32Bridge — late-bound COM, same low-confidence class as ETAP.
    baseUrl: `http://127.0.0.1:${portFromEnv("BIMAZIM_AGI32_PORT", 8105)}`,
    inProcess: false,
  },
  hammer: {
    id: "hammer",
    label: "Bentley HAMMER",
    // plugins/BentleyHammer/BimAzim.HammerBridge — deliberately a documented skeleton, not a
    // working integration; every tool call returns a clear "needs the real OpenFlows SDK" error.
    baseUrl: `http://127.0.0.1:${portFromEnv("BIMAZIM_HAMMER_PORT", 8106)}`,
    inProcess: false,
  },
};

export const REQUEST_TIMEOUT_MS = portFromEnv("BIMAZIM_REQUEST_TIMEOUT_MS", 15_000);
