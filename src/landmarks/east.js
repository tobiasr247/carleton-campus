// A7: east/south landmarks - Nicol, Richcraft, Canal, Nideyinan (unicentre), Mackenzie, Minto CASE, P16 garage + ramp, Herzberg terrace, site walks.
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
    pf = { ax, az, L, ux, uz, nx: -uz, nz: ux, half: PS.half, yP: PS.yP ?? base, soffit: (PS.yP ?? base) - base + PS.clear };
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
    const OL = spec.openLow?.edge === e.i ? spec.openLow : null;
    if (OL) segs = segs.flatMap(([a, b, c]) => c ? [[a, b, c]] : [[a, OL.t0, false], [OL.t0, OL.t1, false, true], [OL.t1, b, false]].map(([p, q, r, l]) => [Math.max(a, p), Math.min(b, q), r, l]).filter(([p, q]) => q > p));
    for (const [ta, tb, cut, low] of segs) {
      const len = e.len * (tb - ta); if (len < 0.05) continue;
      const se = { i: e.i, p: [e.p[0] + e.dx * ta, e.p[1] + e.dz * ta], q: [e.p[0] + e.dx * tb, e.p[1] + e.dz * tb], dx: e.dx * (tb - ta), dz: e.dz * (tb - ta), len };
      const F = frame(se.p, se.q, e.n), yMin = cut ? base + pf.soffit : low ? Math.max(base, OL.y) : base, yMax = base + e.h;
      const run = { e, F, base, fh, yMin, yMax, cut };
      runs.push(run);
      for (const [lo, hi, style] of spec.layers(e, ctx2)) STYLE[style]({ ...run, lo, hi: Math.min(hi, Math.ceil(e.h / fh - 0.01)) });
      if (cut || low) continue;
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
  const { ax, az, ux, uz, nx, nz, half, yP, soffit, L } = pf;
  const P = (u, v) => [ax + ux * u + nx * v, az + uz * u + nz * v];
  const vOf = (p) => (p[0] - ax) * nx + (p[1] - az) * nz;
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
  // road + sidewalks, only a few cm above the graded terrain so wheels and feet stay on it 
  rect('decal', u0, u1, -4.2, 4.2, yP + 0.045, 0x808286);
  rect('decal', u0, u1, -half, -4.2, yP + 0.06, 0xe8e6e0); rect('decal', u0, u1, 4.2, half, yP + 0.06, 0xe8e6e0);
  for (const v of [-4.2, 4.2]) rect('flat', u0, u1, v - 0.08, v + 0.08, yP + 0.066, 0xc9c6bc);
  // side walls (concrete) and soffit
  wall('concrete', u0 + 1.15, u1, -half, yP, ceil, 0x9a978f, 1); // stops at the facade: the P16 east flight starts beside it
  wall('concrete', u0, u1, half, yP, ceil, 0x9a978f, -1);
  rect('concrete', u0, u1, -half, half, ceil - 0.02, 0xb9c0c6, true);
  // light strips on the soffit + piers along the walls
  for (let u = u0 + 2; u < u1 - 1; u += 4) for (const v of [-2.6, 2.6]) bx('lamp', 2.0, 0.08, 0.5, u, v, ceil - 0.12, 0xfff3d0);
  for (let u = u0 + 3; u < u1 - 1; u += 8) for (const sgn of [-1, 1]) bx('concrete', 0.7, ceil - yP, 0.5, u, sgn * (half - 0.25), yP, 0x8b887f);
  // colliders: two solid side blocks (outside the corridor, floor to soffit) + the mass above the opening
  const clipHalf = (sgn) => clipBy(ring, (p) => sgn * vOf(p) - half);
  const yTop = ceil + 0.5;
  const addRing = (r, lo, hi) => { if (r.length > 2) colliders.addPolygon(r, lo, hi); };
  addRing(clipHalf(1), base - 1.2, yTop);
  { // the NW block holds the P16 garage in its foot: solid all round it below the garage ceiling, solid everywhere above
    const A = clipHalf(-1), S = (p) => P16.sv(p)[0], V = (p) => P16.sv(p)[1], G = P16;
    addRing(A, G.yC + 0.05, yTop);
    addRing(clipBy(A, (p) => G.h0 - S(p)), G.yG - 1, G.yC + 0.1);
    addRing(clipBy(A, (p) => S(p) - G.h1), G.yG - 1, G.yC + 0.1);
    addRing(clipBy(clipBy(clipBy(A, (p) => V(p) - G.hv), (p) => S(p) - G.h0), (p) => G.h1 - S(p)), G.yG - 1, G.yC + 0.1);
  }
  colliders.addPolygon(ring, ceil - 0.1, base + H + 1);
  ring.passageDone = true;
  // shadow casters: the mass above the passage and the solid blocks either side of it
  caster(ring, ceil + 0.3, base + H - 0.3);
  caster(clipBy(ring, (p) => -vOf(p) - half - 0.3), base - 1, ceil + 0.4);
  caster(clipBy(ring, (p) => vOf(p) - half - 0.3), base - 1, ceil + 0.4);
}

const SIGNS = [];
// ---------- P16: OSM service road 1297487440 = garage ramp between Herzberg and Richcraft ----------
// Own frame: s along Richcraft's SW face (0 = its S corner at University Dr, + = NW, away from the river), v out of that face
// (+ = in under Richcraft, - = towards Herzberg, whose wall is at v = -13.5). All levels absolute.
const P16 = (() => {
  const O = [-36.8, 420.7], E = [-57.5, 390.8], L = Math.hypot(E[0] - O[0], E[1] - O[1]);
  const es = [(E[0] - O[0]) / L, (E[1] - O[1]) / L], ev = [-es[1], es[0]];
  return {
    L, es, ev, at: (s, v) => [O[0] + es[0] * s + ev[0] * v, O[1] + es[1] * s + ev[1] * v],
    sv: (p) => [(p[0] - O[0]) * es[0] + (p[1] - O[1]) * es[1], (p[0] - O[0]) * ev[0] + (p[1] - O[1]) * ev[1]],
    r0: -10.35, r1: -5.25,        // ramp clear width 5.1 m
    sM: 1.8, sF: 20.4, sP: 22,    // ramp mouth, ramp foot, portal
    h0: 16.6, h1: 33.2, hv: 19.8, // hall: s0..s1 under Richcraft from the face (v 0) to v = hv; the part under the plaza is sP..h1
    f0: 1.2, f1: 7.2,             // stair flights, bottom .. top
    yM: 5.6, yG: 4.3, yC: 7.2, yD: 7.7, dEnd: 38, wall: 0.35, // mouth, garage floor (lidar pit 4.4), ceiling, plaza deck
  };
})();
const rampY = (s) => { const t = Math.min(1, Math.max(0, (s - P16.sM) / (P16.sF - P16.sM))); return P16.yM + (P16.yG - P16.yM) * t; };
const svRing = (s0, s1, v0, v1) => [P16.at(s0, v0), P16.at(s1, v0), P16.at(s1, v1), P16.at(s0, v1)];

