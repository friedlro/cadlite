import { slice, SLICER_DEFAULTS, SLICER_PROFILES, analyzeOrientations, DEFAULT_START, DEFAULT_END, GCODE_VARS, MESH_MODES } from "./slicer.js";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import initOC from "replicad-opencascadejs";
import * as R from "replicad";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { preloadImports, rebuild, meshShape, meshStats, toBinarySTL, DEFAULTS, newId, evalExpr, planeToWorld, worldToPlane, planeNormal, planeFromFace, matchEdges, matchFaces, edgeDesc, faceDesc, sketchEval } from "./engine.js";
import { massProps, MATERIALS, toOBJ, toGLB, checkInterference, motionStudy } from "./extras.js";
import { sheetFlat, parsePts, flatDXF } from "./sheet.js";
import { toThreeMF } from "./threemf.js";

// ------------------------------------------------------------------ Helfer
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e[k] = v;
    else if (v !== undefined && v !== false) e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
}
const fmt = (n, d = 1) => (Math.round(n * 10 ** d) / 10 ** d).toString();
const api = window.cadAPI || null;

// ------------------------------------------------------------------ Schema
const OPS = [["join", "Hinzufügen"], ["cut", "Abziehen"], ["intersect", "Schnittmenge"], ["new", "Neuer Körper"]];
const bodyOpts = () => { const n = Math.max(1, lastRes?.count || 1), act = lastRes?.bodies?.find((b) => b.active)?.no; return Array.from({ length: n }, (_, i) => [String(i + 1), `Körper ${i + 1}${act === i + 1 ? " (aktiv)" : ""}`]); };
const PROF_OPTS = [["rect", "Rechteck"], ["circ", "Kreis"], ["ngon", "Vieleck"]];
const PLANE_OPTS = [["XY", "XY · Grundfläche"], ["XZ", "XZ · Vorne"], ["YZ", "YZ · Seite"]];
const SEL_OPTS = [["picked", "Auswahl per Klick"], ["all", "Alle Kanten"], ["top", "Obere Kanten"], ["bottom", "Untere Kanten"], ["topbottom", "Obere + untere"], ["vertical", "Senkrechte Kanten"], ["horizontal", "Waagrechte Kanten"], ["dirx", "Kanten in X"], ["diry", "Kanten in Y"]];
const SCHEMA = {
  box: { label: "Quader", icon: "▭", f: [["x", "X (Mitte)", "n"], ["y", "Y (Mitte)", "n"], ["z", "Z (unten)", "n"], ["w", "Breite X", "n"], ["d", "Tiefe Y", "n"], ["h", "Höhe Z", "n"], ["op", "Operation", "s", OPS]] },
  cylinder: { label: "Zylinder", icon: "⬭", f: [["x", "X (Mitte)", "n"], ["y", "Y (Mitte)", "n"], ["z", "Z (unten)", "n"], ["r", "Radius", "n"], ["h", "Höhe", "n"], ["op", "Operation", "s", OPS]] },
  sphere: { label: "Kugel", icon: "●", f: [["x", "X (Mitte)", "n"], ["y", "Y (Mitte)", "n"], ["z", "Z (Mitte)", "n"], ["r", "Radius", "n"], ["op", "Operation", "s", OPS]] },
  cone: { label: "Kegel", icon: "▲", f: [["x", "X (Mitte)", "n"], ["y", "Y (Mitte)", "n"], ["z", "Z (unten)", "n"], ["r1", "Radius unten", "n"], ["r2", "Radius oben", "n"], ["h", "Höhe", "n"], ["op", "Operation", "s", OPS]] },
  sketch: { label: "Skizze", icon: "✏️", f: (f) => [["plane", "Ebene", "plane"], ["offset", "Abstand zur Ebene", "n"],
    ...(f.mode === "revolve" ? [["axis", "Drehachse", "s", [["v", "Vertikal (V)"], ["u", "Horizontal (U)"]]]] : [["dist", "Länge (− = umgekehrt)", "n"], ["symmetric", "Beidseitig", "b"]]),
    ["op", "Operation", "s", OPS]] },
  fillet: { label: "Verrunden", icon: "◜", f: [["r", "Radius", "n"], ["sel", "Kanten", "s", SEL_OPTS]] },
  chamfer: { label: "Fase", icon: "◿", f: [["r", "Breite", "n"], ["sel", "Kanten", "s", SEL_OPTS]] },
  shell: { label: "Aushöhlen", icon: "◻", f: [["t", "Wandstärke", "n"], ["open", "Offene Seite", "s", [["picked", "Auswahl per Klick"], ["top", "Oben"], ["bottom", "Unten"], ["both", "Oben + unten"]]]] },
  hole: { label: "Bohrung", icon: "◎", f: [["px", "Position X", "n"], ["py", "Position Y", "n"], ["pz", "Position Z", "n"], ["r", "Radius", "n"], ["depth", "Tiefe", "n"], ["csink", "Senkung (Radius)", "n"]] },
  mirror: { label: "Spiegeln", icon: "⇋", f: [["plane", "Spiegelebene", "s", PLANE_OPTS], ["join", "Mit Original vereinen", "b"]] },
  linpattern: { label: "Lineares Muster", icon: "⋯", f: [["count", "Anzahl", "n"], ["dx", "Abstand X", "n"], ["dy", "Abstand Y", "n"], ["dz", "Abstand Z", "n"]] },
  circpattern: { label: "Rundes Muster", icon: "✲", f: [["count", "Anzahl", "n"], ["angle", "Winkel °", "n"], ["cx", "Mitte X", "n"], ["cy", "Mitte Y", "n"]] },
  move: { label: "Verschieben/Drehen", icon: "✥", f: [["dx", "Δ X", "n"], ["dy", "Δ Y", "n"], ["dz", "Δ Z", "n"], ["rx", "Drehen X °", "n"], ["ry", "Drehen Y °", "n"], ["rz", "Drehen Z °", "n"]] },
  scale: { label: "Skalieren", icon: "⤢", f: [["s", "Faktor", "n"]] },
  presspull: { label: "Press/Pull", icon: "⇕", f: [["dist", "Abstand (− = eindrücken)", "n"]] },
  loft: { label: "Loft", icon: "⏢", f: (f) => [["s1t", "Profil unten", "s", PROF_OPTS], ["s1a", f.s1t === "rect" ? "Breite X" : "Radius", "n"], ...(f.s1t !== "circ" ? [["s1b", f.s1t === "rect" ? "Tiefe Y" : "Ecken", "n"]] : []), ["z1", "Höhe unten", "n"], ["cx", "Mitte X unten", "n"], ["cy", "Mitte Y unten", "n"],
    ["s2t", "Profil oben", "s", PROF_OPTS], ["s2a", f.s2t === "rect" ? "Breite X" : "Radius", "n"], ...(f.s2t !== "circ" ? [["s2b", f.s2t === "rect" ? "Tiefe Y" : "Ecken", "n"]] : []), ["z2", "Höhe oben", "n"], ["cx2", "Mitte X oben", "n"], ["cy2", "Mitte Y oben", "n"], ["ruled", "Gerade Kanten (ohne Rundung)", "b"], ["op", "Operation", "s", OPS]] },
  sweep: { label: "Sweep", icon: "➰", f: (f) => [["prof", "Profil", "s", [["circ", "Kreis"], ["rect", "Rechteck"]]], ["pa", f.prof === "rect" ? "Profil Breite" : "Profil Radius", "n"], ...(f.prof === "rect" ? [["pb", "Profil Höhe", "n"]] : []),
    ["path", "Pfad", "s", [["poly", "Linienzug (Punkte)"], ["helix", "Schraubenlinie (Feder)"]]],
    ...(f.path === "helix" ? [["hr", "Wendel-Radius", "n"], ["hp", "Steigung", "n"], ["hh", "Höhe", "n"]] : [["pts", "Punkte (x y z je Zeile)", "ta"]]), ["op", "Operation", "s", OPS]] },
  thread: { label: "Gewinde", icon: "🔩", f: [["mode", "Art", "s", [["ext", "Außengewinde (Bolzen)"], ["int", "Innengewinde (in Bohrung schneiden)"]]], ["x", "X (Mitte)", "n"], ["y", "Y (Mitte)", "n"], ["z", "Z (unten)", "n"], ["r", "Nennradius", "n"], ["pitch", "Steigung", "n"], ["len", "Länge", "n"], ["depth", "Gewindetiefe", "n"], ["op", "Operation (Außen)", "s", OPS]] },
  combine: { label: "Kombinieren", icon: "⊕", f: () => [["target", "Mit Körper", "s", bodyOpts()], ["cop", "Aktiver Körper …", "s", [["fuse", "vereinigen"], ["cut", "minus gewählter Körper"], ["intersect", "Schnittmenge"]]]] },
  select: { label: "Körper wählen", icon: "☝", f: () => [["target", "Aktiver Körper", "s", bodyOpts()]] },
  draft: { label: "Schräge", icon: "◢", f: (f) => [["sel", "Flächen", "s", [["sides", "Alle Seitenflächen"], ["picked", "Auswahl per Klick"]]], ["angle", "Winkel ° (+ = oben schmaler)", "n"], ["dir", "Entformrichtung", "s", [["z", "Z (hoch)"], ["x", "X"], ["y", "Y"]]], ["neutral", "Neutrale Ebene (Höhe)", "n"]] },
  split: { label: "Teilen", icon: "✂️", f: [["plane", "Ebene", "plane"], ["offset", "Abstand zur Ebene", "n"], ["keep", "Behalten", "s", [["both", "Beide (zwei Körper)"], ["pos", "Seite in Normalenrichtung (z. B. oben)"], ["neg", "Gegenseite (z. B. unten)"]]]] },
  sheet: { label: "Blech", icon: "🔧", f: [["pts", "Mittellinie (x z je Zeile)", "ta"], ["t", "Blechdicke", "n"], ["r", "Innerer Biegeradius", "n"], ["w", "Breite (Y)", "n"], ["k", "K-Faktor (Abwicklung)", "n"], ["op", "Operation", "s", OPS]] },
  joint: { label: "Gelenk", icon: "🦾", f: (f) => [["target", "Körper", "s", bodyOpts()], ["jtype", "Art", "s", [["rev", "Drehgelenk"], ["slide", "Schiebegelenk"]]], ["value", f.jtype === "slide" ? "Weg (mm)" : "Winkel °", "n"],
    ["px", "Drehpunkt X", "n"], ["py", "Drehpunkt Y", "n"], ["pz", "Drehpunkt Z", "n"], ["ax", "Achse X", "n"], ["ay", "Achse Y", "n"], ["az", "Achse Z", "n"]] },
  import: { label: "Import (STEP)", icon: "⤵", f: [["x", "Versatz X", "n"], ["y", "Versatz Y", "n"], ["z", "Versatz Z", "n"], ["op", "Operation", "s", OPS]] },
  place: { label: "Aufs Druckbett", icon: "⤓", f: [["center", "Mittig auf Bett", "b"]] },
};
const iconOf = (f) => (f.type === "sketch" && f.mode === "revolve" ? "🌀" : SCHEMA[f.type]?.icon || "•");

// ------------------------------------------------------------------ Dokument / Verlauf
const DEFAULT_BED = { x: 220, y: 220, z: 250 }; // Creality Ender 3
let doc = { params: [], features: [], bed: { ...DEFAULT_BED } };
let sel = null;           // ausgewählte Feature-ID
let fileName = null;      // Dateiname (nur Anzeige)
let filePath = null;
let dirty = false;
const undoStack = [], redoStack = [];
let lastSnapKey = "", lastSnapAt = 0;

function snapshot(key = "") {
  const now = Date.now();
  if (key && key === lastSnapKey && now - lastSnapAt < 1200) { lastSnapAt = now; return; }
  lastSnapKey = key; lastSnapAt = now;
  undoStack.push(JSON.stringify(doc));
  if (undoStack.length > 100) undoStack.shift();
  redoStack.length = 0;
  setDirty(true);
}
function setDirty(v) { dirty = v; document.title = `CadLite – ${fileName || "Unbenannt"}${dirty ? " *" : ""}`; }
function undo() { if (!undoStack.length) return; redoStack.push(JSON.stringify(doc)); doc = JSON.parse(undoStack.pop()); afterDocReplace(); }
function redo() { if (!redoStack.length) return; undoStack.push(JSON.stringify(doc)); doc = JSON.parse(redoStack.pop()); afterDocReplace(); }
function afterDocReplace() {
  if (pick) exitPick(true);
  if (!doc.features.find((f) => f.id === sel)) sel = null;
  if (sketch && !doc.features.find((f) => f.id === sketch.fid)) exitSketch();
  rebuildBed(); renderAll(); scheduleRebuild(); setDirty(true);
}
const feat = (id) => doc.features.find((f) => f.id === id);

// ------------------------------------------------------------------ Three.js Szene
THREE.Object3D.DEFAULT_UP.set(0, 0, 1);
const canvas = $("#gl");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setClearColor(0x14171b);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 5000);
camera.position.set(140, -190, 130);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = false;
controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
controls.target.set(0, 0, 10);
controls.addEventListener("change", requestRender);
canvas.addEventListener("pointerdown", (e) => { if (e.button === 1) controls.mouseButtons.MIDDLE = e.shiftKey ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN; }, true);
scene.add(new THREE.HemisphereLight(0xffffff, 0x3a4660, 1.15));
const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(120, -160, 240); scene.add(sun);
const fill = new THREE.DirectionalLight(0x9fb8ff, 0.5); fill.position.set(-200, 120, 60); scene.add(fill);

