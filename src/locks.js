// Hartwells Locks (Rideau Canal locks 9-10, beside campus): two stone chambers in flight with timber mitre gates.
// Owner: orchestrator (round 6b). ground.js skips the lock water polygon, structures.js skips the gate walkways and the
// tiny OSM steps onto them; this module owns terrain, walls, gates, walkways, water and colliders inside the lock.
//
// Levels are the City of Ottawa 2020 lidar (NRCan HRDEM, same datum as terrain.json), read off cross-sections:
//   lower pool + lower chamber water 7.3 (chamber was open to the pool), lower chamber walls 13.0,
//   upper chamber water 10.7, upper chamber walls 16.15, upper pool 13.5 (handled by ground.js).
// Gate apexes are the canal way's vertices (the OSM gate walkways pass through them); the mitre points upstream (south).
// Chamber 10 m wide (lidar water edges; Rideau standard 41 x 10 m); the walls step up ~3 m just below the middle gate,
// where OSM maps a stair flight on each bank (structures.js builds those).
import * as THREE from 'three';

export const LOCK_AREA = 148164024;                                   // 'Hartwells Locks' water polygon
export const LOCK_WAYS = new Set([749036787, 749036796, 749036789]);  // gate walkways (OSM bridges)
const BANK_STAIRS = [506804575, 749036783]; // west / east stair flights where the walls step up (structures.js builds them)
export const LOCK_STEPS = new Set([749036785, 749036786, 749036790, 749036791, 749036793, 749036795]); // 0-2 m steps onto them
const CANAL = 42723182;
const LV = { lowWater: 7.3, upWater: 10.7, upPool: 13.5, lowTop: 13.0, highTop: 16.15 };
const HW = 5.0, APRON = 9.4, BAND = 11, CUT = 6.4, FLOOR = 0, R = 2.6; // half width, apron edge, graded band, cut edge, mitre rise
const WING_LOW = 8, WING_UP = 6;

let L = null; // layout from prepare()
const ap = (w, sg) => w.apron?.[sg] || APRON; // apron edge (|c|) of a wall section side

const unit = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
// frame: origin o, axis u (upstream), n = left normal. local (a, c) -> world [x, z]
const frame = (o, u) => ({ o, u, n: [-u[1], u[0]], P(a, c) { return [o[0] + u[0] * a - u[1] * c, o[1] + u[1] * a + u[0] * c]; } });
const rect = (f, a0, a1, c0, c1) => [f.P(a0, c0), f.P(a1, c0), f.P(a1, c1), f.P(a0, c1)];

function layout(data) {
  const canal = data.roads.find(r => r.id === CANAL);
  if (!canal || canal.pts.length < 3) return null;
  const pts = canal.pts.slice();
  if (pts[0][1] > pts[pts.length - 1][1]) pts.reverse();               // north (downstream, -z) end first
  const [G0, G1, G2] = pts;                                             // lower gate, middle gate, upper gate apexes
  const u0 = unit(G0, G1), u1 = unit(G1, G2), um = unit([0, 0], [u0[0] + u1[0], u0[1] + u1[1]]);
  const L0 = Math.hypot(G1[0] - G0[0], G1[1] - G0[1]), L1 = Math.hypot(G2[0] - G1[0], G2[1] - G1[1]);
  const fL = frame(G0, u0), fU = frame(G1, u1);
  const aStep = L0 - R - 2.2; // wall step, just below the middle gate's hinges (the east path to the gate runs past it)
  return {
    fL, fU, L0, L1, aStep,
    gates: [{ f: frame(G0, u0), top: LV.lowTop }, { f: frame(G1, um), top: LV.highTop }, { f: frame(G2, u1), top: LV.highTop }],
    // wall sections: frame, a0, a1, top, water below it, tint (lower lock limestone, upper lock refaced in concrete block 1920s)
    walls: [
      // west lower wing steps down to the canal-side towpath (lidar: ~10.4 m at z 128-134); the east side opens into the basin
      { f: fL, a0: -WING_LOW - 6, a1: -WING_LOW, top: 10.4, water: LV.lowWater, tint: 'lime', sides: [1] },
      { f: fL, a0: -WING_LOW, a1: aStep, top: LV.lowTop, water: LV.lowWater, tint: 'lime' },
      { f: fL, a0: aStep, a1: L0 + 0.6, top: LV.highTop, water: LV.lowWater, tint: 'lime', apron: { 1: 8.0 }, band: { '-1': 10.4 } }, // west: clears the bank stair; east: ground graded out to its stair top
      { f: fU, a0: -0.6, a1: L1 + WING_UP, top: LV.highTop, water: LV.upWater, tint: 'conc' },
    ],
  };
}

