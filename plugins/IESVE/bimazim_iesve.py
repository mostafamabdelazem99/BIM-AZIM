"""BIM-AZIM for IES Virtual Environment (IES VE) — HVAC/building-performance analysis.

Run this from IES VE's own embedded Python console/macro environment (VE ships a Python
interpreter with an `iesve` module for scripting against the current project — see IES's "IESVE
Python API" documentation). Unlike 3ds Max's pymxs, IES VE does not document a main-thread
"idle callback" hook this script could use to marshal calls safely off a background thread, so
this runs as a single blocking loop in whatever thread executes this script: start it from VE's
Python console and leave it running for the session (Ctrl+C in that console, or close VE, to stop
it). That is a real, deliberate limitation, not an oversight — see docs/ARCHITECTURE.md.

Speaks the same length-prefixed JSON-RPC 2.0 wire protocol ("Content-Length: N\\n{json}") as the
Revit/Navisworks/AutoCAD/SketchUp/3ds Max plugins, so server/src/bridge/tcp-engine-client.ts works
against it unchanged — just add an "iesve" engine entry pointing at this script's port.

VERIFY: every `iesve.*` call below reflects my general knowledge of IES VE's Python scripting API
(a VEProject/VEBody/VERoom-style object model for reading the current project's rooms and their
HVAC-relevant properties) — it has not been run against a real IES VE install in this environment.
Confirm class/method names against IES's own "IESVE Python API" documentation (installed alongside
VE, or available from IES's support portal) before trusting this against real project data.
"""
import json
import os
import secrets
import socket

CONTENT_LENGTH_HEADER = b"Content-Length: "
DEFAULT_PORT = 8103


class ToolError(Exception):
    pass


# ── Shared auth token ────────────────────────────────────────────────────────
# Same file every other in-process BIM-AZIM plugin reads/writes
# (%LOCALAPPDATA%\BimAzim\auth.token) — whichever plugin starts first on this machine creates it,
# and every engine's bridge checks requests against it. Kept inline here (rather than a separate
# module, unlike the 3ds Max plugin's service_auth.py) since this is a single run-from-console
# script, not an installed package.
def _bimazim_root():
    base = os.environ.get("LOCALAPPDATA") or os.path.join(os.path.expanduser("~"), "AppData", "Local")
    return os.path.join(base, "BimAzim")


def _auth_token():
    path = os.path.join(_bimazim_root(), "auth.token")
    try:
        with open(path, "r", encoding="utf-8") as f:
            existing = f.read().strip()
        if len(existing) >= 32:
            return existing
    except OSError:
        pass
    os.makedirs(_bimazim_root(), exist_ok=True)
    fresh = secrets.token_hex(32)
    try:
        with open(path, "w", encoding="utf-8") as f:
            f.write(fresh)
    except OSError:
        pass
    return fresh


def _tokens_equal(a, b):
    if not isinstance(a, str) or len(a) != len(b):
        return False
    diff = 0
    for x, y in zip(a.encode("utf-8"), b.encode("utf-8")):
        diff |= x ^ y
    return diff == 0


def _require_iesve():
    try:
        import iesve  # noqa: F401 — only importable from inside IES VE's own Python environment
        return iesve
    except ImportError:
        raise ToolError(
            "The 'iesve' module is only available when this script runs inside IES VE's own "
            "embedded Python console/macro environment — it cannot be imported standalone."
        )


def get_model_info(params):
    iesve = _require_iesve()
    # VERIFY: iesve.VEProject.get_current_project() / .get_name() are the documented entry points
    # for reading the open project in IES's Python API.
    project = iesve.VEProject.get_current_project()
    return {
        "connected": True,
        "projectName": project.get_name() if hasattr(project, "get_name") else "",
    }


def get_rooms(params):
    iesve = _require_iesve()
    project = iesve.VEProject.get_current_project()
    # VERIFY: get_rooms()/.get_name()/.get_floor_area() — plausible IES VE Python API room-level
    # accessors, not confirmed against a live install.
    rooms = []
    for room in project.get_rooms():
        rooms.append({
            "name": room.get_name() if hasattr(room, "get_name") else "",
            "floorArea": room.get_floor_area() if hasattr(room, "get_floor_area") else None,
        })
    return {"rooms": rooms}


