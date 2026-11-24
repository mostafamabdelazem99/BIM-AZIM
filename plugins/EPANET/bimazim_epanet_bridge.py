#!/usr/bin/env python3
"""
BIM-AZIM EPANET bridge.

A standalone HTTP service (stdlib only — no pip packages required) that drives the open-source
EPANET hydraulic/water-quality Toolkit DLL (epanet2.dll / libepanet2.so / libepanet2.dylib) via
ctypes, and exposes it over the same small JSON/HTTP contract every BIM-AZIM out-of-process bridge
uses:
    GET  /health          -> { ok: true, data: { connected, loadedFile } }
    POST /tools/:name     -> { ok, data?, error? }

Unlike SAP2000/ETABS/SAFE/Robot, EPANET's C API (the "Toolkit") is fully open-source and publicly
documented (https://github.com/USEPA/EPANET, EPANET Toolkit v2.2 reference) — there is no COM/OLE
layer to guess at here, just a stable, versioned C function table. The function names and most
parameter-code constants below are the long-stable EN_* names from epanet2.h; a handful of integer
values are flagged // VERIFY: in case your installed Toolkit version numbers a code differently.

Setup:
    1. Install EPANET (or just its Toolkit DLL) and note the path to epanet2.dll / libepanet2.so.
    2. Set BIMAZIM_EPANET_DLL to that path (or place it somewhere ctypes.util.find_library can see).
    3. python bimazim_epanet_bridge.py   (defaults to port 8101, override with BIMAZIM_EPANET_PORT)
"""
import ctypes
import ctypes.util
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

EN_MAXID = 31  # EPANET's fixed max element-ID length (EN_MAXID in epanet2.h)

# VERIFY: EN_* parameter codes are stable across EPANET 2.0-2.2 per the public Toolkit reference,
# but confirm against your installed version's epanet2.h if a call returns an unexpected error code.
NODE_PARAMS = {
    "elevation": 0, "basedemand": 1, "demand": 9, "head": 10, "pressure": 11, "quality": 12,
}
LINK_PARAMS = {
    "diameter": 0, "length": 1, "roughness": 2, "flow": 8, "velocity": 9, "headloss": 10, "status": 11,
}
NODE_COUNT_CODE = 0   # EN_NODECOUNT
LINK_COUNT_CODE = 2   # EN_LINKCOUNT
EN_SAVE = 10          # ENinitH flag: save results for later ENreport()


class ToolError(Exception):
    pass


