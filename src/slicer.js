// CadLite Slicer – schneidet ein Dreiecksnetz in Schichten und erzeugt Marlin-G-Code
import ClipperLib from "clipper-lib";

const S = 1000; // Clipper-Einheiten pro mm
const C = ClipperLib;

export const SLICER_DEFAULTS = {
  layer: 0.2, firstLayer: 0.28, lineWidth: 0.4, walls: 3, top: 5, bottom: 4,
  infill: 20, pattern: "grid", speed: 50, firstSpeed: 20, wallSpeed: 35, infillSpeed: 60, travelSpeed: 120,
  nozzle: 200, bed: 60, firstNozzle: 205, retract: 5, retractSpeed: 40, fanOn: true, fan: 100, fanFromLayer: 2,
  support: false, supportAngle: 50, adhesion: "skirt", brimLines: 8, filament: 1.75, flow: 100, density: 1.24,
  seam: "nearest", mesh: "load", meshSlot: 0,
};

export const DEFAULT_START = `M140 S{bed}
M104 S{firstNozzle}
G28 ; Home
{mesh}
M190 S{bed}
M109 S{firstNozzle}
G92 E0
G90
M82
G1 Z2 F600
G1 X0.1 Y20 Z0.3 F5000
G1 X0.1 Y{primeEnd} Z0.3 F1500 E15
G1 X0.4 Y{primeEnd} F5000
G1 X0.4 Y20 F1500 E30
G92 E0
G1 Z2 F600`;
export const DEFAULT_END = `M107
M104 S0
M140 S0
G91
G1 Z10 F600
G90
G1 X0 Y{bedY} F3000
M84`;
export const MESH_MODES = [["none", "Kein Mesh"], ["load", "Gespeichertes Mesh laden (M501 + M420 S1)"], ["ubl", "UBL-Mesh aus Slot laden (G29 L + M420 S1)"], ["probe", "Neu vermessen (G29)"]];
export const GCODE_VARS = "{mesh} {nozzle} {firstNozzle} {bed} {bedX} {bedY} {primeEnd} {layer}";

export const SLICER_PROFILES = {
  "Standard 0,2 mm": {},
  "Fein 0,12 mm": { layer: 0.12, firstLayer: 0.2, speed: 40, wallSpeed: 25, infillSpeed: 50, top: 7, bottom: 6 },
  "Schnell 0,28 mm": { layer: 0.28, speed: 60, wallSpeed: 45, infillSpeed: 70, top: 4, bottom: 3, walls: 2 },
  "Stabil (viel Füllung)": { walls: 4, infill: 40, top: 6, bottom: 6 },
  "Entwurf 0,32 mm": { layer: 0.32, firstLayer: 0.32, walls: 2, infill: 10, speed: 70, wallSpeed: 50, infillSpeed: 80, top: 3, bottom: 3, lineWidth: 0.45 },
};

// ---------- Clipper-Helfer ----------
const toC = (path) => path.map(([x, y]) => ({ X: Math.round(x * S), Y: Math.round(y * S) }));
const fromC = (path) => path.map((p) => [p.X / S, p.Y / S]);
const pathsFrom = (loops) => loops.map(toC);
const clone = (ps) => ps.map((p) => p.map((q) => ({ X: q.X, Y: q.Y })));

