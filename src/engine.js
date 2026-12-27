// CadLite Engine: parametrische Feature-Historie auf Basis von replicad / OpenCascade
import * as R from "replicad";
import { sheetOutline, sheetFlat, parsePts } from "./sheet.js";

export const PLANES = ["XY", "XZ", "YZ"];

// ---------- Ausdrücke / Parameter ----------
const MATH_NAMES = ["sin", "cos", "tan", "asin", "acos", "atan", "sqrt", "abs", "min", "max", "pow", "round", "floor", "ceil", "PI", "atan2", "log", "exp"];

const UNITS = { mm: 1, cm: 10, m: 1000, in: 25.4, inch: 25.4, ft: 304.8, deg: 1, rad: 180 / Math.PI };
export function evalExpr(v, params = {}) {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  const src = String(v ?? "").trim().replace(/,/g, ".");
  if (src === "") return 0;
  if (/^-?\d+(\.\d+)?$/.test(src)) return parseFloat(src);
  // Einheiten: 10 cm, 2 in, 45 deg, 1.5 rad  -> mm bzw. Grad
  const usrc = src.replace(/(\d+(?:\.\d+)?|\))\s*(mm|cm|m|inch|in|ft|deg|rad)\b(?![\w(])/g, (_, a, u) => a + "*" + UNITS[u]);
  if (usrc !== src) return evalExpr(usrc, params);
  // nur Zahlen, Namen, Operatoren erlauben
  if (!/^[\w\s+\-*/%().^]*$/.test(src)) throw new Error(`Ungültiger Ausdruck: ${src}`);
  const pnames = Object.keys(params);
  const vals = pnames.map((n) => evalExpr(params[n], {}));
  const mathVals = MATH_NAMES.map((n) => Math[n] ?? Math.PI);
  const code = src.replace(/\^/g, "**");
  let res;
  try {
    res = new Function(...pnames, ...MATH_NAMES, `"use strict"; return (${code});`)(...vals, ...mathVals);
  } catch (e) {
    throw new Error(`Ausdruck "${src}": ${e.message}`);
  }
  if (typeof res !== "number" || !isFinite(res)) throw new Error(`Ausdruck "${src}" ergibt keine Zahl`);
  return res;
}

// ---------- Ebenen (Name oder freie Ebene {o, x, n}) ----------
const PRESETS = {
  XY: { o: [0, 0, 0], x: [1, 0, 0], n: [0, 0, 1] },
  XZ: { o: [0, 0, 0], x: [1, 0, 0], n: [0, -1, 0] },
  YZ: { o: [0, 0, 0], x: [0, 1, 0], n: [1, 0, 0] },
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function resolvePlane(pl) {
  const b = typeof pl === "string" ? PRESETS[pl] || PRESETS.XY : pl;
  const n = norm(b.n), x = norm(b.x);
  return { o: b.o, x, n, y: cross(n, x) };
}
export function planeLabel(pl) { return typeof pl === "string" ? pl : "Fläche"; }
export function planeToWorld(plane, u, v, off = 0) {
  const p = resolvePlane(plane);
  return [0, 1, 2].map((i) => p.o[i] + p.x[i] * u + p.y[i] * v + p.n[i] * off);
}
export function worldToPlane(plane, w) {
  const p = resolvePlane(plane);
  const r = [w[0] - p.o[0], w[1] - p.o[1], w[2] - p.o[2]];
  return [dot(r, p.x), dot(r, p.y)];
}
export function planeNormal(plane) { return resolvePlane(plane).n; }

// Ebene aus einer angeklickten, ebenen Fläche (Ursprung = Projektion des Weltursprungs)
export function planeFromFace(c, n) {
  n = norm(n);
  const x = Math.abs(n[2]) > 0.99 ? [1, 0, 0] : norm(cross([0, 0, 1], n));
  const k = dot(n, c);
  return { o: [n[0] * k, n[1] * k, n[2] * k], x, n };
}

// ---------- Topologie-Referenzen (Kanten/Flächen) ----------
export const edgeDesc = (e) => { const p = e.pointAt(0.5); return { c: [p.x, p.y, p.z], l: e.length }; };
export const faceDesc = (f) => { const c = f.center, n = f.normalAt(); return { c: [c.x, c.y, c.z], n: [n.x, n.y, n.z] }; };
function diag(shape) { const [a, b] = shape.boundingBox.bounds; return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); }

// liefert pro Referenz den hashCode des passenden Elements (oder null)
export function matchEdges(shape, refs) {
  const els = shape.edges.map((e) => ({ h: e.hashCode, ...edgeDesc(e) }));
  const tol = Math.max(0.5, diag(shape) * 0.12), used = new Set();
  return (refs || []).map((r) => {
    let best = null, bc = Infinity;
    for (const e of els) { if (used.has(e.h)) continue; const c = d3(e.c, r.c) + Math.abs(e.l - r.l) * 0.3; if (c < bc) { bc = c; best = e; } }
    if (best && d3(best.c, r.c) < tol) { used.add(best.h); return best.h; }
    return null;
  });
}
export function matchFaces(shape, refs) {
  const els = shape.faces.map((f) => ({ h: f.hashCode, ...faceDesc(f) }));
  const dg = diag(shape), tol = Math.max(0.5, dg * 0.12), used = new Set();
  return (refs || []).map((r) => {
    let best = null, bc = Infinity;
    for (const e of els) { if (used.has(e.h)) continue; const c = d3(e.c, r.c) + (1 - dot(e.n, r.n)) * dg * 0.5; if (c < bc) { bc = c; best = e; } }
    if (best && bc < tol) { used.add(best.h); return best.h; }
    return null;
  });
}

