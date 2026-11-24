# BIM-AZIM ETAP Bridge

A standalone .NET service that attaches to a running **ETAP** session via late-bound COM
(`dynamic` + `Type.GetTypeFromProgID()`), same pattern as the CSI and Robot bridges, exposed over
the same small JSON/HTTP contract.

## This is the least certain bridge in BIM-AZIM

CSI's OAPI and Autodesk's RobotOM are both object models I have solid, specific recall of. ETAP's
Automation Interface is real and documented (ETAP ships its own Automation Interface Reference
under its Help menu) — but I don't have confident, specific knowledge of its exact ProgID or
method names. Everything in `EtapConnection.cs` and `Tools/StudyTools.cs` is a plausible guess at
how such an interface is typically shaped (an `Application`-style root object, an `ActiveProject`,
`RunLoadFlow`/`RunShortCircuit` study methods), not a confirmed API surface.

**Before trusting this bridge**: open ETAP's own Automation Interface Reference and correct the
ProgID candidates and method names to match what it actually documents.

## Setup

1. `dotnet build` (.NET Framework 4.8 SDK required) — no ETAP install needed to build.
2. Start ETAP and open a project.
3. Run the bridge: `BimAzim.EtapBridge.exe` (defaults to port `8102`, override with
   `BIMAZIM_ETAP_PORT`).
4. Call `etap_get_model_info` first — if it fails to connect, check the ProgID candidates in
   `EtapConnection.cs` against ETAP's own documentation for your version.

## Known gaps / honest limitations

- ProgID, method names, and the whole object-model shape (`ActiveProject`, `GetBus`, result
  properties) are unconfirmed guesses — see the class-level comment in `EtapConnection.cs`.
- No protection-coordination, arc-flash, or harmonics study tools yet — only load flow and short
  circuit, and even those are speculative.
