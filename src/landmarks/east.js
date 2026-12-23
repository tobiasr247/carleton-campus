// A7: east/south landmarks - Nicol, Richcraft, Canal, Nideyinan (unicentre), Mackenzie, Minto CASE, P16 parkade, site walks.
// Built on the real OSM footprints. Everything goes into a few vertex-coloured meshes (one per material): real recessed
// windows, frames, fins and slab edges are geometry; brick / concrete / limestone / panel grain comes from src/materials.js.
import * as THREE from 'three';
import { pbr } from '../materials.js';

export const claims = ['nicol', 'richcraft', 'canal', 'unicentre', 'mackenzie', 'minto'];

// ---------- geometry buffers (world coordinates, UVs in metres) ----------
let B = {};
const buf = (k) => B[k] || (B[k] = { p: [], n: [], u: [], c: [], i: [] });
const colCache = new Map();
const rgb = (hex) => colCache.get(hex) || (colCache.set(hex, new THREE.Color(hex)), colCache.get(hex));
const planar = (x, y, z, nx, ny, nz) => Math.abs(ny) > 0.5 ? [x, z] : [x * nz - z * nx, y];
// quad a,b,c,d (in order round the edge) facing `n`; winding is fixed up automatically
function quad(k, a, b, c, d, hex, n) {
  const m = buf(k), ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
  const flip = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0;
  const o = m.p.length / 3, col = rgb(hex);
  for (const q of [a, b, c, d]) { m.p.push(q[0], q[1], q[2]); m.n.push(n[0], n[1], n[2]); m.u.push(...planar(q[0], q[1], q[2], n[0], n[1], n[2])); m.c.push(col.r, col.g, col.b); }
  if (flip) m.i.push(o, o + 2, o + 1, o, o + 3, o + 2); else m.i.push(o, o + 1, o + 2, o, o + 2, o + 3);
}
// any BufferGeometry already in world coordinates
function addGeo(k, g, hex) {
  const m = buf(k), o = m.p.length / 3, P = g.attributes.position, N = g.attributes.normal, col = rgb(hex);
  for (let v = 0; v < P.count; v++) {
    const x = P.getX(v), y = P.getY(v), z = P.getZ(v), nx = N.getX(v), ny = N.getY(v), nz = N.getZ(v);
    m.p.push(x, y, z); m.n.push(nx, ny, nz); m.u.push(...planar(x, y, z, nx, ny, nz)); m.c.push(col.r, col.g, col.b);
  }
  if (g.index) for (let t = 0; t < g.index.count; t++) m.i.push(o + g.index.getX(t));
  else for (let t = 0; t < P.count; t++) m.i.push(o + t);
  g.dispose();
}
// box standing on y (bottom), rotated about y; the bottom face is left out unless `under`
function box(k, w, h, d, x, y, z, rot, hex, under = false) {
  if (h <= 0.001) return;
  const c = Math.cos(rot), s = Math.sin(rot), X = [c, 0, -s], Z = [s, 0, c];
  const P = (i, j, l) => [x + X[0] * i * w / 2 + Z[0] * l * d / 2, y + j * h, z + X[2] * i * w / 2 + Z[2] * l * d / 2];
  quad(k, P(-1, 0, 1), P(1, 0, 1), P(1, 1, 1), P(-1, 1, 1), hex, Z);
  quad(k, P(1, 0, -1), P(-1, 0, -1), P(-1, 1, -1), P(1, 1, -1), hex, [-Z[0], 0, -Z[2]]);
  quad(k, P(1, 0, 1), P(1, 0, -1), P(1, 1, -1), P(1, 1, 1), hex, X);
  quad(k, P(-1, 0, -1), P(-1, 0, 1), P(-1, 1, 1), P(-1, 1, -1), hex, [-X[0], 0, -X[2]]);
  quad(k, P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), hex, [0, 1, 0]);
  if (under) quad(k, P(-1, 0, 1), P(1, 0, 1), P(1, 0, -1), P(-1, 0, -1), hex, [0, -1, 0]);
}

// ---------- wall frame: u along the wall (m), y world height, d out of the wall ----------
function frame(p, q, n) {
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]), tx = (q[0] - p[0]) / len, tz = (q[1] - p[1]) / len;
  return { len, tx, tz, n: [n[0], 0, n[1]], P: (u, y, d = 0) => [p[0] + tx * u + n[0] * d, y, p[1] + tz * u + n[1] * d] };
}
function face(k, F, u0, u1, y0, y1, d, hex) {
  if (u1 - u0 < 0.01 || y1 - y0 < 0.01) return;
  quad(k, F.P(u0, y0, d), F.P(u1, y0, d), F.P(u1, y1, d), F.P(u0, y1, d), hex, F.n);
}
// something standing proud of the wall, from depth d0 (inside) to d1 (front)
function proud(k, F, u0, u1, y0, y1, d0, d1, hex, { top = true, under = true, ends = true } = {}) {
  if (u1 - u0 < 0.01 || y1 - y0 < 0.01) return;
  face(k, F, u0, u1, y0, y1, d1, hex);
  if (ends) {
    quad(k, F.P(u0, y0, d0), F.P(u0, y0, d1), F.P(u0, y1, d1), F.P(u0, y1, d0), hex, [-F.tx, 0, -F.tz]);
    quad(k, F.P(u1, y0, d0), F.P(u1, y0, d1), F.P(u1, y1, d1), F.P(u1, y1, d0), hex, [F.tx, 0, F.tz]);
  }
  if (top) quad(k, F.P(u0, y1, d0), F.P(u1, y1, d0), F.P(u1, y1, d1), F.P(u0, y1, d1), hex, [0, 1, 0]);
  if (under) quad(k, F.P(u0, y0, d0), F.P(u1, y0, d0), F.P(u1, y0, d1), F.P(u0, y0, d1), hex, [0, -1, 0]);
}
// the four sides of a window opening, `r` deep
function reveals(k, F, u0, u1, y0, y1, r, hex) {
  quad(k, F.P(u0, y0, -r), F.P(u0, y0, 0), F.P(u0, y1, 0), F.P(u0, y1, -r), hex, [F.tx, 0, F.tz]);
  quad(k, F.P(u1, y0, -r), F.P(u1, y0, 0), F.P(u1, y1, 0), F.P(u1, y1, -r), hex, [-F.tx, 0, -F.tz]);
  quad(k, F.P(u0, y0, -r), F.P(u1, y0, -r), F.P(u1, y0, 0), F.P(u0, y0, 0), hex, [0, 1, 0]);
  quad(k, F.P(u0, y1, -r), F.P(u1, y1, -r), F.P(u1, y1, 0), F.P(u0, y1, 0), hex, [0, -1, 0]);
}
let seed = 5;
const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
// a pane of glass; now and then a blind is half drawn behind it
function pane(F, u0, u1, y0, y1, d, hex, blinds = 0) {
  const t = rand();
  if (t < blinds) {
    const yb = y1 - (y1 - y0) * (0.25 + rand() * 0.45);
    face('glass', F, u0, u1, y0, yb, d, hex); face('glass', F, u0, u1, yb, y1, d, 0xc4cdd0);
  } else face('glass', F, u0, u1, y0, y1, d, t > 0.85 ? darker(hex) : hex);
}
const darkCache = new Map();
const darker = (hex) => darkCache.get(hex) ?? (darkCache.set(hex, new THREE.Color(hex).multiplyScalar(0.72).getHex()), darkCache.get(hex));

