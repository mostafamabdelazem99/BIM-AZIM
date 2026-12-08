# BIM AI Robot — Vision & Development Plan

Status: **planning document, Phase 0 (audit) complete.** This is a living plan — update it as phases land, don't let it drift from reality the way a roadmap document can.

This plan is additive to [ARCHITECTURE.md](ARCHITECTURE.md): BIM-AZIM is the engine layer (562 tools, 22 engines). The BIM AI Robot is a new layer *on top of* that engine layer — a multi-agent reasoning system that decides which of the existing tools to call, in what order, and why. It does not replace or duplicate engine integrations; it orchestrates them.

---

## 1. Vision & objectives

**Vision:** a single AI teammate that can be handed a real coordination problem in plain language — "check if the new HVAC routing clashes with structure on levels 3-5 and propose fixes," "audit this federated model for ISO 19650 naming before the Friday submission," "push today's RFIs from Procore into Revit as placeholders" — and carry it out by navigating the live, connected models itself: looking, measuring, cross-referencing, and only then acting, with the same judgment a senior coordinator would apply.

**Objectives, in priority order:**
1. **Trustworthy before autonomous.** Every multi-step action must be inspectable (audit log) and interruptible (dry-run) before it's allowed to run unattended. Autonomy is earned per task-type, not granted globally.
2. **Reuse, don't duplicate.** The robot is a reasoning/orchestration layer over the existing 562 BIM-AZIM tools. Phase work should almost never require new engine-side tools — it requires better decisions about which existing tools to call.
3. **Role-shaped reasoning, not one generic chatbot.** A structural question should be reasoned about the way a structural engineer would, using the vocabulary and checks that role would use — not a generalist LLM guessing at domain conventions.
4. **Free, read-first navigation.** The robot should be able to look around a model (camera, selection, section, viewpoints) before it ever proposes a change — the way a human opens the model and orbits around the clash before touching anything.
5. **Honest about confidence.** Following this project's existing convention (see ARCHITECTURE.md's "What's real vs. flagged" table), every capability ships labeled real/partial/aspirational. No feature claims completeness it doesn't have.

---

## 2. Roles

Each role is a **system prompt + tool allowlist + domain checklist**, not a separate model or separate codebase. One orchestrator, seven role profiles it can adopt or delegate to.

