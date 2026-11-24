# BIM-AZIM EPANET Bridge

A standalone Python HTTP service (stdlib only, no pip packages) that drives the open-source
**EPANET** hydraulic/water-quality Toolkit (epanet2.dll / libepanet2.so / libepanet2.dylib) via
`ctypes`, exposed over the same small JSON/HTTP contract every BIM-AZIM out-of-process bridge uses.

This is the most solidly real bridge in the plumbing/civil set: EPANET's C API is fully
open-source and publicly documented (https://github.com/USEPA/EPANET) — there's no COM/OLE
guesswork here, just a stable, versioned function table (`ENopen`, `ENgetnodevalue`,
`ENrunH`, ...).

## Setup

1. Install EPANET (or just obtain its Toolkit DLL) — https://github.com/USEPA/EPANET/releases.
2. Set `BIMAZIM_EPANET_DLL` to the full path of `epanet2.dll` (Windows) / `libepanet2.so` (Linux) /
   `libepanet2.dylib` (macOS). If omitted, `ctypes.util.find_library("epanet2")` is tried instead.
3. `python bimazim_epanet_bridge.py` (defaults to port `8101`, override with `BIMAZIM_EPANET_PORT`).
4. Call `epanet_open_network` with a path to an `.inp` file before any other tool.

## Known gaps / honest limitations

- **Parameter-code constants** (`EN_PRESSURE`, `EN_FLOW`, etc.) are the long-stable values from
  `epanet2.h` across EPANET 2.0-2.2 — flagged `// VERIFY:` in case your installed Toolkit version
  numbers one differently.
- **`run_hydraulic_analysis`** is a simplified wrapper over the real
  `ENopenH`/`ENinitH`/`ENrunH`/`ENnextH`/`ENcloseH` loop — it returns pressure/demand at every
  reported time step for every node, not the full set of available result fields.
- No water-quality (`ENopenQ`/`ENrunQ`) or energy-cost analysis tools yet — only hydraulics.
