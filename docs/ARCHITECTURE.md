# BIM-AZIM Architecture

## Twenty-three engines, five transport models, five languages

Revit, Navisworks Manage, and AutoCAD only expose their object models to code running **inside
their own process** (an `IExternalApplication`/`IExtensionApplication` add-in, or an
`AddInPlugin`). All three plugins here are real, building add-ins — not scaffolds — that open a
local **TCP socket** and speak length-prefixed JSON-RPC 2.0 (`Content-Length: N\n{json}`), the
same wire protocol BIM-Bot's own plugins use, so `server/src/bridge/tcp-engine-client.ts` talks to
all three unchanged.

**SketchUp and 3ds Max have no .NET API at all** — SketchUp's extension system is Ruby-only, and
while 3ds Max does have a `.NET SDK` (`Autodesk.Max.dll`), it isn't published on NuGet the way
Revit's and AutoCAD's are, so a compile-without-the-app build (this repo's whole approach for the
.NET plugins) isn't possible for it. Both engines instead get **script-based** extensions in their
own native language — SketchUp a Ruby extension, 3ds Max a Python (`pymxs`) startup script — each
opening the *same* kind of TCP socket and speaking the *same* wire protocol, so the MCP server
still only needs one client class for every in-process engine.

**Tekla Structures is different.** The Tekla Open API (`Tekla.Structures.Model`,
`Tekla.Structures.Dialog`, `Tekla.Structures.Geometry3d`, …) is designed to be used from an
**external** .NET process:

```csharp
var model = new Tekla.Structures.Model.Model();
if (model.GetConnectionStatus()) { /* talking to the running Tekla Structures session */ }
```

It connects to whichever Tekla Structures session is currently running, over Tekla's own remoting
layer — no add-in has to be loaded inside Tekla itself. So the **Tekla bridge**
(`plugins/Tekla/BimAzim.TeklaBridge`) runs as its own standalone .NET service instead, speaking
plain HTTP, and can be restarted without touching Tekla.

**Unreal Engine is a separate product entirely** — real-time visualization, not BIM authoring.
BIM-Bot itself ships it as an independent MCP server rather than folding it into the main one, and
BIM-AZIM follows the same shape: `unreal/server/` is its own Node process (HTTP to Unreal's
built-in Remote Control API, port 30010, plus a small custom `BimAzimMCPBridge` C++ plugin on port
30012 for the handful of operations Remote Control doesn't cover — screenshots, notifications,
Blueprint graph editing).

**SAP2000, ETABS, and SAFE share one bridge, built differently from Tekla's.** All three CSI
products expose the identical "OAPI" object model (`SapModel`, with the same method names for
points, frames, load patterns, analysis, and results across all three), so one project —
`plugins/CSI/BimAzim.CsiBridge` — serves all of them, picking the product (and its port) at
startup via the `BIMAZIM_CSI_PRODUCT` env var. Unlike the Tekla bridge, which references real Tekla
DLLs and needs an actual Tekla install just to *compile*, the CSI bridge talks to SAP2000/ETABS/SAFE
entirely through **late-bound COM** — C#'s `dynamic` keyword + `Type.GetTypeFromProgID()` +
`Activator.CreateInstance()` (`plugins/CSI/BimAzim.CsiBridge/CsiConnection.cs`) — so it builds clean
with none of the three installed, at the cost of real uncertainty about the exact COM ProgIDs CSI's
two API generations register (flagged `// VERIFY:`). It attaches to an already-running session
rather than launching one, same as Tekla's approach.

**Autodesk Robot Structural Analysis gets its own bridge**, not a shared one with CSI — it exposes
a completely different COM object model (**RobotOM**: `RobotApplication`/`Project`/`Structure`/
`Bars`/`Nodes`, ProgID `"Robot.Application"`) that has nothing in common with CSI's OAPI. Same
late-bound-COM approach and build-without-install tradeoff as the CSI bridge, in its own project
(`plugins/Robot/BimAzim.RobotBridge`).

**The MEP discipline engines each use whatever extensibility that program actually offers** —
architecture, HVAC, electrical/low-current, and plumbing software don't share one API family the
way CSI's three products do, so each got the lightest-weight approach its own vendor supports:
- **ArchiCAD** hosts its own built-in JSON command interface directly (no compiled add-on, no
  separate bridge process — `server/src/bridge/archicad-client.ts` talks to it straight).
- **IES VE** and **Vectorworks** both ship an embedded Python console (`iesve`/`vs` modules) but
  neither documents a main-thread idle-callback the way 3ds Max's `pymxs` does, so both run as a
  single blocking script you start manually rather than an always-on background service.
- **ETAP** and **AGi32** are COM-automatable, same late-bound pattern as CSI/Robot, but with
  genuinely lower confidence in the exact object model — see the honesty note below.
- **EPANET** is fully open-source with a stable, documented C API — the most solid bridge in this
  whole batch, driven via a small Python `ctypes` wrapper (no pip packages needed).
- **Bentley HAMMER** ships as a documented skeleton rather than a real integration — see "What's
  real vs. flagged" below.

