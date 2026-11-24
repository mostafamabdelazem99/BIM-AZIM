# BIM-AZIM IES VE Integration

A single Python script (`bimazim_iesve.py`) you run from **IES Virtual Environment**'s own
embedded Python console/macro environment (VE ships a Python interpreter with an `iesve` module
for scripting against the open project).

## Why this is a blocking script, not a background service

3ds Max's `pymxs` gives this project a documented main-thread "idle callback" to safely marshal
socket-thread calls onto. IES VE does not document an equivalent hook, so `bimazim_iesve.py` runs
as a single blocking accept-loop in whatever thread executes it: start it from VE's Python console
and leave that console running for the session (stop with Ctrl+C, or by closing VE).

## Setup

1. Open IES VE, open its Python console/macro editor.
2. Run `bimazim_iesve.py` (or `python -c "import bimazim_iesve; bimazim_iesve.serve()"` if VE's
   console can import from a file path) — defaults to port `8103`, override with
   `BIMAZIM_IESVE_PORT`.
3. From an AI client with the BIM-AZIM MCP server configured, call `iesve_get_model_info`.

## Known gaps / honest limitations

- **Every `iesve.*` call is a plausible guess**, not confirmed against a live install — see the
  file's header comment. Confirm class/method names against IES's own "IESVE Python API"
  documentation before trusting this against real project data.
- `iesve_get_room_value`'s parameter names (`design_cooling_load`, `design_heating_load`) assume
  room objects expose simple getter methods per parameter — IES VE's real API likely routes HVAC
  sizing/load results through a separate results/ApacheSim object instead, depending on whether a
  simulation has been run. Treat this tool as a starting skeleton to correct, not a finished
  integration.
