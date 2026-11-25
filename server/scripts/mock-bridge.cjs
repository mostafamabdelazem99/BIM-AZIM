#!/usr/bin/env node
/**
 * A generic fake engine bridge for integration testing — speaks either wire protocol BIM-AZIM's
 * real bridges use (length-prefixed TCP JSON-RPC, or plain HTTP GET /health + POST /tools/:name),
 * returning canned responses from a JSON fixture file instead of a real add-in/COM/script.
 *
 * This exists because every "unverified on real hardware" caveat throughout this project comes
 * from the same root cause: no CI environment has Revit/SAP2000/Tekla/etc. installed, so tool
 * calls have only ever been checked against the real message, never a full request/response round
 * trip. A mock bridge that speaks the real protocol lets integration-test.cjs actually call a tool
 * end-to-end and assert on the response, catching wire-protocol bugs (bad framing, wrong field
 * names) that a build-only check can't.
 *
 * Usage:
 *   node mock-bridge.cjs --protocol tcp  --port 8082 --fixtures fixtures/revit.json
 *   node mock-bridge.cjs --protocol http --port 8092 --fixtures fixtures/tekla.json
 *
 * Fixture file shape: { "health": {...}, "tools": { "tool_name": {...response data...} } }
 * Any tool name not in "tools" gets a generic {"ok": true, "data": {}} response, so a fixture only
 * needs to cover the specific tools a test actually asserts on.
 */
const fs = require("fs");
const path = require("path");
const net = require("net");
const http = require("http");

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      const key = argv[i].slice(2);
      args[key] = argv[i + 1];
      i++;
    }
  }
  return args;
}

function loadFixtures(fixturesPath) {
  if (!fixturesPath) return { health: { connected: true }, tools: {} };
  const resolved = path.isAbsolute(fixturesPath) ? fixturesPath : path.join(__dirname, fixturesPath);
  return JSON.parse(fs.readFileSync(resolved, "utf8"));
}

function toolResponse(fixtures, toolName, args) {
  if (fixtures.tools && Object.prototype.hasOwnProperty.call(fixtures.tools, toolName)) {
    return { ok: true, data: fixtures.tools[toolName] };
  }
  return { ok: true, data: { echoedArgs: args } };
}

// ---- TCP JSON-RPC server (Revit/Navisworks/AutoCAD/SketchUp/3ds Max/IES VE/Vectorworks shape) ----
function startTcpServer(port, fixtures) {
  const server = net.createServer((socket) => {
    let buffer = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      buffer = processBuffer(socket, buffer, fixtures);
    });
  });
  server.listen(port, "127.0.0.1", () => {
    console.log(`mock-bridge: TCP JSON-RPC listening on 127.0.0.1:${port}`);
  });
  return server;
}

function processBuffer(socket, buffer, fixtures) {
  const headerMarker = Buffer.from("Content-Length: ");
  while (true) {
    const idx = buffer.indexOf(headerMarker);
    if (idx !== 0) {
      // Also accept a bare JSON object with no header, matching the real clients' tolerance.
      if (buffer[0] === 0x7b /* '{' */) {
        const end = findJsonEnd(buffer);
        if (end === null) return buffer;
        const json = buffer.slice(0, end);
        buffer = buffer.slice(end);
        handleTcpMessage(socket, json, fixtures);
        continue;
      }
      return buffer;
    }
    const newlineIdx = buffer.indexOf(0x0a, headerMarker.length);
    if (newlineIdx < 0) return buffer;
    const lengthStr = buffer.slice(headerMarker.length, newlineIdx).toString().trim();
    const length = parseInt(lengthStr, 10);
    const payloadStart = newlineIdx + 1;
    if (buffer.length < payloadStart + length) return buffer;
    const json = buffer.slice(payloadStart, payloadStart + length);
    buffer = buffer.slice(payloadStart + length);
    handleTcpMessage(socket, json, fixtures);
  }
}

function findJsonEnd(buffer) {
  let depth = 0, inString = false, escaped = false;
  for (let i = 0; i < buffer.length; i++) {
    const c = String.fromCharCode(buffer[i]);
    if (escaped) { escaped = false; continue; }
    if (c === "\\" && inString) { escaped = true; continue; }
    if (c === '"') { inString = !inString; continue; }
    if (inString) continue;
    if (c === "{") depth++;
    else if (c === "}") { depth--; if (depth === 0) return i + 1; }
  }
  return null;
}

function handleTcpMessage(socket, json, fixtures) {
  let request;
  try { request = JSON.parse(json.toString("utf8")); } catch { return; }
  const id = String(request.id ?? "0");
  const method = String(request.method ?? "");
  const args = request.params || {};

  const result = method === "ping" ? { ok: true, data: fixtures.health || { connected: true } } : toolResponse(fixtures, method, args);
  const response = { jsonrpc: "2.0", id, result: result.data };
  const body = Buffer.from(JSON.stringify(response), "utf8");
  const header = Buffer.from(`Content-Length: ${body.length}\n`, "utf8");
  socket.write(Buffer.concat([header, body]));
}

// ---- HTTP server (Tekla/SAP2000/ETABS/SAFE/Robot/ETAP/AGi32/BentleyHammer/EPANET shape) ----
function startHttpServer(port, fixtures) {
  const server = http.createServer((req, res) => {
    const url = req.url.replace(/\/$/, "");
    if (req.method === "GET" && url === "/health") {
      writeJson(res, 200, { ok: true, data: fixtures.health || { connected: true } });
      return;
    }
    if (req.method === "POST" && url.startsWith("/tools/")) {
      const toolName = url.slice("/tools/".length);
      let body = "";
      req.on("data", (chunk) => { body += chunk; });
      req.on("end", () => {
        let args = {};
        try { args = body ? JSON.parse(body) : {}; } catch { /* ignore malformed body, use {} */ }
        const result = toolResponse(fixtures, toolName, args);
        writeJson(res, 200, result);
      });
      return;
    }
    writeJson(res, 404, { ok: false, error: "Not found." });
  });
  server.listen(port, "127.0.0.1", () => {
    console.log(`mock-bridge: HTTP listening on 127.0.0.1:${port}`);
  });
  return server;
}

function writeJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) });
  res.end(body);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const protocol = args.protocol || "http";
  const port = parseInt(args.port, 10);
  if (!port) {
    console.error("Usage: node mock-bridge.cjs --protocol tcp|http --port <port> [--fixtures <path>]");
    process.exit(1);
  }
  const fixtures = loadFixtures(args.fixtures);

  if (protocol === "tcp") startTcpServer(port, fixtures);
  else if (protocol === "http") startHttpServer(port, fixtures);
  else {
    console.error(`Unknown protocol '${protocol}' — expected tcp or http.`);
    process.exit(1);
  }
}

if (require.main === module) main();

module.exports = { startTcpServer, startHttpServer, loadFixtures };