export function prepare(ctx) {
  L = layout(ctx.data);
  if (!L) { console.error('locks: canal way not found'); return; }
  const T = ctx.terrain;
  // banks first (graded to just below the apron top so draped path ribbons stay hidden under it), then the chamber cut
  for (const w of L.walls) for (const sg of w.sides || [-1, 1]) {
    T.flatten(rect(w.f, w.a0, w.a1, sg * CUT, sg * BAND), w.top - 0.12);
  }
  cut(T);
}
function cut(T) {
  T.flatten(rect(L.fL, -WING_LOW - 6, -WING_LOW, 1, CUT), FLOOR); // in front of the west lower wing (under pool water)
  T.flatten(rect(L.fL, -WING_LOW, L.L0 + 1, -CUT, CUT), FLOOR);
  T.flatten(rect(L.fU, -1, L.L1 + WING_UP, -CUT, CUT), FLOOR);
}
// after every module's prepare: the bank stair flights (structures.js) carve ~9 m wide corridors that refill the chamber
// and lift the ground through the apron. Re-cut the chamber and keep the ground under the aprons below their tops.
export function afterPrepare(ctx) {
  if (!L) return;
  const T = ctx.terrain;
  for (const w of L.walls) for (const sg of w.sides || [-1, 1]) T.flatten(rect(w.f, w.a0, w.a1, sg * CUT, sg * (w.band?.[sg] || ap(w, sg))), w.top - 0.12);
  cut(T);
  approaches(ctx);
}
// paths leaving an apron: if neighbouring carving (e.g. a canal-side stair corridor) left the first 10 m off a straight
// ramp by > 0.4 m, grade a 2.6 m strip from the apron level down/up to the ground beyond
function local(w, p) { const dx = p[0] - w.f.o[0], dz = p[1] - w.f.o[1]; return [dx * w.f.u[0] + dz * w.f.u[1], dx * w.f.n[0] + dz * w.f.n[1]]; }
function onApron(p) { return L.walls.find(w => { const [a, c] = local(w, p); return a >= w.a0 && a <= w.a1 && Math.abs(c) >= HW - 0.1 && Math.abs(c) <= ap(w, Math.sign(c) || 1); }); }
function approaches(ctx) {
  const T = ctx.terrain, H = T.heightAt; L.graded = [];
  // bank stair tops: a 2.5 m pad at landing level (paths leave them sideways, where the stair's own carving left a dip)
  const tops = [];
  for (const fl of ctx.structures?.flights || []) {
    if (!BANK_STAIRS.includes(fl.id)) continue;
    const pc = fl.pieces.filter(p => p.type !== 'landing'), a = pc[0], b = pc[pc.length - 1];
    const up = a.y0 <= b.y1, t = up ? { x: b.x1, z: b.z1, y: b.y1 } : { x: a.x0, z: a.z0, y: a.y0 };
    const o = up ? [a.x0, a.z0] : [b.x1, b.z1], dir = Math.atan2(t.z - o[1], t.x - o[0]);   // pointing out of the stair top
    const ring = []; for (let k = 0; k <= 8; k++) { const th = dir - Math.PI / 2 + k * Math.PI / 8; ring.push([t.x + 2.8 * Math.cos(th), t.z + 2.8 * Math.sin(th)]); } // half-disc beyond the top tread
    T.flatten(ring, t.y - 0.05);
    tops.push(t);
    for (const w of L.walls) { // connector from the stair top to the nearest apron edge (the 2 m grid leaves a node between)
      const [la, lc] = local(w, [t.x, t.z]); if (la < w.a0 || la > w.a1) continue;
      const sg = Math.sign(lc) || 1, q = w.f.P(la, sg * (ap(w, sg) - 0.3));
      if (Math.hypot(q[0] - t.x, q[1] - t.z) < 6) T.carveLine([[t.x, t.z], q], 3.0, t.y - 0.05, w.top - 0.03, 1.0);
    }
    for (const p of pc) T.lowerBelow(p.x0, p.z0, p.x1, p.z1, fl.w, p.y0 - 0.15, p.y1 - 0.15, 0.3, 'sides'); // never over the treads (narrow margin: paths leave the top sideways)
  }
  const start = (p) => { const w = onApron(p); if (w) return w.top - 0.03; const t = tops.find(t => Math.hypot(p[0] - t.x, p[1] - t.z) < 2.5); return t ? t.y - 0.05 : null; };
  for (const r of ctx.data.roads) {
    if (r.bridge || LOCK_WAYS.has(r.id) || !/^(footway|path|cycleway|pedestrian)$/.test(r.kind) || r.pts.length < 2) continue;
    for (const raw of [r.pts, r.pts.slice().reverse()]) {
      const y0 = start(raw[0]); if (y0 === null) continue;
      const P = []; // densified 0.5 m
      for (let i = 0; i < raw.length - 1; i++) { const l = Math.hypot(raw[i + 1][0] - raw[i][0], raw[i + 1][1] - raw[i][1]), n = Math.max(1, Math.ceil(l / 0.5)); for (let k = 0; k < n; k++) P.push([raw[i][0] + (raw[i + 1][0] - raw[i][0]) * k / n, raw[i][1] + (raw[i + 1][1] - raw[i][1]) * k / n]); }
      P.push(raw[raw.length - 1]);
      let i0 = P.findIndex(p => start(p) === null); if (i0 < 0) continue;
      const seg = [P[i0 - 1] || P[i0]]; let y1 = null;
      for (let k = i0; k < P.length && k < i0 + 21; k++) { seg.push(P[k]); const y = start(P[k]); if (y !== null) { y1 = y; break; } } // stop on re-entry
      if (y1 === null) { if (seg.length < 7) continue; y1 = H(...seg[seg.length - 1]); }
      let dev = 0; seg.forEach((p, k) => { dev = Math.max(dev, Math.abs(H(p[0], p[1]) - (y0 + (y1 - y0) * k / (seg.length - 1)))); });
      if (dev < 0.4) continue;
      T.carveLine(seg, 2.6, y0, y1, 1.5);
      L.graded.push([r.id, +dev.toFixed(2)]);
    }
  }
}