let renderQueued = false;
function requestRender() { if (renderQueued) return; renderQueued = true; requestAnimationFrame(() => { renderQueued = false; renderer.render(scene, camera); }); }
const fatMats = [];
function resize() {
  const v = $("#view"), w = v.clientWidth, h = v.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); fatMats.forEach((m) => m.resolution.set(w, h)); requestRender(); if (typeof positionDims === "function") positionDims();
}
new ResizeObserver(resize).observe($("#view"));

// Achsen
const axes = new THREE.Group();
for (const [dir, col] of [[[1, 0, 0], 0xe5484d], [[0, 1, 0], 0x46c46b], [[0, 0, 1], 0x4a8dff]]) {
  const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(...dir).multiplyScalar(40)]);
  axes.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: col })));
}
scene.add(axes);

// Druckbett
const bedGroup = new THREE.Group(); scene.add(bedGroup);
function rebuildBed() {
  bedGroup.clear();
  const { x: bx, y: by, z: bz } = doc.bed;
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(bx, by), new THREE.MeshBasicMaterial({ color: 0x1b222b, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
  plate.position.z = -0.05; bedGroup.add(plate);
  const minor = [], major = [];
  for (let x = -Math.floor(bx / 20) * 10; x <= bx / 2 + 0.01; x += 10) (Math.round(x) % 50 === 0 ? major : minor).push(x, -by / 2, 0, x, by / 2, 0);
  for (let y = -Math.floor(by / 20) * 10; y <= by / 2 + 0.01; y += 10) (Math.round(y) % 50 === 0 ? major : minor).push(-bx / 2, y, 0, bx / 2, y, 0);
  const mk = (arr, col, op) => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3)); return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: op })); };
  bedGroup.add(mk(minor, 0x2d3641, 1), mk(major, 0x3f4c5c, 1));
  const o = [-bx / 2, -by / 2, 0, bx / 2, -by / 2, 0, bx / 2, by / 2, 0, -bx / 2, by / 2, 0];
  const out = new THREE.LineLoop(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(o, 3)), new THREE.LineBasicMaterial({ color: 0xff9f1a }));
  bedGroup.add(out);
  const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(bx, by, bz)), new THREE.LineBasicMaterial({ color: 0xff9f1a, transparent: true, opacity: 0.18 }));
  box.position.z = bz / 2; bedGroup.add(box);
  requestRender();
}

// Modell
let lastMesh = null, edgeMat = null, clipOn = false, overArea = 0;
const clipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
let modelMesh = null, modelEdges = null, lastRes = null, lastStats = null, lastBox = null;
const modelMat = new THREE.MeshStandardMaterial({ color: 0x86b4e8, metalness: 0.05, roughness: 0.5, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
function colorize(g, m) {
  const nrm = g.attributes.normal.array, pos = g.attributes.position.array, cnt = pos.length / 3;
  let zmin = Infinity; for (let i = 2; i < pos.length; i += 3) zmin = Math.min(zmin, pos[i]);
  const col = new Float32Array(cnt * 3).fill(1);
  const lim = -Math.sin((50 * Math.PI) / 180);
  for (let i = 0; i < cnt; i++) if (toggles.over && nrm[i * 3 + 2] < lim && pos[i * 3 + 2] > zmin + 0.05) { col[i * 3] = 1.8; col[i * 3 + 1] = 0.25; col[i * 3 + 2] = 0.2; }
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  modelMat.vertexColors = true;
  overArea = 0; const t = m.triangles;
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3;
    if (nrm[a + 2] < lim && pos[a + 2] > zmin + 0.05 && pos[b + 2] > zmin + 0.05 && pos[c + 2] > zmin + 0.05) {
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], wx = pos[c] - pos[a], wy = pos[c + 1] - pos[a + 1], wz = pos[c + 2] - pos[a + 2];
      overArea += Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
    }
  }
}
function showShape(shape) {
  for (const o of [modelMesh, modelEdges]) if (o) { scene.remove(o); o.geometry.dispose(); }
  modelMesh = modelEdges = null; lastStats = null; lastBox = null;
  if (!shape) { updateStatus(); requestRender(); return; }
  const m = meshShape(shape, 0.08, 0.15);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(m.vertices, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(m.normals, 3));
  g.setIndex(new THREE.Uint32BufferAttribute(m.triangles, 1));
  lastMesh = m; colorize(g, m);
  modelMesh = new THREE.Mesh(g, modelMat); scene.add(modelMesh);
  const eg = new THREE.BufferGeometry(); eg.setAttribute("position", new THREE.Float32BufferAttribute(m.lines, 3));
  edgeMat = new THREE.LineBasicMaterial({ color: 0x0c1118 }); edgeMat.clippingPlanes = clipOn ? [clipPlane] : [];
  modelEdges = new THREE.LineSegments(eg, edgeMat);
  modelEdges.visible = toggles.edges; modelMat.wireframe = toggles.wire; scene.add(modelEdges);
  lastStats = meshStats(m);
  const [a, b] = shape.boundingBox.bounds; lastBox = { min: a, max: b };
  updateStatus(); requestRender();
}

// Ansichten
const toggles = { bed: true, edges: true, wire: false, axes: true, clip: false, over: false };
function modelCenterRadius() {
  if (lastBox) {
    const c = lastBox.min.map((v, i) => (v + lastBox.max[i]) / 2);
    const r = Math.hypot(...lastBox.min.map((v, i) => lastBox.max[i] - v)) / 2;
    return { c, r: Math.max(r, 15) };
  }
  return { c: [0, 0, 10], r: 80 };
}
function setView(name) {
  const { c, r } = modelCenterRadius();
  const dirs = { left: [-1, 0, 0.0001], bottom: [0, -0.0004, -1], iso: [1, -1.25, 0.95], front: [0, -1, 0.0001], top: [0, -0.0004, 1], right: [1, 0, 0.0001], back: [0, 1, 0.0001] };
  const d = new THREE.Vector3(...(dirs[name] || dirs.iso)).normalize();
  const dist = (r / Math.sin((camera.fov * Math.PI) / 360)) * 1.05;
  controls.target.set(...c);
  camera.position.set(...c).addScaledVector(d, dist);
  camera.up.set(0, 0, 1); camera.lookAt(controls.target); controls.update(); requestRender();
}

// ------------------------------------------------------------------ Neuaufbau
let rebuildTimer = null, rebuilding = false;
function scheduleRebuild(delay = 120) {
  $("#busy").hidden = false;
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(doRebuild, delay);
}
function doRebuild() {
  if (rebuilding) { scheduleRebuild(200); return; }
  rebuilding = true;
  const t0 = performance.now();
  try {
    lastRes = rebuild(doc, doc.rb ?? Infinity, pick ? pick.fid : null);
    showShape(lastRes.shape);
    if (pick) setupPickBase(lastRes.base);
  } catch (e) {
    console.error(e); setMsg("Fehler beim Berechnen: " + (e.message || e), true);
  }
  rebuilding = false;
  $("#busy").hidden = true;
  renderTree(); updateErrBox(); updateParamErrors(); drawSketchOverlay();
  { const sf = feat(sel); if (sf && (sf.type === "combine" || sf.type === "select") && !document.activeElement?.closest?.("#props")) renderProps(); }
  setMsg(`Berechnet in ${Math.round(performance.now() - t0)} ms`);
}

// ------------------------------------------------------------------ Status
function setMsg(t, bad) { const m = $("#stMsg"); m.textContent = t; m.className = bad ? "bad" : ""; }
function updateStatus() {
  const s = $("#stSize"), v = $("#stVol"), fit = $("#stFit");
  if (!lastBox) { s.textContent = "Kein Körper"; v.textContent = ""; fit.textContent = ""; return; }
  const sz = lastBox.min.map((a, i) => lastBox.max[i] - a);
  s.textContent = `Maße: ${fmt(sz[0])} × ${fmt(sz[1])} × ${fmt(sz[2])} mm`;
  const cm3 = lastStats.volume / 1000;
  v.textContent = `Volumen: ${fmt(cm3, 2)} cm³ · ≈ ${fmt(cm3 * 1.24, 1)} g PLA (100 %)`;
  const B = doc.bed, over = [];
  if (sz[0] > B.x + 1e-6) over.push(`X ${fmt(sz[0])} > ${B.x}`);
  if (sz[1] > B.y + 1e-6) over.push(`Y ${fmt(sz[1])} > ${B.y}`);
  if (sz[2] > B.z + 1e-6) over.push(`Z ${fmt(sz[2])} > ${B.z}`);
  if (over.length) { fit.className = "bad"; fit.textContent = "✖ Zu groß fürs Druckbett: " + over.join(", "); }
  else if (lastBox.min[2] < -0.01) { fit.className = "bad"; fit.textContent = "⚠ Teil liegt unter dem Bett – „Aufs Bett“ nutzen"; }
  else if (Math.abs(lastBox.min[0]) > B.x / 2 || Math.abs(lastBox.max[0]) > B.x / 2 || Math.abs(lastBox.min[1]) > B.y / 2 || Math.abs(lastBox.max[1]) > B.y / 2) { fit.className = "bad"; fit.textContent = "⚠ Teil ragt über die Druckfläche – „Aufs Bett“ nutzen"; }
  else if (lastBox.min[2] > 0.01) { fit.className = "bad"; fit.textContent = "⚠ Teil schwebt über dem Bett – „Aufs Bett“ nutzen"; }
  else { fit.className = "ok"; fit.textContent = "✔ Passt aufs Druckbett"; }
}

// ------------------------------------------------------------------ Feature-Baum
function renderTree() {
  const ul = $("#tree"); ul.innerHTML = "";
  if (!doc.features.length) ul.append(el("li", { class: "muted" }, "Noch leer – oben ein Feature wählen."));
  doc.features.forEach((f, i) => {
    const st = lastRes?.status?.[f.id];
    const late = doc.rb != null && i > doc.rb;
    const li = el("li", { class: [f.id === sel ? "sel" : "", st === "error" ? "err" : "", f.suppressed ? "off" : "", late ? "late" : ""].join(" "), title: lastRes?.errors?.[f.id] || "" },
      el("span", { class: "ic" }, iconOf(f)), el("span", { class: "nm" }, `${i + 1}. ${f.name || SCHEMA[f.type].label}${lastRes?.bodyNo?.[f.id] ? "  · K" + lastRes.bodyNo[f.id] : ""}`),
      el("span", { class: "act" },
        el("span", { title: "Zurückrollen bis hierher", onclick: (e) => { e.stopPropagation(); setRollback(i); } }, "⏪"),
        el("span", { title: "Ein-/ausblenden", onclick: (e) => { e.stopPropagation(); snapshot(); f.suppressed = !f.suppressed; scheduleRebuild(30); renderTree(); } }, f.suppressed ? "🚫" : "👁"),
        el("span", { title: "Nach oben", onclick: (e) => { e.stopPropagation(); moveFeature(i, -1); } }, "▲"),
        el("span", { title: "Nach unten", onclick: (e) => { e.stopPropagation(); moveFeature(i, 1); } }, "▼"),
        el("span", { title: "Löschen", onclick: (e) => { e.stopPropagation(); deleteFeature(f.id); } }, "✕")));
    li.onclick = () => selectFeature(f.id);
    li.ondblclick = () => { if (f.type === "sketch") enterSketch(f.id); };
    ul.append(li);
    if (doc.rb === i) ul.append(el("li", { class: "rbmark", onclick: () => setRollback(null) }, "▶ Zeitleiste hier – Klick: zum Ende"));
  });
  if (doc.rb != null && doc.rb < 0) ul.prepend(el("li", { class: "rbmark", onclick: () => setRollback(null) }, "▶ Zeitleiste ganz am Anfang – Klick: zum Ende"));
}
function setRollback(i) {
  if (pick) exitPick(true); if (sketch) exitSketch();
  if (i == null || i >= doc.features.length - 1) delete doc.rb; else doc.rb = i;
  renderTree(); scheduleRebuild(30);
  setMsg(doc.rb == null ? "Zeitleiste am Ende" : `Zurückgerollt bis Schritt ${doc.rb + 1}`);
}
function moveFeature(i, d) {
  const j = i + d; if (j < 0 || j >= doc.features.length) return;
  snapshot(); const [f] = doc.features.splice(i, 1); doc.features.splice(j, 0, f); renderTree(); scheduleRebuild(30);
}
function deleteFeature(id) {
  snapshot(); const i = doc.features.findIndex((f) => f.id === id); if (i < 0) return;
  doc.features.splice(i, 1);
  if (doc.rb != null) { if (i <= doc.rb) doc.rb--; if (doc.rb >= doc.features.length - 1) delete doc.rb; }
  if (sketch?.fid === id) exitSketch();
  if (pick?.fid === id) exitPick(true);
  if (sel === id) sel = doc.features[Math.min(i, doc.features.length - 1)]?.id ?? null;
  renderTree(); renderProps(); scheduleRebuild(30);
}
function selectFeature(id) { if (pick && pick.fid !== id) exitPick(true); sel = id; renderTree(); renderProps(); drawSketchOverlay(); }
function addFeature(type) {
  snapshot();
  let f; const wantFace = type === "sketchface"; if (wantFace) type = "sketch";
  if (type === "revolve") { f = { id: newId(), ...DEFAULTS.sketch("XZ"), name: "Rotationskörper", mode: "revolve" }; }
  else f = { id: newId(), ...DEFAULTS[type]() };
  if (type === "combine" || type === "select") { const o = (lastRes?.bodies || []).find((b) => !b.active); if (!o) { setMsg("Dafür braucht es mindestens zwei Körper (Operation „Neuer Körper“ bei einem Feature).", true); undoStack.pop(); return; } f.target = o.no; }
  if (type === "joint") { const o = (lastRes?.bodies || []).find((b) => !b.active); if (!o) { setMsg("Ein Gelenk braucht mindestens zwei Körper (Operation „Neuer Körper“ bei einem Feature).", true); undoStack.pop(); return; } f.target = o.no; }
  if (f.type === "draft" || f.type === "split") { /* Standardwerte reichen */ }
  // Skizzen: Name durchnummerieren
  if (f.type === "sketch") f.name = (f.mode === "revolve" ? "Rotation " : "Skizze ") + (doc.features.filter((x) => x.type === "sketch").length + 1);
  if (doc.rb != null) { doc.features.splice(doc.rb + 1, 0, f); doc.rb++; } else doc.features.push(f);
  sel = f.id;
  renderTree(); renderProps(); scheduleRebuild(30);
  if (f.type === "sketch") enterSketch(f.id);
  if (f.type === "sketch" && wantFace) enterPick("plane", f.id);
  else if (f.type === "fillet" || f.type === "chamfer") enterPick("edges", f.id);
  else if (f.type === "shell" || f.type === "presspull") enterPick("faces", f.id);
  else if (f.type === "hole") enterPick("point", f.id);
}

