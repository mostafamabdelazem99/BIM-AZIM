import { BridgeResult, ToolBridge } from "./engine-client.js";

/**
 * Talks directly to a Speckle server's public GraphQL API (https://speckle.systems,
 * https://speckle.guide/dev/server-graphql-api.html) — no local plugin/bridge process, since
 * Speckle is a cloud (or self-hosted) service reachable over plain HTTPS. Auth is a user-supplied
 * BIMAZIM_SPECKLE_TOKEN (a Speckle personal access token), and BIMAZIM_SPECKLE_SERVER selects
 * which server to talk to (defaults to the public app.speckle.systems — set it to your own
 * server's URL if self-hosting). See plugins/Speckle/README.md.
 *
 * Why this exists: Speckle is the one open-source, API-first BIM interop hub in this batch — its
 * whole purpose is moving data *between* engines that don't talk to each other directly (e.g.
 * SketchUp geometry into a stream a Revit user subscribes to), which none of BIM-AZIM's pairwise
 * bridges do.
 *
 * Confidence: the GraphQL endpoint/auth model is solid and documented, but Speckle's schema field
 * names are the part I'm least certain of across this whole project (more so than Trimble Connect)
 * — genuine object send/receive (the core of what makes Speckle useful) needs Speckle's own object
 * hashing/decomposition format, which isn't implemented here; only stream/commit metadata
 * operations are. See plugins/Speckle/README.md's "Known gaps" before relying on this for anything
 * beyond browsing.
 */
const DEFAULT_SPECKLE_SERVER = "https://app.speckle.systems";

export class SpeckleClient implements ToolBridge {
  private serverUrl(): string {
    return process.env.BIMAZIM_SPECKLE_SERVER || DEFAULT_SPECKLE_SERVER;
  }

  async health(): Promise<BridgeResult<{ connected: boolean }>> {
    if (!process.env.BIMAZIM_SPECKLE_TOKEN) {
      return { ok: true, data: { connected: false } };
    }
    const result = await this.graphql("{ activeUser { id name } }");
    return { ok: true, data: { connected: result.ok } };
  }

  async callTool<T = unknown>(toolName: string, args: Record<string, unknown>): Promise<BridgeResult<T>> {
    switch (toolName) {
      case "list_streams":
        // VERIFY: field names (activeUser.streams.items) match Speckle's documented schema as of
        // its current server GraphQL API, but Speckle has had schema revisions historically.
        return this.graphql<T>(
          `{ activeUser { streams(limit: ${Number(args.limit) || 25}) { items { id name description updatedAt } } } }`,
        );

      case "get_stream":
        return this.graphql<T>(
          `query($id: String!) { stream(id: $id) { id name description createdAt updatedAt branches { items { name } } } }`,
          { id: args.streamId },
        );

      case "list_commits":
        // VERIFY: commits are listed per-branch in Speckle's model, not flat per-stream — this
        // assumes a "main" branch when none is given, which may not exist on every stream.
        return this.graphql<T>(
          `query($id: String!, $branch: String!) { stream(id: $id) { branch(name: $branch) { commits(limit: ${Number(args.limit) || 25}) { items { id message authorName createdAt } } } } }`,
          { id: args.streamId, branch: String(args.branchName ?? "main") },
        );

      case "create_stream": {
        if (args.dryRun) {
          return { ok: true, data: { dryRun: true, wouldCreate: { name: args.name, description: args.description }, message: "No stream was created — dryRun was true." } as T };
        }
        return this.graphql<T>(
          `mutation($name: String!, $description: String) { streamCreate(stream: { name: $name, description: $description }) }`,
          { name: args.name, description: args.description },
        );
      }

      default:
        return { ok: false, error: `Unknown Speckle tool '${toolName}'.` };
    }
  }

  private async graphql<T>(query: string, variables?: Record<string, unknown>): Promise<BridgeResult<T>> {
    const token = process.env.BIMAZIM_SPECKLE_TOKEN;
    if (!token) {
      return {
        ok: false,
        error: "BIMAZIM_SPECKLE_TOKEN is not set. Obtain a Speckle personal access token and set it as an environment variable — see plugins/Speckle/README.md.",
      };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(`${this.serverUrl()}/graphql`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ query, variables }),
        signal: controller.signal,
      });
      const text = await res.text().catch(() => "");
      if (!res.ok) {
        return { ok: false, error: `Speckle returned HTTP ${res.status}: ${text || res.statusText}` };
      }
      const body = text ? JSON.parse(text) : {};
      if (body.errors) {
        return { ok: false, error: `Speckle GraphQL error: ${JSON.stringify(body.errors)}` };
      }
      return { ok: true, data: body.data as T };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `Could not reach Speckle server (${this.serverUrl()}). Detail: ${reason}` };
    } finally {
      clearTimeout(timeout);
    }
  }
}