// ---------- facade types. Each draws one wall run over the floors lo..hi (floor height fh, floor 0 starts at `base`) ----------
// run: {F, base, fh, lo, hi, yMin (nothing below this: passage soffit / ground), yMax}
function clipFloor(run, f) {
  const a = run.base + f * run.fh, b = Math.min(run.base + (f + 1) * run.fh, run.yMax);
  return [a, Math.max(a, run.yMin), b];
}
// wall with punched or ribbon windows, set back `r` with reveals, a frame and panes
const punch = (o) => (run) => {
  const F = run.F, r = o.r ?? 0.22, n = Math.max(1, Math.round(F.len / o.bay)), w = F.len / n;
  for (let f = run.lo; f < run.hi; f++) {
    const [a, y0, y1] = clipFloor(run, f); if (y1 - y0 < 0.05) continue;
    const va = a + o.v[0] * run.fh, vb = a + o.v[1] * run.fh;
    if (F.len < 1.4 || va < y0 || vb > y1) { face(o.k, F, 0, F.len, y0, y1, 0, o.wall); continue; }
    face(o.k, F, 0, F.len, y0, va, 0, o.wall); face(o.k, F, 0, F.len, vb, y1, 0, o.wall);
    let prev = 0;
    for (let i = 0; i < n; i++) {
      const [h0, h1] = o.h(i, f), u0 = (i + h0) * w, u1 = (i + h1) * w;
      face(o.k, F, prev, u0, va, vb, 0, o.wall); prev = u1;
      reveals(o.k, F, u0, u1, va, vb, r, o.reveal ?? o.wall);
      face('flat', F, u0, u1, va, vb, -r, o.frame);
      const m = Math.max(1, Math.round((u1 - u0) / o.pane)), pw = (u1 - u0 - 0.07) / m;
      for (let j = 0; j < m; j++) pane(F, u0 + 0.07 + j * pw, u0 + (j + 1) * pw, va + 0.07, vb - 0.07, -r + 0.025, o.glass, o.blinds ?? 0.3);
    }
    face(o.k, F, prev, F.len, va, vb, 0, o.wall);
    if (o.sill) proud(o.sillK || 'concrete', F, o.sillRun ? 0 : w * o.h(0, f)[0] - 0.1, o.sillRun ? F.len : F.len - w * (1 - o.h(n - 1, f)[1]) + 0.1, va - o.sillH, va, -0.02, o.sillOut ?? 0.07, o.sill, { ends: !o.sillRun });
    if (o.lintel) proud('concrete', F, 0, F.len, vb, vb + 0.28, -0.02, 0.05, o.lintel, { ends: false });
  }
};
// glass curtain wall: panes, spandrel band at each floor, mullions / fins running the full height
const curtain = (o) => (run) => {
  const F = run.F, n = Math.max(1, Math.round(F.len / o.bay)), w = F.len / n, r = o.r ?? 0;
  const bottom = Math.max(run.base + run.lo * run.fh, run.yMin), top = Math.min(run.base + run.hi * run.fh, run.yMax);
  if (top - bottom < 0.05) return;
  for (let f = run.lo; f < run.hi; f++) {
    const [a, y0, y1] = clipFloor(run, f); if (y1 - y0 < 0.05) continue;
    const s = Math.min(y1, Math.max(y0, a + (o.spandrel || 0)));
    if (s > y0) face(o.spanK || 'flat', F, 0, F.len, y0, s, -r, o.spanCol);
    for (let i = 0; i < n; i++) pane(F, i * w, (i + 1) * w, s, y1, -r, o.glass, o.blinds ?? 0.12);
    if (o.rail) proud('flat', F, 0, F.len, s - 0.04, s + 0.04, -r, -r + 0.05, o.rail, { ends: false });
    if (o.transom && a + o.transom * run.fh > y0) proud('flat', F, 0, F.len, a + o.transom * run.fh - 0.03, a + o.transom * run.fh + 0.03, -r, -r + 0.04, o.rail, { ends: false, top: false, under: false });
  }
  for (let i = 0; i <= n; i++) {
    const u = Math.min(F.len - o.fin / 2, Math.max(o.fin / 2, i * w));
    proud(o.finK || 'flat', F, u - o.fin / 2, u + o.fin / 2, bottom, top + (o.finUp || 0), -r, o.depth - r, o.finCol, { under: false, top: !!o.finUp });
  }
  if (r > 0.1) { // recessed storefront: soffit and end cheeks
    quad('concrete', F.P(0, top, -r), F.P(F.len, top, -r), F.P(F.len, top, 0), F.P(0, top, 0), 0xb9b6ae, [0, -1, 0]);
    for (const [u, s] of [[0, 1], [F.len, -1]]) quad('flat', F.P(u, bottom, -r), F.P(u, bottom, 0), F.P(u, top, 0), F.P(u, top, -r), o.finCol, [F.tx * s, 0, F.tz * s]);
  }
};
// blank wall with shadow joints at the floors (rotunda drum, end walls)
const solid = (o) => (run) => {
  const F = run.F, bottom = Math.max(run.base + run.lo * run.fh, run.yMin), top = Math.min(run.base + run.hi * run.fh, run.yMax);
  face(o.k, F, 0, F.len, bottom, top, 0, o.wall);
  for (let f = run.lo + 1; f < run.hi; f++) { const y = run.base + f * run.fh; if (y > bottom && y < top) face('flat', F, 0, F.len, y - 0.03, y + 0.03, 0.006, o.joint); }
};
// horizontal ribbed metal siding
const ribs = (o) => (run) => {
  const F = run.F, bottom = Math.max(run.base + run.lo * run.fh, run.yMin), top = Math.min(run.base + run.hi * run.fh, run.yMax);
  face('panel', F, 0, F.len, bottom, top, 0, o.wall);
  for (let y = bottom + 0.3; y < top - 0.2; y += o.step) proud('flat', F, 0, F.len, y, y + 0.14, -0.01, 0.07, o.rib, { ends: false });
};

// ---------- looks ----------
const groups = (wide, narrow) => (i, f) => (i * 2 + f) % 3 === 0 ? [0.3, 0.3 + narrow] : [(1 - wide) / 2, (1 + wide) / 2];
const span = (a, b) => () => [a, b];
const STYLE = {
  // Nicol (Hariri Pontarini): blue glass between deep pale-stone fins, clear recessed ground floor
  nicolGlass: curtain({ bay: 1.6, fin: 0.26, depth: 0.62, finCol: 0xddd2bd, finUp: 0.9, glass: 0x7699b0, spandrel: 0.55, spanCol: 0x42586a, spanK: 'glass', rail: 0x3f4a52 }),
  nicolLobby: curtain({ bay: 2.4, fin: 0.07, depth: 0.1, r: 0.9, finCol: 0x3a4046, glass: 0xb4ccd4, transom: 0.72, rail: 0x3a4046, blinds: 0 }),
  nicolStone: punch({ k: 'lime', wall: 0xe4dac8, bay: 4.4, h: span(0.42, 0.56), v: [0.04, 0.96], r: 0.18, frame: 0x34404a, pane: 2, glass: 0x5b7fa8, blinds: 0 }),
  // Richcraft: blue-green curtain wall with fine white mullions; grey-purple brick with window groups; louvred top
  rcGlass: curtain({ bay: 1.2, fin: 0.07, depth: 0.16, finCol: 0xe4e9ea, glass: 0x6f9da9, spandrel: 0.75, spanCol: 0x5f858f, spanK: 'glass', rail: 0xd5dbdd, transom: 0.72, blinds: 0.08 }),
  rcBrick: punch({ k: 'brick', wall: 0x85808a, bay: 4.6, h: groups(0.82, 0.38), v: [0.34, 0.74], r: 0.14, frame: 0xe2e5e6, pane: 0.85, glass: 0x7d98a6, blinds: 0.4, reveal: 0x3a383d }),
  rcLobby: curtain({ bay: 1.8, fin: 0.08, depth: 0.12, r: 0.35, finCol: 0xc9ced0, glass: 0x6f929c, transom: 0.68, rail: 0xc9ced0, blinds: 0 }),
  rcPent: ribs({ wall: 0x4e4c54, rib: 0x626069, step: 0.45 }),
  // Canal: pale glass-and-metal base, purple-brown brick ribbon windows, ribbed grey metal top
  canGlass: curtain({ bay: 1.5, fin: 0.07, depth: 0.14, finCol: 0xaab2b8, glass: 0x8db4bc, spandrel: 0.9, spanCol: 0x9aa4ab, spanK: 'panel', rail: 0x8a949b, transom: 0.74, blinds: 0.35 }),
  canBrick: punch({ k: 'brick', wall: 0x8e7480, bay: 4.4, h: groups(0.86, 0.4), v: [0.36, 0.72], r: 0.14, frame: 0xe6eaec, pane: 0.9, glass: 0x7894aa, blinds: 0.4, reveal: 0x45363f, sill: 0xb7b9ba, sillH: 0.08 }),
  canTop: ribs({ wall: 0xa7aeb3, rib: 0xbcc2c6, step: 0.5 }),
  // Nideyinan: dark brown brick, deep ribbon windows under concrete sills
  uniBrick: punch({ k: 'brick', wall: 0x7a5e55, bay: 3.6, h: span(0.02, 0.98), v: [0.34, 0.68], r: 0.3, frame: 0x26272a, pane: 0.9, glass: 0x5f7078, blinds: 0.2, reveal: 0x4a3a36, sill: 0xb3aea2, sillH: 0.16, sillRun: true }),
  uniBlock: punch({ k: 'panel', wall: 0xaab0b3, bay: 4.2, h: span(0.34, 0.66), v: [0.3, 0.74], r: 0.22, frame: 0xd7dadb, pane: 0.9, glass: 0x6f8794, reveal: 0x6c7073 }),
  uniGlass: curtain({ bay: 1.5, fin: 0.07, depth: 0.12, finCol: 0xcdd4d8, glass: 0x8fb4cc, spandrel: 0.3, spanCol: 0x8d9aa2, rail: 0xcdd4d8, transom: 0.66 }),
  shop: curtain({ bay: 1.8, fin: 0.08, depth: 0.1, r: 0.4, finCol: 0x34383c, glass: 0x8ea6ac, transom: 0.7, rail: 0x34383c, blinds: 0 }),
  // Mackenzie: red-brown brick, narrow deep-set vertical windows (the white slab edges are added as extras)
  mack: punch({ k: 'brick', wall: 0xa0604e, bay: 2.6, h: span(0.39, 0.61), v: [0.14, 0.86], r: 0.3, frame: 0x3c3a3a, pane: 1, glass: 0x7f9aa8, blinds: 0.3, reveal: 0x583328 }),
  // Minto CASE: dark brown-grey brick with narrow framed ribbons, dark tinted glass grid, blank drum
  mintoBrick: punch({ k: 'brick', wall: 0x756561, bay: 4.2, h: span(0.1, 0.9), v: [0.4, 0.64], r: 0.16, frame: 0x191c1f, pane: 1.1, glass: 0x44525c, blinds: 0.1, reveal: 0x26211f }),
  mintoGlass: curtain({ bay: 1.5, fin: 0.08, depth: 0.09, finCol: 0x17191c, glass: 0x56646e, spandrel: 1.3, spanCol: 0x46535c, spanK: 'glass', rail: 0x17191c, transom: 0.66, blinds: 0 }),
  drum: solid({ k: 'brick', wall: 0x806a68, joint: 0x3b302f }),
};

