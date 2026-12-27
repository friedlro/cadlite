#!/usr/bin/env node
// CadLite MCP-Server (stdio): lässt KI-Agenten Modelle bauen, prüfen, exportieren und slicen.
// Start:  node --experimental-default-type=module mcp/server.mjs   (oder: npm run mcp)
import fs from "node:fs";
import path from "node:path";
import initOC from "replicad-opencascadejs";
import * as R from "replicad";
import { rebuild, DEFAULTS, newId, meshShape, meshStats, toBinarySTL, preloadImports } from "../src/engine.js";
import { massProps, MATERIALS, toOBJ, toGLB, checkInterference, motionStudy } from "../src/extras.js";
import { toThreeMF } from "../src/threemf.js";
import { sheetFlat, parsePts, flatDXF } from "../src/sheet.js";
import { slice, SLICER_DEFAULTS } from "../src/slicer.js";
import { evalExpr } from "../src/engine.js";

// stdout gehört dem Protokoll: Ausgaben von OpenCascade (z. B. STEP-Statistik) nach stderr umleiten
const sendRaw = process.stdout.write.bind(process.stdout);
console.log = console.info = (...a) => process.stderr.write(a.join(" ") + "\n");
R.setOC(await initOC());

let doc = { params: [], features: [], bed: { x: 220, y: 220, z: 250 } };
const log = (...a) => process.stderr.write(a.join(" ") + "\n");

const ok = (obj) => ({ content: [{ type: "text", text: typeof obj === "string" ? obj : JSON.stringify(obj, null, 2) }] });
const fail = (msg) => ({ isError: true, content: [{ type: "text", text: String(msg) }] });
const feat = (id) => { const f = doc.features.find((x) => x.id === id || x.name === id); if (!f) throw new Error("Feature nicht gefunden: " + id); return f; };

async function build() {
  await preloadImports(doc);
  return rebuild(doc);
}
function summary(res) {
  const out = {
    features: doc.features.map((f, i) => ({ nr: i + 1, id: f.id, type: f.type, name: f.name, status: res.status[f.id] || (f.suppressed ? "unterdrückt" : "?"), fehler: res.errors[f.id] })),
    params: res.params, bodies: res.bodies.map((b) => b.no), fehler: Object.fromEntries(Object.entries(res.errors).filter(([k]) => k.startsWith("param:"))),
  };
  if (res.shape) { const mp = massProps(meshShape(res.shape, 0.1, 0.2)); out.volumeCm3 = +mp.volumeCm3.toFixed(3); out.massePLA_g = +mp.massG.toFixed(2); out.abmessungenMm = mp.bbox.size.map((v) => +v.toFixed(2)); }
  return out;
}
const withMesh = (res, tol = 0.02, ang = 0.08) => { if (!res.shape) throw new Error("Kein Körper vorhanden"); return meshShape(res.shape, tol, ang); };