// ---------- Standard-Features ----------
let _id = 1;
export const newId = () => "f" + Date.now().toString(36) + (_id++).toString(36);

export const DEFAULTS = {
  box: () => ({ type: "box", name: "Quader", x: 0, y: 0, z: 0, w: 40, d: 30, h: 20, op: "join" }),
  cylinder: () => ({ type: "cylinder", name: "Zylinder", x: 0, y: 0, z: 0, r: 10, h: 30, op: "join" }),
  sphere: () => ({ type: "sphere", name: "Kugel", x: 0, y: 0, z: 10, r: 10, op: "join" }),
  cone: () => ({ type: "cone", name: "Kegel", x: 0, y: 0, z: 0, r1: 15, r2: 5, h: 25, op: "join" }),
  sketch: (plane = "XY") => ({ type: "sketch", name: "Skizze", plane, offset: 0, shapes: [], mode: "extrude", dist: 10, symmetric: false, axis: "v", op: "join" }),
  fillet: () => ({ type: "fillet", name: "Verrunden", r: 2, sel: "picked", refs: [] }),
  chamfer: () => ({ type: "chamfer", name: "Fase", r: 1, sel: "picked", refs: [] }),
  shell: () => ({ type: "shell", name: "Aushöhlen", t: 2, open: "picked", refs: [] }),
  hole: () => ({ type: "hole", name: "Bohrung", px: 0, py: 0, pz: 0, n: null, r: 3, depth: 10, csink: 0 }),
  mirror: () => ({ type: "mirror", name: "Spiegeln", plane: "YZ", join: true }),
  linpattern: () => ({ type: "linpattern", name: "Lineares Muster", count: 3, dx: 20, dy: 0, dz: 0 }),
  circpattern: () => ({ type: "circpattern", name: "Rundes Muster", count: 6, angle: 360, cx: 0, cy: 0 }),
  move: () => ({ type: "move", name: "Verschieben/Drehen", dx: 0, dy: 0, dz: 0, rx: 0, ry: 0, rz: 0 }),
  scale: () => ({ type: "scale", name: "Skalieren", s: 1.0, sx: 1, sy: 1, sz: 1 }),
  place: () => ({ type: "place", name: "Auf Druckbett legen", center: true }),
  presspull: () => ({ type: "presspull", name: "Press/Pull", refs: [], dist: 5 }),
  loft: () => ({ type: "loft", name: "Loft", op: "join", s1t: "rect", s1a: 30, s1b: 20, z1: 0, s2t: "circ", s2a: 8, s2b: 8, z2: 25, cx: 0, cy: 0, cx2: 0, cy2: 0, ruled: false }),
  sweep: () => ({ type: "sweep", name: "Sweep", op: "join", prof: "circ", pa: 4, pb: 3, path: "poly", pts: "0 0 0\n0 0 40\n30 0 40\n30 30 40", hr: 10, hp: 6, hh: 30 }),
  thread: () => ({ type: "thread", name: "Gewinde", op: "join", mode: "ext", x: 0, y: 0, z: 0, r: 5, pitch: 1.5, len: 15, depth: 0.9 }),
  combine: () => ({ type: "combine", name: "Kombinieren", target: 1, cop: "fuse" }),
  select: () => ({ type: "select", name: "Körper wählen", target: 1 }),
  draft: () => ({ type: "draft", name: "Schräge", sel: "sides", refs: [], angle: 3, neutral: 0, dir: "z" }),
  split: () => ({ type: "split", name: "Teilen", plane: "XY", offset: 10, keep: "both" }),
  sheet: () => ({ type: "sheet", name: "Blech", op: "join", pts: "0 0\n40 0\n40 25", t: 2, r: 2, w: 30, k: 0.44 }),
  joint: () => ({ type: "joint", name: "Gelenk", target: 2, jtype: "rev", px: 0, py: 0, pz: 0, ax: 0, ay: 0, az: 1, value: 0 }),
  import: () => ({ type: "import", name: "Import", op: "join", data: "", x: 0, y: 0, z: 0 }),
};

// ---------- STEP-Import: wird einmal asynchron geladen und dann zwischengespeichert ----------
const IMPORTS = new Map();
export async function preloadImports(doc) {
  for (const f of doc.features) {
    if (f.type !== "import" || !f.data) continue;
    const key = f.id + ":" + f.data.length;
    if (IMPORTS.has(key)) continue;
    const bin = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
    IMPORTS.set(key, await R.importSTEP(new Blob([bin])));
  }
}

// ---------- Hilfsfunktionen ----------
const bb = (shape) => {
  const [a, b] = shape.boundingBox.bounds;
  return { min: a, max: b, size: [b[0] - a[0], b[1] - a[1], b[2] - a[2]] };
};

function combine(cur, tool, op) {
  if (!cur) return tool;
  if (op === "cut") return cur.cut(tool);
  if (op === "intersect") return cur.intersect(tool);
  return cur.fuse(tool);
}

function edgeFilter(sel, shape) {
  const { min, max } = bb(shape);
  switch (sel) {
    case "vertical": return (e) => e.inDirection("Z");
    case "dirx": return (e) => e.inDirection("X");
    case "diry": return (e) => e.inDirection("Y");
    case "horizontal": return (e) => e.either([(f) => f.inDirection("X"), (f) => f.inDirection("Y")]);
    case "top": return (e) => e.inPlane("XY", max[2]);
    case "bottom": return (e) => e.inPlane("XY", min[2]);
    case "topbottom": return (e) => e.either([(f) => f.inPlane("XY", max[2]), (f) => f.inPlane("XY", min[2])]);
    default: return undefined;
  }
}

