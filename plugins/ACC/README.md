# BIM-AZIM Autodesk Construction Cloud (ACC) / BIM 360 Integration

Unlike every other engine in this repo, there is **no local plugin or bridge process here at
all** — ACC/BIM 360 is a cloud service, and `server/src/bridge/acc-client.ts` talks to it directly
over its public REST API: **Autodesk Platform Services** (APS, formerly "Forge").

## Why this exists

Every other integration in BIM-AZIM reaches a desktop application. A real BIM department's actual
day-to-day coordination work — issue tracking, RFIs, document control, project/folder browsing —
doesn't live in any single desktop tool. It lives in the project's Common Data Environment (CDE),
and for the overwhelming majority of BIM teams today, that CDE is Autodesk Construction Cloud or
BIM 360. Nothing else in this project reaches that layer.

## Confidence level

Higher than the late-bound COM bridges (CSI, Robot, ETAP, AGi32): this uses APS's real, stable,
publicly documented REST API (https://aps.autodesk.com/en/docs/acc/v1/), not COM automation
guesswork. The endpoints, verb, and overall request/response shape are accurate. A handful of
field names (exact required fields for `acc_create_issue`, the issue-types endpoint path) are
flagged `// VERIFY:` in `acc-client.ts` since those are the parts most likely to have shifted
between API versions — confirm against APS's current docs if a call errors unexpectedly.

## Setup

This deliberately does **not** implement a full OAuth2 consent flow inside BIM-AZIM — that needs a
registered APS application with a callback URL, which is a real per-organization setup step, not
something to fake or automate silently. Instead:

1. Create an app at https://aps.autodesk.com/myapps (needs an Autodesk account with API access).
2. Follow Autodesk's own 3-legged OAuth guide
   (https://aps.autodesk.com/en/docs/oauth/v2/tutorials/get-3-legged-token/) to obtain a user
   access token scoped to `data:read data:write account:read` (add `account:write` if you want to
   create/update issues). This token is tied to *your* real ACC/BIM 360 permissions — it can only
   see and do what your account can.
3. Set it as an environment variable before starting the MCP server:
   ```powershell
   $env:BIMAZIM_ACC_TOKEN = "<your access token>"
   ```
4. From an AI client with the BIM-AZIM MCP server configured, call `acc_list_hubs` to confirm it
   connects.

## Known gaps / honest limitations

- **Token refresh is your responsibility.** APS access tokens expire (commonly after 1 hour) —
  this bridge does not refresh them automatically. Re-run step 2/3 above when calls start failing
  with an auth error. A refresh-token-based auto-renew is a reasonable next step if this gets used
  heavily (tracked as a roadmap item).
- **No RFIs, submittals, checklists, or cost management tools yet** — only Data Management
  (hubs/projects/folders) and Issues. ACC's public API surface is much larger than what's wired up
  here; this is a starting point for the single most commonly needed coordination workflow
  (issues), not full ACC coverage.
- **`acc_create_issue` needs a valid `issueSubtypeId`** already configured on the target project —
  call `acc_list_issue_types` first to find one; this bridge doesn't create issue types.