def get_room_value(params):
    iesve = _require_iesve()
    room_name = params.get("roomName")
    parameter = params.get("parameter")  # e.g. "design_cooling_load", "design_heating_load"
    if not room_name or not parameter:
        raise ToolError("roomName and parameter are required.")

    project = iesve.VEProject.get_current_project()
    target = None
    for room in project.get_rooms():
        if getattr(room, "get_name", lambda: None)() == room_name:
            target = room
            break
    if target is None:
        raise ToolError(f"Room '{room_name}' not found.")

    # VERIFY: the exact accessor method per parameter is a guess — IES VE's real API likely
    # exposes HVAC sizing/load results through a separate results/ApacheSim object rather than
    # directly on the room, depending on whether a simulation has been run.
    getter = getattr(target, f"get_{parameter}", None)
    if getter is None:
        raise ToolError(f"No accessor for parameter '{parameter}' on this room object (unverified API surface).")
    return {"roomName": room_name, "parameter": parameter, "value": getter()}


DISPATCH = {
    "ping": get_model_info,
    "get_model_info": get_model_info,
    "get_rooms": get_rooms,
    "get_room_value": get_room_value,
}


def _find_json_object_end(data):
    depth = 0
    in_string = False
    escaped = False
    for i, byte in enumerate(data):
        char = chr(byte)
        if escaped:
            escaped = False
            continue
        if char == "\\" and in_string:
            escaped = True
            continue
        if char == '"':
            in_string = not in_string
            continue
        if in_string:
            continue
        if char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0:
                return i + 1
    return None


def _process_buffer(client, buffer):
    while True:
        stripped = buffer.lstrip()
        if not stripped:
            return b""
        if stripped.startswith(CONTENT_LENGTH_HEADER):
            newline_idx = stripped.find(b"\n")
            if newline_idx < 0:
                return stripped
            length_str = stripped[len(CONTENT_LENGTH_HEADER):newline_idx].strip()
            try:
                content_length = int(length_str)
            except ValueError:
                return b""
            payload_start = newline_idx + 1
            total_needed = payload_start + content_length
            if len(stripped) < total_needed:
                return stripped
            json_bytes = stripped[payload_start:total_needed]
            buffer = stripped[total_needed:]
        elif stripped[0:1] == b"{":
            end_idx = _find_json_object_end(stripped)
            if end_idx is None:
                return stripped
            json_bytes = stripped[:end_idx]
            buffer = stripped[end_idx:]
        else:
            next_brace = stripped.find(b"{")
            if next_brace < 0:
                return b""
            buffer = stripped[next_brace:]
            continue
        _handle_message(client, json_bytes)


def _handle_message(client, json_bytes):
    try:
        request = json.loads(json_bytes.decode("utf-8"))
    except ValueError:
        return
    request_id = str(request.get("id", "0"))
    if not _tokens_equal(request.get("auth"), _auth_token()):
        response = {
            "jsonrpc": "2.0", "id": request_id,
            "error": {"code": -32001, "message": "Unauthorized: missing or invalid BIM-AZIM auth token."},
        }
        body = json.dumps(response).encode("utf-8")
        header = f"Content-Length: {len(body)}\n".encode("utf-8")
        try:
            client.sendall(header + body)
        except OSError:
            pass
        return
    method = str(request.get("method", ""))
    params = request.get("params") or {}
    handler = DISPATCH.get(method)
    try:
        if handler is None:
            raise ToolError(f"Unknown tool '{method}'.")
        result = handler(params)
        response = {"jsonrpc": "2.0", "id": request_id, "result": result}
    except Exception as e:
        response = {"jsonrpc": "2.0", "id": request_id, "error": {"code": -32000, "message": str(e)}}
    body = json.dumps(response).encode("utf-8")
    header = f"Content-Length: {len(body)}\n".encode("utf-8")
    try:
        client.sendall(header + body)
    except OSError:
        pass


def serve(port=None):
    port = port or int(os.environ.get("BIMAZIM_IESVE_PORT", DEFAULT_PORT))
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind(("127.0.0.1", port))
    server.listen(8)
    print(f"BIM-AZIM IES VE bridge listening on 127.0.0.1:{port} (blocking — run from VE's Python console).")
    try:
        while True:
            client, _addr = server.accept()
            buffer = b""
            try:
                while True:
                    chunk = client.recv(65536)
                    if not chunk:
                        break
                    buffer += chunk
                    buffer = _process_buffer(client, buffer)
            finally:
                client.close()
    except KeyboardInterrupt:
        pass
    finally:
        server.close()


if __name__ == "__main__":
    serve()
