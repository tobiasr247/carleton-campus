// A16: computer-driven campus buses, the diesel-electric train, stop shelters, boarding/riding.
// ctx.transit = { list:[{kind,name,x,z,yaw,speed,nextStop}], riding, driving (bus at the player's wheel, HUD-compatible), audit(), debug }
// Round 9: buses board by walking in or E (sit) / F (drive), wait for people, can be called at stops, let you off anywhere and
// find their own way back to the route; the trains run a loop through two tunnel portals (prepare() cuts data.rail there).
// Local model axes: forward = -z, right = +x (right-hand running, so doors on +x face the curb / platform).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createGround } from './player.js';
import { inside } from './terrain.js';
import { pbr } from './materials.js';

// Loop baked from a oneway-aware Dijkstra over data.roads + data/osm_raw.json: lap A = Campus Ave south, University Dr
// north; lap B = Campus Ave, Library Rd, University Dr (through the Richcraft passage) and University Dr north.
const LOOP = [130298111, 538113727, 726999887, 727563622, 76421201, 1266773279, 1266773278, 1266773282, 1266773281,
  637334960, 637334959, 264387279, 463644771, 880435924, 76421261, 1283505591, 130298108, 1015917690, 1283505592,
  1267602304, 1016688284, 1016688283, 1016688285, 130331839, 130298110, 130298111, 538113727, 76422398, 463836610,
  301043956, 587750051, 301043954, 374618933, 600025672, 130335831, 538113725, 264387278, 463644772, 637334960,
  637334959, 264387279, 463644771, 880435924, 76421261, 1283505591, 130298108, 1015917690, 1283505592, 1267602304,
  1016688284, 1016688283, 1016688285, 130331839, 130298110];
const STOPS = [ // OSM bus_stop nodes
  { x: -39, z: 115, name: 'Carleton U', shelter: 'main' }, { x: 93, z: 53, name: 'University / Gymnasium', shelter: true },
  { x: 41, z: -141, name: 'University / Stadium' }, { x: -57, z: -211, name: 'Campus / Commons' },
  { x: 168, z: 206, name: 'Raven / University', shelter: true }];
// rail way ids: shared north end, west (southbound) and east (northbound) tracks through the station, shared south end
const R_NORTH = [496131161, 496131162, 130298112];
const R_WEST = [1333143289, 1333143291, 130297612], R_EAST = [1333143290, 1333143292, 700005219];
const R_SOUTH = [648236928, 43932579, 43932582, 76735454, 1333146684, 648236927];
// tunnel portals: the way is cut at the point nearest `at`; beyond it the track runs straight on through a BORE m long bore
const PORTALS = { N: { way: 496131161, at: [-172, -478], gone: [714072881, 10583763] }, S: { way: 648236927, at: [340, 711], gone: [] } };
const BORE = 97, BORE_W = 3.1, BORE_H = 5.0;
const PLATFORMS = [416631398, 416631399];
const BUS_L = 12, BUS_W = 2.55, BUS_FLOOR = 0.42, LANE = 2.25, CARS = 4, CAR_L = 18, TRAIN_L = CARS * CAR_L, TRAIN_W = 2.75;
const EDGE_CLEAR = TRAIN_W / 2 + 0.14; // track centre to platform edge: half body + open door leaf + a gap
const BUS_VMAX = 9, TRAIN_VMAX = 17, BUS_DWELL = 16, BUS_WAIT = 25, TRAIN_DWELL = 20;
const REAR_FLOOR = BUS_FLOOR + 0.3, AX_F = 3.2, AX_B = 3.0, WB = AX_F + AX_B; // raised rear deck; axles ahead of / behind the bus origin

const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// ---------------------------------------------------------------- paths
function stitch(ids, byId, cyclic) {
  const out = [], n = ids.length;
  const shared = (a, b) => { for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) if (d2(a[i], b[j]) < 0.6) return i; return -1; };
  for (let k = 0; k < n; k++) {
    const way = byId.get(ids[k]); if (!way) continue;
    const prev = (k || cyclic) ? byId.get(ids[(k - 1 + n) % n]) : null, next = (k < n - 1 || cyclic) ? byId.get(ids[(k + 1) % n]) : null;
    let i0 = prev ? shared(way.pts, prev.pts) : -1, i1 = next ? shared(way.pts, next.pts) : -1;
    if (i0 < 0) i0 = i1 === 0 ? way.pts.length - 1 : 0;
    if (i1 < 0) i1 = i0 === 0 ? way.pts.length - 1 : 0;
    const step = i1 >= i0 ? 1 : -1;
    for (let i = i0; ; i += step) {
      const p = way.pts[i];
      if (!out.length || d2(out[out.length - 1], p) > 0.3) out.push([p[0], p[1], way]);
      if (i === i1) break;
    }
  }
  return out;
}
function resample(pts, step) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = d2(a, b), n = Math.max(1, Math.round(L / step));
    for (let k = 0; k < n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, b[2]]);
  }
  out.push(pts[pts.length - 1].slice());
  return out;
}
function smooth(pts, w, passes, cyclic) {
  let cur = pts;
  for (let p = 0; p < passes; p++) {
    const n = cur.length;
    cur = cur.map((q, i) => {
      const r = cyclic ? w : Math.min(w, i, n - 1 - i); let x = 0, z = 0;
      for (let k = -r; k <= r; k++) { const s = cur[(i + k + n) % n]; x += s[0]; z += s[1]; }
      return [x / (2 * r + 1), z / (2 * r + 1), q[2]];
    });
  }
  return cur;
}
function makePath(pts, cyclic) {
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + d2(pts[i - 1], pts[i]));
  const len = s[s.length - 1] + (cyclic ? d2(pts[pts.length - 1], pts[0]) : 0), n = pts.length;
  const path = {
    pts, s, len, cyclic, y: new Float32Array(n),
    at(u, out) { // position at arc length u
      if (cyclic) u = ((u % len) + len) % len; else u = clamp(u, 0, len);
      let lo = 0, hi = n - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (s[m] <= u) lo = m; else hi = m - 1; }
      const j = cyclic ? (lo + 1) % n : Math.min(lo + 1, n - 1), a = pts[lo], b = pts[j];
      const L = (j ? s[j] : len) - s[lo], t = L > 1e-6 ? clamp((u - s[lo]) / L, 0, 1) : 0;
      out.x = a[0] + (b[0] - a[0]) * t; out.z = a[1] + (b[1] - a[1]) * t; out.y = path.y[lo] + (path.y[j] - path.y[lo]) * t;
      out.i = lo;
      return out;
    },
    nearest(x, z) { let bi = 0, bd = 1e18; pts.forEach((p, i) => { const d = (p[0] - x) ** 2 + (p[1] - z) ** 2; if (d < bd) { bd = d; bi = i; } }); return { i: bi, s: s[bi], d: Math.sqrt(bd) }; },
  };
  return path;
}

// ---------------------------------------------------------------- road ribbon + junction turn fitting
const CAR_ROAD = /^(primary|secondary|tertiary|unclassified|residential|service|living_street)(_link)?$/;
const roadSegments = roads => roads.filter(r => CAR_ROAD.test(r.kind) && !r.campusTunnel).flatMap(r => r.pts.slice(1).map((b, i) => [r.pts[i], b, r.width / 2]));
const project = (x, z, a, b) => { const ex = b[0] - a[0], ez = b[1] - a[1], t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1), 0, 1); return [a[0] + ex * t, a[1] + ez * t]; };
// signed distance outside the asphalt (negative = on it) and the nearest road centreline point
function offRoad(x, z, segs) { // allocation-free inner loop: it runs ~1M times while fitting the turns
  let e = 1e9, cx = 0, cz = 0;
  for (let i = 0; i < segs.length; i++) {
    const g = segs[i], a = g[0], b = g[1], ex = b[0] - a[0], ez = b[1] - a[1];
    let t = ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1); t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = a[0] + ex * t, qz = a[1] + ez * t, d = Math.sqrt((x - qx) * (x - qx) + (z - qz) * (z - qz)) - g[2];
    if (d < e) { e = d; cx = qx; cz = qz; }
  }
  return { e, c: e < 1e9 ? [cx, cz] : null };
}
// Bus turns: relax the lane within 30 m of every corner into the flattest curve whose wheels stay on the asphalt, staying
// right of the route centreline when there is room (so it starts wide and finishes wide inside its own lane).
function fitTurns(lane, route, segs) {
  const n = lane.length, at = (a, i) => a[(i + n) % n];
  const turn = i => { const a = at(lane, i - 4), b = lane[i], c = at(lane, i + 4); const t = Math.atan2(c[0] - b[0], c[1] - b[1]) - Math.atan2(b[0] - a[0], b[1] - a[1]); return Math.abs(Math.atan2(Math.sin(t), Math.cos(t))); };
  const active = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (turn(i) > 0.45) for (let k = -20; k <= 20; k++) active[(i + k + n) % n] = 1;
  const idx = [], near = [], nearRoute = [];
  const routeSegs = route.map((a, i) => [a, route[(i + 1) % route.length]]);
  const close = (p, a, b) => { const q = project(p[0], p[1], a, b); return Math.hypot(p[0] - q[0], p[1] - q[1]) < 12; };
  for (let i = 0; i < n; i++) if (active[i]) { idx.push(i); near[i] = segs.filter(g => close(lane[i], g[0], g[1])); nearRoute[i] = routeSegs.filter(g => close(lane[i], g[0], g[1])); }
  const p = lane.map(q => [q[0], q[1], q[2]]);
  for (let it = 0; it < 800; it++) {
    for (const i of idx) {
      const q = p[i], m2 = at(p, i - 2), m1 = at(p, i - 1), p1 = at(p, i + 1), p2 = at(p, i + 2);
      for (let k = 0; k < 2; k++) q[k] -= 0.1 * (m2[k] - 4 * m1[k] + 6 * q[k] - 4 * p1[k] + p2[k]);
      if (it % 3) continue;
      const tx = p1[0] - m1[0], tz = p1[1] - m1[1], l = Math.hypot(tx, tz) || 1, rx = -tz / l, rz = tx / l;
      for (const sg of [-1, 1]) {
        const wx = q[0] + rx * sg * 1.45, wz = q[1] + rz * sg * 1.45, o = offRoad(wx, wz, near[i]);
        if (o.c && o.e > -0.05) { const d = Math.hypot(o.c[0] - wx, o.c[1] - wz) || 1, f = (o.e + 0.05) * 0.7 / d; q[0] += (o.c[0] - wx) * f; q[1] += (o.c[1] - wz) * f; }
      }
      let best = 1e9, seg = null, foot = null;
      for (const g of nearRoute[i]) { const f = project(q[0], q[1], g[0], g[1]), d = Math.hypot(q[0] - f[0], q[1] - f[1]); if (d < best) { best = d; seg = g; foot = f; } }
      if (seg) {
        const ex = seg[1][0] - seg[0][0], ez = seg[1][1] - seg[0][1], el = Math.hypot(ex, ez) || 1, nx = -ez / el, nz = ex / el;
        const lat = (q[0] - foot[0]) * nx + (q[1] - foot[1]) * nz;
        if (lat < 1.4) { q[0] += nx * (1.4 - lat) * 0.12; q[1] += nz * (1.4 - lat) * 0.12; }
      }
    }
  }
  return p;
}

// ---------------------------------------------------------------- geometry helpers (vertex coloured, non-indexed)
const col = new THREE.Color();
function paint(g, color) {
  if (g.index) g = g.toNonIndexed();
  g.deleteAttribute('uv');
  col.set(color);
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
const box = (list, color, x0, x1, y0, y1, z0, z1) => list.push(paint(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), color));
const cyl = (list, color, r, h, x, y, z, axis = 'y', seg = 8) => {
  const g = new THREE.CylinderGeometry(r, r, h, seg);
  if (axis === 'x') g.rotateZ(Math.PI / 2); else if (axis === 'z') g.rotateX(Math.PI / 2);
  list.push(paint(g.translate(x, y, z), color));
};
// quad with vertices a,b,c,d counter-clockwise seen from outside
function quad(list, color, a, b, c, d) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
  g.computeVertexNormals();
  list.push(paint(g, color));
}
// loft between cross-sections (arrays of [x,y] at z), colour chosen per (section, edge)
function loft(list, rings, colorOf) {
  for (let k = 0; k < rings.length - 1; k++) {
    const A = rings[k], B = rings[k + 1];
    for (let i = 0; i < A.p.length - 1; i++)
      quad(list, colorOf(k, i), [A.p[i][0], A.p[i][1], A.z], [A.p[i + 1][0], A.p[i + 1][1], A.z], [B.p[i + 1][0], B.p[i + 1][1], B.z], [B.p[i][0], B.p[i][1], B.z]);
  }
}
const merge = list => mergeGeometries(list, false);
// side wall strip: panel bands + window posts around openings; glass quads go to `glass`
function sideWall(out, glass, sx, half, z0, z1, floor, sill, head, top, doors, colours, pane) {
  const x0 = sx > 0 ? half - 0.08 : -half, x1 = sx > 0 ? half : -half + 0.08;
  const spans = []; let z = z0;
  for (const [a, b] of doors) { if (a > z) spans.push([z, a]); z = b; }
  if (z1 > z) spans.push([z, z1]);
  for (const [a, b] of spans) {
    box(out, colours.skirt, x0, x1, 0.32, floor + 0.05, a, b);
    box(out, colours.lower, x0, x1, floor + 0.05, sill, a, b);
    box(out, colours.upper, x0, x1, head, top, a, b);
    const n = Math.max(1, Math.round((b - a) / pane)), w = (b - a) / n;
    for (let i = 0; i <= n; i++) { const c = a + w * i; box(out, colours.post, x0, x1, sill, head, Math.max(a, c - 0.07), Math.min(b, c + 0.07)); }
    const gx = sx * (half - 0.04);
    box(glass, '#24333c', gx - 0.006, gx + 0.006, sill, head, a + 0.02, b - 0.02);
  }
  for (const [a, b] of doors) box(out, colours.upper, x0, x1, head + 0.12, top, a, b);
}
// Upholstered seat (one place): profile in (forward, up) extruded across. facing -1 = forward, 1 = backward.
function profile(out, color, pts, x, y, z, w, facing, bevel) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))), { depth: w - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1, steps: 1 });
  g.translate(0, 0, bevel - w / 2); g.rotateY(facing < 0 ? Math.PI / 2 : -Math.PI / 2);
  out.push(paint(g.translate(x, y, z), color));
}
const CUSHION = [[-0.2, 0.4], [0.2, 0.4], [0.25, 0.44], [0.23, 0.5], [-0.17, 0.48]], BACK = [[-0.14, 0.46], [-0.2, 0.98], [-0.24, 1.0], [-0.27, 0.97], [-0.22, 0.42]];
const SHELL = [[-0.22, 0.4], [-0.275, 0.95], [-0.295, 0.95], [-0.25, 0.36], [0.16, 0.36], [0.16, 0.4]];
function seat(out, x, floor, z, w, facing, bevel = 0.03) {
  profile(out, '#a3283a', CUSHION, x, floor, z, w, facing, bevel);
  profile(out, '#8e1f2f', BACK, x, floor, z, w, facing, bevel);
  profile(out, '#5b6169', SHELL, x, floor, z, w + 0.012, facing, 0);
}
function seatPair(out, x, floor, z, facing, aisle) { // aisle = sign of the side the aisle is on: grab handle there
  for (const o of [-0.215, 0.215]) seat(out, x + o, floor, z, 0.42, facing);
  box(out, '#3a3f46', x - 0.3, x + 0.3, floor, floor + 0.37, z - 0.05, z + 0.05);
  const bz = z - facing * -0.25, ax = x + aisle * 0.4;
  cyl(out, '#f0c419', 0.012, 0.13, ax, floor + 1.03, bz); cyl(out, '#f0c419', 0.012, 0.16, ax - aisle * 0.08, floor + 1.09, bz, 'x');
}
// seated bus driver; origin = the floor under the seat, facing -z
function driverModel() {
  const l = [], cap = (color, r, a, b) => {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), g = new THREE.CapsuleGeometry(r, d.length(), 2, 7);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    l.push(paint(g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), color));
  };
  const shirt = '#3f6fa8', skin = '#c68f6d', navy = '#1f2a3c';
  cap(shirt, 0.15, [-0.06, 0.66, 0.06], [-0.05, 1.0, 0.1]); cap(shirt, 0.15, [0.06, 0.66, 0.06], [0.05, 1.0, 0.1]);
  for (const s of [-1, 1]) {
    cap(navy, 0.08, [s * 0.1, 0.57, 0.02], [s * 0.13, 0.57, -0.4]); cap(navy, 0.06, [s * 0.13, 0.52, -0.42], [s * 0.13, 0.1, -0.44]);
    box(l, '#15161a', s * 0.13 - 0.05, s * 0.13 + 0.05, 0, 0.08, -0.62, -0.38);
    cap(shirt, 0.055, [s * 0.22, 1.05, 0.08], [s * 0.27, 0.82, -0.1]); cap(skin, 0.042, [s * 0.27, 0.82, -0.12], [s * 0.17, 0.84, -0.34]);
  }
  cap(skin, 0.055, [0, 1.1, 0.08], [0, 1.24, 0.07]);
  l.push(paint(new THREE.SphereGeometry(0.115, 10, 8).scale(0.88, 1.12, 1).translate(0, 1.36, 0.05), skin));
  l.push(paint(new THREE.SphereGeometry(0.124, 10, 5, 0, 6.2832, 0, 1.5).scale(0.92, 1, 1.02).translate(0, 1.39, 0.06), navy)); // cap
  box(l, navy, -0.075, 0.075, 1.405, 1.42, -0.17, -0.04);
  return merge(l);
}
function steeringWheelModel() { // axis = +y, tilted per instance
  const l = [paint(new THREE.TorusGeometry(0.23, 0.017, 6, 20).rotateX(Math.PI / 2), '#17181b')];
  cyl(l, '#24272c', 0.06, 0.05, 0, -0.01, 0, 'y', 10);
  for (const a of [0.5, 2.64, 4.71]) l.push(paint(new THREE.BoxGeometry(0.2, 0.014, 0.035).translate(0.12, 0, 0).rotateY(a), '#2b2e33'));
  return merge(l);
}
const lit = (list, k) => { const c = list[list.length - 1].attributes.color; for (let i = 0; i < c.array.length; i++) c.array[i] *= k; }; // brighter than white: reads as a lamp