// ---------- helpers ----------
const signedArea = (r) => { let a = 0; for (let i = 0; i < r.length; i++) { const [x0, z0] = r[i], [x1, z1] = r[(i + 1) % r.length]; a += x0 * z1 - x1 * z0; } return a / 2; };
function pointIn(r, x, z) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; }
const centroid = (r) => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
// outward-facing helper: point at fraction t along edge, pushed outward by d
function outward(e, ctx2, t = 0.5, d = 0) {
  let ox = e.dz / e.len, oz = -e.dx / e.len;
  const px = e.p[0] + e.dx * t, pz = e.p[1] + e.dz * t;
  if (pointIn(ctx2.ring, e.p[0] + e.dx * 0.5 + ox * 0.2, e.p[1] + e.dz * 0.5 + oz * 0.2)) { ox = -ox; oz = -oz; }
  return { x: px + ox * d, z: pz + oz * d, nx: ox, nz: oz, ang: -Math.atan2(e.dz, e.dx) };
}
const shapeOf = (ring) => new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
function flatRoof(ring, y, hex) { const g = new THREE.ShapeGeometry(shapeOf(ring)); g.rotateX(-Math.PI / 2); g.translate(0, y, 0); addGeo('flat', g, hex); }
// invisible stand-in that casts the building's shadow (footprint pulled in behind the window recesses)
function caster(ring, y0, y1) {
  if (ring.length < 3 || y1 - y0 < 0.5) return;
  const s = signedArea(ring) > 0 ? 1 : -1, n = ring.length;
  const nrm = (i) => { const a = ring[(i + n) % n], b = ring[(i + 1 + n) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l * s, (b[0] - a[0]) / l * s]; };
  const inset = ring.map((p, i) => { const a = nrm(i - 1), b = nrm(i); return [p[0] + (a[0] + b[0]) * 0.35, p[1] + (a[1] + b[1]) * 0.35]; });
  const g = new THREE.ExtrudeGeometry(shapeOf(inset), { depth: y1 - y0, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, y0, 0); addGeo('caster', g, 0xffffff);
}
const SKIRT = 0x9d9a93;

// ---------- generic building constructor ----------
function buildBuilding(b, spec, env) {
  const { terrain, floors, colliders } = env;
  const ring = b.outer.slice();
  if (ring.length > 2 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]) ring.pop();
  const base = terrain.minUnder(ring); // lowest ground under the footprint: floor level
  const ccw = signedArea(ring) > 0;
  const levels = spec.levels || b.levels || Math.round(b.height / 4);
  const H = b.height, fh = H / levels, W = spec.wing;
  const edges = ring.map((p, i) => { const q = ring[(i + 1) % ring.length]; const dx = q[0] - p[0], dz = q[1] - p[1]; return { i, p, q, len: Math.hypot(dx, dz), dx, dz }; });
  const longest = [...edges].sort((a, b) => b.len - a.len);
  const ctx2 = { ring, edges, longest, H, fh, levels, ccw, terrain, base };
  for (const e of edges) { if (e.len > 0.01) { const o = outward(e, ctx2); e.n = [o.nx, o.nz]; } e.h = W && e.i >= W.from && e.i < W.to ? W.h * fh : H; }
  // optional passage (Richcraft building_passage): corridor frame in local (u along, v across) coordinates
  const PS = spec.passage;
  let pf = null;
  if (PS) {
    // buildings.js adds a solid footprint collider for every building, claimed or not: drop it, the passage code adds the real ones
    const ps = colliders.polys; for (let i = ps.length - 1; i >= 0; i--) if (ps[i].ring === b.outer) ps.splice(i, 1);
    const [ax, az] = PS.a, [bx, bz] = PS.b, L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
    pf = { hall: PS.hall, ax, az, L, ux, uz, nx: -uz, nz: ux, half: PS.half, yP: PS.yP ?? base, soffit: (PS.yP ?? base) - base + PS.clear };
    ctx2.pass = pf;
  }
  const uv = (pt) => [(pt[0] - pf.ax) * pf.ux + (pt[1] - pf.az) * pf.uz, (pt[0] - pf.ax) * pf.nx + (pt[1] - pf.az) * pf.nz];
  const runs = []; // drawn wall pieces, for the per-building extras
  for (const e of edges) {
    if (e.len < 0.3) continue;
    // split the edge where it crosses the corridor
    let segs = [[0, 1, false]];
    if (pf) {
      const [u0, v0] = uv(e.p), [u1, v1] = uv(e.q);
      let t0 = 0, t1 = 1;
      const clip = (c0, c1, lo, hi) => { // restrict t so lo <= c0+(c1-c0)t <= hi
        const d = c1 - c0;
        if (Math.abs(d) < 1e-9) { if (c0 < lo || c0 > hi) { t0 = 1; t1 = 0; } return; }
        let ta = (lo - c0) / d, tb = (hi - c0) / d; if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      };
      clip(v0, v1, -pf.half, pf.half); clip(u0, u1, -3, pf.L + 3);
      if (t1 - t0 > 0.02 && (t1 - t0) * e.len > 0.5) segs = [[0, t0, false], [t0, t1, true], [t1, 1, false]];
    }
    for (const [ta, tb, cut] of segs) {
      const len = e.len * (tb - ta); if (len < 0.05) continue;
      const se = { i: e.i, p: [e.p[0] + e.dx * ta, e.p[1] + e.dz * ta], q: [e.p[0] + e.dx * tb, e.p[1] + e.dz * tb], dx: e.dx * (tb - ta), dz: e.dz * (tb - ta), len };
      const F = frame(se.p, se.q, e.n), yMin = cut ? base + pf.soffit : base, yMax = base + e.h;
      const run = { e, F, base, fh, yMin, yMax, cut };
      runs.push(run);
      for (const [lo, hi, style] of spec.layers(e, ctx2)) STYLE[style]({ ...run, lo, hi: Math.min(hi, Math.ceil(e.h / fh - 0.01)) });
      if (cut) continue;
      // plinth/skirt: from ~1 m below base down to the lowest ground along this edge (shows on the downhill side)
      let gmin = base;
      for (let k = 0; k <= 6; k++) { const t = k / 6, o = F.P(len * t, 0, 0.6); gmin = Math.min(gmin, terrain.heightAt(...[F.P(len * t, 0)[0], F.P(len * t, 0)[2]]), terrain.heightAt(o[0], o[2])); }
      const bot = Math.min(base - 1, gmin - 0.3);
      if (spec.skirtFacade && base - gmin > 2.5) { // tall downhill face: continue the facade down
        STYLE[spec.skirtFacade]({ F, base: base - fh, fh, lo: 0, hi: 1, yMin: bot, yMax: base });
        if (bot < base - fh) face('concrete', F, 0, len, bot, base - fh, 0, SKIRT);
      } else face('concrete', F, 0, len, bot, base, 0, SKIRT);
    }
  }
  if (pf) buildPassage(pf, ring, base, terrain, colliders, H, floors);
  // roofs (a lower or higher wing gets its own cap and a wall on the chord between the two)
  if (W) {
    const main = ring.filter((_, i) => !(i > W.from && i < W.to)), wing = ring.slice(W.from, W.to + 1), h = W.h * fh;
    flatRoof(main, base + H + 0.02, 0x66696c); flatRoof(wing, base + h + 0.02, 0x66696c);
    const p = ring[W.from], q = ring[W.to], [cx, cz] = centroid(wing);
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]); let n = [(q[1] - p[1]) / l, -(q[0] - p[0]) / l];
    const towardWing = (cx - (p[0] + q[0]) / 2) * n[0] + (cz - (p[1] + q[1]) / 2) * n[1] > 0;
    if (towardWing !== (h < H)) n = [-n[0], -n[1]];
    const F = frame(p, q, n);
    for (const [lo, hi, style] of W.chord) STYLE[style]({ F, base, fh, lo, hi, yMin: base + Math.min(h, H), yMax: base + Math.max(h, H) });
    box('concrete', l, spec.parapet ?? 0.9, 0.4, (p[0] + q[0]) / 2, base + Math.max(h, H), (p[1] + q[1]) / 2, -Math.atan2(q[1] - p[1], q[0] - p[0]), 0xc9c6bf);
    ctx2.chord = { F, n, h }; ctx2.mainRing = main;
    caster(main, base - 1, base + H - 0.3); caster(wing, base - 1, base + h - 0.3);
  } else {
    flatRoof(ring, base + H + 0.02, 0x66696c);
    if (!pf) caster(ring, base - 1, base + H - 0.3);
  }
  // parapet + cornice
  const par = spec.parapet ?? 0.9;
  for (const e of edges) {
    if (e.len < 0.5) continue;
    box('concrete', e.len + 0.3, par, 0.4, (e.p[0] + e.q[0]) / 2, base + e.h, (e.p[1] + e.q[1]) / 2, -Math.atan2(e.dz, e.dx), spec.parapetCol ?? 0xc9c6bf);
  }
  // mechanical boxes inside the footprint
  const [cx, cz] = centroid(ring);
  const mech = spec.mech || [[0, 0, 8, 3.2, 6], [10, 6, 5, 2.4, 4]];
  mech.forEach(([ox, oz, w, h, d]) => {
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1], [0, 0]]) {
      const x = cx + ox * (sx || 1), z = cz + oz * (sz || 1);
      const ok = [[w, d], [-w, d], [w, -d], [-w, -d]].every(([a, c]) => pointIn(ring, x + a / 2, z + c / 2));
      if (ok) { box('panel', w, h, d, x, base + H, z, 0, 0xa4a8ab); box('flat', w * 0.5, 0.8, d * 0.5, x, base + H + h, z, 0, 0x5a5d60); break; }
    }
  });
  // entrances: spec.entrances = [[edgeIndex, t], ...] (from path adjacency + photos)
  spec.entrances.forEach(([i, t]) => {
    const e = edges[i], o = outward(e, ctx2, t, 0.12);
    const at = (d) => { const q = outward(e, ctx2, t, d); return terrain.heightAt(q.x, q.z); };
    const Wd = 4.4, RISE = 0.17, RUN = 0.32, LAND = 3.0;
    // floor level at the door: base, or the local ground if that is higher
    const doorY = Math.max(base, at(0.3));
    let n = 0, gEnd = at(LAND + 0.3);
    if (doorY - gEnd > 0.5) { // door stands well above the ground out front -> landing + steps
      n = Math.ceil((doorY - gEnd) / RISE); gEnd = at(LAND + n * RUN + 0.3);
      n = Math.max(1, Math.ceil((doorY - gEnd) / RISE));
      const rise = (doorY - gEnd) / n;
      const gl = (d) => outward(e, ctx2, t, d);
      const rect = (d0, d1) => { const hw = Wd / 2, a = gl(d0), c = gl(d1); const px = -a.nz * hw, pz = a.nx * hw; const px2 = -c.nz * hw, pz2 = c.nx * hw;
        return [[a.x + px, a.z + pz], [c.x + px2, c.z + pz2], [c.x - px2, c.z - pz2], [a.x - px, a.z - pz]]; };
      const sink = Math.max(0.3, doorY - gEnd + 0.3);
      const lo = gl(LAND / 2 + 0.05);
      box('concrete', Wd, sink, LAND, lo.x, doorY - sink, lo.z, o.ang, 0xc2beb4);
      floors.push({ ring: rect(0.05, LAND + 0.05), heightAt: () => doorY, kind: 'plaza' });
      for (let k = 1; k <= n; k++) { // step k: top at doorY - k*rise
        const top = doorY - k * rise, c = gl(LAND + (k - 0.5) * RUN);
        box('concrete', Wd, top - (gEnd - 0.3), RUN, c.x, gEnd - 0.3, c.z, o.ang, 0xc2beb4);
      }
      const d0 = LAND + 0.05, d1 = LAND + n * RUN, s0 = gl(d0);
      const ux = gl(d1).x - s0.x, uz = gl(d1).z - s0.z, ul = Math.hypot(ux, uz) || 1;
      floors.push({ ring: rect(d0, d1), kind: 'stairs', heightAt: (x, z) => { const f = Math.min(1, Math.max(0, ((x - s0.x) * ux + (z - s0.z) * uz) / (ul * ul))); return doorY + (gEnd - doorY) * f; } });
      for (const sgn of [-1, 1]) { // low side walls
        const w0 = gl(0.05), w1 = gl(LAND + n * RUN), px = -o.nz * (Wd / 2 + 0.1) * sgn, pz = o.nx * (Wd / 2 + 0.1) * sgn;
        box('concrete', LAND + n * RUN, 0.5 + sink, 0.2, (w0.x + w1.x) / 2 + px, doorY - sink, (w0.z + w1.z) / 2 + pz, o.ang, 0xb4b1a8);
      }
    }
    // glazed double doors with a transom light, dark frame
    box('flat', 3.9, 3.2, 0.2, o.x, doorY, o.z, o.ang, 0x34383d);
    const tx = e.dx / e.len, tz = e.dz / e.len;
    const F = frame([o.x - tx * 1.95, o.z - tz * 1.95], [o.x + tx * 1.95, o.z + tz * 1.95], [o.nx, o.nz]);
    for (const [u0, u1] of [[0.14, 1.0], [1.08, 1.92], [1.98, 2.82], [2.9, 3.76]]) {
      face('glass', F, u0, u1, doorY + 0.12, doorY + 2.45, 0.115, 0xa6c4cc);
      face('glass', F, u0, u1, doorY + 2.55, doorY + 3.1, 0.115, 0xa6c4cc);
    }
    for (const u of [1.82, 2.08]) face('panel', F, u - 0.03, u + 0.03, doorY + 0.9, doorY + 1.5, 0.14, 0xe0e4e6);
    // canopy
    const drop = n ? 0 : Math.min(0, at(2.2) - doorY), depth = 2.8;
    const c = outward(e, ctx2, t, depth / 2 - 0.2);
    box('flat', 6, 0.16, depth, c.x, doorY + 3.45, c.z, c.ang, 0x3f464d, true);
    box('panel', 6.1, 0.22, depth + 0.1, c.x, doorY + 3.6, c.z, c.ang, 0xc8cdd0, true);
    for (const k of [-1, 1]) {
      const px = c.x + Math.cos(c.ang) * k * 2.7 + c.nx * (depth / 2 - 0.4), pz = c.z - Math.sin(c.ang) * k * 2.7 + c.nz * (depth / 2 - 0.4);
      box('flat', 0.16, 3.45 - drop, 0.16, px, doorY + drop, pz, c.ang, 0x2e3338);
    }
    ctx2.doors = (ctx2.doors || []).concat([{ x: o.x, z: o.z, doorY, ground: at(LAND + 1), steps: n }]);
  });
  if (spec.extras) spec.extras(ctx2, runs);
  if (!ring.passageDone) colliders.addPolygon(ring, base - 1.2, base + H + 1);
  return ctx2;
}

