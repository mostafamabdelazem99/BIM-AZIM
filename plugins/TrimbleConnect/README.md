# BIM-AZIM Trimble Connect Integration

No local plugin or bridge process — Trimble Connect is a cloud service, and
`server/src/bridge/trimble-client.ts` talks to its public REST API
(https://developer.trimble.com/docs/trimble-connect) directly over HTTPS, same shape as
`plugins/ACC`.

## Why this exists

Tekla models overwhelmingly live in Trimble Connect, not any desktop tool — this is what
`tekla_push_to_trimble_connect` has been a stub waiting on since the Tekla bridge was first built.
It's also useful on its own for any project whose CDE happens to be Trimble Connect rather than
ACC/BIM 360.

## Confidence level

Lower than `plugins/ACC` — I have less detailed, confirmed knowledge of Trimble Connect's exact
REST endpoint paths and field names than Autodesk Platform Services'. The auth model (OAuth2
bearer token) and overall shape (projects → folders/items → ToDos) are solid, but several endpoint
paths are flagged `// VERIFY:` in `trimble-client.ts` — confirm against Trimble's current API
reference if a call 404s or returns unexpected shapes.

## Setup

1. Register an app and follow Trimble's OAuth2 flow to obtain an access token — see
   https://developer.trimble.com/docs/authentication.
2. Set it as an environment variable:
   ```powershell
   $env:BIMAZIM_TRIMBLE_TOKEN = "<your access token>"
   ```
3. Call `trimble_list_projects` to confirm it connects.

## Known gaps / honest limitations

- **`trimble_push_model_version` is not implemented** — it always returns a clear error.
  Uploading a new file version needs Trimble Connect's file-upload flow (negotiate an upload URL,
  then a separate binary PUT to that URL), which this bridge doesn't do yet. This is the single
  most-wanted feature here (pushing a Tekla/Revit export straight into Trimble Connect) and the
  natural next step if this integration gets used.
- **Token refresh is your responsibility**, same as every other OAuth-based bridge in this repo.
- **ToDo status values and filter parameters are unverified** — Trimble Connect's own UI uses
  "ToDos" for its issue-tracking feature, but the exact API field names weren't confirmed against
  live documentation while building this.
