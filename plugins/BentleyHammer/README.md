# BIM-AZIM Bentley HAMMER Bridge — documented skeleton, not a working integration

Bentley HAMMER (transient/surge pipe-network analysis, part of the OpenFlows suite) is automated
through Bentley's own **OpenFlows SDK**, which — like Tekla's Open API — requires the real SDK
installed just to compile against.

Unlike the CSI, Robot, ETAP, and AGi32 bridges, I don't have even a rough, specific recollection of
OpenFlows' object model (class names, method shapes) solid enough to write plausible placeholder
calls without them being pure fabrication. Rather than invent an API surface and label it merely
"unverified" the way the COM bridges above do, this project deliberately ships **only a real,
reachable HTTP server whose single tool always returns a clear "not implemented" error** — honest
about what exists (a working skeleton) versus what doesn't (an actual HAMMER integration).

## What's here

- `JsonHttpServer.cs` — the same minimal HTTP/JSON router every bridge uses.
- `Program.cs` — starts the server on port `8106` (override with `BIMAZIM_HAMMER_PORT`), registers
  one tool (`get_model_info`) that always throws a `ToolException` explaining why.

## To make this real

1. Install Bentley's OpenFlows SDK and find HAMMER's actual automation namespace in its own
   documentation (not this repo).
2. Add a conditional project reference the way `plugins/Tekla/BimAzim.TeklaBridge.csproj` does
   with `TeklaStructuresBin` (an MSBuild property pointing at the SDK's install path).
3. Replace the single stub tool in `Program.cs` with real calls, following the pattern established
   in `plugins/CSI/BimAzim.CsiBridge` or `plugins/Robot/BimAzim.RobotBridge` (a `Connection` class,
   a `Tools/` folder, a `ToolRegistry.cs`).