// ---------- passage through a building: road + sidewalks, walls, soffit with lights, colliders (absolute y) + P16 ----------
const clipBy = (poly, f) => { // keep the part of poly where f(p) >= 0 (f linear)
  const res = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], fa = f(a), fb = f(b);
    if (fa >= 0) res.push(a);
    if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); res.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return res;
};
function stripeTex() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 24; const g = c.getContext('2d');
  g.fillStyle = '#e2b814'; g.fillRect(0, 0, 1024, 24); g.fillStyle = '#1b1b1b';
  for (let x = -24; x < 1024; x += 64) { g.beginPath(); g.moveTo(x, 24); g.lineTo(x + 24, 24); g.lineTo(x + 48, 0); g.lineTo(x + 24, 0); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function buildPassage(pf, ring, base, terrain, colliders, H, floors) {
  const { ax, az, ux, uz, nx, nz, half, yP, soffit, L, hall } = pf;
  const P = (u, v) => [ax + ux * u + nx * v, az + uz * u + nz * v];
  const uOf = (p) => (p[0] - ax) * ux + (p[1] - az) * uz, vOf = (p) => (p[0] - ax) * nx + (p[1] - az) * nz;
  // interior extent along u: where the corridor centreline is inside the footprint
  let u0 = null, u1 = null;
  for (let u = -3; u <= L + 3; u += 0.25) if (pointIn(ring, ...P(u, 0))) { if (u0 === null) u0 = u; u1 = u; }
  if (u0 === null) return;
  u0 -= 1.2; u1 += 1.2;
  const rot = -Math.atan2(uz, ux), ceil = base + soffit;
  const at = (u, v, y) => { const [x, z] = P(u, v); return [x, y, z]; };
  const bx = (k, w, h, d, u, v, y, hex) => { const [x, z] = P(u, v); box(k, w, h, d, x, y, z, rot, hex, true); };
  const rect = (k, a0, a1, b0, b1, y, hex, down = false) => quad(k, at(a0, b0, y), at(a1, b0, y), at(a1, b1, y), at(a0, b1, y), hex, [0, down ? -1 : 1, 0]);
  const wall = (k, a0, a1, v, y0, y1, hex, facing) => quad(k, at(a0, v, y0), at(a1, v, y0), at(a1, v, y1), at(a0, v, y1), hex, [nx * facing, 0, nz * facing]);
  // road + sidewalks, only a few cm above the graded terrain so wheels and feet stay on it (no kerbs across the P16 drive-in)
  rect('decal', u0, u1, -4.2, 4.2, yP + 0.045, 0x808286);
  rect('decal', u0, u1, -half, -4.2, yP + 0.06, 0xe8e6e0); rect('decal', u0, u1, 4.2, half, yP + 0.06, 0xe8e6e0);
  for (const v of [-4.2, 4.2]) rect('flat', u0, u1, v - 0.08, v + 0.08, yP + 0.066, 0xc9c6bc);
  // side walls (concrete) and soffit; the +v wall is open where the garage hall begins
  wall('concrete', u0, u1, -half, yP, ceil, 0x9a978f, 1);
  if (hall) for (const [a, b, y0] of [[u0, hall.o0, yP], [hall.o1, u1, yP], [hall.o0, hall.o1, yP + hall.oh]]) wall('concrete', a, b, half, y0, ceil, 0x9a978f, -1);
  else wall('concrete', u0, u1, half, yP, ceil, 0x9a978f, -1);
  rect('concrete', u0, u1, -half, half, ceil - 0.02, 0xb9c0c6, true);
  // light strips on the soffit + piers along the walls
  for (let u = u0 + 2; u < u1 - 1; u += 4) for (const v of [-2.6, 2.6]) bx('lamp', 2.0, 0.08, 0.5, u, v, ceil - 0.12, 0xfff3d0);
  for (let u = u0 + 3; u < u1 - 1; u += 8) for (const sgn of [-1, 1]) {
    if (sgn > 0 && hall && u > hall.o0 - 1 && u < hall.o1 + 1) continue;
    bx('concrete', 0.7, ceil - yP, 0.5, u, sgn * (half - 0.25), yP, 0x8b887f);
  }
  // colliders: two solid side blocks (outside the corridor, floor to soffit) + the mass above the opening
  const clipHalf = (sgn) => clipBy(ring, (p) => sgn * vOf(p) - half);
  const yTop = ceil + 0.5;
  const addRing = (r, lo, hi) => { if (r.length > 2) colliders.addPolygon(r, lo, hi); };
  addRing(clipHalf(-1), base - 1.2, yTop);
  if (!hall) addRing(clipHalf(1), base - 1.2, yTop);
  else {
    const sideB = clipHalf(1);
    addRing(clipBy(sideB, (p) => hall.u0 - uOf(p)), base - 1.2, yTop);
    addRing(clipBy(sideB, (p) => uOf(p) - hall.u1), base - 1.2, yTop);
    addRing(clipBy(clipBy(clipBy(sideB, (p) => vOf(p) - hall.v1), (p) => uOf(p) - hall.u0), (p) => hall.u1 - uOf(p)), base - 1.2, yTop);
    for (const [a, b] of [[hall.u0, hall.o0], [hall.o1, hall.u1]]) addRing([P(a, half - 0.15), P(b, half - 0.15), P(b, half + 0.5), P(a, half + 0.5)], base - 1.2, yTop);
  }
  colliders.addPolygon(ring, ceil - 0.1, base + H + 1);
  ring.passageDone = true;
  // shadow casters: the mass above the passage and the solid blocks either side of it
  caster(ring, ceil + 0.3, base + H - 0.3);
  caster(clipBy(ring, (p) => -vOf(p) - half - 0.3), base - 1, ceil + 0.4);
  caster(clipBy(ring, (p) => vOf(p) - (hall ? hall.v1 : half) - 0.3), base - 1, ceil + 0.4);
  if (hall) buildHall(pf, { P, at, bx, rect, wall, colliders, floors, rot });
}

// P16: low garage hall off the passage: columns, pale soffit, ceiling lights, height bar, sign, painted bays, parked cars
function buildHall(pf, k) {
  const { P, at, bx, rect, wall, colliders, floors, rot } = k, hall = pf.hall, half = pf.half, yP = pf.yP;
  const { u0, u1, v1, o0, o1, h, bay0, bayW, bayV } = hall, v0 = half, fy = yP + 0.06, aloAbs = yP - 0.4, ahiAbs = yP + 1.7;
  rect('decal', u0, u1, v0, v1, fy, 0x8d8c88);
  rect('concrete', u0, u1, v0, v1, yP + h, 0xb9c0c6, true);
  wall('concrete', u0, u1, v1, yP, yP + h, 0xa8a59d, -1);
  for (const [u, s] of [[u0, 1], [u1, -1]]) quad('concrete', at(u, v0, yP), at(u, v1, yP), at(u, v1, yP + h), at(u, v0, yP + h), 0xa8a59d, [pf.ux * s, 0, pf.uz * s]);
  // columns on the bay line + a beam; piers at the opening
  const nb = Math.floor((u1 - bay0) / bayW);
  for (let i = 0; i <= nb; i += 3) { const u = bay0 + i * bayW; bx('concrete', 0.55, h, 0.55, u, bayV - 0.35, yP, 0xc2bfb6); const [x, z] = P(u, bayV - 0.35); colliders.addCircle(x, z, 0.42); }
  bx('concrete', u1 - u0, 0.4, 0.5, (u0 + u1) / 2, bayV - 0.35, yP + h - 0.4, 0xc2bfb6);
  for (const u of [o0, o1]) bx('concrete', 0.7, hall.oh, 0.7, u, v0 + 0.35, yP, 0xc2bfb6);
  for (let u = u0 + 2.5; u < u1 - 1; u += 4.5) for (const v of [v0 + 3.2, bayV + 2.6]) bx('lamp', 2.2, 0.08, 0.4, u, v, yP + h - 0.12, 0xfff3d0);
  // painted bays
  for (let i = 0; i <= nb; i++) rect('flat', bay0 + i * bayW - 0.06, bay0 + i * bayW + 0.06, bayV, v1 - 0.1, fy + 0.012, 0xe9e6da);
  rect('flat', bay0 - 0.06, bay0 + nb * bayW + 0.06, bayV - 0.06, bayV + 0.06, fy + 0.012, 0xe9e6da);
  for (const u of [(o0 + o1) / 2 - 2, (o0 + o1) / 2 + 2]) rect('flat', u - 0.1, u + 0.1, v0 + 1.2, v0 + 4.2, fy + 0.012, 0xe2b814); // aisle arrows' stems
  // parked cars (nose to the back wall), colliders as boxes
  for (const [i, col] of [[0, 0x2d3f5e], [1, 0xb9bdc0], [3, 0x7a2a2a], [4, 0x2d3f5e], [6, 0x1c1d1f], [8, 0xb9bdc0]]) {
    if (i >= nb) continue;
    const u = bay0 + (i + 0.5) * bayW, v = bayV + 2.75 + (i % 2 ? 0.1 : -0.05);
    bx('flat', 1.8, 0.5, 4.3, u, v, fy + 0.3, col);
    // tapered glasshouse + roof, four wheels
    const c4 = (du, dv, y) => at(u + du, v + dv, y), y0 = fy + 0.8, y1 = fy + 1.36;
    const lo = [[-0.86, -1.35], [0.86, -1.35], [0.86, 1.05], [-0.86, 1.05]], hi = [[-0.7, -0.95], [0.7, -0.95], [0.7, 0.45], [-0.7, 0.45]];
    for (let s = 0; s < 4; s++) {
      const p = lo[s], q = lo[(s + 1) % 4], r = hi[(s + 1) % 4], w = hi[s], mu = (p[0] + q[0]) / 2, mv = (p[1] + q[1]) / 2, l = Math.hypot(mu, mv);
      quad('glass', c4(p[0], p[1], y0), c4(q[0], q[1], y0), c4(r[0], r[1], y1), c4(w[0], w[1], y1), 0x55646e, [(pf.ux * mu + pf.nx * mv) / l, 0, (pf.uz * mu + pf.nz * mv) / l]);
    }
    quad('flat', ...hi.map(([du, dv]) => c4(du, dv, y1)), col, [0, 1, 0]);
    for (const du of [-0.82, 0.82]) for (const dv of [-1.4, 1.4]) {
      const g = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 10); g.rotateZ(Math.PI / 2); g.rotateY(rot); g.translate(...at(u + du, v + dv, fy + 0.32)); addGeo('flat', g, 0x141517);
    }
    colliders.addPolygon([P(u - 0.95, v - 2.2), P(u + 0.95, v - 2.2), P(u + 0.95, v + 2.2), P(u - 0.95, v + 2.2)], aloAbs, ahiAbs);
  }
  // height bar across the entry (2.45 m clear) with black bands
  for (const u of [o0 + 0.3, o1 - 0.3]) { bx('flat', 0.22, 2.75, 0.22, u, v0 + 1.0, yP, 0xd9b11a); const [x, z] = P(u, v0 + 1.0); colliders.addCircle(x, z, 0.16); }
  for (let u = o0 + 0.41, i = 0; u < o1 - 0.42; u += 0.4, i++) { const l = Math.min(0.4, o1 - 0.41 - u); bx('flat', l, 0.2, 0.12, u + l / 2, v0 + 1.0, yP + 2.51, i % 2 ? 0x1b1b1b : 0xe2b814); }
  // signs (plain sans): P16 over the opening facing the road, a plate by the bar, an interior bay sign
  const nf = [-pf.nx, -pf.nz], face_ = Math.atan2(nf[0], nf[1]);
  const sp = P((o0 + o1) / 2, half - 0.06);
  SIGNS.push({ x: sp[0], z: sp[1], y: yP, lift: 3.55, w: 5.4, h: 0.95, ang: face_, text: 'P16 Parking', bg: '#0c4a8a', fg: '#ffffff', size: 78, mount: true });
  const bp = P((o0 + o1) / 2, v0 + 0.92);
  SIGNS.push({ x: bp[0], z: bp[1], y: yP, lift: 2.62 + 0.2, w: 1.7, h: 0.3, ang: face_, text: 'MAX HEIGHT 2.4 m', bg: '#e2b814', fg: '#161616', size: 60, mount: true });
  const ip = P(u0 + 0.06, 12.5);
  SIGNS.push({ x: ip[0], z: ip[1], y: yP, lift: 2.2, w: 2.6, h: 0.7, ang: Math.atan2(pf.ux, pf.uz), text: 'P16', bg: '#0c4a8a', fg: '#ffffff', size: 96, mount: true });
  floors.push({ ring: [P(u0, v0 - 0.3), P(u1, v0 - 0.3), P(u1, v1), P(u0, v1)], heightAt: () => fy, kind: 'plaza' });
}

