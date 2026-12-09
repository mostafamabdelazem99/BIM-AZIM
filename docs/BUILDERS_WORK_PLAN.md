# BIM-AZIM Builders Work Automation — Technical Implementation Plan

Status: **Phase 1 (repository inspection + implementation plan) done. Phase 1 of the resequenced build (§5) — the MEP scanner — is also done and built clean: `revit_scan_mep_penetration_candidates` (`server/src/tools/revit-builders-work.ts`, `plugins/Revit/BimAzimPlugin/Core/CommandExecutor.BuildersWork.cs`). Not yet live-tested against an open Revit session — the add-in wasn't connected when this landed; verify against a real model with linked MEP before trusting the numbers it returns. Phases 2+ (the actual solid-intersection engine, opening calculator/generator, tracking, dashboard, AI layer) are still just this plan — no code.**

This plan is grounded in a direct, read-only audit of `plugins/Revit/BimAzimPlugin/` and `server/src/tools/revit*.ts` (file:line citations throughout) — not an assumption about what a Revit plugin "usually" has. Several of the spec's phases turn out to need real new engineering, not configuration of existing tools; this plan says exactly which ones and why.

---

## 1. What already exists (the honest starting point)

| Capability the spec needs | What's actually there today | File:line |
|---|---|---|
| Discover linked models | `revit_get_linked_models` lists `RevitLinkType` id/name only — no geometry | `Core/CommandExecutor.cs:1289` |
| Linked-model coordinate transform | **Real and reusable**: `CopyFromLinked` calls `targetLink.GetTotalTransform()` and feeds it to `ElementTransformUtils.CopyElements` | `Core/CommandExecutor.cs:4422` |
| Cross-link spatial query | `FindCrossLinkSpatialContainment` — but it's a **point-in-room test** (`Room.IsPointInRoom`) on one representative point per element, not a bounding-box check, and nowhere near solid intersection | `Core/CommandExecutor.Federated.cs:293,322,332` |
| Clash/overlap detection | `ClashTriageEngine` — **axis-aligned bounding-box (AABB) overlap only** (`CheckAABBIntersection`), with a tolerance expansion | `Core/ClashTriageEngine.cs:46-61,181,225` |
| Void geometry | `CreateFamilyExtrusion` already accepts `isSolid:false` and calls `NewExtrusion(false, ...)` — void extrusions are mechanically possible | `Core/CommandExecutor.Utility.cs:281,318` |
| Host-aware family placement | `CreatePointBasedElement` accepts `hostElementId` and uses the level+host `NewFamilyInstance` overload | `Core/CommandExecutor.cs:2677,2690,2716` |
| MEP element read | `DuctSizing` lists duct/pipe elements but returns only `id`/`name`/a size **string** (`RBS_CALCULATED_SIZE`), capped at 50, no location curve, no level, no cable trays/conduits at all | `Core/CommandExecutor.Mep.cs:140,146,149` |
| Transaction convention | Consistent `using (var tx = new Transaction(doc,"name")) { tx.Start(); try {...; tx.Commit();} catch { RollBack(); throw; } }`, repeated inline per method (no shared helper) | `Core/CommandExecutor.cs:4392-4454, 2679-2729` |
| "Computed geometry → new element" precedent | `CreateFloor`/`CreateCeiling` take a JSON point array, build a `CurveLoop`, call a creation API — the right template for "take calculated geometry, make a real element" | `Core/CommandExecutor.cs:2773,2803,2812` |

## 2. What genuinely does not exist (confirmed via full-tree grep, not inferred)

This is the part worth being completely honest about, since it directly determines effort and risk:

