#!/usr/bin/env node
/**
 * Regenerates website/tools-catalog.json straight from the real tool registrations in
 * server/src/tools/*.ts and unreal/server/src/index.js — the website's "Tool Catalog" section
 * has no other source of truth, so run this (`node server/scripts/generate-tools-catalog.cjs`)
 * after adding, renaming, or re-describing any tool. See docs/ARCHITECTURE.md.
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");

function joinQuoted(span) {
  const matches = [...span.matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/g)].map(
    (m) => m[1] ?? m[2] ?? ""
  );
  return matches.join("").replace(/\\"/g, '"').replace(/\\'/g, "'").replace(/\\n/g, " ").trim();
}

// ── Style 1: defineTool({ name: "...", description: "..."+"...", inputShape: ... }) ──
// Used by every server/src/tools/*.ts file except office.ts.
function extractDefineTool(filePath, engine) {
  const content = fs.readFileSync(filePath, "utf8");
  const tools = [];
  const starts = [...content.matchAll(/defineTool\(\{/g)].map((m) => m.index);
  for (let i = 0; i < starts.length; i++) {
    const start = starts[i];
    const end = i + 1 < starts.length ? starts[i + 1] : content.length;
    const block = content.slice(start, end);

    const nameMatch = /name:\s*"([^"]+)"/.exec(block);
    const descStart = block.indexOf("description:");
    const inputShapeStart = block.indexOf("inputShape:");
    if (!nameMatch || descStart === -1 || inputShapeStart === -1) continue;

    const descSpan = block.slice(descStart, inputShapeStart);
    tools.push({ engine, name: nameMatch[1], description: joinQuoted(descSpan) });
  }
  return tools;
}

// ── Style 2/3: server.tool("name", "description", {shape}, handler) ──
// office.ts uses double quotes; the Unreal server (a different codebase, ported from BIM-Bot's
// own style) uses single quotes.
function extractServerTool(filePath, engine, quote) {
  const content = fs.readFileSync(filePath, "utf8");
  const tools = [];
  const q = quote === "'" ? "'" : '"';
  const re = new RegExp(
    `server\\.tool\\(\\s*${q}([a-zA-Z0-9_]+)${q}\\s*,\\s*((?:${q}(?:[^${q}\\\\]|\\\\.)*${q}\\s*\\+?\\s*)+)`,
    "g"
  );
  let m;
  while ((m = re.exec(content))) {
    const name = m[1];
    if (name === "bimazim_engine_status") continue; // meta/health tool, not an engine capability
    tools.push({ engine, name, description: joinQuoted(m[2]) });
  }
  return tools;
}

const DEFINE_TOOL_FILES = [
  ["revit.ts", "revit"],
  ["revit-ai.ts", "revit"],
  ["revit-integrations.ts", "revit"],
  ["revit-documentation.ts", "revit"],
  ["revit-builders-work.ts", "revit"],
  ["navisworks.ts", "navisworks"],
  ["navis-ai.ts", "navisworks"],
  ["navis-dashboard.ts", "navisworks"],
  ["tekla.ts", "tekla"],
  ["autocad.ts", "autocad"],
  ["sketchup.ts", "sketchup"],
  ["max.ts", "max"],
  ["sap2000.ts", "sap2000"],
  ["etabs.ts", "etabs"],
  ["safe.ts", "safe"],
  ["robot.ts", "robot"],
  ["etap.ts", "etap"],
  ["epanet.ts", "epanet"],
  ["iesve.ts", "iesve"],
  ["archicad.ts", "archicad"],
  ["vectorworks.ts", "vectorworks"],
  ["agi32.ts", "agi32"],
  ["hammer.ts", "hammer"],
  ["acc.ts", "acc"],
  ["trimble.ts", "trimble"],
  ["procore.ts", "procore"],
  ["speckle.ts", "speckle"],
];

const catalog = [];
for (const [file, engine] of DEFINE_TOOL_FILES) {
  catalog.push(...extractDefineTool(path.join(ROOT, "server", "src", "tools", file), engine));
}
catalog.push(...extractServerTool(path.join(ROOT, "server", "src", "tools", "office.ts"), "office", '"'));
catalog.push(...extractServerTool(path.join(ROOT, "server", "src", "tools", "bridges.ts"), "bridges", '"'));
catalog.push(...extractServerTool(path.join(ROOT, "server", "src", "tools", "navis-clashtrix.ts"), "navisworks", '"'));
catalog.push(...extractServerTool(path.join(ROOT, "server", "src", "tools", "primavera.ts"), "primavera", '"'));
catalog.push(...extractServerTool(path.join(ROOT, "server", "src", "tools", "qto.ts"), "qto", '"'));
catalog.push(...extractServerTool(path.join(ROOT, "server", "src", "tools", "diagnose.ts"), "diagnose", '"'));
catalog.push(...extractServerTool(path.join(ROOT, "unreal", "server", "src", "index.js"), "unreal", "'"));

const missingDescription = catalog.filter((t) => !t.description);
if (missingDescription.length > 0) {
  console.warn(`Warning: ${missingDescription.length} tool(s) parsed with no description:`, missingDescription);
}

const counts = {};
for (const t of catalog) counts[t.engine] = (counts[t.engine] || 0) + 1;
console.log("Tool counts by engine:", counts);
console.log("Total:", catalog.length);

const outPath = path.join(ROOT, "website", "tools-catalog.json");
fs.writeFileSync(outPath, JSON.stringify(catalog));
console.log(`Wrote ${outPath}`);
