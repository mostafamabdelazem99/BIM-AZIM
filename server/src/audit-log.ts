import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";

/**
 * Append-only audit trail of every MCP tool call this server handles — which tool, a redacted
 * summary of its arguments, whether it succeeded, and when. Written as JSON Lines to
 * %LOCALAPPDATA%\BimAzim\audit.log (same directory every plugin's auth.token/service-*.json
 * already lives in), one line per call, so a BIM manager/coordinator can answer "who/what AI
 * action touched this model and when" — a real accountability question on regulated projects,
 * not covered by any single engine's own undo history.
 *
 * Deliberately NOT a database or a remote sink: this is a local, append-only file a user can tail,
 * grep, or ship into their own logging pipeline. No PII beyond whatever the tool arguments
 * themselves contain (element IDs, file paths, issue titles, etc.) — nothing is sent anywhere.
 */
const LOCALAPPDATA = process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local");
const BIMAZIM_DATA_DIR = join(LOCALAPPDATA, "BimAzim");
const AUDIT_LOG_PATH = join(BIMAZIM_DATA_DIR, "audit.log");

const MAX_ARG_JSON_LENGTH = 2000; // truncate large payloads (e.g. big mapping arrays) rather than bloat the log

export interface AuditEntry {
  ts: string;
  tool: string;
  ok: boolean;
  durationMs: number;
  args: string;
  error?: string;
}

function redactAndSummarizeArgs(args: unknown): string {
  try {
    const json = JSON.stringify(args, (_key, value) => {
      // Never write anything that looks like a credential/token, even if a future tool accepts
      // one as a parameter instead of an env var.
      if (typeof value === "string" && /token|password|secret|apikey/i.test(_key)) {
        return "<redacted>";
      }
      return value;
    });
    if (!json) return "{}";
    return json.length > MAX_ARG_JSON_LENGTH ? `${json.slice(0, MAX_ARG_JSON_LENGTH)}…<truncated>` : json;
  } catch {
    return "<unserializable>";
  }
}

export async function recordAuditEntry(tool: string, args: unknown, ok: boolean, durationMs: number, error?: string): Promise<void> {
  const entry: AuditEntry = {
    ts: new Date().toISOString(),
    tool,
    ok,
    durationMs,
    args: redactAndSummarizeArgs(args),
    ...(error ? { error: error.slice(0, 500) } : {}),
  };

  try {
    await mkdir(BIMAZIM_DATA_DIR, { recursive: true });
    await appendFile(AUDIT_LOG_PATH, JSON.stringify(entry) + "\n", "utf8");
  } catch {
    // Audit logging must never break a tool call — if the directory is locked down or disk is
    // full, swallow it silently rather than surfacing a confusing secondary error to the caller.
  }
}

export function auditLogPath(): string {
  return AUDIT_LOG_PATH;
}