const SIGNS = [];
// P16 parkade hall beside the University Dr passage (u along passage from (-34,425), v across, +v = SE side)
const HALL = { u0: 14, u1: 40, v1: 19.5, o0: 20, o1: 30, oh: 2.9, h: 3.3, bay0: 15.6, bayW: 2.7, bayV: 14.3 };

// ---------- extras shared by the specs ----------
// horizontal band standing proud of every wall run at height y (above the building's base)
function band(k, runs, y, h, d, hex, pick = () => true) {
  for (const r of runs) if (pick(r)) { const a = r.base + y; if (a >= r.yMin - 0.05 && a + h <= r.yMax + 1.2) proud(k, r.F, -d * 0.6, r.F.len + d * 0.6, a, a + h, -0.03, d, hex); }
}
// a glazed box on the roof: four curtain walls + lid
function glassBox(cx, cz, w, d, rot, y0, y1, style) {
  const c = Math.cos(rot), s = Math.sin(rot), P = (i, j) => [cx + c * i * w / 2 + s * j * d / 2, cz - s * i * w / 2 + c * j * d / 2];
  const corners = [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)];
  for (let i = 0; i < 4; i++) {
    const p = corners[i], q = corners[(i + 1) % 4], mx = (p[0] + q[0]) / 2 - cx, mz = (p[1] + q[1]) / 2 - cz, l = Math.hypot(mx, mz);
    const fh = (y1 - y0) / Math.max(1, Math.round((y1 - y0) / 2.2));
    STYLE[style]({ F: frame(p, q, [mx / l, mz / l]), base: y0, fh, lo: 0, hi: Math.round((y1 - y0) / fh), yMin: y0, yMax: y1 });
  }
  box('flat', w + 0.2, 0.2, d + 0.2, cx, y1, cz, rot, 0x2a2e32);
}
const mast = (x, y, z, h) => { box('flat', 0.1, h, 0.1, x, y, z, 0, 0x8a8f94); box('panel', 0.22, 1.1, 0.16, x, y + h - 1.1, z, 0.5, 0xe6e8ea); };