// ---------- Skizzen-Constraints (Linienzüge) ----------
// Constraints: {k:'h'|'v'|'len'|'par'|'perp'|'eq'|'fix', s|a|b|p, d|x|y}
function solvePoly(s, ctx) {
  const n = s.pts.length, cons = (s.cons || []).filter((c) => c);
  const z0 = s.pts.flatMap((p) => [p[0], p[1]]);
  if (!cons.length) return { pts: s.pts.map((p) => [p[0], p[1]]), dof: 2 * n, err: null };
  const ev = cons.map((c) => c.k === "len" ? { ...c, d: evalExpr(c.d, ctx) } : c.k === "fix" ? { ...c, x: evalExpr(c.x, ctx), y: evalExpr(c.y, ctx) } : c);
  const seg = (z, i) => { const a = i % n, b = (i + 1) % n; return [z[2 * b] - z[2 * a], z[2 * b + 1] - z[2 * a + 1]]; };
  const res = (z) => {
    const r = [];
    for (const c of ev) {
      if (c.k === "h") r.push(seg(z, c.s)[1]);
      else if (c.k === "v") r.push(seg(z, c.s)[0]);
      else if (c.k === "len") r.push(Math.hypot(...seg(z, c.s)) - c.d);
      else if (c.k === "fix") r.push(z[2 * c.p] - c.x, z[2 * c.p + 1] - c.y);
      else {
        const A = seg(z, c.a), B = seg(z, c.b), la = Math.hypot(...A) || 1e-9, lb = Math.hypot(...B) || 1e-9;
        if (c.k === "par") r.push((A[0] * B[1] - A[1] * B[0]) / (la * lb));
        else if (c.k === "perp") r.push((A[0] * B[0] + A[1] * B[1]) / (la * lb));
        else if (c.k === "eq") r.push(la - lb);
      }
    }
    return r;
  };
  const jac = (z) => {
    const r0 = res(z), J = r0.map(() => new Array(z.length).fill(0));
    for (let j = 0; j < z.length; j++) {
      const h = 1e-6 * Math.max(1, Math.abs(z[j])), zp = z.slice(); zp[j] += h;
      const r1 = res(zp); for (let i = 0; i < r0.length; i++) J[i][j] = (r1[i] - r0[i]) / h;
    }
    return { r: r0, J };
  };
  // Beweglichkeit: erster Punkt bewegt sich kaum, damit Maße vom Startpunkt aus „wachsen“
  const mob = z0.map((_, i) => (i < 2 ? 0.05 : 1));
  const solveLin = (A, b) => { // Gauß mit Teilpivotisierung
    const m = b.length, M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < m; c++) {
      let p = c; for (let i = c + 1; i < m; i++) if (Math.abs(M[i][c]) > Math.abs(M[p][c])) p = i;
      [M[c], M[p]] = [M[p], M[c]]; const d = M[c][c]; if (Math.abs(d) < 1e-14) continue;
      for (let i = 0; i < m; i++) if (i !== c) { const f = M[i][c] / d; if (f) for (let j = c; j <= m; j++) M[i][j] -= f * M[c][j]; }
    }
    return M.map((row, i) => (Math.abs(row[i]) < 1e-14 ? 0 : row[m] / row[i]));
  };
  let z = z0.slice(), ok = false;
  for (let it = 0; it < 80; it++) {
    const { r, J } = jac(z);
    if (Math.max(0, ...r.map(Math.abs)) < 1e-9) { ok = true; break; }
    const m = r.length;
    const A = Array.from({ length: m }, (_, i) => Array.from({ length: m }, (_, k) => { let t = 0; for (let j = 0; j < z.length; j++) t += J[i][j] * mob[j] * J[k][j]; return t + (i === k ? 1e-10 : 0); }));
    const y = solveLin(A, r);
    for (let j = 0; j < z.length; j++) { let t = 0; for (let i = 0; i < m; i++) t += J[i][j] * y[i]; z[j] -= mob[j] * t; }
  }
  const { r, J } = jac(z);
  if (!ok && Math.max(0, ...r.map(Math.abs)) > 1e-6) return { pts: s.pts.map((p) => [p[0], p[1]]), dof: 2 * n, err: "Constraints widersprüchlich oder nicht lösbar" };
  // Rang -> Freiheitsgrade
  const M = J.map((row) => row.slice()); let rank = 0;
  for (let c = 0; c < z.length && rank < M.length; c++) {
    let p = rank; for (let i = rank + 1; i < M.length; i++) if (Math.abs(M[i][c]) > Math.abs(M[p][c])) p = i;
    if (Math.abs(M[p][c]) < 1e-5) continue;
    [M[rank], M[p]] = [M[p], M[rank]];
    for (let i = rank + 1; i < M.length; i++) { const f = M[i][c] / M[rank][c]; for (let j = c; j < z.length; j++) M[i][j] -= f * M[rank][j]; }
    rank++;
  }
  return { pts: Array.from({ length: n }, (_, i) => [z[2 * i], z[2 * i + 1]]), dof: 2 * n - rank, err: null };
}