function boolean(type, subj, clip) {
  const c = new C.Clipper();
  if (subj.length) c.AddPaths(subj, C.PolyType.ptSubject, true);
  if (clip.length) c.AddPaths(clip, C.PolyType.ptClip, true);
  const sol = new C.Paths();
  c.Execute(type, sol, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  return sol;
}
const union = (a, b) => boolean(C.ClipType.ctUnion, a, b);
const diff = (a, b) => (b.length ? boolean(C.ClipType.ctDifference, a, b) : clone(a));
const inter = (a, b) => (a.length && b.length ? boolean(C.ClipType.ctIntersection, a, b) : []);

function offset(paths, d) {
  if (!paths.length) return [];
  const co = new C.ClipperOffset(2, 12);
  co.AddPaths(paths, C.JoinType.jtRound, C.EndType.etClosedPolygon);
  const sol = new C.Paths();
  co.Execute(sol, d * S);
  return sol;
}
const dropSmall = (paths, minArea) => paths.filter((p) => Math.abs(C.Clipper.Area(p)) / (S * S) >= minArea);
const area = (paths) => paths.reduce((s, p) => s + C.Clipper.Area(p), 0) / (S * S);

// ---------- Schichten aus dem Netz ----------
function sliceMesh(mesh, zs, onTri) {
  const v = mesh.vertices, t = mesh.triangles, layers = zs.map(() => []);
  const h = zs.length > 1 ? zs[1] - zs[0] : 1;
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3;
    const za = v[a + 2], zb = v[b + 2], zc = v[c + 2];
    const mn = Math.min(za, zb, zc), mx = Math.max(za, zb, zc);
    if (mx - mn < 1e-9) continue; // waagrechtes Dreieck
    // betroffene Schichten finden (zs ist nicht äquidistant in Schicht 0, daher Suche)
    let lo = 0, hi = zs.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (zs[m] < mn) lo = m + 1; else hi = m; }
    for (let k = lo; k < zs.length && zs[k] <= mx; k++) {
      const z = zs[k] + 1e-5; // Knoten exakt auf der Ebene vermeiden
      const pts = [];
      const edge = (p, q, zp, zq) => {
        if ((zp < z) !== (zq < z)) {
          const f = (z - zp) / (zq - zp);
          pts.push([v[p] + f * (v[q] - v[p]), v[p + 1] + f * (v[q + 1] - v[p + 1])]);
        }
      };
      edge(a, b, za, zb); edge(b, c, zb, zc); edge(c, a, zc, za);
      if (pts.length === 2) layers[k].push(pts);
    }
  }
  return layers;
}

