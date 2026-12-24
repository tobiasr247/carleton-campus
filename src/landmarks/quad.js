// Main quad, library corners, Azrieli stairs + plaza, Herzberg stairs (round 9, agent S). Used by core.js.
// Everything is laid out in the quad's own frame: u = long axis (library -> Tory), v = short axis (Dunton -> Paterson), metres,
// origin (-270.2, 400.9) = the west corner of the OSM rim walk. Levels come from the 1 m lidar, OSM step counts and the user:
// one raised rim (20.9) all round, lawn inside (19.9-20.5), yards outside (17 Dunton, 15.8 Paterson, 17.6 -> 13.9 Herzberg side).
import { pip } from '../geom.js';

const RIM = 20.9, OX = -270.2, OZ = 400.9, A = Math.atan2(-0.5659, 0.8245), CA = Math.cos(A), SA = Math.sin(A);
const W = (u, v) => [OX + u * CA - v * SA, OZ + u * SA + v * CA];
const UV = (x, z) => [(x - OX) * CA + (z - OZ) * SA, -(x - OX) * SA + (z - OZ) * CA];
const ring = (u0, u1, v0, v1) => [W(u0, v0), W(u1, v0), W(u1, v1), W(u0, v1)];
const LIB_FLOOR = RIM + 0.48;  // three steps (OSM 282079591) above the rim
export const LIBRARY_FLOOR = LIB_FLOOR, DUNTON_DOOR = 19.9;

// flat raised slabs [u0, u1, v0, v1, y, paving]
const FLATS = [
  [-2.5, 2.4, -1.9, 57, RIM, 'brickPaver'], [-2.5, 1.6, -3.7, -1.9, RIM, 'brickPaver'],          // library side
  [-3, 88.6, 57, 63.4, RIM, 'brickPaver'],                                                        // Paterson side + both its corners
  [80.2, 86.6, 2.4, 51.5, RIM, 'paver'], [80.2, 88.6, 51.5, 57, RIM, 'paver'],                   // Tory side
  [2.4, 73.2, -1.9, 2.4, RIM, 'paver'],                                                           // Dunton / Azrieli side
  [73.2, 93.6, -19.5, 2.4, RIM, 'paver'], [75.3, 94.8, -23.5, -19.5, RIM, 'paver'],              // plaza between Azrieli and Tory
  [84, 95, -40.5, -23.5, RIM, 'paver'], [84, 89.95, -57, -40.5, RIM, 'paver'],                   // ... and its arm along the theatre
  [24.2, 32.7, -5.5, -3.9, DUNTON_DOOR, 'paver'],                                                 // Dunton door landing
  [72.4, 81, -45.2, -36, 17.95, 'paver'],                                                         // Azrieli lower-floor landing
  [75.3, 81, -33.8, -30.8, 18.93, 'paver'], [75.3, 81, -28.6, -25.7, 19.92, 'paver'],
  [80.5, 83.95, -60.6, -56, 16.75, 'paver'], [83.95, 85.2, -60.6, -57, 16.75, 'paver'],                                                  // top of the six low steps by the road
  [85.35, 88.35, 67.5, 70.3, 18.99, 'paver'], [85.35, 88.6, 73.7, 77.3, 17.08, 'paver'], [92.2, 96.7, 74.7, 77.3, 15.0, 'paver'], // Herzberg landings
];
// flights: low end -> high end. lo = nominal foot level; foot: true = read it from the finished ground in build(). n = OSM step_count
const FLIGHTS = [
  { id: 282079578, a: [18.2, 54.5], b: [18.2, 57], w: 3.6, n: 6, lo: 20.0, hi: RIM, foot: true },
  { id: 282079575, a: [77.7, 36.8], b: [80.2, 36.8], w: 3.6, n: 6, lo: 20.0, hi: RIM, foot: true },
  { id: 532780353, a: [28.45, -3.9], b: [28.45, -1.9], w: 8.5, n: 6, lo: DUNTON_DOOR, hi: RIM },
  { id: '283542461a', a: [78.15, -47.4], b: [78.15, -45.2], w: 5.7, n: 6, lo: 17.0, hi: 17.95, foot: true },
  { id: '283542461b', a: [78.15, -36], b: [78.15, -33.8], w: 5.7, n: 6, lo: 17.95, hi: 18.93 },
  { id: '283542461c', a: [78.15, -30.8], b: [78.15, -28.6], w: 5.7, n: 6, lo: 18.93, hi: 19.92 },
  { id: '283542461d', a: [78.15, -25.7], b: [78.15, -23.5], w: 5.7, n: 6, lo: 19.92, hi: RIM },
  { id: 282079570, a: [86.85, 67.5], b: [86.85, 63.4], w: 3, n: 12, lo: 18.99, hi: RIM },
  { id: 1584142521, a: [86.85, 73.7], b: [86.85, 70.3], w: 3, n: 12, lo: 17.08, hi: 18.99 },
  { id: 1584142519, a: [92.2, 76], b: [88.6, 76], w: 2.6, n: 13, lo: 15.0, hi: 17.08 },
  { id: 693760699, a: [95.2, 79.8], b: [95.2, 77.3], w: 3, n: 7, lo: 13.95, hi: 15.0, foot: true },
  { id: 282193198, a: [82.8, 69.15], b: [85.35, 69.15], w: 2.3, n: 8, lo: 17.55, hi: 18.99, foot: true, fix: true },
  { id: 766382048, a: [83.9, -62.4], b: [83.9, -60.6], w: 2.6, n: 6, lo: 16.1, hi: 16.75, foot: true },
];
// sloped slabs: [u0, u1, v0, v1, axis, y at the start, y at the end] (null = the finished ground there)
const RAMPS = {
  causeway: [2.4, 23.4, 14.9, 18.9, 'u', RIM, null, 20.45],   // the short walk's library end
  lawn: [22, 26, 2.4, 8, 'v', RIM, null, 20.45],              // OSM 282079586 -> 282079579, no steps
  cut: [30, 79.9, 2.4, 6.4, 'u', null, 17.9, 20.35],          // OSM 282079581: the lower path beside the rim, down to a door under the plaza
  sw: [-10, -3, 57, 62.4, 'u', null, RIM, 20.4],            // rim -> the walk along the library's south side
};
const BED = [30, 80.2, 6.4, 9.4];                             // planting bed on the lawn side of the cut
const BRIDGES = [[16.15, 21.15, 63.4, 71.9, 20.65], [55.4, 58.6, 63.4, 71.4, 20.65]]; // level walks into Paterson's upper floor (OSM 282079602, 532860729)
// ground beside a joint keeps the height the path grading (ground.js) gave it: [u, v, r, y]
const JOINTS = [[78.15, -49.6, 3, 17.0], [95.2, 82.2, 3, 13.9], [-12, 60, 3, 20.2]];
export const QUAD_WAYS = [282079573, 282079575, 282079577, 282079578, 282079579, 282079581, 282079585, 282079586, 282079590, 282079591, 282079593, 282079602,
  282082553, 282082554, 282082555, 693760698, 532860729, 283542461, 283542462, 532780353, 1408895455, 1526161605, 1408895454, 1584142517, 1584142518,
  1584142519, 1584142520, 1584142521, 1584142522, 282079570, 282193198, 693760699, 766382048];
