// CadLite Extras: Masseneigenschaften, Export OBJ/GLB, Interferenzprüfung
import * as R from "replicad";
import { meshShape, meshStats } from "./engine.js";

// ---------- Masseneigenschaften aus dem Dreiecksnetz ----------
export function massProps(mesh, density = 1.24) {
  const v = mesh.vertices, t = mesh.triangles;
  let vol = 0, area = 0, cx = 0, cy = 0, cz = 0;
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < v.length; i += 3) for (let q = 0; q < 3; q++) { mn[q] = Math.min(mn[q], v[i + q]); mx[q] = Math.max(mx[q], v[i + q]); }
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3;
    const ax = v[a], ay = v[a + 1], az = v[a + 2], bx = v[b], by = v[b + 1], bz = v[b + 2], qx = v[c], qy = v[c + 1], qz = v[c + 2];
    const tv = (ax * (by * qz - bz * qy) - ay * (bx * qz - bz * qx) + az * (bx * qy - by * qx)) / 6;
    vol += tv; cx += tv * (ax + bx + qx) / 4; cy += tv * (ay + by + qy) / 4; cz += tv * (az + bz + qz) / 4;
    const ux = bx - ax, uy = by - ay, uz = bz - az, wx = qx - ax, wy = qy - ay, wz = qz - az;
    area += Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
  }
  const sg = vol < 0 ? -1 : 1; vol *= sg;
  const cm3 = vol / 1000;
  return {
    volumeMm3: vol, volumeCm3: cm3, areaMm2: area, areaCm2: area / 100,
    center: vol ? [cx * sg / vol, cy * sg / vol, cz * sg / vol] : [0, 0, 0],
    density, massG: cm3 * density,
    bbox: { min: mn, max: mx, size: [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]] },
    triangles: t.length / 3,
  };
}

export const MATERIALS = [["PLA", 1.24], ["PETG", 1.27], ["ABS", 1.04], ["TPU", 1.21], ["Nylon", 1.14], ["Aluminium", 2.70], ["Stahl", 7.85], ["Messing", 8.50]];

// ---------- OBJ ----------
export function toOBJ(mesh, name = "CadLite") {
  const v = mesh.vertices, n = mesh.normals, t = mesh.triangles;
  const out = [`# ${name} – CadLite`, `o ${name}`];
  for (let i = 0; i < v.length; i += 3) out.push(`v ${v[i].toFixed(5)} ${v[i + 1].toFixed(5)} ${v[i + 2].toFixed(5)}`);
  for (let i = 0; i < n.length; i += 3) out.push(`vn ${n[i].toFixed(5)} ${n[i + 1].toFixed(5)} ${n[i + 2].toFixed(5)}`);
  for (let i = 0; i < t.length; i += 3) { const a = t[i] + 1, b = t[i + 1] + 1, c = t[i + 2] + 1; out.push(`f ${a}//${a} ${b}//${b} ${c}//${c}`); }
  return new TextEncoder().encode(out.join("\n") + "\n");
}

// ---------- glTF 2.0 (GLB, Meter statt Millimeter) ----------
export function toGLB(mesh, name = "CadLite") {
  const nv = mesh.vertices.length / 3, ni = mesh.triangles.length;
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3);
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nv * 3; i++) { pos[i] = mesh.vertices[i] / 1000; nor[i] = mesh.normals[i] ?? 0; }
  for (let i = 0; i < nv; i++) for (let q = 0; q < 3; q++) { mn[q] = Math.min(mn[q], pos[i * 3 + q]); mx[q] = Math.max(mx[q], pos[i * 3 + q]); }
  const idx = new Uint32Array(mesh.triangles);
  const bin = new Uint8Array(pos.byteLength + nor.byteLength + idx.byteLength);
  bin.set(new Uint8Array(pos.buffer), 0); bin.set(new Uint8Array(nor.buffer), pos.byteLength); bin.set(new Uint8Array(idx.buffer), pos.byteLength + nor.byteLength);
  const json = {
    asset: { version: "2.0", generator: "CadLite" },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name }],
    meshes: [{ name, primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.75, 0.78, 0.82, 1], metallicFactor: 0.1, roughnessFactor: 0.6 } }],
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: pos.byteLength, target: 34962 },
      { buffer: 0, byteOffset: pos.byteLength, byteLength: nor.byteLength, target: 34962 },
      { buffer: 0, byteOffset: pos.byteLength + nor.byteLength, byteLength: idx.byteLength, target: 34963 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: nv, type: "VEC3", min: mn, max: mx },
      { bufferView: 1, componentType: 5126, count: nv, type: "VEC3" },
      { bufferView: 2, componentType: 5125, count: ni, type: "SCALAR" }],
  };
  let jb = new TextEncoder().encode(JSON.stringify(json)); const jp = (4 - (jb.length % 4)) % 4;
  const jpad = new Uint8Array(jb.length + jp).fill(0x20); jpad.set(jb);
  const bp = (4 - (bin.length % 4)) % 4, bpad = new Uint8Array(bin.length + bp); bpad.set(bin);
  const total = 12 + 8 + jpad.length + 8 + bpad.length;
  const out = new Uint8Array(total), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jpad.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(jpad, 20);
  const o = 20 + jpad.length;
  dv.setUint32(o, bpad.length, true); dv.setUint32(o + 4, 0x004e4942, true); out.set(bpad, o + 8);
  return out;
}

// ---------- Interferenzprüfung zwischen Körpern ----------
export function checkInterference(res, minVol = 0.01) {
  const sh = res.bodyShapes || [], hits = [];
  for (let i = 0; i < sh.length; i++) for (let j = i + 1; j < sh.length; j++) {
    try {
      const a = sh[i].shape, b = sh[j].shape;
      const ba = a.boundingBox.bounds, bb2 = b.boundingBox.bounds;
      if ([0, 1, 2].some((q) => ba[1][q] < bb2[0][q] - 1e-6 || bb2[1][q] < ba[0][q] - 1e-6)) continue; // Boxen getrennt
      const x = a.clone().intersect(b.clone());
      const vol = x ? meshStats(meshShape(x, 0.2, 0.3)).volume : 0;
      if (vol > minVol) hits.push({ a: sh[i].no, b: sh[j].no, volume: vol });
    } catch { /* keine Überschneidung berechenbar */ }
  }
  return hits;
}

// Bewegungsstudie: einen Parameter durchfahren und Kollisionen sammeln
export function motionStudy(rebuildFn, doc, param, from, to, steps = 12) {
  const rows = [];
  const p = doc.params.find((q) => q.name === param);
  if (!p) throw new Error("Parameter nicht gefunden: " + param);
  const cfg = doc.configs?.[doc.activeConfig ?? -1]?.values;
  const holder = cfg && param in cfg ? cfg : p, key = holder === p ? "value" : param;
  const old = holder[key];
  try {
    for (let i = 0; i <= steps; i++) {
      const val = from + ((to - from) * i) / steps;
      holder[key] = val;
      const res = rebuildFn(doc);
      rows.push({ value: val, hits: checkInterference(res), errors: Object.keys(res.errors).length });
    }
  } finally { holder[key] = old; }
  return rows;
}