// ---------- building specs ----------
const SPECS = {
  nicol: { // Hariri Pontarini 2021: glass between deep stone fins, curved taller end, gold band over a recessed glazed ground floor
    layers: (e) => [[0, 1, 'nicolLobby'], [1, 9, e.i === 19 ? 'nicolStone' : 'nicolGlass']],
    wing: { from: 7, to: 14, h: 7, chord: [[0, 7, 'nicolGlass']] }, // the curved north-east end stands one storey higher
    parapet: 0.25, parapetCol: 0xe4dac8,
    entrances: [[0, 0.5]], // SE end, on the campus walk
    mech: [[0, 0, 10, 3.5, 7]],
    extras: (c, runs) => {
      band('flat', runs, c.fh - 0.25, 0.85, 0.62, 0xc9a566);
      const [cx, cz] = centroid(c.ring);
      for (const [dx, dz] of [[0, 0], [-6, 6], [6, -6], [-8, 0], [8, 0]]) if (pointIn(c.mainRing, cx + dx - 6, cz + dz - 12) && pointIn(c.mainRing, cx + dx + 6, cz + dz + 12)) { box('glass', 10, 0.6, 22, cx + dx, c.base + c.H, cz + dz, 0, 0xa8c4cc); break; }
    },
  },
  richcraft: { // photos: RichcraftHall_Carleton_2019, richcraft-hall-800x600-1
    levels: 7, // 6 occupied + penthouse; LiDAR 33.5 m
    layers: (e) => [2, 4, 29].includes(e.i) ? [[0, 1, 'rcLobby'], [1, 6, 'rcGlass'], [6, 7, 'rcPent']] : [[0, 6, 'rcBrick'], [6, 7, 'rcPent']],
    passage: { a: [-34, 425], b: [2, 399], half: 6.5, clear: 4.2, get yP() { return PASS.yP; }, hall: HALL }, // OSM building_passage (University Dr to P16)
    entrances: [[2, 0.14]],
    parapet: 0.2,
    mech: [[0, 0, 9, 3.2, 6], [-12, 6, 6, 2.6, 5]],
    extras: (c, runs) => {
      // thick pale roof slab cantilevered past the walls
      for (const r of runs) if (r.F.len > 3) proud('panel', r.F, -1.2, r.F.len + 1.2, c.base + c.H - 0.1, c.base + c.H + 0.75, -0.4, 1.7, 0xc6c7c5);
      // deep concrete band over the glazed ground floor on the river side
      for (const r of runs) if ([2, 4, 29].includes(r.e.i) && !r.cut) proud('concrete', r.F, 0, r.F.len, c.base + c.fh - 0.45, c.base + c.fh + 0.75, -0.05, 1.3, 0xc4c1b9);
    },
  },
  canal: { // photos: canal-building-800x600-1
    levels: 7,
    layers: (e) => e.i === 3 ? [[0, 3, 'canGlass'], [3, 6, 'canBrick'], [6, 7, 'canTop']] : [[0, 2, 'canGlass'], [2, 6, 'canBrick'], [6, 7, 'canTop']],
    entrances: [[3, 0.7]],
    parapet: 0.3,
    mech: [[0, 0, 10, 2.5, 8]],
    extras: (c, runs) => {
      band('panel', runs, c.fh * 2 - 0.3, 0.55, 0.45, 0xaab2b8, (r) => r.e.i !== 3);
      band('panel', runs, c.fh * 3 - 0.3, 0.55, 0.45, 0xaab2b8, (r) => r.e.i === 3);
      band('panel', runs, c.fh - 0.15, 0.3, 0.22, 0xaab2b8);
      const [cx, cz] = centroid(c.ring); mast(cx + 3, c.base + c.H + 2.5, cz, 3.5);
    },
  },
  unicentre: { // 1970 dark brick with ribbon windows; grey-block additions; glass storefront (photo: nideyinan-800x600-1)
    levels: 4, parapet: 0.25, skirtFacade: 'uniBrick',
    layers: (e, c) => {
      const west = e.i >= 30 || e.i <= 2 || e.i === 8, up = e.i === 35 ? 'uniGlass' : west ? 'uniBlock' : 'uniBrick';
      return [[0, 1, e === c.longest[0] || e.i === 34 || e.i === 35 ? 'shop' : up], [1, 4, up]];
    },
    entrances: [[8, 0.5], [34, 0.5], [35, 0.5]],
    mech: [[0, 0, 8, 2.8, 6]],
    extras: (c, runs) => {
      const brick = (r) => !(r.e.i >= 30 || r.e.i <= 2 || r.e.i === 8);
      // ribbed silver roof fascia + board-formed concrete piers every other bay
      for (const r of runs) {
        const top = c.base + c.H;
        proud('panel', r.F, -0.15, r.F.len + 0.15, top - 0.55, top + 0.35, -0.05, 0.22, 0xc6cbce);
        for (let u = 0.3; u < r.F.len; u += 0.7) face('flat', r.F, u, u + 0.06, top - 0.5, top + 0.3, 0.232, 0x8c9296);
        if (!brick(r) || r.F.len < 9) continue;
        const n = Math.max(1, Math.round(r.F.len / 3.6));
        for (let i = 0; i <= n; i += 2) { const u = Math.min(r.F.len - 0.25, Math.max(0.25, i * r.F.len / n)); proud('concrete', r.F, u - 0.22, u + 0.22, r.yMin, top - 0.55, -0.05, 0.16, 0xb3aea2, { under: false, top: false }); }
      }
      const [cx, cz] = centroid(c.ring);
      if (pointIn(c.ring, cx, cz)) box('glass', 5, 0.6, 18, cx + 8, c.base + c.H, cz - 3, 0, 0xa8c4cc);
      // 2000s addition on edge 8: tall glazed stair bay beside a dark brick pier, roof antennas, sign by the door
      const e = c.edges[8], o = outward(e, c, 0.5, 0.6), ex = e.dx / e.len, ez = e.dz / e.len;
      const F = frame([o.x - ex * 2.75, o.z - ez * 2.75], [o.x + ex * 2.75, o.z + ez * 2.75], [o.nx, o.nz]);
      const top = c.base + c.H + 1;
      STYLE.uniGlass({ F, base: c.base, fh: c.fh, lo: 0, hi: 5, yMin: c.base + 3.75, yMax: top });
      proud('panel', F, -0.1, F.len + 0.1, top, top + 0.3, -0.7, 0.14, 0xd0d5d8);
      for (const u of [0, F.len]) quad('panel', F.P(u, c.base, -0.7), F.P(u, c.base, 0), F.P(u, top, 0), F.P(u, top, -0.7), 0xc6cbce, [F.tx * (u ? 1 : -1), 0, F.tz * (u ? 1 : -1)]);
      box('brick', 1.4, c.H + 1.8, 0.9, o.x + ex * 3.7, c.base, o.z + ez * 3.7, o.ang, 0x6d554f);
      mast(o.x - ex * 4, c.base + c.H, o.z - ez * 4, 4.5); mast(o.x - ex * 5.5, c.base + c.H, o.z - ez * 5.5, 3);
      const sx = o.x + o.nx * 5.5 - ex * 3.5, sz = o.z + o.nz * 5.5 - ez * 3.5;
      SIGNS.push({ x: sx, z: sz, y: c.terrain.heightAt(sx, sz), ang: Math.atan2(o.nx, o.nz), text: 'Nideyinàn', bg: '#b3262e', fg: '#ffffff', w: 2.4, h: 0.8 });
    },
  },
  mackenzie: { // 1964: red-brown brick, wide white concrete slab edges, narrow vertical windows (photo: mackenzie-800x600-1)
    layers: () => [[0, 9, 'mack']],
    entrances: [[48, 0.5], [41, 0.5]],
    parapet: 0.55, parapetCol: 0xeae6dc,
    mech: [[0, 0, 12, 4, 8], [20, 8, 7, 3, 5]],
    extras: (c, runs) => { for (let f = 1; f < c.levels; f++) band('concrete', runs, f * c.fh - 0.3, 0.58, 0.16, 0xeae6dc); band('concrete', runs, c.H - 0.35, 0.35, 0.16, 0xeae6dc); },
  },
  minto: { // photos: MintoCASE_Carleton_2019: blank brick drum, ribbon windows, dark tinted glass shafts and roof boxes
    layers: (e) => e.i >= 11 && e.i < 23 ? [[0, 4, 'drum']] : e.i === 27 || e.i === 24 ? [[0, 9, 'mintoGlass']] : [[0, 9, 'mintoBrick']],
    wing: { from: 11, to: 23, h: 3, chord: [[0, 5, 'mintoBrick']] }, // the rotunda is lower than the block behind it
    entrances: [[27, 0.5]],
    mech: [],
    extras: (c) => {
      const { F, n, h } = c.chord, rot = -Math.atan2(F.tz, F.tx), y = c.base + h;
      const at = (u, d) => { const p = F.P(u, 0, d); return [p[0], p[2]]; };
      glassBox(...at(F.len / 2, 1.2), 9, 3.4, rot, y, c.base + c.H + 4.2, 'mintoGlass'); // central shaft
      glassBox(...at(F.len / 2, 2.4), 12, 3, rot, y, c.base + h + 4.4, 'mintoGlass'); // lower box in front of it
      for (const u of [2.5, F.len - 2.5]) glassBox(...at(u, -3.4), 6, 5.6, rot, c.base + c.H, c.base + c.H + 4.4, 'mintoGlass');
      for (const u of [7, 9, F.len - 8]) { const [x, z] = at(u, -3); mast(x, c.base + c.H, z, 4); }
    },
  },
};

// ---------- prepare: level the floor of the Richcraft passage ----------
const PASS = { yP: undefined };
// stair from the Herzberg high ground (~12 m) down to the Steacie/Richcraft plateau (~8 m): centreline S0 (top) -> S1 (bottom)
const STAIR = { a: [-81.2, 404.5], b: [-73.2, 400.6], w: 3.6, yTop: 0, yBot: 0 };
export function prepare(ctx) {
  const { terrain } = ctx;
  const a = [-34, 425], b = [2, 399], half = 6.5, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, nx = -uz, nz = ux;
  const P = (u, v) => [a[0] + ux * u + nx * v, a[1] + uz * u + nz * v];
  let sum = 0; for (let k = 0; k <= 8; k++) { const [x, z] = P(L * k / 8, 0); sum += terrain.heightAt(x, z); }
  PASS.yP = sum / 9;
  terrain.flatten([P(-1, -half - 1), P(L + 1, -half - 1), P(L + 1, half + 1), P(-1, half + 1)], PASS.yP);
  STAIR.yTop = terrain.heightAt(...STAIR.a); STAIR.yBot = terrain.heightAt(...STAIR.b);
  terrain.lowerBelow(STAIR.a[0], STAIR.a[1], STAIR.b[0], STAIR.b[1], STAIR.w + 0.8, STAIR.yTop - 0.5, STAIR.yBot - 0.5, 2.0, 'sides');
  const hl = HALL; terrain.flatten([P(hl.u0 - 1, half - 1), P(hl.u1 + 1, half - 1), P(hl.u1 + 1, hl.v1 + 1), P(hl.u0 - 1, hl.v1 + 1)], PASS.yP); // garage floor
}