const LAWN = [2.4, 80.2, 2.4, 57];
const inR = (r, u, v) => u >= r[0] && u <= r[1] && v >= r[2] && v <= r[3];
const dR = (r, u, v) => Math.hypot(Math.max(r[0] - u, 0, u - r[1]), Math.max(r[2] - v, 0, v - r[3]));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

const flightRect = (f) => { const [a, b] = [f.a, f.b], h = f.w / 2, alongU = a[1] === b[1];
  return alongU ? [Math.min(a[0], b[0]), Math.max(a[0], b[0]), a[1] - h, a[1] + h] : [a[0] - h, a[0] + h, Math.min(a[1], b[1]), Math.max(a[1], b[1])]; };
const flightT = (f, u, v) => clamp(((u - f.a[0]) * (f.b[0] - f.a[0]) + (v - f.a[1]) * (f.b[1] - f.a[1])) / ((f.b[0] - f.a[0]) ** 2 + (f.b[1] - f.a[1]) ** 2), 0, 1);
const APRON = 1.4; // level-ish slab in front of every bottom step, meeting the ground at its outer end
const apronRect = (f) => { const L = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]), du = (f.b[0] - f.a[0]) / L, dv = (f.b[1] - f.a[1]) / L; return flightRect({ w: f.w, a: [f.a[0] - du * APRON, f.a[1] - dv * APRON], b: f.a }); };
// everything that covers ground: rect + nominal height
const COVER = [
  ...FLATS.map((f) => ({ r: f, y: () => f[4], flush: f[4] === 16.75 })),
  ...FLIGHTS.map((f) => ({ r: flightRect(f), y: (u, v) => f.lo + (f.hi - f.lo) * flightT(f, u, v) })),
  ...Object.values(RAMPS).map((r) => ({ r, y: (u, v) => { const t = r[4] === 'u' ? (u - r[0]) / (r[1] - r[0]) : (v - r[2]) / (r[3] - r[2]); const a = r[5] ?? r[7], b = r[6] ?? r[7]; return a + (b - a) * clamp(t, 0, 1); } })),
  { r: BED, y: () => 20.0 },
  { r: [26, 30, 2.4, 8], y: (u, v) => 20.9 - 0.45 * (v - 2.4) / 5.6 - (0.45 - 0.45 * (v - 2.4) / 5.6) * (u - 26) / 4 },
  ...FLIGHTS.filter((f) => f.foot).map((f) => ({ r: apronRect(f), y: () => f.lo, flush: true })),
];
const coverAt = (u, v) => { let y = null; for (const c of COVER) if (inR(c.r, u, v)) { const h = c.y(u, v); if (y === null || h > y) y = h; } return y; };
const flushAt = (u, v) => COVER.some((c) => c.flush && inR(c.r, u, v)); // slabs the ground should meet, not dip under
const coverD = (u, v) => { let d = 1e9; for (const c of COVER) d = Math.min(d, dR(c.r, u, v)); return d; };
const OPEN = [ // narrow gaps where the lidar is all blur: the level is known from the open ground next to them
  { r: [1.7, 24.2, -5.6, -1.9], y: () => 17.0 }, { r: [32.7, 47.4, -5.6, -1.9], y: () => 16.6 },
  { r: [8, 26, 63.4, 71.8], y: () => 15.8 }, { r: [53, 62, 63.4, 71.5], y: () => 15.8 }, // yard under the two walks into Paterson
  { r: [78.5, 85.3, 63.4, 76.5], y: (u, v) => 17.62 - Math.max(0, v - 69.8) * 0.17 }, // lawn at the foot of the side flight
  { r: [81, 84, -57, -23.5], y: (u, v) => (v < -45.2 ? 17.0 : v < -36 ? 17.8 : 17.8 + (v + 36) / 12.5 * 2.6) },
];