// ------------------------------------------------------------------ Parameter
function renderParams() {
  const box = $("#params"); box.innerHTML = "";
  if (!doc.params.length) box.append(el("div", { class: "hint" }, "z. B. breite = 40 – dann in Feldern „breite/2“ nutzen."));
  doc.params.forEach((p, i) => {
    const n = el("input", { value: p.name, spellcheck: "false", placeholder: "name" });
    const v = el("input", { value: cfgVal(p), spellcheck: "false", placeholder: "Wert", "data-pv": p.name });
    n.oninput = () => { snapshot("pn" + i); const old = p.name; p.name = n.value.replace(/[^A-Za-z0-9_]/g, "").replace(/^(\d)/, "_$1"); (doc.configs || []).forEach((c) => { if (old in c.values && old !== p.name) { c.values[p.name] = c.values[old]; delete c.values[old]; } }); scheduleRebuild(300); };
    v.oninput = () => { snapshot("pv" + i); const nv = /^-?\d+(\.\d+)?$/.test(v.value.replace(",", ".")) ? parseFloat(v.value.replace(",", ".")) : v.value; const ac = doc.configs?.[doc.activeConfig ?? -1]; if (ac) ac.values[p.name] = nv; else p.value = nv; scheduleRebuild(250); };
    const d = el("button", { class: "mini", title: "Entfernen", onclick: () => { snapshot(); doc.params.splice(i, 1); renderParams(); scheduleRebuild(30); } }, "✕");
    box.append(el("div", { class: "prow" }, n, v, d));
  });
}
function updateParamErrors() {
  doc.params.forEach((p) => { const inp = $(`[data-pv="${p.name}"]`); if (inp) inp.classList.toggle("bad", !!lastRes?.errors?.["param:" + p.name]); });
}
$("#addParam").onclick = () => {
  snapshot(); let n = 1; while (doc.params.find((p) => p.name === "p" + n)) n++;
  doc.params.push({ name: "p" + n, value: 10 }); renderParams();
};

// ------------------------------------------------------------------ Eigenschaften
function numInput(obj, key, onChange) {
  const inp = el("input", { value: obj[key] ?? "", spellcheck: "false", inputmode: "decimal" });
  const check = () => { try { evalExpr(inp.value, Object.fromEntries((lastRes ? Object.entries(lastRes.params) : []))); inp.classList.remove("bad"); } catch { inp.classList.add("bad"); } };
  inp.oninput = () => {
    snapshot("e" + (obj.id || "") + key);
    const raw = inp.value.trim().replace(",", ".");
    obj[key] = /^-?\d+(\.\d+)?$/.test(raw) ? parseFloat(raw) : inp.value;
    check(); onChange(key); scheduleRebuild(250);
  };
  inp.onkeydown = (e) => { // Pfeil hoch/runter ändert Wert
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && typeof obj[key] === "number") {
      e.preventDefault(); const st = (e.shiftKey ? 10 : e.altKey ? 0.1 : 1) * (e.key === "ArrowUp" ? 1 : -1);
      obj[key] = Math.round((obj[key] + st) * 1000) / 1000; inp.value = obj[key]; snapshot("e" + (obj.id || "") + key); onChange(key); scheduleRebuild(120);
    }
  };
  return inp;
}
function control(obj, key, kind, opts, onChange) {
  if (kind === "plane") {
    const isFace = typeof obj[key] === "object";
    const s = el("select"); if (isFace) s.append(new Option("Fläche (gewählt)", "face")); PLANE_OPTS.forEach(([v, l]) => s.append(new Option(l, v)));
    s.value = isFace ? "face" : obj[key];
    s.onchange = () => { if (s.value === "face") return; snapshot(); obj[key] = s.value; onChange(key, true); scheduleRebuild(30); }; return s;
  }
  if (kind === "s") {
    const s = el("select"); opts.forEach(([v, l]) => s.append(new Option(l, v))); s.value = obj[key];
    s.onchange = () => { snapshot(); obj[key] = s.value; onChange(key, true); scheduleRebuild(30); }; return s;
  }
  if (kind === "b") {
    const c = el("input", { type: "checkbox" }); c.checked = !!obj[key];
    c.onchange = () => { snapshot(); obj[key] = c.checked; onChange(key, true); scheduleRebuild(30); }; return c;
  }
  if (kind === "ta") {
    const t = el("textarea", { rows: 5, spellcheck: "false", style: "width:100%;font-family:monospace;font-size:11px" }); t.value = obj[key] ?? "";
    t.oninput = () => { snapshot("ta" + obj.id); obj[key] = t.value; onChange(key); scheduleRebuild(400); }; return t;
  }
  if (kind === "t") {
    const t = el("input", { value: obj[key] ?? "" }); t.oninput = () => { snapshot("t" + obj.id); obj[key] = t.value; renderTree(); }; return t;
  }
  return numInput(obj, key, onChange);
}
function renderProps() {
  const box = $("#props"); box.innerHTML = "";
  const f = feat(sel);
  if (!f) { box.append(el("p", { class: "muted" }, "Wähle links ein Feature oder füge oben eins hinzu.")); return; }
  const sc = SCHEMA[f.type];
  box.append(el("div", { class: "errbox", id: "errbox", hidden: true }));
  box.append(el("div", { class: "field" }, el("label", {}, "Name"), control(f, "name", "t")));
  const fields = typeof sc.f === "function" ? sc.f(f) : sc.f;
  const onChange = (key, rerender) => {
    if (f.type === "sketch" && (key === "plane" || key === "offset")) { if (sketch) alignCameraToSketch(); drawSketchOverlay(); if ($("#skPlane")) $("#skPlane").value = typeof f.plane === "object" ? "face" : f.plane; }
    if (f.type === "sketch" && key === "mode") rerender = true;
    if (rerender && ["sketch", "fillet", "chamfer", "shell", "sweep", "loft", "thread", "presspull", "draft", "joint"].includes(f.type)) renderProps();
  };
  for (const [key, label, kind, opts] of fields) box.append(el("div", { class: "field" }, el("label", {}, label), control(f, key, kind, opts, onChange)));
  const pb = pickButtons(f); if (pb.length) box.append(el("div", { class: "btnrow" }, ...pb));
  if (f.type === "sketch") renderSketchShapes(box, f);
  if (f.type === "sheet") renderSheetInfo(box, f);
  if (f.type === "joint") box.append(el("div", { class: "btnrow" }, el("button", { class: "accent", onclick: () => openAssembly() }, "⚙️ Baugruppe prüfen / Bewegung")));
  box.append(el("div", { class: "btnrow" }, el("button", { onclick: () => deleteFeature(f.id) }, "🗑 Feature löschen")));
  updateErrBox();
}
function updateErrBox() {
  const b = $("#errbox"); if (!b) return;
  const e = lastRes?.errors?.[sel]; b.hidden = !e; b.textContent = e ? "⚠ " + e : "";
}
function renderSketchShapes(box, f) {
  box.append(el("h3", { style: "margin:10px -10px 8px" }, `Skizzenelemente (${f.shapes.length})`));
  box.append(el("div", { class: "hint", style: "margin-bottom:6px" }, "Maße anderer Formen nutzbar, z. B. R1_w, K1_r, L1_len0 (siehe Namen unten)."));
  box.append(el("div", { class: "btnrow" },
    el("button", { class: "accent", onclick: () => enterSketch(f.id) }, "✏️ Im Viewport zeichnen"),
    el("button", { onclick: () => addShape(f, { t: "rect", x: -10, y: -10, w: 20, h: 20, r: 0 }) }, "+ Rechteck"),
    el("button", { onclick: () => addShape(f, { t: "circ", cx: 0, cy: 0, r: 10 }) }, "+ Kreis")));
  const names = { rect: "Rechteck", circ: "Kreis", ngon: "Vieleck", poly: "Linienzug" };
  const fl = { rect: [["x", "X"], ["y", "Y"], ["w", "Breite"], ["h", "Höhe"], ["r", "Eckrad."]], circ: [["cx", "Mitte X"], ["cy", "Mitte Y"], ["r", "Radius"]], ngon: [["cx", "Mitte X"], ["cy", "Mitte Y"], ["r", "Radius"], ["n", "Ecken"]] };
  const evs = evalSketch(f);
  f.shapes.forEach((s, i) => {
    s.id ||= newId(); const en = evs?.shapes[i];
    const grid = el("div", { class: "grid" });
    for (const [k, l] of fl[s.t] || []) grid.append(el("div", {}, el("label", {}, l), numInput(s, k, () => drawSketchOverlay())));
    const hole = el("input", { type: "checkbox" }); hole.checked = !!s.hole;
    hole.onchange = () => { snapshot(); s.hole = hole.checked; scheduleRebuild(30); drawSketchOverlay(); };
    box.append(el("div", { class: "shape" },
      el("div", { class: "hd" }, `${names[s.t]} ${en?.name || i + 1}`, el("span", { title: "Entfernen", onclick: () => { snapshot(); f.shapes.splice(i, 1); renderProps(); scheduleRebuild(30); drawSketchOverlay(); } }, "✕")),
      s.t === "poly" ? polyInfo(f, s, en) : grid,
      el("label", { class: "hint", style: "display:flex;gap:4px;margin-top:4px;align-items:center" }, hole, "Aussparung (abziehen)")));
  });
}
function polyInfo(f, s, en) {
  const box = el("div", {}, el("div", { class: "hint" }, `${s.pts.length} Punkte · Freiheitsgrade: ${en ? en.dof : "?"}${en?.dof === 0 ? " ✔ voll bestimmt" : ""}`));
  if (en?.err) box.append(el("div", { class: "errbox" }, "⚠ " + en.err));
  (s.cons || []).forEach((c, ci) => box.append(el("div", { class: "conrow" }, el("span", {}, CONS_LABEL[c.k](c)), el("span", { class: "x", title: "Entfernen", onclick: () => { snapshot(); s.cons.splice(ci, 1); renderProps(); scheduleRebuild(30); drawSketchOverlay(); } }, "✕"))));
  if (!(s.cons || []).length) box.append(el("div", { class: "hint" }, "Constraints: in der Skizze Werkzeug „⟂ Constraints“ nutzen."));
  return box;
}
function addShape(f, s) { snapshot(); s.id = newId(); if (sketch?.holeMode) s.hole = true; f.shapes.push(s); renderProps(); scheduleRebuild(30); drawSketchOverlay(); }

// ------------------------------------------------------------------ Skizzenmodus
let sketch = null; // {fid, tool, p0, pts, cur, holeMode, snap}
const sketchGroup = new THREE.Group(); scene.add(sketchGroup);
const skMat = { shape: new THREE.LineBasicMaterial({ color: 0x35d0ff }), hole: new THREE.LineBasicMaterial({ color: 0xff7a59 }), live: new THREE.LineBasicMaterial({ color: 0xffd23f }), sel: new THREE.LineBasicMaterial({ color: 0x35d0ff, transparent: true, opacity: 0.5 }), err: new THREE.LineBasicMaterial({ color: 0xff5d5d }), csel: new THREE.LineBasicMaterial({ color: 0xff9f1a }), grid: new THREE.LineBasicMaterial({ color: 0x4a5668, transparent: true, opacity: 0.5 }), gridMaj: new THREE.LineBasicMaterial({ color: 0x6b7d96, transparent: true, opacity: 0.8 }) };
const P = () => lastRes?.params || {};
const N = (v) => { try { return evalExpr(v, P()); } catch { return 0; } };

