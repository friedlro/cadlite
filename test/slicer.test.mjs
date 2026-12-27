import initOC from "replicad-opencascadejs";
import * as R from "replicad";
import { rebuild, DEFAULTS, newId, meshShape } from "../src/engine.js";
import { slice, analyzeOrientations } from "../src/slicer.js";
R.setOC(await initOC());
const mk = (t, o) => ({ id: newId(), ...DEFAULTS[t](), ...o });
const run = async (label, features, opts) => {
  const r = rebuild({ params: [], features });
  const mesh = meshShape(r.shape, 0.05, 0.1);
  const t0 = Date.now();
  const res = await slice(mesh, opts);
  const gl = res.gcode.split("\n");
  console.log(label, "Schichten", res.count, "Zeilen", gl.length, "Filament", res.filamentMm.toFixed(0), "mm", res.grams.toFixed(1), "g", "Zeit", (res.time / 60).toFixed(0), "min", Date.now() - t0, "ms");
  return res;
};
// Box 30x20x10 hohl (Schale): Volumen-Check
const solid = await run("Box", [mk("box", { w: 30, d: 20, h: 10, z: 0 })], { infill: 20 });
const types = {}; solid.layers.forEach((l) => l.paths.forEach((p) => (types[p.t] = (types[p.t] || 0) + 1)));
console.log(" Typen", JSON.stringify(types));
console.log(" erste G-Code Zeilen:", solid.gcode.split("\n").slice(16, 24).join(" | "));
await run("Zylinder mit Loch", [mk("cylinder", { r: 15, h: 12, x: 0, y: 0, z: 0 }), mk("hole", { px: 0, py: 0, pz: 12, n: [0, 0, 1], r: 4, depth: 20, csink: 0 })], {});
// Überhang: T-Form mit Stützen
const T = [mk("box", { w: 10, d: 10, h: 20 }), mk("box", { w: 40, d: 10, h: 5, z: 15 })];
const noSup = await run("T ohne Stützen", T, { support: false });
const sup = await run("T mit Stützen", T, { support: true });
console.log(" Stützen-Pfade:", sup.layers.reduce((s, l) => s + l.paths.filter((p) => p.t === "SUPPORT").length, 0), "Mehrverbrauch", (sup.grams - noSup.grams).toFixed(2), "g");
const m = meshShape(rebuild({ params: [], features: T }).shape, 0.05, 0.1);
console.log(analyzeOrientations(m).map((o) => `${o.name}: Überhang ${o.over.toFixed(0)} Kontakt ${o.contact.toFixed(0)} H ${o.height.toFixed(0)}`).join("\n"));
try { await slice(meshShape(rebuild({ params: [], features: [mk("box", { z: 5 })] }).shape), {}); } catch (e) { console.log("erwarteter Fehler:", e.message); }