// ---------- site dressing: Herzberg-Steacie-Richcraft walk, flagstone court, planters, bollards, signs; river bank ----------
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const densify = (pts, step) => { const out = [pts[0]]; for (let i = 1; i < pts.length; i++) { const [ax, az] = pts[i - 1], [bx, bz] = pts[i]; const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step)); for (let k = 1; k <= n; k++) out.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); } return out; };
const offsetLine = (pts, d) => pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; return [p[0] - tz / l * d, p[1] + tx / l * d]; });
function ribbonGeo(H, pts, w, off, uAlong, d0 = 0, vScale = 1) {
  const c = densify(pts, 1.5), cc = d0 ? offsetLine(c, d0) : c, l = offsetLine(cc, w / 2), r = offsetLine(cc, -w / 2);
  const pos = [], uv = [], nor = [], idx = []; let s = 0;
  for (let i = 0; i < cc.length; i++) {
    if (i) s += Math.hypot(cc[i][0] - cc[i - 1][0], cc[i][1] - cc[i - 1][1]);
    for (const [q, vv] of [[l[i], 0], [r[i], vScale]]) { pos.push(q[0], H(q[0], q[1]) + off, q[1]); uv.push(s / uAlong, vv); nor.push(0, 1, 0); }
    if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
}
function patchGeo(H, poly, off, uvScale) {
  const o = densify([...poly, poly[0]], 2).slice(0, -1);
  const g = new THREE.ShapeGeometry(new THREE.Shape(o.map(([x, z]) => new THREE.Vector2(x, -z)))); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, uv = [], nor = [];
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, H(x, z) + off); uv.push(x / uvScale, z / uvScale); nor.push(0, 1, 0); }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return g;
}
function boxBrick(w, h, d, x, y, z, rot, bw = 1.6, bh = 1.9) { // box with brick-tile uvs scaled to metres
  const g = gbox(w, h, d, x, y, z, rot), uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0] / bw, uv.getY(i) * dims[f][1] / bh); }
  return g;
}
// old-style box geometry standing on y
function gbox(w, h, d, x, y, z, rotY = 0) { const g = new THREE.BoxGeometry(w, h, d); g.rotateY(rotY); g.translate(x, y + h / 2, z); return g; }
// site keys -> [material, colour]
const SITE = {
  wkWalk: ['decal', 0xf2f0ea], wkFlag: ['decal', 0xe6d8bc], wkBand: ['decal', 0xb06a5c], wkBrick: ['brick', 0x6e5a54], wkCap: ['lime', 0xe2dccc], wkMulch: ['flat', 0x4a382c],
  wkBollard: ['flat', 0x1a1b1d], shrubA: ['flat', 0x58763a], shrubB: ['flat', 0x7b8541], shrubC: ['flat', 0x84402f],
  boulder: ['lime', 0x9a958a], boulderD: ['lime', 0x7a756b], rubble: ['lime', 0xaba598], rubbleD: ['lime', 0x8a8476], stair: ['concrete', 0xd0cbc0], stairWall: ['concrete', 0xb4b1a8],
};
function buildSite(ctx) {
  const { terrain, colliders, floors } = ctx, H = (x, z) => terrain.heightAt(x, z);
  const rings = ctx.data.buildings.filter(b => ['Steacie Building', 'Herzberg Laboratories', 'Richcraft Hall'].includes(b.name)).map(b => b.outer);
  const free = (x, z) => !rings.some(r => pointIn(r, x, z));
  const add = (key, g) => addGeo(SITE[key][0], g, SITE[key][1]);
  const warn = (what, x, z) => { if (!free(x, z)) console.warn('east.js site: ' + what + ' inside a building at', x.toFixed(1), z.toFixed(1)); };
  // ---- walk A: plateau corridor between Steacie's SE wall and Richcraft's SW face, up to the entrance (OSM footway 529478049 / entrance -49.3,379.7)
  const A = [[-73.2, 400.6], [-68, 396.5], [-60, 390], [-54, 384.6], [-50.4, 381]];
  const WA = 5.0;
  add('wkWalk', ribbonGeo(H, A, WA, 0.17, 5, 0));
  for (const s of [1, -1]) add('wkBand', ribbonGeo(H, A, 0.42, 0.19, 1.2, s * (WA / 2 - 0.21)));
  // ---- upper walk H: along the north face of Herzberg's east wing, on the high ground (~12 m), to the head of the slope
  const Hs = [[-100, 410.8], [-92, 408], [-86, 405.9], [-81.2, 404.5]];
  add('wkWalk', ribbonGeo(H, Hs, 4.2, 0.17, 5, 0));
  for (const s of [1, -1]) add('wkBand', ribbonGeo(H, Hs, 0.4, 0.19, 1.2, s * (2.1 - 0.2)));
  // ---- stairs: Herzberg high ground -> plateau (solid steps on a carved bank, concrete cheek walls with caps, black rails)
  { const [ax, az] = STAIR.a, [bx, bz] = STAIR.b, L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz, nz = ux, rot = -Math.atan2(uz, ux);
    const yT = STAIR.yTop, yB = STAIR.yBot, n = Math.round((yT - yB) / 0.17), rise = (yT - yB) / n, run = L / n, hw = STAIR.w / 2;
    const at = (u, v) => [ax + ux * u + nx * v, az + uz * u + nz * v], pitch = (u) => yT - (yT - yB) * u / L;
    for (let i = 0; i < n; i++) { const u = (i + 0.5) * run, top = yT - (i + 1) * rise, [x, z] = at(u, 0); add('stair', gbox(run + 0.02, top - (pitch(u) - 0.6) , STAIR.w, x, pitch(u) - 0.6, z, rot)); }
    for (const sg of [-1, 1]) {
      for (let u = 0; u < L - 0.01; u += 2.0) { const l = Math.min(2.0, L - u), um = u + l / 2, [x, z] = at(um, sg * (hw + 0.17)); const top = pitch(u) + 0.95;
        add('stairWall', gbox(l + 0.02, top - (pitch(u + l) - 1.2), 0.34, x, pitch(u + l) - 1.2, z, rot)); add('wkCap', gbox(l + 0.02, 0.08, 0.5, x, top, z, rot)); }
      const [x0, z0] = at(0, sg * (hw - 0.05)), [x1, z1] = at(L, sg * (hw - 0.05)), ang = Math.atan2(yT - yB, L), rl = Math.hypot(L, yT - yB);
      const r = new THREE.BoxGeometry(rl, 0.05, 0.05); r.rotateZ(ang); r.rotateY(rot); r.translate((x0 + x1) / 2, (yT + yB) / 2 + 1.0, (z0 + z1) / 2); add('wkBollard', r);
      for (const u of [0.1, L / 2, L - 0.1]) { const [px, pz] = at(u, sg * (hw - 0.05)); add('wkBollard', gbox(0.05, 1.0, 0.05, px, pitch(u), pz)); }
      colliders.addPolygon([at(0, sg * (hw - 0.05)), at(L, sg * (hw - 0.05)), at(L, sg * (hw + 0.4)), at(0, sg * (hw + 0.4))], yB - 2, yT + 1.6);
    }
    floors.push({ ring: [at(-0.2, -hw), at(L + 0.2, -hw), at(L + 0.2, hw), at(-0.2, hw)], kind: 'stairs', heightAt: (x, z) => yT - (yT - yB) * Math.min(1, Math.max(0, ((x - ax) * ux + (z - az) * uz) / L)) });
  }
  // ---- flagstone court in front of Richcraft's entrance (edge 2, t=.14 -> (-55,395))
  const court = [[-69, 398], [-64.5, 393.2], [-58.3, 394.6], [-55.6, 399.5], [-57, 404.4], [-62, 404.9], [-65.6, 402.4]];
  court.forEach(([x, z]) => warn('court', x, z));
  add('wkFlag', patchGeo(H, court, 0.21, 4));
  add('wkBand', ribbonGeo(H, [...court, court[0]], 0.4, 0.23, 1.2, 0));
  // ---- bollards along the walk's grass side (photo: black bollards line the walk edge)
  const bol = new THREE.CylinderGeometry(0.1, 0.1, 0.95, 8), bolCap = new THREE.SphereGeometry(0.1, 8, 4, 0, 6.283, 0, 1.571);
  for (let i = 0; i < 8; i++) {
    const sd = 3.2 + 2.0 * i, x = -73.2 + 0.79 * sd + 0.61 * 3.1, z = 400.6 - 0.61 * sd + 0.79 * 3.1, y = H(x, z);
    add('wkBollard', bol.clone().translate(x, y + 0.475, z)); add('wkBollard', bolCap.clone().translate(x, y + 0.95, z));
    colliders.addCircle(x, z, 0.16); warn('bollard', x, z);
  }
  // ---- planter beds: low dark-brick walls with limestone caps, mulch and shrubs (against Steacie's wall, Richcraft's faces)
  const rnd = rng(11);
  const planter = (p, q, nOut, depth = 1.3) => {
    const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, rot = -Math.atan2(dz, dx);
    const off = depth / 2 + 0.12, cx = (p[0] + q[0]) / 2 + nOut[0] * off, cz = (p[1] + q[1]) / 2 + nOut[1] * off;
    const y0 = Math.min(H(p[0] + nOut[0] * off, p[1] + nOut[1] * off), H(q[0] + nOut[0] * off, q[1] + nOut[1] * off)), top = Math.max(H(p[0], p[1]), H(q[0], q[1]), y0) + 0.52;
    add('wkBrick', boxBrick(L, top - y0 + 0.3, depth, cx, y0 - 0.3, cz, rot));
    add('wkMulch', gbox(L - 0.1, 0.04, depth - 0.2, cx, top, cz, rot));
    for (const s of [1, -1]) { const lx = cx + nOut[0] * s * (depth / 2 - 0.12), lz = cz + nOut[1] * s * (depth / 2 - 0.12); add('wkCap', gbox(L + 0.1, 0.1, 0.34, lx, top - 0.02, lz, rot)); }
    colliders.addPolygon([[cx - ux * L / 2 - nOut[0] * depth / 2, cz - uz * L / 2 - nOut[1] * depth / 2], [cx + ux * L / 2 - nOut[0] * depth / 2, cz + uz * L / 2 - nOut[1] * depth / 2],
      [cx + ux * L / 2 + nOut[0] * depth / 2, cz + uz * L / 2 + nOut[1] * depth / 2], [cx - ux * L / 2 + nOut[0] * depth / 2, cz - uz * L / 2 + nOut[1] * depth / 2]], y0 - 0.3, top + 0.2);
    for (let s = 0.6; s < L - 0.3; s += 0.95 + rnd() * 0.4) {
      const x = p[0] + ux * s + nOut[0] * (off + (rnd() - 0.5) * 0.3), z = p[1] + uz * s + nOut[1] * (off + (rnd() - 0.5) * 0.3), r = 0.42 + rnd() * 0.3;
      const g = new THREE.IcosahedronGeometry(r, 1); g.scale(1.15, 0.8, 1.15); g.translate(x, top + r * 0.55, z);
      add(['shrubA', 'shrubB', 'shrubA', 'shrubC'][Math.floor(rnd() * 4)], g);
    }
  };
  planter([-66.2, 387.4], [-53.4, 378.6], [0.57, 0.82]);  // Steacie SE wall
  planter([-57.2, 390.4], [-50.3, 385.8], [-0.555, -0.832]); // Richcraft SW face (edge 1), stops short of the door
  planter([-57.6, 392.6], [-56.3, 394.4], [-0.82, 0.574], 1.2); // flank the main door (edge 2)
  planter([-52.5, 399.2], [-48.3, 405.2], [-0.82, 0.574], 1.2);
  // ---- boulders on the lawn
  const bgeo = new THREE.DodecahedronGeometry(1, 0);
  for (const [x, z, r] of [[-72.5, 391.5, 0.8], [-71.2, 392.6, 0.5], [-61.5, 408.6, 0.7], [-74.6, 394.8, 0.55]]) {
    const g = bgeo.clone(); g.scale(r * 1.2, r * 0.75, r); g.rotateY(x); g.translate(x, H(x, z) + r * 0.3, z); add(r > 0.65 ? 'boulder' : 'boulderD', g); colliders.addCircle(x, z, r * 0.9); warn('boulder', x, z);
  }
  // ---- plain red name signs on posts (no logo)
  const red = { bg: '#b3262e', fg: '#ffffff', w: 2.1, h: 0.55, size: 56, lift: 1.55, mount: false };
  const sign = (x, z, d, text) => { SIGNS.push({ ...red, x, z, y: H(x, z), ang: Math.atan2(d[0], d[1]), text, ex: 0.9 }); colliders.addCircle(x, z, 0.5); warn('sign ' + text, x, z); };
  sign(-71.2, 394.7, [-0.55, 0.83], 'Richcraft Hall');
  sign(-64.2, 389.2, [-0.45, 0.89], 'Steacie Building');
  sign(-86.2, 401.6, [-0.9, 0.44], 'Herzberg Laboratories');
  // ---- roadside P16 sign at the passage mouth (plain sans, facing the approach along University Dr)
  { const x = -33.2, z = 431.2; SIGNS.push({ x, z, y: H(x, z), ang: Math.atan2(-0.81, 0.585), text: 'P16 Parking', bg: '#0c4a8a', fg: '#ffffff', w: 2.8, h: 0.8, size: 74, lift: 2.1, mount: false }); colliders.addCircle(x, z, 0.5); warn('P16 sign', x, z); }
  // ---- river side of Richcraft: paved terrace with a limestone seat wall, rubble-stone bank wall along the water's edge
  const T = [[-7.5, 441.6], [11.5, 430.6]];
  T.forEach(([x, z]) => warn('terrace', x, z));
  add('wkWalk', ribbonGeo(H, T, 3.2, 0.17, 5, 0));
  for (const s of [1, -1]) add('wkBand', ribbonGeo(H, T, 0.36, 0.19, 1.2, s * 1.42));
  { const [p, q] = [[-7.5 + 0.5 * 2.6, 441.6 + 0.865 * 2.6], [11.5 + 0.5 * 2.6, 430.6 + 0.865 * 2.6]]; // seat wall 2.6 m out
    const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz), rot = -Math.atan2(dz, dx), n = Math.ceil(L / 4);
    for (let i = 0; i < n; i++) { if (i === Math.floor(n / 2)) continue; const a = i / n, b = (i + 1) / n - 0.04 / n, x = p[0] + dx * (a + b) / 2, z = p[1] + dz * (a + b) / 2, l = L * (b - a), y = H(x, z);
      add('wkBrick', boxBrick(l, 0.5, 0.5, x, y - 0.1, z, rot)); add('wkCap', gbox(l + 0.05, 0.09, 0.62, x, y + 0.4, z, rot));
      const ux = dx / L, uz = dz / L; colliders.addPolygon([[x - ux * l / 2 - 0.3 * -uz, z - uz * l / 2 - 0.3 * ux], [x + ux * l / 2 - 0.3 * -uz, z + uz * l / 2 - 0.3 * ux], [x + ux * l / 2 + 0.3 * -uz, z + uz * l / 2 + 0.3 * ux], [x - ux * l / 2 + 0.3 * -uz, z - uz * l / 2 + 0.3 * ux]], y - 0.2, y + 0.6); }
  }
  // bank edge: first x (scanning east) where the ground falls below 3.6 m, for each z along the river frontage
  const edge = []; for (let z = 438; z <= 478; z += 2) { for (let x = -60; x < 70; x += 0.5) if (H(x, z) < 3.6) { edge.push([x, z]); break; } }
  const rr = rng(23), bg = new THREE.DodecahedronGeometry(1, 0), line = densify(edge, 0.7);
  for (const [x, z] of line) for (const [off, up, sc] of [[-0.8, 0.45, 0.38], [-0.2, 0.2, 0.44], [0.45, -0.1, 0.5]]) {
    const jx = x + off + (rr() - 0.5) * 0.4, jz = z + (rr() - 0.5) * 0.5, r = sc * (0.7 + rr() * 0.6), y = H(jx, jz);
    const g = bg.clone(); g.scale(r * 1.3, r * 0.8, r); g.rotateY(rr() * 6); g.rotateX((rr() - 0.5) * 0.4); g.translate(jx, Math.max(y, 2.4) + r * 0.55 + up * 0.4, jz);
    add(rr() < 0.4 ? 'rubbleD' : 'rubble', g);
  }
  if (edge.length) { const e = edge.map(([x, z]) => [x - 0.2, z]); for (let i = 0; i + 1 < e.length; i++) { const [ax, az] = e[i], [bx2, bz] = e[i + 1], l = Math.hypot(bx2 - ax, bz - az), mx = (ax + bx2) / 2, mz = (az + bz) / 2, ang = Math.atan2(bz - az, bx2 - ax); colliders.addPolygon([[ax - 0.4, az], [bx2 - 0.4, bz], [bx2 + 0.8, bz], [ax + 0.8, az]], H(mx, mz) - 1.5, H(mx, mz) + 0.9); } }
}

