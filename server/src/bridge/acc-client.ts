import { BridgeResult, ToolBridge } from "./engine-client.js";

/**
 * Talks directly to Autodesk Construction Cloud / BIM 360 over its public, documented REST API
 * (Autodesk Platform Services — APS, formerly "Forge": https://aps.autodesk.com/en/docs/acc/v1/).
 * Unlike every other engine in this repo, there is no local bridge process at all — ACC is a cloud
 * service, reachable directly over HTTPS from wherever this MCP server runs, same reasoning as
 * office.ts needing no bridge.
 *
 * Auth: APS uses OAuth2. Issues and Data Management endpoints are scoped to a real user's actual
 * project permissions in ACC, so this deliberately does NOT implement a 3-legged OAuth consent
 * flow inside the server (that needs a registered APS app with a callback URL, which is a genuine
 * per-user setup step, not something to fake). Instead, set BIMAZIM_ACC_TOKEN to an access token
 * you've already obtained — see plugins/ACC/README.md for exactly how, including token lifetime
 * and refresh.
 *
 * Confidence: higher than the late-bound COM bridges (CSI/Robot/ETAP/AGi32) — these are real,
 * stable, publicly documented REST endpoints, not COM automation guesswork. The specific request/
 * response field names below (issueTypeId, status values, etc.) are accurate as of APS's current
 * public docs but flagged // VERIFY: where a field name is the part most likely to drift between
 * API versions.
 */
const APS_BASE = "https://developer.api.autodesk.com";

export class AccClient implements ToolBridge {
  async health(): Promise<BridgeResult<{ connected: boolean }>> {
    if (!process.env.BIMAZIM_ACC_TOKEN) {
      return { ok: true, data: { connected: false } };
    }
    const result = await this.request("GET", "/project/v1/hubs");
    return { ok: true, data: { connected: result.ok } };
  }

  async callTool<T = unknown>(toolName: string, args: Record<string, unknown>): Promise<BridgeResult<T>> {
    switch (toolName) {
      case "list_hubs":
        return this.request<T>("GET", "/project/v1/hubs");

      case "list_projects":
        return this.request<T>("GET", `/project/v1/hubs/${encodeURIComponent(String(args.hubId))}/projects`);

      case "list_top_folders":
        return this.request<T>(
          "GET",
          `/project/v1/hubs/${encodeURIComponent(String(args.hubId))}/projects/${encodeURIComponent(String(args.projectId))}/topFolders`,
        );

      case "list_folder_contents":
        return this.request<T>(
          "GET",
          `/data/v1/projects/${encodeURIComponent(String(args.projectId))}/folders/${encodeURIComponent(String(args.folderId))}/contents`,
        );

      case "list_issues": {
        const params = new URLSearchParams();
        if (args.status) params.set("filter[status]", String(args.status));
        if (args.limit) params.set("limit", String(args.limit));
        const qs = params.toString();
        return this.request<T>(
          "GET",
          `/construction/issues/v1/projects/${encodeURIComponent(String(args.projectId))}/issues${qs ? `?${qs}` : ""}`,
        );
      }

      case "create_issue": {
        const body = {
          title: args.title,
          description: args.description,
          status: args.status ?? "open",
          issueSubtypeId: args.issueSubtypeId,
          dueDate: args.dueDate,
          assignedTo: args.assignedTo,
        };
        if (args.dryRun) {
          return { ok: true, data: { dryRun: true, wouldPost: body, message: "No issue was created — dryRun was true." } as T };
        }
        // VERIFY: required body fields (title, issueTypeId or issueSubtypeId, status) per the ACC
        // Issues API v1 reference — an ACC project must already have at least one issue type/
        // subtype configured for this to succeed; omitted here is up to the caller to supply.
        return this.request<T>("POST", `/construction/issues/v1/projects/${encodeURIComponent(String(args.projectId))}/issues`, body);
      }

      case "update_issue_status":
        if (args.dryRun) {
          return { ok: true, data: { dryRun: true, wouldSetStatus: args.status, issueId: args.issueId, message: "Nothing was updated — dryRun was true." } as T };
        }
        return this.request<T>(
          "PATCH",
          `/construction/issues/v1/projects/${encodeURIComponent(String(args.projectId))}/issues/${encodeURIComponent(String(args.issueId))}`,
          { status: args.status },
        );

      case "list_issue_types":
        // VERIFY: the issue-types endpoint's exact path has shifted between API generations
        // (v1/v2); this targets the current (v1) one documented at aps.autodesk.com.
        return this.request<T>(
          "GET",
          `/construction/issues/v1/projects/${encodeURIComponent(String(args.projectId))}/issue-types?include=subtypes`,
        );

      default:
        return { ok: false, error: `Unknown ACC tool '${toolName}'.` };
    }
  }

  private async request<T>(method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<BridgeResult<T>> {
    const token = process.env.BIMAZIM_ACC_TOKEN;
    if (!token) {
      return {
        ok: false,
        error: "BIMAZIM_ACC_TOKEN is not set. Obtain an Autodesk Platform Services access token for your ACC/BIM 360 account and set it as an environment variable — see plugins/ACC/README.md.",
      };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(`${APS_BASE}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const text = await res.text().catch(() => "");
      if (!res.ok) {
        return { ok: false, error: `ACC returned HTTP ${res.status}: ${text || res.statusText}` };
      }
      const data = text ? (JSON.parse(text) as T) : (undefined as T);
      return { ok: true, data };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `Could not reach Autodesk Platform Services (${APS_BASE}). Detail: ${reason}` };
    } finally {
      clearTimeout(timeout);
    }
  }
}
