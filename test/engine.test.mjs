import initOC from "replicad-opencascadejs";
import * as R from "replicad";
import { rebuild, DEFAULTS, newId, meshShape, meshStats, toBinarySTL, edgeDesc, faceDesc, planeFromFace } from "../src/engine.js";
import { toThreeMF } from "../src/threemf.js";
R.setOC(await initOC());
const mk = (type, over = {}) => ({ id: newId(), ...DEFAULTS[type](), ...over });
const doc = {
  params: [{ name: "breite", value: 60 }, { name: "wand", value: "breite/20" }],
  features: [
    mk("box", { w: "breite", d: 40, h: 20 }),
    mk("fillet", { r: 6, sel: "vertical" }),
    mk("shell", { t: "wand", open: "top" }),
    mk("hole", { px: 10, py: 0, pz: 0, n: [0, 0, -1], r: 3, depth: 10, csink: 5 }),
    mk("sketch", { plane: "XY", offset: 20, dist: 5, shapes: [
      { t: "rect", x: -10, y: -10, w: 20, h: 20, r: 3 }, { t: "circ", cx: 0, cy: 0, r: 5, hole: true }] }),
    mk("sketch", { plane: "XZ", offset: 0, mode: "revolve", axis: "v", shapes: [{ t: "poly", pts: [[40, 0], [45, 0], [45, 10], [40, 10]] }], op: "join" }),
    mk("mirror", { plane: "YZ" }),
    mk("linpattern", { count: 2, dx: 0, dy: 0, dz: 0 }),
    mk("circpattern", { count: 3, angle: 360 }),
    mk("scale", { s: 0.5 }),
    mk("move", { rz: 30, dx: 5 }),
    mk("place", {}),
    mk("sphere", { r: 3, z: 3, op: "cut" }),
    mk("cone", { op: "join" }),
    mk("fillet", { r: 999, sel: "all" }), // muss Fehler liefern, Rest weiterlaufen
  ],
};
const t0 = Date.now();
const res = rebuild(doc);
console.log("errors:", JSON.stringify(res.errors));
console.log("status:", Object.values(res.status).join(","));
const bb = res.shape.boundingBox.bounds; console.log("bbox", JSON.stringify(bb.map(p=>p.map(x=>+x.toFixed(2)))));
const m = meshShape(res.shape); const st = meshStats(m);
console.log("tris", st.triangles, "vol", st.volume.toFixed(1), "ms", Date.now() - t0);
console.log("stl bytes", toBinarySTL(m).length, "3mf bytes", toThreeMF(m).length);

// ---- Auswahl per Referenz (Kanten, Flächen, Fläche-als-Skizzenebene, Bohrung schräg) ----
{
  const d = { params: [{ name: "b", value: 40 }], features: [mk("box", { w: "b", d: 30, h: 20 })] };
  const base = rebuild(d, Infinity, null).shape;
  const edges = base.edges.filter((e) => { const [a, b] = [e.startPoint, e.endPoint]; return Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6 && Math.abs(a.z - b.z) > 1; });
  const refs = edges.slice(0, 2).map(edgeDesc);
  d.features.push(mk("fillet", { r: 3, sel: "picked", refs }));
  let r1 = rebuild(d); console.log("picked fillet (2 Kanten) errors:", JSON.stringify(r1.errors), "vol", r1.shape.boundingBox.bounds[1].map((x) => +x.toFixed(1)).join(","));
  d.params[0].value = 55; // Maß ändern -> Referenzen müssen weiter greifen
  let r2 = rebuild(d); console.log("nach Maßänderung errors:", JSON.stringify(r2.errors));
  // Fläche oben wählen -> Aushöhlen mit gewählter Fläche + Skizze auf der Fläche
  const top = rebuild({ ...d, features: [d.features[0]] }).shape.faces.find((f) => faceDesc(f).n[2] > 0.99);
  const fd = faceDesc(top);
  d.features.push(mk("shell", { t: 2, open: "picked", refs: [fd] }));
  let r3 = rebuild(d); console.log("shell picked errors:", JSON.stringify(r3.errors));
  const pl = planeFromFace(fd.c, fd.n);
  const d2 = { params: [], features: [mk("box", { w: 40, d: 30, h: 20 }), mk("sketch", { plane: pl, dist: 8, shapes: [{ t: "circ", cx: 0, cy: 0, r: 6 }] })] };
  const r4 = rebuild(d2); console.log("Skizze auf Fläche errors:", JSON.stringify(r4.errors), "z-max", r4.shape.boundingBox.bounds[1][2]);
  const d3 = { params: [], features: [mk("box", { w: 40, d: 30, h: 20 }), mk("hole", { px: 5, py: 0, pz: 10, n: [1, 0, 0], r: 3, depth: 12, csink: 0 })] };
  d3.features[1].px = 20; d3.features[1].pz = 10;
  const r5 = rebuild(d3); console.log("schräge Bohrung errors:", JSON.stringify(r5.errors), "vol", meshStats(meshShape(r5.shape)).volume.toFixed(0), "(voll 24000)");
}

