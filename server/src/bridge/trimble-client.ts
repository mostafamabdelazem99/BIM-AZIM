import { BridgeResult, ToolBridge } from "./engine-client.js";

/**
 * Talks directly to Trimble Connect's public REST API (https://developer.trimble.com/docs/trimble-connect)
 * — same shape as acc-client.ts: no local plugin/bridge process, since Trimble Connect is a cloud
 * service. Auth is a user-supplied BIMAZIM_TRIMBLE_TOKEN (an OAuth2 access token obtained via
 * Trimble's own documented flow) — see plugins/TrimbleConnect/README.md.
 *
 * Why this exists: `tekla_push_to_trimble_connect` has sat as a stub tool since the Tekla bridge
 * was first built, because Tekla models overwhelmingly live in Trimble Connect, not any desktop
 * tool. This is that integration — reachable independently of Tekla, so it's also useful for
 * any other project whose CDE happens to be Trimble Connect rather than ACC.
 *
 * Confidence: lower than acc-client.ts — Trimble Connect's REST API surface and exact endpoint
 * paths are less familiar to me than APS's, so more of this is flagged // VERIFY: than the ACC
 * bridge. Still a real, documented, versioned REST API, not COM automation guesswork.
 */
const TRIMBLE_BASE = "https://app.connect.trimble.com/tc/api/2.0";

export class TrimbleClient implements ToolBridge {
  async health(): Promise<BridgeResult<{ connected: boolean }>> {
    if (!process.env.BIMAZIM_TRIMBLE_TOKEN) {
      return { ok: true, data: { connected: false } };
    }
    const result = await this.request("GET", "/projects");
    return { ok: true, data: { connected: result.ok } };
  }

  async callTool<T = unknown>(toolName: string, args: Record<string, unknown>): Promise<BridgeResult<T>> {
    switch (toolName) {
      case "list_projects":
        return this.request<T>("GET", "/projects");

      case "list_folder_items":
        // VERIFY: Trimble Connect's folder-contents endpoint path/shape — modeled on the
        // documented "Items" resource (files + sub-folders under a parent folder id).
        return this.request<T>("GET", `/projects/${encodeURIComponent(String(args.projectId))}/folders/${encodeURIComponent(String(args.folderId))}/items`);

      case "list_todos": {
        const params = new URLSearchParams();
        if (args.status) params.set("status", String(args.status));
        const qs = params.toString();
        // VERIFY: Trimble Connect's issue-tracking feature is called "ToDos" in its own UI and
        // API — exact path/filter param names are the least certain part of this bridge.
        return this.request<T>("GET", `/projects/${encodeURIComponent(String(args.projectId))}/todos${qs ? `?${qs}` : ""}`);
      }

      case "create_todo": {
        const body = {
          title: args.title,
          description: args.description,
          status: args.status ?? "open",
          dueDate: args.dueDate,
        };
        if (args.dryRun) {
          return { ok: true, data: { dryRun: true, wouldPost: body, message: "No ToDo was created — dryRun was true." } as T };
        }
        return this.request<T>("POST", `/projects/${encodeURIComponent(String(args.projectId))}/todos`, body);
      }

      case "push_model_version":
        // VERIFY: a real model upload (new file version) needs Trimble Connect's file-upload
        // flow (a separate upload-URL request + binary PUT), not a single JSON POST — this call
        // is a starting skeleton that reports the intended file rather than a confirmed working
        // upload; see plugins/TrimbleConnect/README.md's "Known gaps" before relying on it.
        return {
          ok: false,
          error: "push_model_version is not implemented — Trimble Connect's file-upload flow needs a separate upload-URL negotiation step this bridge doesn't do yet. See plugins/TrimbleConnect/README.md.",
        };

      default:
        return { ok: false, error: `Unknown Trimble Connect tool '${toolName}'.` };
    }
  }

  private async request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<BridgeResult<T>> {
    const token = process.env.BIMAZIM_TRIMBLE_TOKEN;
    if (!token) {
      return {
        ok: false,
        error: "BIMAZIM_TRIMBLE_TOKEN is not set. Obtain a Trimble Connect access token and set it as an environment variable — see plugins/TrimbleConnect/README.md.",
      };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(`${TRIMBLE_BASE}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const text = await res.text().catch(() => "");
      if (!res.ok) {
        return { ok: false, error: `Trimble Connect returned HTTP ${res.status}: ${text || res.statusText}` };
      }
      const data = text ? (JSON.parse(text) as T) : (undefined as T);
      return { ok: true, data };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `Could not reach Trimble Connect (${TRIMBLE_BASE}). Detail: ${reason}` };
    } finally {
      clearTimeout(timeout);
    }
  }
}
