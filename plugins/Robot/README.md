# BIM-AZIM Robot Bridge

A standalone .NET service that attaches to a running **Autodesk Robot Structural Analysis**
session via **RobotOM** and exposes it over the same small local JSON/HTTP contract as the Tekla
and CSI bridges, so the BIM-AZIM MCP server (`../../server`) can drive it from any AI client.

RobotOM (`RobotApplication`/`Project`/`Structure`/`Bars`/`Nodes`, ProgID `"Robot.Application"`) is a
completely different COM object model from CSI's OAPI, so Robot gets its own bridge project here
rather than reusing `plugins/CSI/BimAzim.CsiBridge` — nodes/bars/integer numbering instead of
points/frames/auto-generated names.

## Why this is late-bound COM, like the CSI bridge

Same approach and the same tradeoff as the CSI bridge: C#'s `dynamic` keyword +
`Type.GetTypeFromProgID("Robot.Application")` + `Activator.CreateInstance()`
(`RobotConnection.cs`) means this project **builds clean with no Robot Structural Analysis
installed** (confirmed via `dotnet build`, 0 errors, in this environment) — at the cost of real
uncertainty about exact behavior, flagged `// VERIFY:` throughout:

- Whether `Activator.CreateInstance` on the registered `"Robot.Application"` class actually
  *attaches* to an already-running Robot session (the documented pattern in RobotOM samples) or
  would launch a new instance if none is running — RobotOM doesn't expose an explicit
  attach-to-running-instance helper the way CSI's `Helper.GetObject(ProgId)` does.
- The exact `IRobotLoadRecordType`/`IRobotNodeForceRecordValues`/`IRobotBarUniformRecordValues`
  indexer constants used in `LoadTools.cs` for assigning loads.
- The exact results-access shape (`Structure.Results.Nodes.Displacements.Value(...)`, etc.) in
  `AnalysisTools.cs` — these don't carry the `ref`-array risk CSI's `Results.*` calls do (RobotOM
  returns a single result object per call instead), but the member names are unconfirmed.

> **Important — unverified against a live install.** This project was written without a local
> Robot Structural Analysis installation available to run it against.

## Project layout

```
BimAzim.RobotBridge/
  Program.cs                entrypoint — starts the HTTP server + Robot connection (port 8100)
  RobotConnection.cs        late-bound COM connection to RobotOM
  JsonHttpServer.cs         minimal HttpListener-based JSON router (ported from the Tekla bridge)
  ToolRegistry.cs           wires tool names -> handler methods
  Tools/
    ModelInfoTools.cs        get_model_info
    GeometryTools.cs         add_node, add_bar, delete_objects
    LoadTools.cs             define_load_case, assign_nodal_load, assign_bar_load
    AnalysisTools.cs         run_analysis, get_node_displacements, get_bar_forces, get_node_reactions
    FileTools.cs             save_file, open_file
```

## Setup

1. `dotnet build` (.NET Framework 4.8 SDK required) — no Robot install needed to build.
2. Start Robot Structural Analysis and open a project.
3. Run the bridge: `BimAzim.RobotBridge.exe` (defaults to port `8100`, override with the
   `BIMAZIM_ROBOT_PORT` environment variable).
4. From an AI client with the BIM-AZIM MCP server configured, call `bimazim_engine_status` to
   confirm `robot.data.connected === true`.

## Known gaps / honest limitations

- **Attach-vs-launch semantics are unconfirmed** — see the note above; if `Activator.CreateInstance`
  turns out to always launch a new Robot instance rather than attaching to a running one, the fix
  is finding RobotOM's actual running-instance-attach mechanism for your installed version (check
  "Robot Structural Analysis ... API Guide" under Start → Programs).
- **Load-record indexer constants are unconfirmed** — see `// VERIFY:` comments in `LoadTools.cs`.
- **Node/bar numbering** is caller-assigned (or auto-picked via a simple linear scan) rather than
  RobotOM auto-naming the way CSI's OAPI does for points/frames — this matches how RobotOM itself
  works, not a limitation of this bridge.
