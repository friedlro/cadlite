import initOC from "replicad-opencascadejs";
import * as R from "replicad";
import { rebuild, DEFAULTS, newId, meshShape, meshStats, evalExpr } from "../src/engine.js";
import { massProps, toOBJ, toGLB, checkInterference, motionStudy } from "../src/extras.js";
import { sheetFlat, parsePts, flatDXF } from "../src/sheet.js";
const oc = await initOC(); R.setOC(oc);
console.log("Draft-Konstruktoren:", Object.keys(oc).filter((k) => /^BRepOffsetAPI_DraftAngle/.test(k)).join(" "));
const mk = (type, over = {}) => ({ id: newId(), ...DEFAULTS[type](), ...over });
const ok = (c, m) => { console.log(c ? "OK  " : "FAIL", m); if (!c) process.exitCode = 1; };
const bbox = (s) => { const b = s.boundingBox.bounds; return b.map((p) => p.map((x) => +x.toFixed(2))); };

// Einheiten
ok(Math.abs(evalExpr("2 cm + 5", {}) - 25) < 1e-9, "Einheit cm → 25");
ok(Math.abs(evalExpr("1 in", {}) - 25.4) < 1e-9, "Einheit in → 25.4");
ok(Math.abs(evalExpr("w*2 mm", { w: 4 }) - 8) < 1e-9, "Einheit mm mit Parameter");
ok(evalExpr("sqrt(16)", {}) === 4, "Funktionen bleiben funktionsfähig");

// Konfigurationen
{
  const d = { params: [{ name: "b", value: 40 }], configs: [{ name: "klein", values: { b: 20 } }, { name: "gross", values: { b: 80 } }], activeConfig: 1, features: [mk("box", { w: "b", d: 10, h: 10 })] };
  ok(Math.abs(bbox(rebuild(d).shape)[1][0] - 40) < 0.01, "Konfiguration gross: Breite 80 (±40)");
  d.activeConfig = 0; ok(Math.abs(bbox(rebuild(d).shape)[1][0] - 10) < 0.01, "Konfiguration klein: Breite 20");
  d.activeConfig = null; ok(Math.abs(bbox(rebuild(d).shape)[1][0] - 20) < 0.01, "ohne Konfiguration: 40");
}

// Schräge
{
  const d = { params: [], features: [mk("box", { w: 40, d: 40, h: 20 }), mk("draft", { angle: 5 })] };
  const r = rebuild(d); console.log("draft errors", JSON.stringify(r.errors));
  const tn = Math.tan((5 * Math.PI) / 180); let ev = 0; for (let i = 0; i < 2000; i++) { const z = (i + 0.5) * 0.01, wv = 40 - 2 * z * tn; ev += wv * wv * 0.01; }
  const vv = meshStats(meshShape(r.shape, 0.05, 0.1)).volume;
  ok(!Object.keys(r.errors).length && Math.abs(vv - ev) / ev < 0.002, `Schräge 5°: Volumen ${vv.toFixed(0)} ≈ ${ev.toFixed(0)} (Oberseite schmaler)`);
}

// Split
{
  const d = { params: [], features: [mk("box", { w: 40, d: 40, h: 20 }), mk("split", { plane: "XY", offset: 8, keep: "both" })] };
  const r = rebuild(d); const v = r.bodyShapes.map((b) => +meshStats(meshShape(b.shape)).volume.toFixed(1));
  console.log("split errors", JSON.stringify(r.errors), "bodies", r.count, "vol", v);
  ok(r.count === 2 && Math.abs(v[0] - 40 * 40 * 12) < 1 && Math.abs(v[1] - 40 * 40 * 8) < 1, "Split in 12 mm oben + 8 mm unten");
  d.features[1].keep = "neg"; const r2 = rebuild(d); ok(Math.abs(meshStats(meshShape(r2.shape)).volume - 40 * 40 * 8) < 1, "Split behalten: unten");
}