const evalSketch = (f) => { try { return sketchEval(f, P()); } catch (e) { return null; } };
function shapePoly(e) { // e = evaluierte Form aus sketchEval
  const pts = [];
  if (e.t === "rect") pts.push([e.x, e.y], [e.x + e.w, e.y], [e.x + e.w, e.y + e.h], [e.x, e.y + e.h], [e.x, e.y]);
  else if (e.t === "circ") for (let i = 0; i <= 64; i++) pts.push([e.cx + e.r * Math.cos((i / 64) * 2 * Math.PI), e.cy + e.r * Math.sin((i / 64) * 2 * Math.PI)]);
  else if (e.t === "ngon") { const n = Math.max(3, Math.round(e.n)); for (let i = 0; i <= n; i++) pts.push([e.cx + e.r * Math.cos(Math.PI / 2 + (i / n) * 2 * Math.PI), e.cy + e.r * Math.sin(Math.PI / 2 + (i / n) * 2 * Math.PI)]); }
  else if (e.t === "poly") pts.push(...e.pts, e.pts[0]);
  return pts;
}
function lineFromLocal(plane, off, pts, mat) {
  const g = new THREE.BufferGeometry().setFromPoints(pts.map(([u, v]) => new THREE.Vector3(...planeToWorld(plane, u, v, off))));
  const l = new THREE.Line(g, mat); l.renderOrder = 10; l.material.depthTest = false; return l;
}
let gridKey = "";
function drawSketchOverlay(skipDims) {
  sketchGroup.clear(); gridKey = "";
  const f = feat(sketch ? sketch.fid : sel);
  if (!f || f.type !== "sketch") { requestRender(); return; }
  const off = N(f.offset);
  if (sketch) { // Raster
    const st = Math.max(sketch.snap, 1), ext = 200, minor = [], major = [];
    for (let k = -ext; k <= ext; k += st) { const tgt = Math.round(k) % 10 === 0 ? major : minor; tgt.push(...planeToWorld(f.plane, k, -ext, off), ...planeToWorld(f.plane, k, ext, off), ...planeToWorld(f.plane, -ext, k, off), ...planeToWorld(f.plane, ext, k, off)); }
    for (const [arr, m] of [[minor, skMat.grid], [major, skMat.gridMaj]]) { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3)); const l = new THREE.LineSegments(g, m.clone()); l.material.depthWrite = false; sketchGroup.add(l); }
  }
  const ev = evalSketch(f);
  for (const e of ev ? ev.shapes : []) { const pts = shapePoly(e); if (pts.length > 1) sketchGroup.add(lineFromLocal(f.plane, off, pts, e.err ? skMat.err : sketch ? (e.hole ? skMat.hole : skMat.shape) : skMat.sel)); }
  if (sketch?.tool === "cons" && ev) { // Auswahl hervorheben
    for (const c of sketch.csel || []) {
      const e = ev.shapes.find((x) => x.src.id === c.sid); if (!e?.pts) continue;
      if (c.seg != null) sketchGroup.add(lineFromLocal(f.plane, off, [e.pts[c.seg], e.pts[(c.seg + 1) % e.pts.length]], skMat.csel));
      else sketchGroup.add(dot(f.plane, off, e.pts[c.pt], 0xff9f1a));
    }
  }
  if (!skipDims) buildDims(f, ev, off);
  if (sketch && sketch.live) {
    const lv = sketch.live;
    if (lv.pts.length > 1) sketchGroup.add(lineFromLocal(f.plane, off, lv.pts, skMat.live));
    for (const p of sketch.tool === "poly" ? lv.pts.slice(0, -1) : lv.pts.slice(0, 1)) sketchGroup.add(dot(f.plane, off, p));
  }
  if (sketch && sketch.cur && sketch.tool !== "cons") sketchGroup.add(dot(f.plane, off, sketch.cur, 0xffffff));
  requestRender();
}
function dot(plane, off, [u, v], col = 0xffd23f) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(camera.position.distanceTo(controls.target) * 0.006, 8, 8), new THREE.MeshBasicMaterial({ color: col, depthTest: false }));
  m.position.set(...planeToWorld(plane, u, v, off)); m.renderOrder = 11; return m;
}
function alignCameraToSketch() {
  const f = feat(sketch.fid); const off = N(f.offset);
  const { r } = modelCenterRadius(); const dist = Math.max(r * 2.8, 120);
  const n = planeNormal(f.plane);
  const c = typeof f.plane === "object" && f.plane.c ? f.plane.c.map((v, i) => v + n[i] * off) : planeToWorld(f.plane, 0, 0, off);
  const tgt = new THREE.Vector3(...c);
  controls.target.copy(tgt); camera.position.copy(tgt).addScaledVector(new THREE.Vector3(n[0], n[1] - 0.0004, n[2]).normalize(), dist);
  camera.up.set(0, 0, 1); camera.lookAt(tgt); controls.update(); requestRender();
}
function enterSketch(fid) {
  if (sketch) exitSketch(true);
  const f = feat(fid); if (!f) return;
  sel = fid; sketch = { fid, tool: "rect", p0: null, live: null, cur: null, holeMode: false, snap: parseFloat($("#snap").value) };
  $("#sketchbar").hidden = false; $("#sketchTitle").textContent = f.name; $("#skPlane").value = typeof f.plane === "object" ? "face" : f.plane; $("#holeMode").checked = false;
  setTool("rect"); controls.enableRotate = false; alignCameraToSketch();
  renderTree(); renderProps(); drawSketchOverlay();
}
function exitSketch(silent) {
  if (!sketch) return; sketch = null; $("#sketchbar").hidden = true; $("#hint").textContent = ""; controls.enableRotate = true;
  drawSketchOverlay(); if (!silent) { renderProps(); scheduleRebuild(30); setView("iso"); }
}
function setTool(t) {
  sketch.tool = t; sketch.p0 = null; sketch.pts = []; sketch.live = null;
  $$("#sketchbar [data-tool]").forEach((b) => b.classList.toggle("on", b.dataset.tool === t));
  $("#consbar").hidden = t !== "cons"; sketch.csel = [];
  $("#hint").textContent = { rect: "Klick: 1. Ecke · Klick: gegenüberliegende Ecke", circ: "Klick: Mittelpunkt · Klick: Radius", ngon: "Klick: Mitte · Klick: Radius (Ecken im Panel änderbar)", cons: "Segmente (oder Punkte) anklicken, dann Constraint wählen · Leerklick = Auswahl leeren", poly: "Klick: Punkte setzen · Klick auf Startpunkt / Enter: schließen" }[t];
  drawSketchOverlay();
}
$$("#sketchbar [data-tool]").forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
$("#snap").onchange = () => { if (sketch) { sketch.snap = parseFloat($("#snap").value); drawSketchOverlay(); } };
$("#holeMode").onchange = () => { if (sketch) sketch.holeMode = $("#holeMode").checked; };
$("#sketchDone").onclick = () => exitSketch();
$("#skPlane").onchange = () => { const f = feat(sketch?.fid); if (!f) return; if ($("#skPlane").value === "face") { enterPick("plane", f.id); return; } snapshot(); f.plane = $("#skPlane").value; alignCameraToSketch(); drawSketchOverlay(); renderProps(); scheduleRebuild(30); };

const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pickLocal(ev, raw) {
  const f = feat(sketch.fid); const off = N(f.offset);
  const r = canvas.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const nrm = planeNormal(f.plane);
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(...nrm), new THREE.Vector3(...planeToWorld(f.plane, 0, 0, off)));
  const p = new THREE.Vector3(); if (!ray.ray.intersectPlane(plane, p)) return null;
  const [u, v] = worldToPlane(f.plane, [p.x, p.y, p.z]); const s = sketch.snap;
  return raw ? [u, v] : [Math.round(u / s) * s, Math.round(v / s) * s];
}
canvas.addEventListener("pointermove", (ev) => {
  if (!sketch || pick) return; const p = pickLocal(ev); if (!p) return; sketch.cur = p;
  const t = sketch.tool, a = sketch.p0, h = $("#hint");
  if (t === "rect" && a) { const w = p[0] - a[0], hh = p[1] - a[1]; sketch.live = { pts: [a, [p[0], a[1]], p, [a[0], p[1]], a] }; h.textContent = `Rechteck ${fmt(Math.abs(w), 2)} × ${fmt(Math.abs(hh), 2)} mm`; }
  else if ((t === "circ" || t === "ngon") && a) { const r = Math.hypot(p[0] - a[0], p[1] - a[1]); const n = t === "ngon" ? 6 : 64; const pts = []; for (let i = 0; i <= n; i++) { const an = (t === "ngon" ? Math.PI / 2 : 0) + (i / n) * 2 * Math.PI; pts.push([a[0] + r * Math.cos(an), a[1] + r * Math.sin(an)]); } sketch.live = { pts: [a, ...pts] }; h.textContent = `Radius ${fmt(r, 2)} mm · Ø ${fmt(2 * r, 2)} mm`; }
  else if (t === "poly" && sketch.pts?.length) { sketch.live = { pts: [...sketch.pts, p] }; const q = sketch.pts[sketch.pts.length - 1]; h.textContent = `Segment ${fmt(Math.hypot(p[0] - q[0], p[1] - q[1]), 2)} mm`; }
  drawSketchOverlay(true);
});
canvas.addEventListener("pointerdown", (ev) => {
  if (!sketch || pick || ev.button !== 0) return;
  if (sketch.tool === "cons") return consClick(ev);
  const p = pickLocal(ev); if (!p) return;
  const f = feat(sketch.fid), t = sketch.tool, a = sketch.p0;
  if (t === "rect") {
    if (!a) { sketch.p0 = p; return; }
    const w = Math.abs(p[0] - a[0]), h = Math.abs(p[1] - a[1]);
    if (w > 0 && h > 0) addShape(f, { t: "rect", x: Math.min(a[0], p[0]), y: Math.min(a[1], p[1]), w, h, r: 0 });
    setTool(t);
  } else if (t === "circ" || t === "ngon") {
    if (!a) { sketch.p0 = p; return; }
    const r = Math.hypot(p[0] - a[0], p[1] - a[1]);
    if (r > 0) addShape(f, t === "circ" ? { t: "circ", cx: a[0], cy: a[1], r } : { t: "ngon", cx: a[0], cy: a[1], r, n: 6 });
    setTool(t);
  } else if (t === "poly") {
    sketch.pts ||= [];
    const first = sketch.pts[0];
    if (first && sketch.pts.length >= 3 && Math.hypot(p[0] - first[0], p[1] - first[1]) < sketch.snap * 0.6) return closePoly();
    sketch.pts.push(p); sketch.live = { pts: [...sketch.pts] };
  }
  drawSketchOverlay();
});
function closePoly() {
  const f = feat(sketch?.fid);
  if (f && sketch.pts && sketch.pts.length >= 3) {
    const pts = sketch.pts.map((q) => [...q]), cons = [];
    pts.forEach((q, i) => { const n = pts[(i + 1) % pts.length]; if (Math.abs(q[1] - n[1]) < 1e-9) cons.push({ k: "h", s: i }); else if (Math.abs(q[0] - n[0]) < 1e-9) cons.push({ k: "v", s: i }); });
    addShape(f, { t: "poly", pts, cons });
  }
  sketch.pts = []; setTool(sketch.tool);
}

