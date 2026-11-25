# BIM-AZIM Speckle Integration

No local plugin or bridge process — Speckle is a cloud (or self-hosted) service, and
`server/src/bridge/speckle-client.ts` talks to its public GraphQL API
(https://speckle.guide/dev/server-graphql-api.html) directly over HTTPS.

## Why this exists

Speckle is the one open-source, API-first BIM interop hub in this project — its whole purpose is
moving data *between* engines that don't talk to each other directly (e.g. SketchUp geometry into
a stream a Revit user subscribes to), which none of BIM-AZIM's pairwise bridges (Revit↔SAP2000,
etc.) do.

## Confidence level

The GraphQL endpoint and auth model (bearer personal access token) are solid and documented.
Speckle's **schema field names are the part I'm least confident about across this whole project**
— more so than Trimble Connect's REST paths — flagged `// VERIFY:` throughout `speckle-client.ts`.
Confirm against your Speckle server's own GraphQL schema (most Speckle servers expose a GraphiQL
explorer at `/graphql` in a browser) if a query errors.

## Setup

1. Get a personal access token from your Speckle server's account settings (the public server is
   https://app.speckle.systems; if you self-host, use your own server's URL).
2. Set it as an environment variable, and the server URL if not using the public one:
   ```powershell
   $env:BIMAZIM_SPECKLE_TOKEN = "<your personal access token>"
   $env:BIMAZIM_SPECKLE_SERVER = "https://app.speckle.systems"   # optional, this is the default
   ```
3. Call `speckle_list_streams` to confirm it connects.

## Known gaps / honest limitations

- **Only stream/branch/commit metadata is covered — no object send/receive.** The actual payload
  of a Speckle commit (geometry, parameters) uses Speckle's own object hashing/decomposition
  format (`@speckle/objectloader`/`speckle-sharp` style), which is a meaningfully larger
  implementation than a metadata GraphQL query. This bridge lets you browse what streams/commits
  exist; it does not yet let you push or pull actual model data through Speckle. That's the
  natural, larger next step if this integration gets used for real interop work.
- **`list_commits` assumes a "main" branch** when none is specified — not every stream has one.
- **Token refresh**: Speckle personal access tokens are typically long-lived (unlike APS/Procore's
  short-lived OAuth tokens), so this is less of a concern here, but still your responsibility to
  rotate if compromised.
