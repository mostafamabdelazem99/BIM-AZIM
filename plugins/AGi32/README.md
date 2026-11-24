# BIM-AZIM AGi32 Bridge

A standalone .NET service that attaches to a running **AGi32** (Lighting Analysts) session via
late-bound COM, same pattern as the CSI/Robot/ETAP bridges.

## Low confidence, same class as the ETAP bridge

AGi32 does ship a documented scripting/automation capability (its own scripting guide covers
batch/macro automation via COM), but the exact ProgID and method surface in `Agi32Connection.cs`
and `Tools/CalculationTools.cs` are a best guess, not a confirmed API. Correct them against AGi32's
own scripting/automation documentation before trusting this bridge.

## Setup

1. `dotnet build` (.NET Framework 4.8 SDK required) — no AGi32 install needed to build.
2. Start AGi32 and open a project.
3. Run the bridge: `BimAzim.Agi32Bridge.exe` (defaults to port `8105`, override with
   `BIMAZIM_AGI32_PORT`).
4. Call `agi32_get_model_info` first — if it fails to connect, check the ProgID candidates in
   `Agi32Connection.cs` against AGi32's own documentation.

## Known gaps / honest limitations

- ProgID and method names are unconfirmed guesses — see the class-level comment in
  `Agi32Connection.cs`.
- Only two tools so far (model info, run calculation) — no luminaire schedule or photometric
  report export tools yet.