// ---- Skizzen-Constraints ----
import { sketchEval } from "../src/engine.js";
{
  const rectPoly = (cons) => ({ t: "poly", pts: [[0, 0], [30, 2], [28, 18], [1, 20]], cons });
  const P = { breit: 50 };
  const base = [{ k: "h", s: 0 }, { k: "v", s: 1 }, { k: "h", s: 2 }, { k: "v", s: 3 }];
  // 1) Rechteck aus Constraints + Länge per Parameter
  let f = { shapes: [rectPoly([...base, { k: "len", s: 0, d: "breit" }, { k: "len", s: 1, d: 20 }, { k: "fix", p: 0, x: 0, y: 0 }])] };
  let e = sketchEval(f, P).shapes[0];
  console.log("Rechteck:", JSON.stringify(e.pts.map((p) => p.map((x) => +x.toFixed(3)))), "dof", e.dof, "err", e.err);
  // 2) Parameter ändern -> Geometrie folgt
  e = sketchEval(f, { breit: 80 }).shapes[0];
  console.log("breit=80:", JSON.stringify(e.pts.map((p) => p.map((x) => +x.toFixed(3)))));
  // 3) ohne fix: Rest-Freiheitsgrade (2 = Verschiebung)
  f = { shapes: [rectPoly([...base, { k: "len", s: 0, d: 40 }, { k: "len", s: 1, d: 20 }])] };
  e = sketchEval(f, P).shapes[0]; console.log("ohne fix dof (erwartet 2):", e.dof);
  // 4) parallel/rechtwinklig/gleich: Raute -> Quadrat
  f = { shapes: [{ t: "poly", pts: [[0, 0], [10, 1], [11, 12], [1, 10]], cons: [{ k: "perp", a: 0, b: 1 }, { k: "par", a: 0, b: 2 }, { k: "eq", a: 0, b: 1 }, { k: "len", s: 0, d: 25 }, { k: "fix", p: 0, x: 0, y: 0 }] }] };
  e = sketchEval(f, P).shapes[0]; console.log("Quadrat:", JSON.stringify(e.pts.map((p) => p.map((x) => +x.toFixed(2)))), "err", e.err);
  // 5) Widerspruch erkennen
  f = { shapes: [rectPoly([...base, { k: "len", s: 0, d: 40 }, { k: "len", s: 2, d: 55 }])] };
  e = sketchEval(f, P).shapes[0]; console.log("Widerspruch err:", e.err);
  // 6) Variablen aus anderen Formen: Kreis K1 nutzt R1_w
  f = { shapes: [{ t: "rect", x: 0, y: 0, w: 40, h: 20, r: 0 }, { t: "circ", cx: "R1_w/2", cy: "R1_h/2", r: "R1_h/4" }] };
  const ev = sketchEval(f, {}).shapes[1]; console.log("K1:", ev.cx, ev.cy, ev.r);
  // 7) Extrusion aus constraint-Skizze
  const doc = { params: [{ name: "breit", value: 50 }], features: [mk("sketch", { plane: "XY", dist: 5, shapes: [rectPoly([...base, { k: "len", s: 0, d: "breit" }, { k: "len", s: 1, d: 20 }, { k: "fix", p: 0, x: 0, y: 0 }])] })] };
  const r = rebuild(doc); const bb2 = r.shape.boundingBox.bounds; console.log("Extrusion bbox:", JSON.stringify(bb2.map((p) => p.map((x) => +x.toFixed(2)))), "errors", JSON.stringify(r.errors));
}

