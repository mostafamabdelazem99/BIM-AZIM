#!/usr/bin/env node
/**
 * Starts the built MCP server over stdio, does the real MCP handshake, lists every tool, and
 * verifies: every tool name is unique, every tool has a non-empty description and an input
 * schema. This is the same check run by hand throughout this project's development, now
 * committed so CI (.github/workflows/ci.yml) and any contributor can run it without me:
 *
 *   node server/scripts/smoke-test.cjs
 *
 * Exits non-zero (and prints exactly what's wrong) if anything fails. Does NOT call any tool —
 * see mock-bridge.cjs + integration-test.cjs for actually exercising tool calls against a fake
 * engine endpoint.
 */
const { spawn } = require("child_process");
const path = require("path");

const repoRoot = path.join(__dirname, "..", "..");
const entry = path.join(repoRoot, "server", "build", "index.js");

const child = spawn(process.execPath, [entry], { stdio: ["pipe", "pipe", "pipe"] });

let buf = "";
let resolved = false;
let stderrOutput = "";

function send(msg) {
  child.stdin.write(JSON.stringify(msg) + "\n");
}

child.stderr.on("data", (d) => { stderrOutput += d.toString(); });

child.stdout.on("data", (d) => {
  buf += d.toString();
  let idx;
  while ((idx = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, idx);
    buf = buf.slice(idx + 1);
    if (!line.trim()) continue;
    let msg;
    try { msg = JSON.parse(line); } catch (e) { console.error("Non-JSON line from server:", line); continue; }
    handle(msg);
  }
});

function handle(msg) {
  if (msg.id === 1) {
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
  } else if (msg.id === 2) {
    const tools = msg.result && msg.result.tools ? msg.result.tools : [];
    const names = tools.map((t) => t.name);
    const dupes = [...new Set(names.filter((n, i) => names.indexOf(n) !== i))];
    const noDesc = tools.filter((t) => !t.description || !t.description.trim());
    const noSchema = tools.filter((t) => !t.inputSchema);

    console.log(`Tools registered: ${tools.length}`);
    console.log(`Duplicate names: ${dupes.length}${dupes.length ? " -> " + JSON.stringify(dupes) : ""}`);
    console.log(`Missing descriptions: ${noDesc.length}${noDesc.length ? " -> " + JSON.stringify(noDesc.map((t) => t.name)) : ""}`);
    console.log(`Missing schemas: ${noSchema.length}${noSchema.length ? " -> " + JSON.stringify(noSchema.map((t) => t.name)) : ""}`);

    resolved = true;
    child.kill();
    const failed = dupes.length > 0 || noDesc.length > 0 || noSchema.length > 0 || tools.length === 0;
    process.exit(failed ? 1 : 0);
  }
}

send({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "bim-azim-smoke-test", version: "0.0.1" },
  },
});

setTimeout(() => {
  if (!resolved) {
    console.error("TIMEOUT waiting for tools/list response. Server stderr:\n" + stderrOutput);
    child.kill();
    process.exit(2);
  }
}, 15000);