// Auswertung aller Formen einer Skizze; jede Form bekommt einen Namen (R1, K1, V1, L1) und stellt
// ihre Maße als Variablen bereit (z. B. R1_w, K1_r), die in späteren Ausdrücken nutzbar sind.
const AUTO = { rect: "R", circ: "K", ngon: "V", poly: "L" };
export function sketchEval(f, P) {
  const ctx = { ...P }, cnt = {}, shapes = [];
  for (const s of f.shapes) {
    const k = AUTO[s.t]; if (!k) continue;
    cnt[k] = (cnt[k] || 0) + 1;
    const name = s.nm || k + cnt[k], E = (v) => evalExpr(v, ctx);
    const e = { src: s, t: s.t, name, hole: !!s.hole, err: null };
    const set = (key, v) => { e[key] = v; ctx[`${name}_${key}`] = v; };
    if (s.t === "rect") { set("x", E(s.x)); set("y", E(s.y)); set("w", E(s.w)); set("h", E(s.h)); set("r", E(s.r ?? 0)); }
    else if (s.t === "circ") { set("cx", E(s.cx)); set("cy", E(s.cy)); set("r", E(s.r)); }
    else if (s.t === "ngon") { set("cx", E(s.cx)); set("cy", E(s.cy)); set("r", E(s.r)); set("n", E(s.n)); }
    else if (s.t === "poly") {
      const r = solvePoly(s, ctx); e.pts = r.pts; e.dof = r.dof; e.err = r.err;
      r.pts.forEach((p, i) => { const q = r.pts[(i + 1) % r.pts.length]; ctx[`${name}_len${i}`] = Math.hypot(q[0] - p[0], q[1] - p[1]); });
    }
    shapes.push(e);
  }
  return { shapes, ctx };
}

function buildSketchDrawing(f, P) {
  let solid = null;
  const holes = [];
  for (const e of sketchEval(f, P).shapes) {
    let d;
    if (e.t === "rect") {
      const { w, h, x, y } = e;
      const r = Math.min(e.r, Math.min(Math.abs(w), Math.abs(h)) / 2 - 0.001);
      if (!w || !h) throw new Error(`${e.name}: Breite/Höhe 0`);
      d = (r > 0 ? R.drawRoundedRectangle(Math.abs(w), Math.abs(h), r) : R.drawRectangle(Math.abs(w), Math.abs(h))).translate(x + w / 2, y + h / 2);
    } else if (e.t === "circ") {
      if (e.r <= 0) throw new Error(`${e.name}: Radius ≤ 0`);
      d = R.drawCircle(e.r).translate(e.cx, e.cy);
    } else if (e.t === "ngon") {
      if (e.r <= 0) throw new Error(`${e.name}: Radius ≤ 0`);
      d = R.drawPolysides(e.r, Math.max(3, Math.round(e.n))).translate(e.cx, e.cy);
    } else if (e.t === "poly") {
      if (e.pts.length < 3) continue;
      if (e.err) throw new Error(`${e.name}: ${e.err}`);
      let pen = R.draw(e.pts[0]);
      for (let i = 1; i < e.pts.length; i++) pen = pen.lineTo(e.pts[i]);
      d = pen.close();
    } else continue;
    if (e.hole) holes.push(d);
    else solid = solid ? solid.fuse(d) : d;
  }
  if (!solid) return null;
  for (const h of holes) solid = solid.cut(h);
  return solid;
}

