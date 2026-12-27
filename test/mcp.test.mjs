// Startet den MCP-Server als Kindprozess und spricht das Protokoll über stdio
import { spawn } from "node:child_process";
import fs from "node:fs";
const srv = spawn("node", ["--experimental-default-type=module", "mcp/server.mjs"], { stdio: ["pipe", "pipe", "inherit"] });
let buf = "", waiters = new Map(), n = 0;
srv.stdout.setEncoding("utf8");
srv.stdout.on("data", (c) => { buf += c; let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiters.get(m.id)?.(m); } });
const rpc = (method, params) => new Promise((res) => { const id = ++n; waiters.set(id, res); srv.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
const call = async (name, args = {}) => { const r = await rpc("tools/call", { name, arguments: args }); const t = r.result.content[0].text; return { err: !!r.result.isError, data: (() => { try { return JSON.parse(t); } catch { return t; } })() }; };
const ok = (c, m) => { console.log(c ? "OK  " : "FAIL", m); if (!c) process.exitCode = 1; };
const init = await rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1" } });
ok(init.result.serverInfo.name === "cadlite", "initialize");
srv.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
const tools = (await rpc("tools/list", {})).result.tools; ok(tools.length >= 14, tools.length + " Werkzeuge");
await call("cad_new");
await call("cad_set_param", { name: "breite", value: 40 });
let r = await call("cad_add_feature", { type: "box", props: { w: "breite", d: 30, h: 20 } });
ok(!r.err && r.data.volumeCm3 === 24, "Quader 40×30×20 = 24 cm³ (" + r.data.volumeCm3 + ")");
r = await call("cad_add_feature", { type: "fillet", props: { r: 3, sel: "vertical" } }); ok(r.data.features[1].status === "ok", "Verrunden ok");
r = await call("cad_add_feature", { type: "sheet", props: { op: "new", pts: "0 0\n40 0\n40 25", t: 2, r: 2, w: 30 } }); ok(r.data.bodies.length === 2, "Blech als zweiter Körper");
r = await call("cad_flat_pattern", { id: r.data.id, path: "/tmp/flat.dxf" }); ok(Math.abs(r.data.length - 63.52) < 0.01 && fs.existsSync("/tmp/flat.dxf"), "Abwicklung " + r.data.length.toFixed(2));
r = await call("cad_mass", { material: "Aluminium" }); ok(r.data.massG > 60, "Masse Alu " + r.data.massG.toFixed(1) + " g");
r = await call("cad_interference"); console.log("   interferenz:", JSON.stringify(r.data).slice(0, 90));
for (const f of ["stl", "3mf", "step", "obj", "glb"]) { r = await call("cad_export", { format: f, path: "/tmp/mcp-out." + f }); ok(!r.err && fs.statSync("/tmp/mcp-out." + f).size > 500, "Export " + f); }
await call("cad_new"); await call("cad_add_feature", { type: "box", props: { w: 20, d: 20, h: 10 } });
r = await call("cad_slice", { path: "/tmp/mcp-out.gcode", settings: { fanOn: false, infill: 15 } }); ok(!r.err && r.data.schichten > 40 && !/M106 S[1-9]/.test(fs.readFileSync("/tmp/mcp-out.gcode", "utf8")), "Slice " + JSON.stringify(r.data));
r = await call("cad_save", { path: "/tmp/mcp.cadlite" }); r = await call("cad_open", { path: "/tmp/mcp.cadlite" }); ok(r.data.volumeCm3 === 4, "Speichern/Öffnen");
r = await call("cad_add_feature", { type: "gibtsnicht" }); ok(r.err, "Fehler wird als isError gemeldet");
srv.kill();