let raw = null; // lidar heights of the zone before anything here touched them
const ZONE = [-16, 108, -70, 92];
function nodes(T, cb) {
  const c = [W(ZONE[0], ZONE[2]), W(ZONE[1], ZONE[2]), W(ZONE[1], ZONE[3]), W(ZONE[0], ZONE[3])], xs = c.map((p) => p[0]), zs = c.map((p) => p[1]), b = T.bounds, s = T.cell;
  for (let j = Math.floor((Math.min(...xs) - b.x0) / s); j <= Math.ceil((Math.max(...xs) - b.x0) / s); j++) for (let i = Math.floor((Math.min(...zs) - b.z0) / s); i <= Math.ceil((Math.max(...zs) - b.z0) / s); i++) {
    const x = b.x0 + j * s, z = b.z0 + i * s, [u, v] = UV(x, z);
    if (inR(ZONE, u, v)) cb(j, i, x, z, u, v);
  }
}
function shape(ctx) {
  const T = ctx.terrain, list = [];
  if (!raw) {
    const near = ctx.data.buildings.map((b) => b.outer).filter((r) => r.some(([x, z]) => inR(ZONE, ...UV(x, z))));
    raw = new Map();
    nodes(T, (j, i, x, z, u, v) => {
      const lawn = inR(LAWN, u, v), bld = near.some((r) => pip(x, z, r));
      const src = !bld && (lawn ? u > 6 && u < 77 && v < 53 && v > (u > 28 ? 10.5 : 6) && !(u < 25 && v > 12.5 && v < 21.5) : coverD(u, v) > 2.6 && !OPEN.some((o) => inR(o.r, u, v)));
      raw.set(j + ',' + i, { x, z, h: T.heightAt(x, z), lawn, bld, src });
    });
  }
  const s = T.cell, b = T.bounds;
  // smooth open ground at any point: gaussian average of the clean lidar nodes on the same side of the rim
  const memo = new Map();
  const field = (u, v) => {
    const lawn = inR(LAWN, u, v);
    if (!lawn) for (const o of OPEN) if (inR(o.r, u, v)) return o.y(u, v);
    const key = Math.round(u * 2) + ',' + Math.round(v * 2) + lawn; if (memo.has(key)) return memo.get(key);
    const [x, z] = W(u, v), J = Math.round((x - b.x0) / s), I = Math.round((z - b.z0) / s), sig = lawn ? 5 : 2.2, R = lawn ? 6 : 5;
    let a = 0, w = 0;
    for (let i = I - R; i <= I + R; i++) for (let j = J - R; j <= J + R; j++) {
      const n = raw.get(j + ',' + i); if (!n || !n.src || n.lawn !== lawn) continue;
      const k = Math.exp(-((n.x - x) ** 2 + (n.z - z) ** 2) / (2 * sig * sig)); a += k * n.h; w += k;
    }
    const y = w > 1e-9 ? a / w : null; memo.set(key, y); return y;
  };
  nodes(T, (j, i, x, z, u, v) => {
    const n = raw.get(j + ',' + i), d = coverD(u, v), cov = coverAt(u, v), cur = T.heightAt(x, z), lawn = n.lawn, fl = cov !== null && flushAt(u, v);
    if (d > 6 && !lawn) return;
    let h = cur;
    if (cov === null) {
      const f = field(u, v);
      if (f !== null && !n.bld) {
        let k = lawn ? 1 : 1 - clamp((d - 2.5) / 3, 0, 1);
        if (OPEN.some((o) => inR(o.r, u, v))) k = 1; else if (!lawn) for (const q of JOINTS) k = Math.min(k, clamp((Math.hypot(u - q[0], v - q[1]) - q[2]) / 2, 0, 1));
        h = cur + (f - cur) * k;
      }
    } else h = cov - (fl ? 0.06 : 0.2);
    // no grid cell that touches lower ground (or a lower slab) may rise above it: walls stay vertical, treads stay clear
    if (n.bld && cov === null && d < 4) for (const r of [1.5, 2.9]) for (let q = 0; q < 12; q++) {
      const p = [x + r * Math.cos(q * 0.5236), z + r * Math.sin(q * 0.5236)], [uu, vv] = UV(...p); if (coverAt(uu, vv) !== null || ctx._quadBld.some((g) => pip(p[0], p[1], g))) continue;
      const f = field(uu, vv); if (f !== null) h = Math.min(h, f - 0.1);
    }
    if (d < 2.95) for (const r of [0, 1, 2, 2.9]) for (let q = 0; q < (r ? 12 : 1); q++) {
      const uu = u + r * Math.cos(q * 0.5236), vv = v + r * Math.sin(q * 0.5236), c = coverAt(uu, vv);
      if (c !== null) h = Math.min(h, c - (cov === null || fl ? 0.06 : 0.2));
      else if (cov !== null && !fl) { const p = W(uu, vv), f = ctx._quadBld.some((g) => pip(p[0], p[1], g)) ? null : field(uu, vv); if (f !== null) h = Math.min(h, f - 0.15); }
    }
    if (Math.abs(h - cur) > 0.004) list.push([x, z, h]);
  });
  const e = 0.4; for (const [x, z, h] of list) T.flatten([[x - e, z - e], [x + e, z - e], [x + e, z + e], [x - e, z + e]], h);
}

