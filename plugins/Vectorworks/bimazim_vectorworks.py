"""BIM-AZIM for Vectorworks (architecture) — run from Vectorworks' Script palette / Marionette
Python node.

VERIFY: Vectorworks' embedded Python environment exposes a `vs` module (VectorScript functions
bridged into Python) for reading/writing the document — the calls below (vs.GetLName/vs.NumLayers,
vs.CreateWall) are plausible based on general VectorScript/Python API knowledge, not confirmed
against a live Vectorworks install. Unlike 3ds Max's pymxs, there's no documented idle-callback
hook here either, so — same tradeoff as plugins/IESVE/bimazim_iesve.py — this runs as a single
blocking loop in whatever thread executes it. Start it from the Script palette and leave it running
for the session.

Speaks the same length-prefixed JSON-RPC 2.0 wire protocol as the other in-process plugins, so
server/src/bridge/tcp-engine-client.ts works against it unchanged.
"""
import json
import os
import secrets
import socket

CONTENT_LENGTH_HEADER = b"Content-Length: "
DEFAULT_PORT = 8104


class ToolError(Exception):
    pass


def _require_vs():
    try:
        import vs  # noqa: F401 — only importable from inside Vectorworks' own Python environment
        return vs
    except ImportError:
        raise ToolError("The 'vs' module is only available when this script runs inside Vectorworks itself.")


def get_model_info(params):
    vs = _require_vs()
    # VERIFY: vs.GetFName()/vs.NumLayers() are plausible VectorScript-bridged Python calls for the
    # active document name and layer count — not confirmed.
    try:
        doc_name = vs.GetFName()
    except Exception:
        doc_name = ""
    try:
        layer_count = vs.NumLayers()
    except Exception:
        layer_count = None
    return {"connected": True, "documentName": doc_name, "layerCount": layer_count}


def get_layers(params):
    vs = _require_vs()
    layers = []
    # VERIFY: iterating vs.FLayer()/vs.NextLayer(handle) and vs.GetLName(handle) is the
    # VectorScript-documented layer-walk pattern; exact Python bridging signatures unconfirmed.
    try:
        handle = vs.FLayer()
        while handle:
            layers.append(vs.GetLName(handle))
            handle = vs.NextLayer(handle)
    except Exception as e:
        raise ToolError(f"Layer walk failed (unverified API surface): {e}")
    return {"layers": layers}


def create_wall(params):
    vs = _require_vs()
    start = params.get("start", {})
    end = params.get("end", {})
    # VERIFY: vs.CreateWall(x1, y1, x2, y2) is a commonly cited VectorScript wall-creation call;
    # confirm the exact Python-bridged signature (it may need a preceding vs.Wall() mode call).
    try:
        vs.CreateWall(start.get("x", 0), start.get("y", 0), end.get("x", 0), end.get("y", 0))
    except Exception as e:
        raise ToolError(f"CreateWall failed (unverified API surface): {e}")
    return {"ok": True}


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


DISPATCH = {"ping": get_model_info, "get_model_info": get_model_info, "get_layers": get_layers, "create_wall": create_wall}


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
        response = {"jsonrpc": "2.0", "id": request_id, "error": {"code": -32001, "message": "Unauthorized: missing or invalid BIM-AZIM auth token."}}
    else:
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
    port = port or int(os.environ.get("BIMAZIM_VECTORWORKS_PORT", DEFAULT_PORT))
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind(("127.0.0.1", port))
    server.listen(8)
    print(f"BIM-AZIM Vectorworks bridge listening on 127.0.0.1:{port} (blocking — run from the Script palette).")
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