1. **No solid Boolean intersection anywhere.** Grepped the entire plugin tree for `BooleanOperationsUtils`, `GeometryElement`, `GetGeometryObjectFromReference`, `.Intersect(` — zero real hits. Every existing "clash" or "containment" check in this codebase is AABB or point-in-room. The spec's Phase 5 ("accurate 3D solid intersection detection, not only bounding-box comparisons") is **100% new engineering**, not a configuration change.
2. **No wall/floor opening mechanism with precedent.** No `NewOpening` API usage found anywhere. No face-hosted/`Reference`-based `NewFamilyInstance` overload in use (only the level+host overload, used for things like doors). The void-extrusion mechanism that exists was only ever exercised for generic solids — it has never been wired to a proper "Opening on Wall/Face Hosted" family template, category, or the "Cut with Voids When Loaded" parameter that makes a void family actually cut its host.
3. **No real MEP element scanner.** Nothing in the codebase lists pipes/ducts/cable trays/conduits with numeric diameter/width/height, a location curve, and a level. `DuctSizing`'s size field is a display string, not usable geometry.
4. **No duplicate-prevention/tracking store.** Nothing persists "this opening was already generated from this MEP element" across repeated scans.

Everything else in the 12-phase spec (dashboard, Excel export, AI assistant commentary) is realistic to build on top of patterns BIM-AZIM already has elsewhere (Office export tools, `bimazim_diagnose`-style summaries) — the four items above are the actual technical core of this project, and they're the part with zero existing shortcuts.

## 3. One correction to the spec, based on what Revit's API actually offers

The spec assumes openings are created via "native Revit opening elements **or** configurable Generic Model families" without picking one. The audit changes the recommendation here:

- **Rectangular openings through a `Wall`**: Revit has a first-class API for exactly this — `Document.Create.NewOpening(Wall, XYZ start, XYZ end)` — a true `Opening` element, no family to load, no "cut with voids" configuration, no face-hosting complexity. **This should be the Phase-1 mechanism for rectangular duct penetrations through walls.**
- **Arbitrary-boundary openings through a `Floor`/`RoofBase`**: `Document.Create.NewOpening(Floor, CurveArray boundary, bool isCuttingHoriz)` — also a first-class API, also no family needed, and its `CurveArray` can include arcs, so **this is also the right mechanism for circular pipe openings through floors.**
- **Circular openings through a `Wall`**: `NewOpening(Wall, start, end)` is rectangular-only — Revit's wall-opening API has no circular equivalent. This is the one case that genuinely needs a void family (circular profile, wall-hosted, "Cut with Voids When Loaded" on, placed via the face-hosted `NewFamilyInstance(Reference, ...)` overload the audit found is **not currently used anywhere** in this plugin).

Net effect: this cuts real scope. Two of the three MVP opening types (rectangular-through-wall, any-shape-through-floor) use a native API with no family-loading, no new family template, no "cut with voids" configuration risk — only round-pipe-through-wall needs the harder void-family path. **Recommendation: sequence the MVP so native-`Opening` cases ship first, and the void-family case (round pipe through wall) is its own explicitly scoped follow-up**, not bundled into the same risk bucket as everything else.

## 4. Proposed modules (new C# files, following the existing `CommandExecutor.*.cs` per-concern split)

| File | Responsibility |
|---|---|
| `Core/CommandExecutor.BuildersWork.Scanner.cs` | Real MEP element scanner: pipes/ducts/cable trays/conduits with numeric size, `LocationCurve`, level, host link — the thing confirmed absent in §2.3 |
| `Core/CommandExecutor.BuildersWork.Geometry.cs` | Solid extraction (`Element.get_Geometry()` → `Solid`) + `BooleanOperationsUtils.ExecuteBooleanOperation(..., Intersect)` against host wall/floor solids, using the link transform pattern already proven in `CopyFromLinked` (§1) |
| `Core/CommandExecutor.BuildersWork.Calculator.cs` | Pure geometry math (no Revit API calls): penetration point/direction → opening rectangle/circle dimensions from element size + configurable clearance table |
| `Core/CommandExecutor.BuildersWork.Generator.cs` | `NewOpening` calls for wall-rectangular and floor-arbitrary cases; a scoped round-pipe-through-wall void family for the one case native API doesn't cover |
| `Core/CommandExecutor.BuildersWork.Tracking.cs` | Opening ↔ source-MEP-element ↔ host-element persistent linkage (extended-storage `Schema` on the created `Opening`/family instance — the standard Revit pattern for "remember which element made this"), new-vs-existing-vs-modified-vs-outdated diffing on rescan |