| Role | Primary lens | Typical tools it reaches for | Escalates to |
|---|---|---|---|
| **BIM Manager** | Project-wide standards, ISO 19650, federation health, deliverable tracking | `revit_audit_iso19650_naming`, `revit_audit_federated_model_health`, `revit_get_federation_summary`, `bimazim_diagnose`, ACC/Procore issue tools | Senior Software Developer (when a check needs a new tool) |
| **BIM Coordinator** | Cross-discipline clash resolution, model linking, handoff | `navis_run_clash_test`, `navis_get_clash_results`, `navis_clash_to_revit`, `revit_find_cross_link_spatial_containment`, `revit_compare_link_levels` | BIM Manager (unresolved standards conflict), discipline specialists (clash root-cause) |
| **BIM Modeler** | Element-level authoring and cleanup inside one model | `revit_create_*`, `revit_modify_parameter`, `revit_purge_unused`, `revit_find_duplicates`, Tekla/AutoCAD/SketchUp equivalents | BIM Coordinator (if a fix affects another discipline's model) |
| **Structural Specialist** | Framing, loads, analysis round-trip | `revit_get_structural_framing_geometry`, `bimazim_sync_revit_to_structural`, `sap2000_*`/`etabs_*`/`safe_*`/`robot_*` analysis tools, `revit_snap_beams_to_columns` | BIM Modeler (geometry fix), BIM Coordinator (clash with other disciplines) |
| **Architectural Specialist** | Spatial planning, envelope, rooms/areas, compliance | `revit_create_room`, `revit_check_room_compliance`, `revit_create_curtain_wall`, `archicad_*` tools | BIM Modeler, BIM Coordinator |
| **MEP Specialist** | Systems routing, sizing, connectivity | `revit_create_duct`/`revit_create_pipe`, `revit_duct_sizing`, `revit_connect_mep_elements`, `revit_get_mep_systems`, `epanet_*`, `etap_*`, `iesve_*` | BIM Coordinator (routing clash), Structural (penetration conflicts) |
| **Senior Software Developer** | The only role that writes/changes BIM-AZIM code itself: new tools, bridge fixes, CI, this plan's own phases | Full repo access (not engine tools) — `server/src`, `plugins/*`, `.github/workflows` | Nobody — this role is the implementation backstop when a task needs a capability that doesn't exist yet |

Role-switching is explicit and logged: the orchestrator records which role produced which tool call, so a transcript reads like a coordination meeting, not a black box.

---

## 3. Free navigation inside connected BIM models

Audit finding: this is **partially real today**, concentrated in Navisworks and Revit, and is the right foundation to build on rather than a gap to fill from scratch.

**Already working (confirmed in `server/src/tools/navisworks.ts` / `revit.ts`):** `navis_set_camera`, `navis_get_camera`, `navis_select_items`, `navis_search_items`, `navis_zoom_to_items`, `navis_section`, `navis_viewpoint_apply` / `navis_viewpoints_list` / `navis_viewpoint_save`, `navis_override_color`, `navis_hide_items`; Revit equivalents `revit_zoom_to_element`, `revit_zoom_to_fit`, `revit_get_current_view_elements`, `revit_create_elevation_views`/`revit_create_section_views`.

**Plan:**
- **Phase 2** wraps these into a role-agnostic `navigate(target, intent)` primitive the orchestrator calls before any destructive action — "look at the thing before you touch it" becomes a structural property of the agent loop, not a convention someone has to remember.
- **Phase 3** adds a *shared navigation context*: when the robot is coordinating across Revit + Navisworks + Tekla simultaneously, it should move all three "cameras" to the same real-world coordinate so a human reviewing the session sees consistent viewpoints across engines. This needs the existing `revit_validate_shared_coordinates` tool as its correctness check.
- **Gap to flag honestly:** AutoCAD, SketchUp, ArchiCAD navigation tools exist but are not yet exercised by any orchestration logic — treat as available-but-untested until a role actually uses them in Phase 2/3.

---

## 4. Intelligent BIM analysis and problem-solving

This is where role reasoning and navigation meet. The pattern for every analysis task:

1. **Scope** — orchestrator identifies which role(s) apply and which models/engines are involved.
2. **Look** — navigate to and inspect the relevant elements (read-only tools only at this stage: `*_get_*`, `*_audit_*`, `navis_get_clash_results`, etc.).
3. **Cross-reference** — pull the same real-world object across engines where relevant (e.g. a clashing beam in Navisworks ↔ its Revit family instance ↔ its structural analysis element) using existing bridge tools (`bimazim_sync_revit_to_structural`, `revit_query_across_links`, `navis_clash_to_revit`).
4. **Diagnose** — role-specific checklist applied to what was found (e.g. Structural Specialist checks against `robot_get_bar_forces`/`etabs_get_base_reactions` before concluding a clash is load-bearing-critical vs. cosmetic).
5. **Propose** — a concrete, enumerated fix list, each one tagged with which write-tool would execute it and a `dryRun: true` preview of its effect.
6. **Act (only on confirmation or pre-approved autonomy tier)** — execute via the same tools, now with `dryRun: false`, fully audit-logged.

No new "analysis" tools are needed for most of this — it's an orchestration pattern over tools that already exist. The gap is step 3 (cross-referencing across engines), which today exists only for Revit↔structural (`bridges.ts`) and Navisworks↔Revit (`navis_clash_to_revit`) — extending it to Tekla and ACC is real Phase 3/4 work.

---

## 5. Revit, Navisworks, ACC, Tekla, and IFC integrations

| Integration | Current state | What the robot needs from it | Phase |
|---|---|---|---|
| **Revit** | Deepest integration: 211 tools, TCP bridge, in-process add-in, AI-chat scaffold present (`GeminiClient.cs`) but unconfigured by default | Primary authoring/analysis surface for Modeler, Structural, Architectural, MEP roles | 1-3 |
| **Navisworks** | 65 tools, TCP bridge, camera/selection/viewpoint/clash tools live; AI-chat tools defined server-side but **not implemented in the plugin** (`NavisCommandExecutor` has no case for them — confirmed in audit) | Primary clash-detection surface for BIM Coordinator | 1-3; wiring real `navis_ai_chat`/`navis_ai_analyze_clashes` is explicit Phase 2 work |
| **ACC / BIM 360** | 8 tools, cloud REST (APS), dry-run on writes | Issue tracking hand-off for BIM Manager/Coordinator (create/update issues from clash or audit results) | 3 |
| **Tekla** | 14 tools, HTTP bridge via COM/OAPI, no stable native IFC export (macro-triggered workaround per audit) | Structural Specialist's steel/precast detailing surface | 3-4; IFC export reliability is a named risk, not assumed solved |
| **IFC** | **No real parser anywhere in the repo today** (confirmed: zero `ifcopenshell`/`xbim`/custom-IFC-reader hits). Current "IFC support" is exclusively: Revit's own native exporter invoked via UI automation, and a Tekla macro hand-off. There is no engine-neutral way to *read* an IFC file today. | A genuine IFC reader (most likely via `ifcopenshell` as a Python bridge process, matching the existing EPANET ctypes-bridge pattern) so the robot can reason about federated models from firms that don't run any of the 22 connected engines | **New engine-neutral capability — Phase 4.** This is new engine-layer work, not robot-layer orchestration, and should be scoped and estimated separately rather than assumed as a given. |

---

## 6. Multi-agent AI architecture

Audit finding: **no orchestration layer exists today** — every MCP tool call is a single synchronous request/response; `bridges.ts` is a fixed two-step pipeline, not a general planner. This is genuinely new code, not a wrapper around something that already works.

**Proposed architecture** (new, lives in `server/src/agents/` — additive, doesn't touch the 562 existing tool definitions):

```
                    ┌─────────────────────┐
   user request --> │   Orchestrator       │  (role selection, task decomposition,
                     │   (agents/orchestrator.ts) │   autonomy-tier gate, audit trail)
                     └──────────┬──────────┘
                                │ delegates to
              ┌─────────────────┼─────────────────┐
              v                 v                 v
      ┌───────────────┐ ┌───────────────┐ ┌───────────────┐
      │ Role profile    │ │ Role profile   │ │ Role profile    │   (system prompt +
      │ (BIM Manager)   │ │ (Structural)   │ │ (MEP) ...      │    tool allowlist +
      └───────┬────────┘ └───────┬────────┘ └───────┬────────┘    domain checklist)
              │                  │                  │
              v                  v                  v
      existing BIM-AZIM MCP tools (server/src/tools/*.ts — unchanged)
```

**Key design decisions:**
- **LLM provider is pluggable, not hardcoded.** The existing `GeminiClient.cs` pattern (provider switch: gemini/deepseek/perplexity/openrouter/ollama) is the right model — the orchestrator should support the same switch server-side, so the robot isn't locked to one vendor and can run fully local (Ollama) for firms that won't send model data off-premises.
- **Tool allowlists are enforced in code, not just in the prompt.** A role's profile is a literal array of permitted tool names; the orchestrator rejects any tool call outside that array before it ever reaches the MCP tool, regardless of what the model decided.
- **Delegation is a first-class event, not a side effect.** When Structural hands off to BIM Coordinator, that's a logged transition with a reason string — this is what makes a multi-agent session auditable after the fact.
- **No shared mutable state between roles beyond the audit trail.** Each role profile gets the current task context fresh; cross-role continuity goes through the orchestrator's task log, not through ambient memory, so role reasoning stays attributable.

---

## 7. Autonomous and controlled execution

This is the one area where real infrastructure already exists and mostly needs *extending*, not building from zero:

- **Audit log** (`server/src/audit-log.ts`) — already records every tool call, redacts secrets, truncates large args. Extend it to also record *which role* and *which orchestrator task* a call belonged to.
- **Dry-run** (`dryRun: boolean` on write tools) — already implemented on ACC/Trimble/Procore/Speckle/bridges/some Revit tools. Extend coverage to every write tool the robot might call autonomously — a write tool with no dry-run mode cannot be part of an autonomous tier.
- **`bimazim_diagnose`** — already a live per-engine health/hint check. The orchestrator should call it before starting any task that touches a given engine, and refuse to proceed (falling back to "tell the user what's unreachable") rather than attempting calls against an engine it hasn't confirmed is live.

**Proposed autonomy tiers** (new):

| Tier | Behavior | Example |
|---|---|---|
| 0 — Read-only | Any `*_get_*`/`*_audit_*`/analysis tool runs without confirmation | "Summarize clashes on level 3" |
| 1 — Propose only | Write tools run with `dryRun: true` only; results shown, nothing committed without explicit user go-ahead | "Fix the naming violations you found" → shows a diff, waits |
| 2 — Scoped autonomy | Specific, user-pre-approved task *types* (e.g. "always auto-renumber on request") run writes directly, still fully audit-logged | Repetitive, low-risk, previously-approved patterns |
| 3 — Unattended | Reserved, not built in early phases. Only for tasks with no tier-1/2 incident history and explicit per-task-type sign-off. | Out of scope until Phase 6+ |

No task starts above Tier 1 by default. Escalating a task-type to Tier 2 is a deliberate configuration change, not an emergent model decision.

---

## 8. Seven-phase development roadmap

| Phase | Name | Scope | Depends on |
|---|---|---|---|
| **0** | Audit & plan | This document; confirm what already exists vs. what's aspirational (done — see audit findings folded into sections 3-5 above) | — |
| **1** | Foundation | `server/src/agents/` scaffold: orchestrator shell, role-profile schema, tool-allowlist enforcement, autonomy-tier gate wired to existing audit log. One working end-to-end role (BIM Manager, read-only Tier 0) as proof of concept against real `bimazim_diagnose` + audit tools. | Phase 0 |
| **2** | Core roles + navigation primitive | Implement all 7 role profiles. Build the `navigate(target, intent)` wrapper over existing Navisworks/Revit view tools. Wire the dormant `navis_ai_chat`/`navis_ai_analyze_clashes` tools into `NavisCommandExecutor` for real (currently unimplemented per audit). | Phase 1 |
| **3** | Cross-engine reasoning | Extend cross-referencing (section 4, step 3) from Revit↔structural-only to include Navisworks and Tekla. Wire ACC issue hand-off from clash/audit results. Dry-run coverage extended to all write tools touched by any role. | Phase 2 |
| **4** | IFC as a real capability | Build an engine-neutral IFC reader (new bridge process, likely Python+ifcopenshell, same pattern as the EPANET bridge) so the robot can reason about non-connected-engine models. This is new infrastructure, scoped and estimated on its own. | Phase 1 (bridge pattern), independent of Phase 2/3 |
| **5** | Autonomy tier 2 | Identify and pilot 2-3 real, low-risk, repetitive task types for scoped autonomy (e.g. naming audits + auto-fix, purge-unused runs). Requires a incident-free track record at Tier 1 first. | Phase 3 |
| **6** | Hardening & CI | Extend the existing CI workflow (`.github/workflows/ci.yml`) with agent-specific tests: role-allowlist enforcement tests, a scripted multi-role scenario against the mock-bridge fixtures (`server/scripts/mock-bridge.cjs`), audit-log completeness checks. | Phase 2+ |
| **7** | Rollout & role refinement | Real-usage feedback loop: track which role/tool combinations get used, which get overridden by the user, refine checklists per role. Candidate for Tier 3 evaluation only after this phase, and only for specific, named task types. | Phase 5, 6 |

Phases 1-3 are sequential. Phase 4 (IFC) can run in parallel with 2/3 since it's a new bridge, not a change to orchestration. Phase 5 cannot start until Phase 3's dry-run coverage is complete, by design — scoped autonomy without full dry-run coverage is the one shortcut this plan explicitly refuses to take.

---

## 9. Technical requirements and development rules

**Requirements:**
- Node/TypeScript for the orchestrator and role profiles, living in `server/src/agents/`, consistent with the existing server stack — no new language introduced for this layer.
- LLM access must be configurable per the existing provider-switch pattern (`GeminiSettings`-style: gemini/deepseek/perplexity/openrouter/ollama), with Ollama as the no-data-leaves-premises option documented as first-class, not an afterthought.
- Every new write-capable orchestrator action must ship with a `dryRun` mode before it can be assigned any autonomy tier above 0.
- Every role profile is data (a tool-allowlist array + prompt template), not a forked code path — adding an 8th role should not require touching the orchestrator's core loop.

**Development rules (extending this project's existing conventions):**
1. **Honesty labeling is mandatory.** Every new capability gets a real/partial/aspirational label in this doc and in `ARCHITECTURE.md`'s "What's real vs. flagged" table — the same discipline already applied to ETAP/AGi32/HAMMER.
2. **No orchestration logic bypasses the audit log.** If a tool call isn't in `audit.log`, it didn't happen as far as any review process is concerned — this applies to agent-initiated calls exactly as it does to direct ones.
3. **No autonomy-tier escalation without a human decision recorded somewhere other than a chat message** — a config file entry, not a one-off "yes go ahead" that can't be audited later.
4. **Mock-first testing.** New orchestrator logic gets tested against `server/scripts/mock-bridge.cjs` fixtures before ever touching a live engine connection, following the existing integration-test pattern.
5. **Additive only, same as the Navisworks/ACC/Trimble/Procore/Speckle work before it** — this initiative must not require changes to existing tool signatures or behavior. Role profiles call the existing 562 tools as-is.
6. **One role, one file.** `server/src/agents/roles/<role>.ts` per role — keeps allowlists reviewable in a single diff when a role's scope changes.

---

## 10. Audit results & how to start implementation

**Audit summary (Phase 0, completed this session):**
- AI-chat scaffolding exists (Revit-side, Gemini-backed) but is unconfigured by default and absent on the Navisworks side — not a working AI layer yet, a real but dormant starting point.
- Zero existing multi-agent/orchestration code — Phase 1 is genuinely new, not a refactor.
- Navigation primitives (camera/selection/viewpoint/clash) are real and working on Navisworks and Revit today — the strongest existing foundation for section 3.
- IFC support is exporter-invocation only, no real parser — flagged honestly as new work in section 5/Phase 4, not assumed solved.
- Audit log, dry-run, and `bimazim_diagnose` are real, working infrastructure — directly reusable for section 7's autonomy-tier gating without modification.

**To start implementation (Phase 1):**
1. Create `server/src/agents/` with `orchestrator.ts`, `types.ts` (role-profile schema: `{id, systemPrompt, allowedTools: string[], checklist: string[]}`), and `roles/` (one file per role per rule 6 above).
2. Register one new MCP tool, `bimazim_agent_run`, that takes a role id + task string, enforces the tool allowlist, and logs every delegated call through the existing `recordAuditEntry`.
3. Prove it end-to-end with the **BIM Manager** role at **Tier 0 only** (read-only: `bimazim_diagnose`, `revit_audit_iso19650_naming`, `revit_get_federation_summary`) — no write tools, no LLM provider dependency required to validate the orchestration plumbing itself.
4. Only after that proof-of-concept is reviewed, wire an actual LLM provider call (start with Ollama — zero external dependency, consistent with rule on no-data-leaves-premises being first-class) so role reasoning is real rather than a fixed decision tree.
5. Update this document's Phase 1 row and `ARCHITECTURE.md`'s layer diagram once it lands — keep the living-document promise at the top of this file.

This plan intentionally stops short of writing Phase 1 code in this pass — it's a large enough architectural commitment (new directory, new tool, new LLM-provider wiring decision) that it deserves to be reviewed as a plan first. Say go and Phase 1 step 1 starts immediately.
