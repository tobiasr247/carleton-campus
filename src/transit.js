// A16: computer-driven campus buses, the diesel-electric train, stop shelters, boarding/riding.
// ctx.transit = { list:[{kind,name,x,z,yaw,speed,nextStop}], riding, audit(), debug }
// Local model axes: forward = -z, right = +x (right-hand running, so doors on +x face the curb / platform).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createGround } from './player.js';
import { inside } from './terrain.js';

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
const R_NORTH = [10583763, 714072881, 496131161, 496131162, 130298112];
const R_WEST = [1333143289, 1333143291, 130297612], R_EAST = [1333143290, 1333143292, 700005219];
const R_SOUTH = [648236928, 43932579, 43932582, 76735454, 1333146684, 648236927];
const PLATFORMS = [416631398, 416631399];
const BUS_L = 12, BUS_W = 2.55, BUS_FLOOR = 0.42, LANE = 2.25, CARS = 4, CAR_L = 18, TRAIN_L = CARS * CAR_L, TRAIN_W = 2.75;
const EDGE_CLEAR = TRAIN_W / 2 + 0.14; // track centre to platform edge: half body + open door leaf + a gap
const BUS_VMAX = 9, TRAIN_VMAX = 17, BUS_DWELL = 11, TRAIN_DWELL = 20;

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
function seat(out, x, floor, z, w, facing) { // facing: -1 forward, 1 backward
  const b = -facing * 0.22;
  box(out, '#8e1f2c', x - w / 2, x + w / 2, floor + 0.42, floor + 0.52, z - 0.23, z + 0.23);
  box(out, '#8e1f2c', x - w / 2, x + w / 2, floor + 0.52, floor + 1.08, z + b - 0.05, z + b + 0.05);
  box(out, '#3a3d42', x - w / 2 + 0.05, x + w / 2 - 0.05, floor, floor + 0.42, z - 0.04, z + 0.04);
  box(out, '#e2b21c', x - w / 2, x + w / 2, floor + 1.08, floor + 1.12, z + b - 0.04, z + b + 0.04);
}