export function prepareQuad(ctx) {
  raw = null;
  ctx._quadBld = ctx.data.buildings.map((b) => b.outer).filter((r) => r.some(([x, z]) => inR(ZONE, ...UV(x, z))));
  shape(ctx);
  ctx.coreZones = [ring(-7, 100, -58, 84)]; // structures.js slopeWalls() keeps out
  for (const f of FLATS) if (f[4] === RIM) ctx.levelPins?.push({ ring: ring(f[0], f[1], f[2], f[3]), y: RIM });
  for (const [u, v, r, y] of JOINTS) ctx.levelPins?.push({ ring: ring(u - r / 2, u + r / 2, v - r / 2, v + r / 2), y });
  for (const id of QUAD_WAYS) ctx.ownWays?.add(id);
}
// ground.js has graded the other paths by now: put the quad's own levels back
export function afterPrepareQuad(ctx) {
  if (!raw) return;
  shape(ctx);
  hidden = ctx.data.roads.filter((r) => COVERED_WAYS.has(r.id) && !r.campusTunnel);
  for (const r of hidden) r.campusTunnel = true; // ground.js must not paint these walks on the ground under the slabs; undone in buildQuadLevels
}
let hidden = [];
const COVERED_WAYS = new Set([282079581, 1408895454, 1526161605, 1584142518, 1584142520, 1584142522, 282079585, 282079586, 282082555, 282082554, 282082553, 693760698, 283542462, 1408895455, 282079602, 532860729, 282079593]);

const tops = []; // finished walkable tops, for furniture
export function surfaceAt(H, x, z) { const [u, v] = UV(x, z); let y = H(x, z); for (const t of tops) if (inR(t.r, u, v)) y = Math.max(y, t.y(u, v)); return y; }
export const quadUV = UV, quadXZ = W, quadRing = ring;
export const onRaised = (x, z, m = 0) => { const [u, v] = UV(x, z); return [...FLIGHTS.map(flightRect), RAMPS.cut, BED, RAMPS.causeway, RAMPS.lawn].some((r) => dR(r, u, v) < m); };