// ---- Mehrere Körper / Booleans
{
  const { rebuild, DEFAULTS, meshShape, meshStats } = await import("../src/engine.js");
  const mk = (t, o) => ({ id: "x" + Math.random().toString(36).slice(2), ...DEFAULTS[t](), ...o });
  const doc = { params: [], features: [
    mk("box", { w: 40, d: 40, h: 10 }),
    mk("cylinder", { op: "new", r: 8, h: 30, x: 20, y: 20, z: 0 }),
    mk("box", { op: "new", w: 10, d: 10, h: 10, x: 60, y: 0, z: 0 }),
  ]};
  let r = rebuild(doc);
  console.log("3 Körper:", JSON.stringify(r.bodies), JSON.stringify(r.errors), (meshStats(meshShape(r.shape)).volume).toFixed(0));
  doc.features.push(mk("select", { target: 2 }), mk("combine", { target: 1, cop: "cut" }));
  r = rebuild(doc);
  const m = meshStats(meshShape(r.shape));
  console.log("nach Abziehen:", JSON.stringify(r.bodies), JSON.stringify(r.errors), m.volume.toFixed(0), "erwartet", (Math.PI*64*30 - Math.PI*64*10 + 1000 ).toFixed(0));
  doc.features.push(mk("place", {}));
  r = rebuild(doc); console.log("place:", JSON.stringify(r.errors), JSON.stringify(r.shape.boundingBox.bounds));
}

// ---- Press/Pull, Loft, Sweep, Gewinde
{
  const mk2 = (t, o) => ({ id: newId(), ...DEFAULTS[t](), ...o });
  const vol = (r) => meshStats(meshShape(r.shape)).volume.toFixed(0);
  const show = (l, r) => console.log(l, JSON.stringify(r.errors), vol(r), JSON.stringify(r.shape?.boundingBox.bounds.map((b) => b.map((x) => +x.toFixed(1)))));
  show("loft:", rebuild({ params: [], features: [mk2("loft")] }));
  show("sweep poly:", rebuild({ params: [], features: [mk2("sweep")] }));
  show("sweep rect:", rebuild({ params: [], features: [mk2("sweep", { prof: "rect", pa: 6, pb: 4 })] }));
  show("feder:", rebuild({ params: [], features: [mk2("sweep", { path: "helix", hr: 10, hp: 6, hh: 30, pa: 1.5 })] }));
  show("gewinde ext:", rebuild({ params: [], features: [mk2("thread")] }));
  show("gewinde int:", rebuild({ params: [], features: [mk2("cylinder", { r: 12, h: 15, x: 0, y: 0, z: 0 }), mk2("thread", { mode: "int", r: 5, depth: 0.9 })] }));
  // Press/Pull auf Oberseite
  const b0 = rebuild({ params: [], features: [mk2("box", { w: 40, d: 30, h: 20 })] });
  const top = b0.shape.faces.find((fc) => Math.abs(fc.normalAt().z - 1) < 1e-6);
  show("pp+10:", rebuild({ params: [], features: [mk2("box", { w: 40, d: 30, h: 20 }), mk2("presspull", { dist: 10, refs: [faceDesc(top)] })] }));
  show("pp-5:", rebuild({ params: [], features: [mk2("box", { w: 40, d: 30, h: 20 }), mk2("presspull", { dist: -5, refs: [faceDesc(top)] })] }));
}