const PROPS = { type: "object", description: "Eigenschaften des Features (siehe cad_feature_types); Zahlenfelder dürfen Ausdrücke wie \"breite/2\" oder \"2 cm\" sein", additionalProperties: true };
const TOOLS = [
  { name: "cad_new", description: "Neues leeres Projekt anlegen (optional Druckbettgröße in mm).", inputSchema: { type: "object", properties: { bedX: { type: "number" }, bedY: { type: "number" }, bedZ: { type: "number" } } },
    run: ({ bedX = 220, bedY = 220, bedZ = 250 }) => { doc = { params: [], features: [], bed: { x: bedX, y: bedY, z: bedZ } }; return "Neues Projekt."; } },
  { name: "cad_feature_types", description: "Alle Feature-Typen mit Standardwerten auflisten (box, cylinder, sketch, fillet, shell, loft, sweep, thread, draft, split, sheet, joint, …).", inputSchema: { type: "object", properties: {} },
    run: () => Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, { ...(k === "sketch" ? DEFAULTS.sketch("XY") : DEFAULTS[k]()) }])) },
  { name: "cad_add_feature", description: "Feature hinzufügen. Beispiel: type=box, props={w:40,d:30,h:20}. Skizzen: type=sketch, props={plane:'XY', dist:10, shapes:[{t:'rect',x:-10,y:-10,w:20,h:20,r:0},{t:'circ',cx:0,cy:0,r:5,hole:true}]}. op: join|cut|intersect|new.",
    inputSchema: { type: "object", properties: { type: { type: "string" }, props: PROPS, index: { type: "integer", description: "Position (0 = ganz vorn), Standard: ans Ende" } }, required: ["type"] },
    run: async ({ type, props = {}, index }) => {
      if (!DEFAULTS[type]) throw new Error("Unbekannter Typ: " + type + ". Siehe cad_feature_types.");
      const f = { id: newId(), ...(type === "sketch" ? DEFAULTS.sketch(props.plane || "XY") : DEFAULTS[type]()), ...props };
      if (index == null || index >= doc.features.length) doc.features.push(f); else doc.features.splice(Math.max(0, index), 0, f);
      const res = await build(); return { id: f.id, status: res.status[f.id], fehler: res.errors[f.id], ...summary(res) };
    } },
  { name: "cad_update_feature", description: "Eigenschaften eines Features ändern (id oder Name).", inputSchema: { type: "object", properties: { id: { type: "string" }, props: PROPS }, required: ["id", "props"] },
    run: async ({ id, props }) => { Object.assign(feat(id), props); const res = await build(); return summary(res); } },
  { name: "cad_remove_feature", description: "Feature löschen.", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    run: async ({ id }) => { const f = feat(id); doc.features.splice(doc.features.indexOf(f), 1); return summary(await build()); } },
  { name: "cad_set_param", description: "Parameter anlegen oder ändern (Felder können ihn per Namen verwenden).", inputSchema: { type: "object", properties: { name: { type: "string" }, value: { type: ["number", "string"] } }, required: ["name", "value"] },
    run: async ({ name, value }) => { const p = doc.params.find((q) => q.name === name); if (p) p.value = value; else doc.params.push({ name, value }); return summary(await build()); } },
  { name: "cad_config", description: "Konfiguration (benannter Parametersatz) anlegen/aktivieren. action: add (aus values), use (index, -1 = Basiswerte).", inputSchema: { type: "object", properties: { action: { enum: ["add", "use"] }, name: { type: "string" }, values: { type: "object" }, index: { type: "integer" } }, required: ["action"] },
    run: async ({ action, name = "Variante", values = {}, index = -1 }) => { doc.configs ||= []; if (action === "add") { doc.configs.push({ name, values }); doc.activeConfig = doc.configs.length - 1; } else doc.activeConfig = index < 0 ? null : index; return summary(await build()); } },
  { name: "cad_state", description: "Aktueller Zustand: Features mit Status/Fehlern, Parameter, Körper, Volumen, Abmessungen.", inputSchema: { type: "object", properties: {} }, run: async () => summary(await build()) },
  { name: "cad_mass", description: "Masseneigenschaften (Volumen, Masse, Oberfläche, Schwerpunkt). material: " + MATERIALS.map((m) => m[0]).join(", ") + " oder density in g/cm³.", inputSchema: { type: "object", properties: { material: { type: "string" }, density: { type: "number" } } },
    run: async ({ material = "PLA", density }) => { const res = await build(); const d = density ?? (MATERIALS.find((m) => m[0].toLowerCase() === material.toLowerCase())?.[1] ?? 1.24); return massProps(withMesh(res, 0.05, 0.1), d); } },
  { name: "cad_interference", description: "Überschneidungen zwischen den Körpern (Baugruppe) prüfen.", inputSchema: { type: "object", properties: {} }, run: async () => { const hits = checkInterference(await build()); return hits.length ? hits.map((h) => ({ ...h, volumeCm3: +(h.volume / 1000).toFixed(4) })) : "Keine Überschneidung."; } },
  { name: "cad_motion_study", description: "Parameter von..bis durchfahren (Gelenkwert) und Kollisionen je Stellung melden.", inputSchema: { type: "object", properties: { param: { type: "string" }, from: { type: "number" }, to: { type: "number" }, steps: { type: "integer" } }, required: ["param", "from", "to"] },
    run: async ({ param, from, to, steps = 12 }) => { await preloadImports(doc); return motionStudy((d) => rebuild(d), doc, param, from, to, steps).map((r) => ({ wert: r.value, kollisionen: r.hits.map((h) => `K${h.a}↔K${h.b}`) })); } },
  { name: "cad_flat_pattern", description: "Flachmuster (Abwicklung) eines Blech-Features berechnen, optional als DXF speichern.", inputSchema: { type: "object", properties: { id: { type: "string" }, path: { type: "string" } }, required: ["id"] },
    run: async ({ id, path: out }) => { const f = feat(id); if (f.type !== "sheet") throw new Error("Kein Blech-Feature"); const res = await build(); const P = res.params; const fl = sheetFlat(parsePts(f.pts), evalExpr(f.t, P), evalExpr(f.r, P), evalExpr(f.k, P), evalExpr(f.w, P)); if (out) { fs.writeFileSync(out, flatDXF(fl)); fl.datei = path.resolve(out); } return fl; } },
  { name: "cad_export", description: "Exportieren: format = stl | 3mf | step | obj | glb. path = Zieldatei.", inputSchema: { type: "object", properties: { format: { enum: ["stl", "3mf", "step", "obj", "glb"] }, path: { type: "string" } }, required: ["format", "path"] },
    run: async ({ format, path: out }) => {
      const res = await build(); if (!res.shape) throw new Error("Kein Körper vorhanden");
      let bytes;
      if (format === "step") bytes = new Uint8Array(await res.shape.blobSTEP().arrayBuffer());
      else { const m = withMesh(res); bytes = format === "stl" ? toBinarySTL(m) : format === "3mf" ? toThreeMF(m, path.basename(out)) : format === "obj" ? toOBJ(m) : toGLB(m); }
      fs.writeFileSync(out, bytes); return `${format.toUpperCase()} geschrieben: ${path.resolve(out)} (${bytes.length} Bytes)`;
    } },
  { name: "cad_slice", description: "Modell slicen und G-Code speichern. settings (optional): z. B. {layer:0.2, infill:20, walls:3, support:true, fanOn:false, nozzle:200, bed:60}.", inputSchema: { type: "object", properties: { path: { type: "string" }, settings: { type: "object", additionalProperties: true } }, required: ["path"] },
    run: async ({ path: out, settings = {} }) => { const res = await build(); const r = await slice(withMesh(res, 0.05, 0.1), { ...SLICER_DEFAULTS, bedX: doc.bed.x, bedY: doc.bed.y, ...(doc.slicer || {}), ...settings }); fs.writeFileSync(out, r.gcode); return { datei: path.resolve(out), schichten: r.count, filamentMm: Math.round(r.filamentMm), gramm: +r.grams.toFixed(1), minuten: Math.round(r.time / 60) }; } },
  { name: "cad_save", description: "Projekt als .cadlite-Datei speichern (öffnet in der CadLite-App).", inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
    run: ({ path: out }) => { fs.writeFileSync(out, JSON.stringify({ app: "CadLite", doc })); return "Gespeichert: " + path.resolve(out); } },
  { name: "cad_open", description: "Projekt aus .cadlite-Datei laden.", inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
    run: async ({ path: p }) => { const j = JSON.parse(fs.readFileSync(p, "utf8")); doc = j.doc; doc.params ||= []; doc.bed ||= { x: 220, y: 220, z: 250 }; return summary(await build()); } },
];