export function buildQuadLevels(ctx, k) {
  const { signQuad } = k;
  const { T, add, picket, face, paint, frameBox } = k, { colliders, floors } = ctx, H = ctx.terrain.heightAt, Huv = (u, v) => H(...W(u, v));
  tops.length = 0; for (const r of hidden) r.campusTunnel = false; hidden = [];
  const box = (m, u0, u1, v0, v1, y0, y1) => add(m, frameBox(...W((u0 + u1) / 2, (v0 + v1) / 2), A, y0, u1 - u0, v1 - v0, y1 - y0));
  const lowest = (r, m = 0.6) => { let y = 1e9; for (let i = 0; i <= 24; i++) for (const [u, v] of [[r[0] + (r[1] - r[0]) * i / 24, r[2] - m], [r[0] + (r[1] - r[0]) * i / 24, r[3] + m], [r[0] - m, r[2] + (r[3] - r[2]) * i / 24], [r[1] + m, r[2] + (r[3] - r[2]) * i / 24]]) y = Math.min(y, Huv(u, v)); return y; };
  // bar with its own height at each end: from (u0,v0) to (u1,v1), half width h, bottoms b0/b1, tops t0/t1
  const hexa = (m, u0, v0, u1, v1, h, b0, b1, t0, t1) => {
    const [x0, z0] = W(u0, v0), [x1, z1] = W(u1, v1), L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.02) return;
    let g = new T.BoxGeometry(L, 1, h * 2); const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getX(i) < 0 ? (p.getY(i) < 0 ? b0 : t0) : (p.getY(i) < 0 ? b1 : t1));
    g = g.toNonIndexed(); g.computeVertexNormals(); g.rotateY(-Math.atan2(z1 - z0, x1 - x0)); g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2); add(m, g);
  };
  const topQuad = (m, r, yf) => {
    const c = [[r[0], r[2]], [r[0], r[3]], [r[1], r[3]], [r[1], r[2]]].map(([u, v]) => { const [x, z] = W(u, v); return [x, yf(u, v), z]; });
    const g = new T.BufferGeometry(), q = [c[0], c[1], c[2], c[0], c[2], c[3]], s = m === 'brickPaver' ? 1 / 1.8 : 1;
    g.setAttribute('position', new T.Float32BufferAttribute(q.flat(), 3)); g.setAttribute('uv', new T.Float32BufferAttribute(q.flatMap((p) => { const [u, v] = UV(p[0], p[2]); return [u * s, v * s]; }), 2));
    g.computeVertexNormals(); add(m, g);
  };
  const floor = (r, y, kind) => { floors.push({ kind, ring: ring(r[0] - 0.01, r[1] + 0.01, r[2] - 0.01, r[3] + 0.01), heightAt: (x, z) => y(...UV(x, z)) }); tops.push({ r, y }); };
  const solid = (r, y0, y1) => colliders.addPolygon(ring(r[0], r[1], r[2], r[3]), y0, y1);
  const strip = (u0, v0, u1, v1, h, y0, y1) => { const L = Math.hypot(u1 - u0, v1 - v0) || 1, a = -(v1 - v0) / L * h, b = (u1 - u0) / L * h; colliders.addPolygon([W(u0 + a, v0 + b), W(u1 + a, v1 + b), W(u1 - a, v1 - b), W(u0 - a, v0 - b)], y0, y1); };

  // ---- slabs
  for (const f of FLATS) {
    const y = f[4], base = lowest(f) - 0.5, r = f.slice(0, 4);
    box(y === RIM ? 'conc' : 'concDk', ...r, base, y - 0.02);
    topQuad(f[5], r, () => y); floor(r, () => y, 'plaza'); solid(r, base, y - 0.55);
  }
  // ---- rails: a pale kerb with a black picket rail on it, along (u,v) polylines
  const rail = (pts, y = RIM) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i], pts[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 2.4)), line = [];
      hexa('conc', a[0], a[1], b[0], b[1], 0.15, y - 0.3, y - 0.3, y + 0.12, y + 0.12);
      for (let j = 0; j <= n; j++) { const [x, z] = W(a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n); line.push([x, y + 0.12, z]); }
      picket(line, 0.98); strip(a[0], a[1], b[0], b[1], 0.15, y - 0.6, y + 1.1);
    }
  };
  const e = 0.17;
  rail([[-1.95, -3.7 + e], [1.6 - e, -3.7 + e], [1.6 - e, -1.9 + e], [24.2 - e, -1.9 + e]]); rail([[32.7 + e, -1.9 + e], [47.3, -1.9 + e]]); // Dunton side
  rail([[-3 + e, 62.6], [-3 + e, 63.4 - e], [16.15 - e, 63.4 - e]]); rail([[21.15 + e, 63.4 - e], [55.4 - e, 63.4 - e]]); rail([[58.6 + e, 63.4 - e], [85.35 - e, 63.4 - e]]); // Paterson side: a high platform, no stairs
  rail([[88.35 + e, 63.4 - e], [88.6 - e + 0.12, 51.6]]);
  rail([[2.4 - e, 2.4 + e], [2.4 - e, 14.65]]); rail([[2.4 - e, 19.15], [2.4 - e, 57 + e], [16.4 - e, 57 + e]]);      // lawn side
  rail([[20 + e, 57 + e], [80.2 + e, 57 + e], [80.2 + e, 38.6 + e]]); rail([[80.2 + e, 35 - e], [80.2 + e, 2.4 - e], [26.2, 2.4 - e]]); rail([[21.8, 2.4 - e], [2.4 - e, 2.4 - e]]);
  rail([[81.05 + e, -23.5 + e], [84 + e, -23.5 + e], [84 + e, -57 + e], [89.6, -57 + e]]);                                  // theatre arm

  // ---- flights: solid treads, cheeks, sloped rails
  for (const f of FLIGHTS) {
    const [a, b] = [f.a, f.b], L = Math.hypot(b[0] - a[0], b[1] - a[1]), du = (b[0] - a[0]) / L, dv = (b[1] - a[1]) / L, pu = -dv, pv = du, h = f.w / 2;
    const ends = [-0.4, 0, 0.4].map((t) => Huv(a[0] - du * (APRON + 0.15) + pu * t * f.w, a[1] - dv * (APRON + 0.15) + pv * t * f.w)), lo = f.foot && !f.fix ? Math.max(...ends) + 0.02 : f.lo, rise = (f.hi - lo) / f.n, r = flightRect(f), base = Math.min(lowest(r), lo) - 0.4;
    f.riser = rise; f.y0 = lo;
    if (f.foot) { const q = apronRect(f); box('concDk', ...q, base, Math.min(...ends, lo) - 0.05); const yo = f.fix ? lo : Math.min(lo, ends[1] + 0.02), ya = (u, v) => lo + (yo - lo) * clamp(((a[0] - u) * du + (a[1] - v) * dv) / APRON, 0, 1);
      topQuad('paver', q, ya); floor(q, ya, 'stairs'); }
    for (let i = 0; i < f.n; i++) {
      const t0 = L * i / f.n, t1 = L * (i + 1) / f.n, y = lo + rise * (i + 1), mu = a[0] + du * t0, mv = a[1] + dv * t0;
      hexa('concDk', mu, mv, a[0] + du * t1, a[1] + dv * t1, h, base, base, y - 0.05, y - 0.05);
      hexa('conc', mu - du * 0.03, mv - dv * 0.03, a[0] + du * t1, a[1] + dv * t1, h, y - 0.05, y - 0.05, y, y);
    }
    const y = (u, v) => clamp(lo + (f.hi - lo) * flightT(f, u, v) + rise / 2, lo, f.hi);
    floor(r, y, 'stairs');
    const wide = f.w > 5 ? [-h + 0.12, 0, h - 0.12] : [-h - 0.13, h + 0.13];
    for (const o of wide) {
      const P = (t) => [a[0] + du * t + pu * o, a[1] + dv * t + pv * o], n = Math.max(1, Math.round(L / 1.3)), line = [];
      if (o) hexa('conc', ...P(0), ...P(L), 0.12, base, base, lo + 0.22, f.hi + 0.12);
      for (let j = 0; j <= n; j++) { const q = P(L * j / n), [x, z] = W(...q), yy = lo + (f.hi - lo) * j / n + (o ? 0.16 : 0); line.push([x, yy, z]); }
      if (o) picket(line, 0.92); else { // centre handrail on the wide flights: posts and one bar
        hexa('metal', ...P(0), ...P(L), 0.03, lo + 0.9, f.hi + 0.9, lo + 0.96, f.hi + 0.96);
        for (const t of [0.05, L / 2, L - 0.05]) { const q = P(t), yy = lo + (f.hi - lo) * t / L; hexa('metal', q[0] - 0.025, q[1], q[0] + 0.025, q[1], 0.025, yy - 0.1, yy - 0.1, yy + 0.92, yy + 0.92); }
      }
      for (let j = 0; j < n; j++) strip(...P(L * j / n), ...P(L * (j + 1) / n), o ? 0.12 : 0.04, base, lo + (f.hi - lo) * (j + 1) / n + 1);
    }
  }
  rail([[88.35 - e, 67.6], [88.35 - e, 70.2]], 18.99); rail([[85.35 + e, 67.6], [85.35 + e, 67.95]], 18.99);
  rail([[85.35 + e, 73.8], [85.35 + e, 77.3 - e], [88.55, 77.3 - e]], 17.08); rail([[88.6 - e, 73.75], [88.6 - e, 74.55]], 17.08);
  rail([[92.3, 74.7 + e], [96.7 - e, 74.7 + e], [96.7 - e, 77.3 - e]], 15.0); rail([[92.3, 77.3 - e], [93.5, 77.3 - e]], 15.0);
  for (const [v0, v1, y] of [[-45.1, -36.1, 17.95], [-33.7, -30.9, 18.93], [-28.5, -25.8, 19.92]]) rail([[81 - e, v0], [81 - e, v1]], y);
  rail([[72.7, -45.2 + e], [75.2, -45.2 + e]], 17.95);
  for (const s of [24.2 + e, 32.7 - e]) rail([[s, -5.1], [s, -4]], DUNTON_DOOR);

  // ---- sloped slabs
  const slope = (r, m, pave, y0, y1) => {
    const U = r[4] === 'u', y = (u, v) => y0 + (y1 - y0) * clamp(U ? (u - r[0]) / (r[1] - r[0]) : (v - r[2]) / (r[3] - r[2]), 0, 1), b = Math.min(lowest(r, 0), y0, y1) - 0.5, mid = U ? (r[2] + r[3]) / 2 : (r[0] + r[1]) / 2, h = (U ? r[3] - r[2] : r[1] - r[0]) / 2;
    if (U) hexa(m, r[0], mid, r[1], mid, h, b, b, y0 - 0.02, y1 - 0.02); else hexa(m, mid, r[2], mid, r[3], h, b, b, y0 - 0.02, y1 - 0.02);
    topQuad(pave, r, y); floor(r, y, 'ramp'); return y;
  };
  const C = RAMPS.causeway, cy1 = Huv(C[1] + 0.6, 16.9) + 0.02, yC = slope(C, 'conc', 'paver', RIM, cy1);
  for (const v of [C[2] - 0.13, C[3] + 0.13]) { hexa('conc', C[0], v, C[1], v, 0.14, 19, 19, RIM + 0.17, cy1 + 0.12); for (let u = C[0]; u < 14; u += 3) strip(u, v, u + 3, v, 0.14, 19, yC(u, v) + 0.17); }
  const ly1 = Huv(24, 8.6) + 0.02, yL = slope(RAMPS.lawn, 'conc', 'paver', RIM, ly1), wy = Huv(30.6, 4.4) + 0.02;
  { // ... and its side towards the lower path: a paved wedge falling to the ground
    const r = [26, 30, 2.4, 8], y = (u, v) => yL(0, v) + (Math.min(wy, yL(0, v)) - yL(0, v)) * clamp((u - 26) / 4, 0, 1);
    topQuad('paver', r, y); floor(r, y, 'ramp'); hexa('conc', 26, 8, 30, 8, 0.05, 19, 19, y(26, 8) - 0.01, y(30, 8) - 0.01);
  }
  slope(RAMPS.sw, 'conc', 'brickPaver', Huv(-10.5, 60) + 0.02, RIM);
  const K = RAMPS.cut, yK = slope(K, 'concDk', 'paver', wy, 17.9);
  // block wall under the rim, planting bed + wall on the lawn side, the door under the plaza
  for (let u = K[0]; u < K[1] - 0.1; u += 5) {
    const u1 = Math.min(u + 5, 80.2), g0 = Huv(u, 10.6) + 0.06, g1 = Huv(u1, 10.6) + 0.06, bot = Math.min(yK(u1, 0), 19.4) - 1;
    hexa('lime', u, 2.45, u1, 2.45, 0.12, bot, bot, RIM - 0.08, RIM - 0.08); hexa('conc', u, 2.47, u1, 2.47, 0.14, RIM - 0.08, RIM - 0.08, RIM + 0.02, RIM + 0.02);
    hexa('conc', u, 7.9, u1, 7.9, 1.5, bot, bot, g0 - 0.02, g1 - 0.02);
    topQuad('turf', [u, u1, 6.4, 9.2], (uu) => g0 + (g1 - g0) * (uu - u) / (u1 - u));
    hexa('conc', u, 9.3, u1, 9.3, 0.12, bot, bot, g0 + 0.08, g1 + 0.08); hexa('conc', u, 6.42, u1, 6.42, 0.15, bot, bot, g0 + 0.14, g1 + 0.14);
    floor([u, u1, 6.4, 9.42], (uu) => g0 + (g1 - g0) * clamp((uu - u) / (u1 - u), 0, 1), 'landing');
    const line = [0, 0.5, 1].map((t) => { const [x, z] = W(u + (u1 - u) * t, 6.42); return [x, g0 + (g1 - g0) * t + 0.14, z]; });
    picket(line, 0.96); strip(u, 6.42, u1, 6.42, 0.15, bot, Math.max(g0, g1) + 1.1);
    if (yK(u1, 0) < g1 - 0.6) solid([u, u1, 6.57, 9.4], bot, g1 - 0.55);
  }
  box('conc', 79.9, 80.2, 2.4, 9.4, 16.9, RIM - 0.02); strip(80.05, 2.4, 80.05, 9.4, 0.15, 16.9, RIM - 0.5);

  // ---- level walks into Paterson
  for (const [u0, u1, v0, v1, yEnd] of BRIDGES) {
    const m = (u0 + u1) / 2, h = (u1 - u0) / 2, y = (u, v) => RIM + (yEnd - RIM) * clamp((v - v0) / (v1 - v0), 0, 1), r = [u0, u1, v0, v1];
    hexa('conc', m, v0, m, v1, h, RIM - 0.55, yEnd - 0.55, RIM - 0.02, yEnd - 0.02); topQuad('paver', r, y); floor(r, y, 'landing');
    for (const s of [u0 + 0.12, u1 - 0.12]) {
      hexa('conc', s, v0, s, v1 - 0.3, 0.12, RIM - 0.55, yEnd - 0.55, RIM + 0.12, yEnd + 0.12);
      picket([0, 1, 2, 3].map((j) => { const v = v0 + (v1 - 0.4 - v0) * j / 3, [x, z] = W(s, v); return [x, y(s, v) + 0.12, z]; }), 0.98); strip(s, v0, s, v1, 0.12, 19.9, RIM + 1.1);
    }
  }

  // ---- library entrance: accessible ramp from the corner (OSM 1408895455), door platform, three steps
  {
    const y0 = RIM, y1 = LIB_FLOOR, base = 19.5, ur = [-1.55, 0.25], R = [ur[0], ur[1], -2.6, 11.4], yR = (u, v) => y0 + (y1 - y0) * clamp((v - R[2]) / (R[3] - R[2]), 0, 1);
    hexa('conc', -0.65, R[2], -0.65, R[3], 0.9, base, base, y0, y1); floor(R, yR, 'ramp');
    hexa('conc', ur[1] + 0.08, R[2], ur[1] + 0.08, R[3], 0.09, base, base, y0 + 0.14, y1 + 0.14);
    picket([0, 1, 2, 3, 4, 5, 6].map((j) => { const v = R[2] + (R[3] - R[2]) * j / 6, [x, z] = W(ur[1] + 0.08, v); return [x, yR(0, v) + 0.14, z]; }), 0.92);
    strip(ur[1] + 0.08, R[2], ur[1] + 0.08, R[3], 0.09, base, y1 + 1);
    const P = [-2.1, 0.95, 11.4, 22.6], n = 3, tr = 0.34; box('conc', ...P, base, y1); floor(P, () => y1, 'landing');
    for (let i = 1; i < n; i++) { const y = y1 - (y1 - y0) * i / n, u = P[1] + tr * (i - 1); box('conc', u, u + tr, 13.6, P[3] - 0.2, base, y); box('concDk', u + tr - 0.03, u + tr + 0.004, 13.6, P[3] - 0.2, y - 0.03, y + 0.004); }
    const S = [P[1], P[1] + tr * (n - 1), 13.6, P[3] - 0.2]; floor(S, (u) => clamp(y1 - (y1 - y0) * ((u - S[0]) / tr + 0.5) / n, y0, y1), 'stairs');
    rail([[P[1] - e, 11.5], [P[1] - e, 13.5]], y1); rail([[-0.75, P[3] - e], [P[1] - 0.1, P[3] - e]], y1);
  }

  // ---- doors: dark reveal, two glazed leaves per pair, pale frames. (u, v) on the wall, facing along +-u or +-v
  const door = (u, v, nu, nv, y, leaves = 2, h = 2.45) => {
    const w = 1.05, tot = leaves * w, tu = Math.abs(nv), tv = Math.abs(nu), n = [CA * nu - SA * nv, SA * nu + CA * nv];
    const at = (t, d) => W(u + tu * t + nu * d, v + tv * t + nv * d), bar = (m, t, d, wide, deep, ya, yb) => { const c = [u + tu * t + nu * d, v + tv * t + nv * d]; hexa(m, c[0] - tu * wide / 2, c[1] - tv * wide / 2, c[0] + tu * wide / 2, c[1] + tv * wide / 2, deep / 2, ya, ya, yb, yb); };
    bar('concDk', 0, 0.02, tot + 0.4, 0.3, y - 0.3, y + h + (h < 2.4 ? 0.02 : 0.3));
    for (let i = 0; i < leaves; i++) {
      const t = (i - (leaves - 1) / 2) * w;
      add('glass', paint(face(at(t - 0.4, 0.19), at(t + 0.4, 0.19), n, y + 0.22, y + h - 0.15), 0x5d6e7e));
      for (const s of [-0.47, 0.47]) bar('alu', t + s, 0.2, 0.1, 0.08, y, y + h);
      bar('alu', t, 0.2, 0.9, 0.07, y, y + 0.2); bar('alu', t, 0.2, 0.9, 0.07, y + h - 0.15, y + h); bar('metal', t + (i % 2 ? -0.32 : 0.32), 0.26, 0.05, 0.05, y + 0.85, y + 1.35);
    }
  };
  // ---- plaza between Azrieli and Tory: brick bands across the slabs
  for (const v of [-18, -9]) topQuad('brickPaver', [76, 88.5, v, v + 0.9], () => RIM + 0.012);
  // Azrieli Theatre: up the stairs, left, round the theatre's corner and it is right there. buildings.js hangs a glass box 0.9 m
  // off this wall (face at u = 88.96, v -71..-41.3), so the door stands on that face, just past the corner, under its own header
  const TD = [88.95, -42.52];
  door(TD[0], TD[1], -1, 0, RIM, 2, 2.4); strip(89.05, -57, 89.05, -41.3, 0.06, 19, 30);
  box('metal', 88.1, 89, TD[1] - 1.3, TD[1] + 1.3, RIM + 2.42, RIM + 2.98);
  const sign = (key, u, v, nu, nv, y, w, h) => signQuad(key, ...((q) => [q[0], y, q[1]])(W(u, v)), [CA * nu - SA * nv, SA * nu + CA * nv], w, h);
  sign('theatre', 88.08, TD[1], -1, 0, RIM + 2.7, 2.4, 0.42);
  // red board at the corner, seen from the top of the stairs
  box('metal', 88.75, 90.05, -39.75, -39.67, RIM + 0.75, RIM + 1.95); for (const u of [88.8, 90]) box('metal', u - 0.05, u + 0.05, -39.76, -39.66, RIM - 0.05, RIM + 2);
  sign('board', 89.4, -39.65, 0, 1, RIM + 1.35, 1.2, 1.1); strip(88.75, -39.71, 90.05, -39.71, 0.08, RIM - 0.2, RIM + 2);
  // Azrieli Pavilion, the first entrance: on the landing above the first flight
  door(72.55, -40.5, 1, 0, 17.95, 2);
  box('metal', 72.4, 74.3, -42.3, -38.7, 20.85, 21.3); sign('pavilion', 74.32, -40.5, 1, 0, 21.07, 2.4, 0.4); sign('pavilion', 73.4, -42.32, 0, -1, 21.07, 1.75, 0.3);
  door(74.4, -5.4, 1, 0, RIM, 2);               // ... and its plaza level
  door(79.9, 4.4, -1, 0, 17.9, 2);              // under the plaza, at the foot of the lower path
  door(18.65, 71.6, 0, -1, 20.65, 4); door(57, 71.2, 0, -1, 20.65, 2); // Paterson
  return { yCut: yK, flights: FLIGHTS, tops };
}
