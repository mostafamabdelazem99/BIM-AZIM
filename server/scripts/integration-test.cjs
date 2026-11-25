#!/usr/bin/env node
/**
 * Starts two mock-bridge.cjs instances (one TCP on Revit's real port, one HTTP on Tekla's real
 * port) loaded with fixtures/revit.json and fixtures/tekla.json, then starts the real built MCP
 * server and calls real tools through it end-to-end — asserting on the actual response data, not
 * just "did it connect". This is the first genuine round-trip test in the project: every other
 * check (smoke-test.cjs, every manual verification throughout development) confirmed a tool call
 * either succeeds in registering or fails gracefully when nothing is listening — never that a real
 * request/response round trip through the real wire protocol produces the right data.
 *
 * Deliberately only covers Revit (TCP) and Tekla (HTTP) as one representative example of each
 * protocol shape, not all 19 engines — extending it to another engine is "add a fixture file,
 * start another mock-bridge instance, call one of its tools" (see the two blocks below).
 *
 * Usage: node integration-test.cjs
 */
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { startTcpServer, startHttpServer, loadFixtures } = require("./mock-bridge.cjs");

const repoRoot = path.join(__dirname, "..", "..");
const entry = path.join(repoRoot, "server", "build", "index.js");

// Deliberately NOT the real default ports (8082/8092): a dev machine with the real Revit plugin
// or Tekla bridge actually running would collide with this test otherwise — happened the first
// time this was run, on this very machine. Tekla's EngineClient reads its port straight from
// config.ts via BIMAZIM_TEKLA_PORT, so the env var below is enough for it. Revit's TcpEngineClient
// resolves its port from a handshake file FIRST (falling back to a port baked into index.ts only
// if no handshake file exists) — an env var alone can't redirect it, so this writes a temporary
// handshake file instead and restores whatever was there before on exit, so a real Revit session's
// own handshake file on this machine isn't permanently clobbered.
const REVIT_PORT = 18082;
const TEKLA_PORT = 18092;

const BIMAZIM_DATA_DIR = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "BimAzim");
const REVIT_HANDSHAKE_PATH = path.join(BIMAZIM_DATA_DIR, "service-revit.json");
let originalHandshake = null;
let hadOriginalHandshake = false;

function installTestHandshake() {
  fs.mkdirSync(BIMAZIM_DATA_DIR, { recursive: true });
  hadOriginalHandshake = fs.existsSync(REVIT_HANDSHAKE_PATH);
  if (hadOriginalHandshake) originalHandshake = fs.readFileSync(REVIT_HANDSHAKE_PATH, "utf8");
  fs.writeFileSync(REVIT_HANDSHAKE_PATH, JSON.stringify({ host: "127.0.0.1", port: REVIT_PORT }), "utf8");
}

function restoreHandshake() {
  try {
    if (hadOriginalHandshake) fs.writeFileSync(REVIT_HANDSHAKE_PATH, originalHandshake, "utf8");
    else if (fs.existsSync(REVIT_HANDSHAKE_PATH)) fs.unlinkSync(REVIT_HANDSHAKE_PATH);
  } catch {
    // best-effort cleanup only
  }
}

// Safety net: restore the handshake file even on an unexpected crash, since process.exit() calls
// above aren't the only way this script could end.
process.on("exit", restoreHandshake);

async function main() {
  installTestHandshake();
  const revitFixtures = loadFixtures(path.join(__dirname, "fixtures", "revit.json"));
  const teklaFixtures = loadFixtures(path.join(__dirname, "fixtures", "tekla.json"));
  const tcpServer = startTcpServer(REVIT_PORT, revitFixtures);
  const httpServer = startHttpServer(TEKLA_PORT, teklaFixtures);

  const child = spawn(process.execPath, [entry], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, BIMAZIM_TEKLA_PORT: String(TEKLA_PORT) },
  });
  let buf = "";
  const pending = new Map();
  let nextId = 2;
  const failures = [];

  function send(msg) { child.stdin.write(JSON.stringify(msg) + "\n"); }

  function callTool(name, args) {
    return new Promise((resolve) => {
      const id = nextId++;
      pending.set(id, resolve);
      send({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
    });
  }

  child.stderr.on("data", () => {});
  child.stdout.on("data", (d) => {
    buf += d.toString();
    let idx;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      if (!line.trim()) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg.id === 1) {
        send({ jsonrpc: "2.0", method: "notifications/initialized" });
        runChecks();
      } else if (pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    }
  });

  function assertEqual(label, actual, expected) {
    if (actual !== expected) {
      failures.push(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    } else {
      console.log(`  ok: ${label} = ${JSON.stringify(actual)}`);
    }
  }

  async function runChecks() {
    console.log("Calling revit_get_project_info against the mock Revit TCP bridge...");
    const revitResult = await callTool("revit_get_project_info", {});
    const revitText = revitResult.result?.content?.[0]?.text ?? "";
    let revitData = {};
    try { revitData = JSON.parse(revitText); } catch { /* leave empty, assertion below will catch it */ }
    assertEqual("revit_get_project_info.projectName", revitData.projectName, "Mock Tower");
    assertEqual("revit_get_project_info.status", revitData.status, "In Progress");

    console.log("Calling tekla_get_model_info against the mock Tekla HTTP bridge...");
    const teklaResult = await callTool("tekla_get_model_info", {});
    const teklaText = teklaResult.result?.content?.[0]?.text ?? "";
    let teklaData = {};
    try { teklaData = JSON.parse(teklaText); } catch { /* leave empty */ }
    assertEqual("tekla_get_model_info.name", teklaData.name, "MockTeklaModel");
    assertEqual("tekla_get_model_info.connected", teklaData.connected, true);

    child.kill();
    tcpServer.close();
    httpServer.close();
    restoreHandshake();

    if (failures.length) {
      console.error("\nFAILED:");
      failures.forEach((f) => console.error("  - " + f));
      process.exit(1);
    }
    console.log("\nAll integration checks passed.");
    process.exit(0);
  }

  send({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "bim-azim-integration-test", version: "0.0.1" } },
  });

  setTimeout(() => {
    console.error("TIMEOUT waiting for integration checks to complete.");
    child.kill();
    tcpServer.close();
    httpServer.close();
    restoreHandshake();
    process.exit(2);
  }, 20000);
}

main();