// one straight flight, two runs with a landing: solid steps, side walls with caps, rails, colliders, walk floor
const flightShape = (F) => { // u from the top; returns {L, dir, nrm, at, pitch}
  const L = Math.hypot(F.b[0] - F.a[0], F.b[1] - F.a[1]), d = [(F.b[0] - F.a[0]) / L, (F.b[1] - F.a[1]) / L], n = [-d[1], d[0]], land = F.land, run = (L - land) / 2;
  const f = (u) => u <= 0 ? 0 : u < run ? u / run / 2 : u <= run + land ? 0.5 : u < L ? 0.5 + (u - run - land) / run / 2 : 1;
  return { L, d, n, run, f, at: (u, v) => [F.a[0] + d[0] * u + n[0] * v, F.a[1] + d[1] * u + n[1] * v] };
};
function buildFlight(ctx, F, yT, yB) {
  const G = flightShape(F), { L, d, at, run, f } = G, rot = -Math.atan2(d[1], d[0]), hw = F.w / 2, ck = F.cheek, half = Math.max(1, Math.round((yT - yB) / 0.168 / 2)), rise = (yT - yB) / half / 2, tread = run / half;
  const y = (u) => yT - (yT - yB) * f(u), low = yB - 0.8;
  const solid = (u0, u1, top) => { const [x, z] = at((u0 + u1) / 2, 0); box('concrete', u1 - u0 + 0.01, top - low, F.w, x, low, z, rot, 0xd0cbc0); const e = at(u1 - 0.03, 0); box('flat', 0.05, 0.012, F.w - 0.1, e[0], top, e[1], rot, 0x8f8a7e); };
  for (let i = 0; i < half; i++) { solid(i * tread, (i + 1) * tread, yT - (i + 1) * rise); const u = run + F.land + i * tread; solid(u, u + tread, yT - (half + i + 1) * rise); }
  solid(run, run + F.land, yT - half * rise);
  for (const sg of [-1, 1]) {
    const v = sg * (hw + ck / 2), vr = sg * (hw + ck / 2);
    for (const [u0, u1] of [[0, run], [run, run + F.land], [run + F.land, L]]) { // sloped side wall: top 0.18 above the pitch line
      const p = (u, yy, w) => { const [x, z] = at(u, w); return [x, yy, z]; }, a = y(u0) + 0.18, b = y(u1) + 0.18, vi = v - sg * ck / 2, vo = v + sg * ck / 2, N = [G.n[0], 0, G.n[1]];
      quad('concrete', p(u0, low, vi), p(u1, low, vi), p(u1, b, vi), p(u0, a, vi), 0xb4b1a8, [-N[0] * sg, 0, -N[2] * sg]);
      quad('concrete', p(u0, low, vo), p(u1, low, vo), p(u1, b, vo), p(u0, a, vo), 0xb4b1a8, [N[0] * sg, 0, N[2] * sg]);
      quad('lime', p(u0, a, vi), p(u1, b, vi), p(u1, b, vo), p(u0, a, vo), 0xe2dccc, [0, 1, 0]);
      railRun(p(u0, a, vr), p(u1, b, vr), 0.92);
    }
    const yb = y(L) + 0.18, [ex, ez] = at(L, v), ang = [d[0], 0, d[1]], q0 = at(L, v - ck / 2), q1 = at(L, v + ck / 2);
    quad('concrete', [q0[0], low, q0[1]], [q1[0], low, q1[1]], [q1[0], yb, q1[1]], [q0[0], yb, q0[1]], 0xb4b1a8, ang);
    for (let k = 0; k < 6; k++) { const u0 = L * k / 6, u1 = L * (k + 1) / 6; ctx.colliders.addPolygon([at(u0, v - ck / 2), at(u1, v - ck / 2), at(u1, v + ck / 2), at(u0, v + ck / 2)], y(u1) - 1.2, y(u0) + 1.1); }
  }
  ctx.floors.push({ ring: [at(-0.05, -hw - 0.02), at(L + 0.05, -hw - 0.02), at(L + 0.05, hw + 0.02), at(-0.05, hw + 0.02)], kind: 'stairs', heightAt: (x, z) => y((x - F.a[0]) * d[0] + (z - F.a[1]) * d[1]) });
}
// black guard rail between two points that lie on the wall top: handrail, mid rails, posts every ~1.6 m
function railRun(p, q, h = 1.07) {
  const L = Math.hypot(q[0] - p[0], q[2] - p[2]); if (L < 0.2) return;
  const rot = -Math.atan2(q[2] - p[2], q[0] - p[0]), dy = q[1] - p[1], n = Math.max(1, Math.round(L / 1.6)), tilt = Math.atan2(dy, L), C = 0x1a1b1d;
  for (const [k, t] of [[1, 0.055], [0.66, 0.028], [0.33, 0.028]]) { const g = new THREE.BoxGeometry(Math.hypot(L, dy), t, t); g.rotateZ(tilt); g.rotateY(rot); g.translate((p[0] + q[0]) / 2, (p[1] + q[1]) / 2 + h * k, (p[2] + q[2]) / 2); addGeo('flat', g, C); }
  for (let i = 0; i <= n; i++) { const t = i / n; box('flat', 0.045, h, 0.045, p[0] + (q[0] - p[0]) * t, p[1] + dy * t, p[2] + (q[2] - p[2]) * t, rot, C); }
}

