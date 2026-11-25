# BIM-AZIM Procore Integration

No local plugin or bridge process — Procore is a cloud service, and
`server/src/bridge/procore-client.ts` talks to its public REST API
(https://developer.procore.com) directly over HTTPS, same shape as `plugins/ACC`.

## Why this exists

Procore is the other major construction-management CDE besides Autodesk Construction Cloud —
RFIs and punch items are its equivalent of ACC's Issues API, the daily coordination surface for
any Procore-based project.

## Setup

1. Register an app at https://developer.procore.com and follow Procore's OAuth2 flow to obtain an
   access token.
2. Find your company ID (visible in Procore's own company-switcher URL, or via the
   `/vapid/companies` endpoint once you have a token).
3. Set both as environment variables:
   ```powershell
   $env:BIMAZIM_PROCORE_TOKEN = "<your access token>"
   $env:BIMAZIM_PROCORE_COMPANY_ID = "<your company id>"
   ```
   Procore scopes almost every endpoint to a company via the `Procore-Company-Id` header, not just
   the access token — both are required.
4. Call `procore_list_projects` to confirm it connects.

## Known gaps / honest limitations

- **RFI and punch-item required fields vary by project.** Procore lets each company customize RFI
  and punch-item templates with custom required fields — `procore_create_rfi` and
  `procore_create_punch_item` use a minimal, commonly-required field set (subject/question,
  name/description/status), not a guaranteed-to-work shape for every Procore account. If a create
  call fails with a validation error, check that project's actual RFI/punch-item template for
  additional required fields.
- **Token refresh is your responsibility.**
- **No Drawings/Documents/Submittals tools yet** — only RFIs and punch items, the single most
  commonly needed coordination workflow, not full Procore API coverage.