// ---------- Feature anwenden ----------
export function applyFeature(cur, f, P) {
  const N = (k) => evalExpr(f[k], P);
  switch (f.type) {
    case "box": {
      const w = N("w"), d = N("d"), h = N("h");
      if (w <= 0 || d <= 0 || h <= 0) throw new Error("Maße müssen > 0 sein");
      const s = R.makeBaseBox(w, d, h).translate(N("x"), N("y"), N("z"));
      return combine(cur, s, f.op);
    }
    case "cylinder": {
      if (N("r") <= 0 || N("h") <= 0) throw new Error("Radius/Höhe müssen > 0 sein");
      const s = R.makeCylinder(N("r"), N("h"), [N("x"), N("y"), N("z")], [0, 0, 1]);
      return combine(cur, s, f.op);
    }
    case "sphere": {
      if (N("r") <= 0) throw new Error("Radius muss > 0 sein");
      const s = R.makeSphere(N("r")).translate(N("x"), N("y"), N("z"));
      return combine(cur, s, f.op);
    }
    case "cone": {
      const r1 = N("r1"), r2 = N("r2"), h = N("h");
      if (r1 < 0 || r2 < 0 || h <= 0 || r1 + r2 <= 0) throw new Error("Ungültige Kegelmaße");
      const s = R.draw([0, 0]).lineTo([r1, 0]).lineTo([r2, h]).lineTo([0, h]).close()
        .sketchOnPlane("XZ").revolve([0, 0, 1]).translate(N("x"), N("y"), N("z"));
      return combine(cur, s, f.op);
    }
    case "sketch": {
      const dr = buildSketchDrawing(f, P);
      if (!dr) return cur; // leere Skizze
      const off = N("offset");
      const pl = resolvePlane(f.plane);
      let s;
      if (f.mode === "revolve") {
        const axis = f.axis === "u" ? pl.x : pl.y;
        const org = planeToWorld(f.plane, 0, 0, off);
        s = dr.sketchOnPlane(new R.Plane(org, pl.x, pl.n)).revolve(axis, { origin: org });
      } else {
        const dist = N("dist");
        if (!dist) throw new Error("Extrusionslänge ist 0");
        const sgn = Math.sign(dist), len = Math.abs(dist);
        // negative Länge = entgegen der Ebenennormalen
        const start = f.symmetric ? off - len / 2 : sgn < 0 ? off - len : off;
        s = dr.sketchOnPlane(new R.Plane(planeToWorld(f.plane, 0, 0, start), pl.x, pl.n)).extrude(len);
      }
      return combine(cur, s, f.op);
    }
    case "presspull": {
      if (!cur) throw new Error("Kein Körper vorhanden");
      const dist = N("dist");
      if (!f.refs?.length) throw new Error("Keine Fläche gewählt – „Fläche wählen“ klicken");
      if (!dist) throw new Error("Abstand ist 0");
      const hs = matchFaces(cur, f.refs);
      if (hs.includes(null)) throw new Error("Gewählte Fläche nicht mehr gefunden – bitte neu wählen");
      const faces = cur.faces.filter((fc) => hs.includes(fc.hashCode));
      const tools = faces.map((fc) => {
        if (!/plane/i.test(String(fc.geomType))) throw new Error("Press/Pull geht nur mit ebenen Flächen");
        const n = fc.normalAt();
        return R.basicFaceExtrusion(fc, new R.Vector([n.x * dist, n.y * dist, n.z * dist]));
      });
      let res = cur;
      for (const t of tools) res = dist > 0 ? res.fuse(t) : res.cut(t);
      return res;
    }
    case "loft": {
      const mkSec = (t, a, b, cx, cy, z) => {
        if (t === "circ") { if (a <= 0) throw new Error("Loft: Radius muss > 0 sein"); return R.drawCircle(a).translate(cx, cy).sketchOnPlane("XY", z); }
        if (t === "ngon") { if (a <= 0) throw new Error("Loft: Radius muss > 0 sein"); return R.drawPolysides(a, Math.max(3, Math.round(b))).translate(cx, cy).sketchOnPlane("XY", z); }
        if (a <= 0 || b <= 0) throw new Error("Loft: Breite/Tiefe müssen > 0 sein");
        return R.drawRectangle(a, b).translate(cx, cy).sketchOnPlane("XY", z);
      };
      const z1 = N("z1"), z2 = N("z2");
      if (z1 === z2) throw new Error("Loft: Höhen der beiden Profile sind gleich");
      const a = mkSec(f.s1t, N("s1a"), N("s1b"), N("cx"), N("cy"), z1);
      const b = mkSec(f.s2t, N("s2a"), N("s2b"), N("cx2"), N("cy2"), z2);
      const s = a.loftWith(b, { ruled: !!f.ruled });
      return combine(cur, s, f.op);
    }
    case "sweep": {
      let spine, start, dir;
      if (f.path === "helix") {
        const hr = N("hr"), hp = N("hp"), hh = N("hh");
        if (hr <= 0 || hp <= 0 || hh <= 0) throw new Error("Schraubenlinie: Radius, Steigung und Höhe müssen > 0 sein");
        spine = R.makeHelix(hp, hh, hr);
        const al = Math.atan2(hp, 2 * Math.PI * hr);
        start = [hr, 0, 0]; dir = [0, Math.cos(al), Math.sin(al)];
      } else {
        const pts = String(f.pts || "").split(/[\n;]+/).map((l) => l.trim()).filter(Boolean).map((l) => {
          const t = l.split(/[\s,]+/).filter(Boolean);
          if (t.length !== 3) throw new Error("Pfad: jede Zeile braucht 3 Werte „x y z“ (Zeile: " + l + ")");
          return t.map((e) => evalExpr(e, P));
        });
        if (pts.length < 2) throw new Error("Pfad braucht mindestens 2 Punkte");
        const edges = [];
        for (let i = 0; i < pts.length - 1; i++) { if (d3(pts[i], pts[i + 1]) < 1e-6) throw new Error("Pfad: zwei gleiche Punkte hintereinander"); edges.push(R.makeLine(pts[i], pts[i + 1])); }
        spine = R.assembleWire(edges); start = pts[0]; dir = norm([pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]]);
      }
      const pa = N("pa"), pb = N("pb");
      if (pa <= 0 || (f.prof === "rect" && pb <= 0)) throw new Error("Profilmaße müssen > 0 sein");
      let prof;
      if (f.prof === "rect") {
        const ref = Math.abs(dir[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
        const xd = norm(cross(ref, dir));
        prof = R.drawRectangle(pa, pb).sketchOnPlane(new R.Plane(start, xd, dir)).wire;
      } else prof = R.assembleWire([R.makeCircle(pa, start, dir)]);
      const s = R.genericSweep(prof, spine, { transitionMode: "round", frenet: f.path === "helix" });
      return combine(cur, s, f.op);
    }
    case "thread": {
      const r = N("r"), pitch = N("pitch"), len = N("len"), depth = N("depth");
      if (r <= 0 || pitch <= 0 || len <= 0 || depth <= 0) throw new Error("Gewinde: alle Maße müssen > 0 sein");
      if (depth >= r) throw new Error("Gewindetiefe muss kleiner als der Radius sein");
      if (pitch * 0.9 < depth) throw new Error("Gewindetiefe zu groß für diese Steigung");
      const ov = 0.2, hw = pitch * 0.42;
      const helix = R.makeHelix(pitch, len + 2 * pitch, r - depth / 2, [0, 0, -pitch]);
      const tri = R.draw([r - depth - ov, -hw]).lineTo([r, -hw * 0.12]).lineTo([r, hw * 0.12]).lineTo([r - depth - ov, hw]).close().sketchOnPlane("XZ", 0);
      let ridge = R.genericSweep(tri.wire.translate(0, 0, -pitch), helix, { frenet: true });
      ridge = ridge.intersect(R.makeCylinder(r + 1, len, [0, 0, 0], [0, 0, 1]));
      const at = (sh) => sh.translate(N("x"), N("y"), N("z"));
      if (f.mode === "int") {
        if (!cur) throw new Error("Kein Körper vorhanden – Innengewinde schneidet in einen Körper mit Bohrung (Radius = Nennradius − Tiefe)");
        return cur.cut(at(ridge));
      }
      const core = R.makeCylinder(r - depth, len, [0, 0, 0], [0, 0, 1]);
      return combine(cur, at(core.fuse(ridge)), f.op);
    }
    case "fillet":
    case "chamfer": {
      if (!cur) throw new Error("Kein Körper vorhanden");
      const r = N("r");
      if (r <= 0) throw new Error("Radius muss > 0 sein");
      let flt;
      if (f.sel === "picked") {
        if (!f.refs?.length) throw new Error("Keine Kanten gewählt – „Kanten wählen“ klicken");
        const hs = matchEdges(cur, f.refs);
        if (hs.includes(null)) throw new Error(`${hs.filter((h) => h == null).length} gewählte Kante(n) nicht mehr gefunden – bitte neu wählen`);
        const set = new Set(hs);
        flt = (e) => e.when(({ element }) => set.has(element.hashCode));
      } else flt = edgeFilter(f.sel, cur);
      return f.type === "fillet" ? cur.fillet(r, flt) : cur.chamfer(r, flt);
    }
    case "shell": {
      if (!cur) throw new Error("Kein Körper vorhanden");
      const { min, max } = bb(cur);
      const t = N("t");
      if (t <= 0) throw new Error("Wandstärke muss > 0 sein");
      let flt;
      if (f.open === "picked") {
        if (!f.refs?.length) throw new Error("Keine offene Fläche gewählt – „Flächen wählen“ klicken");
        const hs = matchFaces(cur, f.refs);
        if (hs.includes(null)) throw new Error("Gewählte Fläche nicht mehr gefunden – bitte neu wählen");
        const set = new Set(hs);
        flt = (x) => x.when(({ element }) => set.has(element.hashCode));
      } else flt = f.open === "bottom" ? (x) => x.inPlane("XY", min[2])
        : f.open === "both" ? (x) => x.either([(y) => y.inPlane("XY", min[2]), (y) => y.inPlane("XY", max[2])])
        : (x) => x.inPlane("XY", max[2]);
      const v0 = R.measureVolume(cur);
      const res = cur.shell(t, flt);
      if (R.measureVolume(res) > v0 - 1e-6) throw new Error("Aushöhlen hat keine Wirkung: OpenCascade kann neben verrundeten Kanten nicht aushöhlen. Tipp: Aushöhlen VOR dem Verrunden einfügen (▲/▼ im Verlauf).");
      return res;
    }
    case "hole": {
      if (!cur) throw new Error("Kein Körper vorhanden");
      const r = N("r"), depth = N("depth"), cs = N("csink");
      if (!f.n) throw new Error("Noch keine Position – „Auf Fläche platzieren“ klicken");
      if (r <= 0 || depth <= 0) throw new Error("Radius/Tiefe müssen > 0 sein");
      const n = norm(f.n), p = [N("px"), N("py"), N("pz")];
      // Werkzeug lokal entlang +Z bauen (Oberfläche bei z=0, nach unten gebohrt) ...
      let tool = R.makeCylinder(r, depth + 1, [0, 0, -depth], [0, 0, 1]);
      if (cs > r) {
        const h = cs - r;
        tool = tool.fuse(R.draw([0, 0]).lineTo([cs, 0]).lineTo([r, -h]).lineTo([0, -h]).close().sketchOnPlane("XZ").revolve([0, 0, 1]));
      }
      // ... dann auf die Flächennormale drehen und verschieben
      const ax = cross([0, 0, 1], n), ang = (Math.acos(Math.max(-1, Math.min(1, n[2]))) * 180) / Math.PI;
      if (Math.hypot(...ax) > 1e-9) tool = tool.rotate(ang, [0, 0, 0], norm(ax));
      else if (n[2] < 0) tool = tool.rotate(180, [0, 0, 0], [1, 0, 0]);
      return cur.cut(tool.translate(p[0], p[1], p[2]));
    }
    case "mirror": {
      if (!cur) throw new Error("Kein Körper vorhanden");
      const m = cur.clone().mirror(f.plane);
      return f.join ? cur.fuse(m) : m;
    }
    case "linpattern": {
      if (!cur) throw new Error("Kein Körper vorhanden");
      const n = Math.round(N("count"));
      if (n < 1 || n > 200) throw new Error("Anzahl 1–200");
      let res = cur.clone();
      for (let i = 1; i < n; i++) res = res.fuse(cur.clone().translate(N("dx") * i, N("dy") * i, N("dz") * i));
      cur.delete?.();
      return res;
    }
    case "circpattern": {
      if (!cur) throw new Error("Kein Körper vorhanden");
      const n = Math.round(N("count")), ang = N("angle");
      if (n < 1 || n > 200) throw new Error("Anzahl 1–200");
      const step = Math.abs(ang) >= 360 ? ang / n : n > 1 ? ang / (n - 1) : 0;
      let res = cur.clone();
      for (let i = 1; i < n; i++) res = res.fuse(cur.clone().rotate(step * i, [N("cx"), N("cy"), 0], [0, 0, 1]));
      cur.delete?.();
      return res;
    }
    case "move": {
      if (!cur) throw new Error("Kein Körper vorhanden");
      let s = cur;
      if (N("rx")) s = s.rotate(N("rx"), [0, 0, 0], [1, 0, 0]);
      if (N("ry")) s = s.rotate(N("ry"), [0, 0, 0], [0, 1, 0]);
      if (N("rz")) s = s.rotate(N("rz"), [0, 0, 0], [0, 0, 1]);
      return s.translate(N("dx"), N("dy"), N("dz"));
    }
    case "scale": {
      if (!cur) throw new Error("Kein Körper vorhanden");
      const s = N("s");
      if (s <= 0) throw new Error("Faktor muss > 0 sein");
      const { min, max } = bb(cur);
      const c = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, min[2]];
      return cur.scale(s, c);
    }
    case "place": {
      if (!cur) throw new Error("Kein Körper vorhanden");
      const { min, max } = bb(cur);
      const cx = f.center ? -(min[0] + max[0]) / 2 : 0;
      const cy = f.center ? -(min[1] + max[1]) / 2 : 0;
      return cur.translate(cx, cy, -min[2]);
    }
    case "draft": {
      if (!cur) throw new Error("Kein Körper vorhanden");
      const ang = N("angle");
      if (!ang) throw new Error("Winkel ist 0");
      const oc = R.getOC();
      const dv = f.dir === "x" ? [1, 0, 0] : f.dir === "y" ? [0, 1, 0] : [0, 0, 1];
      let faces;
      if (f.sel === "picked") {
        if (!f.refs?.length) throw new Error("Keine Fläche gewählt – „Fläche wählen“ klicken");
        const hs = matchFaces(cur, f.refs);
        if (hs.includes(null)) throw new Error("Gewählte Fläche nicht mehr gefunden – bitte neu wählen");
        faces = cur.faces.filter((fc) => hs.includes(fc.hashCode));
      } else {
        faces = cur.faces.filter((fc) => { const n = fc.normalAt(); return Math.abs(n.x * dv[0] + n.y * dv[1] + n.z * dv[2]) < 0.02 && /plane|cylinder|cone/i.test(String(fc.geomType)); });
      }
      if (!faces.length) throw new Error("Keine passenden Flächen");
      const dir = new oc.gp_Dir(...dv);
      const neutral = new oc.gp_Pln(new oc.gp_Pnt(dv[0] * N("neutral"), dv[1] * N("neutral"), dv[2] * N("neutral")), dir);
      const d = new oc.BRepOffsetAPI_DraftAngle(cur.wrapped);
      for (const fc of faces) if (!d.Add(fc.wrapped, dir, (ang * Math.PI) / 180, neutral, true)) { /* einzelne Fläche nicht schrägbar */ }
      d.Build(new oc.Message_ProgressRange());
      if (!d.IsDone()) throw new Error("Schräge nicht möglich (Winkel zu groß oder Fläche ungeeignet)");
      return R.cast(d.Shape());
    }
    case "sheet": {
      const t = N("t"), r = N("r"), w = N("w");
      if (t <= 0 || w <= 0 || r < 0) throw new Error("Blech: Dicke und Breite müssen > 0 sein");
      const pts = parsePts(f.pts), o = sheetOutline(pts, t, r);
      let dr = R.draw(o.start);
      for (const op of o.ops) dr = op.k === "line" ? dr.lineTo(op.to) : dr.threePointsArcTo(op.to, op.mid);
      const s = dr.close().sketchOnPlane("XZ").extrude(w).translate(0, w, 0);
      return combine(cur, s, f.op);
    }
    case "import": {
      const sh = IMPORTS.get(f.id + ":" + (f.data || "").length);
      if (!sh) throw new Error("Import: Datei nicht geladen (STEP-Datei neu importieren)");
      return combine(cur, sh.clone().translate(N("x"), N("y"), N("z")), f.op);
    }
    default:
      throw new Error("Unbekanntes Feature: " + f.type);
  }
}