function loopsFromSegments(segs) {
  const key = (p) => Math.round(p[0] * 2000) + "," + Math.round(p[1] * 2000);
  const map = new Map();
  segs.forEach((s, i) => { for (const p of s) { const k = key(p); (map.get(k) || map.set(k, []).get(k)).push(i); } });
  const used = new Uint8Array(segs.length), loops = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const loop = [segs[i][0]]; let end = segs[i][1], guard = 0;
    for (;;) {
      loop.push(end);
      const list = map.get(key(end)) || [];
      const nx = list.find((j) => !used[j]);
      if (nx == null || ++guard > 1e6) break;
      used[nx] = 1;
      const s = segs[nx];
      end = key(s[0]) === key(end) ? s[1] : s[0];
      if (key(end) === key(loop[0])) break;
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

// ---------- Linienfüllung ----------
function lineFill(region, spacing, angleDeg) {
  if (!region.length) return [];
  const a = (angleDeg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  let mnx = Infinity, mny = Infinity, mxx = -Infinity, mxy = -Infinity;
  for (const p of region) for (const q of p) { const x = q.X / S, y = q.Y / S; mnx = Math.min(mnx, x); mxx = Math.max(mxx, x); mny = Math.min(mny, y); mxy = Math.max(mxy, y); }
  const cx = (mnx + mxx) / 2, cy = (mny + mxy) / 2, R = Math.hypot(mxx - mnx, mxy - mny) / 2 + 1;
  const lines = [];
  for (let d = -R; d <= R; d += spacing) {
    const p1 = [cx + -R * ca - d * sa, cy + -R * sa + d * ca], p2 = [cx + R * ca - d * sa, cy + R * sa + d * ca];
    lines.push(toC([p1, p2]));
  }
  const c = new C.Clipper();
  c.AddPaths(lines, C.PolyType.ptSubject, false);
  c.AddPaths(region, C.PolyType.ptClip, true);
  const tree = new C.PolyTree();
  c.Execute(C.ClipType.ctIntersection, tree, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  const open = C.Clipper.OpenPathsFromPolyTree(tree).map(fromC).filter((p) => p.length >= 2);
  // Sortieren nach Abstand quer zur Linie, abwechselnde Richtung
  const key = (p) => -(p[0][0] - cx) * sa + (p[0][1] - cy) * ca;
  open.sort((m, n) => Math.round(key(m) / spacing) - Math.round(key(n) / spacing) || (m[0][0] - n[0][0]) * ca + (m[0][1] - n[0][1]) * sa);
  let flip = false, lastK = null;
  return open.map((p) => {
    const k = Math.round(key(p) / spacing);
    if (k !== lastK) { flip = !flip; lastK = k; }
    const along = (q) => q[0] * ca + q[1] * sa;
    const asc = along(p[0]) <= along(p[p.length - 1]);
    return flip === asc ? p : p.slice().reverse();
  });
}

// ---------- Hauptfunktion ----------
export async function slice(mesh, userOpts = {}, onProgress = () => {}) {
  const o = { ...SLICER_DEFAULTS, ...userOpts };
  const w = o.lineWidth, h = o.layer;
  let zmin = Infinity, zmax = -Infinity;
  for (let i = 2; i < mesh.vertices.length; i += 3) { zmin = Math.min(zmin, mesh.vertices[i]); zmax = Math.max(zmax, mesh.vertices[i]); }
  if (!(zmax - zmin > 0.01)) throw new Error("Kein Körper zum Slicen");
  if (Math.abs(zmin) > 0.05) throw new Error("Das Teil liegt nicht auf dem Druckbett (unterste Fläche bei Z=" + zmin.toFixed(2) + "). Bitte „Aufs Bett“ verwenden.");
  const height = zmax - zmin;
  const n = Math.max(1, 1 + Math.ceil((height - o.firstLayer) / h - 1e-6));
  const tops = [], zs = [];
  for (let i = 0; i < n; i++) {
    const top = i === 0 ? o.firstLayer : Math.min(o.firstLayer + i * h, height);
    const bot = i === 0 ? 0 : tops[i - 1];
    tops.push(top); zs.push(bot + (top - bot) / 2);
  }
  const segLayers = sliceMesh(mesh, zs);
  const regions = [];
  for (let i = 0; i < n; i++) {
    let reg = pathsFrom(loopsFromSegments(segLayers[i]));
    reg = reg.length ? C.Clipper.CleanPolygons(C.Clipper.SimplifyPolygons(reg, C.PolyFillType.pftEvenOdd), 0.04 * S) : [];
    regions.push(dropSmall(reg, 0.01));
    if (i % 20 === 0) { onProgress(0.15 * (i / n), "Schichten schneiden"); await tick(); }
  }

  // Wände und Füllbereiche
  const walls = [], inner = [];
  for (let i = 0; i < n; i++) {
    const ws = [];
    for (let k = 0; k < o.walls; k++) ws.push(dropSmall(offset(regions[i], -(w / 2 + k * w)), 0.02));
    walls.push(ws);
    inner.push(o.walls > 0 ? dropSmall(offset(regions[i], -(o.walls * w - 0.15 * w)), 0.05) : regions[i]);
    if (i % 10 === 0) { onProgress(0.15 + 0.2 * (i / n), "Wände berechnen"); await tick(); }
  }

  // Stützen
  const support = new Array(n).fill(null).map(() => []);
  if (o.support) {
    const reach = h * Math.tan((o.supportAngle * Math.PI) / 180);
    const ovf = new Array(n).fill(null).map(() => []);
    for (let i = 1; i < n; i++) {
      if (!regions[i].length) continue;
      let ov = diff(regions[i], offset(regions[i - 1], reach));
      ov = dropSmall(ov, 0.5);
      if (ov.length) ovf[i] = dropSmall(offset(offset(ov, -0.25), 0.25), 0.5);
    }
    let acc = [];
    for (let i = n - 1; i >= 0; i--) {
      if (i + 2 < n && ovf[i + 2].length) acc = union(acc, ovf[i + 2]);
      if (acc.length) {
        acc = diff(acc, offset(regions[i], 0.45));
        acc = dropSmall(acc, 0.3);
        support[i] = acc;
      }
      if (i % 10 === 0) { onProgress(0.35 + 0.1 * (1 - i / n), "Stützen berechnen"); await tick(); }
    }
  }

  // Haut (Boden/Decke) und dünne Füllung
  const solid = [], sparse = [];
  for (let i = 0; i < n; i++) {
    let topIn = null, botIn = null;
    for (let j = 1; j <= o.top; j++) { const r = i + j < n ? inner[i + j] : []; topIn = topIn ? inter(topIn, r) : r; if (!topIn.length) break; }
    for (let j = 1; j <= o.bottom; j++) { const r = i - j >= 0 ? inner[i - j] : []; botIn = botIn ? inter(botIn, r) : r; if (!botIn.length) break; }
    const topSolid = diff(inner[i], topIn || []), botSolid = diff(inner[i], botIn || []);
    let sol = dropSmall(union(topSolid, botSolid), 0.4);
    if (o.infill >= 100) sol = inner[i];
    solid.push(sol);
    sparse.push(dropSmall(diff(inner[i], offset(sol, 0.1)), 0.6));
    if (i % 10 === 0) { onProgress(0.45 + 0.15 * (i / n), "Boden/Decke berechnen"); await tick(); }
  }

  // Werkzeugwege je Schicht
  const layers = [];
  for (let i = 0; i < n; i++) {
    const L = { z: tops[i], paths: [] }; // paths: {t, pts, closed}
    const add = (t, pts, closed) => { if (pts.length >= 2) L.paths.push({ t, pts, closed }); };
    if (i === 0 && o.adhesion !== "none") {
      const base = union(regions[0], support[0] || []);
      if (o.adhesion === "brim") for (let k = o.brimLines - 1; k >= 0; k--) for (const p of offset(base, w / 2 + k * w + 0.1)) add("SKIRT", fromC(p), true);
      else for (let k = 1; k >= 0; k--) for (const p of offset(base, 3 + k * w)) add("SKIRT", fromC(p), true);
    }
    for (const p of support[i] || []) add("SUPPORT", fromC(p), true);
    if (support[i]?.length) {
      const sp = w / 0.18;
      for (const l of lineFill(offset(support[i], -w * 0.6), sp, i % 2 ? 135 : 45)) add("SUPPORT", l, false);
    }
    for (let k = o.walls - 1; k >= 0; k--) for (const p of walls[i][k]) add(k === 0 ? "WALL-OUTER" : "WALL-INNER", fromC(p), true);
    for (const l of lineFill(offset(solid[i], 0.05), w * 0.98, i % 2 ? 135 : 45)) add("SKIN", l, false);
    if (o.infill > 0 && sparse[i].length) {
      const dens = Math.min(1, o.infill / 100);
      if (o.pattern === "lines") for (const l of lineFill(sparse[i], w / dens, i % 2 ? 135 : 45)) add("FILL", l, false);
      else { for (const l of lineFill(sparse[i], (2 * w) / dens, 45)) add("FILL", l, false); for (const l of lineFill(sparse[i], (2 * w) / dens, 135)) add("FILL", l, false); }
    }
    layers.push(L);
    if (i % 5 === 0) { onProgress(0.6 + 0.35 * (i / n), "Werkzeugwege"); await tick(); }
  }
  onProgress(0.97, "G-Code schreiben");
  const out = buildGcode(layers, o, mesh);
  onProgress(1, "Fertig");
  return { ...out, layers, count: n, height };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

// ---------- G-Code ----------
function buildGcode(layers, o, mesh) {
  const bedX = o.bedX ?? 220, bedY = o.bedY ?? 220, offX = bedX / 2, offY = bedY / 2;
  const fa = Math.PI * (o.filament / 2) ** 2, eMm = (len, lw, lh) => (len * lw * lh * (o.flow / 100)) / fa;
  const SPEED = { "WALL-OUTER": o.wallSpeed, "WALL-INNER": o.speed, SKIN: o.speed, FILL: o.infillSpeed, SUPPORT: o.infillSpeed, SKIRT: o.firstSpeed };
  const g = [];
  const f2 = (x) => (+x).toFixed(3).replace(/\.?0+$/, "");
  const meshTxt = { none: "", load: "M501 ; gespeicherte Einstellungen/Mesh laden\nM420 S1 ; Mesh-Ausgleich aktivieren", ubl: `G29 L${o.meshSlot | 0} ; UBL-Mesh laden\nM420 S1`, probe: "G29 ; Bett vermessen\nM420 S1" }[o.mesh] ?? "";
  const sub = (t) => t.replace(/\{(\w+)\}/g, (m, k) => ({ mesh: meshTxt, nozzle: o.nozzle, firstNozzle: o.firstNozzle, bed: o.bed, bedX, bedY, primeEnd: bedY - 20, layer: o.layer })[k] ?? m);
  g.push(";FLAVOR:Marlin", ";Generiert von CadLite", `;Schichthöhe ${o.layer} mm, Wände ${o.walls}, Füllung ${o.infill} %`);
  g.push(";--- Druckstart ---", sub(o.startGcode && o.startGcode.trim() ? o.startGcode : DEFAULT_START).trim(), ";--- Ende Druckstart ---");
  let x = 0, y = 0, e = 0, retracted = false, time = 0, filament = 0;
  const px = (v) => v + offX, py = (v) => v + offY;
  const preview = []; // je Schicht: {t, pts[]} (Extrusion) + Reisen
  const moveTo = (nx, ny, speed, extrude, lw, lh, type) => {
    const d = Math.hypot(nx - x, ny - y); if (d < 1e-6) return;
    if (extrude) {
      const de = eMm(d, lw, lh); e += de; filament += de;
      g.push(`G1 X${f2(px(nx))} Y${f2(py(ny))} E${f2(e)} F${Math.round(speed * 60)}`);
    } else g.push(`G1 X${f2(px(nx))} Y${f2(py(ny))} F${Math.round(speed * 60)}`);
    time += d / Math.max(5, speed) * 1.08; x = nx; y = ny;
  };
  const retract = (r) => { if (r && !retracted && o.retract > 0) { e -= o.retract; g.push(`G1 E${f2(e)} F${o.retractSpeed * 60}`); retracted = true; time += 0.3; } else if (!r && retracted) { e += o.retract; g.push(`G1 E${f2(e)} F${o.retractSpeed * 60}`); retracted = false; time += 0.3; } };
  let prevZ = 0.3;
  layers.forEach((L, li) => {
    const lh = li === 0 ? L.z : L.z - layers[li - 1].z, lw = li === 0 ? o.lineWidth * 1.1 : o.lineWidth;
    g.push(`;LAYER:${li}`);
    if (li === 1) g.push(`M104 S${o.nozzle}`);
    if (li === 0 && (!o.fanOn || !(o.fan > 0))) g.push("M107 ; Bauteillüfter aus");
    if (o.fanOn && li === o.fanFromLayer - 1 && o.fan > 0) g.push(`M106 S${Math.round((o.fan / 100) * 255)}`);
    retract(true); g.push(`G1 Z${f2(L.z)} F600`); prevZ = L.z;
    const pl = { z: L.z, items: [] };
    let first = true;
    // Reihenfolge innerhalb gleicher Typen: nächster Nachbar
    const groups = []; for (const p of L.paths) { const gl = groups[groups.length - 1]; if (gl && gl.t === p.t) gl.list.push(p); else groups.push({ t: p.t, list: [p] }); }
    for (const grp of groups) {
      g.push(`;TYPE:${grp.t}`);
      const list = grp.list.slice();
      while (list.length) {
        let bi = 0, bd = Infinity, brev = false, bstart = 0;
        list.forEach((p, i) => {
          if (p.closed) { p.pts.forEach((q, k) => { const d = Math.hypot(q[0] - x, q[1] - y); if (d < bd) { bd = d; bi = i; bstart = k; brev = false; } }); }
          else { const d1 = Math.hypot(p.pts[0][0] - x, p.pts[0][1] - y), d2 = Math.hypot(p.pts[p.pts.length - 1][0] - x, p.pts[p.pts.length - 1][1] - y); if (d1 < bd) { bd = d1; bi = i; brev = false; } if (d2 < bd) { bd = d2; bi = i; brev = true; } }
        });
        const p = list.splice(bi, 1)[0];
        let pts = p.pts;
        if (p.closed) { const m = pts.length; const body = pts.slice(); if (body.length > 1 && body[0][0] === body[m - 1][0] && body[0][1] === body[m - 1][1]) body.pop(); pts = body.slice(bstart).concat(body.slice(0, bstart)); pts.push(pts[0]); }
        else if (brev) pts = pts.slice().reverse();
        const travel = Math.hypot(pts[0][0] - x, pts[0][1] - y);
        if (first || travel > 0.01) {
          if (travel > 1.5) retract(true);
          if (travel > 0.01) { pl.items.push({ t: "TRAVEL", pts: [[x, y], [pts[0][0], pts[0][1]]] }); moveTo(pts[0][0], pts[0][1], o.travelSpeed, false); }
          retract(false);
        }
        first = false;
        const sp = li === 0 ? o.firstSpeed : SPEED[grp.t] || o.speed;
        for (let k = 1; k < pts.length; k++) moveTo(pts[k][0], pts[k][1], sp, true, lw, lh, grp.t);
        pl.items.push({ t: grp.t, pts });
      }
    }
    preview.push(pl);
  });
  retract(true);
  g.push(";--- Druckende ---", sub(o.endGcode && o.endGcode.trim() ? o.endGcode : DEFAULT_END).trim(), `;Filament: ${f2(filament)} mm`);
  const grams = (filament * fa * o.density) / 1000;
  return { gcode: g.join("\n") + "\n", time, filamentMm: filament, grams, preview };
}

// ---------- Orientierung ----------
export const ORIENTATIONS = [
  { rx: 0, ry: 0, name: "wie gezeichnet", f: (x, y, z) => [x, y, z] },
  { rx: 180, ry: 0, name: "auf den Kopf gedreht", f: (x, y, z) => [x, -y, -z] },
  { rx: 90, ry: 0, name: "um X 90° gekippt", f: (x, y, z) => [x, -z, y] },
  { rx: -90, ry: 0, name: "um X −90° gekippt", f: (x, y, z) => [x, z, -y] },
  { rx: 0, ry: 90, name: "um Y 90° gekippt", f: (x, y, z) => [z, y, -x] },
  { rx: 0, ry: -90, name: "um Y −90° gekippt", f: (x, y, z) => [-z, y, x] },
];
export function analyzeOrientations(mesh, angle = 50) {
  const v = mesh.vertices, t = mesh.triangles, lim = -Math.cos(((90 - angle) * Math.PI) / 180) ;
  return ORIENTATIONS.map((o) => {
    const P = (i) => o.f(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]);
    let zmin = Infinity, zmax = -Infinity;
    for (let i = 0; i < v.length; i += 3) { const z = o.f(v[i], v[i + 1], v[i + 2])[2]; zmin = Math.min(zmin, z); zmax = Math.max(zmax, z); }
    let over = 0, contact = 0;
    for (let i = 0; i < t.length; i += 3) {
      const a = P(t[i]), b = P(t[i + 1]), c = P(t[i + 2]);
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.hypot(nx, ny, nz); if (l < 1e-12) continue;
      const ar = l / 2, ncz = nz / l, zlow = Math.min(a[2], b[2], c[2]);
      if (ncz < lim && zlow > zmin + 0.05) over += ar;
      else if (ncz < -0.99 && zlow <= zmin + 0.05) contact += ar;
    }
    return { ...o, over, contact, height: zmax - zmin };
  });
}
