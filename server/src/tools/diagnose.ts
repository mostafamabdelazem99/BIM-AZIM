import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { withAudit } from "./types.js";

export interface DiagnoseTarget {
  id: string;
  label: string;
  check: () => Promise<{ ok: boolean; data?: { connected?: boolean }; error?: string }>;
  /** Shown only when unreachable — the single most useful next step for this specific engine. */
  hint: string;
}

/**
 * bimazim_diagnose: bimazim_engine_status tells you WHICH bridges answered; this tells you WHAT
 * TO DO about the ones that didn't. Same health() calls under the hood, but each unreachable
 * engine comes back with one concrete next step instead of a bare connection-refused message —
 * the difference between 19 separate error strings to piece together and a punch list.
 */
export function registerDiagnoseTool(server: McpServer, targets: DiagnoseTarget[]) {
  server.tool(
    "bimazim_diagnose",
    "Run a full health check across every BIM-AZIM engine and return a punch list: which engines are reachable, " +
      "and for every one that isn't, the single most useful next step to fix it (start the bridge, open the app, " +
      "set an env var, etc.) — a more actionable version of bimazim_engine_status.",
    {},
    withAudit("bimazim_diagnose", async () => {
      const results = await Promise.all(
        targets.map(async (t) => {
          try {
            const result = await t.check();
            const connected = result.ok && result.data?.connected === true;
            return {
              id: t.id,
              label: t.label,
              reachable: connected,
              detail: connected ? undefined : (result.error ?? "Not connected."),
              nextStep: connected ? undefined : t.hint,
            };
          } catch (err) {
            return {
              id: t.id,
              label: t.label,
              reachable: false,
              detail: err instanceof Error ? err.message : String(err),
              nextStep: t.hint,
            };
          }
        }),
      );

      const reachable = results.filter((r) => r.reachable);
      const unreachable = results.filter((r) => !r.reachable);

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                summary: `${reachable.length}/${results.length} engines reachable.`,
                reachable: reachable.map((r) => r.label),
                unreachable: unreachable.map((r) => ({ label: r.label, detail: r.detail, nextStep: r.nextStep })),
              },
              null,
              2,
            ),
          },
        ],
      };
    }),
  );
}