New server-side tools (`server/src/tools/revit-builders-work.ts`), one per module boundary — matching the project's existing one-tool-per-capability convention rather than one mega-tool:
`revit_scan_mep_penetrations`, `revit_calculate_openings`, `revit_create_builders_work_openings` (with a `dryRun` default, per this project's established convention for destructive writes), `revit_list_builders_work_openings` (the tracking/sync read), `revit_builders_work_report` (hands off to the already-real `office_create_excel_workbook`).

## 5. Revised phasing (vs. the spec's 12 phases — same destinations, sequenced by what's genuinely new vs. reusable)

| Phase | Scope | Why this order |
|---|---|---|
| **1** | MEP scanner (pipes + ducts only, one host model, no links yet) — numeric size, curve, level | Nothing downstream works without real geometry data; zero existing code to build on, do it first and validate it alone |
| **2** | Linked-model solid intersection — reuse `CopyFromLinked`'s transform pattern, add real `Solid`/Boolean intersection (the single biggest net-new risk in this whole project) | This is where "clash detection" becomes "verified penetration," the spec's core distinction |
| **3** | Opening calculator (pure math, fully unit-testable without Revit open) + native `NewOpening` generator for rectangular-wall and any-floor cases | Lowest-risk creation path (§3) — ships real openings before the harder void-family case |
| **4** | Preview/approval step (list proposed openings, user approves/rejects/adjusts before `NewOpening` is called) | Matches this project's dry-run convention; also the natural point to add the audit-log entry per opening |
| **5** | Round-pipe-through-wall void family (the one case needing a new family template + face-hosted placement — scoped and estimated separately per §3) | Isolated so a delay here doesn't block the rectangular/floor cases already shipping |
| **6** | Cable trays + conduits added to the scanner | Same scanner module, just more categories once the pipeline is proven |
| **7** | Tracking/sync (new/existing/modified/outdated/duplicate detection via extended storage) | Needs real openings to exist first (phases 3-5) before there's anything to track |
| **8** | Dashboard + Excel reporting | Reuses `office_create_excel_workbook` (already real) — thin layer once tracking data exists |
| **9** | AI assistant commentary (explain/recommend) | Last, same reasoning as this project's BIM AI Robot plan: reasoning layer on top of real data, not a replacement for it |

This is phase-for-phase compatible with the spec's own roadmap table, just resequenced so each phase only depends on genuinely-finished prior work rather than running several "Critical" phases in parallel against code that doesn't exist yet.

## 6. Honest risk flags (this project's established convention — label confidence, don't hide gaps)

- **Solid-solid Boolean intersection (Phase 2) is the one item in this whole plan with no prior art anywhere in BIM-AZIM** — every other engine integration in this repo that touches "intersection" (Tekla's bounding-box check, this plugin's own `ClashTriageEngine`) is AABB-only. This is new engineering, not adaptation of an existing pattern, and should be estimated and reviewed as such rather than assumed quick.
- **Linked-model geometry performance**: transforming and Boolean-intersecting solids from every MEP element in every link against every host wall/floor is the kind of operation that gets slow fast on a real project (the spec's own Phase 12 flags this) — Phase 2's design needs a bounding-box pre-filter (reusing `ClashTriageEngine`'s existing AABB code as the first-pass filter) before any Boolean op runs, not Boolean-testing everything.
- **Round-pipe-through-wall void family (Phase 5)** needs a family template this repo doesn't have yet (a wall-hosted, "Cut with Voids When Loaded" circular void) and the face-hosted `NewFamilyInstance(Reference, ...)` placement overload, confirmed unused anywhere in this plugin today — budget this as genuinely new, not "like the existing family tools."
- **Revit API threading**: every new method must run on Revit's API thread the way the existing `NavisMainThread`-equivalent pattern does on the Navisworks side — the audit didn't re-verify the Revit plugin's own thread-marshaling helper in this pass; confirm it before Phase 1 lands actual Revit API calls.

## 7. What I need from you to start Phase 1 coding

Per the spec's own development strategy (§13, "Phase 1 – MVP: Pipes and Ducts... Preview and manual approval... Automatic Revit opening creation"), the first concrete coding step is the MEP scanner (§5 Phase 1) — it's pure read, no transactions, and provable against a real open Revit session the same way `bimazim_diagnose`/`revit_get_project_info` were verified earlier in this conversation. Say go and I'll start there.