// ---------- materials ----------
function materials(ctx) {
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, ...o });
  const tex = (name, o) => new THREE.MeshStandardMaterial(pbr(name, { vertexColors: true, ...o }));
  const env = ctx.envMap; // medium/high: the sky reflects in the glass; low: plain glossy colour
  return {
    brick: tex('brick'), concrete: tex('concrete'), lime: tex('limestone', { roughness: 0.82 }), panel: tex('panel', { roughness: 0.55, metalness: 0.25 }),
    flat: std({ roughness: 0.68 }),
    glass: std(env ? { roughness: 0.07, metalness: 0.72, envMap: env, envMapIntensity: 1.35 } : { roughness: 0.25, metalness: 0.15 }),
    decal: tex('sidewalk', { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }),
    lamp: new THREE.MeshBasicMaterial({ vertexColors: true }),
    caster: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
  };
}
// every sign in one atlas texture (two columns), one mesh; both faces read correctly
function buildSigns(group) {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 1024; const g = cv.getContext('2d');
  const pos = [], uvs = [], idx = [], post = 0x1d1f22;
  const used = [0, 0];
  for (const sg of SIGNS) {
    const w = sg.w || 2.4, h = sg.h || 0.6, H = Math.round(512 * h / w), col = used[0] <= used[1] ? 0 : 1, X = col * 512, Y = used[col];
    used[col] += H + 4;
    g.fillStyle = sg.bg || '#23262b'; g.fillRect(X, Y, 512, H);
    g.fillStyle = sg.fg || '#f2f2f2'; let fs = sg.size || 64; const font = () => `bold ${fs}px Arial, Helvetica, sans-serif`; g.font = font();
    while (g.measureText(sg.text).width > 512 * 0.92 && fs > 12) { fs -= 2; g.font = font(); }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(sg.text, X + 256, Y + H / 2 + 3);
    const y = sg.y + (sg.lift ?? 1.9), c = Math.cos(sg.ang), s = Math.sin(sg.ang);
    const u0 = (X + 1) / 1024, u1 = (X + 511) / 1024, v0 = 1 - (Y + H - 1) / 1024, v1 = 1 - (Y + 1) / 1024;
    for (const side of [1, -1]) {
      const o = pos.length / 3, P = (i, j) => pos.push(sg.x + c * i * side * w / 2 + s * 0.012 * side, y + j * h / 2, sg.z - s * i * side * w / 2 + c * 0.012 * side);
      P(-1, -1); P(1, -1); P(1, 1); P(-1, 1); uvs.push(u0, v0, u1, v0, u1, v1, u0, v1); idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    if (!sg.mount) for (const k of [-1, 1]) box('flat', 0.08, (sg.lift ?? 1.9) + 0.1, 0.08, sg.x + c * k * (w / 2 - 0.1), sg.y, sg.z - s * k * (w / 2 - 0.1), sg.ang, post);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); geo.setIndex(idx);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: t })); m.name = 'east-signs'; group.add(m);
}

// ---------- build ----------
export function build(ctx) {
  const { scene, data } = ctx;
  const env = { terrain: ctx.terrain, floors: ctx.floors, colliders: ctx.colliders };
  B = {}; SIGNS.length = 0; seed = 5;
  for (const style of claims) {
    const b = data.buildings.find(x => x.style === style);
    if (!b) { console.warn('east.js: no building with style', style); continue; }
    const r = buildBuilding(b, SPECS[style], env);
    if (new URLSearchParams(location.search).has('dbg')) console.log('east', style, 'base', r.base.toFixed(2), r.doors);
  }
  buildSite(ctx);
  const group = new THREE.Group(); group.name = 'landmarks-east';
  buildSigns(group); // before the meshes: the sign posts go into 'flat'
  const mats = materials(ctx), casts = new Set(['caster', 'concrete', 'lime']);
  for (const [key, m] of Object.entries(B)) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(m.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(m.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(m.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(m.c, 3));
    g.setIndex(m.i);
    const mesh = new THREE.Mesh(g, mats[key]); mesh.name = 'east-' + key;
    mesh.castShadow = casts.has(key); mesh.receiveShadow = key !== 'lamp' && key !== 'caster';
    group.add(mesh);
  }
  B = {};
  scene.add(group);
}