// ------------------------------------------------------------------ Bemaßungen & Constraints
let dimItems = [], dimEditing = false;
const parseVal = (v) => { const t = String(v).trim().replace(",", "."); return /^-?\d+(\.\d+)?$/.test(t) ? parseFloat(t) : String(v).trim(); };
const halfOf = (v) => (typeof v === "number" ? Math.round((v / 2) * 1e6) / 1e6 : `(${v})/2`);
function toScreen(plane, off, [u, v]) {
  const w = new THREE.Vector3(...planeToWorld(plane, u, v, off)).project(camera);
  const cr = canvas.getBoundingClientRect(), vr = $("#view").getBoundingClientRect();
  return [((w.x + 1) / 2) * cr.width + (cr.left - vr.left), ((1 - w.y) / 2) * cr.height + (cr.top - vr.top)];
}
function positionDims() {
  if (!sketch || !dimItems.length) return; const f = feat(sketch.fid); if (!f) return; const off = N(f.offset);
  for (const it of dimItems) { const [x, y] = toScreen(f.plane, off, it.local); it.d.style.left = x + it.dx + "px"; it.d.style.top = y + it.dy + "px"; }
}
controls.addEventListener("change", positionDims);
function editDim(d, expr, commit) {
  dimEditing = true;
  const inp = el("input", { value: String(expr), spellcheck: "false" });
  d.replaceChildren(inp); d.classList.add("editing"); inp.focus(); inp.select();
  const done = (ok) => {
    if (!dimEditing) return; dimEditing = false;
    if (ok && inp.value.trim() !== "") { snapshot(); commit(inp.value); scheduleRebuild(30); renderProps(); }
    drawSketchOverlay();
  };
  inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") done(true); else if (e.key === "Escape") done(false); };
  inp.onblur = () => done(false);
}
function buildDims(f, ev, off) {
  if (dimEditing) { positionDims(); return; }
  const box = $("#dims"); box.innerHTML = ""; dimItems = [];
  if (!sketch || !ev) return;
  const add = (text, local, dx, dy, cls, onClick, title) => {
    const d = el("div", { class: "dim " + cls, title: title || "" }, text);
    d.onpointerdown = (e) => e.stopPropagation();
    d.onclick = (e) => { e.stopPropagation(); onClick(d); };
    box.append(d); dimItems.push({ d, local, dx, dy });
  };
  const exprOf = (v) => String(v);
  for (const e of ev.shapes) {
    const s = e.src;
    if (e.t === "rect") {
      add(fmt(e.w, 2), [e.x + e.w / 2, e.y], 0, 17, "size", (d) => editDim(d, exprOf(s.w), (v) => (s.w = parseVal(v))), `${e.name}: Breite – klicken zum Ändern (Ausdrücke/Parameter erlaubt)`);
      add(fmt(e.h, 2), [e.x + e.w, e.y + e.h / 2], 26, 0, "size", (d) => editDim(d, exprOf(s.h), (v) => (s.h = parseVal(v))), `${e.name}: Höhe`);
    } else if (e.t === "circ") {
      add("Ø" + fmt(2 * e.r, 2), [e.cx + e.r * 0.7071, e.cy + e.r * 0.7071], 22, -16, "size", (d) => editDim(d, typeof s.r === "number" ? String(2 * s.r) : `2*(${s.r})`, (v) => (s.r = halfOf(parseVal(v)))), `${e.name}: Durchmesser`);
    } else if (e.t === "ngon") {
      add("R" + fmt(e.r, 2), [e.cx, e.cy + e.r], 0, -17, "size", (d) => editDim(d, exprOf(s.r), (v) => (s.r = parseVal(v))), `${e.name}: Radius`);
    } else if (e.t === "poly") {
      const n = e.pts.length;
      e.pts.forEach((p, i) => {
        const q = e.pts[(i + 1) % n], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const con = (s.cons || []).find((c) => c.k === "len" && c.s === i);
        add(fmt(len, 2), [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], 0, -13, con ? "size" : "grey",
          (d) => editDim(d, con ? exprOf(con.d) : fmt(len, 2), (v) => { s.cons ||= []; const c = s.cons.find((x) => x.k === "len" && x.s === i); if (c) c.d = parseVal(v); else s.cons.push({ k: "len", s: i, d: parseVal(v) }); }),
          con ? `${e.name} Segment ${i + 1}: Längen-Maß` : `${e.name} Segment ${i + 1}: klicken, um ein Maß festzulegen`);
      });
      if (sketch.tool === "cons") { // Constraint-Badges (Klick = entfernen)
        const SYM = { h: "H", v: "V", par: "∥", perp: "⟂", eq: "＝" };
        (s.cons || []).forEach((c, ci) => {
          const rm = () => { snapshot(); s.cons.splice(ci, 1); scheduleRebuild(30); renderProps(); drawSketchOverlay(); };
          const mid = (i) => { const p = e.pts[i % n], q = e.pts[(i + 1) % n]; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; };
          if (c.k === "h" || c.k === "v") add(SYM[c.k], mid(c.s), 0, 13, "badge", rm, "Constraint entfernen");
          else if (c.k === "par" || c.k === "perp" || c.k === "eq") { add(SYM[c.k], mid(c.a), 0, 13, "badge", rm, "Constraint entfernen"); add(SYM[c.k], mid(c.b), 0, 13, "badge", rm, "Constraint entfernen"); }
          else if (c.k === "fix") add("🔒", e.pts[c.p], 12, -12, "badge", rm, "Fixierung entfernen");
        });
      }
    }
  }
  positionDims();
}
const CONS_LABEL = { h: (c) => `horizontal · Seg. ${c.s + 1}`, v: (c) => `vertikal · Seg. ${c.s + 1}`, len: (c) => `Länge Seg. ${c.s + 1} = ${c.d}`, par: (c) => `Seg. ${c.a + 1} ∥ ${c.b + 1}`, perp: (c) => `Seg. ${c.a + 1} ⟂ ${c.b + 1}`, eq: (c) => `Seg. ${c.a + 1} = ${c.b + 1} (gleich lang)`, fix: (c) => `Punkt ${c.p + 1} fixiert` };
function consClick(ev) {
  const f = feat(sketch.fid); const raw = pickLocal(ev, true); if (!raw) return;
  const ev2 = evalSketch(f); if (!ev2) return;
  const dist = camera.position.distanceTo(controls.target), upp = (2 * dist * Math.tan((camera.fov * Math.PI) / 360)) / canvas.clientHeight, thr = 9 * upp;
  let hit = null, best = Infinity;
  for (const e of ev2.shapes) {
    if (e.t !== "poly" || !e.pts) continue; e.src.id ||= newId();
    const n = e.pts.length;
    e.pts.forEach((p, i) => { const d = Math.hypot(p[0] - raw[0], p[1] - raw[1]); if (d < thr && d * 0.6 < best) { best = d * 0.6; hit = { sid: e.src.id, pt: i }; } });
    e.pts.forEach((p, i) => {
      const q = e.pts[(i + 1) % n], dx = q[0] - p[0], dy = q[1] - p[1], l2 = dx * dx + dy * dy || 1e-9;
      const t = Math.max(0, Math.min(1, ((raw[0] - p[0]) * dx + (raw[1] - p[1]) * dy) / l2)), d = Math.hypot(p[0] + t * dx - raw[0], p[1] + t * dy - raw[1]);
      if (d < thr && d < best) { best = d; hit = { sid: e.src.id, seg: i }; }
    });
  }
  if (!hit) sketch.csel = [];
  else { const i = sketch.csel.findIndex((c) => c.sid === hit.sid && c.seg === hit.seg && c.pt === hit.pt); if (i >= 0) sketch.csel.splice(i, 1); else sketch.csel.push(hit); }
  drawSketchOverlay(true);
}
function applyCons(kind) {
  const f = feat(sketch?.fid); if (!f) return; const ev = evalSketch(f); if (!ev) return;
  const sels = sketch.csel || []; if (!sels.length) { setMsg("Erst Segmente oder Punkte anklicken.", true); return; }
  const shapeOf = (sid) => f.shapes.find((x) => x.id === sid), evOf = (sid) => ev.shapes.find((x) => x.src.id === sid);
  let added = 0; snapshot();
  const push = (s, c) => { s.cons ||= []; if (!s.cons.some((x) => JSON.stringify(x) === JSON.stringify(c))) { s.cons.push(c); added++; } };
  const segs = sels.filter((c) => c.seg != null), pts = sels.filter((c) => c.pt != null);
  if (kind === "h" || kind === "v") segs.forEach((c) => push(shapeOf(c.sid), { k: kind, s: c.seg }));
  else if (kind === "len") segs.forEach((c) => { const e = evOf(c.sid), p = e.pts[c.seg], q = e.pts[(c.seg + 1) % e.pts.length]; push(shapeOf(c.sid), { k: "len", s: c.seg, d: Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) * 100) / 100 }); });
  else if (kind === "fix") pts.forEach((c) => { const e = evOf(c.sid), p = e.pts[c.pt]; push(shapeOf(c.sid), { k: "fix", p: c.pt, x: Math.round(p[0] * 100) / 100, y: Math.round(p[1] * 100) / 100 }); });
  else { // par / perp / eq: erstes Segment mit allen weiteren derselben Form
    if (segs.length < 2) { setMsg("Für diesen Constraint zwei Segmente wählen (Shift nicht nötig – einfach nacheinander anklicken).", true); undoStack.pop(); return; }
    const a = segs[0]; segs.slice(1).forEach((b) => { if (b.sid === a.sid) push(shapeOf(a.sid), { k: kind, a: a.seg, b: b.seg }); });
  }
  if (!added) { undoStack.pop(); setMsg(kind === "fix" ? "Für „Fix“ Punkte (Ecken) anklicken." : "Nichts hinzugefügt (gibt es schon oder falsche Auswahl).", true); return; }
  sketch.csel = []; scheduleRebuild(30); renderProps(); drawSketchOverlay(); setMsg("Constraint hinzugefügt");
}
$$("#consbar [data-cons]").forEach((b) => (b.onclick = () => applyCons(b.dataset.cons)));

// ------------------------------------------------------------------ Auswahl im Viewport (Kanten / Flächen / Punkt / Ebene)
let pick = null; // {kind, fid, base, m, geo, ghost, lines, faces, edges, hover, sel}
const pickGroup = new THREE.Group(); scene.add(pickGroup);
const ghostMat = new THREE.MeshBasicMaterial({ color: 0x9fc0ee, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false });
const faceMat = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
const selFaceMat = faceMat(0xff9f1a, 0.6), hovFaceMat = faceMat(0x35d0ff, 0.5);
function fatLine(arr, color, width) {
  const g = new LineSegmentsGeometry(); g.setPositions(arr);
  const m = new LineMaterial({ color, linewidth: width, depthTest: false, transparent: true }); m.resolution.set($("#view").clientWidth, $("#view").clientHeight); fatMats.push(m);
  const l = new LineSegments2(g, m); l.renderOrder = 20; return l;
}
function disposeObj(o) { if (!o) return; pickGroup.remove(o); if (o.geometry && o !== pick?.ghost && o !== pick?.lines && !o.isMesh) o.geometry.dispose?.(); else if (o.isMesh && o !== pick?.ghost) o.geometry.dispose(); }
function clearPickMeshes() {
  for (const o of [...pickGroup.children]) { pickGroup.remove(o); o.geometry?.dispose?.(); if (o.material?.isLineMaterial) { const i = fatMats.indexOf(o.material); if (i >= 0) fatMats.splice(i, 1); } }
}
const TITLES = { edges: "Kanten wählen", faces: "Flächen wählen (offene Seiten)", point: "Fläche anklicken, um die Bohrung zu platzieren", plane: "Ebene wählen: ebene Fläche anklicken" };
function enterPick(kind, fid) {
  if (pick) exitPick(true);
  pick = { kind, fid, base: null, hover: null };
  sel = fid; $("#pickbar").hidden = false; $("#pickTitle").textContent = TITLES[kind];
  $("#pickClear").hidden = !(kind === "edges" || kind === "faces"); $("#pickOk").textContent = kind === "edges" || kind === "faces" ? "✔ OK" : "Abbrechen";
  if (sketch) { controls.enableRotate = true; $("#sketchbar").hidden = true; }
  $("#hint").textContent = kind === "edges" ? "Kante anklicken zum Auswählen / Abwählen" : "Fläche anklicken";
  canvas.style.cursor = "crosshair"; renderTree(); renderProps(); scheduleRebuild(10);
  if (kind === "plane") setView("iso");
}
function exitPick(silent) {
  if (!pick) return; const wasPlane = pick.kind === "plane";
  clearPickMeshes(); pick = null; $("#pickbar").hidden = true; $("#hint").textContent = ""; canvas.style.cursor = "";
  if (sketch) { controls.enableRotate = false; $("#sketchbar").hidden = false; $("#skPlane").value = typeof feat(sketch.fid)?.plane === "object" ? "face" : feat(sketch.fid)?.plane; if (wasPlane) alignCameraToSketch(); drawSketchOverlay(); }
  if (!silent) { renderProps(); renderTree(); scheduleRebuild(30); }
}
function setupPickBase(base) {
  clearPickMeshes(); pick.base = base; pick.hover = null; pick.ghost = pick.lines = null;
  if (!base) { setMsg("Davor gibt es noch keinen Körper – zuerst etwas erstellen.", true); updatePickBar(); return; }
  const m = meshShape(base, 0.1, 0.2); pick.m = m;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(m.vertices, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(m.normals, 3)); g.setIndex(new THREE.Uint32BufferAttribute(m.triangles, 1));
  pick.geo = g; pick.ghost = new THREE.Mesh(g, ghostMat); pick.ghost.renderOrder = 5; pickGroup.add(pick.ghost);
  const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.Float32BufferAttribute(m.lines, 3));
  pick.lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x9db8dd, transparent: true, opacity: 0.55, depthTest: false })); pick.lines.renderOrder = 6; pick.lines.visible = pick.kind === "edges"; pickGroup.add(pick.lines);
  pick.faces = new Map(base.faces.map((f) => [f.hashCode, f])); pick.edges = new Map(base.edges.map((e) => [e.hashCode, e]));
  refreshSelection();
}
function faceSubsetMesh(hashes, mat) {
  const idx = [];
  for (const g of pick.m.faceGroups) if (hashes.has(g.faceId)) for (let i = g.start; i < g.start + g.count; i++) idx.push(pick.m.triangles[i]);
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", pick.geo.getAttribute("position")); geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, mat); mesh.renderOrder = 7; return mesh;
}
function edgeSegments(hashes) {
  const arr = [];
  for (const g of pick.m.edgeGroups) if (hashes.has(g.edgeId)) for (let i = g.start * 3; i < (g.start + g.count) * 3; i++) arr.push(pick.m.lines[i]);
  return arr;
}
function refreshSelection() {
  if (pick.selObj) { pickGroup.remove(pick.selObj); pick.selObj = null; }
  const f = feat(pick.fid); if (!f || !pick.base) { updatePickBar(); return; }
  if (pick.kind === "edges") {
    const hs = new Set(matchEdges(pick.base, f.refs).filter((h) => h != null)); pick.selCount = hs.size;
    const a = edgeSegments(hs); if (a.length) { pick.selObj = fatLine(a, 0xff9f1a, 4); pickGroup.add(pick.selObj); }
  } else if (pick.kind === "faces") {
    const hs = new Set(matchFaces(pick.base, f.refs).filter((h) => h != null)); pick.selCount = hs.size;
    if (hs.size) { pick.selObj = faceSubsetMesh(hs, selFaceMat); pickGroup.add(pick.selObj); }
  }
  updatePickBar(); requestRender();
}
function updatePickBar() { if (!pick) return; const n = pick.selCount || 0; $("#pickCount").textContent = pick.kind === "edges" ? `${n} Kante(n)` : pick.kind === "faces" ? `${n} Fläche(n)` : ""; }
function setHover(hit) {
  const key = hit ? hit.type + hit.id : "";
  if (pick.hoverKey === key) return; pick.hoverKey = key;
  if (pick.hover) { pickGroup.remove(pick.hover); pick.hover = null; }
  if (hit) {
    pick.hover = hit.type === "edge" ? fatLine(edgeSegments(new Set([hit.id])), 0x35d0ff, 5) : faceSubsetMesh(new Set([hit.id]), hovFaceMat);
    pickGroup.add(pick.hover);
  }
  canvas.style.cursor = hit ? "pointer" : "crosshair"; requestRender();
}
function faceAt(tri) { const pos = tri * 3; for (const g of pick.m.faceGroups) if (pos >= g.start && pos < g.start + g.count) return g.faceId; return null; }
function edgeAt(vi) { for (const g of pick.m.edgeGroups) if (vi >= g.start && vi < g.start + g.count) return g.edgeId; return null; }
function pickRay(ev) {
  if (!pick?.ghost) return null;
  const r = canvas.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera);
  const dist = camera.position.distanceTo(controls.target); ray.params.Line.threshold = dist * 0.006;
  const fh = ray.intersectObject(pick.ghost, false)[0];
  if (pick.kind === "edges") {
    const eh = ray.intersectObject(pick.lines, false)[0];
    if (eh && (!fh || eh.distance <= fh.distance + dist * 0.02)) { const id = edgeAt(eh.index); if (id != null) return { type: "edge", id }; }
    return null;
  }
  if (fh) { const id = faceAt(fh.faceIndex); if (id != null) return { type: "face", id, point: fh.point }; }
  return null;
}
let hoverQueued = false;
canvas.addEventListener("pointermove", (ev) => {
  if (!pick || !pick.ghost || ev.buttons || hoverQueued) return; hoverQueued = true;
  requestAnimationFrame(() => { hoverQueued = false; if (pick?.ghost) setHover(pickRay(ev)); });
});
let downPos = null;
canvas.addEventListener("pointerdown", (ev) => { if (pick && ev.button === 0) downPos = [ev.clientX, ev.clientY]; });
canvas.addEventListener("pointerup", (ev) => {
  if (!pick || ev.button !== 0 || !downPos) return;
  const moved = Math.hypot(ev.clientX - downPos[0], ev.clientY - downPos[1]); downPos = null; if (moved > 4) return;
  const hit = pickRay(ev); if (hit) onPick(hit);
});
const r2 = (v) => Math.round(v * 100) / 100;
function onPick(hit) {
  const f = feat(pick.fid); if (!f) return;
  if (pick.kind === "edges" || pick.kind === "faces") {
    const edges = pick.kind === "edges"; f.refs ||= [];
    const hs = (edges ? matchEdges : matchFaces)(pick.base, f.refs), i = hs.indexOf(hit.id);
    snapshot();
    if (i >= 0) f.refs.splice(i, 1); else f.refs.push(edges ? edgeDesc(pick.edges.get(hit.id)) : faceDesc(pick.faces.get(hit.id)));
    refreshSelection(); renderProps(); scheduleRebuild(30);
  } else if (pick.kind === "point") {
    const face = pick.faces.get(hit.id), n = face.normalAt(hit.point.toArray());
    snapshot(); f.px = r2(hit.point.x); f.py = r2(hit.point.y); f.pz = r2(hit.point.z); f.n = [n.x, n.y, n.z];
    exitPick(); setMsg("Bohrung platziert – Position und Maße rechts anpassbar.");
  } else if (pick.kind === "plane") {
    const face = pick.faces.get(hit.id);
    if (!/plane/i.test(String(face.geomType))) { setMsg("Bitte eine ebene Fläche wählen.", true); return; }
    const d = faceDesc(face); snapshot(); f.plane = { ...planeFromFace(d.c, d.n), c: d.c }; f.offset = 0;
    exitPick(); renderProps(); setMsg("Skizzenebene: gewählte Fläche");
  }
}
$("#pickOk").onclick = () => exitPick();
$("#pickClear").onclick = () => { const f = feat(pick?.fid); if (!f) return; snapshot(); f.refs = []; refreshSelection(); renderProps(); scheduleRebuild(30); };
function pickButtons(f) {
  const b = [];
  const mk = (txt, kind) => el("button", { class: "accent", onclick: () => enterPick(kind, f.id) }, txt);
  if ((f.type === "fillet" || f.type === "chamfer") && f.sel === "picked") b.push(mk(`🖱 Kanten wählen (${f.refs?.length || 0})`, "edges"));
  if (f.type === "shell" && f.open === "picked") b.push(mk(`🖱 Flächen wählen (${f.refs?.length || 0})`, "faces"));
  if (f.type === "draft" && f.sel === "picked") b.push(mk(`🖱 Flächen wählen (${f.refs?.length || 0})`, "faces"));
  if (f.type === "presspull") b.push(mk(`🖱 Fläche wählen (${f.refs?.length || 0})`, "faces"));
  if (f.type === "hole") b.push(mk(f.n ? "🖱 Neu auf Fläche platzieren" : "🖱 Auf Fläche platzieren", "point"));
  if (f.type === "sketch") b.push(mk("🖱 Fläche als Ebene wählen", "plane"));
  return b;
}