function busModel() {
  const body = [], inner = [], glass = [], H = 3.02, hw = BUS_W / 2, red = '#c4141f', white = '#eceeef', blk = '#16181b', grey = '#9aa0a6';
  const zF = -BUS_L / 2, zB = BUS_L / 2, sill = 1.32, head = 2.45, doors = [[-5.15, -3.95], [0.35, 1.65]];
  const front = { skirt: grey, lower: white, upper: white, post: blk }, rear = { skirt: red, lower: red, upper: red, post: blk };
  sideWall(body, glass, 1, hw, zF + 0.3, 1.65, BUS_FLOOR, sill, head, H, doors, front, 1.5);
  sideWall(body, glass, -1, hw, zF + 0.3, 1.65, BUS_FLOOR, sill, head, H, [], front, 1.6);
  for (const sx of [-1, 1]) {
    sideWall(body, glass, sx, hw, 1.65, zB - 0.25, BUS_FLOOR, sill, head, H, [], rear, 1.5);
    // the red sawtooth sweep (left side only: on the right it would hang in the open middle door)
    for (let i = 0; i < 3 && sx < 0; i++) quad(body, red, ...(sx > 0 ? [[hw + 0.004, 0.45 + i * 0.29, 1.66], [hw + 0.004, 0.74 + i * 0.29, 1.66], [hw + 0.004, 0.74 + i * 0.29, 1.66], [hw + 0.004, 0.6 + i * 0.29, 1.1]] : [[-hw - 0.004, 0.6 + i * 0.29, 1.1], [-hw - 0.004, 0.74 + i * 0.29, 1.66], [-hw - 0.004, 0.74 + i * 0.29, 1.66], [-hw - 0.004, 0.45 + i * 0.29, 1.66]]));
    for (const z of [-3.2, 3.0]) { box(body, blk, sx * hw - 0.02, sx * hw + 0.015, 0.32, 1.06, z - 0.66, z + 0.66); } // wheel arches
    box(body, blk, sx * (hw + 0.22) - 0.07, sx * (hw + 0.22) + 0.07, 1.9, 2.25, zF + 0.05, zF + 0.2); // mirrors
    box(body, blk, sx * (hw + 0.1) - 0.14, sx * (hw + 0.1) + 0.14, 2.3, 2.36, zF + 0.1, zF + 0.18);
  }
  // roof with chamfered edges + pods
  const roof = [[-hw, H], [-hw + 0.18, H + 0.14], [hw - 0.18, H + 0.14], [hw, H]];
  loft(body, [{ z: zB, p: roof }, { z: zF, p: roof }], () => white);
  for (const z of [zF, zB]) quad(body, white, ...(z < 0 ? [[hw, H, z], [-hw, H, z], [-hw + 0.18, H + 0.14, z], [hw - 0.18, H + 0.14, z]] : [[-hw, H, z], [hw, H, z], [hw - 0.18, H + 0.14, z], [-hw + 0.18, H + 0.14, z]]));
  box(body, white, -0.95, 0.95, H + 0.14, H + 0.45, -1.6, 1.0); box(body, white, -0.9, 0.9, H + 0.14, H + 0.38, 2.4, 5.2);
  // front: windscreen, sign housing, bumper, lights
  box(body, white, -hw, hw, 0.45, 1.05, zF, zF + 0.3); box(body, blk, -hw, hw, 0.32, 0.55, zF - 0.08, zF + 0.3);
  box(body, blk, -hw, hw, 2.55, H, zF, zF + 0.28);
  for (const x of [-hw, -0.02, hw - 0.1]) box(body, blk, x, x + (x === -0.02 ? 0.06 : 0.1), 1.05, 2.55, zF, zF + (x === -0.02 ? 0.09 : 0.3));
  box(glass, '#1c2a33', -hw + 0.1, hw - 0.1, 1.05, 2.55, zF + 0.05, zF + 0.065);
  for (const sx of [-1, 1]) { box(body, '#fff6cf', sx * 0.95 - 0.17, sx * 0.95 + 0.17, 0.68, 0.84, zF - 0.012, zF + 0.01); box(body, '#ff2a20', sx * 1.05 - 0.1, sx * 1.05 + 0.1, 0.8, 1.25, zB - 0.01, zB + 0.012); box(body, '#ffb020', sx * 1.05 - 0.1, sx * 1.05 + 0.1, 1.3, 1.45, zB - 0.01, zB + 0.012); }
  // back
  box(body, red, -hw, hw, 0.5, 1.9, zB - 0.25, zB); box(body, red, -hw, hw, 2.55, H, zB - 0.25, zB);
  for (const sx of [-1, 1]) box(body, red, sx * hw - (sx > 0 ? 0.28 : 0), sx * hw + (sx < 0 ? 0.28 : 0), 1.9, 2.55, zB - 0.25, zB);
  box(glass, '#10161c', -hw + 0.28, hw - 0.28, 1.9, 2.55, zB - 0.08, zB - 0.065);
  box(body, blk, -hw, hw, 0.34, 0.55, zB - 0.02, zB + 0.07);
  // ---- interior: low floor to the middle door, one step up to the rear deck
  const F = BUS_FLOOR, RF = REAR_FLOOR, zi = zF + 0.3, zo = zB - 0.25, step = 1.95, ix = hw - 0.08, trim = '#c3c8cc', panel = '#dcdfe1', yel = '#f0c419';
  box(inner, '#4c5158', -hw + 0.06, hw - 0.06, 0.34, F, zi, step);
  box(inner, '#4c5158', -hw + 0.06, hw - 0.06, F, RF, step, zo);
  box(inner, '#6a7078', -0.3, 0.3, F, F + 0.004, zi + 0.2, step); box(inner, '#6a7078', -0.3, 0.3, RF, RF + 0.004, step + 0.06, zo - 0.6); // aisle
  box(inner, yel, -0.34, 0.34, RF - 0.03, RF + 0.006, step - 0.006, step + 0.05);
  box(inner, yel, 0.98, hw - 0.06, F, F + 0.006, 0.38, 1.62); box(inner, yel, 0.98, hw - 0.06, F, F + 0.006, -5.12, -3.98); // door sills
  box(inner, '#eceeef', -hw + 0.08, hw - 0.08, H - 0.05, H, zi, zo);
  for (const sx of [-1, 1]) {
    for (let z = zi + 0.5; z < zo - 0.9; z += 1.5) { box(inner, '#fff6e0', sx * 0.62 - 0.08, sx * 0.62 + 0.08, H - 0.085, H - 0.05, z, z + 1.25); lit(inner, 1.9); }
    // lining: panels under the windows, light covers on the window posts, coved panel over them
    const open = sx > 0 ? doors : [], x0 = sx * ix, x1 = sx * (ix - 0.02), xa = Math.min(x0, x1), xb = Math.max(x0, x1);
    let z = zi; for (const [a, b] of [...open, [zo, zo]]) { if (a > z) { box(inner, trim, xa, xb, F, sill + 0.01, z, a); box(inner, panel, xa, xb, head - 0.01, H - 0.04, z, a); box(inner, '#8b9298', Math.min(x0, sx * (ix - 0.05)), Math.max(x0, sx * (ix - 0.05)), sill - 0.005, sill + 0.02, z, a); } z = b; }
    const posts = []; for (const [a, b, n] of sx > 0 ? [[zi, -5.15, 1], [-3.95, 0.35, 3], [1.65, zo, 3]] : [[zi, 1.65, 5], [1.65, zo, 3]]) for (let i = 0; i <= n; i++) posts.push(clamp(a + (b - a) * i / n, a + 0.035, b - 0.035));
    for (const p of posts) box(inner, trim, Math.min(x1, sx * (hw - 0.05)), Math.max(x1, sx * (hw - 0.05)), sill, head, p - 0.073, p + 0.073);
    // front wheel boxes with a luggage rail on top
    box(inner, '#aab0b5', Math.min(sx * 0.6, sx * ix), Math.max(sx * 0.6, sx * ix), F, 0.98, -3.88, -2.52); box(inner, '#6f757c', Math.min(sx * 0.58, sx * ix), Math.max(sx * 0.58, sx * ix), 0.98, 1.0, -3.9, -2.5);
    for (const z of [-3.75, -2.65]) cyl(inner, yel, 0.014, 0.2, sx * 0.64, 1.1, z); cyl(inner, yel, 0.014, 1.1, sx * 0.64, 1.2, -3.2, 'z');
  }
  // seats: left / right rows, rear deck rows, back bench. The left bay ahead of z -0.45 is the open wheelchair space.
  for (const z of [-0.45, 0.4, 1.25]) seatPair(inner, -0.76, F, z, -1, 1);
  for (const z of [-1.95, -1.12, -0.29]) seatPair(inner, 0.76, F, z, -1, -1);
  for (const z of [2.42, 3.17, 3.92, 4.67]) for (const sx of [-1, 1]) seatPair(inner, sx * 0.76, RF, z, -1, -sx);
  for (const x of [-0.9, -0.45, 0, 0.45, 0.9]) seat(inner, x, RF, 5.44, 0.43, -1);
  box(inner, '#3a3f46', -1.12, 1.12, RF, RF + 0.37, 5.4, 5.7);
  for (const z of [-2.1, -1.55]) { box(inner, '#8e1f2f', -1.17, -1.11, F + 0.5, F + 0.92, z - 0.22, z + 0.22); box(inner, '#5b6169', -1.12, -1.09, F + 0.46, F + 0.95, z - 0.24, z + 0.24); } // folded flip seats
  cyl(inner, yel, 0.016, 1.4, -1.08, F + 1.08, -1.72, 'z');
  // stanchions, ceiling rails with straps, stop buttons
  const pole = (x, z, fl) => { cyl(inner, yel, 0.017, H - 0.05 - fl, x, (H - 0.05 + fl) / 2, z); box(inner, '#c4141f', x - 0.024, x + 0.024, fl + 1.12, fl + 1.2, z - 0.035, z - 0.012); };
  for (const [x, z] of [[-0.4, -2.45], [0.4, -2.45], [0.4, -0.9], [-0.4, 0.95], [0.52, 0.27], [0.52, 1.73]]) pole(x, z, F);
  for (const [x, z] of [[-0.4, 2.02], [0.4, 3.5], [-0.4, 4.25]]) pole(x, z, RF);
  for (const sx of [-1, 1]) {
    cyl(inner, yel, 0.015, 9.2, sx * 0.4, H - 0.5, 0.8, 'z');
    for (let z = -3.4; z < 5.2; z += 1.45) { cyl(inner, yel, 0.012, 0.45, sx * 0.4, H - 0.27, z); box(inner, '#2b2f35', sx * 0.4 - 0.012, sx * 0.4 + 0.012, H - 0.68, H - 0.5, z + 0.5, z + 0.53); box(inner, '#e8eaec', sx * 0.4 - 0.014, sx * 0.4 + 0.014, H - 0.73, H - 0.68, z + 0.45, z + 0.58); }
  }
  for (const z of [0.27, 1.73]) { cyl(inner, yel, 0.015, 0.62, 0.84, F + 0.95, z, 'x'); box(inner, '#aab0b5', 0.54, 1.17, F + 0.1, F + 0.55, z - 0.012, z + 0.012); box(glass, '#9fb4bc', 0.54, 1.17, F + 0.55, F + 0.93, z - 0.005, z + 0.005); } // door screens
  // driver's area: platform, seat, partition, low door, dash with instruments, fare box
  box(inner, '#33373d', -1.17, -0.24, F, F + 0.12, -5.68, -4.16);
  seat(inner, -0.65, F + 0.12, -4.62, 0.5, -1); box(inner, '#8e1f2f', -0.78, -0.52, F + 1.12, F + 1.34, -4.4, -4.34); box(inner, '#23262b', -0.8, -0.5, F + 0.12, F + 0.5, -4.75, -4.5);
  box(inner, '#aab0b5', -1.17, -0.3, F, 1.42, -4.2, -4.16); box(glass, '#9fb4bc', -1.17, -0.3, 1.42, 2.3, -4.19, -4.18); cyl(inner, yel, 0.017, H - 0.05 - F, -0.29, (H + F) / 2, -4.18);
  box(inner, '#aab0b5', -0.27, -0.24, F + 0.12, 1.22, -5.1, -4.2);
  profile(inner, '#2b2f35', [[-0.3, 0.42], [0, 0.42], [0, 1.16], [-0.06, 1.2], [-0.34, 1.08], [-0.34, 0.95]], -0.66, 0, -5.68, 1.02, -1, 0);
  profile(inner, '#202328', [[-0.14, 1.1], [0.02, 1.16], [-0.02, 1.33], [-0.07, 1.33]], -0.65, 0, -5.55, 0.5, -1, 0); // instrument hood
  const dial = (x, r, c, k) => { const g = new THREE.CylinderGeometry(r, r, 0.008, 14).rotateX(Math.PI / 2 - 0.55); inner.push(paint(g.translate(x, 1.225, -5.468), c)); lit(inner, k); };
  dial(-0.77, 0.062, '#e9edf0', 1.2); dial(-0.77, 0.05, '#15181c', 1); dial(-0.53, 0.062, '#e9edf0', 1.2); dial(-0.53, 0.05, '#15181c', 1);
  for (const [x, c] of [[-0.68, '#37d36b'], [-0.65, '#ffb020'], [-0.62, '#e03030']]) { box(inner, c, x - 0.01, x + 0.01, 1.2, 1.22, -5.475, -5.45); lit(inner, 1.6); }
  for (let i = 0; i < 6; i++) box(inner, i % 3 ? '#8b9298' : '#c4141f', -1.1 + i * 0.045, -1.075 + i * 0.045, 1.09, 1.12, -5.42, -5.38);
  cyl(inner, '#24272c', 0.035, 0.5, -0.65, 1.0, -5.3);
  box(inner, '#30343a', -0.12, 0.12, F, 1.25, -5.42, -5.2); box(inner, '#c9ced2', -0.11, 0.11, 1.25, 1.31, -5.41, -5.21); // fare box
  box(inner, panel, -hw + 0.09, hw - 0.09, 2.56, H - 0.04, zi - 0.03, zi + 0.02); // inside of the destination sign housing
  box(inner, trim, -hw + 0.09, hw - 0.09, RF, 1.89, zo - 0.03, zo); box(inner, panel, -hw + 0.09, hw - 0.09, 2.56, H - 0.04, zo - 0.03, zo);
  return { body: merge(body), inner: merge(inner), glass: merge(glass), doors };
}