class EpanetConnection:
    def __init__(self):
        self.lib = None
        self.opened = False
        self.loaded_file = None

    def _load(self):
        if self.lib is not None:
            return
        dll_path = os.environ.get("BIMAZIM_EPANET_DLL") or ctypes.util.find_library("epanet2")
        if not dll_path:
            raise ToolError(
                "EPANET Toolkit library not found. Set BIMAZIM_EPANET_DLL to the full path of "
                "epanet2.dll (Windows) / libepanet2.so (Linux) / libepanet2.dylib (macOS)."
            )
        try:
            self.lib = ctypes.CDLL(dll_path)
        except OSError as e:
            raise ToolError(f"Could not load EPANET Toolkit library at '{dll_path}': {e}")

    def _check(self, code):
        if code != 0:
            buf = ctypes.create_string_buffer(256)
            try:
                self.lib.ENgeterror(code, buf, 255)
                msg = buf.value.decode(errors="replace")
            except Exception:
                msg = ""
            raise ToolError(f"EPANET error {code}{': ' + msg if msg else ''}")

    def open_network(self, inp_path, rpt_path="", out_path=""):
        self._load()
        code = self.lib.ENopen(inp_path.encode(), rpt_path.encode(), out_path.encode())
        self._check(code)
        self.opened = True
        self.loaded_file = inp_path

    def require_open(self):
        self._load()
        if not self.opened:
            raise ToolError("No EPANET network open. Call open_network first.")

    def close_network(self):
        self.require_open()
        self._check(self.lib.ENclose())
        self.opened = False
        self.loaded_file = None

    def get_count(self, code):
        self.require_open()
        count = ctypes.c_int(0)
        self._check(self.lib.ENgetcount(code, ctypes.byref(count)))
        return count.value

    def get_node_id(self, index):
        buf = ctypes.create_string_buffer(EN_MAXID + 1)
        self._check(self.lib.ENgetnodeid(index, buf))
        return buf.value.decode()

    def get_node_index(self, node_id):
        idx = ctypes.c_int(0)
        self._check(self.lib.ENgetnodeindex(node_id.encode(), ctypes.byref(idx)))
        return idx.value

    def get_node_value(self, node_id, param):
        self.require_open()
        if param not in NODE_PARAMS:
            raise ToolError(f"Unknown node parameter '{param}'. Expected one of: {', '.join(NODE_PARAMS)}.")
        index = self.get_node_index(node_id)
        value = ctypes.c_double(0)
        self._check(self.lib.ENgetnodevalue(index, NODE_PARAMS[param], ctypes.byref(value)))
        return value.value

    def set_node_value(self, node_id, param, value):
        self.require_open()
        if param not in NODE_PARAMS:
            raise ToolError(f"Unknown node parameter '{param}'. Expected one of: {', '.join(NODE_PARAMS)}.")
        index = self.get_node_index(node_id)
        self._check(self.lib.ENsetnodevalue(index, NODE_PARAMS[param], ctypes.c_double(value)))

    def get_link_index(self, link_id):
        idx = ctypes.c_int(0)
        self._check(self.lib.ENgetlinkindex(link_id.encode(), ctypes.byref(idx)))
        return idx.value

    def get_link_value(self, link_id, param):
        self.require_open()
        if param not in LINK_PARAMS:
            raise ToolError(f"Unknown link parameter '{param}'. Expected one of: {', '.join(LINK_PARAMS)}.")
        index = self.get_link_index(link_id)
        value = ctypes.c_double(0)
        self._check(self.lib.ENgetlinkvalue(index, LINK_PARAMS[param], ctypes.byref(value)))
        return value.value

    def run_hydraulic_analysis(self):
        """Steps through the full hydraulic simulation and returns a time series of every node's
        pressure/demand/head at each reported time step — a simplified wrapper over the real
        ENopenH/ENinitH/ENrunH/ENnextH/ENcloseH loop documented in the Toolkit reference."""
        self.require_open()
        self._check(self.lib.ENopenH())
        self._check(self.lib.ENinitH(EN_SAVE))

        node_count = self.get_count(NODE_COUNT_CODE)
        node_ids = [self.get_node_id(i) for i in range(1, node_count + 1)]

        t = ctypes.c_long(0)
        tstep = ctypes.c_long(0)
        timeline = []
        while True:
            self._check(self.lib.ENrunH(ctypes.byref(t)))
            snapshot = {"time": t.value, "nodes": {}}
            for nid in node_ids:
                snapshot["nodes"][nid] = {
                    "pressure": self.get_node_value(nid, "pressure"),
                    "demand": self.get_node_value(nid, "demand"),
                }
            timeline.append(snapshot)
            self._check(self.lib.ENnextH(ctypes.byref(tstep)))
            if tstep.value <= 0:
                break

        self._check(self.lib.ENcloseH())
        return timeline

    def run_quality_analysis(self):
        """Same shape as run_hydraulic_analysis but for water-quality propagation (chlorine decay,
        age, or a tracer, depending on how the .inp file's [QUALITY] section is set up) — the real
        ENopenQ/ENinitQ/ENrunQ/ENnextQ/ENcloseQ loop from the Toolkit reference. Requires hydraulics
        to already be solved; EN_NOSAVE (0) tells ENinitQ not to re-save a hydraulics file here."""
        self.require_open()
        self._check(self.lib.ENopenQ())
        self._check(self.lib.ENinitQ(0))

        node_count = self.get_count(NODE_COUNT_CODE)
        node_ids = [self.get_node_id(i) for i in range(1, node_count + 1)]

        t = ctypes.c_long(0)
        tstep = ctypes.c_long(0)
        timeline = []
        while True:
            self._check(self.lib.ENrunQ(ctypes.byref(t)))
            snapshot = {"time": t.value, "nodes": {}}
            for nid in node_ids:
                snapshot["nodes"][nid] = {"quality": self.get_node_value(nid, "quality")}
            timeline.append(snapshot)
            self._check(self.lib.ENnextQ(ctypes.byref(tstep)))
            if tstep.value <= 0:
                break

        self._check(self.lib.ENcloseQ())
        return timeline

    def get_pattern_value(self, pattern_id, period):
        self.require_open()
        index = ctypes.c_int(0)
        self._check(self.lib.ENgetpatternindex(pattern_id.encode(), ctypes.byref(index)))
        value = ctypes.c_double(0)
        # VERIFY: ENgetpatternvalue periods are 1-indexed per the Toolkit reference.
        self._check(self.lib.ENgetpatternvalue(index.value, period, ctypes.byref(value)))
        return value.value

    def set_pattern_value(self, pattern_id, period, value):
        self.require_open()
        index = ctypes.c_int(0)
        self._check(self.lib.ENgetpatternindex(pattern_id.encode(), ctypes.byref(index)))
        self._check(self.lib.ENsetpatternvalue(index.value, period, ctypes.c_double(value)))


