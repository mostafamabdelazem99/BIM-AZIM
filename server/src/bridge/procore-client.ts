import { BridgeResult, ToolBridge } from "./engine-client.js";

/**
 * Talks directly to Procore's public REST API (https://developer.procore.com) — same shape as
 * acc-client.ts: no local plugin/bridge process, since Procore is a cloud service. Auth is a
 * user-supplied BIMAZIM_PROCORE_TOKEN (OAuth2 access token via Procore's own documented flow),
 * plus BIMAZIM_PROCORE_COMPANY_ID — Procore's API scopes almost every endpoint to a company via
 * the Procore-Company-Id header, not just the access token. See plugins/Procore/README.md.
 *
 * Why this exists: Procore is the other major construction-management CDE besides ACC/BIM 360 —
 * RFIs and punch items are the daily coordination surface there, the Procore equivalent of ACC's
 * Issues API.
 */
const PROCORE_BASE = "https://api.procore.com/rest/v1.0";

export class ProcoreClient implements ToolBridge {
  async health(): Promise<BridgeResult<{ connected: boolean }>> {
    if (!process.env.BIMAZIM_PROCORE_TOKEN) {
      return { ok: true, data: { connected: false } };
    }
    const result = await this.request("GET", "/projects");
    return { ok: true, data: { connected: result.ok } };
  }

  async callTool<T = unknown>(toolName: string, args: Record<string, unknown>): Promise<BridgeResult<T>> {
    switch (toolName) {
      case "list_projects":
        return this.request<T>("GET", "/projects");

      case "list_rfis":
        return this.request<T>("GET", `/projects/${encodeURIComponent(String(args.projectId))}/rfis`);

      case "create_rfi": {
        // VERIFY: Procore's RFI create endpoint wraps the payload in an "rfi" object and requires
        // at least a subject + assignee — the exact required field set varies by Procore
        // configuration (custom RFI templates), so this is a plausible minimal shape, not a
        // confirmed one for every Procore account.
        const body = { rfi: { subject: args.subject, question_body: args.question, assignee_id: args.assigneeId, due_date: args.dueDate } };
        if (args.dryRun) {
          return { ok: true, data: { dryRun: true, wouldPost: body, message: "No RFI was created — dryRun was true." } as T };
        }
        return this.request<T>("POST", `/projects/${encodeURIComponent(String(args.projectId))}/rfis`, body);
      }

      case "list_punch_items":
        return this.request<T>("GET", `/projects/${encodeURIComponent(String(args.projectId))}/punch_items`);

      case "create_punch_item": {
        // VERIFY: same caveat as create_rfi — Procore punch-item required fields vary by project
        // template configuration.
        const body = { punch_item: { name: args.title, description: args.description, status_name: args.status ?? "Open", due_date: args.dueDate } };
        if (args.dryRun) {
          return { ok: true, data: { dryRun: true, wouldPost: body, message: "No punch item was created — dryRun was true." } as T };
        }
        return this.request<T>("POST", `/projects/${encodeURIComponent(String(args.projectId))}/punch_items`, body);
      }

      default:
        return { ok: false, error: `Unknown Procore tool '${toolName}'.` };
    }
  }

  private async request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<BridgeResult<T>> {
    const token = process.env.BIMAZIM_PROCORE_TOKEN;
    const companyId = process.env.BIMAZIM_PROCORE_COMPANY_ID;
    if (!token) {
      return {
        ok: false,
        error: "BIMAZIM_PROCORE_TOKEN is not set. Obtain a Procore access token and set it as an environment variable — see plugins/Procore/README.md.",
      };
    }
    if (!companyId) {
      return {
        ok: false,
        error: "BIMAZIM_PROCORE_COMPANY_ID is not set. Procore scopes almost every endpoint to a company ID, not just the token — see plugins/Procore/README.md.",
      };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(`${PROCORE_BASE}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          "Procore-Company-Id": companyId,
          "content-type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const text = await res.text().catch(() => "");
      if (!res.ok) {
        return { ok: false, error: `Procore returned HTTP ${res.status}: ${text || res.statusText}` };
      }
      const data = text ? (JSON.parse(text) as T) : (undefined as T);
      return { ok: true, data };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `Could not reach Procore (${PROCORE_BASE}). Detail: ${reason}` };
    } finally {
      clearTimeout(timeout);
    }
  }
}