// Train car: end car has the cab at -z (mirrored by rotating 180 degrees for the tail).
const CAR_DOORS = [[-3.4, -1.9], [3.4, 4.9]];
function trainCar(end, floor) {
  const body = [], inner = [], glass = [], hw = TRAIN_W / 2, red = '#c8131c', white = '#eef0f1', blk = '#121417', grey = '#565b61';
  const zF = -CAR_L / 2 + (end ? 3.2 : 0.18), zB = CAR_L / 2 - 0.18, sill = floor + 0.82, head = floor + 1.98, top = floor + 2.55;
  const cols = { skirt: grey, lower: white, upper: white, post: blk };
  for (const sx of [-1, 1]) {
    sideWall(body, glass, sx, hw, zF, zB, floor, sill, head, top, CAR_DOORS, cols, 1.7);
    box(body, red, sx * hw - 0.02, sx * hw + 0.008, floor + 0.12, floor + 0.2, zF, -3.4);
    box(body, red, sx * hw - 0.02, sx * hw + 0.008, floor + 0.12, floor + 0.2, -1.9, 3.4);
  }
  const roof = [[-hw, top], [-hw + 0.3, top + 0.34], [hw - 0.3, top + 0.34], [hw, top]];
  loft(body, [{ z: zB, p: roof }, { z: zF, p: roof }], () => white);
  for (const [a, b] of [[zF + 1, zF + 4.5], [1.5, zB - 1]]) box(body, '#8b9096', -1.0, 1.0, top + 0.34, top + 0.6, a, b); // roof units
  // under floor + bogies + wheels (rail head = y 0)
  box(body, '#2a2d31', -hw + 0.25, hw - 0.25, 0.42, floor - 0.1, zF + 3.5, zB - 3.5);
  for (const z of [end ? zF + 1.4 : -CAR_L / 2 + 2.3, CAR_L / 2 - 2.3]) {
    box(body, '#1d1f22', -1.0, 1.0, 0.3, floor - 0.12, z - 1.5, z + 1.5);
    for (const dz of [-0.85, 0.85]) for (const sx of [-1, 1]) cyl(body, '#3c3f43', 0.38, 0.14, sx * 0.74, 0.38, z + dz, 'x', 10);
  }
  // gangway bellows
  for (const z of end ? [zB] : [zF, zB]) { const d = Math.sign(z); box(body, '#1c1d20', -0.95, 0.95, floor - 0.1, floor + 2.2, Math.min(z, z + d * 0.19), Math.max(z, z + d * 0.19)); }
  if (end) { // lofted red nose with a black wrap-around windscreen
    const zT = -CAR_L / 2;
    const sec = (z, w, yb, ys, yt) => ({ z, p: [[-w, yb], [-w, ys], [-w * 0.93, (ys + yt) / 2 + 0.2], [-w * 0.55, yt], [w * 0.55, yt], [w * 0.93, (ys + yt) / 2 + 0.2], [w, ys], [w, yb]] });
    const rings = [sec(zF, hw, 0.45, head, top + 0.34), sec(zF - 0.9, hw - 0.04, 0.45, floor + 1.8, top + 0.22), sec(zF - 2.0, hw - 0.2, 0.5, floor + 1.05, floor + 2.25), sec(zF - 2.8, hw - 0.42, 0.55, floor + 0.62, floor + 1.15), sec(zT, hw - 0.62, 0.6, floor + 0.3, floor + 0.62)];
    loft(body, rings, (k, i) => (k === 1 && i >= 1 && i <= 5) || (k === 2 && i >= 2 && i <= 4) ? '#0b1116' : (k === 0 && (i === 2 || i === 3 || i === 4)) ? blk : red);
    const f = rings[4].p; // nose face
    quad(body, red, [f[7][0], f[7][1], zT], [f[0][0], f[0][1], zT], [f[1][0], f[1][1], zT], [f[6][0], f[6][1], zT]);
    quad(body, red, [f[6][0], f[6][1], zT], [f[1][0], f[1][1], zT], [f[3][0], f[3][1], zT], [f[4][0], f[4][1], zT]);
    for (const sx of [-1, 1]) {
      box(body, '#fff6d8', sx * 0.56 - 0.16, sx * 0.56 + 0.16, floor + 0.12, floor + 0.24, zT - 0.015, zT + 0.04);
      // white sawtooth boundary running back from the red cab, and the cab side window
      for (let i = 0; i < 3; i++) box(body, red, sx * hw - 0.02, sx * hw + 0.012 + i * 0.001, floor + 0.2 + i * 0.5, floor + 0.7 + i * 0.5 - (i === 2 ? 0.05 : 0), zF, zF + 1.5 - i * 0.45);
      box(body, blk, sx * hw - 0.02, sx * hw + 0.02, sill + 0.05, head - 0.1, zF + 0.12, zF + 0.75);
    }
    box(body, '#23262a', -0.55, 0.55, 0.45, 0.85, zT - 0.35, zT + 0.2); // coupler
    box(body, grey, -1.1, 1.1, 0.28, 0.55, zF - 1.9, zF);
  }
  // interior
  box(inner, '#484c53', -hw + 0.06, hw - 0.06, floor - 0.08, floor, zF, zB);
  box(inner, '#dde0e2', -hw + 0.08, hw - 0.08, top - 0.05, top, zF, zB);
  for (const sx of [-1, 1]) {
    box(inner, '#fff6e0', sx * 0.55 - 0.08, sx * 0.55 + 0.08, top - 0.07, top - 0.05, zF + 0.5, zB - 0.5); lit(inner, 1.9);
    const xa = sx > 0 ? hw - 0.1 : -hw + 0.08, xb = sx > 0 ? hw - 0.08 : -hw + 0.1; let z = zF; // lining and light window-post covers
    for (const [a, b] of [...CAR_DOORS, [zB, zB]]) {
      box(inner, '#c3c8cc', xa, xb, floor, sill + 0.01, z, a); box(inner, '#dcdfe1', xa, xb, head - 0.01, top - 0.04, z, a);
      const n = Math.max(1, Math.round((a - z) / 1.7)); for (let i = 0; i <= n; i++) { const c = clamp(z + (a - z) * i / n, z + 0.035, a - 0.035); box(inner, '#c3c8cc', Math.min(xa, sx * (hw - 0.05)), Math.max(xb, sx * (hw - 0.05)), sill, head, c - 0.073, c + 0.073); }
      z = b;
    }
  }
  for (const z of [-7.4, -6.4, -5.4, -4.4, -0.9, 0.1, 1.5, 2.5, 5.9, 6.9, 7.9]) {
    if (z < zF + 0.4 || z > zB - 0.3) continue;
    for (const sx of [-1, 1]) { seat(inner, sx * 0.87, floor, z, 0.82, z === 0.1 || z === 2.5 || z === 6.9 ? 1 : -1, 0); box(inner, '#3a3f46', sx * 0.87 - 0.3, sx * 0.87 + 0.3, floor, floor + 0.37, z - 0.05, z + 0.05); }
  }
  for (const [a, b] of CAR_DOORS) for (const sx of [-1, 1]) for (const z of [a - 0.1, b + 0.1]) cyl(inner, '#e8b81a', 0.025, 2.5, sx * 0.62, floor + 1.25, z);
  if (end) box(inner, '#cfd3d6', -hw + 0.08, hw - 0.08, floor, top, zF, zF + 0.08); // cab wall
  return { body: merge(body), inner: merge(inner), glass: merge(glass) };
}

function doorModel() { // unit leaf: width 1 (z), height 1 (y), origin bottom centre; scaled per instance
  const f = [], g = [];
  box(f, '#d9dcde', -0.025, 0.025, 0, 0.24, -0.5, 0.5); box(f, '#d9dcde', -0.025, 0.025, 0.93, 1, -0.5, 0.5);
  for (const z of [-0.5, 0.38]) box(f, '#1b1d20', -0.027, 0.027, 0.24, 0.93, z, z + 0.12);
  box(g, '#24333c', -0.005, 0.005, 0.24, 0.93, -0.38, 0.38);
  return { frame: merge(f), glass: merge(g) };
}
function wheelModel() {
  const l = [];
  cyl(l, '#15161a', 0.5, 0.34, 0, 0, 0, 'x', 14); cyl(l, '#b9bec3', 0.27, 0.36, 0, 0, 0, 'x', 10);
  for (let i = 0; i < 3; i++) l.push(paint(new THREE.BoxGeometry(0.375, 0.07, 0.46).rotateX(i * Math.PI / 3), '#6f747a'));
  return merge(l);
}
function signTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#0c0d0f'; g.fillRect(0, 0, 512, 64); g.fillStyle = '#ffb533'; g.font = 'bold 44px Arial, sans-serif'; g.fillText('CAMPUS LOOP', 256, 34);
  g.fillStyle = '#c4141f'; g.fillRect(0, 64, 512, 64); g.fillStyle = '#ffffff'; g.font = 'bold 42px Arial, sans-serif'; g.fillText('BUS  STOP', 256, 98);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function signPlane(w, h, row) {
  const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * 0.5 + (row ? 0 : 0.5));
  return g;
}

// ---------------------------------------------------------------- tunnel portals
// Cuts data.rail at both portals (ground.js then lays ballast and rails only up to the headwall) and bridges the cutting
// behind them, so the hill really runs over the track. bores = { N|S: { p, d (into the hill), lat, y } }
let bores = null;
const smooth01 = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export function prepare(ctx) {
  const { data, terrain } = ctx, Ht = (x, z) => terrain.heightAt(x, z);
  bores = {};
  for (const [k, P] of Object.entries(PORTALS)) {
    const way = data.rail.find(r => r.id === P.way); if (!way) continue;
    let best = null;
    for (let i = 1; i < way.pts.length; i++) { const f = project(P.at[0], P.at[1], way.pts[i - 1], way.pts[i]), d = d2(f, P.at); if (!best || d < best.d) best = { d, i, f }; }
    const a = way.pts[best.i - 1], b = way.pts[best.i], l = d2(a, b), d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], p = best.f, lat = [-d[1], d[0]];
    way.pts = [...way.pts.slice(0, best.i).filter(q => d2(q, p) > 0.5), p];
    data.rail = data.rail.filter(r => !P.gone.includes(r.id));
    const at = (l2, dep) => [p[0] + lat[0] * l2 + d[0] * dep, p[1] + lat[1] * l2 + d[1] * dep];
    const y = Ht(...at(0, -14)) + (Ht(...at(0, -2)) - Ht(...at(0, -14))) * 0.5;
    bores[k] = { p, d, lat, y, at };
    for (const ar of data.areas) if (ar.kind === 'railway' && ar.outer.some(q => (q[0] - p[0]) * d[0] + (q[1] - p[1]) * d[1] > 3 && d2(q, p) < 400)) { // the mapped rail bed stops at the headwall
      const side = q => -0.4 - (q[0] - p[0]) * d[0] - (q[1] - p[1]) * d[1], out = [];
      ar.outer.forEach((q, i) => { const r = ar.outer[(i + 1) % ar.outer.length], u = side(q), v = side(r); if (u >= 0) out.push(q); if ((u >= 0) !== (v >= 0)) { const t = u / (u - v); out.push([q[0] + (r[0] - q[0]) * t, q[1] + (r[1] - q[1]) * t]); } });
      ar.outer = out;
    }
    data.areas = data.areas.filter(ar => ar.kind !== 'railway' || ar.outer.length > 2);
    // new heights are worked out for every grid node first, then written
    const c = terrain.cell, B = terrain.bounds, D = 420, W = 24, set = [];
    const cen = at(0, D / 2), R = D / 2 + 40;
    for (let z = B.z0 + Math.ceil((Math.max(B.z0, cen[1] - R) - B.z0) / c) * c; z <= Math.min(B.z1, cen[1] + R); z += c)
      for (let x = B.x0 + Math.ceil((Math.max(B.x0, cen[0] - R) - B.x0) / c) * c; x <= Math.min(B.x1, cen[0] + R); x += c) {
        const ex = x - p[0], ez = z - p[1], dep = ex * d[0] + ez * d[1], L = ex * lat[0] + ez * lat[1], al = Math.abs(L);
        if (dep > -8 && dep <= 1.3 && al < 4.6) { set.push([x, z, y]); continue; } // level track bed up to the wall
        if (dep <= 1.3 || dep > D || al > W) continue;
        const h = Ht(x, z), l0 = Ht(...at(-W, dep)), l1 = Ht(...at(W, dep)), u = (L + W) / (2 * W);
        const over = y + 6.4, cover = Math.max(0, over - (l0 + (l1 - l0) * u)) * (1 - smooth01((al - 8) / 14)) * (1 - smooth01((dep - BORE - 6) / 20));
        const f = al < 8.5 ? 1 : smooth01((dep - 1.3) / (2 + Math.min(1, (al - 8.5) / 4) * 9));
        const t = Math.max(h, l0 + (l1 - l0) * u + cover);
        if (t > h + 0.02) set.push([x, z, h + (t - h) * f]);
      }
    for (const [x, z, h] of set) terrain.flatten([[x - 0.5, z - 0.5], [x + 0.5, z - 0.5], [x + 0.5, z + 0.5], [x - 0.5, z + 0.5]], h);
  }
}
// Portals and bores: concrete headwall with coping, wing walls and guard rail; a lined dark bore with lamps and track. Seen
// from outside, multiply-blended curtains darken the bore until a black one (18 m in) swallows the train.
function buildPortals(ctx, group, low) {
  const conc = [], bore = [], veil = [], { colliders, terrain, scene } = ctx;
  for (const b of Object.values(bores || {})) {
    const { y, at, d, lat } = b, top = y + 7.1, X = new THREE.Vector3(lat[0], 0, lat[1]), basis = new THREE.Matrix4().makeBasis(X, new THREE.Vector3(0, 1, 0), new THREE.Vector3(-d[0], 0, -d[1]).multiplyScalar(-1));
    if (basis.determinant() < 0) basis.makeBasis(X.negate(), new THREE.Vector3(0, 1, 0), new THREE.Vector3(d[0], 0, d[1]));
    const put = (list, color, l0, l1, y0, y1, e0, e1, uv) => {
      const w = l1 - l0, h = y1 - y0, t = e1 - e0, g0 = new THREE.BoxGeometry(w, h, t), U = g0.attributes.uv;
      const dims = [[t, h], [t, h], [w, t], [w, t], [w, h], [w, h]]; for (let i = 0; i < 24; i++) { const m = dims[i >> 2]; U.setXY(i, U.getX(i) * m[0], U.getY(i) * m[1]); }
      const q = at((l0 + l1) / 2, (e0 + e1) / 2), g = g0.toNonIndexed().applyMatrix4(basis).translate(q[0], (y0 + y1) / 2, q[1]), keep = g.attributes.uv; // the wall texture is in metres
      const p = paint(g, color); if (uv) p.setAttribute('uv', keep); list.push(p);
    };
    const C = (c, ...a) => put(conc, c, ...a, true), W = 8;
    for (const s of [-1, 1]) {
      const m = (a, e) => s > 0 ? [a, e] : [-e, -a];
      C('#c9c7c0', ...m(BORE_W + 0.25, W), y - 1.5, top, -0.6, 0.9);
      C('#b9b7b0', ...m(BORE_W, BORE_W + 0.5), y - 0.5, y + BORE_H, -0.75, 1.2); // portal frame, proud of the wall
      C('#c0beb7', ...m(5.9, 6.5), y - 1.5, top - 0.4, -0.95, -0.55);            // buttress
      // wing wall stepping down along the cutting, splayed 20 degrees
      const n = 7;
      for (let i = 0; i < n; i++) {
        const t0 = i * 2.2, l = W - 0.5 + (t0 + 1.1) * 0.36, gh = Math.max(terrain.heightAt(...at(s * (l + 1.6), -0.6 - t0)), terrain.heightAt(...at(s * (l + 1.6), -2.8 - t0)));
        const wt = clamp(gh + 0.35, y + 0.8, top - 0.6 * (i + 1) * 0.6);
        C('#c4c2bb', ...m(l - 0.45, l + 0.45), y - 1.5, wt, -2.85 - t0, -0.6 - t0); C('#aeaca5', ...m(l - 0.55, l + 0.55), wt, wt + 0.14, -2.87 - t0, -0.58 - t0);
        const A = at(s * (l - 0.45), -2.85 - t0), B2 = at(s * (l + 0.45), -2.85 - t0), C2 = at(s * (l + 0.45), -0.6 - t0), D2 = at(s * (l - 0.45), -0.6 - t0);
        colliders.addPolygon([A, B2, C2, D2], y - 1.5, wt);
      }
      colliders.addPolygon([at(s * BORE_W, -0.6), at(s * W, -0.6), at(s * W, 0.9), at(s * BORE_W, 0.9)], y - 1.5, top + 1);
    }
    C('#c9c7c0', -BORE_W - 0.25, BORE_W + 0.25, y + BORE_H, top, -0.6, 0.9);
    C('#b9b7b0', -BORE_W - 0.5, BORE_W + 0.5, y + BORE_H, y + BORE_H + 0.5, -0.75, 1.2);
    C('#a8a69f', -W - 0.2, W + 0.2, top, top + 0.3, -0.8, 1.05);
    C('#9a988f', -W, W, y + BORE_H + 0.35, y + 6.35, 0.9, 5.2);                 // roof slab behind the wall
    for (const s of [-1, 1]) C('#9a988f', ...(s > 0 ? [BORE_W + 0.05, W] : [-W, -BORE_W - 0.05]), y - 1, y + 6.35, 0.9, 1.3);
    for (let l = -W; l <= W + 0.01; l += 2) put(conc, '#22262a', l - 0.03, l + 0.03, top + 0.3, top + 1.35, 0, 0.06, true); // guard rail
    for (const h of [0.75, 1.3]) put(conc, '#22262a', -W, W, top + h, top + h + 0.05, 0, 0.06, true);
    colliders.addPolygon([at(-BORE_W - 0.2, 0.7), at(BORE_W + 0.2, 0.7), at(BORE_W + 0.2, 3), at(-BORE_W - 0.2, 3)], y - 1.5, y + BORE_H); // nobody walks or drives into the tunnel (trains ignore colliders)
    // the bore
    const v = (l, dep, h) => { const q = at(l, dep); return [q[0], y + h, q[1]]; }, dbl = [];
    const strip = (l0, h0, l1, h1, tint, K) => {
      for (let k = 0; k < K; k++) { // brighter near the lamps and near daylight
        const e0 = -0.5 + (BORE + 0.5) * k / K, e1 = -0.5 + (BORE + 0.5) * (k + 1) / K, sh = e => 0.045 + 0.4 * Math.exp(-Math.max(0, e) / 5) + 0.12 * (0.5 + 0.5 * Math.cos(e / 9 * 2 * Math.PI)), a = sh(e0), c = sh(e1);
        const pos = [...v(l0, e0, h0), ...v(l1, e0, h1), ...v(l1, e1, h1), ...v(l0, e0, h0), ...v(l1, e1, h1), ...v(l0, e1, h0)], cs = [a, a, c, a, c, c].flatMap(q => tint.map(t => t * q));
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3)); dbl.push(g);
      }
    };
    const K = 52, w = BORE_W, h = BORE_H, wall = [1, 0.95, 0.86], floor = [0.62, 0.58, 0.52];
    strip(-w, 0.03, w, 0.03, floor, K);
    for (const s of [-1, 1]) { strip(s * w, 0, s * w, 1.1, wall.map(q => q * 0.8), K); strip(s * w, 1.1, s * w, h - 0.9, wall, K); strip(s * w, h - 0.9, s * (w - 0.9), h, wall, K); }
    strip(-w + 0.9, h, w - 0.9, h, wall.map(q => q * 0.7), K);
    bore.push(...dbl);
    const B = (c, k, ...a) => { const l = []; put(l, c, ...a); lit(l, k); l[0].deleteAttribute('normal'); bore.push(l[0]); };
    for (const o of [-0.75, 0.75]) B('#5b5d60', 1, o - 0.04, o + 0.04, 0.1 + y, 0.255 + y, 0, BORE);
    for (let e = 1; e < (low ? 30 : 60); e += 1.4) B('#3a3732', 1, -1.3, 1.3, y + 0.03, y + 0.12, e, e + 0.28);
    for (let e = 9; e < BORE - 1; e += 9) for (const s of [-1, 1]) B('#ffdf9c', 3, s * (w - 0.06) - 0.05, s * (w - 0.06) + 0.05, y + 2.75, y + 2.9, e - 0.55, e + 0.55);
    for (const s of [-1, 1]) B('#24231f', 1, s * (w - 0.05) - 0.05, s * (w - 0.05) + 0.05, y + 1.55, y + 1.62, 2, BORE); // cable tray
    B('#020202', 1, -w, w, y, y + h, BORE - 0.1, BORE);
    for (const [e, k] of [[2.5, 0.8], [4.5, 0.75], [6.5, 0.7], [8.5, 0.65], [10.5, 0.6], [12.5, 0.55], [14.5, 0.5], [18, 0]]) {
      const g = new THREE.BufferGeometry(), a = v(-w, e, 0), b2 = v(w, e, 0), c = v(w, e, h), f = v(-w, e, h);
      g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b2, ...c, ...a, ...c, ...f], 3)); // front faces the daylight
      g.setAttribute('color', new THREE.Float32BufferAttribute(Array(18).fill(k), 3)); veil.push(g);
    }
    // open the hill mesh where the bore goes through it (the slope from the track bed up to the top crosses the opening)
    scene.traverse(o => {
      if (!o.isMesh || !o.name.startsWith('ground') || !o.geometry.index) return;
      const ix = o.geometry.index, p = o.geometry.attributes.position, L = i => (p.getX(i) - b.p[0]) * lat[0] + (p.getZ(i) - b.p[1]) * lat[1], E2 = i => (p.getX(i) - b.p[0]) * d[0] + (p.getZ(i) - b.p[1]) * d[1];
      let hit = false;
      for (let t = 0; t < ix.count; t += 3) {
        const q = [ix.getX(t), ix.getX(t + 1), ix.getX(t + 2)];
        if (Math.abs(p.getX(q[0]) - b.p[0]) > 110 || Math.abs(p.getZ(q[0]) - b.p[1]) > 110) continue;
        const ys = q.map(i => p.getY(i)); if (Math.max(...ys) < y + 0.3 || Math.min(...ys) > y + BORE_H + 0.2) continue;
        const ls = q.map(L), es = q.map(E2); let inn = false;
        for (let i = 0; i <= 6 && !inn; i++) for (let j = 0; j <= 6 - i; j++) { const u = i / 6, w2 = j / 6, k = 1 - u - w2; const l = ls[0] * k + ls[1] * u + ls[2] * w2, e = es[0] * k + es[1] * u + es[2] * w2, yy = ys[0] * k + ys[1] * u + ys[2] * w2; if (Math.abs(l) < BORE_W && e > -1 && e < BORE && yy > y + 0.06 && yy < y + BORE_H + 0.1) { inn = true; break; } }
        if (inn) { ix.setX(t + 1, q[0]); ix.setX(t + 2, q[0]); hit = true; }
      }
      if (hit) ix.needsUpdate = true;
    });
  }
  if (!conc.length) return { veil: null };
  const mesh = (l, m, order) => { const o = new THREE.Mesh(merge(l), m); o.renderOrder = order; o.userData.noChunk = true; group.add(o); return o; };
  const cm = mesh(conc, new THREE.MeshStandardMaterial({ ...pbr('concrete'), vertexColors: true }), 0); cm.castShadow = cm.receiveShadow = true;
  for (const g of bore) if (!g.attributes.color) paint(g, '#000');
  mesh(bore, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }), -3);
  // in the opaque pass (transparent: false) so it works on the solid train; drawn after bore and trains, before everything else
  return { veil: mesh(veil, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor }), -1) };
}