**ReCap has no standalone plugin surface at all.** Its SDK (`AcDbPointCloudEx`, `RCProject`, …) is
designed to be called *from inside another host app's plugin* — AutoCAD, Revit, Civil 3D — not
hosted by ReCap itself; ReCap ships no extension/scripting mechanism of its own to attach a plugin
to. So "connect BIM-AZIM to ReCap" is implemented as a handful of `recap_*` tools inside the
**AutoCAD** bridge (`recap_list_point_clouds`), reading point-cloud entities the way any AutoCAD
plugin would. Deeper ReCap project data (scan list, true point count, source file path) needs the
separate ReCap SDK from the Autodesk Developer Network, which isn't on NuGet and wasn't available
to build against here — see the `// VERIFY:` comment in
`plugins/AutoCAD/BimAzimAutoCadPlugin/Core/CommandExecutor.cs`.

## Port map (deliberately different from BIM-Bot's, so both can run side by side)

| Engine | BIM-Bot's port | BIM-AZIM's port |
|---|---|---|
| Revit | 8080 | **8082** |
| Navisworks | 8091 | **8093** |
| Tekla | n/a | 8092 |
| AutoCAD | n/a | **8094** |
| SketchUp | n/a | **8095** |
| 3ds Max | n/a | **8096** |
| SAP2000 | n/a | 8097 |
| ETABS | n/a | 8098 |
| SAFE | n/a | 8099 |
| Robot Structural Analysis | n/a | 8100 |
| EPANET | n/a | 8101 |
| ETAP | n/a | 8102 |
| IES VE | n/a | 8103 |
| Vectorworks | n/a | 8104 |
| AGi32 | n/a | 8105 |
| Bentley HAMMER | n/a | 8106 |
| Autodesk Construction Cloud | n/a | none — cloud REST API, no local bridge |
| Primavera P6 | n/a | none — file bridge (XER export/import), no live process to connect to |
| ArchiCAD | n/a | 19723 (ArchiCAD's own default, not ours) |
| Unreal bridge plugin | 30011 | **30012** |

## Layers

### 1. AI Client Layer
Claude Desktop, Claude Code, Cursor, Windsurf, Gemini CLI, VS Code (+ Insiders), ChatGPT Desktop,
OpenCode, or (best-effort) DeepSeek Harness — `install.ps1` registers both BIM-AZIM servers with
whichever of these it finds (see `server/scripts/configure-bimazim.cjs`).

### 2. BIM-AZIM MCP Server (`server/`)
Node.js + TypeScript, built on `@modelcontextprotocol/sdk`. One process registers all 505 tools
across Revit (`revit_*`), Navisworks (`navis_*`), Tekla (`tekla_*`), AutoCAD (`autocad_*` +
`recap_*`), SketchUp (`sketchup_*`), 3ds Max (`max_*`), SAP2000 (`sap2000_*`), ETABS (`etabs_*`),
SAFE (`safe_*`), Robot Structural Analysis (`robot_*`), and Microsoft Office (`office_*`) — unlike
BIM-Bot, which needs two separate client entries (one env-scoped for Navisworks) because its
single server only exposes `navis_*` tools when told to. BIM-AZIM's server always registers
everything, so one entry is enough. Routes every in-process engine (Revit, Navisworks, AutoCAD,
SketchUp, 3ds Max) over the same TCP bridge class (`bridge/tcp-engine-client.ts`) and every
out-of-process engine (Tekla, SAP2000, ETABS, SAFE, Robot) over plain HTTP
(`bridge/engine-client.ts`).

### 3. Unreal MCP Server (`unreal/server/`)
Entirely separate Node process, registered as a second client entry (`BIM-AZIM-Unreal`). Not
`defineTool`-based like the main server — it keeps BIM-Bot's own architecture (plain
`server.tool()` calls, Python-script generation sent to Unreal's Remote Control API for most
operations, the C++ bridge for the rest).

### 4. Plugin / Bridge Layer
- `plugins/Revit/BimAzimPlugin` — real add-in, ported from BIM-Bot, builds clean for 2020-2027
  (net47/net48/net8.0-windows/net10.0-windows bands depending on year).
- `plugins/Navisworks/BimAzimNavisPlugin` — real add-in, ported from BIM-Bot, builds clean for
  2020-2027 against the `Speckle.Navisworks.API` NuGet package (no local Navisworks install
  needed to build, only to run).
- `plugins/Tekla/BimAzim.TeklaBridge` — BIM-AZIM's own code, not ported from anywhere.
- `plugins/Unreal/BimAzimMCPBridge` — ported from BIM-Bot's `UnrealMCPBridge`.
- `plugins/AutoCAD/BimAzimAutoCadPlugin` — BIM-AZIM's own code, built against the `AutoCAD.NET`
  NuGet package (pinned to `25.1.0` — AutoCAD 2026/net8.0-windows; the `25.1.1` patch flips to
  net10.0 and would break this build, see the comment in the `.csproj`).
- `plugins/SketchUp/bimazim_sketchup(.rb)` — BIM-AZIM's own code, a Ruby `SketchupExtension`.
- `plugins/3dsMax/bimazim_max` + `startup_bimazim.py` — BIM-AZIM's own code, a Python
  `scripts/startup/` entry using `pymxs`.
- `plugins/CSI/BimAzim.CsiBridge` — BIM-AZIM's own code; one bridge serves SAP2000/ETABS/SAFE via
  late-bound COM against CSI's OAPI, selected at launch by `BIMAZIM_CSI_PRODUCT`.