function busModel() {
  const body = [], inner = [], glass = [], H = 3.02, hw = BUS_W / 2, red = '#c4141f', white = '#eceeef', blk = '#16181b', grey = '#9aa0a6';
  const zF = -BUS_L / 2, zB = BUS_L / 2, sill = 1.32, head = 2.45, doors = [[-5.15, -3.95], [0.35, 1.65]];
  const front = { skirt: grey, lower: white, upper: white, post: blk }, rear = { skirt: red, lower: red, upper: red, post: blk };
  sideWall(body, glass, 1, hw, zF + 0.3, 1.65, BUS_FLOOR, sill, head, H, doors, front, 1.5);
  sideWall(body, glass, -1, hw, zF + 0.3, 1.65, BUS_FLOOR, sill, head, H, [], front, 1.6);
  for (const sx of [-1, 1]) {
    sideWall(body, glass, sx, hw, 1.65, zB - 0.25, BUS_FLOOR, sill, head, H, [], rear, 1.5);
    // the red sawtooth sweep behind the middle door
    for (let i = 0; i < 3; i++) quad(body, red, ...(sx > 0 ? [[hw + 0.004, 0.45 + i * 0.29, 1.66], [hw + 0.004, 0.74 + i * 0.29, 1.66], [hw + 0.004, 0.74 + i * 0.29, 1.66], [hw + 0.004, 0.6 + i * 0.29, 1.1]] : [[-hw - 0.004, 0.6 + i * 0.29, 1.1], [-hw - 0.004, 0.74 + i * 0.29, 1.66], [-hw - 0.004, 0.74 + i * 0.29, 1.66], [-hw - 0.004, 0.45 + i * 0.29, 1.66]]));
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
  for (const x of [-hw, -0.04, hw - 0.1]) box(body, blk, x, x + 0.1, 1.05, 2.55, zF, zF + 0.3);
  box(glass, '#1c2a33', -hw + 0.1, hw - 0.1, 1.05, 2.55, zF + 0.05, zF + 0.065);
  for (const sx of [-1, 1]) { box(body, '#fff6cf', sx * 0.95 - 0.17, sx * 0.95 + 0.17, 0.68, 0.84, zF - 0.012, zF + 0.01); box(body, '#ff2a20', sx * 1.05 - 0.1, sx * 1.05 + 0.1, 0.8, 1.25, zB - 0.01, zB + 0.012); box(body, '#ffb020', sx * 1.05 - 0.1, sx * 1.05 + 0.1, 1.3, 1.45, zB - 0.01, zB + 0.012); }
  // back
  box(body, red, -hw, hw, 0.5, 1.9, zB - 0.25, zB); box(body, red, -hw, hw, 2.55, H, zB - 0.25, zB);
  for (const sx of [-1, 1]) box(body, red, sx * hw - (sx > 0 ? 0.28 : 0), sx * hw + (sx < 0 ? 0.28 : 0), 1.9, 2.55, zB - 0.25, zB);
  box(glass, '#10161c', -hw + 0.28, hw - 0.28, 1.9, 2.55, zB - 0.08, zB - 0.065);
  box(body, blk, -hw, hw, 0.34, 0.55, zB - 0.02, zB + 0.07);
  // interior: floor, ceiling, seats, poles, driver
  box(inner, '#4a4e55', -hw + 0.06, hw - 0.06, 0.34, BUS_FLOOR, zF + 0.3, zB - 0.25);
  box(inner, '#d8dadd', -hw + 0.08, hw - 0.08, H - 0.05, H, zF + 0.3, zB - 0.25);
  for (const sx of [-1, 1]) box(inner, '#fffbe8', sx * 0.6 - 0.07, sx * 0.6 + 0.07, H - 0.07, H - 0.05, zF + 0.8, zB - 0.6);
  for (const z of [-2.7, -1.8, -0.9, 0, 2.3, 3.2, 4.1, 5.0]) { seat(inner, -0.82, BUS_FLOOR, z, 0.86, -1); if (z < 0 || z > 2) seat(inner, 0.82, BUS_FLOOR, z, 0.86, -1); }
  for (const [x, z] of [[0.38, -3.75], [-0.38, -2.25], [0.38, -1.35], [-0.38, 0.45], [0.38, 1.75], [-0.38, 2.75], [0.38, 3.65], [-0.38, 4.55]]) cyl(inner, '#e8b81a', 0.022, H - 0.47, x, (H + BUS_FLOOR) / 2, z);
  for (const sx of [-1, 1]) cyl(inner, '#e8b81a', 0.018, 8.4, sx * 0.4, 2.45, 0.7, 'z');
  seat(inner, -0.65, BUS_FLOOR + 0.12, -4.85, 0.55, -1);
  box(inner, '#22252a', -1.19, -0.15, 0.5, 1.28, -5.68, -5.35); // dashboard
  cyl(inner, '#111111', 0.24, 0.05, -0.65, 1.38, -5.25, 'y', 12);
  box(inner, '#27405c', -0.88, -0.42, 1.06, 1.68, -4.9, -4.68); cyl(inner, '#c99a7a', 0.13, 0.25, -0.65, 1.83, -4.82); // driver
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
  for (const sx of [-1, 1]) box(inner, '#fffbe8', sx * 0.55 - 0.08, sx * 0.55 + 0.08, top - 0.07, top - 0.05, zF + 0.5, zB - 0.5);
  for (const z of [-7.4, -6.4, -5.4, -4.4, -0.9, 0.1, 1.5, 2.5, 5.9, 6.9, 7.9]) {
    if (z < zF + 0.4 || z > zB - 0.3) continue;
    for (const sx of [-1, 1]) seat(inner, sx * 0.87, floor, z, 0.8, z === 0.1 || z === 2.5 || z === 6.9 ? 1 : -1);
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
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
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
    // cut the north end 110 m inside the far tunnel: the train waits there, out of sight
    const portal = rails.get(714072881);
    if (portal) {
      const p0 = portal.pts[0], k = pts.findIndex(p => d2(p, p0) < 1);
      if (k > 0) {
        const fromStart = pts[0][2].id === 10583763; let acc = 0, i = k;
        const dir = fromStart ? -1 : 1;
        const kept = [];
        while (i + dir >= 0 && i + dir < pts.length && acc < 110) {
          const l = d2(pts[i], pts[i + dir]);
          if (acc + l > 110) { const t = (110 - acc) / l; kept.push([pts[i][0] + (pts[i + dir][0] - pts[i][0]) * t, pts[i][1] + (pts[i + dir][1] - pts[i][1]) * t, pts[i + dir][2]]); break; }
          acc += l; i += dir; kept.push(pts[i]);
        }
        pts = fromStart ? [...kept.reverse(), ...pts.slice(k)] : [...pts.slice(0, k + 1), ...kept];
      }
    }
    const eased = smooth(resample(pts, 2), 3, 2, false);
    clearPlatforms(eased, side);
    const path = makePath(eased, false);
    const hidden = new Set([10583763, 714072881]);
    const known = path.pts.map(p => !hidden.has(p[2].id));
    let y = null;
    const fill = i => {
      const p = path.pts[i];
      if (!known[i]) return;
      y = ground.groundAt(p[0], p[1], y ?? H(p[0], p[1])); path.y[i] = y + 0.2;
    };
    const first = known.indexOf(true), last = known.lastIndexOf(true);
    for (let i = first; i <= last; i++) fill(i);
    for (let i = 0; i < first; i++) path.y[i] = path.y[first];
    for (let i = last + 1; i < path.y.length; i++) path.y[i] = path.y[last];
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
    return { path, dir, station: stop, zoneIn: Math.min(nEnd, sEnd), zoneOut: Math.max(nEnd, sEnd), ahead: dir ? 'N' : 'S' };
  });
  const platTop = platforms.length ? platforms.reduce((s, p) => s + p.top, 0) / platforms.length : 0;
  const railAtStation = southbound.at(lines[0].station, {}).y;
  const trainFloor = clamp(platTop - railAtStation, 0.6, 1.25);

  // ---------------- models
  const BM = busModel();
  const nBus = low ? 2 : 3;
  const busBody = inst(BM.body, paintMat, nBus, true), busInner = inst(BM.inner, innerMat, nBus), busGlass = inst(BM.glass, glassMat, nBus);
  const busSign = inst(signPlane(1.9, 0.3, 0), signMat, nBus * 2);
  const wheels = inst(wheelModel(), paintMat, nBus * 4);
  const endCar = trainCar(true, trainFloor), midCar = trainCar(false, trainFloor);
  const endBody = inst(endCar.body, paintMat, 4, true), endInner = inst(endCar.inner, innerMat, 4), endGlass = inst(endCar.glass, glassMat, 4);
  const midBody = inst(midCar.body, paintMat, 4, true), midInner = inst(midCar.inner, innerMat, 4), midGlass = inst(midCar.glass, glassMat, 4);
  const DM = doorModel();
  const nDoor = nBus * 4 + 2 * CARS * 8;
  const doorFrames = inst(DM.frame, paintMat, nDoor), doorGlass = inst(DM.glass, glassMat, nDoor);
  const windows = [busGlass, endGlass, midGlass, doorGlass];
  const tint = riding => { for (const m of windows) m.material = riding ? cabinGlass : glassMat; };
  const putDoor = (idx, base, x, y, z, w, h) => { M.multiplyMatrices(base, local(L, x, y, z, 1, h, w)); doorFrames.setMatrixAt(idx, M); doorGlass.setMatrixAt(idx, M); };

  // ---------------- vehicles state
  const list = [], riders = { it: null };
  const circles = (owner, n, r) => Array.from({ length: n }, () => { const c = { x: 0, z: 0, r, minY: -999, maxY: -999, owner }; colliders.dynamic.push(c); return c; });
  const buses = Array.from({ length: nBus }, (_, i) => {
    const s = (stops.length ? stops[0].s - 45 : 0) + bus.len * i / nBus;
    const b = { kind: 'bus', name: `Campus bus ${i + 1}`, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0, nextStop: '', s: ((s % bus.len) + bus.len) % bus.len, door: 0, dwell: 0, wait: 0, ignore: 0, pass: null, passT: 0, spin: 0, idx: i, m: new THREE.Matrix4() };
    b.stop = stops.findIndex(st => st.s > b.s + 1); if (b.stop < 0) b.stop = 0;
    b.circles = circles(b, 9, 1.3);
    list.push(b); return b;
  });
  const trains = [0, 1].map(i => {
    const line = lines[i];
    const t = { kind: 'train', name: `Train ${i + 1}`, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0, nextStop: 'Carleton', line, s: Math.max(TRAIN_L + 1, line.station - 230), door: 0, dwell: 0, served: false, idx: i, cars: Array.from({ length: CARS }, () => ({ m: new THREE.Matrix4(), x: 0, y: 0, z: 0, yaw: 0 })) };
    t.circles = circles(t, 30, 1.45);
    list.push(t); return t;
  });
  const state = { list, riding: null };
  ctx.transit = state;

  const P0 = {}, P1 = {};
  function placeBus(b) {
    bus.at(b.s + 3.2, P0); bus.at(b.s - 3.0, P1);
    const dx = P0.x - P1.x, dy = P0.y - P1.y, dz = P0.z - P1.z, flat = Math.hypot(dx, dz) || 1;
    b.yaw = Math.atan2(-dx, -dz); b.pitch = Math.atan2(dy, flat);
    // axles are at local z -3.2 (front) and +3.0
    b.x = P0.x - dx * 3.2 / 6.2; b.z = P0.z - dz * 3.2 / 6.2; b.y = P0.y - dy * 3.2 / 6.2;
    pose(b.m, b.x, b.y, b.z, b.yaw, b.pitch);
  }
  function drawBus(b) {
    const i = b.idx;
    busBody.setMatrixAt(i, b.m); busInner.setMatrixAt(i, b.m); busGlass.setMatrixAt(i, b.m);
    M.multiplyMatrices(b.m, local(L, 0, 2.8, -BUS_L / 2 - 0.012, 1, 1, 1, Math.PI)); busSign.setMatrixAt(i * 2, M);
    M.multiplyMatrices(b.m, local(L, BUS_W / 2 + 0.012, 2.73, -2.3, 1, 0.8, 1, Math.PI / 2)); busSign.setMatrixAt(i * 2 + 1, M);
    let w = i * 4;
    for (const z of [-3.2, 3.0]) for (const sx of [-1, 1]) { M.multiplyMatrices(b.m, local(L, sx * 1.14, 0.5, z, 1, 1, 1, 0, b.spin)); wheels.setMatrixAt(w++, M); }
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
  function placeTrain(t) {
    const path = t.line.path;
    for (let k = 0; k < CARS; k++) {
      const u = t.s - CAR_L * (k + 0.5), c = t.cars[k];
      path.at(u + CAR_L * 0.34, P0); path.at(u - CAR_L * 0.34, P1);
      const dx = P0.x - P1.x, dy = P0.y - P1.y, dz = P0.z - P1.z, flat = Math.hypot(dx, dz) || 1;
      c.x = (P0.x + P1.x) / 2; c.y = (P0.y + P1.y) / 2; c.z = (P0.z + P1.z) / 2;
      c.yaw = Math.atan2(-dx, -dz); c.pitch = Math.atan2(dy, flat);
      c.hidden = R_NORTH.indexOf(path.pts[P0.i][2].id) >= 0 && R_NORTH.indexOf(path.pts[P0.i][2].id) < 2; // deep in the far north tunnel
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

  function stepBus(b, dt) {
    const st = stops[b.stop];
    if (b.dwell > 0) {
      b.dwell -= dt; b.speed = 0;
      b.door = clamp(b.door + (b.dwell > 1.4 ? dt : -dt) * 1.2, 0, 1);
      if (b.dwell <= 0) { b.door = 0; b.stop = (b.stop + 1) % stops.length; }
    } else {
      bus.at(b.s, P0);
      let target = vlim[P0.i], brake = 2.2;
      let to = st ? (st.s - b.s + bus.len) % bus.len : Infinity;
      if (to > bus.len - 3) to = 0;
      if (to < 60) target = Math.min(target, Math.sqrt(2 * 1.1 * Math.max(0, to)) + 0.25);
      const obs = obstacles(P0.y);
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
      if (st && to - move < 0.35) { b.dwell = BUS_DWELL; b.speed = 0; }
    }
    const nx = stops[b.stop];
    b.nextStop = nx ? nx.name : '';
    placeBus(b);
  }

  const occupies = (t, sec) => { // does any part of train t sit on the single section sec ('N' or 'S')
    const l = t.line, head = t.s, tail = t.s - TRAIN_L, first = l.dir ? 'S' : 'N';
    return sec === first ? tail < l.zoneIn : head > l.zoneOut;
  };
  function stepTrain(t, dt) {
    const l = t.line, other = trains[1 - t.idx];
    if (t.dwell > 0) {
      t.dwell -= dt; t.speed = 0;
      t.door = clamp(t.door + (t.dwell > 2 ? dt : -dt), 0, 1);
      if (t.dwell <= 0) t.door = 0;
      t.nextStop = 'Carleton';
    } else {
      let target = TRAIN_VMAX, brake = 1.6;
      const toSt = l.station + TRAIN_L / 2 - t.s;
      if (!t.served) target = Math.min(target, Math.sqrt(2 * 0.8 * Math.max(0, toSt)) + 0.3);
      let to = l.path.len - t.s; // end of the line
      if (t.s <= l.zoneOut - 4 && occupies(other, l.ahead)) to = Math.min(to, l.zoneOut - 4 - t.s); // wait for the single track
      if (other.line === l && other.s > t.s) to = Math.min(to, other.s - TRAIN_L - 25 - t.s);
      target = Math.min(target, Math.sqrt(2 * 0.9 * Math.max(0, to)));
      const { gap, who } = gapAhead(l.path, t.s, 55, 1.25, obstacles(l.path.at(t.s + 8, P0).y).filter(o => !(o.player && o.feet > P0.y + 0.55))); // platform-level players are never "on the track"
      if (who) { target = Math.min(target, Math.sqrt(2 * 3.5 * Math.max(0, gap - 3))); brake = 9; }
      t.speed += clamp(target - t.speed, -brake * dt, 0.9 * dt);
      let move = t.speed * dt;
      if (!t.served) move = Math.min(move, Math.max(0, toSt));
      t.s = Math.min(t.s + move, l.path.len);
      if (!t.served && toSt - move < 0.3) { t.served = true; t.dwell = TRAIN_DWELL; t.speed = 0; }
      t.nextStop = !t.served ? 'Carleton' : l.dir ? 'North tunnel (turns back)' : 'South end (turns back)';
      if (l.path.len - t.s < 0.5) reverse(t);
    }
    placeTrain(t);
  }
  function reverse(t) {
    const old = t.line, next = lines[1 - old.dir];
    const tail = old.path.at(t.s - TRAIN_L, {});
    t.line = next; t.s = next.path.nearest(tail.x, tail.z).s; t.served = false; t.speed = 0;
    if (state.riding === t) { // same physical seat, seen from the other end
      ride.car = CARS - 1 - ride.car; ride.x = -ride.x; ride.z = -ride.z; ride.base += Math.PI;
    }
  }

  // ---------------- boarding
  const ride = { x: 0, y: 0, z: 0, car: 0, base: 0, v: null };
  const atStop = v => v.kind === 'train' ? v.door > 0.6 : v.door > 0.6 || (v.speed < 1 && stops.some(st => { const d = (st.s - v.s + bus.len) % bus.len; return Math.min(d, bus.len - d) < 8; }));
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
  function board(v) {
    const pl = ctx.player, door = nearestDoor(v, pl.position);
    if (v.kind === 'bus') { ride.car = 0; ride.x = -0.74; ride.y = BUS_FLOOR + 1.2; ride.z = -0.82; }
    else { ride.car = door.car === 0 ? 1 : door.car === CARS - 1 ? CARS - 2 : door.car; ride.x = -0.96; ride.y = trainFloor + 1.22; ride.z = -0.9; }
    ride.v = v; state.riding = v; pl.setRide(ride); tint(true);
    ride.base = yawOf(v); pl.face(yawOf(v) + 0.45); // window seat: look ahead and a little out of the window
    ctx.interact.exclusive = {
      label: () => atStop(v) ? `Get off at ${v.kind === 'train' ? 'Carleton' : v.nextStop}` : '',
      action: () => { if (atStop(v)) leave(v); },
    };
    camera(v);
    ctx.ui?.toast?.(`${v.name}: next stop ${v.nextStop}`);
  }
  function leave(v) {
    const pl = ctx.player;
    const door = doorPoints(v).filter(d => d.car === ride.car).sort((a, b) => Math.abs(a.lz - ride.z) - Math.abs(b.lz - ride.z))[0];
    const yaw = yawOf(v), rx = Math.cos(yaw), rz = -Math.sin(yaw), extra = v.kind === 'bus' ? 0.9 : 0.95;
    const x = door.x + rx * extra, z = door.z + rz * extra;
    const y = v.kind === 'train' ? platTop + 0.1 : ground.groundAt(x, z, v.y + 0.3) + 0.1;
    state.riding = null; ride.v = null; ctx.interact.exclusive = null; tint(false);
    pl.setRide(null, { x, z, y, yaw: yaw - Math.PI / 2 });
  }
  for (const v of list) {
    let door = { x: 1e9, y: 0, z: 1e9 };
    ctx.interact?.register({
      pos: () => door, r: 2.7,
      enabled: () => {
        const p = ctx.player.position;
        if (!(v.door > 0.6) || (v.x - p.x) ** 2 + (v.z - p.z) ** 2 > 2500) return false;
        door = nearestDoor(v, p); return true;
      },
      label: () => v.kind === 'bus' ? 'Board the campus bus' : 'Board the train',
      action: () => board(v),
    });
  }

  const flag = () => { for (const m of [busBody, busInner, busGlass, busSign, wheels, endBody, endInner, endGlass, midBody, midInner, midGlass, doorFrames, doorGlass]) m.instanceMatrix.needsUpdate = true; };
  // seconds until the next train is standing at each platform (station.js boards): W = southbound, E = northbound
  function eta(dir) {
    let best = Infinity;
    for (const t of trains) {
      let time = t.dwell > 0 ? t.dwell : 0, d = t.line.dir;
      if (d === dir && t.dwell > 0) { best = 0; continue; }
      let from = t.s, served = t.served;
      while (d !== dir || served) { // run to the end of this line, turn round
        const l = lines[d], next = lines[1 - d];
        if (!served) time += TRAIN_DWELL;
        time += (l.path.len - from) / 14;
        from = TRAIN_L; d = next.dir; served = false;
      }
      best = Math.min(best, time + Math.max(0, lines[d].station + TRAIN_L / 2 - from) / 14);
    }
    return Math.round(best);
  }
  function step(dt) {
    for (const b of buses) { stepBus(b, dt); drawBus(b); }
    for (const t of trains) { stepTrain(t, dt); drawTrain(t); }
    flag();
    if (ctx.station) { ctx.station.eta ||= {}; ctx.station.eta.W = eta(0); ctx.station.eta.E = eta(1); }
    if (state.riding && ctx.player) camera(state.riding);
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
  state.debug = { board, leave, ride, bus, stops, lines, buses, trains, platforms, platTop, trainFloor, railAtStation, stationZ, step };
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