function buildP16(ctx) {
  const { terrain, colliders, floors } = ctx, G = P16, { r0, r1, sM, sF, sP, h0, h1, hv, yG, yC, yD, dEnd, f1, wall: W } = G;
  const p3 = (s, v, y) => { const [x, z] = G.at(s, v); return [x, y, z]; };
  const rot = -Math.atan2(G.ev[1], G.ev[0]); // box width runs along v, depth along s
  const bx = (k, wv, h, ds, s, v, y, hex) => { const [x, z] = G.at(s, v); box(k, wv, h, ds, x, y, z, rot, hex, true); };
  const flat = (k, s0, s1, v0, v1, y, hex, up = 1) => quad(k, p3(s0, v0, y), p3(s1, v0, y), p3(s1, v1, y), p3(s0, v1, y), hex, [0, up, 0]);
  const wallV = (k, s0, s1, v, y0, y1, hex, f) => quad(k, p3(s0, v, y0), p3(s1, v, y0), p3(s1, v, y1), p3(s0, v, y1), hex, [G.ev[0] * f, 0, G.ev[1] * f]); // facing +-v
  const wallS = (k, v0, v1, s, y0, y1, hex, f) => quad(k, p3(s, v0, y0), p3(s, v1, y0), p3(s, v1, y1), p3(s, v0, y1), hex, [G.es[0] * f, 0, G.es[1] * f]); // facing +-s
  const solid = (s0, s1, v0, v1, y0, y1) => colliders.addPolygon(svRing(s0, s1, v0, v1), y0, y1);
  const CON = 0xa8a59d, ASPH = 0x6f7175, YEL = 0xe2b814;
  // ---- ramp: asphalt from the kerb line of University Dr down to the garage floor
  const mouth = (s, v) => Math.max(terrain.heightAt(...G.at(s, v)) + 0.03, s >= sM ? rampY(s) + 0.03 : -9);
  for (let s = -0.75; s < sP; s += 0.75) { const e = Math.min(sP, s + 0.75); for (let v = r0; v < r1 - 0.01; v += 0.85) { const w = v + 0.85;
    quad('decal', p3(s, v, mouth(s, v)), p3(e, v, mouth(e, v)), p3(e, w, mouth(e, w)), p3(s, w, mouth(s, w)), ASPH, [0, 1, 0]); } }
  floors.push({ ring: svRing(sM, sP + 0.1, r0 - 0.05, r1 + 0.05), heightAt: (x, z) => rampY(G.sv([x, z])[0]) + 0.03, kind: 'garage' });
  for (let s = 3.2; s < sF; s += 3.4) quad('decal', p3(s, -7.86, rampY(s) + 0.045), p3(s + 1.6, -7.86, rampY(s + 1.6) + 0.045), p3(s + 1.6, -7.74, rampY(s + 1.6) + 0.045), p3(s, -7.74, rampY(s) + 0.045), YEL, [0, 1, 0]);
  bx('flat', r1 - r0, 0.02, 0.35, sF + 0.4, (r0 + r1) / 2, yG + 0.03, 0x3a3c3f); // drain grate at the foot
  // ---- retaining walls either side: beside the flights the top follows the steps, then the plaza level; rails on top
  for (const [vi, vo, f] of [[r0, r0 - W, 1], [r1, r1 + W, -1]]) {
    const vm = (vi + vo) / 2, step = 0.75;
    for (let s = G.f0; s < f1 - 0.01; s += step) { const top = G.yM + 0.25 + (yD - G.yM - 0.1) * (s + step - G.f0) / (f1 - G.f0); bx('concrete', W, top - (yG - 0.3), step + 0.005, s + step / 2, vm, yG - 0.3, CON); bx('lime', W + 0.1, 0.07, step + 0.01, s + step / 2, vm, top, 0xe2dccc); }
    bx('concrete', W, yD + 0.1 - (yG - 0.3), sP - f1, (sP + f1) / 2, vm, yG - 0.3, CON); bx('lime', W + 0.12, 0.08, sP - f1, (sP + f1) / 2, vm, yD + 0.1, 0xe2dccc);
    for (let s = f1 + 2.4; s < sP - 1; s += 3) wallV('flat', s - 0.02, s + 0.02, vi + f * 0.012, yG, yD + 0.08, 0x77746c, f); // form joints
    railRun(p3(G.f0 + 0.2, vm, G.yM + 0.5), p3(f1, vm, yD + 0.18), 0.95); railRun(p3(f1, vm, yD + 0.18), p3(sP - W / 2, vm, yD + 0.18), 1.0);
    solid(G.f0, f1, Math.min(vi, vo), Math.max(vi, vo), yG - 1, yD + 0.6); solid(f1, sP, Math.min(vi, vo), Math.max(vi, vo), yG - 1, yD + 1.2);
  }
  // ---- portal: lintel, plain sign, height bar, rail over it
  bx('concrete', r1 - r0 + 2 * W, yD + 0.1 - yC, W, sP - W / 2, (r0 + r1) / 2, yC, 0xb4b1a8); bx('lime', r1 - r0 + 2 * W + 0.1, 0.08, W + 0.12, sP - W / 2, (r0 + r1) / 2, yD + 0.1, 0xe2dccc);
  railRun(p3(sP - W / 2, r0 - W / 2, yD + 0.18), p3(sP - W / 2, r1 + W / 2, yD + 0.18), 1.0); solid(sP - W, sP, r0 - W, r1 + W, yC + 0.05, yD + 1.2);
  { const out = [-G.es[0], -G.es[1]], ang = Math.atan2(out[0], out[1]), sg = (s, v, y, w, h, text, o = {}) => { const [x, z] = G.at(s, v); SIGNS.push({ x, z, y: 0, lift: y, w, h, ang: o.ang ?? ang, text, bg: o.bg || '#0c4a8a', fg: o.fg || '#ffffff', size: o.size || 78, mount: !o.post }); return [x, z]; };
    sg(sP - W - 0.05, (r0 + r1) / 2, yD + 0.52, 4.2, 0.78, 'P16 Parking');
    const bar = yG + 0.03 + 2.5; // clear height under the bar 2.5 m
    for (const v of [r0 + 0.12, r1 - 0.12]) bx('flat', 0.12, yC + 0.2 - bar, 0.12, sF - 0.2, v, bar, 0xd9b11a);
    for (let v = r0, i = 0; v < r1 - 0.01; v += 0.51, i++) bx('flat', 0.51, 0.18, 0.12, sF - 0.2, v + 0.255, bar, i % 2 ? 0x1b1b1b : YEL);
    sg(sF - 0.28, (r0 + r1) / 2, bar + 0.38, 1.9, 0.32, 'MAX HEIGHT 2.4 m', { bg: '#e2b814', fg: '#161616', size: 60 });
    sg(1.57, (r1 + W - 3.03) / 2, G.yM + 0.42, 1.5, 0.48, 'P16 Parking'); // roadside: on the front of the brick bed, right of the mouth
    sg(h1 - 0.06, (r0 + 0) / 2, yG + 2.0, 2.4, 0.65, 'P16', { size: 110 }); sg(h1 - 0.06, 14, yG + 2.35, 2.4, 0.5, 'EXIT', { ang, bg: '#1d7a3a' });
  }
  // ---- plaza deck over the garage and the two walkways beside the ramp
  bx('concrete', 13.4, yD - yC, dEnd - sP, (dEnd + sP) / 2, -6.7, yC, 0xb9b6ae); // slab: its underside is the garage ceiling
  const walk = (s0, s1, v0, v1) => flat('decal', s0, s1, v0, v1, yD + 0.01, 0xf2f0ea);
  walk(sP, dEnd, -13.4, 0); walk(f1, sP, -13.4, r0 - W); walk(f1, sP, r1 + W, 0);
  flat('decal', 23.2, 35.6, -10.2, -3.4, yD + 0.02, 0xe6d8bc); // flagstone court (photo: RichcraftHall_Carleton_2019)
  for (const [a, b, c, d] of [[23.2, 35.6, -10.4, -10], [23.2, 35.6, -3.6, -3.2], [23, 23.4, -10.4, -3.2], [35.4, 35.8, -10.4, -3.2]]) flat('decal', a, b, c, d, yD + 0.03, 0xb06a5c);
  for (const k of DECKS) if (k.kind === 'p16') floors.push({ ring: k.ring, heightAt: () => k.y, kind: 'plaza' });
  // ---- the two flights
  for (const F of FLIGHTS.slice(0, 2)) { const g = flightShape(F), [x, z] = g.at(g.L + 0.15, 0); buildFlight(ctx, F, yD, terrain.heightAt(x, z)); }
  // stepped brick beds between the east flight and the ramp wall
  for (let i = 0; i < 3; i++) { const s0 = 1.6 + i * 1.86, top = G.yM + 0.75 + i * 0.72, v0 = r1 + W + 0.02, v1 = -3.03; bx('brick', v1 - v0, top - G.yM + 0.6, 1.86, s0 + 0.93, (v0 + v1) / 2, G.yM - 0.6, 0x6e5a54); bx('lime', v1 - v0 + 0.04, 0.09, 0.3, s0 + 0.15, (v0 + v1) / 2, top, 0xe2dccc); bx('flat', v1 - v0 - 0.1, 0.04, 1.5, s0 + 1.05, (v0 + v1) / 2, top, 0x4a382c);
    for (const [ds, dv] of [[0.7, 0.5], [1.4, 1.25]]) { const [x, z] = G.at(s0 + ds, v0 + dv), g = new THREE.IcosahedronGeometry(0.42, 1); g.scale(1.1, 0.8, 1.1); g.translate(x, top + 0.22, z); addGeo('flat', g, i % 2 ? 0x7b8541 : 0x58763a); } }
  solid(1.6, f1, r1 + W, -3.0, yG, yD + 0.5);
  // ---- hall: under the plaza (sP..h1, v r0..0) and in under Richcraft (h0..h1, v 0..hv)
  const fy = yG + 0.03, WAL = 0xb3b0a8;
  flat('decal', sP - 0.02, h1, r0, 0, fy, 0x8d8c88); flat('decal', h0, h1, 0, hv, fy, 0x8d8c88);
  flat('concrete', h0, h1, 0, hv, yC, 0xb9c0c6, -1);
  wallV('concrete', sP - W, h1, r0, yG - 0.2, yC, WAL, 1); wallS('concrete', r0, hv, h1, yG - 0.2, yC, WAL, -1); wallV('concrete', h0, h1, hv, yG - 0.2, yC, WAL, -1);
  wallS('concrete', 0, hv, h0, yG - 0.2, yC, WAL, 1); wallS('concrete', r1, 0, sP, yG - 0.2, yC, WAL, 1); wallV('concrete', h0, sP, 0, yG - 0.2, yC, WAL, 1);
  solid(sP - 0.1, h1 + 0.4, r0 - 0.5, r0, yG - 1, yD - 0.15); solid(h1, h1 + 0.4, r0 - 0.5, 0.4, yG - 1, yD - 0.15); solid(h0 - 0.4, sP, -0.4, 0, yG - 1, yD - 0.15); solid(sP - W, sP, r1, 0, yG - 1, yD - 0.15);
  solid(sP - W, h1, r0, 0, yC + 0.05, yD - 0.15); // ceiling (keeps the chase camera inside)
  floors.push({ ring: svRing(sP, h1 + 0.05, r0 - 0.05, 0.02), heightAt: () => fy, kind: 'garage' }, { ring: svRing(h0 - 0.05, h1 + 0.05, 0, hv + 0.05), heightAt: () => fy, kind: 'garage' });
  // columns + beams on the bay lines, painted bays both sides of the aisle, lights
  const BAY = 2.7, V0 = 0.9, nb = Math.floor((hv - V0) / BAY), rows = [[21.7, h0, -1], [28.1, h1, 1]];
  for (const [sa, sb, dir] of rows) {
    for (let i = 0; i <= nb; i++) { const v = V0 + i * BAY; flat('flat', Math.min(sa, sb), Math.max(sa, sb), v - 0.05, v + 0.05, fy + 0.012, 0xe9e6da); if (i % 3 === 0) { bx('concrete', 0.5, yC - yG, 0.5, sa + dir * 0.6, v, yG, 0xc2bfb6); const [x, z] = G.at(sa + dir * 0.6, v); colliders.addCircle(x, z, 0.36, yG - 1, yC); for (const q of [0.7, 1.1]) bx('flat', 0.52, 0.2, 0.52, sa + dir * 0.6, v, yG + q, q < 1 ? YEL : 0x1b1b1b); } }
    bx('concrete', hv - 0.1, 0.35, 0.45, sa + dir * 0.6, hv / 2, yC - 0.35, 0xc2bfb6);
  }
  for (let v = -8; v < hv - 1; v += 4.4) for (const s of v < 0 ? [24.6, 30.2] : [19.4, 24.9, 30.6]) bx('lamp', 2.2, 0.07, 0.35, s, v, yC - 0.1, 0xfff3d0);
  // aisle arrows
  for (const v of [2.5, 10, 16]) { flat('flat', 24.2, 24.34, v, v + 1.6, fy + 0.014, YEL); flat('flat', 24.07, 24.47, v + 1.6, v + 1.8, fy + 0.014, YEL); }
  // parked cars, nose to the wall
  for (const [row, i, col] of [[0, 1, 0x2d3f5e], [0, 2, 0xb9bdc0], [0, 5, 0x7a2a2a], [1, 0, 0x1c1d1f], [1, 3, 0xb9bdc0], [1, 4, 0x2d3f5e], [1, 6, 0x7a2a2a]]) {
    if (i >= nb) continue;
    const dir = rows[row][2], v = V0 + (i + 0.5) * BAY, s = rows[row][1] - dir * 2.55, c4 = (dv, ds, y) => p3(s + dir * ds, v + dv, y), y0 = fy + 0.8, y1 = fy + 1.36;
    bx('flat', 1.8, 0.5, 4.3, s, v, fy + 0.3, col);
    const lo = [[-0.86, -1.35], [0.86, -1.35], [0.86, 1.05], [-0.86, 1.05]], hi = [[-0.7, -0.95], [0.7, -0.95], [0.7, 0.45], [-0.7, 0.45]];
    for (let q = 0; q < 4; q++) { const a = lo[q], b = lo[(q + 1) % 4], c = hi[(q + 1) % 4], d = hi[q], mv = (a[0] + b[0]) / 2, ms = (a[1] + b[1]) / 2 * dir, l = Math.hypot(mv, ms); quad('glass', c4(...a, y0), c4(...b, y0), c4(...c, y1), c4(...d, y1), 0x55646e, [(G.ev[0] * mv + G.es[0] * ms) / l, 0, (G.ev[1] * mv + G.es[1] * ms) / l]); }
    quad('flat', ...hi.map(([a, b]) => c4(a, b, y1)), col, [0, 1, 0]);
    for (const dv of [-0.82, 0.82]) for (const ds of [-1.4, 1.4]) { const g = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 10); g.rotateZ(Math.PI / 2); g.rotateY(rot); g.translate(...p3(s + ds, v + dv, fy + 0.32)); addGeo('flat', g, 0x141517); }
    solid(s - 2.2, s + 2.2, v - 0.95, v + 0.95, yG - 0.5, yG + 1.4);
  }
}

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
    passage: { a: [-34, 425], b: [2, 399], half: 6.5, clear: 4.2, get yP() { return PASS.yP; } }, // OSM building_passage (University Dr)
    // edge 2 (SW face): no wall below the garage ceiling where the P16 hall runs in under it (t from the NW corner)
    openLow: { edge: 2, get t0() { return 1 - P16.h1 / P16.L; }, get t1() { return 1 - P16.h0 / P16.L; }, get y() { return P16.yC; } },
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