// ---------- JSON-RPC über stdio ----------
const send = (m) => sendRaw(JSON.stringify(m) + "\n");
async function handle(msg) {
  const { id, method, params } = msg;
  const reply = (result) => id !== undefined && send({ jsonrpc: "2.0", id, result });
  const error = (code, message) => id !== undefined && send({ jsonrpc: "2.0", id, error: { code, message } });
  try {
    if (method === "initialize") return reply({ protocolVersion: params?.protocolVersion || "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "cadlite", version: "1.2.1" } });
    if (method === "ping") return reply({});
    if (method === "tools/list") return reply({ tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
    if (method === "tools/call") {
      const t = TOOLS.find((x) => x.name === params?.name);
      if (!t) return error(-32602, "Unbekanntes Werkzeug: " + params?.name);
      try { return reply(ok(await t.run(params.arguments || {}))); } catch (e) { return reply(fail(e.message || e)); }
    }
    if (method?.startsWith("notifications/")) return;
    return error(-32601, "Methode nicht unterstützt: " + method);
  } catch (e) { error(-32603, e.message); }
}
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => { buf += c; let i; while ((i = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) { try { handle(JSON.parse(line)); } catch (e) { log("Ungültige Nachricht:", e.message); } } } });
log("CadLite MCP-Server bereit (" + TOOLS.length + " Werkzeuge)");