// ---------------------------------------------------------------- textures
function stoneTexture(THREE) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  const g = cv.getContext('2d');
  g.fillStyle = '#7d786f'; g.fillRect(0, 0, 512, 512);           // mortar
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const course = 64;                                              // 512 px = 4 m: 0.5 m courses
  for (let y = 0; y < 512; y += course) {
    let x = -Math.floor(rnd() * 120);
    while (x < 512) {
      const w = 100 + rnd() * 110, v = 0.86 + rnd() * 0.22;
      const c = (k) => Math.round(Math.min(255, k * v));
      g.fillStyle = `rgb(${c(196)},${c(190)},${c(176)})`;
      g.fillRect(x + 2, y + 2, w - 4, course - 4);
      g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(x + 2, y + course - 9, w - 4, 7);       // weathered bottom edge
      for (let k = 0; k < 6; k++) { g.fillStyle = `rgba(60,55,45,${0.04 + rnd() * 0.05})`; g.fillRect(x + rnd() * w, y + rnd() * course, 3 + rnd() * 14, 2 + rnd() * 5); }
      x += w;
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function woodTexture(THREE) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = '#6b5644'; g.fillRect(0, 0, 256, 256);
  let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < 256; y += 21) {                              // 256 px = 2 m: ~0.16 m planks
    const v = 0.85 + rnd() * 0.25;
    g.fillStyle = `rgb(${Math.round(107 * v)},${Math.round(86 * v)},${Math.round(68 * v)})`; g.fillRect(0, y + 1, 256, 19);
    g.fillStyle = 'rgba(20,14,8,0.5)'; g.fillRect(0, y, 256, 1.5);
    for (let k = 0; k < 10; k++) { g.fillStyle = `rgba(30,20,10,${0.08 + rnd() * 0.1})`; g.fillRect(rnd() * 256, y + 2 + rnd() * 16, 20 + rnd() * 60, 1); }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------- build
export function build(ctx) {
  if (!L) return;
  const { scene, colliders } = ctx;
  const B = { stone: { p: [], n: [], uv: [], c: [], S: 4 }, wood: { p: [], n: [], uv: [], c: [], S: 2 } };
  const col = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
  const TINT = { lime: col('#cfc8b6'), conc: col('#d6d3cb'), wet: col('#6f6c5c'), coping: col('#e2dccb'), apron: col('#b9b2a2'),
    wood: col('#a08870'), iron: col('#3a3b3f'), rail: col('#8a735e') };
  // quad a-b-c-d with world-scaled uv (u along a->b, v = y for faces; x,z for tops), wound so its normal faces `want`
  function quad(m, a, b, c, d, rgb, want, top) {
    const M = B[m], S = M.S;
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let nx = e2[1] * e1[2] - e2[2] * e1[1], ny = e2[2] * e1[0] - e2[0] * e1[2], nz = e2[0] * e1[1] - e2[1] * e1[0];
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    let idx = [0, 3, 2, 0, 2, 1]; // with n = (d-a)x(b-a) this order is counter-clockwise seen from n
    if (nx * want[0] + ny * want[1] + nz * want[2] < 0) { nx = -nx; ny = -ny; nz = -nz; idx = [0, 1, 2, 0, 2, 3]; }
    const lenAB = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const uvOf = top ? (p) => [p[0] / S, p[2] / S] : (p, i) => [((i === 1 || i === 2) ? lenAB : 0) / S, p[1] / S];
    const V = [a, b, c, d];
    for (const i of idx) { const p = V[i]; M.p.push(p[0], p[1], p[2]); M.n.push(nx, ny, nz); M.uv.push(...uvOf(p, i)); M.c.push(...rgb); }
  }
  // prism over a convex ring from y0 to y1: sides + top (+ bottom if asked)
  function prism(m, r, y0, y1, rgb, rgbTop = rgb, bottom = false) {
    const cx = r.reduce((v, p) => v + p[0], 0) / r.length, cz = r.reduce((v, p) => v + p[1], 0) / r.length;
    for (let i = 0; i < r.length; i++) {
      const p = r[i], q = r[(i + 1) % r.length], want = [(p[0] + q[0]) / 2 - cx, 0, (p[1] + q[1]) / 2 - cz];
      quad(m, [p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], rgb, want);
    }
    for (let i = 1; i < r.length - 1; i++) {
      const a = r[0], b = r[i], c = r[i + 1];
      quad(m, [a[0], y1, a[1]], [b[0], y1, b[1]], [c[0], y1, c[1]], [c[0], y1, c[1]], rgbTop, [0, 1, 0], true); // triangle (d = c)
      if (bottom) quad(m, [a[0], y0, a[1]], [b[0], y0, b[1]], [c[0], y0, c[1]], [c[0], y0, c[1]], rgbTop, [0, -1, 0], true);
    }
  }
  // thin bar between two points (plan), as a 4-sided prism
  function bar(m, p, q, y0, y1, w, rgb) {
    const u = unit(p, q), n = [-u[1] * w / 2, u[0] * w / 2];
    prism(m, [[p[0] + n[0], p[1] + n[1]], [q[0] + n[0], q[1] + n[1]], [q[0] - n[0], q[1] - n[1]], [p[0] - n[0], p[1] - n[1]]], y0, y1, rgb);
  }
  const floor = (ring, y, kind) => ctx.floors.push({ ring, kind, heightAt: () => y });
  const wallLine = (ring, y0, y1) => colliders.addPolygon(ring, y0, y1);

  // ---- walls: stone body (wet band at the waterline), light coping, paved apron; apron is walkable
  for (const w of L.walls) for (const sg of w.sides || [-1, 1]) {
    const { f, a0, a1, top, water } = w, AP = ap(w, sg);
    const body = rect(f, a0, a1, sg * HW, sg * AP);
    prism('stone', body, FLOOR, water + 0.7, TINT.wet);
    prism('stone', body, water + 0.7, top - 0.25, TINT[w.tint], TINT.apron);
    prism('stone', rect(f, a0, a1, sg * (HW + 1.0), sg * AP), top - 0.25, top, TINT.apron);
    prism('stone', rect(f, a0, a1, sg * (HW - 0.06), sg * (HW + 1.0)), top - 0.3, top + 0.02, TINT.coping);
    floor(rect(f, a0, a1, sg * HW, sg * AP), top, 'lock-wall');
    wallLine(rect(f, a0, a1, sg * HW, sg * AP), FLOOR - 1, top - 0.46); // solid below step-up height: no walking into the wall
  }

  // ---- stone landing between each bank stair top and the apron (they differ by up to 0.3 m: split it in two small steps)
  for (const fl of ctx.structures?.flights || []) {
    if (!BANK_STAIRS.includes(fl.id)) continue;
    const pc = fl.pieces.filter(p => p.type !== 'landing'), a = pc[0], b = pc[pc.length - 1];
    const t = a.y0 > b.y1 ? { x: a.x0, z: a.z0, y: a.y0 } : { x: b.x1, z: b.z1, y: b.y1 };
    for (const w of L.walls) {
      const [la, lc] = local(w, [t.x, t.z]); if (la < w.a0 || la > w.a1) continue;
      const sg = Math.sign(lc) || 1, edge = ap(w, sg); if (Math.abs(lc) - edge > 4) continue;
      const y = (t.y + w.top) / 2, ring = rect(w.f, la - 0.05, la + 2.2, sg * (edge - 0.05), lc + sg * 1.4); // beyond the top tread (stairs climb +a)
      prism('stone', ring, y - 0.5, y, TINT.apron);
      floor(ring, y, 'lock-landing'); wallLine(ring, y - 0.5, y - 0.46);
      const inner = Math.abs(lc) - fl.w / 2 - 0.1; // beside the top of the flight, between it and the apron
      if (inner - edge > 0.2) { const r2 = rect(w.f, la - 1.6, la, sg * (edge - 0.05), sg * inner); prism('stone', r2, y - 0.5, y, TINT.apron); floor(r2, y, 'lock-landing'); wallLine(r2, y - 0.5, y - 0.46); }
    }
  }

  // ---- chamber water (between the gate chevrons); the pools beyond the end gates are ground.js water
  const wmat = ctx.waterMaterial || new THREE.MeshStandardMaterial({ color: '#3d6372', roughness: 0.35 });
  const wpos = [], wuv = [];
  const chamber = (f, len, y) => {
    const ring = [f.P(-R, -HW), f.P(0, 0), f.P(-R, HW), f.P(len - R, HW), f.P(len, 0), f.P(len - R, -HW)];
    const tris = THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), []);
    for (const t of tris) {
      let [a, b, c] = t.map(i => ring[i]);
      if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0) [b, c] = [c, b]; // normal up
      for (const p of [a, b, c]) { wpos.push(p[0], y + 0.07, p[1]); wuv.push(p[0] / 22, p[1] / 22); }
    }
  };
  chamber(L.fL, L.L0, LV.lowWater);
  chamber(L.fU, L.L1, LV.upWater);

  // ---- gates: two timber leaves meeting in a mitre, walkway with railings on top, balance beams, crabs
  const gateInfo = [];
  L.gates.forEach((g, gi) => {
    const { f, top } = g, deck = top + 0.03;
    const downWater = gi === 0 ? LV.lowWater : gi === 1 ? LV.lowWater : LV.upWater;
    const hinges = [];
    for (const sg of [-1, 1]) {
      const H = [-R, sg * HW], A = [0, 0];                       // local (a, c)
      const dl = Math.hypot(R, HW), d = [R / dl, -sg * HW / dl];   // hinge -> apex
      let m = [-d[1], d[0]]; if (m[0] > 0) m = [-m[0], -m[1]];      // leaf normal pointing downstream
      const off = (p, k) => [p[0] + m[0] * k, p[1] + m[1] * k];
      const Lw = (p) => f.P(p[0], p[1]);
      // leaf (0.5 m thick), from the floor to just under the walkway
      const leaf = [Lw(off(H, -0.25)), Lw(off(A, -0.25)), Lw(off(A, 0.25)), Lw(off(H, 0.25))];
      prism('wood', leaf, FLOOR, top - 0.1, TINT.wood);
      wallLine(leaf, FLOOR - 1, top - 0.46);
      // walkway: 1.3 m centred on the leaf (OSM walkway line), from over the coping (|c| = HW + 1) to the centreline
      const toC0 = (p) => { const t = -p[1] / d[1]; return [p[0] + d[0] * t, 0]; }; // slide along d to c = 0
      const fromWall = (k) => { const p = off(H, k); const t = (sg * (HW + 1.0) - p[1]) / d[1]; return [p[0] + d[0] * t, p[1] + d[1] * t]; };
      const e0 = [fromWall(-0.65), toC0(off(H, -0.65))], e1 = [fromWall(0.65), toC0(off(H, 0.65))]; // upstream edge, downstream edge
      const deckRing = [Lw(e0[0]), Lw(e0[1]), Lw(e1[1]), Lw(e1[0])];
      prism('wood', deckRing, top - 0.1, deck, TINT.wood);
      floor(deckRing, deck, 'lock-gate');
      // railings both sides: posts every ~1.5 m, top + mid rails; colliders keep you on the walkway
      for (const e of [e0, e1]) {
        const p = Lw(e[0]), q = Lw(e[1]), len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const n = Math.max(2, Math.round(len / 1.5));
        for (let k = 0; k <= n; k++) { const t = k / n, x = p[0] + (q[0] - p[0]) * t, z = p[1] + (q[1] - p[1]) * t; bar('wood', [x - 0.05, z], [x + 0.05, z], deck, deck + 1.05, 0.1, TINT.rail); }
        bar('wood', p, q, deck + 0.95, deck + 1.05, 0.09, TINT.rail);
        bar('wood', p, q, deck + 0.48, deck + 0.56, 0.06, TINT.rail);
        const u = unit(p, q), nn = [-u[1] * 0.08, u[0] * 0.08];
        wallLine([[p[0] + nn[0], p[1] + nn[1]], [q[0] + nn[0], q[1] + nn[1]], [q[0] - nn[0], q[1] - nn[1]], [p[0] - nn[0], p[1] - nn[1]]], deck - 0.3, deck + 1.1);
      }
      // balance beam: just upstream of the walkway, from the leaf heel out across the apron onto the bank
      const heel = off([-R + d[0] * 0.6, sg * HW + d[1] * 0.6], -0.95), tail = off([-R - d[0] * 6.5, sg * HW - d[1] * 6.5], -0.95);
      bar('wood', Lw(heel), Lw(tail), top + 0.25, top + 0.65, 0.4, TINT.wood);
      bar('wood', Lw(heel), Lw([heel[0] + d[0] * 0.5, heel[1] + d[1] * 0.5]), top - 0.1, top + 0.25, 0.4, TINT.wood); // heel block
      // crab (hand winch) on the apron beside the hinge, downstream
      const cp = Lw([-R - 2.2, sg * (HW + 2.2)]);
      bar('wood', [cp[0] - 0.25, cp[1]], [cp[0] + 0.25, cp[1]], top, top + 0.85, 0.45, TINT.iron);
      bar('wood', [cp[0] - 0.45, cp[1]], [cp[0] + 0.45, cp[1]], top + 0.6, top + 0.95, 0.3, TINT.iron);
      hinges.push(Lw(H));
    }
    gateInfo.push({ f, deck, downWater, hinges });
  });

  // ---- invisible edge guards over the water along every chamber face, open where the gate walkways leave the wall
  const gaps = (w) => L.gates.map(g => { const p = g.f.P(-R, 0); return (p[0] - w.f.o[0]) * w.f.u[0] + (p[1] - w.f.o[1]) * w.f.u[1]; });
  for (const w of L.walls) for (const sg of w.sides || [-1, 1]) {
    const cuts = gaps(w).filter(a => a > w.a0 - 3 && a < w.a1 + 3).sort((p, q) => p - q);
    let a = w.a0;
    for (const g of [...cuts, Infinity]) {
      const b = Math.min(w.a1, g - 1.4);
      if (b - a > 0.3) wallLine(rect(w.f, a, b, sg * (HW - 1.5), sg * (HW - 0.02)), w.water - 2, w.top + 1.5); // thick: a thin guard lets a pushed player tunnel through
      a = Math.max(a, g + 1.4); if (a >= w.a1) break;
    }
  }

  // ---- meshes: one per material
  const stoneMat = new THREE.MeshStandardMaterial({ map: stoneTexture(THREE), vertexColors: true, roughness: 0.92 });
  const woodMat = new THREE.MeshStandardMaterial({ map: woodTexture(THREE), vertexColors: true, roughness: 0.85 });
  for (const [k, mat] of [['stone', stoneMat], ['wood', woodMat]]) {
    const M = B[k]; if (!M.p.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(M.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(M.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(M.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(M.c, 3));
    const mesh = new THREE.Mesh(g, mat); mesh.name = 'locks-' + k; mesh.castShadow = true; mesh.receiveShadow = true;
    scene.add(mesh);
  }
  if (wpos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(wuv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(wpos.length).fill(0).map((_, i) => i % 3 === 1 ? 1 : 0), 3));
    const mesh = new THREE.Mesh(g, wmat); mesh.name = 'locks-water'; mesh.receiveShadow = true; mesh.renderOrder = 1;
    scene.add(mesh);
  }
  ctx.locks = { layout: L, gates: gateInfo, levels: LV };
}