// ------------------------------------------------------------------ Konfigurationen
function renderConfigs() {
  const sel = $("#cfgSel"); if (!sel) return; sel.innerHTML = "";
  sel.append(new Option("Standard (Basiswerte)", "-1"));
  (doc.configs || []).forEach((c, i) => sel.append(new Option(c.name, String(i))));
  sel.value = String(doc.activeConfig ?? -1);
}
$("#cfgSel").onchange = (e) => { snapshot(); const v = parseInt(e.target.value, 10); doc.activeConfig = v < 0 ? null : v; renderParams(); scheduleRebuild(30); setMsg(v < 0 ? "Basiswerte aktiv" : "Konfiguration: " + doc.configs[v].name); };
$("#cfgAdd").onclick = () => {
  const name = prompt("Name der neuen Konfiguration (übernimmt die aktuellen Parameterwerte):", "Variante " + ((doc.configs?.length || 0) + 1)); if (!name) return;
  snapshot(); doc.configs ||= []; const values = {}; doc.params.forEach((p) => { values[p.name] = cfgVal(p); });
  doc.configs.push({ name, values }); doc.activeConfig = doc.configs.length - 1; renderConfigs(); renderParams(); setDirty(true);
};
$("#cfgDel").onclick = () => { const i = doc.activeConfig; if (i == null || i < 0) return; snapshot(); doc.configs.splice(i, 1); doc.activeConfig = null; renderConfigs(); renderParams(); scheduleRebuild(30); };
const cfgVal = (p) => { const c = doc.configs?.[doc.activeConfig ?? -1]; return c && p.name in c.values ? c.values[p.name] : p.value; };

// ------------------------------------------------------------------ Info-Panel (Masse, Baugruppe)
function openInfo(title, ...kids) {
  const p = $("#infoPanel"); p.innerHTML = ""; p.hidden = false;
  p.append(el("h4", {}, el("span", {}, title), el("button", { class: "mini", onclick: () => (p.hidden = true) }, "✕")), ...kids);
  return p;
}
const row = (...k) => el("div", { class: "row" }, ...k);
const tbl = (rows) => el("table", {}, ...rows.map((r) => el("tr", {}, ...r.map((c, i) => el(i === 0 ? "th" : "td", {}, c)))));

let massMat = "PLA", massDens = 1.24;
function openMass() {
  if (!lastRes?.shape) { setMsg("Kein Körper vorhanden.", true); return; }
  const draw = () => {
    const parts = (lastRes.bodyShapes || []).map((b) => ({ no: b.no, mp: massProps(meshShape(b.shape, 0.05, 0.1), massDens) }));
    const tot = massProps(meshShape(lastRes.shape, 0.05, 0.1), massDens);
    const matSel = el("select", {}, ...MATERIALS.map(([n, d]) => el("option", { value: n }, `${n} (${d} g/cm³)`)));
    matSel.value = massMat; matSel.onchange = () => { massMat = matSel.value; massDens = MATERIALS.find((m) => m[0] === massMat)[1]; draw(); };
    const dens = el("input", { type: "number", step: "0.01", value: massDens }); dens.onchange = () => { massDens = parseFloat(dens.value) || 1; massMat = ""; draw(); };
    const f1 = (x, d = 2) => fmt(x, d);
    openInfo("⚖️ Masseneigenschaften", row("Material", matSel, "Dichte", dens, "g/cm³"),
      tbl([["Gesamt", ""], ["Volumen", `${f1(tot.volumeCm3)} cm³`], ["Masse (massiv)", `${f1(tot.massG, 1)} g`], ["Oberfläche", `${f1(tot.areaCm2)} cm²`],
        ["Schwerpunkt", `X ${f1(tot.center[0])} · Y ${f1(tot.center[1])} · Z ${f1(tot.center[2])} mm`], ["Abmessungen", `${f1(tot.bbox.size[0])} × ${f1(tot.bbox.size[1])} × ${f1(tot.bbox.size[2])} mm`]]),
      parts.length > 1 ? tbl([["Körper", "Volumen · Masse · Schwerpunkt"], ...parts.map((q) => ["K" + q.no, `${f1(q.mp.volumeCm3)} cm³ · ${f1(q.mp.massG, 1)} g · (${f1(q.mp.center[0], 1)}, ${f1(q.mp.center[1], 1)}, ${f1(q.mp.center[2], 1)})`])]) : "",
      el("div", { class: "hint" }, "Gedruckt wiegt das Teil weniger: Füllung und Wände bestimmen das (siehe Slicer)."));
  };
  draw();
}

function openAssembly() {
  if (!lastRes?.bodyShapes?.length) { setMsg("Kein Körper vorhanden.", true); return; }
  const out = el("div", {}), study = el("div", {});
  const check = () => {
    out.innerHTML = "";
    const hits = checkInterference(lastRes);
    out.append(hits.length ? tbl([["Kollision", "Überschneidung"], ...hits.map((h) => [`K${h.a} ↔ K${h.b}`, `${fmt(h.volume / 1000, 3)} cm³`])]) : el("div", { class: "ok" }, "✔ Keine Überschneidung zwischen den Körpern"));
    if (lastRes.bodyShapes.length < 2) out.append(el("div", { class: "hint" }, "Nur ein Körper – für Baugruppen weitere Körper mit „Neuer Körper“ anlegen."));
  };
  const ps = el("select", {}, ...doc.params.map((p) => el("option", { value: p.name }, p.name)));
  const from = el("input", { type: "number", value: 0 }), to = el("input", { type: "number", value: 90 }), steps = el("input", { type: "number", value: 18, min: 2, max: 60 });
  const run = () => {
    if (!doc.params.length) { study.textContent = "Lege zuerst einen Parameter an und trage ihn im Gelenk als Wert ein (z. B. winkel)."; return; }
    study.textContent = "Berechne …";
    setTimeout(() => {
      try {
        const rows = motionStudy((d) => rebuild(d, doc.rb ?? Infinity), doc, ps.value, parseFloat(from.value), parseFloat(to.value), Math.max(2, Math.min(60, parseInt(steps.value, 10) || 18)));
        study.innerHTML = "";
        const bad = rows.filter((r) => r.hits.length).length;
        study.append(el("div", { class: bad ? "bad" : "ok" }, bad ? `✖ Kollision in ${bad} von ${rows.length} Stellungen` : `✔ Frei in allen ${rows.length} Stellungen`),
          el("table", {}, ...rows.map((r) => { const tr = el("tr", { class: "clk", title: "Wert übernehmen" }, el("td", {}, `${ps.value} = ${fmt(r.value, 1)}`), el("td", { class: r.hits.length ? "bad" : "ok" }, r.hits.length ? "✖ " + r.hits.map((h) => `K${h.a}↔K${h.b} ${fmt(h.volume / 1000, 3)} cm³`).join(", ") : "✔ frei"));
            tr.onclick = () => { const p = doc.params.find((q) => q.name === ps.value); snapshot(); p.value = r.value; renderParams(); scheduleRebuild(30); setTimeout(check, 400); }; return tr; })));
      } catch (e) { study.textContent = "Bewegungsstudie fehlgeschlagen: " + e.message; }
    }, 30);
  };
  openInfo("⚙️ Baugruppe", row(el("button", { class: "accent", onclick: check }, "Interferenz prüfen")), out,
    el("h4", { style: "margin-top:12px" }, "Bewegungsstudie"),
    el("div", { class: "hint" }, "Ein Parameter (z. B. „winkel“) steuert das Gelenk. Das Programm fährt ihn durch und meldet Kollisionen."),
    row("Parameter", ps, "von", from, "bis", to, "Schritte", steps, el("button", { class: "accent", onclick: run }, "▶ Starten")), study);
  check();
}