// Blech
{
  const d = { params: [], features: [mk("sheet", { pts: "0 0\n40 0\n40 25", t: 2, r: 2, w: 30, k: 0.44 })] };
  const r = rebuild(d); console.log("sheet errors", JSON.stringify(r.errors), "bbox", JSON.stringify(bbox(r.shape)));
  const f = sheetFlat(parsePts(d.features[0].pts), 2, 2, 0.44, 30);
  console.log("flat", JSON.stringify(f));
  const mp = massProps(meshShape(r.shape, 0.05, 0.1), 7.85);
  // erwartetes Volumen = Länge(neutral)·t·w  (Bogen: Mittelfläche bei rc=3 statt rn=2.88)
  const expect = (40 - 3 + 25 - 3) * 2 * 30 + (Math.PI / 2) * 3 * 2 * 30;
  ok(!r.errors[d.features[0].id] && Math.abs(mp.volumeMm3 - expect) / expect < 0.01, `Blechvolumen ${mp.volumeMm3.toFixed(1)} ≈ ${expect.toFixed(1)}`);
  ok(Math.abs(f.length - ((37 + 22) + (Math.PI / 2) * (2 + 0.44 * 2))) < 1e-6, "Abwicklungslänge " + f.length.toFixed(2));
  ok(flatDXF(f).includes("BIEGUNG"), "DXF enthält Biegelinie");
  // U-Profil mit zwei Biegungen
  const d2 = { params: [], features: [mk("sheet", { pts: "0 20\n0 0\n50 0\n50 20", t: 1.5, r: 1.5, w: 40 })] };
  const r2 = rebuild(d2); ok(!Object.keys(r2.errors).length, "U-Blech baut ohne Fehler " + JSON.stringify(r2.errors));
  const d3 = { params: [], features: [mk("sheet", { pts: "0 0\n3 0\n3 10", t: 2, r: 5 })] };
  ok(Object.keys(rebuild(d3).errors).length === 1, "Zu kurzer Schenkel meldet Fehler");
}

// Gelenk + Interferenz + Bewegungsstudie
{
  const d = { params: [{ name: "winkel", value: 0 }], features: [
    mk("box", { x: 0, y: 0, z: 0, w: 20, d: 20, h: 20 }),
    mk("box", { op: "new", x: 15, y: 0, z: 0, w: 10, d: 10, h: 10 }),
    mk("joint", { target: 2, jtype: "rev", px: 0, py: 0, pz: 0, ax: 0, ay: 0, az: 1, value: "winkel" }),
  ] };
  const r0 = rebuild(d); ok(r0.count === 2 && checkInterference(r0).length === 0, "Baugruppe: zunächst keine Kollision");
  const rows = motionStudy((dd) => rebuild(dd), d, "winkel", 0, 180, 18);
  const hit = rows.filter((x) => x.hits.length);
  console.log("Kollision bei Winkel:", hit.map((x) => x.value).join(","));
  ok(hit.length > 0 && hit.length < rows.length, "Bewegungsstudie findet Kollisionsbereich");
  d.params[0].value = 90; const r90 = rebuild(d); const c = r90.bodyShapes.find((b) => b.no === 2).shape.boundingBox.center;
  ok(Math.abs(c[0]) < 0.01 && Math.abs(c[1] - 15) < 0.01, "Gelenk dreht Körper 2 um 90° (Mitte " + c[0].toFixed(1) + "," + c[1].toFixed(1) + ")");
  d.features[2] = mk("joint", { target: 2, jtype: "slide", ax: 1, ay: 0, az: 0, value: 15 }); d.params[0].value = 0;
  ok(Math.abs(rebuild(d).bodyShapes.find((b) => b.no === 2).shape.boundingBox.center[0] - 30) < 0.01, "Schiebegelenk +15 mm");
}

// Masseneigenschaften + Export
{
  const d = { params: [], features: [mk("box", { w: 10, d: 20, h: 30 })] };
  const m = meshShape(rebuild(d).shape); const mp = massProps(m, 1.24);
  ok(Math.abs(mp.volumeCm3 - 6) < 1e-6 && Math.abs(mp.massG - 7.44) < 1e-6, `Masse ${mp.massG.toFixed(2)} g bei ${mp.volumeCm3} cm³`);
  ok(Math.abs(mp.center[2] - 15) < 1e-6 && Math.abs(mp.areaMm2 - 2 * (200 + 300 + 600)) < 1e-6, "Schwerpunkt Z=15, Fläche 2200");
  const obj = new TextDecoder().decode(toOBJ(m)); ok(obj.includes("\nv ") && obj.includes("\nf "), "OBJ erzeugt");
  const glb = toGLB(m); const dv = new DataView(glb.buffer);
  ok(dv.getUint32(0, true) === 0x46546c67 && dv.getUint32(8, true) === glb.length, "GLB-Kopf + Länge stimmen (" + glb.length + " B)");
  // STEP-Import Rundlauf
  const stepBytes = new Uint8Array(await rebuild(d).shape.blobSTEP().arrayBuffer());
  const b64 = Buffer.from(stepBytes).toString("base64");
  const { preloadImports } = await import("../src/engine.js");
  const d2 = { params: [], features: [mk("import", { data: b64, x: 0, y: 0, z: 0 })] };
  await preloadImports(d2); const r = rebuild(d2);
  ok(!Object.keys(r.errors).length && Math.abs(meshStats(meshShape(r.shape)).volume - 6000) < 1, "STEP-Import Rundlauf: Volumen 6000 mm³ " + JSON.stringify(r.errors));
}