export function friendlyError(e) {
  if (e && e.message && !/WebAssembly/.test(String(e))) return e.message;
  return "Geometrie-Operation nicht möglich (Radius/Wandstärke zu groß oder Kanten ungeeignet)";
}

// ---------- Komplettes Modell neu aufbauen ----------
export function rebuild(doc, upTo = Infinity, captureBefore = null) {
  const P = {};
  // Parameter in Reihenfolge auswerten (spätere dürfen frühere nutzen)
  const errors = {};
  const cfg = doc.configs?.[doc.activeConfig ?? -1]?.values || {};
  for (const p of doc.params || []) {
    try { P[p.name] = evalExpr(p.name in cfg ? cfg[p.name] : p.value, P); } catch (e) { errors["param:" + p.name] = e.message; P[p.name] = 0; }
  }
  let cur = null, base = null, curNo = 0, nextNo = 1;
  let stash = []; // {no, shape} – weitere Körper
  const status = {}, bodyNo = {};
  const BODY_TYPES = ["box", "cylinder", "sphere", "cone", "sketch", "sheet", "import"];
  const allShapes = () => [cur, ...stash.map((b2) => b2.shape)].filter(Boolean);
  doc.features.forEach((f, i) => {
    if (f.suppressed || i > upTo) return;
    if (captureBefore && f.id === captureBefore && cur) base = cur.clone();
    try {
      if (f.op === "new" && BODY_TYPES.includes(f.type)) {
        const s2 = applyFeature(null, f, P);
        if (s2) {
          if (cur) stash.push({ no: curNo, shape: cur });
          cur = s2; curNo = nextNo++; bodyNo[f.id] = curNo;
        }
      } else if (f.type === "combine" || f.type === "select") {
        const t = Math.round(evalExpr(f.target, P));
        const k = stash.findIndex((b2) => b2.no === t);
        if (k < 0) throw new Error(t === curNo ? "Körper " + t + " ist bereits aktiv" : "Körper " + t + " gibt es nicht");
        const other = stash.splice(k, 1)[0];
        if (f.type === "select") { stash.push({ no: curNo, shape: cur }); cur = other.shape; curNo = other.no; }
        else {
          if (!cur) throw new Error("Kein aktiver Körper");
          const op = f.cop || "fuse";
          const res = op === "cut" ? cur.cut(other.shape) : op === "intersect" ? cur.intersect(other.shape) : cur.fuse(other.shape);
          cur = res;
        }
      } else if (f.type === "split") {
        if (!cur) throw new Error("Kein Körper vorhanden");
        const { min, max } = bb(cur), L = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) * 3 + 100;
        const pl = resolvePlane(f.plane), off = evalExpr(f.offset, P);
        const half = (neg) => {
          let h = R.makeBaseBox(L, L, L);
          if (neg) h = h.rotate(180, [0, 0, 0], [1, 0, 0]);
          const n = pl.n, ax = cross([0, 0, 1], n);
          if (Math.hypot(...ax) > 1e-9) h = h.rotate((Math.acos(Math.max(-1, Math.min(1, n[2]))) * 180) / Math.PI, [0, 0, 0], norm(ax));
          else if (n[2] < 0) h = h.rotate(180, [0, 0, 0], [1, 0, 0]);
          const o = f.plane && typeof f.plane !== "string" ? pl.o : [0, 0, 0];
          return h.translate(o[0] + n[0] * off, o[1] + n[1] * off, o[2] + n[2] * off);
        };
        const keep = f.keep || "both";
        const pos = keep !== "neg" ? cur.clone().intersect(half(false)) : null;
        const neg = keep !== "pos" ? cur.clone().intersect(half(true)) : null;
        if (keep === "pos") cur = pos; else if (keep === "neg") cur = neg;
        else { cur = pos; stash.push({ no: nextNo++, shape: neg }); }
      } else if (f.type === "joint") {
        const t = Math.round(evalExpr(f.target, P)), val = evalExpr(f.value, P);
        const o = [evalExpr(f.px, P), evalExpr(f.py, P), evalExpr(f.pz, P)], ax = norm([evalExpr(f.ax, P), evalExpr(f.ay, P), evalExpr(f.az, P)]);
        const mv = (sh) => (f.jtype === "slide" ? sh.translate(ax[0] * val, ax[1] * val, ax[2] * val) : sh.rotate(val, o, ax));
        if (t === curNo) cur = mv(cur);
        else { const k = stash.findIndex((b2) => b2.no === t); if (k < 0) throw new Error("Körper " + t + " gibt es nicht"); stash[k] = { no: t, shape: mv(stash[k].shape) }; }
      } else if (f.type === "place" && stash.length) {
        const all = allShapes(); let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
        for (const sh of all) { const { min, max } = bb(sh); for (let q = 0; q < 3; q++) { mn[q] = Math.min(mn[q], min[q]); mx[q] = Math.max(mx[q], max[q]); } }
        const dx = f.center ? -(mn[0] + mx[0]) / 2 : 0, dy = f.center ? -(mn[1] + mx[1]) / 2 : 0, dz = -mn[2];
        cur = cur.translate(dx, dy, dz);
        stash = stash.map((b2) => ({ no: b2.no, shape: b2.shape.translate(dx, dy, dz) }));
      } else {
        cur = applyFeature(cur, f, P);
        if (cur && !curNo) { curNo = nextNo++; bodyNo[f.id] = curNo; }
      }
      status[f.id] = "ok";
    } catch (e) {
      status[f.id] = "error";
      errors[f.id] = friendlyError(e);
    }
  });
  const parts = allShapes();
  const shape = parts.length > 1 ? R.makeCompound(parts.map((q) => q.clone())) : cur;
  const bodyShapes = [cur ? { no: curNo, shape: cur } : null, ...stash].filter(Boolean);
  return { shape, bodyShapes, errors, status, params: P, base, bodyNo, count: nextNo - 1, bodies: [curNo ? { no: curNo, active: true } : null, ...stash.map((b2) => ({ no: b2.no }))].filter(Boolean) };
}