function renderSheetInfo(box, f) {
  let info;
  try { const fl = sheetFlat(parsePts(f.pts), evalExpr(f.t, lastRes?.params || {}), evalExpr(f.r, lastRes?.params || {}), evalExpr(f.k, lastRes?.params || {}), evalExpr(f.w, lastRes?.params || {})); info = fl; } catch (e) { box.append(el("div", { class: "hint" }, "Abwicklung: " + e.message)); return; }
  box.append(el("div", { class: "hint", style: "margin:6px 0" }, `Abwicklung: ${fmt(info.length, 2)} × ${fmt(info.width, 1)} mm · ${info.bends.length} Biegung(en)${info.bends.map((b) => ` · ${fmt(b.angle, 0)}° bei ${fmt(b.at, 1)} mm`).join("")}`));
  box.append(el("div", { class: "btnrow" }, el("button", { class: "accent", onclick: async () => { const p = await saveBytes(baseName() + "-flach.dxf", [{ name: "DXF", extensions: ["dxf"] }], new TextEncoder().encode(flatDXF(info))); if (p) setMsg("Flachmuster exportiert: " + p); } }, "📐 Flachmuster als DXF")));
}

async function importStep() {
  let res;
  if (api) res = await api.openFile({ filters: [{ name: "STEP", extensions: ["step", "stp"] }] });
  else res = await new Promise((resolve) => { const i = el("input", { type: "file", accept: ".step,.stp" }); i.onchange = async () => resolve(i.files[0] ? { path: i.files[0].name, data: new Uint8Array(await i.files[0].arrayBuffer()) } : null); i.click(); });
  if (!res) return;
  try {
    let bin = ""; const u8 = res.data; for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    snapshot();
    const f = { id: newId(), ...DEFAULTS.import(), name: "Import " + res.path.split(/[\\/]/).pop(), data: btoa(bin) };
    if (!doc.features.some((x) => !x.suppressed && ["box", "cylinder", "sphere", "cone", "sketch", "sheet", "import"].includes(x.type))) f.op = "join"; else f.op = "new";
    doc.features.push(f); sel = f.id; setMsg("Lese STEP …");
    await preloadImports(doc);
    renderTree(); renderProps(); scheduleRebuild(30);
  } catch (e) { setMsg("STEP-Import fehlgeschlagen: " + (e.message || e), true); }
}

// ------------------------------------------------------------------ Datei / Export
async function saveBytes(defaultName, filters, bytes) {
  if (api) return api.saveFile({ defaultName, filters, data: bytes });
  const a = el("a", { href: URL.createObjectURL(new Blob([bytes])), download: defaultName }); document.body.append(a); a.click(); a.remove(); return defaultName;
}
const baseName = () => (fileName || "modell").replace(/\.cadlite$/i, "");
async function doSave(forceDialog) {
  const bytes = new TextEncoder().encode(JSON.stringify({ app: "CadLite", version: 1, doc }, null, 1));
  const path = await (api ? api.saveFile({ defaultName: baseName() + ".cadlite", filters: [{ name: "CadLite-Projekt", extensions: ["cadlite"] }], data: bytes, path: forceDialog ? null : filePath }) : saveBytes(baseName() + ".cadlite", [], bytes));
  if (path) { filePath = path; fileName = path.split(/[\\/]/).pop(); setDirty(false); setMsg("Gespeichert: " + fileName); }
}
async function doOpen() {
  if (dirty && !confirm("Ungespeicherte Änderungen verwerfen?")) return;
  let res;
  if (api) res = await api.openFile({ filters: [{ name: "CadLite-Projekt", extensions: ["cadlite"] }] });
  else res = await new Promise((resolve) => { const i = el("input", { type: "file", accept: ".cadlite,.json" }); i.onchange = async () => resolve(i.files[0] ? { path: i.files[0].name, data: new Uint8Array(await i.files[0].arrayBuffer()) } : null); i.click(); });
  if (!res) return;
  try { const j = JSON.parse(new TextDecoder().decode(res.data)); loadDoc(j.doc, res.path); } catch (e) { alert("Datei konnte nicht gelesen werden: " + e.message); }
}
function loadDoc(d, path) {
  doc = d; doc.bed ||= { ...DEFAULT_BED }; doc.params ||= []; undoStack.length = redoStack.length = 0; sel = null; if (pick) exitPick(true); exitSketch(true);
  filePath = path || null; fileName = path ? path.split(/[\\/]/).pop() : null;
  rebuildBed(); renderAll(); preloadImports(doc).catch((e) => setMsg("Import fehlgeschlagen: " + e.message, true)).then(() => scheduleRebuild(30)); setDirty(false); setTimeout(() => setView("iso"), 400);
}
function newProject() {
  if (dirty && !confirm("Ungespeicherte Änderungen verwerfen?")) return;
  loadDoc({ params: [], features: [], bed: { ...doc.bed } }); setView("iso");
}
function exportMesh(kind) {
  if (!lastRes?.shape) { setMsg("Nichts zu exportieren – kein Körper vorhanden.", true); return; }
  setMsg("Exportiere …");
  setTimeout(async () => {
    try {
      if (kind === "step") {
        const blob = lastRes.shape.blobSTEP(); const bytes = new Uint8Array(await blob.arrayBuffer());
        const p = await saveBytes(baseName() + ".step", [{ name: "STEP", extensions: ["step", "stp"] }], bytes); if (p) setMsg("STEP exportiert: " + p);
        return;
      }
      const m = meshShape(lastRes.shape, 0.02, 0.08);
      const bytes = kind === "stl" ? toBinarySTL(m) : kind === "obj" ? toOBJ(m, baseName()) : kind === "glb" ? toGLB(m, baseName()) : toThreeMF(m, baseName());
      const ext = kind;
      const p = await saveBytes(`${baseName()}.${ext}`, [{ name: ext.toUpperCase(), extensions: [ext] }], bytes);
      if (p) setMsg(`${ext.toUpperCase()} exportiert (${fmt(bytes.length / 1024, 0)} KB, ${m.triangles.length / 3} Dreiecke)`);
    } catch (e) { setMsg("Export fehlgeschlagen: " + (e.message || e), true); }
  }, 30);
}

// ------------------------------------------------------------------ Bindings
function renderAll() { renderTree(); renderProps(); renderParams(); renderConfigs(); $("#bedX").value = doc.bed.x; $("#bedY").value = doc.bed.y; $("#bedZ").value = doc.bed.z; drawSketchOverlay(); }
// Menüleiste: Klick öffnet, Hover wechselt, Außenklick/Esc schließt
const closeMenus = () => $$("#toolbar .open").forEach((m) => m.classList.remove("open"));
$$("#toolbar .menu > .mtop").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const m = b.parentElement, was = m.classList.contains("open"); closeMenus(); if (!was) m.classList.add("open"); }));
$$("#toolbar .menu").forEach((m) => m.addEventListener("mouseenter", () => { if ($("#toolbar .menu.open") && !m.classList.contains("open")) { closeMenus(); m.classList.add("open"); } }));
$$("#toolbar .subtop").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const m = b.parentElement, was = m.classList.contains("open"); $$("#toolbar .subm.open").forEach((x) => { if (x !== m) x.classList.remove("open"); }); m.classList.toggle("open", !was); }));
document.addEventListener("click", closeMenus);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenus(); });
$("#toolbar").addEventListener("wheel", (e) => { if (e.deltaY) { e.currentTarget.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
$$("#toolbar [data-add]").forEach((b) => (b.onclick = () => addFeature(b.dataset.add)));
const ACT = { new: newProject, open: doOpen, save: () => doSave(false), undo, redo, "export-stl": () => exportMesh("stl"), "export-3mf": () => exportMesh("3mf"), "export-step": () => exportMesh("step") };
ACT.slicer = openSlicer;
ACT["export-obj"] = () => exportMesh("obj"); ACT["export-glb"] = () => exportMesh("glb");
ACT.mass = openMass; ACT.assembly = openAssembly; ACT["import-step"] = importStep;
ACT.update = async () => { if (!window.cadAPI?.checkUpdates) { setMsg("Updates gibt es nur in der installierten App.", true); return; } setMsg("Suche nach Updates …"); const r = await window.cadAPI.checkUpdates(); if (r?.status === "current") setMsg("CadLite ist aktuell"); };
$$("#toolbar [data-act]").forEach((b) => (b.onclick = () => ACT[b.dataset.act]()));
$$("#viewbtns [data-view]").forEach((b) => (b.onclick = () => setView(b.dataset.view)));
$$("#viewbtns [data-toggle]").forEach((b) => (b.onclick = () => {
  const k = b.dataset.toggle; toggles[k] = !toggles[k]; b.classList.toggle("on", toggles[k]);
  if (k === "bed") bedGroup.visible = toggles.bed; if (k === "axes") axes.visible = toggles.axes;
  if (k === "edges" && modelEdges) modelEdges.visible = toggles.edges; if (k === "wire") modelMat.wireframe = toggles.wire;
  if (k === "clip") { clipOn = toggles.clip; $("#clipbar").hidden = !clipOn; updateClip(); }
  if (k === "over") { if (modelMesh) { colorize(modelMesh.geometry, lastMesh); modelMesh.geometry.attributes.color.needsUpdate = true; } setMsg(toggles.over ? `Überhang (> 50°): ${fmt(overArea / 100, 2)} cm² rot markiert` : "Überhang-Anzeige aus"); }
  requestRender();
}));
for (const k of ["X", "Y", "Z"]) $("#bed" + k).oninput = (e) => { const v = parseFloat(e.target.value); if (v > 0) { snapshot("bed"); doc.bed[k.toLowerCase()] = v; rebuildBed(); updateStatus(); } };
window.addEventListener("keydown", (e) => {
  const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || "");
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
  else if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); doSave(e.shiftKey); }
  else if (mod && e.key.toLowerCase() === "o") { e.preventDefault(); doOpen(); }
  else if (mod && e.key.toLowerCase() === "n") { e.preventDefault(); newProject(); }
  else if ((e.key === "Escape" || e.key === "Enter") && pick && !typing) { exitPick(); }
  else if (e.key === "Escape" && sketch?.tool === "cons" && sketch.csel?.length) { sketch.csel = []; drawSketchOverlay(true); }
  else if (e.key === "Escape" && sketch) { if (sketch.p0 || sketch.pts?.length) { sketch.p0 = null; sketch.pts = []; sketch.live = null; setTool(sketch.tool); } else exitSketch(); }
  else if (e.key === "Enter" && sketch && !typing) { if (sketch.tool === "poly") closePoly(); else exitSketch(); }
  else if (e.key === "Delete" && !typing && sel && !sketch) deleteFeature(sel);
});
window.addEventListener("beforeunload", (e) => { if (dirty && api) { e.preventDefault(); e.returnValue = ""; } });

// ------------------------------------------------------------------ Demo
function demoDoc() {
  const id = () => newId();
  return {
    params: [{ name: "breite", value: 70 }, { name: "tiefe", value: 44 }, { name: "platte", value: 6 }, { name: "bohr", value: 2.2 }],
    bed: { ...DEFAULT_BED },
    features: [
      { id: id(), ...DEFAULTS.sketch("XY"), name: "Grundplatte", dist: "platte", shapes: [{ id: id(), t: "rect", x: "-breite/2", y: "-tiefe/2", w: "breite", h: "tiefe", r: 7 }] },
      { id: id(), ...DEFAULTS.cylinder(), name: "Zapfen", r: 13, h: 22, z: 0 },
      { id: id(), ...DEFAULTS.hole(), name: "Mittelbohrung", r: 6, depth: 40, px: 0, py: 0, pz: 22, n: [0, 0, 1] },
      { id: id(), ...DEFAULTS.sketch("XY"), name: "Befestigungslöcher", offset: "platte", dist: "-platte", op: "cut",
        shapes: [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => ({ id: id(), t: "circ", cx: a * 27, cy: b * 15, r: "bohr" })) },
      { id: id(), ...DEFAULTS.chamfer(), name: "Fase oben", r: 1.2, sel: "top" },
      { id: id(), ...DEFAULTS.place() },
    ],
  };
}

// ------------------------------------------------------------------ Start
// ------------------------------------------------------------------ Schnitt, ViewCube, Ausrichtung
renderer.localClippingEnabled = true;
function updateClip() {
  const ax = +$("#clipAxis").value, mn = lastBox ? lastBox.min[ax] : -50, mx = lastBox ? lastBox.max[ax] : 50, sl2 = $("#clipPos");
  const val = mn + ((mx - mn) * sl2.value) / 100, flip = $("#clipFlip").checked, nv = [0, 0, 0]; nv[ax] = flip ? 1 : -1;
  clipPlane.normal.set(...nv); clipPlane.constant = flip ? -val : val;
  $("#clipVal").textContent = `${"XYZ"[ax]} = ${fmt(val, 1)} mm`;
  const pl = clipOn ? [clipPlane] : [];
  modelMat.clippingPlanes = pl; modelMat.needsUpdate = true; if (edgeMat) { edgeMat.clippingPlanes = pl; edgeMat.needsUpdate = true; }
  requestRender();
}
["clipAxis", "clipPos", "clipFlip"].forEach((id) => ($("#" + id).oninput = updateClip));

const cubeEl = $("#vcube .cube");
function updateCube() {
  camera.updateMatrixWorld(); const e = camera.matrixWorldInverse.copy(camera.matrixWorld).invert().elements;
  // Welt -> Kamera (Spalten), CSS-y zeigt nach unten
  const d = [1, -1, 1], m = []; for (let j = 0; j < 3; j++) { for (let i = 0; i < 3; i++) m.push(d[i] * d[j] * e[j * 4 + i]); m.push(0); } m.push(0, 0, 0, 1);
  cubeEl.style.transform = `matrix3d(${m.join(",")})`;
}
controls.addEventListener("change", updateCube);
$$("#vcube .face").forEach((f) => (f.onclick = () => setView(f.dataset.v)));
updateCube();

