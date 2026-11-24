# BIM-AZIM ArchiCAD Integration

Unlike every other out-of-process engine in this repo (Tekla, SAP2000/ETABS/SAFE, Robot, ETAP),
there is **no separate BIM-AZIM bridge process to run here**. ArchiCAD itself hosts a built-in JSON
command interface (enabled under **Options > Work Environment > ... JSON command interface**,
default port `19723`) — `server/src/bridge/archicad-client.ts` talks to it directly.

## Setup

1. In ArchiCAD: **Options > Work Environment**, enable the JSON command interface (default port
   `19723`; override via `BIMAZIM_ARCHICAD_PORT` on the MCP server side if you change it).
2. From an AI client with the BIM-AZIM MCP server configured, call `archicad_get_model_info` to
   confirm it connects.

## Known gaps / honest limitations

- The command names used (`API.GetProductInfo`, `API.GetAllElements`, `API.GetDetailsOfElements`,
  `API.CreateWalls`, `API.CreateColumns`, `API.CreateSlabs`) are Graphisoft's commonly documented
  JSON API commands, but their exact parameter shapes have not been run against a live ArchiCAD
  install in this environment — flagged `// VERIFY:` in `server/src/tools/archicad.ts`.
- No door/window/roof creation tools yet — only the most common structural/architectural element
  types.