export function build(ctx) {
  const { scene, data, colliders, terrain, quality } = ctx;
  const ground = createGround(terrain, ctx.floors);
  const H = (x, z) => terrain.heightAt(x, z);
  const low = quality?.level === 'low';
  const roads = new Map(data.roads.map(r => [r.id, r])), rails = new Map(data.rail.map(r => [r.id, r]));

  // ---------------- materials
  const paintMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: low ? 0.6 : 0.34, metalness: 0.15 });
  const innerMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#2a2a2a' });
  const glassMat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.3, roughness: 0.06, metalness: 0.7, depthWrite: false, side: THREE.DoubleSide });
  const cabinGlass = new THREE.MeshStandardMaterial({ color: '#cfe4ea', transparent: true, opacity: 0.12, roughness: 0.05, metalness: 0, depthWrite: false }); // seen from a seat
  const signMat = new THREE.MeshBasicMaterial({ map: signTexture(), side: THREE.DoubleSide });

  const group = new THREE.Group(); group.name = 'transit'; scene.add(group);
  const inst = (geo, mat, n, shadow = false) => {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(m); return m;
  };
  const M = new THREE.Matrix4(), L = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), V = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1);
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0), QW = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  const pose = (out, x, y, z, yaw, pitch) => out.compose(V.set(x, y, z), Q.setFromEuler(E.set(pitch, yaw, 0)), S.set(1, 1, 1));
  const local = (out, x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0) => out.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, 0)), S.set(sx, sy, sz));

  // ---------------- bus path
  const raw = stitch(LOOP, roads, true);
  const centre = smooth(resample([...raw, raw[0]], 1).slice(0, -1), 4, 2, true);
  const off = centre.map((p, i) => {
    const n = centre.length, a = centre[(i - 2 + n) % n], b = centre[(i + 2) % n], l = d2(a, b) || 1;
    return [p[0] - (b[1] - a[1]) / l * LANE, p[1] + (b[0] - a[0]) / l * LANE, p[2]];
  });
  const rough = smooth(resample([...off, off[0]], 1).slice(0, -1).filter((p, i, a) => !i || d2(p, a[i - 1]) > 0.15), 2, 1, true);
  const segs = roadSegments(data.roads);
  const lane = fitTurns(rough, raw, segs);
  const bus = makePath(lane, true);
  { // heights: follow the surface continuously (bridge decks, the passage floor)
    let y = H(lane[0][0], lane[0][1]);
    for (let pass = 0; pass < 2; pass++) lane.forEach((p, i) => { y = ground.groundAt(p[0], p[1], y); bus.y[i] = y; });
    const src = bus.y.slice(), n = src.length;
    for (let i = 0; i < n; i++) { let t = 0; for (let k = -3; k <= 3; k++) t += src[(i + k + n) % n]; bus.y[i] = t / 7; }
  }
  // curve speed limits, then a backward braking pass
  const vlim = new Float32Array(lane.length);
  {
    const a = {}, b = {}, c = {};
    lane.forEach((p, i) => {
      bus.at(bus.s[i] - 5, a); bus.at(bus.s[i], b); bus.at(bus.s[i] + 5, c);
      let th = Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z);
      th = Math.abs(Math.atan2(Math.sin(th), Math.cos(th)));
      vlim[i] = clamp(Math.sqrt(1.5 * 5 / Math.max(th, 1e-3)), 2.6, BUS_VMAX);
    });
    for (let pass = 0; pass < 2; pass++) for (let i = lane.length - 1; i >= 0; i--) {
      const j = (i + 1) % lane.length, ds = d2(lane[i], lane[j]);
      vlim[i] = Math.min(vlim[i], Math.sqrt(vlim[j] ** 2 + 2 * 1.0 * ds));
    }
  }
  // stops: every pass of the loop that has the stop on its right-hand side
  const stops = [];
  for (const st of STOPS) {
    const hits = [];
    for (let i = 0; i < lane.length; i++) {
      const a = lane[i], b = lane[(i + 1) % lane.length], dx = st.x - a[0], dz = st.z - a[1], d = Math.hypot(dx, dz);
      const tx = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(tx, tz) || 1;
      const right = (-tz * dx + tx * dz) / l, along = (tx * dx + tz * dz) / l;
      if (d < 26 && Math.abs(along) < 1 && right > -6) {
        const last = hits[hits.length - 1];
        if (last && Math.abs(bus.s[i] - last.s) < 40) { if (d < last.d) Object.assign(last, { s: bus.s[i], d }); }
        else hits.push({ s: bus.s[i], d });
      }
    }
    for (const h of hits) stops.push({ ...st, s: h.s });
  }
  stops.sort((a, b) => a.s - b.s);

  // ---------------- shelters + stop poles (static)
  {
    const solid = [], glass = [], signs = [];
    const frame = '#2e3338';
    const shelter = (cx, cz, ux, uz, len, depth) => { // long axis u, open side = v+ (towards the road)
      const vx = -uz, vz = ux, y = H(cx, cz), ang = Math.atan2(-uz, ux);
      const P = (u, v) => [cx + ux * u + vx * v, cz + uz * u + vz * v];
      const put = (list, color, u, v, y0, y1, w, d) => { const q = P(u, v), g = new THREE.BoxGeometry(w, y1 - y0, d); g.rotateY(ang); g.translate(q[0], (y0 + y1) / 2, q[1]); list.push(paint(g, color)); };
      const wall = (u0, v0, u1, v1) => colliders.addPolygon([P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)], y - 1, y + 2.7);
      const n = Math.max(1, Math.round(len / 2.2)), hd = depth / 2, hl = len / 2;
      for (let i = 0; i <= n; i++) {
        const u = -hl + len * i / n;
        put(solid, frame, u, -hd, y - 0.4, y + 2.55, 0.09, 0.09);
        put(solid, frame, u, hd - 0.15, y - 0.4, y + 2.62, 0.09, 0.09);
        put(solid, frame, u, 0, y + 2.55, y + 2.63, 0.07, depth);
      }
      put(solid, '#d7dadc', 0, 0, y + 2.63, y + 2.74, len + 0.5, depth + 0.45);
      put(solid, '#c4141f', 0, hd + 0.23, y + 2.6, y + 2.77, len + 0.5, 0.03);
      put(glass, '#9fc4cf', 0, -hd, y + 0.25, y + 2.3, len, 0.02);
      for (const su of [-1, 1]) { put(glass, '#9fc4cf', su * hl, -0.2, y + 0.25, y + 2.3, 0.02, depth - 0.5); wall(su * hl - 0.06, -hd, su * hl + 0.06, hd - 0.45); }
      for (const h of [0.25, 2.3]) put(solid, frame, 0, -hd, y + h, y + h + 0.05, len, 0.06);
      put(solid, '#8a5a34', 0, -hd + 0.42, y + 0.45, y + 0.52, len * 0.55, 0.4);
      for (const su of [-1, 1]) put(solid, frame, su * len * 0.22, -hd + 0.42, y - 0.3, y + 0.45, 0.07, 0.34);
      put(solid, '#e9e6da', hl - 0.7, -hd + 0.06, y + 0.95, y + 1.85, 0.8, 0.04); // map panel
      wall(-hl, -hd - 0.06, hl, -hd + 0.06);
    };
    const pole = (x, z, ux, uz) => {
      const y = H(x, z);
      cyl(solid, '#9aa0a6', 0.045, 3.0, x, y + 1.2, z);
      const g = signPlane(0.75, 0.24, 1); g.rotateY(Math.atan2(-uz, ux) + Math.PI / 2); g.translate(x, y + 2.72, z);
      signs.push(g);
      colliders.addCircle(x, z, 0.08, y - 1, y + 3);
    };
    const inBuilding = (x, z) => data.buildings.some(b => b.id !== 1232301319 && inside(x, z, b.outer));
    const done = new Set();
    for (const st of stops) {
      if (done.has(st.name)) continue; done.add(st.name);
      const p = bus.at(st.s, {}), q = bus.at(st.s + 2, {}), l = Math.hypot(q.x - p.x, q.z - p.z) || 1;
      const ux = (q.x - p.x) / l, uz = (q.z - p.z) / l, rx = -uz, rz = ux;
      if (st.shelter === 'main') { // the Campus Ave shelter is the OSM footprint itself
        const b = data.buildings.find(o => o.id === 1232301319);
        if (b) {
          const xs = b.outer.map(o => o[0]), zs = b.outer.map(o => o[1]);
          const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
          shelter((x0 + x1) / 2, (z0 + z1) / 2, 0, -1, z1 - z0, x1 - x0); // open towards the road (east)
          pole(x1 + 0.6, z0 - 1.2, ux, uz);
        }
        continue;
      }
      // pole at the curb beside where the front door stops
      const px = p.x + ux * 5.4 + rx * 3.0, pz = p.z + uz * 5.4 + rz * 3.0;
      if (!inBuilding(px, pz)) pole(px, pz, ux, uz);
      const sx = p.x + rx * 4.6, sz = p.z + rz * 4.6;
      if (st.shelter && !inBuilding(sx, sz) && !inBuilding(sx + ux * 2, sz + uz * 2)) shelter(sx, sz, -ux, -uz, 4.4, 1.7);
    }
    const add = (geos, mat, cast) => { if (!geos.length) return; const m = new THREE.Mesh(merge(geos), mat); m.castShadow = cast; m.receiveShadow = true; group.add(m); };
    add(solid, paintMat, true); add(glass, glassMat, false); add(signs, signMat, false);
  }

  // ---------------- rail paths
  // where the lidar track centre line runs too close to a platform (OSM ring), ease it away from the edge
  const rings = PLATFORMS.map(id => data.areas.find(a => a.id === id)?.outer).filter(Boolean);
  const clearPlatforms = (pts, side) => { // side 0 = west platform (track on its east), 1 = east platform
    const ring = rings[side]; if (!ring) return;
    const need = pts.map(([x, z]) => {
      let edge = null;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[j], b = ring[i];
        if (z < Math.min(a[1], b[1]) || z > Math.max(a[1], b[1]) || Math.abs(b[1] - a[1]) < 0.5) continue;
        const X = a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]);
        if (edge === null || (side ? X < edge : X > edge)) edge = X;
      }
      if (edge === null || Math.abs(x - edge) > 6) return 0;
      return Math.max(0, EDGE_CLEAR - (side ? edge - x : x - edge));
    });
    const wide = need.map((_, i) => { let m = 0; for (let k = -6; k <= 6; k++) m = Math.max(m, need[i + k] || 0); return m; });
    pts.forEach((p, i) => { let t = 0; for (let k = -4; k <= 4; k++) t += wide[i + k] || 0; p[0] += (side ? -1 : 1) * t / 9; });
  };
  const railPath = (ids, side) => {
    let pts = stitch(ids, rails, false);
    // straight on through the bore at both ends
    const far = b => [b.p[0] + b.d[0] * BORE, b.p[1] + b.d[1] * BORE, { id: 'bore' }];
    if (bores?.N && bores?.S) pts = side ? [far(bores.S), ...pts, far(bores.N)] : [far(bores.N), ...pts, far(bores.S)];
    const eased = smooth(resample(pts, 2), 3, 2, false);
    clearPlatforms(eased, side);
    const path = makePath(eased, false);
    const inBore = p => { for (const b of Object.values(bores || {})) if ((p[0] - b.p[0]) * b.d[0] + (p[1] - b.p[1]) * b.d[1] > -9 && Math.hypot(p[0] - b.p[0], p[1] - b.p[1]) < BORE + 5) return b; return null; };
    let y = null;
    path.pts.forEach((p, i) => { const b = inBore(p); y = b ? b.y + 0.05 : ground.groundAt(p[0], p[1], y ?? H(p[0], p[1])); path.y[i] = y + 0.2; });
    const src = path.y.slice(), n = src.length;
    for (let i = 0; i < n; i++) { const r = Math.min(5, i, n - 1 - i); let t = 0; for (let k = -r; k <= r; k++) t += src[i + k]; path.y[i] = t / (2 * r + 1); }
    return path;
  };
  const platforms = PLATFORMS.map(id => data.areas.find(a => a.id === id)).filter(Boolean).map(a => {
    const xs = a.outer.map(o => o[0]), zs = a.outer.map(o => o[1]);
    const cx = xs.reduce((s, v) => s + v, 0) / xs.length, cz = zs.reduce((s, v) => s + v, 0) / zs.length;
    return { cx, cz, z0: Math.min(...zs), z1: Math.max(...zs), top: ground.groundAt(cx, cz, H(cx, cz) + 2.0) };
  });
  const stationZ = platforms.length ? platforms.reduce((s, p) => s + (p.z0 + p.z1) / 2, 0) / platforms.length : 25;
  const southbound = railPath([...R_NORTH, ...R_WEST, ...R_SOUTH], 0);
  const northbound = railPath([...R_SOUTH.slice().reverse(), ...R_EAST.slice().reverse(), ...R_NORTH.slice().reverse()], 1);
  const lines = [southbound, northbound].map((path, dir) => {
    const at = (x, z) => path.nearest(x, z).s;
    let stop = path.s[0], best = 1e9; // arc length where the train is centred on the platforms
    path.pts.forEach((p, i) => { if (Math.abs(p[1] - stationZ) < best && Math.abs(p[0] - 7) < 30) { best = Math.abs(p[1] - stationZ); stop = path.s[i]; } });
    const nEnd = at(-22.4, -246.2), sEnd = at(49.6, 379.6); // the double-track passing zone
    return { path, dir, station: stop, portalIn: BORE, portalOut: path.len - BORE, zoneIn: Math.min(nEnd, sEnd), zoneOut: Math.max(nEnd, sEnd), ahead: dir ? 'N' : 'S' };
  });
  // the tracks run together for a while at the points: a train must wait (and has cleared) where they are a train apart
  for (const l of lines) {
    const o = lines[1 - l.dir].path, apart = u => { const p = l.path.at(u, {}); return o.nearest(p.x, p.z).d > TRAIN_W + 1.5; };
    while (l.zoneIn < l.station - 60 && !apart(l.zoneIn)) l.zoneIn += 2;
    while (l.zoneOut > l.station + 60 && !apart(l.zoneOut)) l.zoneOut -= 2;
  }
  const platTop = platforms.length ? platforms.reduce((s, p) => s + p.top, 0) / platforms.length : 0;
  const railAtStation = southbound.at(lines[0].station, {}).y;
  const trainFloor = clamp(platTop - railAtStation, 0.6, 1.25);

  // ---------------- models
  const BM = busModel();
  const nBus = low ? 2 : 3;
  const busBody = inst(BM.body, paintMat, nBus, true), busInner = inst(BM.inner, innerMat, nBus), busGlass = inst(BM.glass, glassMat, nBus);
  const busSign = inst(signPlane(1.9, 0.3, 0), signMat, nBus * 2);
  const wheels = inst(wheelModel(), paintMat, nBus * 4), drivers = inst(driverModel(), innerMat, nBus), steerWheels = inst(steeringWheelModel(), innerMat, nBus);
  const endCar = trainCar(true, trainFloor), midCar = trainCar(false, trainFloor);
  const endBody = inst(endCar.body, paintMat, 4, true), endInner = inst(endCar.inner, innerMat, 4), endGlass = inst(endCar.glass, glassMat, 4);
  const midBody = inst(midCar.body, paintMat, 4, true), midInner = inst(midCar.inner, innerMat, 4), midGlass = inst(midCar.glass, glassMat, 4);
  const DM = doorModel();
  const nDoor = nBus * 4 + 2 * CARS * 8;
  const doorFrames = inst(DM.frame, paintMat, nDoor), doorGlass = inst(DM.glass, glassMat, nDoor);
  for (const m of [endBody, endInner, midBody, midInner, doorFrames]) m.renderOrder = -2; // after the bores, before their curtains
  const portals = buildPortals(ctx, group, low);
  const windows = [busGlass, endGlass, midGlass, doorGlass];
  const tint = riding => { for (const m of windows) m.material = riding ? cabinGlass : glassMat; };
  const putDoor = (idx, base, x, y, z, w, h) => { M.multiplyMatrices(base, local(L, x, y, z, 1, h, w)); doorFrames.setMatrixAt(idx, M); doorGlass.setMatrixAt(idx, M); };

  // ---------------- vehicles state
  const list = [], riders = { it: null };
  const circles = (owner, n, r) => Array.from({ length: n }, () => { const c = { x: 0, z: 0, r, minY: -999, maxY: -999, owner }; colliders.dynamic.push(c); return c; });
  const buses = Array.from({ length: nBus }, (_, i) => {
    const s = (stops.length ? stops[0].s - 45 : 0) + bus.len * i / nBus;
    const b = { kind: 'bus', name: `Campus bus ${i + 1}`, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0, nextStop: '', s: ((s % bus.len) + bus.len) % bus.len, door: 0, dwell: 0, wait: 0, ignore: 0, pass: null, passT: 0, spin: 0, idx: i, m: new THREE.Matrix4(),
      mode: 'route', roll: 0, vf: 0, steer: 0, waited: 0, pd: 1e9, off: null, adhoc: false, hold: null, ret: null, called: null, spec: { id: 'bus', length: BUS_L, width: BUS_W, height: 3.3, topSpeed: 22 } };
    b.stop = stops.findIndex(st => st.s > b.s + 1); if (b.stop < 0) b.stop = 0;
    b.circles = circles(b, 9, 1.3);
    list.push(b); return b;
  });
  const trains = [0, 1].map(i => {
    const line = lines[i];
    const t = { kind: 'train', name: `Train ${i + 1}`, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0, nextStop: 'Carleton', line, s: Math.max(TRAIN_L + 1, line.station - 230), door: 0, dwell: 0, held: 0, served: false, idx: i, cars: Array.from({ length: CARS }, () => ({ m: new THREE.Matrix4(), x: 0, y: 0, z: 0, yaw: 0 })) };
    t.circles = circles(t, 30, 1.45);
    list.push(t); return t;
  });
  const state = { list, riding: null, driving: null };
  ctx.transit = state;

  const P0 = {}, P1 = {};
  function placeBus(b) { // origin between the axles, on the lane
    bus.at(b.s + 3.2, P0); bus.at(b.s - 3.0, P1);
    const dx = P0.x - P1.x, dy = P0.y - P1.y, dz = P0.z - P1.z, flat = Math.hypot(dx, dz) || 1;
    b.yaw = Math.atan2(-dx, -dz); b.pitch = Math.atan2(dy, flat);
    // axles are at local z -3.2 (front) and +3.0
    b.x = P0.x - dx * 3.2 / 6.2; b.z = P0.z - dz * 3.2 / 6.2; b.y = P0.y - dy * 3.2 / 6.2;
    b.roll = 0;
    if (b.off) { b.x += b.off.x * b.off.k; b.z += b.off.z * b.off.k; b.y += b.off.y * b.off.k; b.yaw += b.off.yaw * b.off.k; } // easing back into the lane after a detour
    pose(b.m, b.x, b.y, b.z, b.yaw, b.pitch);
  }
  function drawBus(b) {
    const i = b.idx;
    busBody.setMatrixAt(i, b.m); busInner.setMatrixAt(i, b.m); busGlass.setMatrixAt(i, b.m);
    M.multiplyMatrices(b.m, local(L, 0, 2.8, -BUS_L / 2 - 0.012, 1, 1, 1, Math.PI)); busSign.setMatrixAt(i * 2, M);
    M.multiplyMatrices(b.m, local(L, BUS_W / 2 + 0.012, 2.73, -2.3, 1, 0.8, 1, Math.PI / 2)); busSign.setMatrixAt(i * 2 + 1, M);
    let w = i * 4;
    for (const z of [-3.2, 3.0]) for (const sx of [-1, 1]) { M.multiplyMatrices(b.m, local(L, sx * 1.14, 0.5, z, 1, 1, 1, z < 0 ? -b.steer : 0, b.spin)); wheels.setMatrixAt(w++, M); }
    // the driver moves to a back seat while the player drives
    M.multiplyMatrices(b.m, state.driving === b ? local(L, 0.97, REAR_FLOOR, 3.17) : local(L, -0.65, BUS_FLOOR + 0.12, -4.62)); drivers.setMatrixAt(i, M);
    M.multiplyMatrices(b.m, L.compose(V.set(-0.65, 1.33, -5.24), Q.setFromEuler(E.set(0.55, 0, 0)).multiply(QW.setFromAxisAngle(UP, -b.steer * 5)), S.set(1, 1, 1))); steerWheels.setMatrixAt(i, M);
    BM.doors.forEach(([a, c], d) => {
      const mid = (a + c) / 2, lw = (c - a) / 2;
      for (const [k, sg] of [[0, -1], [1, 1]]) putDoor(i * 4 + d * 2 + k, b.m, BUS_W / 2 - 0.02 + Math.min(1, b.door * 3) * 0.08, 0.34, mid + sg * (lw / 2 + b.door * lw * 0.9), lw, 2.23);
    });
    const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw);
    b.circles.forEach((c, k) => {
      const u = -4.75 + k * 9.5 / 8; c.x = b.x + fx * u; c.z = b.z + fz * u; c.minY = b.y - 0.5; c.maxY = b.y + 3.3;
      if (b.pass && Math.hypot(c.x - b.pass.x, c.z - b.pass.z) < 4) c.minY = c.maxY = -999; // don't bulldoze the car being passed
    });
  }
  const riderInBore = () => { const t = state.riding; if (t?.kind !== 'train') return false; const u = t.s - CAR_L * (ride.car + 0.5); return u < t.line.portalIn + 4 || u > t.line.portalOut - 4; };
  function placeTrain(t) {
    const l0 = t.line, path = l0.path;
    for (let k = 0; k < CARS; k++) {
      const u = t.s - CAR_L * (k + 0.5), c = t.cars[k];
      path.at(u + CAR_L * 0.34, P0); path.at(u - CAR_L * 0.34, P1);
      const dx = P0.x - P1.x, dy = P0.y - P1.y, dz = P0.z - P1.z, flat = Math.hypot(dx, dz) || 1;
      c.x = (P0.x + P1.x) / 2; c.y = (P0.y + P1.y) / 2; c.z = (P0.z + P1.z) / 2;
      c.yaw = Math.atan2(-dx, -dz); c.pitch = Math.atan2(dy, flat);
      const deep = Math.max(l0.portalIn - u, u - l0.portalOut) - CAR_L / 2; // metres of tunnel in front of the nearest car end
      c.hidden = state.riding !== t && deep > (riderInBore() ? -CAR_L : 19); // behind the black curtain; never in the rider's own bore
      pose(c.m, c.x, c.y, c.z, c.yaw, c.pitch);
    }
    path.at(t.s - TRAIN_L / 2, P0);
    t.x = P0.x; t.y = P0.y; t.z = P0.z; t.yaw = t.cars[1].yaw; t.pitch = t.cars[1].pitch;
  }
  function drawTrain(t) {
    const e0 = t.idx * 2, m0 = t.idx * 2;
    for (let k = 0; k < CARS; k++) {
      const c = t.cars[k], end = k === 0 || k === CARS - 1;
      const M0 = c.hidden ? ZERO : c.m;
      if (end) {
        const j = e0 + (k ? 1 : 0), m = k && !c.hidden ? M.multiplyMatrices(c.m, local(L, 0, 0, 0, 1, 1, 1, Math.PI)) : M0;
        endBody.setMatrixAt(j, m); endInner.setMatrixAt(j, m); endGlass.setMatrixAt(j, m);
      } else {
        const j = m0 + k - 1;
        midBody.setMatrixAt(j, M0); midInner.setMatrixAt(j, M0); midGlass.setMatrixAt(j, M0);
      }
      const tail = k === CARS - 1, base = tail ? -1 : 1; // the tail car model is turned round, so its doorways mirror
      CAR_DOORS.forEach(([a, b], d) => {
        const mid = (a + b) / 2 * base, lw = (b - a) / 2;
        for (const sx of [-1, 1]) for (const sg of [-1, 1]) {
          const idx = nBus * 4 + t.idx * CARS * 8 + k * 8 + d * 4 + (sx > 0 ? 2 : 0) + (sg > 0 ? 1 : 0), o = sx > 0 ? t.door : 0;
          putDoor(idx, M0, sx * (TRAIN_W / 2 - 0.02 + Math.min(1, o * 3) * 0.04), trainFloor, mid + sg * (lw / 2 + o * lw * 0.92), lw, 2.08);
        }
      });
    }
    let n = 0;
    for (const c of t.cars) {
      const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw);
      for (let i = 0; i < 8 && n < t.circles.length; i++) {
        if (i === 7 && n >= 28) break;
        const u = -7.9 + i * 15.8 / 7, o = t.circles[n++];
        o.x = c.x + fx * u; o.z = c.z + fz * u; o.minY = c.hidden ? -999 : c.y - 0.5; o.maxY = c.hidden ? -999 : c.y + 4;
      }
    }
  }

  // things that must not be run over: the player on foot and any land vehicle
  function obstacles(y) {
    const out = [], pl = ctx.player;
    if (pl && !pl.riding && Math.abs(pl.feet - y) < 2.5) out.push({ x: pl.position.x, z: pl.position.z, r: 0.4, player: true, feet: pl.feet });
    for (const v of ctx.vehicles?.list || []) { // real footprint: circles along the body, as wide as the car
      if (v.y !== undefined && Math.abs(v.y - y) > 3) continue;
      const r = (v.spec?.width || 2) / 2, half = Math.max(0, (v.spec?.length || 4.5) / 2 - r), fx = -Math.sin(v.yaw || 0), fz = -Math.cos(v.yaw || 0);
      for (const u of [-half, 0, half]) out.push({ x: v.x + fx * u, z: v.z + fz * u, r, car: v, player: v === ctx.vehicles.current });
    }
    for (const b of buses) if (b.mode !== 'route' && Math.abs(b.y - y) < 3) for (const c of b.circles) out.push({ x: c.x, z: c.z, r: 1.3, player: true, bus: b }); // off its route: everybody waits for it
    return out;
  }
  // free distance ahead of arc length u0 along a path
  function gapAhead(path, u0, far, half, obs) {
    let gap = Infinity, who = null;
    if (!obs.length) return { gap, who };
    const near = obs.filter(o => (o.x - path.at(u0, P1).x) ** 2 + (o.z - P1.z) ** 2 < (far + 8) ** 2);
    for (let k = 0; near.length && k <= far; k += 1.2) {
      path.at(u0 + k, P1);
      for (const o of near) if ((o.x - P1.x) ** 2 + (o.z - P1.z) ** 2 < (half + o.r) ** 2) return { gap: k, who: o };
    }
    return { gap, who };
  }

  const onFoot = () => ctx.player && !ctx.player.riding && ctx.input?.playing ? ctx.player : null;
  // somebody on foot at the door or walking towards it
  function walkingUp(b, dt) {
    const pl = onFoot(); if (!pl || Math.abs(pl.feet - b.y) > 3) { b.pd = 1e9; return false; }
    const d = nearestDoor(b, pl.position), D = Math.hypot(d.x - pl.position.x, d.z - pl.position.z), closing = (b.pd - D) / Math.max(dt, 1e-3);
    b.pd = D; return D < 3.5 || D < 40 && closing > 0.6;
  }
  function stepBus(b, dt) {
    if (b === state.driving) return driveBus(b, dt);
    if (b.mode === 'return') return returnBus(b, dt);
    if (b.steer) b.steer *= Math.exp(-3 * dt);
    const st = stops[b.stop];
    if (b.dwell > 0) {
      const near = walkingUp(b, dt);
      if (near && b.waited < BUS_WAIT && b.dwell < 2.5) { b.dwell = 2.5; b.waited += dt; } // hold the door for them
      b.dwell -= dt; b.speed = 0;
      b.door = clamp(b.door + (b.dwell > 1.4 ? dt : -dt) * 1.2, 0, 1);
      if (b.dwell <= 0) { b.door = 0; b.waited = 0; b.pd = 1e9; if (!b.adhoc) b.stop = (b.stop + 1) % stops.length; b.adhoc = false; }
    } else {
      bus.at(b.s, P0);
      let target = vlim[P0.i], brake = 2.2;
      let to = st ? (st.s - b.s + bus.len) % bus.len : Infinity;
      if (to > bus.len - 3) to = 0;
      if (to < 60) target = Math.min(target, Math.sqrt(2 * 1.1 * Math.max(0, to)) + 0.25);
      // somebody aboard wants out: stop at the first place with a safe spot beside the door
      if (state.riding === b && ride.off) {
        if (!b.hold) { const s = b.s + b.speed * b.speed / (2 * 1.8) + 0.8; bus.at(s, P1); if (vlim[P1.i] > 4 && exitSpot({ ...b, ...poseAt(s) }, (ride.seek += dt) > 5)) b.hold = { s }; }
        if (b.hold) { const left = (b.hold.s - b.s + bus.len) % bus.len, d = left > bus.len / 2 ? 0 : left; target = Math.min(target, Math.sqrt(2 * 1.8 * d)); if (d < 0.25 || b.speed < 0.15 && d < 2) { b.hold = null; b.speed = 0; b.dwell = 7; b.adhoc = true; placeBus(b); return; } }
        else target = Math.min(target, 4);
      }
      const obs = obstacles(P0.y).filter(o => o.bus !== b);
      for (const o of buses) if (o !== b) for (const c of o.circles) if ((c.x - b.x) ** 2 + (c.z - b.z) ** 2 < 900) obs.push({ x: c.x, z: c.z, r: 1.1, busOther: o });
      if (b.ignore > 0) b.ignore -= dt;
      if (b.pass && Math.hypot(b.pass.x - b.x, b.pass.z - b.z) > 11 && (b.passT += dt) > 3) b.pass = null;
      const { gap, who } = gapAhead(bus, b.s + BUS_L / 2 - 0.4, 24, 1.32, obs.filter(o => (!b.pass || o.car !== b.pass) && (b.ignore <= 0 || !o.busOther || Math.cos(o.busOther.yaw - b.yaw) > 0.6))); // a bus going our way is always queued behind
      if (who) { target = Math.min(target, Math.sqrt(2 * 2.4 * Math.max(0, gap - 2.2))); brake = 7; }
      // never wait for ever behind a parked car or a bus crossing at a junction (the player is always waited for)
      // A car left in the lane for 8 s is passed at walking pace.
      if (who && !who.player && b.speed < 0.3) {
        b.wait += dt;
        if (who.car && !who.player && b.wait > 8) { b.pass = who.car; b.passT = 0; b.wait = 0; }
        else if (who.busOther && Math.cos(who.busOther.yaw - b.yaw) <= 0.6 && b.wait > (who.busOther.idx < b.idx ? 5 : 14)) { b.ignore = 8; b.wait = 0; }
      } else b.wait = 0;
      if (b.pass === ctx.vehicles?.current) b.pass = null; // somebody got in: solid again
      if (b.pass) target = Math.min(target, 1.4);
      b.speed += clamp(target - b.speed, -brake * dt, 1.3 * dt);
      const move = Math.min(b.speed * dt, to < 60 ? Math.max(to, 0) : Infinity);
      b.s = (b.s + move) % bus.len; b.spin -= move / 0.5;
      if (b.off) { b.off.d += move; b.off.k = 1 - smooth01(b.off.d / b.off.len); if (b.off.k <= 0) b.off = null; }
      if (st && to - move < 0.35) { b.dwell = BUS_DWELL; b.speed = 0; b.waited = 0; b.called = null; }
    }
    const nx = stops[b.stop];
    b.nextStop = nx ? nx.name : '';
    placeBus(b);
  }

  // ---------------- a bus off its rails: arcade bicycle model, solid world, road-following height
  const poseAt = s => { const f = { s, m: new THREE.Matrix4(), off: null }; placeBus(f); return { x: f.x, y: f.y, z: f.z, yaw: f.yaw, m: f.m }; };
  const waters = data.areas.filter(a => a.kind === 'water' || a.kind === 'pool');
  const wet = (x, z) => waters.some(a => inside(x, z, a.outer) && !(a.holes || []).some(h => inside(x, z, h)));
  let stairFloors = null;
  const onStairs = (x, z, y) => (stairFloors ||= ctx.floors.filter(f => f.kind === 'stairs')).some(f => inside(x, z, f.ring) && Math.abs(f.heightAt(x, z) - y) < 1);
  function placeFree(b, dt) {
    const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw), rx = -fz, rz = fx;
    const g = (u, v) => ground.groundAt(b.x + fx * u + rx * v, b.z + fz * u + rz * v, b.y + 0.1);
    const fl = g(AX_F, -1), fr = g(AX_F, 1), bl = g(-AX_B, -1), br = g(-AX_B, 1), F = (fl + fr) / 2, B = (bl + br) / 2, k = dt ? 1 - Math.exp(-14 * dt) : 1;
    const y = B + (F - B) * AX_B / WB;
    if (y < b.y - 0.4 && dt) { b.vy = (b.vy || 0) - 9.8 * dt; b.y = Math.max(y, b.y + b.vy * dt); } else { b.y += (y - b.y) * k; b.vy = 0; }
    b.pitch += (clamp(Math.atan2(F - B, WB), -0.4, 0.4) - b.pitch) * k; b.roll += (clamp(Math.atan2((fr + br - fl - bl) / 2, 2), -0.2, 0.2) - b.roll) * k;
    b.m.compose(V.set(b.x, b.y, b.z), Q.setFromEuler(E.set(b.pitch, b.yaw, b.roll)), S.set(1, 1, 1));
  }
  function ledge(b, dir) { // a wheel of the leading axle would climb a wall, a bank or stairs
    const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw), rx = -fz, rz = fx, a = dir > 0 ? AX_F : -AX_B;
    for (const v of [-1.1, 0, 1.1]) {
      const x = b.x + fx * a + rx * v, z = b.z + fz * a + rz * v, h0 = ground.groundAt(x, z, b.y + 0.3), X = x + fx * dir * 0.5, Z = z + fz * dir * 0.5, h1 = ground.groundAt(X, Z, Math.max(h0, b.y));
      if (h1 - h0 > 0.33 || h1 - h0 > 0.2 && ground.groundAt(X + fx * dir * 1.2, Z + fz * dir * 1.2, h1 + 0.45) - h0 > 0.7) return true;
      if (h1 - h0 > 0.08 && onStairs(X, Z, h1) || h0 - ground.groundAt(X + fx * dir, Z + fz * dir, h0) > 1.2) return true;
    }
    return false;
  }
  function drivePhysics(b, inp, dt) {
    const top = b.spec.topSpeed, n = Math.max(1, Math.ceil(dt * 90)), h = dt / n, world = ctx.player.world;
    b.impact = 0;
    for (let i = 0; i < n; i++) {
      const lock = Math.min(0.68, Math.atan(WB * 4.2 / Math.max(1, b.vf * b.vf))), want = inp.steer * lock, rate = (inp.steer && Math.abs(want) > Math.abs(b.steer) ? 1.1 : 2.2) * h;
      b.steer = clamp(b.steer + clamp(want - b.steer, -rate, rate), -lock, lock);
      let a = 0, br = 0;
      if (inp.fwd) { if (b.vf < -0.3) br = 6; else a = 3.1 * Math.max(0, 1 - Math.pow(Math.max(0, b.vf) / (inp.max || top), 2)); }
      if (inp.back) { if (b.vf > 0.3) br = 6; else a = -2 * Math.max(0, 1 - Math.pow(-b.vf / 5, 2)); }
      if (inp.hand) br = 8;
      b.vf += (a - 9.8 * Math.sin(b.pitch) * 0.35) * h;
      const drag = (inp.fwd || inp.back ? 0.05 : 0.7) + br; b.vf -= Math.sign(b.vf) * Math.min(Math.abs(b.vf), drag * h);
      if (!inp.fwd && !inp.back && Math.abs(b.vf) < 0.25) b.vf = 0;
      const dir = Math.sign(b.vf); if (!dir) continue;
      if (ledge(b, dir)) { b.impact = Math.max(b.impact, Math.abs(b.vf)); b.vf *= -0.12; break; }
      // the rear axle follows, the front is steered
      const ox = b.x, oz = b.z, oy = b.yaw;
      let X = b.x + Math.sin(b.yaw) * AX_B, Z = b.z + Math.cos(b.yaw) * AX_B;
      X += -Math.sin(b.yaw) * b.vf * h; Z += -Math.cos(b.yaw) * b.vf * h; b.yaw -= b.vf * Math.tan(b.steer) / WB * h;
      b.x = X - Math.sin(b.yaw) * AX_B; b.z = Z - Math.cos(b.yaw) * AX_B; b.spin -= b.vf * h / 0.5;
      const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw), rx = -fz, rz = fx; let px = 0, pz = 0, turn = 0, hit = 0;
      for (let k = 0; k < 9; k++) {
        const o = -4.75 + k * 9.5 / 8, cx = b.x + fx * o, cz = b.z + fz * o, p = { x: cx, z: cz };
        if (!world.resolve(p, b.y + 0.35, 1.27, 2.9, b)) continue;
        const dx = p.x - cx, dz = p.z - cz; hit++;
        if (Math.abs(dx) > Math.abs(px)) px = dx; if (Math.abs(dz) > Math.abs(pz)) pz = dz; turn -= o * (dx * rx + dz * rz) / 24 * 0.3;
      }
      if (hit) {
        const l = Math.hypot(px, pz) || 1, into = -(px * fx + pz * fz) / l * dir;
        if (l > 0.6 && (b.jam = (b.jam || 0) + 1) < 8) { b.x = ox; b.z = oz; b.yaw = oy; b.vf = 0; } else { b.jam = 0; b.x += px; b.z += pz; b.yaw += clamp(turn, -0.02, 0.02); }
        if (into > 0.2) { b.impact = Math.max(b.impact, Math.abs(b.vf) * into); b.vf *= 1 - Math.min(1, into * 1.1); } else b.vf *= 1 - 0.8 * h;
      }
      const T = terrain.bounds; b.x = clamp(b.x, T.x0 + 8, T.x1 - 8); b.z = clamp(b.z, T.z0 + 8, T.z1 - 8);
    }
    b.speed = Math.abs(b.vf); placeFree(b, dt);
  }
  function driveBus(b, dt) {
    const k = ctx.input.keys, on = ctx.input.playing, go = on && (k.KeyW || k.ArrowUp || k.KeyS || k.ArrowDown);
    if (go) b.doorWant = 0;
    b.door = clamp(b.door + (b.doorWant ? dt : -dt) * 1.4, 0, 1);
    const shut = b.door < 0.25; // pulls away once the doors are nearly closed
    drivePhysics(b, { fwd: on && shut && !!(k.KeyW || k.ArrowUp), back: on && shut && !!(k.KeyS || k.ArrowDown), hand: !on || !!k.Space || b.doorWant, steer: on ? (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0) : 0 }, dt);
    b.shake = Math.max((b.shake || 0) * Math.exp(-6 * dt), Math.min(1, Math.max(0, b.impact - 1.5) / 10));
    b.nextStop = 'You are driving';
    if (b.speed < 0.5 || !wet(b.x, b.z)) { if ((b.safeT = (b.safeT || 0) + dt) > 1 && b.vy === 0 && !wet(b.x, b.z)) { b.safeT = 0; b.safe = [b.safe?.[1], { x: b.x, y: b.y, z: b.z, yaw: b.yaw }]; } }
    else if (b.y < terrain.heightAt(b.x, b.z) + 0.6) { const q = b.safe?.[0] || b.safe?.[1]; if (q) { Object.assign(b, q, { vf: 0, steer: 0 }); placeFree(b, 0); } else ontoRoute(b); ctx.ui?.toast?.('Splash! Back to dry land'); }
  }
  // R while driving: on the route at the nearest point, clear of the other buses
  function ontoRoute(b) { const s = bus.nearest(b.x, b.z).s; for (let o = 0; o < 200; o += 8) if (routeFree(b, s + o)) { Object.assign(b, poseAt(s + o), { vf: 0, steer: 0, m: b.m }); placeFree(b, 0); return; } }
  function routeFree(b, s) {
    const p = bus.at(s, {}), clearOf = (o, r) => Math.hypot(o.x - p.x, o.z - p.z) > r;
    return buses.every(o => o === b || clearOf(o, 26)) && (ctx.vehicles?.list || []).every(v => clearOf(v, 9)) && clearOf(ctx.player.position, ctx.player.riding ? 0 : 7);
  }
  // could the player see something bus-sized at (x, y, z)?
  function seen(x, y, z) {
    const c = ctx.camera, dx = x - c.position.x, dz = z - c.position.z, D = Math.hypot(dx, dz); if (D < 12) return true; if (D > 380) return false;
    c.getWorldDirection(V); const a = Math.abs(Math.atan2(V.x * dz - V.z * dx, V.x * dx + V.z * dz)); if (a > c.fov * c.aspect * Math.PI / 360 * 0.95 + 8 / D) return false;
    const A = [c.position.x, c.position.z], X = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    const blocked = e => { // a building stands between the eye and that end of the bus
      for (const b of data.buildings) {
        if ((b.minHeight || 0) > 2 || b.height < 5) continue; const o = b.outer;
        for (let i = 0, j = o.length - 1; i < o.length; j = i++) if (X(A, e, o[j]) * X(A, e, o[i]) < 0 && X(o[j], o[i], A) * X(o[j], o[i], e) < 0) return true;
      }
      return false;
    };
    const nx = -dz / D * 5, nz = dx / D * 5; return !(blocked([x + nx, z + nz]) && blocked([x - nx, z - nz]));
  }
  function nextStopAfter(s) { let k = stops.findIndex(st => st.s > s + 1); return k < 0 ? 0 : k; }
  function joinRoute(b, s) { // hand over to the route follower from wherever the bus stands; the offset fades over the next metres
    const p = poseAt(s), dy = Math.atan2(Math.sin(b.yaw - p.yaw), Math.cos(b.yaw - p.yaw)), x = b.x - p.x, z = b.z - p.z, D = Math.hypot(x, z);
    b.off = D + Math.abs(dy) > 0.02 ? { x, z, y: b.y - p.y, yaw: dy, k: 1, d: 0, len: 9 + D * 6 + Math.abs(dy) * 14 } : null;
    b.mode = 'route'; b.s = ((s % bus.len) + bus.len) % bus.len; b.stop = nextStopAfter(b.s); b.ret = null; b.door = 0; b.dwell = 0; b.wait = 0; b.pass = null; b.speed = Math.max(0, b.vf); b.vf = 0;
  }
  // After the player has driven: wait a moment, then drive back to the lane; if that is not possible, slip back in out of sight.
  function returnBus(b, dt) {
    const r = b.ret, n = bus.nearest(b.x, b.z), pl = ctx.player.position; r.t += dt;
    const near = walkingUp(b, dt), aboard = state.riding === b;
    b.nextStop = 'Back to the route'; b.door = clamp(b.door + (r.t < 4 || aboard && ride.off ? dt : -dt) * 1.2, 0, 1);
    if (aboard && ride.off) { drivePhysics(b, { hand: true, steer: 0 }, dt); return; }
    if (r.t < 6 || near && r.t < 12 && !aboard) { drivePhysics(b, { hand: true, steer: 0 }, dt); return; }
    const at = bus.at(n.s, {}), q = poseAt(n.s), dy = Math.atan2(Math.sin(q.yaw - b.yaw), Math.cos(q.yaw - b.yaw));
    if (n.d < 3 && Math.abs(dy) < 0.55 && Math.abs(at.y - b.y) < 1 && buses.every(o => o === b || Math.hypot(o.x - b.x, o.z - b.z) > 13)) return joinRoute(b, n.s);
    if (n.d < 45 && r.stuck < 5 && r.t < 45) { // steer towards the lane a little ahead
      const t = bus.at(n.s + 7 + n.d * 0.6, {}), want = Math.atan2(-(t.x - b.x), -(t.z - b.z)), a = Math.atan2(Math.sin(want - b.yaw), Math.cos(want - b.yaw));
      const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw), fro = r.rev > 0 ? -1 : 1, ahead = (o, R) => { const x = o.x - b.x, z = o.z - b.z, u = (x * fx + z * fz) * fro, v = Math.abs(x * fz - z * fx); return u > 0 && u < 6 + R && v < 2 + (o.r || 0); };
      const stop = !ctx.player.riding && ahead(pl, 4) || obstacles(b.y).some(o => o.bus !== b && !o.player && ahead(o, 3)) || buses.some(o => o !== b && o.circles.some(c => ahead(c, 3)));
      if (r.rev > 0) r.rev -= dt; // three-point turn when the lane is behind or something is in the way
      else if (b.speed < 0.2 && r.t > r.go + 2.5) { r.rev = 2.6; r.go = r.t + 2.6; r.stuck++; }
      const back = r.rev > 0; if (b.speed > 0.6) r.go = r.t;
      drivePhysics(b, stop ? { hand: true, steer: 0 } : { fwd: !back, back, max: 5, steer: clamp(-a * 1.6, -1, 1) * (back ? -1 : 1) }, dt);
      return;
    }
    drivePhysics(b, { hand: true, steer: 0 }, dt);
    if (aboard) { if (r.t > 50) { for (let o = 0; o < bus.len; o += 15) if (routeFree(b, n.s + o)) { Object.assign(b, { off: null }); joinRoute(b, n.s + o); b.off = null; b.speed = 0; return; } } return; }
    const D = Math.hypot(pl.x - b.x, pl.z - b.z);
    if (D > 12 && !seen(b.x, b.y + 1.5, b.z) || D > 120 || r.t > 60 && D > 8 || r.t > 100) for (let o = 0; o < bus.len; o += 20) {
      const s = n.s + o, p = bus.at(s, {}); if (routeFree(b, s) && (!seen(p.x, p.y + 1.5, p.z) || r.t > 70)) { b.vf = 0; joinRoute(b, s); b.off = null; return; }
    }
  }
  // seconds a bus on its route needs from s0 to s1 (stops in between are served)
  function travel(s0, s1, max) {
    let t = 0, u = ((s0 % bus.len) + bus.len) % bus.len; const D = ((s1 - s0) % bus.len + bus.len) % bus.len;
    for (let d = 0; d < D && t < max; d += 2) { const i = bus.at(u + d, P1).i, left = D - d; t += 2 / Math.max(1, Math.min(vlim[i], Math.sqrt(2.2 * left) + 0.25)); if (d > 3 && left > 4) for (const st of stops) if (Math.abs(st.s - bus.s[i]) < 1) t += BUS_DWELL / 2; }
    return t;
  }
  // "Call a bus": the next one at this stop, starting where the player cannot see it, there within 20 s
  function callBus(name) {
    const free = buses.filter(b => b.mode === 'route' && state.riding !== b && !b.called && !seen(b.x, b.y + 1.5, b.z));
    const pool = (free.length ? free : buses.filter(b => b.mode === 'route' && state.riding !== b)).sort((a, b) => Math.hypot(b.x - ctx.player.position.x, b.z - ctx.player.position.z) - Math.hypot(a.x - ctx.player.position.x, a.z - ctx.player.position.z));
    const b = pool[0]; if (!b) return null;
    let pick = null;
    for (const st of stops.filter(q => q.name === name)) for (let o = 130; o >= 45; o -= 5) {
      const s = st.s - o, t = travel(s, st.s, 40); if (t > 18 || !routeFree(b, s)) continue;
      const p = bus.at(s, {}), hid = !seen(p.x, p.y + 1.5, p.z), score = (hid ? 1000 : 0) + o; if (!pick || score > pick.score) pick = { s, st, score, t, hid };
    }
    if (!pick) return null;
    b.off = null; b.s = ((pick.s % bus.len) + bus.len) % bus.len; b.stop = stops.indexOf(pick.st); b.dwell = 0; b.door = 0; b.wait = 0; b.pass = null; b.adhoc = false; b.called = name;
    b.speed = vlim[bus.at(b.s, P1).i]; placeBus(b); drawBus(b);
    return { b, t: pick.t, hid: pick.hid };
  }

  // Single track north and south of the station zone: a train takes the section's lock before it enters and gives it back when
  // its tail is out. Exit = the section ahead of the station, entry = the one it comes back through after the dark.
  const lock = { N: null, S: null };
  const exitSec = t => t.line.ahead, entrySec = t => t.line.ahead === 'N' ? 'S' : 'N';
  const take = (t, sec) => { if (!lock[sec]) lock[sec] = t; return lock[sec] === t; };
  function release(t) {
    const l = t.line, tail = t.s - TRAIN_L, ex = exitSec(t), en = entrySec(t);
    if (lock[en] === t && t.s > l.portalIn && t.s < l.portalOut && tail > l.zoneIn + 2) lock[en] = null;
    if (lock[ex] === t && tail > l.portalOut + 4) lock[ex] = null;
  }
  // Leave the platform only when the track will be clear at the far end too, so nobody waits long in the dark tunnel.
  function clearToGo(t) {
    const o = trains[1 - t.idx], l = o.line; if (lock[exitSec(t)] && lock[exitSec(t)] !== t) return false;
    if (o.dwell > 0 || o.s < l.station) return t.idx === 0 || o.s < l.station - 250 || !(o.dwell > 0);
    if (o.s - TRAIN_L > l.portalOut) return true;
    const mine = (t.line.portalOut - t.s + BORE * 2 - TRAIN_L) / TRAIN_VMAX + 6; // seconds until t wants to come out at the other end
    return (l.portalOut + TRAIN_L - o.s) / TRAIN_VMAX < mine + 2;
  }
  function stepTrain(t, dt) {
    const l = t.line;
    release(t);
    if (t.dwell > 0) {
      if (t.dwell < 2.3 && t.dwell >= 2 && t.held < 60 && !clearToGo(t)) { t.dwell = 2.3; t.held += dt; }
      t.dwell -= dt; t.speed = 0;
      t.door = clamp(t.door + (t.dwell > 2 ? dt : -dt), 0, 1);
      if (t.dwell <= 0) { t.door = 0; t.held = 0; }
      t.nextStop = 'Carleton';
    } else {
      let target = TRAIN_VMAX, brake = 1.6;
      const toSt = l.station + TRAIN_L / 2 - t.s;
      if (!t.served) target = Math.min(target, Math.sqrt(2 * 0.8 * Math.max(0, toSt)) + 0.3);
      if (t.s <= l.zoneOut - 4 && l.zoneOut - 4 - t.s < 190 && !take(t, exitSec(t))) target = Math.min(target, Math.sqrt(2 * 0.9 * Math.max(0, l.zoneOut - 4 - t.s)));
      const end = l.path.len - 1; // deep in the tunnel: carry on at the other end of the map once that track is free
      if (t.s > l.portalOut && !take(t, entrySec(t))) target = Math.min(target, Math.sqrt(2 * 2.2 * Math.max(0, end - 0.2 - t.s)));
      const dark = t.s > l.portalOut + TRAIN_L / 2 || t.s < l.portalIn - 4; if (dark) brake = 2.6;
      const { gap, who } = gapAhead(l.path, t.s, 55, 1.25, obstacles(l.path.at(t.s + 8, P0).y).filter(o => !(o.player && o.feet > P0.y + 0.55))); // platform-level players are never "on the track"
      if (who) { target = Math.min(target, Math.sqrt(2 * 3.5 * Math.max(0, gap - 3))); brake = 9; }
      t.speed += clamp(target - t.speed, -brake * dt, (dark ? 2.4 : 0.9) * dt);
      let move = t.speed * dt;
      if (!t.served) move = Math.min(move, Math.max(0, toSt));
      t.s = Math.min(t.s + move, l.path.len);
      if (!t.served && toSt - move < 0.3) { t.served = true; t.dwell = TRAIN_DWELL; t.speed = 0; }
      t.nextStop = 'Carleton';
      if (t.s >= end && lock[entrySec(t)] === t) { t.s = TRAIN_L + 1 + (t.s - end); t.served = false; t.laps = (t.laps || 0) + 1; }
    }
    placeTrain(t);
  }

  // ---------------- boarding
  const ride = { x: 0, y: 0, z: 0, car: 0, base: 0, v: null, off: false, cool: 0 };
  const atStop = v => v.door > 0.6;
  const baseOf = v => v.kind === 'bus' ? v.m : v.cars[ride.car].m;
  const yawOf = v => v.kind === 'bus' ? v.yaw : v.cars[ride.car].yaw;
  function doorPoints(v) { // world positions just outside every door on the curb/platform side
    const out = [];
    if (v.kind === 'bus') for (const [a, b] of BM.doors) { V.set(BUS_W / 2 + 0.35, BUS_FLOOR + 1, (a + b) / 2).applyMatrix4(v.m); out.push({ x: V.x, y: V.y, z: V.z, car: 0, lz: (a + b) / 2 }); }
    else v.cars.forEach((c, k) => { for (const [a, b] of CAR_DOORS) { const lz = (a + b) / 2 * (k === CARS - 1 ? -1 : 1); V.set(TRAIN_W / 2 + 0.35, trainFloor + 1, lz).applyMatrix4(c.m); out.push({ x: V.x, y: V.y, z: V.z, car: k, lz }); } });
    return out;
  }
  const nearestDoor = (v, p) => { let best = null, bd = 1e9; for (const d of doorPoints(v)) { const l = (d.x - p.x) ** 2 + (d.z - p.z) ** 2; if (l < bd) { bd = l; best = d; } } return best; };
  function camera(v) {
    const pl = ctx.player, cam = ctx.camera, yaw = pl.yaw + (yawOf(v) - ride.base);
    cam.position.set(ride.x, ride.y, ride.z).applyMatrix4(baseOf(v));
    cam.rotation.set(pl.pitch, yaw, 0, 'YXZ');
  }
  const SEATS = { // [eye x, eye y above the seat's floor, eye z, floor]
    bus: [-0.93, 1.2, -0.53, BUS_FLOOR], train: [-1.02, 1.2, 1.38, trainFloor] };
  function board(v, how = 'sit') {
    const pl = ctx.player, door = nearestDoor(v, pl.position), was = state.riding === v, seat = SEATS[v.kind];
    ride.car = v.kind === 'bus' ? 0 : was ? ride.car : door.car === 0 ? 1 : door.car === CARS - 1 ? CARS - 2 : door.car;
    [ride.x, ride.y, ride.z] = [seat[0], seat[1] + seat[3], seat[2]];
    ride.v = v; ride.off = false; state.riding = v; tint(true);
    if (!was) pl.setRide(ride);
    if (v.kind === 'bus' && how === 'drive') return takeWheel(v);
    ride.base = yawOf(v); pl.face(yawOf(v) + 0.4); // window seat: look ahead and a little out of the window
    ctx.interact.exclusive = {
      label: () => v.kind === 'train' ? atStop(v) ? 'Get off at Carleton' : '' : ride.off ? 'Stay on board' : atStop(v) && v.mode === 'route' && !v.adhoc ? `Get off at ${v.nextStop}` : 'Get off here',
      action: () => {
        if (v.kind === 'train') { if (atStop(v)) leave(v); else ctx.ui?.toast?.('The train only opens its doors at Carleton'); return; }
        if (ride.off) { ride.off = false; v.hold = null; return; }
        if (atStop(v) && v.speed < 0.3 && leave(v)) return;
        ride.off = true; ride.seek = 0; if (v.dwell > 0) v.dwell = Math.max(v.dwell, 4); // doors were closing: open them again
        else if (v.speed > 0.5) ctx.ui?.toast?.('Stop requested: the bus pulls over at the next safe place');
      },
      alt: v.kind === 'bus' ? { code: 'KeyF', label: () => 'Drive the bus', action: () => board(v, 'drive') } : null,
    };
    camera(v);
    ctx.ui?.toast?.(`${v.name}: next stop ${v.nextStop}`);
  }
  // ---------------- at the wheel
  const cam = { mode: 0, yaw: 0, off: 0, pitch: 0, lastYaw: 0, lastPitch: 0, idle: 9, dist: 0 };
  function takeWheel(b) {
    if (b.off) b.off = null;
    b.vf = b.speed || 0; b.mode = 'drive'; b.dwell = 0; b.waited = 0; b.adhoc = false; b.called = null; b.hold = null; b.pass = null; b.steer = 0; b.doorWant = 0; b.safe = null; b.vy = 0; state.driving = b;
    ctx.player.face(b.yaw); Object.assign(cam, { yaw: b.yaw, off: 0, pitch: 0, lastYaw: b.yaw, lastPitch: ctx.player.pitch, dist: 6 });
    ctx.interact.exclusive = {
      label: () => b.speed > 3 ? 'Slow down to get out' : 'Get out', action: () => stopDriving(),
      alt: { code: 'KeyF', label: () => b.speed < 0.6 ? b.doorWant ? 'Close doors' : 'Open doors' : '', action: () => { if (b.speed < 0.6) b.doorWant = b.doorWant ? 0 : 1; } },
    };
    engine.start();
    ctx.ui?.toast?.('You have the wheel. The driver took a seat in the back.');
  }
  function stopDriving(force) {
    const b = state.driving; if (!b) return true;
    if (!force && b.speed > 3) { ctx.ui?.toast?.('Slow down first'); return false; }
    if (!force && !exitSpot(b)) { ctx.ui?.toast?.('No room to get out here'); return false; }
    b.vf = 0; b.speed = 0; leave(b, force); return true;
  }
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  function drivingCamera(b, dt) {
    const pl = ctx.player, C = ctx.camera, dy = wrap(pl.yaw - cam.lastYaw), dp = pl.pitch - cam.lastPitch;
    cam.lastYaw = pl.yaw; cam.lastPitch = pl.pitch; cam.idle = dy || dp ? 0 : cam.idle + dt;
    cam.off = wrap(cam.off + dy); cam.pitch = clamp(cam.pitch + dp, -0.8, 0.8);
    if (cam.idle > 1.5 && b.speed > 2) { const k = Math.exp(-3 * dt); cam.off *= k; cam.pitch *= k; }
    const shake = b.shake > 0.01 ? b.shake * 0.1 * Math.sin(performance.now() * 0.07) : 0;
    if (!cam.mode) { // driver's eyes
      C.position.set(-0.65, 1.84, -4.6).applyMatrix4(b.m); C.position.y += shake * 0.4;
      C.quaternion.setFromEuler(E.set(cam.pitch - 0.17, cam.off, 0)).premultiply(Q.setFromRotationMatrix(b.m)); return;
    }
    cam.yaw += wrap(b.yaw - cam.yaw) * (1 - Math.exp(-(2.2 + Math.min(3, b.speed * 0.15)) * dt));
    const yaw = cam.yaw + cam.off, bx = Math.sin(yaw), bz = Math.cos(yaw), dist = 14.5, top = b.y + 3.6, cy0 = b.y + 6 - cam.pitch * dist * 0.7; let free = dist;
    for (let d = 1; d <= dist; d += 0.5) { const y = top + (cy0 - top) * d / dist; if (pl.world.resolve({ x: b.x + bx * d, z: b.z + bz * d }, y - 0.2, 0.3, 0.4, b)) { free = Math.max(1, d - 0.6); break; } }
    cam.dist = free < cam.dist ? free : cam.dist + (free - cam.dist) * (1 - Math.exp(-3 * dt));
    const x = b.x + bx * cam.dist, z = b.z + bz * cam.dist, y = Math.max(top + (cy0 - top) * cam.dist / dist + (1 - cam.dist / dist), ground.groundAt(x, z, b.y + 3) + 0.4);
    C.position.set(x, y + shake, z); C.up.set(0, 1, 0); C.lookAt(b.x - bx * 4, b.y + 2 + cam.pitch * 2, b.z - bz * 4);
  }
  const engine = { // quiet diesel; N mutes together with the cars
    muted: false, start() {
      const AC = window.AudioContext || window.webkitAudioContext; if (this.ac || !AC) { this.ac?.resume(); return; }
      try { const ac = this.ac = new AC(), g = this.g = ac.createGain(), lp = ac.createBiquadFilter(); g.gain.value = 0; lp.type = 'lowpass'; lp.frequency.value = 420; lp.connect(g); g.connect(ac.destination); this.o = [['sawtooth', 1], ['square', 0.5]].map(([t, k]) => { const o = ac.createOscillator(); o.type = t; o.k = k; o.connect(lp); o.start(); return o; }); } catch { this.ac = null; }
    },
    update(b, load) {
      if (!this.g) return; const t = this.ac.currentTime, f = b ? clamp(b.speed / 22, 0, 1) : 0, rpm = 0.7 + (Math.sqrt(f) * 4 % 1) * 0.6 + f * 0.7 + (load ? 0.15 : 0);
      this.g.gain.setTargetAtTime(b && !this.muted && ctx.input?.playing ? 0.028 + (load ? 0.022 : 0) : 0, t, 0.08); if (b) for (const o of this.o) o.frequency.setTargetAtTime(38 * rpm * o.k * 1.6, t, 0.08);
    },
  };
  addEventListener('keydown', e => {
    if (!ctx.input?.playing || e.repeat) return;
    if (e.code === 'KeyN') engine.muted = !engine.muted;
    if (!state.driving) return;
    if (e.code === 'KeyC') { cam.mode = cam.mode ? 0 : 1; cam.off = cam.pitch = 0; ctx.ui?.toast?.(cam.mode ? 'Chase camera' : 'Driver camera'); }
    if (e.code === 'KeyR') ontoRoute(state.driving);
  });
  // A free, dry spot beside a door (the kerb side first; from the driver's side only when the player drives)
  function exitSpot(v, any) {
    const world = ctx.player.world, yaw = v.yaw, rx = Math.cos(yaw), rz = -Math.sin(yaw), fx = -Math.sin(yaw), fz = -Math.cos(yaw); let fallback = null;
    const good = (x, z) => { const y = ground.groundAt(x, z, v.y + 0.35); if (Math.abs(y - v.y) > 0.7 || wet(x, z) || world.resolve({ x, z }, y + 0.05, 0.36, 1.7, v.circles ? v.circles[0].owner : null)) return null; return { x, z, y }; };
    const tries = []; for (const u of [-1, 4.55]) for (let o = 1.95; o < 4.4; o += 0.3) tries.push([u, o]);
    if (v === state.driving) for (const [u, o] of [[4.5, -2.1], [0, -2.1], [7, 0], [-7, 0]]) tries.push([u, o]);
    for (const [u, o] of tries) {
      const g = good(v.x + fx * u + rx * o, v.z + fz * u + rz * o); if (!g) continue;
      let ok = true; for (let q = 1.75; q < o && ok; q += 0.3) ok = !!good(v.x + fx * u + rx * q, v.z + fz * u + rz * q); // no wall between door and spot
      if (!ok) continue; if (offRoad(g.x, g.z, segs).e > 0.15) return g; fallback ||= g;
    }
    return any || v === state.driving || v.mode === 'return' || v.dwell > 0 ? fallback : null; // while rolling, keep looking for a kerb
  }
  function leave(v, force) {
    const pl = ctx.player, yaw = yawOf(v); let out;
    if (v.kind === 'bus') { const g = exitSpot(v); if (!g && !force) { ctx.ui?.toast?.('No room to get out here'); return false; } out = g ? { x: g.x, z: g.z, y: g.y + 0.1 } : { x: v.x + Math.cos(yaw) * 3, z: v.z - Math.sin(yaw) * 3, y: v.y + 0.3 }; }
    else {
      const door = doorPoints(v).filter(d => d.car === ride.car).sort((a, b) => Math.abs(a.lz - ride.z) - Math.abs(b.lz - ride.z))[0];
      out = { x: door.x + Math.cos(yaw) * 0.95, z: door.z - Math.sin(yaw) * 0.95, y: platTop + 0.1 };
    }
    if (state.driving === v) { state.driving = null; v.mode = 'return'; v.ret = { t: 0, go: 0, rev: 0, stuck: 0 }; v.steer = 0; v.pd = 1e9; engine.update(null); ctx.ui?.toast?.('The driver takes the bus back to its route'); }
    state.riding = null; ride.v = null; ride.off = false; ride.cool = 1.5; v.hold = null; ctx.interact.exclusive = null; tint(false);
    ctx.camera.up.set(0, 1, 0);
    pl.setRide(null, { ...out, yaw: yaw - Math.PI / 2 });
    return true;
  }
  // stopped with people able to get on: at a stop, let-off point, or left by the player
  const boardable = v => v.kind === 'train' ? v.door > 0.6 : v.speed < 0.3 && (v.dwell > 0 || v.mode === 'return');
  for (const v of list) {
    const spot = { x: 1e9, y: 0, z: 1e9 };
    ctx.interact?.register({
      pos: () => spot, r: v.kind === 'bus' ? 5 : 3.2,
      enabled: () => {
        const p = ctx.player.position;
        if (!boardable(v) || (v.x - p.x) ** 2 + (v.z - p.z) ** 2 > 2500) return false;
        if (v.kind === 'bus') { // distance to the body, so it works all round the bus
          const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), dx = p.x - v.x, dz = p.z - v.z, u = clamp(dx * fx + dz * fz, -BUS_L / 2, BUS_L / 2), w = clamp(-dx * fz + dz * fx, -BUS_W / 2, BUS_W / 2);
          spot.x = v.x + fx * u - fz * w; spot.z = v.z + fz * u + fx * w; spot.y = v.y + 1;
        } else Object.assign(spot, nearestDoor(v, p));
        return true;
      },
      label: () => v.kind === 'bus' ? 'Sit in the bus' : 'Board the train',
      action: () => board(v),
      alt: v.kind === 'bus' ? { code: 'KeyF', label: () => 'Drive it', action: () => board(v, 'drive') } : null,
    });
  }
  // bus stops: call a bus when none is on its way
  for (const name of new Set(stops.map(q => q.name))) {
    const st = stops.find(q => q.name === name), p = bus.at(st.s, {}), q = bus.at(st.s + 2, {}), l = Math.hypot(q.x - p.x, q.z - p.z) || 1, ux = (q.x - p.x) / l, uz = (q.z - p.z) / l;
    const spot = { x: p.x + ux * 4.5 - uz * 4.2, y: p.y + 1, z: p.z + uz * 4.5 + ux * 4.2 }, near = { ...spot }, info = { t: 0, wait: Infinity };
    const coming = () => { // seconds until a bus stops here (refreshed twice a second)
      const now = performance.now(); if (now - info.t < 500) return info.wait; info.t = now; info.wait = Infinity;
      for (const b of buses) if (b.mode === 'route' && stops[b.stop]?.name === name) info.wait = Math.min(info.wait, b.dwell > 0 ? 0 : travel(b.s, stops[b.stop].s, 30));
      return info.wait;
    };
    ctx.interact?.register({
      pos: () => near, r: 6.5,
      enabled: () => { const pp = ctx.player.position; if ((pp.x - spot.x) ** 2 + (pp.z - spot.z) ** 2 > 200) return false; const u = clamp((pp.x - spot.x) * ux + (pp.z - spot.z) * uz, -6, 2); near.x = spot.x + ux * u; near.z = spot.z + uz * u; return coming() > 0; },
      info: () => coming() < 22,
      label: () => coming() < 22 ? `Next bus in ${Math.max(1, Math.round(coming()))} s` : 'Call a bus',
      action: () => { if (coming() < 22) return; const c = callBus(name); info.t = 0; ctx.ui?.toast?.(c ? `A bus is on its way: about ${Math.round(c.t)} s` : 'All buses are busy, try again in a moment'); },
    });
  }
  // walking into an open door boards
  function walkIn(dt) {
    ride.cool -= dt; const pl = onFoot(); if (!pl || ride.cool > 0) return;
    const k = ctx.input.keys, f = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0), s = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0); if (!f && !s) return;
    const wx = -Math.sin(pl.yaw) * f + Math.cos(pl.yaw) * s, wz = -Math.cos(pl.yaw) * f - Math.sin(pl.yaw) * s, l = Math.hypot(wx, wz), p = pl.position;
    for (const v of list) {
      if (v.door < 0.6 || v.speed > 0.3 || (v.x - p.x) ** 2 + (v.z - p.z) ** 2 > 3000 || Math.abs(pl.feet - v.y) > 2) continue;
      const d = nearestDoor(v, p), yaw = v.kind === 'bus' ? v.yaw : v.cars[d.car].yaw, rx = Math.cos(yaw), rz = -Math.sin(yaw), dx = p.x - d.x, dz = p.z - d.z;
      const side = dx * rx + dz * rz, along = Math.abs(dx * rz - dz * rx);
      if (along < 0.85 && side > -0.6 && side < 0.5 && (wx * rx + wz * rz) / l < -0.35) { board(v); return; }
    }
  }

  const flag = () => { for (const m of [busBody, busInner, busGlass, busSign, wheels, drivers, steerWheels, endBody, endInner, endGlass, midBody, midInner, midGlass, doorFrames, doorGlass]) m.instanceMatrix.needsUpdate = true; };
  // seconds until the next train is standing at each platform (station.js boards): W = southbound, E = northbound
  function eta(dir) {
    const t = trains[dir], l = t.line, stop = l.station + TRAIN_L / 2; if (t.dwell > 0) return 0;
    return Math.round((t.served ? l.path.len - t.s + stop - TRAIN_L : stop - t.s) / 15 + 5);
  }
  function step(dt) {
    for (const b of buses) {
      stepBus(b, dt); drawBus(b);
      if (state.riding === b && ride.off && b.speed < 0.3 && b.door > 0.75 && state.driving !== b && !leave(b)) ride.off = false;
    }
    for (const t of trains) { stepTrain(t, dt); drawTrain(t); }
    flag(); walkIn(dt);
    if (portals.veil) portals.veil.visible = !riderInBore();
    if (ctx.station) { ctx.station.eta ||= {}; ctx.station.eta.W = eta(0); ctx.station.eta.E = eta(1); }
    if (state.driving) { drivingCamera(state.driving, dt); engine.update(state.driving, ctx.input.keys.KeyW || ctx.input.keys.ArrowUp); }
    else if (state.riding && ctx.player) camera(state.riding);
  }
  if (ctx.params.has('park')) { // test aid for still screenshots: one bus waiting at Carleton U, one train at the platforms
    const k = stops.findIndex(st => st.name === 'Carleton U');
    Object.assign(buses[0], { s: stops[k].s, stop: k, dwell: 1e9, door: 1 });
    Object.assign(trains[0], { s: lines[0].station + TRAIN_L / 2, served: true, dwell: 1e9, door: 1 });
  }
  for (const b of buses) { placeBus(b); drawBus(b); }
  for (const t of trains) { placeTrain(t); drawTrain(t); }
  flag();
  ctx.onUpdate(dt => step(dt));

  // ---------------- test / measurement aids
  state.stopDriving = stopDriving;
  state.debug = { lock, bores, seen, callBus, travel, exitSpot, cam, drivePhysics, placeFree, clearToGo, board, leave, ride, bus, stops, lines, buses, trains, platforms, platTop, trainFloor, railAtStation, stationZ, step };
  // Full-loop audit: building clipping by the bus footprint, and lateral position relative to the mapped road centreline.
  state.audit = () => {
    const seg = (x, z, a, b) => { const ex = b[0] - a[0], ez = b[1] - a[1], t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1), 0, 1); return Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t); };
    const toCentre = (x, z) => { let m = 1e9; for (let i = 0; i < raw.length; i++) m = Math.min(m, seg(x, z, raw[i], raw[(i + 1) % raw.length])); return m; };
    const bends = []; // sharp mapped corners (junction turns)
    for (let i = 0; i < raw.length; i++) {
      const a = raw[(i - 1 + raw.length) % raw.length], p = raw[i], c = raw[(i + 1) % raw.length];
      let th = Math.atan2(c[0] - p[0], c[1] - p[1]) - Math.atan2(p[0] - a[0], p[1] - a[1]); th = Math.abs(Math.atan2(Math.sin(th), Math.cos(th)));
      if (th > 0.3) bends.push(p);
    }
    const near = data.buildings.filter(b => b.id !== 1232301319 && !((b.minHeight || 0) > 3.4));
    const clips = {}, fake = { s: 0, m: new THREE.Matrix4() };
    let straight = 0, corner = 0, n = 0, out = 0, grade = 0, wheelOff = 0, wheelMax = 0, overStraight = 0, overTurn = 0, minR = 1e9;
    const offAt = [];
    for (let s = 0; s < bus.len; s += 1) {
      fake.s = s; placeBus(fake);
      for (const lx of [-BUS_W / 2, BUS_W / 2]) for (const lz of [-6, -3, 0, 3, 6]) {
        V.set(lx, 0, lz).applyMatrix4(fake.m);
        for (const b of near) {
          if (!inside(V.x, V.z, b.outer)) continue;
          if (b.style === 'richcraft' && seg(V.x, V.z, [-34, 425], [2, 399]) < 5.8) continue; // inside the drive-through passage
          clips[b.name || b.id] = (clips[b.name || b.id] || 0) + 1;
        }
      }
      const inTurn = bends.some(q => Math.hypot(q[0] - fake.x, q[1] - fake.z) < 20);
      for (const lx of [-1.31, 1.31]) for (const lz of [-3.2, 3.0]) {
        V.set(lx, 0, lz).applyMatrix4(fake.m);
        const e = offRoad(V.x, V.z, segs).e;
        if (e > 0) { wheelOff++; if (e > wheelMax) wheelMax = e; if (offAt.length < 40 && e > 0.15) offAt.push([Math.round(V.x), Math.round(V.z), +e.toFixed(2)]); }
      }
      { // left side of the body past the route centreline (into the oncoming lane)
        V.set(-BUS_W / 2, 0, -3.2).applyMatrix4(fake.m);
        let best = 1e9, lat = 0;
        for (let i = 0; i < raw.length; i++) {
          const a = raw[i], b = raw[(i + 1) % raw.length], f = project(V.x, V.z, a, b), d = Math.hypot(V.x - f[0], V.z - f[1]);
          if (d < best) { best = d; lat = ((V.x - f[0]) * -(b[1] - a[1]) + (V.z - f[1]) * (b[0] - a[0])) / (d2(a, b) || 1); }
        }
        if (inTurn) overTurn = Math.max(overTurn, -lat); else overStraight = Math.max(overStraight, -lat);
        const A = bus.at(s - 5, {}), B = bus.at(s, {}), C = bus.at(s + 5, {});
        const area = Math.abs((B.x - A.x) * (C.z - A.z) - (B.z - A.z) * (C.x - A.x));
        if (area > 1e-3) minR = Math.min(minR, Math.hypot(B.x - A.x, B.z - A.z) * Math.hypot(C.x - B.x, C.z - B.z) * Math.hypot(C.x - A.x, C.z - A.z) / (2 * area));
      }
      // mid-body centre against the lane
      const err = Math.abs(toCentre(fake.x, fake.z) - LANE);
      if (bends.some(q => Math.hypot(q[0] - fake.x, q[1] - fake.z) < 14)) corner = Math.max(corner, err);
      else { straight = Math.max(straight, err); n++; if (err > 0.6) out++; }
      const a = bus.at(s, {}).y, c = bus.at(s + 1, {}).y; grade = Math.max(grade, Math.abs(c - a));
    }
    return { loopLength: Math.round(bus.len), clips, laneErrStraight: +straight.toFixed(2), laneErrCorner: +corner.toFixed(2), straightSamples: n, outside06: out, wheelSamplesOff: wheelOff, wheelMaxOff: +wheelMax.toFixed(2), offAt, overCentreStraight: +overStraight.toFixed(2), overCentreTurn: +overTurn.toFixed(2), minRadius: +minR.toFixed(1), maxStepPerMetre: +grade.toFixed(2), stops: stops.map(s => `${s.name}@${Math.round(s.s)}`) };
  };
}
