# BIM-AZIM CSI Bridge (SAP2000 / ETABS / SAFE)

A standalone .NET service that attaches to a running **CSI SAP2000**, **ETABS**, or **SAFE**
session via CSI's shared **OAPI** object model (`SapModel`) and exposes it over the same small
local JSON/HTTP contract as the Tekla bridge, so the BIM-AZIM MCP server (`../../server`) can
drive any of the three from any AI client.

All three CSI products expose the *identical* OAPI (`SapModel`, with the same method names for
points, frames, load patterns, analysis, and results) — so there is only **one** project here,
`BimAzim.CsiBridge`, which picks the product it talks to at startup.

## Why this one is late-bound COM, unlike the Tekla bridge

The Tekla bridge references real `Tekla.Structures.*` DLLs and needs an actual Tekla install just
to *compile*. This bridge is built differently on purpose: it uses C#'s `dynamic` keyword +
`Type.GetTypeFromProgID()` + `Activator.CreateInstance()` (see `CsiConnection.cs`) to attach to
whichever CSI product is running, entirely at runtime. That means:

- **It builds clean with none of SAP2000/ETABS/SAFE installed** — confirmed via `dotnet build`
  (0 errors) in this environment, which has none of the three installed.
- The tradeoff: the exact COM ProgIDs are genuinely uncertain. CSI has shipped at least two API
  generations across its product line (an older `CSI.<Product>.API.*` namespace and a newer
  `<Product>v1.*` one), and `CsiConnection.cs` tries a short list of candidates for each — if none
  resolve on your installed version, check Start → Programs → "`<product>` OAPI Documentation"
  (ships with every CSI install) for the exact Helper/Object ProgID and add it to the list.
- The `ref`-array-out-parameter calls used throughout `Results.*` (joint displacements, frame
  forces, base reactions) are the single highest-risk spot in this bridge — passing `ref` arrays
  through `dynamic` COM late-binding has not been confirmed against a real install. If a results
  call throws or returns garbage, the likely fix is switching just that call to early-bound interop
  against the real CSiOAPI/ETABSv1 interop assembly instead of forcing it through `dynamic`.

> **Important — unverified against a live install.** This project was written without a local
> SAP2000/ETABS/SAFE installation available to run it against. Every genuinely uncertain call is
> flagged `// VERIFY:` in the code.

## Project layout

```
BimAzim.CsiBridge/
  Program.cs                entrypoint — picks product/port from env vars, starts the HTTP server
  CsiConnection.cs          late-bound COM connection; CsiProduct enum (Sap2000/Etabs/Safe)
  JsonHttpServer.cs         minimal HttpListener-based JSON router (ported from the Tekla bridge)
  ToolRegistry.cs           wires tool names -> handler methods
  Tools/
    ModelInfoTools.cs        get_model_info
    GeometryTools.cs         add_point, add_frame, delete_objects
    PropertyTools.cs         define_material, define_frame_section, assign_frame_section
    LoadTools.cs             define_load_pattern, assign_point_load, assign_frame_load
    AnalysisTools.cs         run_analysis, get_joint_displacements, get_frame_forces, get_base_reactions
    FileTools.cs             save_file, open_file
```

## Setup

1. `dotnet build` (.NET Framework 4.8 SDK required) — no product install needed to build.
2. Start SAP2000, ETABS, or SAFE and open a model.
3. Run the bridge with the matching product selected:
   ```bash
   set BIMAZIM_CSI_PRODUCT=sap2000
   BimAzim.CsiBridge.exe
   ```
   (`etabs` and `safe` are the other two values; defaults to `sap2000`.) Ports default to `8097`
   (SAP2000), `8098` (ETABS), `8099` (SAFE) — override any of them with `BIMAZIM_CSI_PORT`.
4. Running all three side by side means three separate processes, one per product/port.
5. From an AI client with the BIM-AZIM MCP server configured, call `bimazim_engine_status` to
   confirm `sap2000.data.connected` / `etabs.data.connected` / `safe.data.connected` is `true`.

## Known gaps / honest limitations

- **COM ProgIDs are unconfirmed** against a real install — see "Why this one is late-bound COM"
  above.
- **`Results.*` ref-array calls are the highest-risk code in this bridge** — see the `// VERIFY:`
  comments in `AnalysisTools.cs`.
- **Load direction codes and `eMatType`/`eLoadPatternType` enum values** are filled in from general
  CSI OAPI knowledge, not confirmed against your specific installed version — flagged `// VERIFY:`
  in `LoadTools.cs` and `PropertyTools.cs`.