// ---------- Mesh ----------
export function meshShape(shape, tol = 0.1, ang = 0.2) {
  const m = shape.mesh({ tolerance: tol, angularTolerance: ang });
  const e = shape.meshEdges({ tolerance: tol, angularTolerance: ang });
  return { vertices: m.vertices, normals: m.normals, triangles: m.triangles, lines: e.lines, faceGroups: m.faceGroups, edgeGroups: e.edgeGroups };
}

export function meshStats(mesh) {
  const v = mesh.vertices, t = mesh.triangles;
  let vol = 0;
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3;
    vol += (v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1])
      - v[a + 1] * (v[b] * v[c + 2] - v[b + 2] * v[c])
      + v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c])) / 6;
  }
  return { volume: Math.abs(vol), triangles: t.length / 3 };
}

// ---------- Export: binärer STL ----------
export function toBinarySTL(mesh) {
  const v = mesh.vertices, t = mesh.triangles, n = t.length / 3;
  const buf = new ArrayBuffer(84 + n * 50);
  const dv = new DataView(buf);
  const head = "CadLite STL";
  for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i));
  dv.setUint32(80, n, true);
  let o = 84;
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3;
    const ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2];
    const wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    for (const val of [nx, ny, nz, v[a], v[a + 1], v[a + 2], v[b], v[b + 1], v[b + 2], v[c], v[c + 1], v[c + 2]]) {
      dv.setFloat32(o, val, true); o += 4;
    }
    dv.setUint16(o, 0, true); o += 2;
  }
  return new Uint8Array(buf);
}
