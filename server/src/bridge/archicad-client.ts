import { EngineConfig, REQUEST_TIMEOUT_MS } from "../config.js";
import { BridgeResult, ToolBridge } from "./engine-client.js";

/**
 * Talks directly to ArchiCAD's own built-in JSON command interface — unlike every other
 * out-of-process engine in this repo (Tekla, SAP2000/ETABS/SAFE, Robot, ETAP), there is no
 * separate BIM-AZIM bridge process to write here: ArchiCAD itself hosts a JSON-over-HTTP listener
 * (enabled in Options > Work Environment > ... JSON command interface, default port 19723) that
 * accepts a single POST endpoint:
 *   POST /  { "command": "API.<Name>", "parameters": {...} }
 *          -> { "succeeded": true, "result": {...} } | { "succeeded": false, "error": {...} }
 *
 * This is genuinely simpler than a COM/OLE bridge, but the exact set of "API.<Name>" commands and
 * their parameter shapes come from Graphisoft's published JSON command reference — the ones used
 * in tools/archicad.ts are the commonly documented ones (GetProductInfo, GetAllElements,
 * GetDetailsOfElements, CreateColumns, CreateWalls, CreateSlabs), but have not been run against a
 * live ArchiCAD install in this environment. Flagged `// VERIFY:` where relevant in archicad.ts.
 */
export class ArchicadClient implements ToolBridge {
  constructor(private readonly engine: EngineConfig) {}

  async health(): Promise<BridgeResult<{ connected: boolean; version?: string }>> {
    const result = await this.send("API.GetProductInfo", {});
    if (!result.ok) return { ok: true, data: { connected: false } };
    return { ok: true, data: { connected: true, version: JSON.stringify(result.data) } };
  }

  async callTool<T = unknown>(toolName: string, args: Record<string, unknown>): Promise<BridgeResult<T>> {
    // toolName is the bare bridgeToolName from defineTool, already shaped like "GetAllElements" —
    // archicad.ts supplies these without the "API." prefix so it reads naturally alongside every
    // other engine's bridgeToolName; this is where the prefix gets added back.
    return this.send<T>(`API.${toolName}`, args);
  }

  private async send<T>(command: string, parameters: Record<string, unknown>): Promise<BridgeResult<T>> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const res = await fetch(this.engine.baseUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ command, parameters }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        return { ok: false, error: `ArchiCAD returned HTTP ${res.status}: ${text || res.statusText}` };
      }

      const body = (await res.json()) as { succeeded?: boolean; result?: T; error?: { message?: string } };
      if (body.succeeded === false) {
        return { ok: false, error: body.error?.message || `ArchiCAD command '${command}' failed.` };
      }
      return { ok: true, data: body.result as T };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        error: `Could not reach ArchiCAD's JSON command interface at ${this.engine.baseUrl} (is ArchiCAD running with the JSON command interface enabled under Options > Work Environment?). Detail: ${reason}`,
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}
