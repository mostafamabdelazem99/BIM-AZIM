# BIM-AZIM

**Live site: [mostafamabdelazem99.github.io/BIM-AZIM](https://mostafamabdelazem99.github.io/BIM-AZIM/)**

AI-powered automation for **Autodesk Revit**, **Navisworks Manage**, **Tekla Structures**,
**Unreal Engine**, **AutoCAD**, **SketchUp**, **3ds Max**, **SAP2000**, **ETABS**, **SAFE**,
**Robot Structural Analysis**, **ETAP**, **EPANET**, **IES VE**, **ArchiCAD**, **Vectorworks**,
**AGi32**, **Bentley HAMMER**, **Autodesk Construction Cloud**, **Trimble Connect**, **Procore**,
**Speckle**, **Primavera P6**, **ReCap** (via AutoCAD), and **Microsoft Office** (Word/Excel/
PowerPoint) — 572 MCP tools spanning architecture, structural, HVAC, plumbing, electrical,
low-current, project scheduling, and BIM coordination, driven from Claude, ChatGPT, Gemini,
Cursor, or any MCP-compatible client.

Revit and Navisworks support is ported and rebranded from the open-source
[BIM-Bot](https://github.com/HassanElmathary/BIM-Bot) (MIT licensed) — real, building add-ins, not
stubs. Everything else is BIM-AZIM's own addition, each wired the way that program's own
extensibility model actually works: Tekla/CSI/Robot/ETAP/AGi32/Bentley HAMMER run as external
services (Tekla via real Tekla DLLs; CSI, Robot, ETAP, and AGi32 via late-bound COM — no local
install needed to build; Bentley HAMMER ships as an honest skeleton pending the real OpenFlows
SDK); ArchiCAD hosts its own JSON command interface directly; the AutoCAD plugin runs as an
in-process add-in (now with AutoCAD Electrical-aware tools too); SketchUp, 3ds Max, IES VE, and
Vectorworks get native script-based extensions (Ruby, Python/`pymxs`, and embedded Python
consoles) speaking the same wire protocol; EPANET is driven through its own open-source C Toolkit
via `ctypes` — see `docs/ARCHITECTURE.md` for the full breakdown and honesty notes per bridge.
**ReCap** has no plugin system of its own, so its point-cloud data is reached through the AutoCAD
bridge. **Unreal Engine** is a separate, standalone MCP server for real-time visualization.

MIT licensed — see [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE) for third-party attribution.

```
AI Client (Claude / ChatGPT / Gemini / Cursor / VS Code / ...)
        │  MCP protocol (stdio / JSON-RPC)
        ▼
BIM-AZIM MCP Server   (Node.js / TypeScript, server/)
        │  TCP JSON-RPC, one port per engine
        ├──────────────┬──────────────┐        BIM-AZIM-Unreal MCP Server
        ▼              ▼              ▼        (separate process, unreal/server/)
   Revit Plugin   Navisworks Plugin   Tekla Bridge         │  HTTP
   (.NET, in-process   (.NET, in-process   (.NET, OUT-of-process        ▼
    add-in, :8082)      add-in, :8093)      — Tekla Open API      Unreal Editor
                                             remote conn., :8092)  (Remote Control API
                                                                    + BimAzimMCPBridge
                                                                    plugin, :30012)
```

## Install

```powershell
irm https://raw.githubusercontent.com/mostafamabdelazem99/BIM-AZIM/main/install.ps1 | iex
```

Or download `BIM-AZIM-Setup.exe` from [the latest release](https://github.com/mostafamabdelazem99/BIM-AZIM/releases/latest).
Detects installed Revit/Navisworks/Tekla/AutoCAD/SketchUp/3ds Max/SAP2000/ETABS/SAFE/Robot/ETAP/
AGi32 versions, builds and deploys what it finds, and registers BIM-AZIM with every MCP client on
your machine. See [`install.ps1`](install.ps1) for exactly what it does and doesn't touch.

## Repo layout

| Path | What it is |
|---|---|
| [`website/`](website/index.html) | Public landing page — animated overview, interactive chat simulation, and a live rotating 3D model preview |
| [`server/`](server/README.md) | TypeScript MCP server — 500 tool definitions across every engine below plus Office, including 2 cross-engine bridge tools (Revit ↔ structural analysis) |
| [`unreal/server/`](unreal/README.md) | Separate standalone MCP server for the Unreal Engine bridge |
| [`plugins/Revit/`](plugins/Revit/README.md) | Real Revit add-in (ported from BIM-Bot), builds clean 2020-2027 |
| [`plugins/Navisworks/`](plugins/Navisworks/README.md) | Real Navisworks Manage add-in (ported from BIM-Bot), builds clean 2020-2027 |
| [`plugins/Tekla/`](plugins/Tekla/README.md) | .NET bridge service for Tekla Structures, built on Tekla Open API |
| [`plugins/Unreal/`](plugins/Unreal/README.md) | C++ Unreal Editor plugin (unverified — no local Unreal Engine available) |
| [`plugins/AutoCAD/`](plugins/AutoCAD/README.md) | Real AutoCAD add-in, builds clean against the `AutoCAD.NET` NuGet package (2026 band), now with AutoCAD Electrical-aware tools |
| [`plugins/SketchUp/`](plugins/SketchUp/README.md) | Ruby SketchUp extension — unverified, no SketchUp/Ruby available to run it against here |
| [`plugins/3dsMax/`](plugins/3dsMax/README.md) | Python (`pymxs`) 3ds Max startup script — unverified, no 3ds Max available to run it against here |
| [`plugins/CSI/`](plugins/CSI/README.md) | One .NET bridge for SAP2000/ETABS/SAFE, late-bound COM against CSI's shared OAPI, builds with no CSI product installed |
| [`plugins/Robot/`](plugins/Robot/README.md) | .NET bridge for Autodesk Robot Structural Analysis, late-bound COM against RobotOM |
| [`plugins/EPANET/`](plugins/EPANET/README.md) | Python `ctypes` bridge over the open-source EPANET Toolkit (plumbing) — the most solid bridge of the MEP batch |
| [`plugins/ArchiCAD/`](plugins/ArchiCAD/README.md) | No separate bridge — talks straight to ArchiCAD's own built-in JSON command interface (architecture) |
| [`plugins/ETAP/`](plugins/ETAP/README.md) | .NET late-bound COM bridge (electrical/low-current) — lowest-confidence bridge in the repo, see its README |
| [`plugins/IESVE/`](plugins/IESVE/README.md) | Python script run inside IES VE's own console (HVAC) — manual blocking service, unverified |
| [`plugins/Vectorworks/`](plugins/Vectorworks/README.md) | Python script run inside Vectorworks' Script palette (architecture) — manual blocking service, unverified |
| [`plugins/AGi32/`](plugins/AGi32/README.md) | .NET late-bound COM bridge (lighting/low-current) — unverified, same confidence class as ETAP |
| [`plugins/BentleyHammer/`](plugins/BentleyHammer/README.md) | Documented skeleton only (plumbing) — needs the real Bentley OpenFlows SDK to become a real integration |
| [`plugins/ACC/`](plugins/ACC/README.md) | No local bridge — talks straight to Autodesk Construction Cloud/BIM 360's public REST API (BIM coordination: issues, documents, projects) |
| [`plugins/TrimbleConnect/`](plugins/TrimbleConnect/README.md) | No local bridge — Trimble Connect's public REST API (ToDos, folders) |
| [`plugins/Procore/`](plugins/Procore/README.md) | No local bridge — Procore's public REST API (RFIs, punch items) |
| [`plugins/Speckle/`](plugins/Speckle/README.md) | No local bridge — a Speckle server's public GraphQL API (stream/commit browsing; no object send/receive yet) |
| [`install.ps1`](install.ps1) | One-command installer: detects, builds, deploys, and registers everything above |
| [`.github/workflows/ci.yml`](.github/workflows/ci.yml) | Runs the TS build, smoke test, mock-bridge integration test, every buildable .NET bridge, and all Python byte-compiles on every push/PR |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Full architecture write-up, including why each engine is wired differently and why ReCap has no plugin of its own |
| [`docs/TEKLA_INTEGRATION.md`](docs/TEKLA_INTEGRATION.md) | Tool-by-tool reference for the Tekla bridge |
| [`docs/LICENSING.md`](docs/LICENSING.md) | How "Request a License" and the "BIM-AZIM Access" status dialog work (Revit/Navisworks/AutoCAD/SketchUp/3ds Max) |

## Status

Real, verified, building code — not a scaffold. Revit (2024/2026 bands), Navisworks
(2020/2024/2027), and AutoCAD (2026) plugins build with 0 errors; the CSI bridge
(SAP2000/ETABS/SAFE), the Robot bridge, the ETAP bridge, and the AGi32 bridge all build with 0
errors via late-bound COM, with none of those products installed in this environment; the EPANET
bridge and the IES VE/Vectorworks scripts byte-compile clean; the server starts clean with all 504
tools registered under unique names (plus Unreal's own separate ~62-tool server — 567 total across
both, all shown on the website's live Tool Catalog). Every tool was also call-tested live against a
running server (no real engine attached) to confirm clean, graceful error handling rather than
crashes. The four `office_*` tools generate real `.docx`/`.xlsx`/`.pptx` files directly (no
Microsoft Office installation required) and were verified end-to-end against the actual
`docx`/`exceljs`/`pptxgenjs` libraries. [`.github/workflows/ci.yml`](.github/workflows/ci.yml) now
runs all of the above automatically on every push/PR, including a real request/response round trip
through the actual TCP JSON-RPC and HTTP wire protocols against mock Revit/Tekla bridges
(`server/scripts/integration-test.cjs`) — the first genuine end-to-end check in the project, not
just "does it compile" or "does it fail gracefully with nothing listening." Gaps are flagged
honestly rather than hidden:

- **Tekla bridge, Unreal C++ plugin, SketchUp extension, 3ds Max script, CSI bridge, Robot bridge,
  ETAP bridge, AGi32 bridge, EPANET bridge, ArchiCAD integration, IES VE script, and Vectorworks
  script are all unverified** — their APIs only exist inside real installs that weren't available
  while building this, so the code is correct to the best of available documentation (or, for ETAP/
  AGi32/IES VE/Vectorworks, to the best of general recollection rather than confirmed
  documentation — see each plugin's README for its specific confidence level) but untested live.
  Every uncertain spot is marked `// VERIFY:` in the source. The AutoCAD plugin is a half-step
  better: it compiles clean against the real `AutoCAD.NET` package, just hasn't run inside AutoCAD
  itself. **Bentley HAMMER is the one exception that isn't even a guess** — it ships as an honest,
  reachable skeleton whose single tool always returns "not implemented," because I don't have
  confident-enough knowledge of Bentley's OpenFlows SDK to write plausible calls without
  fabricating an API.
- **Two cross-engine bridge tools** (`bimazim_sync_revit_to_structural`,
  `bimazim_pull_structural_results_to_revit`) orchestrate Revit and a structural-analysis engine
  (SAP2000/ETABS/SAFE/Robot) in one call — push Structural Framing/Columns geometry out for
  analysis, pull axial-force results back as Revit parameters. Unit conversion is a manual
  multiplier, not auto-detected, and section/material names aren't translated — see
  `docs/ARCHITECTURE.md`'s "Cross-engine bridge tools" section before relying on this.
- **Autodesk Construction Cloud needs no local plugin at all** — it's a cloud API, reached directly
  via Autodesk Platform Services' public REST API, the highest-confidence integration in this repo
  after EPANET. It does need a user-supplied `BIMAZIM_ACC_TOKEN` (a real APS access token you
  obtain yourself — this project deliberately doesn't implement an OAuth consent flow for you, see
  `plugins/ACC/README.md`), and only Data Management + Issues are wired up so far, not full ACC.
- **Trimble Connect, Procore, and Speckle are the same no-local-plugin cloud shape as ACC**, each
  with its own token env var — see `plugins/TrimbleConnect`, `plugins/Procore`, `plugins/Speckle`.
  Confidence is lower than ACC's for all three (less certain field/endpoint names); Speckle's is
  the lowest of any integration in this project (GraphQL schema fields, not COM or REST paths).
  `trimble_push_model_version` is an honest non-implementation rather than a guess, and Speckle
  only covers stream/commit browsing, not genuine object send/receive.
- **Audit logging, `dryRun`, and `bimazim_diagnose`** make the other ~505 tools safer to operate
  without adding engine coverage: every tool call is appended to a local `audit.log`; the
  highest-risk writes (cross-engine structural sync, ACC/Procore/Speckle creates) accept
  `dryRun: true`; `bimazim_diagnose` turns 19+ separate connection errors into one punch list with
  a concrete next step per unreachable engine. See `docs/ARCHITECTURE.md`'s "Reliability tools"
  section.
- **Four new Navisworks clash-coordination tools** (`navis_group_clashes`,
  `navis_bulk_update_clash_tests`, `navis_auto_update_clashes`, `navis_clash_matrix`) — modeled on
  [Clashtrix](https://clashtrix.com), a commercial Navisworks add-in, after a feature-parity study.
  Pure orchestration over existing `navis_*` tools, plus an upstream enrichment to
  `navis_get_clash_results` (now returns the two clashing items and a location point, not just
  status/distance). See `docs/ARCHITECTURE.md`'s "Clash-coordination workflow tools" section for
  what was and wasn't ported, and why.
- **Builders Work Automation — Phase 1 (MEP scanner) shipped, rest is a plan.** A new Revit tool,
  `revit_scan_mep_penetration_candidates`, reads real pipe/duct geometry (shape, diameter/width/
  height in mm, start/end point, level) across the host model and loaded links. The harder part —
  detecting which of those actually penetrate a wall/slab (real 3D solid intersection, which this
  plugin has never had — every existing "clash" check here is bounding-box only), calculating and
  creating the opening, and tracking it across rescans — is scoped in `docs/BUILDERS_WORK_PLAN.md`
  but not yet built.
- **Primavera P6 is a file bridge, not a live connection** — P6 Professional has no automation API
  at all, so `primavera.ts` parses the `.xer` file format P6 exports instead (real, documented,
  stable for over a decade; verified against a hand-built sample file). `bimazim_sync_schedule_to_
  timeliner` is the cross-engine part: it pushes P6 activities into Navisworks TimeLiner using the
  TimeLiner tools that already worked. One-directional (P6 → Navisworks); P6 EPPM's REST API and
  writing a `.xer` back out are flagged as real follow-up, not silently skipped. See
  `docs/ARCHITECTURE.md`'s "Primavera P6" section.
- **ReCap has no plugin/scripting surface of its own** — "integrating" with it means reading
  point-cloud data through the AutoCAD bridge instead (`recap_list_point_clouds`), since that's the
  only way its SDK is actually meant to be used. See `docs/ARCHITECTURE.md`.
- **Navisworks' Power BI dashboard feature is stubbed** — the JSON config contract it needs isn't
  present anywhere in BIM-Bot's own published source, so those 7 tools reach a plugin that cleanly
  replies "unknown command" rather than crashing.
- **`pptxgenjs`'s transitive `image-size` dependency carries a high-severity DoS advisory**
  ([GHSA-5p2g-fcmc-qvqq](https://github.com/advisories/GHSA-5p2g-fcmc-qvqq)) with no non-breaking
  fix — even `pptxgenjs`'s own latest release still pins `image-size@^1.2.1`. Not force-upgraded
  (same policy as the `zod` advisory tracked in `docs/ARCHITECTURE.md`): the current
  `office_create_powerpoint` tool never parses image files, so this code path isn't exercised
  today.

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the full picture.