$("#orientBtn").onclick = () => {
  if (!lastMesh) { setMsg("Kein Körper vorhanden", true); return; }
  const res = analyzeOrientations(lastMesh, 50);
  const score = (o) => o.over - 0.5 * o.contact + 2 * o.height;
  const cur = res[0], best = res.slice().sort((a, b) => score(a) - score(b))[0];
  if (best === cur || score(best) > score(cur) - 5) { setMsg(`Aktuelle Ausrichtung ist gut (Überhang ${fmt(cur.over / 100, 2)} cm²)`); return; }
  snapshot(); if (doc.rb != null) delete doc.rb;
  const mv = { id: newId(), ...DEFAULTS.move(), name: "Druckausrichtung", rx: best.rx, ry: best.ry };
  doc.features.push(mv, { id: newId(), ...DEFAULTS.place() }); sel = mv.id;
  renderTree(); renderProps(); scheduleRebuild(30);
  setMsg(`Ausgerichtet (${best.name}): Überhang ${fmt(cur.over / 100, 2)} → ${fmt(best.over / 100, 2)} cm², Höhe ${fmt(best.height, 0)} mm`);
};

// ------------------------------------------------------------------ Slicer
let sl = { res: null, group: null, ends: [], running: false };
const SL_FIELDS = [
  ["Qualität", [["layer", "Schichthöhe (mm)", "n"], ["firstLayer", "Erste Schicht (mm)", "n"], ["lineWidth", "Linienbreite (mm)", "n"]]],
  ["Wände & Haut", [["walls", "Wände", "n"], ["top", "Deckschichten", "n"], ["bottom", "Bodenschichten", "n"]]],
  ["Füllung", [["infill", "Füllung (%)", "n"], ["pattern", "Muster", "s", [["grid", "Gitter"], ["lines", "Linien"]]]]],
  ["Temperatur & Kühlung", [["nozzle", "Düse (°C)", "n"], ["firstNozzle", "Düse 1. Schicht (°C)", "n"], ["bed", "Bett (°C)", "n"], ["fanOn", "Bauteillüfter einschalten", "b"], ["fan", "Lüfter (%)", "n"], ["fanFromLayer", "Lüfter ab Schicht", "n"]]],
  ["Geschwindigkeit (mm/s)", [["speed", "Drucken", "n"], ["wallSpeed", "Außenwand", "n"], ["infillSpeed", "Füllung", "n"], ["firstSpeed", "Erste Schicht", "n"], ["travelSpeed", "Leerfahrt", "n"]]],
  ["Bett-Mesh (im Start-G-Code)", [["mesh", "Mesh", "s", MESH_MODES], ["meshSlot", "UBL-Slot", "n"]]],
  ["Rückzug", [["retract", "Länge (mm)", "n"], ["retractSpeed", "Tempo (mm/s)", "n"]]],
  ["Haftung & Stützen", [["adhesion", "Haftung", "s", [["none", "Keine"], ["skirt", "Skirt"], ["brim", "Brim"]]], ["brimLines", "Brim-Linien", "n"], ["support", "Stützen", "b"], ["supportAngle", "Stützen ab Winkel (°)", "n"]]],
  ["Material", [["filament", "Filament-Ø (mm)", "n"], ["flow", "Fluss (%)", "n"], ["density", "Dichte (g/cm³)", "n"]]],
];
const SL_COLORS = { "WALL-OUTER": 0xff7a45, "WALL-INNER": 0xffb347, SKIN: 0xffe14d, FILL: 0xd05050, SUPPORT: 0x4dd2c4, SKIRT: 0x9aa7b8, TRAVEL: 0x3a77ff };
const SL_NAMES = { "WALL-OUTER": "Außenwand", "WALL-INNER": "Innenwand", SKIN: "Boden/Decke", FILL: "Füllung", SUPPORT: "Stützen", SKIRT: "Skirt/Brim", TRAVEL: "Leerfahrt" };
function slOpts() { doc.slicer ||= {}; return { ...SLICER_DEFAULTS, ...doc.slicer, bedX: doc.bed.x, bedY: doc.bed.y }; }
function openSlicer() {
  const P = $("#slicer"); P.hidden = false; P.innerHTML = ""; const o = slOpts();
  P.append(el("div", { style: "display:flex;justify-content:space-between;align-items:center" }, el("b", { style: "font-size:14px" }, "🧅 Slicer"), el("button", { onclick: closeSlicer }, "✕ Schließen")));
  const prof = el("select"); prof.append(new Option("Profil wählen …", "")); Object.keys(SLICER_PROFILES).forEach((k) => prof.append(new Option(k, k)));
  prof.onchange = () => { if (!prof.value) return; doc.slicer = { ...SLICER_PROFILES[prof.value] }; openSlicer(); };
  P.append(el("div", { class: "row" }, el("label", {}, "Profil (Ender 3, PLA)"), prof));
  for (const [title, fields] of SL_FIELDS) {
    P.append(el("h3", {}, title));
    for (const [k, label, kind, opts] of fields) {
      const holder = doc.slicer; let ctl;
      if (kind === "s") { ctl = el("select"); opts.forEach(([v, l]) => ctl.append(new Option(l, v))); ctl.value = o[k]; ctl.onchange = () => { holder[k] = ctl.value; }; }
      else if (kind === "b") { ctl = el("input", { type: "checkbox" }); ctl.checked = !!o[k]; ctl.onchange = () => { holder[k] = ctl.checked; }; }
      else { ctl = el("input", { value: o[k], type: "number", step: "any" }); ctl.oninput = () => { const v = parseFloat(ctl.value); if (v >= 0) holder[k] = v; }; }
      P.append(el("div", { class: "row" }, el("label", {}, label), ctl));
    }
  }
  P.append(el("h3", {}, "Druck-Start / Druck-Ende (G-Code)"));
  P.append(el("div", { class: "hint" }, "Platzhalter: " + GCODE_VARS));
  for (const [key, label, def] of [["startGcode", "Start-G-Code", DEFAULT_START], ["endGcode", "End-G-Code", DEFAULT_END]]) {
    const ta = el("textarea", { rows: 9, spellcheck: "false", style: "width:100%;font-family:monospace;font-size:11px;margin-top:4px" });
    ta.value = doc.slicer[key] || def; ta.oninput = () => { doc.slicer[key] = ta.value; };
    P.append(el("div", { class: "row" }, el("label", {}, label), el("button", { onclick: () => { delete doc.slicer[key]; ta.value = def; } }, "Standard")), ta);
  }
  P.append(el("button", { class: "accent big", id: "slGo", onclick: runSlicer }, "▶ Slicen"));
  P.append(el("div", { class: "bar" }, el("i", { id: "slBar" })), el("div", { class: "hint", id: "slMsg" }, ""), el("div", { id: "slOut" }));
  if (sl.res) showSliceResult();
}
function closeSlicer() { $("#slicer").hidden = true; clearSlicePreview(); if (modelMesh) modelMesh.visible = true; if (modelEdges) modelEdges.visible = toggles.edges; requestRender(); }
function clearSlicePreview() { if (sl.group) { scene.remove(sl.group); sl.group.traverse((o) => o.geometry?.dispose()); sl.group = null; } }
async function runSlicer() {
  if (sl.running) return; if (!lastMesh) { $("#slMsg").textContent = "Kein Körper vorhanden"; return; }
  const B = doc.bed, sz = lastBox.max.map((v, i) => v - lastBox.min[i]);
  if (sz[0] > B.x || sz[1] > B.y || sz[2] > B.z) { $("#slMsg").textContent = `Teil ist zu groß fürs Druckbett (${fmt(sz[0])}×${fmt(sz[1])}×${fmt(sz[2])} mm).`; return; }
  sl.running = true; $("#slGo").disabled = true; $("#slOut").innerHTML = ""; $("#slMsg").style.color = "";
  try {
    sl.res = await slice(lastMesh, slOpts(), (f, t) => { const b = $("#slBar"); if (b) b.style.width = f * 100 + "%"; const m = $("#slMsg"); if (m) m.textContent = t + " …"; });
    $("#slMsg").textContent = ""; showSliceResult();
  } catch (e) { console.error(e); $("#slMsg").textContent = "Fehler: " + (e.message || e); $("#slMsg").style.color = "#ff7676"; }
  sl.running = false; const b = $("#slGo"); if (b) b.disabled = false;
}
function buildSlicePreview(showTravel) {
  clearSlicePreview(); const r = sl.res, pos = [], col = [], ends = [];
  const tmp = new THREE.Color();
  const offX = doc.bed.x / 2, offY = doc.bed.y / 2; void offX; void offY; // Vorschau im Modellkoordinatensystem
  for (const L of r.preview) {
    for (const it of L.items) {
      if (it.t === "TRAVEL" && !showTravel) continue;
      tmp.setHex(SL_COLORS[it.t] || 0xffffff);
      for (let i = 1; i < it.pts.length; i++) { pos.push(it.pts[i - 1][0], it.pts[i - 1][1], L.z, it.pts[i][0], it.pts[i][1], L.z); col.push(tmp.r, tmp.g, tmp.b, tmp.r, tmp.g, tmp.b); }
    }
    ends.push(pos.length / 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  sl.group = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true })); sl.ends = ends; scene.add(sl.group);
}
function showSliceResult() {
  const r = sl.res, out = $("#slOut"); if (!out) return; out.innerHTML = "";
  const t = Math.round(r.time), hh = Math.floor(t / 3600), mm = Math.round((t % 3600) / 60);
  out.append(el("div", { class: "res" }, el("div", {}, `⏱ Druckzeit ca. ${hh} h ${mm} min`), el("div", {}, `🧵 Filament ${fmt(r.filamentMm / 1000, 2)} m · ${fmt(r.grams, 1)} g`), el("div", {}, `📚 ${r.count} Schichten · ${(r.gcode.length / 1024).toFixed(0)} KB G-Code`)));
  const slider = el("input", { type: "range", min: 1, max: r.count, value: r.count, style: "width:100%" });
  const lab = el("div", { class: "hint" }, ""), tv = el("input", { type: "checkbox" }), mv = el("input", { type: "checkbox" });
  const apply = () => { const k = +slider.value; sl.group.geometry.setDrawRange(0, sl.ends[k - 1] || 0); lab.textContent = `Schicht ${k} / ${r.count} · Z = ${fmt(r.preview[k - 1].z, 2)} mm`; requestRender(); };
  const rebuild2 = () => { buildSlicePreview(tv.checked); apply(); };
  slider.oninput = apply; tv.onchange = rebuild2; mv.onchange = () => { if (modelMesh) modelMesh.visible = mv.checked; if (modelEdges) modelEdges.visible = mv.checked && toggles.edges; requestRender(); };
  out.append(el("h3", {}, "Vorschau"), slider, lab,
    el("div", { class: "row" }, el("label", {}, "Leerfahrten zeigen"), tv), el("div", { class: "row" }, el("label", {}, "Modell zeigen (verdeckt Pfade)"), mv),
    el("div", { class: "leg" }, ...Object.entries(SL_NAMES).map(([k, n]) => el("span", {}, el("b", { style: `background:#${SL_COLORS[k].toString(16).padStart(6, "0")}` }), n))),
    el("button", { class: "accent big", onclick: async () => { const p = await saveBytes(baseName() + ".gcode", [{ name: "G-Code", extensions: ["gcode"] }], new TextEncoder().encode(r.gcode)); if (p) setMsg("G-Code gespeichert: " + p); } }, "💾 G-Code speichern"));
  if (modelMesh) modelMesh.visible = mv.checked; if (modelEdges) modelEdges.visible = mv.checked && toggles.edges; rebuild2();
}
window.__slicer = { open: openSlicer, run: runSlicer, get res() { return sl.res; } };

async function start() {
  rebuildBed(); resize();
  setMsg("Lade CAD-Kern …");
  try {
    const wasmBinary = api ? api.readWasm() : new Uint8Array(await (await fetch("replicad_single.wasm")).arrayBuffer());
    R.setOC(await initOC({ wasmBinary }));
  } catch (e) { setMsg("CAD-Kern konnte nicht geladen werden: " + e.message, true); console.error(e); return; }
  loadDoc(demoDoc());
  if (api?.onOpen) api.onOpen((r) => { try { loadDoc(JSON.parse(new TextDecoder().decode(r.data)).doc, r.path); } catch (e) { alert("Datei konnte nicht gelesen werden: " + e.message); } });
  window.__cad = { projectLocal: (u, v) => { const f = feat(sketch.fid); return toScreen(f.plane, N(f.offset), [u, v]); }, get sketch() { return sketch; }, solved: () => evalSketch(feat(sketch.fid)).shapes[0].pts, project: (pt) => { const v = new THREE.Vector3(...pt).project(camera); const r = canvas.getBoundingClientRect(); return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height]; }, get pick() { return pick; }, enterPick, onPick, get doc() { return doc; }, loadDoc, addFeature, enterSketch, exitSketch, setView, selectFeature, rebuildNow: doRebuild, get ready() { return !!lastRes; }, get res() { return lastRes; }, get status() { return $("#status").innerText; }, exportMesh, setTool };
}
start();
