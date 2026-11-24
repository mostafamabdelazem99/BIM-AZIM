# BIM-AZIM Vectorworks Integration

A single Python script (`bimazim_vectorworks.py`) you run from Vectorworks' own **Script palette**
(or a Marionette Python node) — Vectorworks' embedded Python environment exposes a `vs` module
(VectorScript functions bridged into Python) for reading/writing the document.

## Why this is a blocking script, not a background service

Same reasoning as the IES VE integration: there's no documented main-thread idle-callback hook to
safely marshal socket-thread calls through, so this runs as a single blocking accept-loop in
whatever thread executes it.

## Setup

1. Open Vectorworks, open the Script palette.
2. Run `bimazim_vectorworks.py` — defaults to port `8104`, override with
   `BIMAZIM_VECTORWORKS_PORT`.
3. From an AI client with the BIM-AZIM MCP server configured, call `vectorworks_get_model_info`.

## Known gaps / honest limitations

- **Every `vs.*` call is a plausible guess** based on general VectorScript/Python API knowledge,
  not confirmed against a live install — see the file's header comment and the `// VERIFY:` notes
  on each function. Confirm against Vectorworks' own SDK/scripting documentation before trusting
  this against real project data.
- Only three tools so far (model info, layer list, basic wall creation) — this is a starting
  skeleton, not full architectural coverage.