- `plugins/Robot/BimAzim.RobotBridge` — BIM-AZIM's own code; late-bound COM against RobotOM.

## What's real vs. flagged

| Engine | Tools | Status |
|---|---|---|
| Revit | 212 (across `revit.ts`, `revit-ai.ts`, `revit-integrations.ts`, `revit-documentation.ts`, `revit-builders-work.ts`) | Plugin builds clean (0 errors, RevitVersion 2023 & 2025 verified for the new Builders Work scanner). Includes `revit_get_structural_framing_geometry`, added for the cross-engine bridge tools below, and `revit_scan_mep_penetration_candidates`, Phase 1 of the Builders Work module — see `docs/BUILDERS_WORK_PLAN.md`, not yet live-tested against an open Revit session |
| Navisworks | 69 (across `navisworks.ts`, `navis-ai.ts`, `navis-dashboard.ts`, `navis-clashtrix.ts`) | Plugin builds clean (0 errors, NavisYear 2023/2026/2027 verified for the 4 new Clashtrix-style tools). 7 dashboard tools reach a plugin feature that's stubbed — see below |
| Tekla | 14 | Bridge code written against the Open API from documentation alone — **unverified on real hardware**, every uncertain call flagged `// VERIFY:` |
| Unreal | 62 (separate server) | Node server verified (71/71 tests pass); the C++ editor plugin is **unverified** — no local Unreal Engine available |
| AutoCAD | 26 (`autocad.ts`, incl. 1 `recap_*` tool, 2 `autocad_electrical_*` tools, and 3 new drafting tools — mtext/hatch/dimension) | Plugin builds clean against the real `AutoCAD.NET` package (0 errors) — but **unverified against a live AutoCAD session**, no local install available. The electrical tools read plain BlockReference/attribute data using Autodesk's stock Electrical symbol-library tag names (TAG1/2, DESC1-3, CAT/MFG/RATING1) rather than the proprietary WD_API, which needs a real AutoCAD Electrical install just to reference |
| SketchUp | 16 (`sketchup.ts`) | Real Ruby against the documented SketchUp API — **unverified**, no Ruby interpreter or SketchUp install available in this environment to run it against |
| 3ds Max | 19 (`max.ts`) | Real Python against the documented `pymxs` API, byte-compiles clean (`python -m py_compile`) — **unverified**, no 3ds Max install available to run it against |
| SAP2000 | 23 (`sap2000.ts`) | Bridge code written against CSI's OAPI from documentation alone, builds clean (0 errors, late-bound COM — no SAP2000 install needed to build) — **unverified on real hardware**, the exact ProgIDs and the `ref`-array-out-param `Results.*`/`GetNameList` calls are flagged `// VERIFY:`. 7 new tools added: point/frame listing, point coordinates, point restraints, area objects, area loads, and model-unlock |
| ETABS | 23 (`etabs.ts`) | Same `BimAzim.CsiBridge` as SAP2000 (identical OAPI), run with `BIMAZIM_CSI_PRODUCT=etabs` — same verification status |
| SAFE | 23 (`safe.ts`) | Same `BimAzim.CsiBridge` as SAP2000 (identical OAPI), run with `BIMAZIM_CSI_PRODUCT=safe` — same verification status |
| Robot | 17 (`robot.ts`) | Bridge code written against RobotOM from documentation alone, builds clean (0 errors, late-bound COM — no Robot install needed to build) — **unverified on real hardware**, flagged `// VERIFY:`. 4 new tools added: node/bar listing, node coordinates, node supports |
| EPANET | 10 (`epanet.ts`) | The most solidly real bridge in the MEP batch — EPANET's C Toolkit is fully open-source and publicly documented, driven via a stdlib-only Python `ctypes` wrapper (no COM/OLE guesswork). Byte-compiles clean and its HTTP server was smoke-tested live in this environment — **not run against a real EPANET project/`.inp` file**, since no Toolkit DLL is installed here. 3 new tools added: water-quality propagation (`ENopenQ`/`ENrunQ`/...) and time-pattern read/write |
| ArchiCAD | 10 (`archicad.ts`) | ArchiCAD's own built-in JSON command interface (no compiled add-on) — commonly documented command names, but **unverified against a live ArchiCAD install**. 4 new tools added: selection reading, generic library-part placement, 2D bounding boxes, and running a saved Publisher Set |
| ETAP | 4 (`etap.ts`) | **Lowest-confidence bridge in BIM-AZIM.** Late-bound COM like CSI/Robot, builds clean (0 errors), but I don't have specific, confident knowledge of ETAP's Automation Interface surface — every ProgID and method name is a plausible guess, not a documented fact. See `plugins/ETAP/README.md` |
| IES VE | 3 (`iesve.ts`) | Runs inside IES VE's own embedded Python console (no idle-callback hook available, so it's a manually-started blocking script). The `iesve.*` calls are general-knowledge guesses, **unverified** |
| Vectorworks | 3 (`vectorworks.ts`) | Same shape as IES VE — embedded Python console, blocking script, `vs.*` calls are general-knowledge guesses, **unverified** |
| AGi32 | 2 (`agi32.ts`) | Late-bound COM, same confidence class as ETAP — builds clean (0 errors), but ProgID/method names are unconfirmed guesses |
| Bentley HAMMER | 1 (`hammer.ts`) | **Deliberately not a real integration.** Bentley's OpenFlows SDK is required to automate HAMMER and I don't have confident-enough knowledge of its object model to write plausible calls without fabricating an API — so this ships as an honest, reachable HTTP skeleton whose one tool always returns a clear "not implemented" error, rather than invented method calls labeled "unverified." See `plugins/BentleyHammer/README.md` |
| Autodesk Construction Cloud | 8 (`acc.ts`) | A real, stable, publicly documented REST API (Autodesk Platform Services) — no local plugin, no COM guesswork, the highest-confidence integration in this batch after EPANET. **Not run against a live ACC project in this environment** (needs a user-supplied `BIMAZIM_ACC_TOKEN`); a handful of field names are flagged `// VERIFY:`. See `plugins/ACC/README.md` |
| Trimble Connect | 5 (`trimble.ts`) | Real documented REST API, lower confidence than ACC — exact endpoint paths/field names less certain. `trimble_push_model_version` is an honest non-implementation, not a guess. See `plugins/TrimbleConnect/README.md` |
| Procore | 5 (`procore.ts`) | Real documented REST API. RFI/punch-item required fields vary by each company's configured templates — the bodies here are a minimal common shape. See `plugins/Procore/README.md` |
| Speckle | 4 (`speckle.ts`) | Real documented GraphQL API, but **its schema field names are the least-confident part of this whole project** — more so than Trimble's REST paths. Only stream/commit metadata, no genuine object send/receive. See `plugins/Speckle/README.md` |
| Primavera P6 | 5 (`primavera.ts`) | Not a bridge at all — P6 Professional has no automation API, live or otherwise. A pure file-format parser for XER exports (stable, documented, unchanged for over a decade), verified against a hand-built sample .xer (TASK/PROJWBS/TASKPRED tables parse correctly). `bimazim_sync_schedule_to_timeliner` pushes parsed activities into Navisworks TimeLiner via the existing, already-working `navis_timeliner_*` tools — no new Navisworks plugin code. P6 EPPM's REST API and writing a `.xer` back out are flagged as real follow-up, not silently skipped |
| Cross-engine bridges | 2 (`bridges.ts`) | Orchestrates Revit + a structural engine in one call — see "Cross-engine bridge tools" above. Live call-tested (clean errors, correct dry-run previews) |
| QTO | 1 (`qto.ts`) | Pure computation, no engine access — live call-tested with a worked example (correct totals, correct unmatched-item flagging) |
| Diagnostics | 1 (`diagnose.ts`) | Wraps the same `health()` calls every other integration already has — live call-tested, returns correct per-engine hints |
| Office | 4 (`office.ts`) | Not a bridge — generates/reads `.docx`/`.xlsx`/`.pptx` directly via `docx`/`exceljs`/`pptxgenjs`. No Office installation needed. Verified end-to-end (real files generated and inspected) |
| Bridges | 2 (`bridges.ts`) | Not an engine — see "Cross-engine bridge tools" below. Live call-tested in this environment (both tools return clean errors when their target engines aren't reachable, with correct per-element failure aggregation); the underlying structural data/analysis calls inherit each engine's own verification status |

**Navisworks dashboard gap**: the 7 `navis_dashboard_*` tools call into a JSON config contract
(`DashboardConfig`, `PageSpec`, `VisualSpec`, …) that doesn't exist anywhere in BIM-Bot's own
published source — not a version difference, a genuinely missing file upstream. Rather than
fabricate that contract and risk silently diverging from BIM-Bot's real behavior, the whole
Dashboard feature is excluded from compilation; those 7 tools reach a plugin that cleanly replies
"unknown command" instead of crashing.

## Autodesk Construction Cloud / BIM 360 (`server/src/bridge/acc-client.ts`)

A deliberately different shape from every other engine here, added for BIM coordination/
management workflows rather than authoring or analysis: **no local plugin or bridge process at
all.** ACC/BIM 360 is a cloud service, so `AccClient` talks straight to Autodesk Platform Services'
public REST API (https://developer.api.autodesk.com) over plain HTTPS, same reasoning as
`office.ts` needing no bridge. Auth is a user-supplied `BIMAZIM_ACC_TOKEN` env var (a real APS
access token the user obtains themselves via Autodesk's documented 3-legged OAuth flow) rather
than an OAuth consent flow implemented inside this server — that flow needs a registered APS app
with a callback URL, a genuine per-organization setup step, not something to automate silently.
See `plugins/ACC/README.md` for the exact setup steps and honesty notes (token expiry/refresh is
the user's responsibility; only Data Management and Issues are wired up so far, not the full ACC
API surface).

Confidence here is higher than the late-bound COM bridges (CSI/Robot/ETAP/AGi32): this is a real,
stable, publicly documented REST API, not COM automation guesswork — a handful of field names
(exact `acc_create_issue` required fields, the issue-types endpoint path) are flagged `// VERIFY:`
since those are the parts most likely to drift between API versions.

## Trimble Connect, Procore, Speckle (`server/src/bridge/{trimble,procore,speckle}-client.ts`)

Three more cloud-native connectors, same no-local-process shape as ACC — each is its own client
class with its own env-var token, registered the same way:

- **Trimble Connect** (`BIMAZIM_TRIMBLE_TOKEN`) — the natural CDE for Tekla-centric projects;
  this is also what `tekla_push_to_trimble_connect` was a stub waiting on. Lower confidence than
  ACC — I have less detailed, confirmed knowledge of Trimble's exact REST paths than APS's.
  `trimble_push_model_version` is an honest non-implementation (always errors): a real file-upload
  needs Trimble's separate upload-URL negotiation step, not a single JSON POST.
- **Procore** (`BIMAZIM_PROCORE_TOKEN` + `BIMAZIM_PROCORE_COMPANY_ID`) — RFIs and punch items,
  Procore's equivalent of ACC's Issues API. Required fields for creating either vary by each
  company's configured templates, so the request bodies here are a minimal common shape, not
  guaranteed to validate against every Procore account's custom fields.
- **Speckle** (`BIMAZIM_SPECKLE_TOKEN`, optional `BIMAZIM_SPECKLE_SERVER`) — a GraphQL API, not
  REST, and the one open-source, API-first BIM interop hub in this batch: its whole purpose is
  moving data *between* engines that don't talk to each other directly. Only stream/branch/commit
  metadata is wired up — genuine object send/receive needs Speckle's own object
  hashing/decomposition format, a meaningfully larger piece of work not attempted here. Speckle's
  GraphQL schema field names are the least-confident part of this whole project (more so than
  Trimble's REST paths), flagged `// VERIFY:` throughout `speckle-client.ts`.

## Primavera P6 (`server/src/bridge/primavera-xer.ts`, `server/src/tools/primavera.ts`)

Different shape from every other engine here, for a real reason: **P6 Professional has no
automation API at all** — no COM object model (unlike CSI/Robot/ETAP), no local HTTP port
(unlike ArchiCAD), no scripting console (unlike IES VE/Vectorworks). The only documented,
stable integration surface is the **XER** file format P6 exports via File > Export > XER — a
plain tab-delimited format (`%T`/`%F`/`%R` section markers) that's been unchanged across P6
versions for well over a decade. So this is a parser, not a bridge: `primavera-xer.ts` reads the
`PROJECT`/`PROJWBS`/`TASK`/`TASKPRED` tables out of a `.xer` the user already exported, with no
live P6 process involved. Verified against a hand-built sample file (3 tables, a two-activity
dependency chain) — dates, percent-complete, float hours, and the predecessor/successor
relationship all parsed out correctly.

Four read-only tools (`primavera_import_schedule`, `primavera_list_activities`,
`primavera_get_activity`, `primavera_list_wbs`) plus one real cross-engine bridge:
**`bimazim_sync_schedule_to_timeliner`** pushes selected P6 activities into Navisworks TimeLiner
as 4D tasks — attached to a model selection/search set, dates and percent-complete carried
across — by calling the TimeLiner tools that already existed (`navis_timeliner_add_task`/
`navis_timeliner_update_task`). Matches by activity name against existing TimeLiner tasks so
re-running the sync after a P6 update doesn't create duplicates. This is the literal answer to
"link P6 with everything else BIM-AZIM controls": one direction (P6 → Navisworks), built on
tools this project already had working, rather than a second parallel integration.

**Known gaps, stated plainly:** one-directional only — nothing here writes a `.xer` back out for
P6 to re-import, so changes made in Navisworks/Revit don't flow back to P6. **P6 EPPM** (the
enterprise web edition) has a genuine REST API, unlike P6 Professional, but needs an enterprise
license and a web server most users won't have — not implemented, flagged as real follow-up work
rather than silently left out.

## Reliability tools: audit log, dry-run, `bimazim_diagnose` (`server/src/audit-log.ts`, `server/src/tools/diagnose.ts`)

Three additions aimed at making the other ~505 tools safer and more observable to operate, not new
engine coverage:

- **Audit log** — every tool call (bridge-based or handwritten) is appended as one JSON line to
  `%LOCALAPPDATA%\BimAzim\audit.log`: timestamp, tool name, a redacted argument summary (anything
  named like a token/password/secret is stripped), success/failure, and duration. Wired in at the
  lowest common layer (`makeBridgeHandler` covers every `defineTool`-based tool automatically;
  `withAudit()` wraps the handwritten `server.tool()` calls in `office.ts`/`bridges.ts`/`acc.ts`'s
  write paths/`qto.ts`/`diagnose.ts`/`bimazim_engine_status`) so nothing needed touching per-engine.
  Local, append-only, never sent anywhere — answers "which AI action touched this model and when."
- **`dryRun`** — added to the highest-risk write tools first (the cross-engine structural bridge,
  ACC/create_issue+update_issue_status, the Trimble/Procore/Speckle create tools), not retrofitted
  across the full ~505-tool surface in one pass — that would mean touching mutating methods across
  eight languages without being able to verify each one against a real engine, which isn't
  something to rush. When `dryRun: true`, the tool still does every read it needs (e.g. reading
  Revit geometry) but returns what it *would* write instead of calling the real create/update.
- **`bimazim_diagnose`** — `bimazim_engine_status` tells you which bridges answered; this adds one
  concrete next step per unreachable engine (start this .exe, open that app, set this env var)
  instead of 19+ separate connection-refused messages to piece together by hand.

## Cross-engine bridge tools (`server/src/tools/bridges.ts`)

Every other tool in this repo forwards to exactly one engine's bridge (`defineTool` +
`bridgeToolName` + `registerAll(client, tools)` — see `tools/types.ts`'s `makeBridgeHandler`). The
two tools in `bridges.ts` are the one deliberate exception: they call **two** engine clients from
inside a single handler, so they're registered directly via `registerBridgeTools(server, ...)` in
`index.ts` rather than through the single-bridge catalog pattern.

**Why this pair, not all 153 possible engine-to-engine combinations**: "bridge the connected
engines together" is only meaningful for the one real, broadly-used workflow it actually matches —
pushing structural geometry from a BIM authoring tool out to analysis software and pulling results
back. Most other pairs (EPANET talking to AGi32, say) have no real-world reason to exchange data.

- **`bimazim_sync_revit_to_structural`** calls `revit_get_structural_framing_geometry` (new Revit
  command, `CommandExecutor.GetStructuralFramingGeometry` — reads `LocationCurve`/`LocationPoint`
  geometry for Structural Framing or Structural Columns, in Revit's internal decimal-feet units),
  then creates a matching frame (SAP2000/ETABS/SAFE, via `add_frame`) or node pair + bar (Robot,
  via `add_node`/`add_bar`) per element, returning a Revit-element-ID -> structural-name/number
  mapping table.
- **`bimazim_pull_structural_results_to_revit`** takes that mapping back, reads each member's axial
  force (`get_frame_forces`/`get_bar_forces`), and writes it onto the matching Revit element via
  the existing `modify_element` command — the Revit parameter must already exist (this tool sets
  values, it doesn't define new project parameters).

**Honesty notes, read before using this for anything real**:
- **Unit conversion is manual, not detected.** `unitScale` (default `0.3048`, feet->meters)
  multiplies every coordinate; get it wrong and the structural model comes out the wrong size. There
  is no way to query the target engine's current unit system through any tool in this repo yet.
- **No section/material translation.** `sectionName` must already exist in the target model
  (define it first via e.g. `sap2000_define_frame_section`) — Revit type names aren't mapped to
  CSI/Robot section names automatically.
- **Inherits every underlying engine's own verification status** — e.g. a sync to SAP2000 carries
  the same unverified-`ref`-array-`Results.*` caveat the CSI bridge itself documents.

## Known dependency advisories (deliberately not force-upgraded)

Both of these have non-breaking fixes available *only* via a major-version bump of a direct
dependency, which would itself be a breaking change — so both are documented instead of patched:

- **`zod@<4.6.6`** (high, memory exhaustion on oversized constrained collections) — fixing it means
  zod v3→v4 across all 538 tool schemas. Deferred.
- **`image-size@<2.0.3`** (high, DoS via malformed JXL/HEIF/ICNS parsing), pulled in transitively by
  `pptxgenjs` — even `pptxgenjs`'s own latest release still pins `image-size@^1.2.1`, so there's no
  fix available without `pptxgenjs` itself updating. `office_create_powerpoint` never parses image
  files today, so this code path isn't reachable through BIM-AZIM yet.

## Website tool catalog

`website/tools-catalog.json` backs the live, searchable "Tool Catalog" section — every tool name
and description on the website is read straight from `server/src/tools/*.ts` and
`unreal/server/src/index.js`, not hand-copied. `server/scripts/generate-tools-catalog.cjs`
regex-parses each file's registration calls (`defineTool({...})` for the main server's files,
`server.tool("name", "description", ...)` for `office.ts`, `bridges.ts`, and the Unreal server) and writes the
flat `{engine, name, description}` array the website fetches:

```bash
node server/scripts/generate-tools-catalog.cjs
```

Re-run it after adding, renaming, or re-describing any tool — the website has no other source of
truth for this list, so a stale copy would silently drift from what the tools actually do.

## 5D quantity takeoff (`server/src/tools/qto.ts`)

`bimazim_price_schedule` is pure computation, no engine access of its own: it takes a quantity
list (name + quantity + optional unit — typically read out of any engine's schedule/element
export) and a unit-rate table, matches items to rates by exact or substring name match, and
returns a priced bill of quantities with unmatched items flagged and totals grouped by currency.
Deliberately doesn't write a file itself — hand its output to `office_create_excel_workbook` for a
real priced BOQ. Keeping this as one clear responsibility (join + multiply + sum) rather than
folding file-writing in as well.

## Clash-coordination workflow tools (`server/src/tools/navis-clashtrix.ts`)

Four `navis_*` tools modeled on [Clashtrix](https://clashtrix.com), a well-known commercial
Navisworks add-in — Clashtrix is Navisworks-only by its own listing ("Works with Navisworks Manage
2019-2027"), so these were built as Navisworks tools, not Revit ones, even though the feature
request that prompted them said "Revit."

- **`navis_group_clashes`** — clusters clash results by spatial proximity (finds high-density clash
  zones) or by the pair of element types/categories involved. Pure read: no model/test changes.
- **`navis_bulk_update_clash_tests`** — applies tolerance/testType/mergeComposites to many clash
  tests in one call, looping `navis_update_clash_test`.
- **`navis_auto_update_clashes`** — rule-based triage: define `when` conditions (distance, clash
  height, element type/category, or a property match) and a `then` action (status/assignedTo/
  approvedBy/comment); first matching rule wins per clash. Defaults to `dryRun: true`.
- **`navis_clash_matrix`** — exports a real colored `.xlsx` discipline cross-tab plus a per-test
  status summary, built directly with ExcelJS (not through `office_create_excel_workbook`, which has
  no per-cell coloring).

All four are pure server-side orchestration over the *existing* `navis_*` bridge tools
(`navis_get_clash_results`, `navis_set_clash_status`, `navis_edit_clash_results`,
`navis_update_clash_test`, `navis_get_item_properties`) — no new Navisworks plugin C# was needed for
the orchestration itself. One upstream plugin change *was* needed: `navis_get_clash_results`
previously returned only `{id, name, status, distance, description}` per result — none of the four
tools above work without knowing *which two items* clashed or *where* — so `ResultJson` in
`NavisCommandExecutor.cs` now also returns `assignedTo`, `approvedBy`, `item1`/`item2` (each with
`displayId`/`class`/`revitCategory`/`sourceModel`), and a `location {x,y,z}` center point (from
Clash Detective's `ViewBounds`, falling back to the clash's `BoundingBox`, then the two items'
combined box). Built clean for Navisworks 2023/2026/2027 (the `AssignedTo`/`ApprovedBy` read-back
needed the same `NAVIS_ASSIGNEE` conditional as the existing write side in `NavisCompat.cs`) but not
yet exercised against a live clash-heavy model — treat it with the same caution as anything else in
this file flagged `// VERIFY:` in spirit, even where the comment itself isn't literally present.

Two Clashtrix features were deliberately **not** built:
- **"Annotate Pro"** is a continuous mouse-hover property readout inside the Navisworks viewport — an
  MCP tool call is request/response, so there's no way to replicate a hover-driven live UI. The real
  equivalent that already existed before this: `navis_get_item_properties` (query, not hover).
- **"Test Sets Builder"** (CSV → bulk selection sets + clash tests, combining multiple categories
  into one set) needs `navis_create_search_set` to support OR'd conditions; today it only supports
  AND. Flagged as follow-up work rather than shipped half-right.

## Testing & CI (`server/scripts/{smoke-test,mock-bridge,integration-test}.cjs`, `.github/workflows/ci.yml`)

Every verification throughout this project's development, until now, was either a build-only
check (does it compile) or a live call against a real server that confirms a tool fails gracefully
when nothing is listening — neither actually proves a real request/response round trip over the
wire protocol works. Three scripts close that gap, and a GitHub Actions workflow runs them (plus
every build this whole document already describes doing by hand) on every push/PR:

- **`smoke-test.cjs`** — starts the real built server over stdio, does the MCP handshake, lists
  every tool, and checks for duplicate names / missing descriptions / missing schemas. The same
  check that's been run by hand all through development, now committed and automatable.
- **`mock-bridge.cjs`** — a generic fake engine endpoint speaking either real wire protocol
  (length-prefixed TCP JSON-RPC, or plain HTTP `GET /health` + `POST /tools/:name`), returning
  canned responses from a JSON fixture file (`fixtures/revit.json`, `fixtures/tekla.json`) instead
  of a real add-in/COM/script. Not a mock for all 23 engines — a reusable framework demonstrated on
  one TCP example (Revit) and one HTTP example (Tekla); extending it to another engine is "add a
  fixture file, start another instance."
- **`integration-test.cjs`** — starts both mocks, starts the real MCP server pointed at them
  (Tekla via `BIMAZIM_TEKLA_PORT`; Revit via a temporary handshake file, since `TcpEngineClient`
  resolves its port from that file first and only falls back to a hardcoded port if none exists —
  an env var alone can't redirect it, see the comment in the script), and asserts specific response
  fields from real tool calls (`revit_get_project_info`, `tekla_get_model_info`) match the fixture
  data. Uses non-default ports (18082/18092) and restores whatever handshake file was already
  there on exit — running this on a dev machine with the real Revit plugin or Tekla bridge actually
  running (which happened the first time this was tested) doesn't collide with or clobber it.
- **`.github/workflows/ci.yml`** — runs on every push/PR to `main`: the TypeScript build, both new
  test scripts, the website catalog regenerate-and-diff (catches a forgotten
  `generate-tools-catalog.cjs` re-run), the Unreal server's own test suite, every `.NET` bridge
  that builds without its target product installed (Revit, Navisworks, AutoCAD, CSI, Robot, ETAP,
  AGi32, Bentley HAMMER — **not** Tekla, which needs real Tekla DLLs just to compile, a known,
  documented gap, not an oversight), and byte-compiling every Python bridge. Runs on
  `windows-latest` (most of the .NET projects target Windows-only APIs) with `shell: bash`
  explicitly set for every step, since windows-latest's default shell is PowerShell, which doesn't
  glob-expand `*.py` the way this project's local testing (always done in git-bash) does — a real
  bug caught while writing the workflow, not a hypothetical one.

## 3D preview / AR / VR

- **Website**: a `<model-viewer>` element (Google's web component) sits in the hero
  (`#hero-3d-model`) as a live, auto-rotating 3D preview — drag to orbit, no app install. There is
  no dedicated AR/VR section or Enter-VR button on the website anymore (removed on request); the
  standalone Three.js headset-VR scene that used to back that button (`website/arvr.js`) was
  removed along with it. `<model-viewer>`'s own AR mode (handheld AR via WebXR/Scene Viewer) was
  also part of that removed section, not the hero preview, which only orbits.
- **Tool side** still has real AR/VR-relevant capability in two engines' public APIs — faking the
  rest would mean inventing exporters that don't exist:
  - **Unreal Engine** has genuine native VR: `play_in_vr` starts Play-in-Editor with
    `vr.bEnableStereo 1` set, so a connected headset drops straight into the live scene. The exact
    Python property for the editor's own "VR Preview" menu entry isn't documented, so the tool
    tries a plausible one defensively and relies on the console variable either way — flagged
    `VERIFY:` in `unreal/server/src/index.js`.
  - **3ds Max** has a real built-in glTF exporter (since 2022). The existing `max_export_scene`
    tool already supports it with no code change — `rt.exportFile` picks the exporter from the
    path's extension — so a `.glb` written by that tool drops straight into a `<model-viewer>`
    like the one in the website's hero, or any other WebXR/AR app.
  - **Revit, Navisworks, AutoCAD, SketchUp** have no glTF/USDZ exporter in their public APIs.
    Their existing export tools (FBX/OBJ/DWG/etc.) still work; getting from there to AR/VR needs an
    external conversion step (e.g. Blender) that isn't automated here.

**The sample model** (`website/assets/sample-building.glb`) is hand-built by a small script (not
committed — it was a one-off generator), writing a valid glTF-Binary container directly with
Python's `struct`/`json` stdlib modules (no `pygltflib`/`trimesh`/`numpy` — none were available to
install in the environment this was built in). It's a 10-floor glazed tower massing study — a
concrete podium, alternating slab/glazing bands, a core shaft, and a rooftop plant box, three
materials in BIM-AZIM's own brand colors — standing in for a real exported BIM model, not a
placeholder asset pulled from somewhere else. (Refreshed from an earlier, simpler four-floor box;
the generator script still isn't committed to the repo.)

## Roadmap ideas

- **BIM AI Robot** — a multi-agent orchestration layer on top of this entire tool registry (seven
  role profiles, free navigation, tiered autonomy). Fully scoped in `docs/AI_BIM_ROBOT_PLAN.md` and
  teased on the website (`#ai-robot`); no orchestrator code exists yet — see that doc for the
  phased build-out.
- **Builders Work Automation** — detects real MEP penetrations through architectural walls/slabs
  (solid intersection, not bounding-box), calculates opening geometry, and creates the openings,
  with preview/approval and duplicate-prevention tracking. Fully scoped in
  `docs/BUILDERS_WORK_PLAN.md`, including the one fact that drives the whole plan: no solid-solid
  Boolean intersection code exists anywhere in this plugin today. Phase 1 (MEP scanner,
  `revit_scan_mep_penetration_candidates`) is built and compiles clean; everything past it —
  the actual intersection engine, opening calculator/generator, tracking, dashboard, AI layer — is
  still just the plan.
- **Source the real Navisworks dashboard config contract** from a newer BIM-Bot release, once
  available, to un-stub the 7 dashboard tools.
- **Verify the Tekla bridge, Unreal C++ plugin, AutoCAD plugin, SketchUp extension, 3ds Max
  script, CSI bridge, and Robot bridge on real installs** — the single biggest confidence gap in
  the project. Everything else here has been built-and-run-verified; these seven have only been
  built against documentation (or, for AutoCAD, compiled against the real API but never run inside
  AutoCAD itself). The CSI and Robot bridges carry an extra risk worth calling out: the `ref`-array
  out-parameters used throughout CSI's `Results.*` methods (joint displacements, frame forces, base
  reactions) have not been confirmed to bind correctly through C#'s `dynamic` COM binder — if they
  don't, the fix is switching just those calls to early-bound interop against the real CSiOAPI
  assembly rather than forcing them through `dynamic`.
- **Extend the AutoCAD plugin to older version bands** (net48, pre-2025) the way the Revit plugin
  covers 2020-2027 — only one band (2026) is covered so far.
- **Source the real ReCap SDK** (Autodesk Developer Network, not on NuGet) to go beyond
  `recap_list_point_clouds`'s generic-entity view into actual scan/point-count data.
- **Verify `play_in_vr`'s exact editor property** against a real Unreal Engine Python console —
  see the `VERIFY:` comment in `unreal/server/src/index.js`.
- **A real glTF/USDZ export path for Revit, Navisworks, AutoCAD, and SketchUp** would let the
  website's AR/VR viewer work from an actual exported model instead of only the sample — none of
  their public APIs expose one directly today.
- **Trimble Connect integration**: `tekla_push_to_trimble_connect` is already defined as a tool but
  stubbed — wiring it up needs the separate Trimble Connect REST API, not the Tekla Open API.
- **DeepSeek Harness**: its MCP config format is new and not fully documented publicly yet: revisit
  `ensureDeepseekHarnessConfig` in `configure-bimazim.cjs` once its schema stabilizes.
