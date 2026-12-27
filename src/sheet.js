// Blechteile: reine Geometrie-Mathematik (ohne OpenCascade) + Flachmuster (DXF)
// Das Profil liegt in der XZ-Ebene (x = X, y = Z) und beschreibt die MITTELLINIE des Blechs.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len = (a) => Math.hypot(a[0], a[1]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
const left = (d) => [-d[1], d[0]];

export function parsePts(text) {
  const pts = String(text ?? "").split(/\n|;/).map((l) => l.trim()).filter(Boolean)
    .map((l) => l.split(/[\s,]+/).map(Number));
  if (pts.length < 2 || pts.some((p) => p.length < 2 || p.some((v) => !isFinite(v)))) throw new Error("Blech: mindestens 2 Punkte (x z je Zeile)");
  return pts.map((p) => [p[0], p[1]]);
}

// Zerlegt die Mittellinie in Geraden und Bögen (Ecken werden mit Radius rc = r + t/2 gerundet).
export function sheetPieces(pts, t, r) {
  const rc = r + t / 2, pieces = [], bends = [];
  let cursor = pts[0];
  for (let i = 1; i < pts.length - 1; i++) {
    const d0 = unit(sub(pts[i], pts[i - 1])), d1 = unit(sub(pts[i + 1], pts[i]));
    const cr = d0[0] * d1[1] - d0[1] * d1[0], dt = d0[0] * d1[0] + d0[1] * d1[1];
    const phi = Math.atan2(Math.abs(cr), dt); // Biegewinkel 0..π
    if (phi < 1e-6) continue; // gerade durch
    const s = cr > 0 ? 1 : -1, T = rc * Math.tan(phi / 2);
    const lin = len(sub(pts[i], pts[i - 1])), lout = len(sub(pts[i + 1], pts[i]));
    if (T > lin + 1e-9 || T > lout + 1e-9) throw new Error(`Blech: Schenkel an Punkt ${i + 1} zu kurz für Radius ${r} (braucht ≥ ${T.toFixed(1)} mm)`);
    const A = [pts[i][0] - d0[0] * T, pts[i][1] - d0[1] * T];
    const B = [pts[i][0] + d1[0] * T, pts[i][1] + d1[1] * T];
    const n0 = left(d0);
    const C = [A[0] + n0[0] * s * rc, A[1] + n0[1] * s * rc];
    const u = unit(sub(pts[i], C));
    const M = [C[0] + u[0] * rc, C[1] + u[1] * rc];
    if (len(sub(A, cursor)) > 1e-9) pieces.push({ k: "line", a: cursor, b: A, d: d0 });
    pieces.push({ k: "arc", a: A, b: B, m: M, c: C, s, d0, d1, phi });
    bends.push({ phi, s });
    cursor = B;
  }
  const last = pts[pts.length - 1];
  const dl = unit(sub(last, cursor));
  if (len(sub(last, cursor)) > 1e-9) pieces.push({ k: "line", a: cursor, b: last, d: dl });
  return pieces;
}

// Punkt-Liste des geschlossenen Querschnitts: [{k:"line",to}|{k:"arc",to,mid}] ab start
export function sheetOutline(pts, t, r) {
  const pieces = sheetPieces(pts, t, r), rc = r + t / 2;
  const side = (h, list) => list.map((p) => {
    if (p.k === "line") { const n = left(p.d); return { k: "line", a: [p.a[0] + n[0] * h, p.a[1] + n[1] * h], b: [p.b[0] + n[0] * h, p.b[1] + n[1] * h] }; }
    const n0 = left(p.d0), n1 = left(p.d1), rr = rc - p.s * h;
    const u = unit(sub(p.m, p.c));
    return { k: "arc", a: [p.a[0] + n0[0] * h, p.a[1] + n0[1] * h], b: [p.b[0] + n1[0] * h, p.b[1] + n1[1] * h], m: [p.c[0] + u[0] * rr, p.c[1] + u[1] * rr] };
  });
  const fwd = side(t / 2, pieces);
  const back = side(-t / 2, pieces).reverse().map((p) => (p.k === "line" ? { k: "line", a: p.b, b: p.a } : { k: "arc", a: p.b, b: p.a, m: p.m }));
  const start = fwd[0].a, ops = [];
  for (const p of fwd) ops.push(p.k === "line" ? { k: "line", to: p.b } : { k: "arc", to: p.b, mid: p.m });
  ops.push({ k: "line", to: back[0].a });
  for (const p of back) ops.push(p.k === "line" ? { k: "line", to: p.b } : { k: "arc", to: p.b, mid: p.m });
  return { start, ops };
}

// Abwicklung: Länge entlang der neutralen Faser (K-Faktor), Biegelinien-Positionen
export function sheetFlat(pts, t, r, k = 0.44, w = 0) {
  const pieces = sheetPieces(pts, t, r), rn = r + k * t;
  let pos = 0; const bends = [];
  for (const p of pieces) {
    if (p.k === "line") pos += len(sub(p.b, p.a));
    else { const L = rn * p.phi; bends.push({ at: pos + L / 2, angle: (p.phi * 180) / Math.PI, dir: p.s > 0 ? "hoch" : "runter", from: pos, to: pos + L }); pos += L; }
  }
  return { length: pos, width: w, thickness: t, bends };
}

// einfacher DXF-Export (R12, LINE) des Flachmusters
export function flatDXF(flat) {
  const out = [];
  const line = (layer, x1, y1, x2, y2) => out.push("0", "LINE", "8", layer, "10", x1.toFixed(4), "20", y1.toFixed(4), "30", "0", "11", x2.toFixed(4), "21", y2.toFixed(4), "31", "0");
  const L = flat.length, W = flat.width || 10;
  out.push("0", "SECTION", "2", "ENTITIES");
  line("KONTUR", 0, 0, L, 0); line("KONTUR", L, 0, L, W); line("KONTUR", L, W, 0, W); line("KONTUR", 0, W, 0, 0);
  for (const b of flat.bends) line("BIEGUNG", b.at, 0, b.at, W);
  out.push("0", "ENDSEC", "0", "EOF");
  return out.join("\n") + "\n";
}