// ---------- levels: Richcraft passage, P16 pit + plaza, Herzberg shelf over the Steacie yard ----------
const PASS = { yP: undefined, base: undefined };
// OSM ways whose whole surface is built here (ramp, both flights, their upper footways, shelf walk + yard walk)
const MY_WAYS = new Set([1297487440, 1408895450, 1408895451, 1408895452, 1408895453, 529478049]);
// Shelf edge = OSM way 529478049 on the lidar's 12 m edge. Terrace deck: `in` m behind .. `out` m beyond that line, held by a wall.
const SHELF = { y: 11.95, yard: 7.95, out: 1.7, in: 3.1, line: [[-102.2, 367.6], [-100.3, 370.7], [-90, 387.2], [-79.8, 400.3], [-74.95, 406.55]] };
const shelfAt = (() => { // frame of the last leg: t along it from (-79.8,400.3), o outwards (NE, over the yard)
  const [a, b] = SHELF.line.slice(3), L = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  return (t, o) => [a[0] + d[0] * t + d[1] * o, a[1] + d[1] * t - d[0] * o];
})();
const FLIGHTS = [ // a = top, b = bottom
  { a: P16.at(P16.f1, -12.1), b: P16.at(P16.f0, -12.1), w: 2.2, cheek: 0.2, land: 1.5, yT: P16.yD, yB: 5.7 },
  { a: P16.at(P16.f1, -1.6), b: P16.at(P16.f0, -1.6), w: 2.4, cheek: 0.2, land: 1.5, yT: P16.yD, yB: 5.65 },
];
// Level footbridge = way 529478049 from the terrace to the 2nd-floor door in the Steacie-Richcraft link (lidar DSM 11.9-12.4; no stairs: user)
const LINK = (() => {
  const b = [-49.3, 379.7], q = [-78.2, 402.4], l = Math.hypot(b[0] - q[0], b[1] - q[1]), d = [(b[0] - q[0]) / l, (b[1] - q[1]) / l], a = [q[0] + d[0] * SHELF.out, q[1] + d[1] * SHELF.out]; // a: on the terrace edge
  return { t: 2.64, hw: 2.3, L: l - SHELF.out, d, y: SHELF.y, th: 0.45, at: (u, v) => [a[0] + d[0] * u - d[1] * v, a[1] + d[1] * u + d[0] * v] }; // v > 0 = Herzberg/plaza side
})();
const linkRing = (u0, u1, v0, v1) => [LINK.at(u0, v0), LINK.at(u1, v0), LINK.at(u1, v1), LINK.at(u0, v1)];
const DECKS = [
  { kind: 'p16', y: P16.yD, ring: svRing(P16.sP - P16.wall, P16.dEnd, -13.4, 0.05) },
  { kind: 'p16', y: P16.yD, ring: svRing(P16.f1, P16.sP, -13.4, P16.r0 - 0.05) },
  { kind: 'p16', y: P16.yD, ring: svRing(P16.f1, P16.sP, P16.r1 + 0.05, 0.05) },
];
const strip = (pts, o0, o1) => [...offsetLine(pts, -o0), ...offsetLine(pts, -o1).reverse()]; // o > 0 = towards the yard
let shelfRing = null;
const topAt = (T) => (x, z) => { let y = T.heightAt(x, z); for (const d of DECKS) if (d.y > y && pointIn(d.ring, x, z)) y = d.y; return y; };

