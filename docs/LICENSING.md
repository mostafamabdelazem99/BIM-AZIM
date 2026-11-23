# BIM-AZIM Licensing / Access / Roster

Two linked features sharing one backing store (a Google Form + its linked Sheet):

1. **Request a License** — anyone can submit a username + email (and their machine ID) from the
   website or from inside the Revit/Navisworks/AutoCAD/SketchUp/3ds Max UI. The admin
   (mostafa.m.abdelazem99@gmail.com) is notified automatically and accepts or rejects each request
   by hand, by typing `Approved`/`Rejected` into that row's `Status` cell in the Sheet.
2. **BIM-AZIM Access** — a status dialog in each of those same five apps ("BIM-AZIM works only on
   computers the administrator has approved") that reads the same Sheet (published as CSV) and
   shows whether *this* machine is approved, pending, rejected, or hasn't requested access yet. It
   re-checks automatically about once an hour, and has a "Check again" button for an immediate
   recheck. Approved users also appear in a public roster (count + username, never emails) on the
   website.

Neither feature enforces anything — no tool is blocked if a machine isn't approved. This is a
registration/visibility system, not DRM. (Revisit that decision explicitly if real enforcement is
ever wanted — see "Why this doesn't block anything" below.)

## Why a Google Form

No custom backend to host, patch, or pay for. A Google Form:
- Accepts submissions from a plain HTTP POST — a website's `fetch()`/form submit, or a native
  .NET `HttpClient.PostAsync`, Ruby `Net::HTTP`, or Python `urllib`, hit the same public
  `formResponse` endpoint a browser does. No API key required.
- Can email the owner automatically on every response (Settings → Responses → "Get email
  notifications for new responses") — this *is* the "send me an email for acceptance or reject"
  requirement, no extra code needed.
- Links to a Google Sheet, which can be published to the web as CSV and fetched by anything that
  can make an HTTP GET — the website, and every plugin's own "Access" check.

## One-time setup (do this once, as mostafa.m.abdelazem99@gmail.com)

1. Go to [forms.google.com](https://forms.google.com) and create a new form titled
   **"BIM-AZIM License Request"**.
2. Add exactly three questions, in this order:
   - **Username** — Short answer, required.
   - **Email** — Short answer, required, with response validation set to "Email".
   - **Machine ID** — Short answer, required. This is what the "Access" dialog matches against —
     it's the `BIM-XXXX-XXXX-XXXX` (or similar) value each plugin's own Access window shows in its
     footer, not anything the submitter has to know in advance.
3. Settings (gear icon) → **Responses** tab → turn on **"Get email notification for new
   responses"**. This is the step that actually emails you on every submission.
4. Leave **"Collect email addresses"** and **"Limit to 1 response"** OFF — the form's own Email
   question covers that, and requests shouldn't require the submitter to sign into Google.
5. Responses tab (on the form itself) → click the green Sheets icon → **"Create a new
   spreadsheet"**. This creates a linked Sheet with columns `Timestamp`, `Username`, `Email`,
   `Machine ID`.
6. In that Sheet, add a 5th column header in **E1: `Status`**. After you review each request by
   email, type `Approved` or `Rejected` into that row's Status cell — this is what both the public
   roster and every "Access" dialog actually check.
7. In the Sheet: **File → Share → Publish to web** → under "Link", choose the response sheet/tab
   (often named "Form responses 1") → format **CSV** → **Publish**. Copy the resulting URL.
8. From the Form editor: **Send** button → the link icon → copy the public form URL (a
   `forms.gle/...` short link or the full `docs.google.com/forms/d/e/.../viewform` link both
   work).

## Wiring it into BIM-AZIM

Give the two URLs from steps 7 and 8 to a BIM-AZIM Claude session, which can:
- Open the public form URL and extract the hidden `entry.NNNNNN` field IDs automatically (no
  manual dev-tools digging required) — there are three now (Username, Email, Machine ID).
- Fill in the placeholders in:
  - [`website/index.html`](../website/index.html) — the `#license` section's iframe `src`.
  - [`website/script.js`](../website/script.js) — `LICENSE_CSV_URL`.
  - [`plugins/Revit/BimAzimPlugin/Core/LicenseService.cs`](../plugins/Revit/BimAzimPlugin/Core/LicenseService.cs)
    — `GoogleFormResponseUrl`, `EntryUsername`, `EntryEmail`, `EntryMachineId`, `GoogleSheetCsvUrl`.
  - [`plugins/Navisworks/BimAzimNavisPlugin/Core/NavisLicenseService.cs`](../plugins/Navisworks/BimAzimNavisPlugin/Core/NavisLicenseService.cs)
  - [`plugins/AutoCAD/BimAzimAutoCadPlugin/Core/LicenseService.cs`](../plugins/AutoCAD/BimAzimAutoCadPlugin/Core/LicenseService.cs)
  - [`plugins/SketchUp/bimazim_sketchup/license_service.rb`](../plugins/SketchUp/bimazim_sketchup/license_service.rb)
  - [`plugins/3dsMax/bimazim_max/license_service.py`](../plugins/3dsMax/bimazim_max/license_service.py)
  - All five must carry the *same* `GoogleFormResponseUrl`/`GoogleSheetCsvUrl`/entry IDs — they all
    submit into, and read from, the one sheet.
- Rebuild the .NET plugins (Revit/Navisworks/AutoCAD) and redeploy the website; the SketchUp/3ds
  Max files need no build step, just redeploying the source.

Until those placeholders are replaced, every "Request License"/"BIM-AZIM Access" button fails
gracefully (a clear error message / empty-state UI) rather than crashing.

## How "BIM-AZIM Access" decides what to show

On open (and once an hour automatically, plus on-demand via "Check again"), each plugin:
1. Fetches the published CSV — same URL the website's roster uses.
2. Parses it and finds the **most recent** row whose `Machine ID` column matches this machine's
   own id (`LicenseService.GetMachineId()` / `NavisLicenseService` / etc. — the same
   `BIM-XXXX-XXXX-XXXX` hash already used by the original BIM-Bot activation flow).
3. Maps that row's `Status` cell to one of four states:
   - **No row found** → "No request on file" (offer to request access, reusing the existing
     `RequestLicenseAsync`/`RequestLicenseAsync` submission).
   - `Status` empty or anything other than `approved`/`rejected` → **Access pending**.
   - `Status` = `approved` (case-insensitive) → **Access approved**.
   - `Status` = `rejected` (case-insensitive) → **Access denied**.
4. A failed fetch (offline, CSV not published yet, placeholder still in place) shows a clear
   "Couldn't check access right now" state rather than silently claiming any particular status.

## Why this doesn't block anything

The dialog's own copy says "works only on computers the administrator has approved," but no code
path here actually disables a tool for an unapproved machine. That's deliberate for now: the
admin is also the one running this on their own dev machine, and a hard gate driven by a network
fetch (a published-CSV read that can lag Google's own cache, or simply be offline) risks locking
out the legitimate owner over a transient failure, not a real access decision. If real enforcement
is wanted later, it should gate specific tool calls on a cached, grace-period-tolerant check — the
same shape `LicenseService.IsActivated()` used before it was removed — not on every call to the
CSV.

## Why Revit, Navisworks, AutoCAD, SketchUp, and 3ds Max — not Tekla or Unreal

- **Revit** already had a ribbon button and dialog for the request half of this (ported from
  BIM-Bot, pointed at BIM-Bot's own Firebase project and never wired to a visible button) —
  repointed at the Google Form. The Access dialog is new.
- **Navisworks, AutoCAD, SketchUp, 3ds Max** had no request UI before this pass (Navisworks/
  AutoCAD got one in an earlier pass; SketchUp/3ds Max get both Request and Access for the first
  time here) — each follows that engine's own existing UI pattern (WinForms for Navisworks, WPF
  for AutoCAD, `UI::HtmlDialog` for SketchUp, PySide/Qt — falling back to a plain `rt.messageBox` —
  for 3ds Max).
- **Tekla**'s bridge is a headless HTTP service with no ribbon/UI surface of its own (see
  [`ARCHITECTURE.md`](ARCHITECTURE.md)), so there's nowhere to put this button without first
  building a Tekla-side UI extension — out of scope here.
- **Unreal**'s C++ editor plugin is unverified on real hardware and a separate product line; not
  touched for this pass.