connection = EpanetConnection()


def dispatch(tool_name, args):
    if tool_name == "open_network":
        connection.open_network(args["inpPath"], args.get("rptPath", ""), args.get("outPath", ""))
        return {"ok": True, "loadedFile": args["inpPath"]}

    if tool_name == "close_network":
        connection.close_network()
        return {"ok": True}

    if tool_name == "get_model_info":
        if not connection.opened:
            return {"connected": False}
        return {
            "connected": True,
            "loadedFile": connection.loaded_file,
            "nodeCount": connection.get_count(NODE_COUNT_CODE),
            "linkCount": connection.get_count(LINK_COUNT_CODE),
        }

    if tool_name == "get_node_value":
        return {"ok": True, "value": connection.get_node_value(args["nodeId"], args["parameter"])}

    if tool_name == "set_node_value":
        connection.set_node_value(args["nodeId"], args["parameter"], args["value"])
        return {"ok": True}

    if tool_name == "get_link_value":
        return {"ok": True, "value": connection.get_link_value(args["linkId"], args["parameter"])}

    if tool_name == "run_hydraulic_analysis":
        return {"ok": True, "timeline": connection.run_hydraulic_analysis()}

    if tool_name == "run_quality_analysis":
        return {"ok": True, "timeline": connection.run_quality_analysis()}

    if tool_name == "get_pattern_value":
        return {"ok": True, "value": connection.get_pattern_value(args["patternId"], args["period"])}

    if tool_name == "set_pattern_value":
        connection.set_pattern_value(args["patternId"], args["period"], args["value"])
        return {"ok": True}

    raise ToolError(f"Unknown tool '{tool_name}'.")


class Handler(BaseHTTPRequestHandler):
    def _write_json(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        pass  # keep stdout clean; errors still surface via response bodies

    def do_GET(self):
        if self.path.rstrip("/") == "/health":
            data = dispatch("get_model_info", {}) if True else {}
            try:
                data = dispatch("get_model_info", {})
                self._write_json(200, {"ok": True, "data": data})
            except ToolError as e:
                self._write_json(200, {"ok": True, "data": {"connected": False, "detail": str(e)}})
            return
        self._write_json(404, {"ok": False, "error": "Not found."})

    def do_POST(self):
        if not self.path.startswith("/tools/"):
            self._write_json(404, {"ok": False, "error": "Not found."})
            return
        tool_name = self.path[len("/tools/"):]
        length = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(length) if length else b""
        try:
            args = json.loads(raw) if raw.strip() else {}
        except json.JSONDecodeError:
            self._write_json(400, {"ok": False, "error": "Invalid JSON body."})
            return
        try:
            data = dispatch(tool_name, args)
            self._write_json(200, {"ok": True, "data": data})
        except ToolError as e:
            self._write_json(200, {"ok": False, "error": str(e)})
        except Exception as e:  # unexpected bug, not a user-facing ToolError
            self._write_json(500, {"ok": False, "error": f"Unhandled bridge error: {e}"})


def main():
    port = int(os.environ.get("BIMAZIM_EPANET_PORT", "8101"))
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print(f"BIM-AZIM EPANET bridge starting on http://127.0.0.1:{port} ...")
    print("Call open_network with an .inp file path before running analyses.")
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    sys.exit(main())