// Lower-only: push grid nodes down until the ground is at or below yFn everywhere inside the ring. Each excess is shared over the
// 4 nodes of its cell by weight (nodes outside the ring move least), so the cut stays as narrow as a 2 m grid allows.
function sink(T, ring, yFn, step = 0.5, lim = -99) { // lim: no node goes below this
  const b = T.bounds, c = T.cell, xs = ring.map(p => p[0]), zs = ring.map(p => p[1]), pts = [];
  for (let x = Math.min(...xs); x <= Math.max(...xs) + step; x += step) for (let z = Math.min(...zs); z <= Math.max(...zs) + step; z += step) if (pointIn(ring, x, z)) pts.push([x, z, yFn(x, z)]);
  for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length], n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step); for (let k = 0; k < n; k++) { const x = p[0] + (q[0] - p[0]) * k / n, z = p[1] + (q[1] - p[1]) * k / n; pts.push([x, z, yFn(x, z)]); } }
  const inR = new Map(), isIn = (x, z) => { const k = x * 4096 + z; if (!inR.has(k)) inR.set(k, pointIn(ring, x, z)); return inR.get(k); };
  for (let it = 0; it < 60; it++) {
    let worst = 0;
    for (const [x, z, y] of pts) {
      const j = Math.floor((x - b.x0) / c), i = Math.floor((z - b.z0) / c), u = (x - b.x0) / c - j, v = (z - b.z0) / c - i;
      const X0 = b.x0 + j * c, Z0 = b.z0 + i * c, C4 = [[X0, Z0], [X0 + c, Z0], [X0, Z0 + c], [X0 + c, Z0 + c]], h4 = C4.map(p => T.heightAt(p[0], p[1]));
      // heightAt is bilinear but the drawn mesh splits the cell along either diagonal: take whichever is highest here
      const W3 = [[(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v], u > v ? [1 - u, u - v, 0, v] : [1 - v, 0, v - u, u], u + v < 1 ? [1 - u - v, u, v, 0] : [0, 1 - v, 1 - u, u + v - 1]];
      let w4 = null, e = 0.01; for (const w of W3) { const d = w[0] * h4[0] + w[1] * h4[1] + w[2] * h4[2] + w[3] * h4[3] - y; if (d > e) { e = d; w4 = w; } }
      if (!w4) continue; worst = Math.max(worst, e);
      const N = C4.map((p, k) => [p[0], p[1], w4[k], isIn(p[0], p[1]) ? 1 : 0.3]);
      const sum = N.reduce((a, n) => a + n[2] * n[2] * n[3], 0);
      for (const [X, Z, w, k] of N) { const dy = e * w * k / sum; if (dy > 0.001) { const h = Math.max(lim, T.heightAt(X, Z) - dy); T.lowerBelow(X, Z, X, Z, 0, h, h, 0.01); } }
    }
    if (worst < 0.02) break;
  }
}
function shapeGround(ctx) { // idempotent: run in prepare and again after ground.js has graded the other paths
  const T = ctx.terrain, G = P16, S = SHELF;
  // P16: mouth apron level with the road side, plaza base under the decks, then the cuts
  T.flatten(svRing(-0.6, 3.6, -11.2, -4.4), G.yM);
  T.flatten(svRing(G.f1 + 0.4, G.dEnd, -13.4, 0.5), G.yD - 0.15);
  for (const d of DECKS) if (d.kind === 'p16') sink(T, d.ring, () => d.y - 0.12);
  sink(T, svRing(G.sM, G.sP, G.r0, G.r1), (x, z) => { const s = G.sv([x, z])[0]; return rampY(s) - Math.min(0.3, (s - G.sM) * 0.1); });
  sink(T, svRing(G.sP - 0.3, G.h1 + 0.1, G.r0, 0.2), () => G.yG - 0.3); sink(T, svRing(G.h0, G.h1, 0, G.hv), () => G.yG - 0.3);
  // shelf: level behind the wall, yard level right up to its foot
  T.flatten(strip(S.line, -7, 1), S.y - 0.07);
  T.carveLine([[-112.5, 372.8], [-108, 373.6], [-105.6, 373.4]], 4, 11.6, S.y - 0.07, 3); // the walk from Herzberg's NE path rises onto it
  const foot = [...S.line.slice(0, 4), shelfAt(8.4, 0)], yardIn = strip(foot, -0.6, 8), bb = T.bounds;
  for (let x = bb.x0 + Math.floor((-112 - bb.x0) / 2) * 2; x < -62; x += 2) for (let z = bb.z0 + Math.floor((355 - bb.z0) / 2) * 2; z < 412; z += 2) if (pointIn(yardIn, x, z)) T.lowerBelow(x, z, x, z, 0, S.yard, S.yard, 0.01); // yard level up to 2.3 m in behind the wall, hidden by the deck
  sink(T, strip(foot, S.out, 8), () => S.yard + 0.05, 0.5, S.yard - 0.1);
  sink(T, shelfRing, () => S.y - 0.07);
  for (const F of FLIGHTS) { const g = flightShape(F); sink(T, [g.at(0, -F.w / 2 - F.cheek), g.at(g.L, -F.w / 2 - F.cheek), g.at(g.L, F.w / 2 + F.cheek), g.at(0, F.w / 2 + F.cheek)], (x, z) => { const u = (x - F.a[0]) * g.d[0] + (z - F.a[1]) * g.d[1]; return F.yT - (F.yT - F.yB) * g.f(u) - Math.min(0.35, Math.max(0, g.L - u) * 0.25); }); }
}
export function prepare(ctx) {
  const { terrain, data } = ctx;
  const a = [-34, 425], b = [2, 399], half = 6.5, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, nx = -uz, nz = ux;
  const P = (u, v) => [a[0] + ux * u + nx * v, a[1] + uz * u + nz * v];
  let sum = 0; for (let k = 0; k <= 8; k++) { const [x, z] = P(L * k / 8, 0); sum += terrain.heightAt(x, z); }
  PASS.yP = sum / 9;
  terrain.flatten([P(-1, -half - 1), P(L + 1, -half - 1), P(L + 1, half + 1), P(-1, half + 1)], PASS.yP);
  PASS.base = terrain.minUnder(data.buildings.find(q => q.style === 'richcraft').outer); // before the garage is dug under it
  shelfRing = strip(SHELF.line, -SHELF.in, SHELF.out);
  if (!DECKS.some(d => d.kind === 'shelf')) DECKS.push({ kind: 'shelf', y: SHELF.y, ring: shelfRing });
  for (const id of [282082552, 529478049]) { const r = data.roads.find(w => w.id === id); if (r) terrain.gradeRoad(id === 529478049 ? r.pts.slice(0, 3) : r.pts.slice(0, 4), 3.5, 3); }
  shapeGround(ctx);
  ctx.levelPins?.push({ ring: svRing(P16.f1, P16.dEnd, -13.4, 0), y: P16.yD - 0.15 }, { ring: strip(SHELF.line, -7, 1), y: SHELF.y - 0.07 });
  for (const id of [...MY_WAYS, 282082552]) ctx.ownWays?.add(id);
  for (const r of data.roads) if (MY_WAYS.has(r.id)) r.campusTunnel = true; // hidden from ground.js + structures.js until build() below puts it back
  if (data.points.entrance) data.points.entrance = data.points.entrance.filter(e => Math.hypot(e[0] + 76.46, e[1] - 402.77) > 1 && Math.hypot(e[0] + 49.31, e[1] - 379.74) > 1); // both built below: in the shelf wall, and at the end of the footbridge
  // street furniture and trees that stood on the old bank / in the pit
  const solidRings = [shelfRing, linkRing(0, LINK.L, -LINK.hw - 0.6, LINK.hw + 0.6), ...DECKS.map(d => d.ring), svRing(-1, P16.sP, P16.r0 - 0.5, P16.r1 + 0.5), strip([...SHELF.line.slice(0, 4), shelfAt(8.4, 0)], 1, 3), ...FLIGHTS.map(F => { const g = flightShape(F); return [g.at(-1, -F.w / 2 - 1), g.at(g.L + 2, -F.w / 2 - 1), g.at(g.L + 2, F.w / 2 + 1), g.at(-1, F.w / 2 + 1)]; })];
  const clash = (x, z) => solidRings.some(r => pointIn(r, x, z));
  if (ctx.canopy?.trees) ctx.canopy.trees = ctx.canopy.trees.filter(t => !clash(t[0], t[1]));
  if (data.trees) data.trees = data.trees.filter(t => !clash(t[0], t[1]));
  for (const k of ['bench', 'bin', 'bike', 'lamp']) for (const q of data.points[k] || []) {
    if (!clash(q[0], q[1])) continue;
    if (pointIn(DECKS[0].ring, q[0], q[1])) { [q[0], q[1]] = [-72.5, 389]; continue; } // bike rack of the plaza: beside Steacie's wall instead
    let best = null; for (let i = 0; i + 1 < 4; i++) { const [p0, p1] = [SHELF.line[i], SHELF.line[i + 1]], dx = p1[0] - p0[0], dz = p1[1] - p0[1], l = Math.hypot(dx, dz), t = Math.max(0, Math.min(1, ((q[0] - p0[0]) * dx + (q[1] - p0[1]) * dz) / l / l)), px = p0[0] + dx * t, pz = p0[1] + dz * t, dd = Math.hypot(q[0] - px, q[1] - pz); if (!best || dd < best.dd) best = { dd, px, pz, n: [dz / l, -dx / l], o: (q[0] - px) * dz / l - (q[1] - pz) * dx / l }; }
    const o = best.o > 1.3 ? 4.2 : -4.3; q[0] = best.px + best.n[0] * o; q[1] = best.pz + best.n[1] * o;
  }
}
export const afterPrepare = shapeGround;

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
    if (i) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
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
function buildLink(ctx, H) {
  const { colliders, floors } = ctx, K = LINK, { hw, L, y, th } = K, rot = -Math.atan2(K.d[1], K.d[0]), CON = 0xb4b1a8;
  const bx = (k, l, h, w, u, v, y0, hex) => { const [x, z] = K.at(u, v); box(k, l, h, w, x, y0, z, rot, hex, true); };
  const top = (k, u0, u1, v0, v1, yy, hex) => quad(k, ...linkRing(u0, u1, v0, v1).map(([x, z]) => [x, yy, z]), hex, [0, 1, 0]);
  const E = L + 0.15;
  bx('concrete', E + 0.3, th - 0.02, hw * 2 - 0.3, (E - 0.3) / 2, 0, y - th, 0xb9b6ae); // slab
  top('decal', -0.4, E, -hw, hw, y + 0.014, 0xf2f0ea);
  for (const s of [-1, 1]) {
    top('decal', -0.2, E, s * (hw - 0.62) - 0.2, s * (hw - 0.62) + 0.2, y + 0.024, 0xb06a5c);
    bx('concrete', E, 0.85, 0.2, E / 2, s * (hw - 0.1), y - 0.75, 0xc4c1b9); bx('lime', E, 0.07, 0.3, E / 2, s * (hw - 0.1), y + 0.1, 0xe2dccc); // fascia + kerb
    for (let u = 0.1; u < E - 0.4; u += 7) { const e = Math.min(E - 0.35, u + 7), p = K.at(u, s * (hw - 0.1)), q = K.at(e, s * (hw - 0.1)); railRun([p[0], y + 0.17, p[1]], [q[0], y + 0.17, q[1]], 0.98); }
    colliders.addPolygon(linkRing(0, E, s * (hw - 0.22), s * (hw + 0.02)), y - 0.75, y + 1.2);
  }
  colliders.addPolygon(linkRing(0.3, E, -hw, hw), y - th, y - 0.15);
  for (const u of [8.5, 16, 23.5, 31]) { // pier pairs under a cross beam
    bx('concrete', 0.6, 0.45, hw * 2 - 0.5, u, 0, y - th - 0.45, CON);
    for (const v of [-1.55, 1.55]) { const [x, z] = K.at(u, v), g = H(x, z); bx('concrete', 0.5, y - th - 0.4 - g + 0.4, 0.5, u, v, g - 0.4, CON); colliders.addCircle(x, z, 0.36, g - 1, y - th); }
  }
  floors.push({ ring: linkRing(-0.5, E + 0.3, -hw, hw), heightAt: () => y, kind: 'bridge' });
  // 2nd-floor entrance in the link between Steacie and Richcraft (Richcraft's edge 0): dark frame, glazed doors, side lights, canopy
  const r = [[-51.4, 375.8], [-46.4, 383]], l = Math.hypot(5, 7.2), F = frame(r[0], r[1], [-7.2 / l, 5 / l]), c = l / 2, w = 2.5;
  proud('flat', F, c - w, c + w, y - 0.1, y + 3.25, -0.05, 0.16, 0x34383d);
  for (const [a, b] of [[-2.38, -1.12], [-1.02, -0.04], [0.04, 1.02], [1.12, 2.38]]) { face('glass', F, c + a, c + b, y + 0.12, y + 2.4, 0.175, 0xa6c4cc); face('glass', F, c + a, c + b, y + 2.5, y + 3.12, 0.175, 0xa6c4cc); }
  for (const u of [-0.14, 0.14]) proud('panel', F, c + u - 0.025, c + u + 0.025, y + 0.85, y + 1.45, 0.17, 0.23, 0xe0e4e6);
  proud('flat', F, c - w - 0.1, c + w + 0.1, y + 3.25, y + 3.42, -0.05, 1.5, 0x3f464d);
}
function buildSite(ctx) {
  const { terrain, colliders, floors } = ctx, H = topAt(terrain); // decks count as ground
  const rings = ctx.data.buildings.filter(b => ['Steacie Building', 'Herzberg Laboratories', 'Richcraft Hall'].includes(b.name)).map(b => b.outer);
  const free = (x, z) => !rings.some(r => pointIn(r, x, z));
  const add = (key, g) => addGeo(SITE[key][0], g, SITE[key][1]);
  const warn = (what, x, z) => { if (!free(x, z)) console.warn('east.js site: ' + what + ' inside a building at', x.toFixed(1), z.toFixed(1)); };
  // ---- paving under the footbridge
  add('wkWalk', ribbonGeo(H, [LINK.at(12, 0.4), LINK.at(LINK.L - 0.3, 0.4)], 5, 0.07, 5, 0));
  // way 1408895452: plaza corner to the lower Herzberg door
  const door = shelfAt(4, SHELF.out + 0.35);
  add('wkWalk', ribbonGeo((x, z) => Math.min(H(x, z), SHELF.yard + 0.05), [shelfAt(4, SHELF.out + 0.3), shelfAt(4.6, 4.2), [-71, 400.6], [-66.5, 398.6]], 2.5, 0.065, 5, 0));
  // ---- upper walks on the shelf (~12 m): the terrace along its edge, and the ends of 282082552 / 529478049 that lead to it
  const S = SHELF, yS = S.y, deckH = () => yS;
  add('wkWalk', ribbonGeo(H, [[-116.4, 372], [-106.2, 374], [-101.2, 371.2]], 2.5, 0.07, 5, 0));
  add('wkWalk', ribbonGeo(H, [[-91.2, 411.4], [-78.6, 402.7]], 3.6, 0.075, 5, 0));
  { const line = densify(S.line.slice(0, 4).concat([shelfAt(8.3, 0)]), 2.2), off = (o) => offsetLine(line, -o), mid = off((S.out - S.in) / 2);
    add('wkWalk', ribbonGeo(deckH, mid, S.out + S.in, 0.012, 5, 0));
    for (const o of [S.out - 0.45, -S.in + 0.25]) add('wkBand', ribbonGeo(deckH, off(o), 0.42, 0.022, 1.2, 0));
    floors.push({ ring: shelfRing, heightAt: deckH, kind: 'plaza' });
    // retaining wall + cap + rail along the edge, open at the stair head; short return into the bank at the NW end
    const wallSeg = (p, q, rail = true, y0 = S.yard - 0.6) => { const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz), rot = -Math.atan2(dz, dx), mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2, nx = -dz / L * 0.18, nz = dx / L * 0.18;
      const top = rail ? yS + 0.12 : yS - 0.02;
      add('stairWall', gbox(L + 0.06, top - y0, 0.36, mx, y0, mz, rot));
      if (rail) { add('wkCap', gbox(L + 0.06, 0.09, 0.48, mx, top, mz, rot)); railRun([p[0], top + 0.09, p[1]], [q[0], top + 0.09, q[1]], 0.98); }
      colliders.addPolygon([[p[0] + nx, p[1] + nz], [q[0] + nx, q[1] + nz], [q[0] - nx, q[1] - nz], [p[0] - nx, p[1] - nz]], y0 - 0.5, rail ? yS + 1.2 : yS - 0.1); };
    const o = S.out + 0.16, hw = LINK.hw + 0.02, edge = [...offsetLine(S.line, -o).slice(0, 4)].map(p => p.slice());
    edge[3] = shelfAt(LINK.t - hw, o);
    for (let i = 0; i < 3; i++) { const n = Math.max(1, Math.round(Math.hypot(edge[i + 1][0] - edge[i][0], edge[i + 1][1] - edge[i][1]) / 4)); for (let k = 0; k < n; k++) { const P = (t) => [edge[i][0] + (edge[i + 1][0] - edge[i][0]) * t, edge[i][1] + (edge[i + 1][1] - edge[i][1]) * t]; wallSeg(P(k / n), P((k + 1) / n)); if (k) { const [x, z] = P(k / n); add('wkBollard', gbox(0.03, 3.9, 0.37, x, S.yard - 0.1, z, -Math.atan2(edge[i + 1][1] - edge[i][1], edge[i + 1][0] - edge[i][0]))); } } }
    wallSeg(edge[0], offsetLine(S.line, 1.4)[0]);
    wallSeg(shelfAt(LINK.t - hw, o), shelfAt(LINK.t + hw, o), false); wallSeg(shelfAt(LINK.t + hw, o), shelfAt(8.45, o)); // under the bridge, then on to Herzberg's wall, with the lower-level door of OSM entrance (-76.5,402.8) in it
    const y = H(...door), r = -Math.atan2(S.line[4][1] - S.line[3][1], S.line[4][0] - S.line[3][0]), [dx, dz] = shelfAt(4, o + 0.2);
    box('flat', 2.3, 2.5, 0.08, dx, y, dz, r, 0x34383d); const fr = shelfAt(4, o + 0.26);
    for (const k of [-0.54, 0.54]) { const [gx, gz] = shelfAt(4 + k, o + 0.25); box('glass', 0.95, 2.15, 0.05, gx, y + 0.14, gz, r, 0xa6c4cc); }
    box('flat', 3, 0.14, 1.5, ...((q) => [q[0], y + 2.72, q[1]])(shelfAt(4, o + 0.85)), r, 0x3f464d, true);
  }
  buildLink(ctx, H);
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
  { const p = P16.at(20.6, -3.05), q = P16.at(8.4, -3.05); planter(p, q, [-P16.ev[0], -P16.ev[1]], 1.3); } // between the east walkway and the ramp wall
  // ---- boulders on the lawn
  const bgeo = new THREE.DodecahedronGeometry(1, 0);
  for (const [x, z, r] of [[-76.5, 390.2, 0.8], [-74.6, 391.2, 0.5], [-76.4, 393.6, 0.6]]) {
    const g = bgeo.clone(); g.scale(r * 1.2, r * 0.75, r); g.rotateY(x); g.translate(x, H(x, z) + r * 0.3, z); add(r > 0.65 ? 'boulder' : 'boulderD', g); colliders.addCircle(x, z, r * 0.9); warn('boulder', x, z);
  }
  // ---- plain red name signs on posts (no logo)
  const red = { bg: '#b3262e', fg: '#ffffff', w: 2.1, h: 0.55, size: 56, lift: 1.55, mount: false };
  const sign = (x, z, d, text) => { SIGNS.push({ ...red, x, z, y: H(x, z), ang: Math.atan2(d[0], d[1]), text, ex: 0.9 }); colliders.addCircle(x, z, 0.5); warn('sign ' + text, x, z); };
  sign(-69.6, 390.8, [-0.55, 0.83], 'Richcraft Hall');
  sign(-66.3, 389, [-0.45, 0.89], 'Steacie Building');
  sign(-86.2, 401.6, [-0.9, 0.44], 'Herzberg Laboratories');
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
  for (const r of data.roads) if (MY_WAYS.has(r.id)) r.campusTunnel = false; // ground.js has built: trees, props and the map may see them again
  for (const style of claims) {
    const b = data.buildings.find(x => x.style === style);
    if (!b) { console.warn('east.js: no building with style', style); continue; }
    const r = buildBuilding(b, SPECS[style], style === 'richcraft' ? { ...env, terrain: { ...ctx.terrain, heightAt: topAt(ctx.terrain), minUnder: () => PASS.base } } : env);
    if (new URLSearchParams(location.search).has('dbg')) console.log('east', style, 'base', r.base.toFixed(2), r.doors);
  }
  buildP16(ctx);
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
