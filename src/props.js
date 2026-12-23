// A12 — street furniture, signals, signs and parked scenery cars.
// Draw calls: repeated things are InstancedMeshes (one per kind) refilled by distance / view direction, so nothing
// campus-wide is ever drawn whole; rare things are merged into one static mesh that chunk.js tiles.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pip } from './geom.js';
import { createWorld } from './player.js';

// OSM bus_stop nodes that transit.js furnishes with a pole / shelter (keep in step with its STOPS)
const BUS_STOPS = [[-39, 115], [93, 53], [41, -141], [-57, -211], [168, 206]];
const CAMPUS = [-700, 360, -520, 660]; // x0, x1, z0, z1: parking lots that get parked cars, roads that get hydrants

export function build(ctx) {
  const { THREE, scene, data, colliders, terrain } = ctx;
  const pts = data.points;
  if (!pts) return;
  const H = terrain.heightAt;
  const level = ctx.quality?.level || 'medium';
  const RK = level === 'low' ? 0.65 : level === 'high' ? 1.4 : 1; // view distance scale
  const shadows = level !== 'low';

  // ================= exclusion tests =================
  const rings = data.buildings.map((b) => ({ r: b.outer, b: bbox(b.outer) }));
  const water = data.areas.filter((a) => a.kind === 'water').map((a) => ({ r: a.outer, b: bbox(a.outer) }));
  const claimedRings = rings.filter((_, i) => ctx.claimed?.has(data.buildings[i].style));
  const station = (ctx.stationZone || []).map((r) => ({ r, b: bbox(r) })); // station.js builds everything in here
  const A6_BOX = [-310, -140, 330, 480]; // library quad: A6 places its own lamps/benches here
  function bbox(r) { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (const [x, z] of r) { if (x < a) a = x; if (x > b) b = x; if (z < c) c = z; if (z > d) d = z; } return [a, b, c, d]; }
  const inAny = (list, x, z) => list.some(({ r, b }) => x >= b[0] && x <= b[1] && z >= b[2] && z <= b[3] && pip(x, z, r));
  const inA6 = (x, z) => x > A6_BOX[0] && x < A6_BOX[1] && z > A6_BOX[2] && z < A6_BOX[3];
  const inStation = (x, z) => inAny(station, x, z);
  const inCampus = (x, z) => x > CAMPUS[0] && x < CAMPUS[1] && z > CAMPUS[2] && z < CAMPUS[3];
  const stairRings = (ctx.floors || []).filter((f) => ['stairs', 'steps', 'ramp', 'landing'].includes(f.kind)).map((f) => ({ r: f.ring, b: bbox(f.ring) }));
  const stepRoads = data.roads.filter((r) => r.kind === 'steps' && r.pts.length > 1);
  const segD = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)); return Math.hypot(ax + dx * t - x, az + dz * t - z); };
  let droppedStairs = 0;
  function onStairs(x, z) {
    for (const { r, b } of stairRings) {
      if (x < b[0] - 0.8 || x > b[1] + 0.8 || z < b[2] - 0.8 || z > b[3] + 0.8) continue;
      if (pip(x, z, r)) return true;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (segD(x, z, r[j][0], r[j][1], r[i][0], r[i][1]) < 0.8) return true;
    }
    for (const rd of stepRoads) {
      const lim = (rd.width || 2) / 2 + 0.8;
      for (let i = 0; i < rd.pts.length - 1; i++) if (segD(x, z, rd.pts[i][0], rd.pts[i][1], rd.pts[i + 1][0], rd.pts[i + 1][1]) < lim) return true;
    }
    return false;
  }
  const ok = (x, z, skipA6) => {
    if (inStation(x, z) || inAny(rings, x, z) || inAny(water, x, z) || (skipA6 && inA6(x, z))) return false;
    if (onStairs(x, z)) { droppedStairs++; return false; }
    return true;
  };

  // ================= road / path ribbons =================
  const RCAR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'living_street']);
  const RPATH = new Set(['footway', 'path', 'pedestrian', 'cycleway', 'corridor', 'track']);
  const ribs = []; // hw = rendered half width + 0.3 m
  const CS = 25, grid = new Map(), EMPTY = [];
  for (const r of data.roads) {
    if (!r.pts || r.pts.length < 2 || r.tunnel || r.campusTunnel) continue;
    const car = RCAR.has(r.kind); if (!car && (!RPATH.has(r.kind) || r.bridge)) continue;
    const hw = (car ? (r.width || 6) : Math.max(r.width || 2.5, 2.8)) / 2 + 0.3;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
      const s = { ax, az, bx, bz, hw, car };
      ribs.push(s);
      // every cell within 40 m, so near-road queries are one lookup
      for (let cx = Math.floor((Math.min(ax, bx) - 40) / CS); cx <= Math.floor((Math.max(ax, bx) + 40) / CS); cx++)
        for (let cz = Math.floor((Math.min(az, bz) - 40) / CS); cz <= Math.floor((Math.max(az, bz) + 40) / CS); cz++) {
          const k = cx + ',' + cz; let c = grid.get(k); if (!c) grid.set(k, c = []); c.push(s);
        }
    }
  }
  const near = (x, z) => grid.get(Math.floor(x / CS) + ',' + Math.floor(z / CS)) || EMPTY;
  function ribNear(s, x, z) { // closest point on segment + distance
    const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
    const px = s.ax + dx * t, pz = s.az + dz * t; return [px, pz, Math.hypot(px - x, pz - z)];
  }
  const inRib = (x, z) => near(x, z).some((s) => ribNear(s, x, z)[2] < s.hw);
  const vehRib = (x, z, m = 0) => near(x, z).some((s) => s.car && ribNear(s, x, z)[2] < s.hw + m);
  function nearestSeg(x, z, car, max) { // closest ribbon centreline of one kind: {s, px, pz, d}
    let best = null;
    for (const s of near(x, z)) { if (s.car !== car) continue; const n = ribNear(s, x, z); if (n[2] < max && (!best || n[2] < best.d)) best = { s, px: n[0], pz: n[1], d: n[2] }; }
    return best;
  }
  // move a post out of a ribbon: perpendicular to the deepest centreline, to edge + 0.5 m; null = drop
  function offRibbon(x, z, inside = inRib) {
    if (!inside(x, z)) return [x, z, false];
    let bs = null, bp = null, bpen = -1e9;
    for (const s of near(x, z)) { if (inside === vehRib && !s.car) continue; const n = ribNear(s, x, z); if (n[2] < s.hw && s.hw - n[2] > bpen) { bpen = s.hw - n[2]; bs = s; bp = n; } }
    let ux = x - bp[0], uz = z - bp[1]; const d = Math.hypot(ux, uz);
    if (d < 0.05) { const l = Math.hypot(bs.bx - bs.ax, bs.bz - bs.az) || 1; ux = -(bs.bz - bs.az) / l; uz = (bs.bx - bs.ax) / l; } else { ux /= d; uz /= d; }
    for (const sg of [1, -1]) {
      const T = bs.hw + 0.5, nx = bp[0] + ux * sg * T, nz = bp[1] + uz * sg * T;
      if (Math.hypot(nx - x, nz - z) > 6 || inside(nx, nz) || !ok(nx, nz, true)) continue;
      return [nx, nz, true];
    }
    return null;
  }
  // yaw so that +z local (front) faces the nearest path or road
  const rnd = (x, z, k = 0) => { const s = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453; return s - Math.floor(s); };
  function faceNearest(x, z) {
    const n = nearestSeg(x, z, false, 15) || nearestSeg(x, z, true, 15);
    return n ? Math.atan2(n.px - x, n.pz - z) : rnd(x, z) * 6.283;
  }

  // ================= geometry helpers (vertex coloured, footprint at y=0) =================
  const tmpC = new THREE.Color();
  function paint(g, col, pm) { // pm = [tint by instance colour, gloss] (cars only)
    if (g.index) g = g.toNonIndexed();
    const c = tmpC.set(col), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    if (pm) { const b = new Float32Array(n * 2); for (let i = 0; i < n; i++) { b[i * 2] = pm[0]; b[i * 2 + 1] = pm[1]; } g.setAttribute('pm', new THREE.BufferAttribute(b, 2)); }
    g.deleteAttribute('uv');
    return g;
  }
  const merge = (arr) => mergeGeometries(arr);
  // box sitting on y (bottom); optional tilt about x applied before placing
  function box(w, h, d, x, y, z, col, rx = 0, rz = 0) {
    const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); g.translate(x, y + h / 2, z); return paint(g, col);
  }
  function cyl(rt, rb, h, x, y, z, col, seg = 8, open = false) {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open); g.translate(x, y + h / 2, z); return paint(g, col);
  }
  const tube = (rt, rb, h, y, col, seg = 8) => cyl(rt, rb, h, 0, y, 0, col, seg, true);
  function disc(r, seg, x, y, z, col, flip) { const g = new THREE.CircleGeometry(r, seg, seg === 8 ? Math.PI / 8 : 0); if (flip) g.rotateY(Math.PI); g.translate(x, y, z); return paint(g, col); }
  function vquad(w, h, x, y, z, col, flip = true) { const g = new THREE.PlaneGeometry(w, h); if (flip) g.rotateY(Math.PI); g.translate(x, y, z); return paint(g, col); }

  const BLACK = 0x17181b, DARK = 0x2b2d31, STEEL = 0x8a9096, YEL = 0xe0ae28, POLE = 0x2c2e32;
  const WOODS = [0x9a6a3c, 0x8a5a33, 0xa5744a];

  // ---- campus lamp: flared base, slim pole, yellow/black band at 2 m, round smoked lantern with cage and cap
  const lampNearGeo = () => {
    const g = [
      tube(0.075, 0.13, 0.12, 0, BLACK, 10), tube(0.058, 0.075, 0.28, 0.12, BLACK, 10),
      tube(0.047, 0.056, 3.15, 0.4, BLACK, 8),
      tube(0.066, 0.066, 0.26, 1.87, YEL, 8), tube(0.069, 0.069, 0.035, 1.87, BLACK, 8), tube(0.069, 0.069, 0.035, 2.095, BLACK, 8),
      tube(0.085, 0.05, 0.08, 3.53, BLACK, 10), tube(0.19, 0.085, 0.09, 3.6, BLACK, 10),
      tube(0.2, 0.175, 0.34, 3.69, 0x9b988a, 10),
      tube(0.215, 0.215, 0.035, 4.02, BLACK, 10), tube(0.06, 0.27, 0.16, 4.05, BLACK, 10),
      cyl(0.02, 0.06, 0.09, 0, 4.21, 0, BLACK, 6),
    ];
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.79; g.push(box(0.018, 0.34, 0.018, Math.cos(a) * 0.195, 3.69, Math.sin(a) * 0.195, BLACK)); }
    return merge(g);
  };
  const lampFarGeo = () => merge([
    tube(0.055, 0.07, 3.6, 0, BLACK, 4), tube(0.075, 0.075, 0.28, 1.86, YEL, 4),
    tube(0.2, 0.16, 0.45, 3.6, 0x6f6d64, 6), cyl(0.02, 0.27, 0.2, 0, 4.05, 0, BLACK, 6),
  ]);
  // ---- street light: unit-height tapered pole (scaled per light) + davit arm with cobra head (moved to the top)
  const cobraPoleGeo = () => merge([tube(0.075, 0.125, 1, 0, 0xffffff, 8)]);
  const cobraHeadGeo = () => {
    const head = new THREE.SphereGeometry(0.5, 8, 5); head.scale(0.36, 0.2, 0.72); head.translate(0, -0.02, 2.15);
    return merge([
      box(0.07, 0.07, 0.95, 0, -0.33, 0.42, 0x8d9298, -0.42), box(0.065, 0.065, 1.05, 0, -0.1, 1.35, 0x8d9298, -0.04),
      paint(head, 0x6d7278), box(0.2, 0.05, 0.3, 0, -0.16, 2.22, 0xe8e6d8), cyl(0.09, 0.09, 0.08, 0, -0.01, 0, 0x8d9298, 8),
    ]);
  };
  // ---- bench: slatted timber on cast metal end frames, arm rests
  const benchGeo = () => {
    const g = [];
    for (let i = 0; i < 5; i++) g.push(box(1.74, 0.035, 0.078, 0, 0.43, -0.18 + i * 0.096, WOODS[i % 3]));
    for (let i = 0; i < 3; i++) g.push(box(1.74, 0.095, 0.03, 0, 0.55 + i * 0.12, -0.235 - i * 0.028, WOODS[(i + 1) % 3], -0.22));
    for (const sx of [-0.8, 0.8]) g.push(
      box(0.05, 0.43, 0.06, sx, 0, 0.18, DARK), box(0.05, 0.92, 0.055, sx, 0, -0.25, DARK, -0.1),
      box(0.05, 0.045, 0.46, sx, 0.385, -0.02, DARK), box(0.065, 0.04, 0.48, sx, 0.63, -0.01, DARK), box(0.045, 0.21, 0.045, sx, 0.43, 0.18, DARK));
    return merge(g);
  };
  // ---- black slatted litter can
  const binGeo = () => {
    const g = [cyl(0.2, 0.19, 0.7, 0, 0.06, 0, 0x0e0f11, 10), tube(0.285, 0.285, 0.06, 0.8, 0x33363b, 12), tube(0.27, 0.27, 0.05, 0.08, 0x26282c, 12),
      cyl(0.17, 0.27, 0.07, 0, 0.86, 0, 0x26282c, 12, true), cyl(0.06, 0.09, 0.08, 0, 0, 0, 0x26282c, 6, true)];
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * 6.2832, s = box(0.07, 0.74, 0.016, 0, 0.08, 0, i % 2 ? 0x1d1f22 : 0x2a2d31);
      s.rotateY(a); s.translate(Math.sin(a) * 0.265, 0, Math.cos(a) * 0.265); g.push(s);
    }
    return merge(g);
  };
  const bikeGeo = () => {
    const g = [];
    for (const x of [-0.75, 0, 0.75]) {
      const t = new THREE.TorusGeometry(0.3, 0.025, 5, 8, Math.PI); t.rotateY(Math.PI / 2); t.translate(x, 0.52, 0);
      g.push(paint(t, STEEL), cyl(0.025, 0.025, 0.52, x, 0, -0.3, STEEL, 5, true), cyl(0.025, 0.025, 0.52, x, 0, 0.3, STEEL, 5, true),
        cyl(0.07, 0.07, 0.02, x, 0, -0.3, DARK, 6), cyl(0.07, 0.07, 0.02, x, 0, 0.3, DARK, 6));
    }
    return merge(g);
  };
  const picnicGeo = () => {
    const g = [];
    for (let i = 0; i < 4; i++) g.push(box(1.85, 0.045, 0.18, 0, 0.73, -0.285 + i * 0.19, WOODS[i % 3]));
    for (const s of [-1, 1]) for (let i = 0; i < 2; i++) g.push(box(1.85, 0.045, 0.14, 0, 0.43, s * (0.63 + i * 0.15), WOODS[(i + 1) % 3]));
    for (const x of [-0.7, 0.7]) g.push(
      box(0.07, 0.8, 0.07, x, -0.02, 0.42, DARK, -0.42), box(0.07, 0.8, 0.07, x, -0.02, -0.42, DARK, 0.42),
      box(0.07, 0.06, 1.65, x, 0.37, 0, DARK), box(0.07, 0.05, 0.75, x, 0.68, 0, DARK));
    return merge(g);
  };

  // ================= parked scenery cars: four original bodies =================
  // Profiles run front (-z) to back. lower: [z, bottom, belt, halfWidth]; cabin: [z, roofY, halfWidthAtRoof]
  const BODIES = [
    { len: 4.6, w: 0.91, r: 0.33, axle: 1.42, // saloon
      lower: [[-2.3, 0.42, 0.66, 0.72], [-2.12, 0.28, 0.76, 0.88], [-1.05, 0.27, 0.92, 0.91], [0.1, 0.27, 0.95, 0.91], [1.35, 0.28, 0.99, 0.9], [2.14, 0.32, 0.98, 0.86], [2.3, 0.46, 0.82, 0.74]],
      cabin: [[-0.98, 0.92, 0.8], [-0.2, 1.43, 0.66], [0.75, 1.42, 0.66], [1.6, 0.99, 0.76]] },
    { len: 4.0, w: 0.88, r: 0.31, axle: 1.25, // hatchback
      lower: [[-2.0, 0.42, 0.66, 0.7], [-1.83, 0.28, 0.78, 0.85], [-0.95, 0.27, 0.94, 0.88], [0.2, 0.27, 0.97, 0.88], [1.3, 0.28, 1.0, 0.88], [1.88, 0.32, 1.0, 0.84], [2.0, 0.48, 0.85, 0.74]],
      cabin: [[-0.95, 0.93, 0.78], [-0.25, 1.5, 0.66], [1.2, 1.47, 0.66], [1.9, 0.99, 0.74]] },
    { len: 4.7, w: 0.96, r: 0.38, axle: 1.45, // crossover
      lower: [[-2.35, 0.52, 0.86, 0.78], [-2.18, 0.36, 0.98, 0.93], [-1.1, 0.34, 1.11, 0.96], [0.1, 0.34, 1.13, 0.96], [1.4, 0.35, 1.15, 0.96], [2.2, 0.4, 1.14, 0.92], [2.35, 0.56, 0.98, 0.82]],
      cabin: [[-1.08, 1.1, 0.86], [-0.48, 1.73, 0.74], [1.75, 1.7, 0.74], [2.22, 1.14, 0.82]] },
    { len: 5.3, w: 1.0, r: 0.4, axle: 1.72, bed: true, // pickup
      lower: [[-2.65, 0.55, 0.95, 0.83], [-2.48, 0.4, 1.08, 0.97], [-1.4, 0.38, 1.18, 1.0], [-0.2, 0.38, 1.2, 1.0], [0.75, 0.38, 1.2, 1.0], [2.55, 0.42, 1.2, 0.98], [2.65, 0.55, 1.12, 0.94]],
      cabin: [[-1.45, 1.17, 0.9], [-0.95, 1.89, 0.8], [0.55, 1.87, 0.8], [0.72, 1.2, 0.9]] },
  ];
  const PAINT = [1, 1], GLASS = [0, 1], MATTE = [0, 0], CHROME = [0, 0.8], WHITE = 0xffffff, GL = 0x1c2a33, RUBBER = 0x0d0e10;
  function loft(rows, col, pm, closeEnds) { // rows = cross-sections (arrays of [x,y,z]) with equal point count, open strip per pair
    const p = [], tri = (a, b, c) => p.push(...a, ...b, ...c);
    const n = rows[0].length;
    for (let s = 0; s + 1 < rows.length; s++) for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, a = rows[s][i], b = rows[s][j], c = rows[s + 1][j], d = rows[s + 1][i];
      tri(a, c, b); tri(a, d, c);
    }
    if (closeEnds) for (let i = 1; i + 1 < n; i++) { tri(rows[0][0], rows[0][i], rows[0][i + 1]); const e = rows[rows.length - 1]; tri(e[0], e[i + 1], e[i]); }
    return buf(p, col, pm);
  }
  function buf(p, col, pm) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return paint(g, col, pm);
  }
  // quad a,b,c,d listed counter-clockwise seen from outside
  const face = (a, b, c, d, col, pm) => buf([...a, ...b, ...c, ...a, ...c, ...d], col, pm);
  const pbox = (w, h, d, x, y, z, col, pm) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return paint(g, col, pm); };
  function carGeo(B) {
    const g = [];
    // lower body: rounded 8-point section, listed counter-clockwise seen from the front
    g.push(loft(B.lower.map(([z, yb, bt, w]) => [
      [w * 0.9, yb, z], [-w * 0.9, yb, z], [-w, yb + 0.2, z], [-w * 0.99, bt - 0.09, z],
      [-w * 0.88, bt, z], [w * 0.88, bt, z], [w * 0.99, bt - 0.09, z], [w, yb + 0.2, z]]), WHITE, PAINT, true));
    // greenhouse: glass sides, windscreen and rear window; painted roof and pillars
    const C = B.cabin, beltAt = (z) => { let y = B.lower[0][2]; for (let i = 0; i + 1 < B.lower.length; i++) { const a = B.lower[i], b = B.lower[i + 1]; if (z >= a[0] && z <= b[0]) return a[2] + (b[2] - a[2]) * (z - a[0]) / (b[0] - a[0]); } return y; };
    const top = (i, s) => [s * C[i][2], C[i][1], C[i][0]];
    const wide = (i) => B.lower[3][3] * 0.9;
    const base = (i, s) => [s * wide(i), beltAt(C[i][0]) - 0.02, C[i][0]];
    // sides (left x<0 and right)
    for (const s of [-1, 1]) {
      const tris = [[base(0, s), base(1, s), top(1, s)], [base(1, s), base(2, s), top(2, s)], [base(1, s), top(2, s), top(1, s)], [base(2, s), base(3, s), top(2, s)]];
      const p = []; for (const [a, b, c] of tris) p.push(...a, ...(s > 0 ? b : c), ...(s > 0 ? c : b));
      // faces on +x are counter-clockwise from outside when walking towards -z
      const out = []; for (let i = 0; i < p.length; i += 9) out.push(p[i], p[i + 1], p[i + 2], p[i + 6], p[i + 7], p[i + 8], p[i + 3], p[i + 4], p[i + 5]);
      g.push(buf(out, GL, GLASS));
      // B pillar + waist strip
      const mz = (C[1][0] + C[2][0]) / 2, ry = (C[1][1] + C[2][1]) / 2, by = beltAt(mz) - 0.02, bx = s * (wide(0) + 0.006), tx = s * (C[1][2] + 0.008);
      const pil = [[bx, by, mz - 0.06], [bx, by, mz + 0.06], [tx, ry, mz + 0.06], [tx, ry, mz - 0.06]];
      g.push(s > 0 ? face(pil[1], pil[0], pil[3], pil[2], 0x111214, CHROME) : face(pil[0], pil[1], pil[2], pil[3], 0x111214, CHROME));
    }
    const across = (a, b, col, pm) => face(a(1), a(-1), b(-1), b(1), col, pm); // a = front/lower edge, b = next edge
    g.push(across((s) => base(0, s), (s) => top(1, s), GL, GLASS));       // windscreen
    g.push(across((s) => top(1, s), (s) => top(2, s), WHITE, PAINT));     // roof
    g.push(across((s) => top(2, s), (s) => base(3, s), GL, GLASS));       // rear window
    if (B.bed) { // open load bed: dark floor and raised side rails
      g.push(pbox(1.72, 0.02, 1.72, 0, 1.213, 1.68, 0x1a1b1d, MATTE));
      for (const s of [-1, 1]) g.push(pbox(0.11, 0.12, 1.85, s * 0.9, 1.26, 1.68, WHITE, PAINT));
      g.push(pbox(1.9, 0.12, 0.09, 0, 1.26, 2.56, WHITE, PAINT), pbox(1.9, 0.12, 0.09, 0, 1.26, 0.8, WHITE, PAINT));
    }
    // wheels: tyre, alloy face, dark arch behind
    const hw = B.w;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const z = sz * B.axle, r = B.r;
      const tyre = new THREE.CylinderGeometry(r, r, 0.24, 14, 1, true); tyre.rotateZ(Math.PI / 2); tyre.translate(sx * (hw - 0.1), r, z); g.push(paint(tyre, RUBBER, MATTE));
      const ring = (rad, x, col, pm, seg) => { const c = new THREE.CircleGeometry(rad, seg); c.rotateY(sx * Math.PI / 2); c.translate(sx * x, r, z); return paint(c, col, pm); };
      g.push(ring(r, hw + 0.02, RUBBER, MATTE, 14), ring(r * 0.66, hw + 0.025, 0xb9bfc6, CHROME, 10), ring(r * 0.2, hw + 0.03, 0x3a3d42, CHROME, 6));
      const arch = new THREE.CircleGeometry(r + 0.075, 8, 0, Math.PI); arch.rotateY(sx * Math.PI / 2); arch.translate(sx * (hw + 0.008), r, z); g.push(paint(arch, 0x08090a, MATTE));
    }
    // lights, grille, plates, mirrors, sills
    const f = B.lower[0], a = B.lower[B.lower.length - 1];
    for (const s of [-1, 1]) {
      g.push(pbox(0.32, 0.11, 0.05, s * (f[3] - 0.2), f[2] - 0.08, f[0] - 0.005, 0xf4f3ea, GLASS),
        pbox(0.28, 0.13, 0.05, s * (a[3] - 0.17), a[2] - 0.09, a[0] + 0.005, 0x8e0f10, GLASS),
        pbox(0.22, 0.13, 0.12, s * (wide(0) + 0.09), beltAt(C[0][0]) + 0.08, C[0][0] + 0.28, WHITE, PAINT),
        pbox(0.04, 0.1, B.axle * 2 - B.r * 2 - 0.2, s * (hw - 0.012), B.lower[3][1] + 0.08, 0, 0x141518, MATTE));
    }
    g.push(pbox(f[3] * 0.9, 0.15, 0.04, 0, f[1] + 0.12, f[0] - 0.004, 0x0c0d0f, MATTE),
      pbox(0.36, 0.13, 0.02, 0, a[1] + 0.2, a[0] + 0.012, 0xdfe2e6, CHROME));
    return merge(g);
  }
  const carFarGeo = () => { // unit-ish saloon: scaled per body
    const g = [], sect = (z, yb, yt, w) => [[w, yb, z], [-w, yb, z], [-w, yt, z], [w, yt, z]];
    g.push(loft([sect(-2.3, 0.3, 0.8, 0.82), sect(-1.0, 0.28, 0.95, 0.91), sect(2.3, 0.32, 0.98, 0.86)], WHITE, PAINT, true));
    g.push(loft([sect(-1.0, 0.94, 0.95, 0.78), sect(-0.2, 0.94, 1.43, 0.67), sect(0.8, 0.94, 1.43, 0.67), sect(1.6, 0.96, 0.99, 0.76)], GL, GLASS, false));
    g.push(face([-0.66, 1.44, -0.2], [-0.66, 1.44, 0.8], [0.66, 1.44, 0.8], [0.66, 1.44, -0.2], WHITE, PAINT));
    for (const z of [-1.42, 1.42]) g.push(pbox(1.86, 0.5, 0.58, 0, 0.26, z, RUBBER, MATTE));
    return merge(g);
  };

  // ================= materials =================
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 });
  const woodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  const litMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const carMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  carMat.onBeforeCompile = (s) => { // per-vertex: which parts take the instance paint colour, and how glossy
    s.vertexShader = 'attribute vec2 pm;\nvarying float vGloss;\n' + s.vertexShader.replace('#include <color_vertex>',
      'vColor = color;\n#ifdef USE_INSTANCING_COLOR\nvColor *= mix(vec3(1.0), instanceColor, pm.x);\n#endif\nvGloss = pm.y;');
    s.fragmentShader = 'varying float vGloss;\n' + s.fragmentShader
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.92, 0.24, vGloss);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.3 * vGloss;');
  };
  carMat.customProgramCacheKey = () => 'props-car';

  // ================= distance-culled instancing =================
  const root = new THREE.Group(); root.name = 'props'; scene.add(root);
  const dummy = new THREE.Object3D();
  const sets = [];
  const triOf = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  function matrix(x, y, z, yaw, sx = 1, sy = 1, sz = 1) {
    dummy.position.set(x, y, z); dummy.rotation.set(0, yaw, 0); dummy.scale.set(sx, sy, sz); dummy.updateMatrix();
    return dummy.matrix.elements.slice();
  }
  // items: {x, z, m, c?}. Drawn when rMin <= distance < rMax (and not behind the camera).
  function addSet(name, geo, material, items, rMin, rMax, cast) {
    if (!items.length) return;
    const mesh = new THREE.InstancedMesh(geo, material, items.length);
    mesh.name = 'props-' + name;
    const col = items[0].c ? new Float32Array(items.length * 3) : null;
    if (col) mesh.instanceColor = new THREE.InstancedBufferAttribute(col, 3);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false; mesh.count = 0; mesh.visible = false;
    mesh.castShadow = cast && shadows; mesh.receiveShadow = true;
    root.add(mesh);
    sets.push({ name, mesh, items, col, r0: rMin * RK, r1: rMax * RK, tri: triOf(geo) });
  }
  const view = new THREE.Vector3(), last = { x: 1e9, z: 1e9, dx: 0, dz: 0 };
  function refill(force) {
    const cam = ctx.camera, cx = cam.position.x, cz = cam.position.z;
    cam.getWorldDirection(view);
    let dx = view.x, dz = view.z; const l = Math.hypot(dx, dz);
    if (l > 0.35) { dx /= l; dz /= l; } else { dx = dz = 0; } // looking down/up: no direction cull
    if (!force && Math.hypot(cx - last.x, cz - last.z) < 3 && Math.abs(dx - last.dx) + Math.abs(dz - last.dz) < 0.12) return;
    last.x = cx; last.z = cz; last.dx = dx; last.dz = dz;
    const flat = dx === 0 && dz === 0;
    for (const s of sets) {
      const out = s.mesh.instanceMatrix.array, a = s.r0 * s.r0, b = s.r1 * s.r1;
      let n = 0;
      for (const it of s.items) {
        const rx = it.x - cx, rz = it.z - cz, d2 = rx * rx + rz * rz;
        if (d2 < a || d2 >= b) continue;
        // keep what is inside ~±70 degrees of the view (plus everything close, for shadows and fast turns)
        if (!flat && d2 > 900 && rx * dx + rz * dz < 0.34 * Math.sqrt(d2)) continue;
        out.set(it.m, n * 16);
        if (s.col) s.col.set(it.c, n * 3);
        n++;
      }
      s.mesh.count = n; s.mesh.visible = n > 0;
      s.mesh.instanceMatrix.needsUpdate = true;
      if (s.col) s.mesh.instanceColor.needsUpdate = true;
    }
  }

  // ================= lamps =================
  const counts = {};
  const nearBusStop = (x, z, r) => BUS_STOPS.some(([bx, bz]) => Math.hypot(bx - x, bz - z) < r);
  const lampStats = { osm: (pts.lamp || []).length, osmDupCity: 0, osmMoved: 0, osmDropped: 0, city: 0, cityWall: 0, cityMoved: 0, cityDropped: 0 };
  const cityAll = ctx.streetlights?.lights || ctx.streetlights || [];
  lampStats.city = cityAll.length;
  const lamps = [], cobras = [];
  const addLamp = (x, z, h) => {
    const y = H(x, z) + 0.02;
    lamps.push({ x, z, m: matrix(x, y, z, rnd(x, z) * 6.283, 1, h / 4.2, 1) });
    colliders.addCircle(x, z, 0.16, y - 1, y + h);
  };
  for (const L of cityAll) {
    const [cx, cz, ch, head, poleType, lt] = L;
    if (lt === 'WP' || poleType === 'WALL') { lampStats.cityWall++; continue; }
    if (!ok(cx, cz, false)) { lampStats.cityDropped++; continue; }
    const o = offRibbon(cx, cz); if (!o || vehRib(o[0], o[1])) { lampStats.cityDropped++; continue; }
    if (o[2]) lampStats.cityMoved++;
    const [x, z] = o, cobra = /COBRA|GCM|GCL|GLCL|GA02|GULLWING/.test(head) || /DAVIT/.test(poleType);
    const h = ch || (cobra ? 9 : 4.5);
    if (!cobra) { addLamp(x, z, Math.min(h, 6)); continue; }
    const n = nearestSeg(x, z, true, 40), y = H(x, z) + 0.02, yaw = n ? Math.atan2(n.px - x, n.pz - z) : rnd(x, z) * 6.283;
    const c = tmpC.set(/WOOD/.test(poleType) ? 0x6b4a2f : 0x8d9298).toArray();
    cobras.push({ x, z, c, m: matrix(x, y, z, yaw, 1, h, 1), head: matrix(x, y + h, z, yaw) });
    colliders.addCircle(x, z, 0.2, y - 1, y + h);
  }
  for (const p of pts.lamp || []) {
    const x = p[0], z = p[1];
    if (cityAll.some((c) => Math.abs(c[0] - x) < 6 && Math.abs(c[1] - z) < 6 && Math.hypot(c[0] - x, c[1] - z) < 6)) { lampStats.osmDupCity++; continue; }
    if (!ok(x, z, true)) continue;
    const o = offRibbon(x, z); if (!o || vehRib(o[0], o[1])) { lampStats.osmDropped++; continue; }
    if (o[2]) lampStats.osmMoved++;
    addLamp(o[0], o[1], 4.2);
  }
  lampStats.finalOnRoad = lamps.concat(cobras).filter((l) => vehRib(l.x, l.z)).length;
  counts.lamps = lamps.length; counts.streetLights = cobras.length; counts.lampStats = lampStats;
  const LN = 42;
  addSet('lamp', lampNearGeo(), mat, lamps, 0, LN, true);
  addSet('lampFar', lampFarGeo(), mat, lamps, LN, 230, false);
  addSet('pole', cobraPoleGeo(), mat, cobras, 0, 300, false);
  addSet('cobra', cobraHeadGeo(), mat, cobras.map((c) => ({ x: c.x, z: c.z, m: c.head })), 0, 220, false);

  // ================= benches, bins, bike racks, picnic tables =================
  function place(kind, list, geo, material, o) {
    const items = [];
    for (const p of list) {
      const x = p[0], z = p[1];
      // never on a driving lane; transit.js furnishes its own stops
      if (!ok(x, z, o.skipA6) || vehRib(x, z) || (o.stop && nearBusStop(x, z, o.stop))) continue;
      const y = H(x, z) + 0.03, yaw = o.yaw ? o.yaw(x, z) : rnd(x, z, 1) * 6.283;
      items.push({ x, z, m: matrix(x, y, z, yaw) });
      if (o.r) colliders.addCircle(x, z, o.r, y - 1, y + 1.1);
      if (o.len) for (const s of [-o.len, o.len]) colliders.addCircle(x + Math.cos(yaw) * s, z - Math.sin(yaw) * s, 0.28, y - 1, y + 0.9);
    }
    counts[kind] = items.length;
    addSet(kind, geo, material, items, 0, o.far, o.cast);
  }
  place('bench', pts.bench || [], benchGeo(), woodMat, { skipA6: true, yaw: faceNearest, stop: 7, len: 0.55, far: 95, cast: true });
  place('bin', pts.bin || [], binGeo(), mat, { r: 0.3, stop: 5, far: 75 });
  place('bike', pts.bike || [], bikeGeo(), mat, { len: 0.6, far: 85 });
  place('picnic', pts.picnic || [], picnicGeo(), woodMat, { r: 0.95, far: 95, cast: true });

  // ================= static fixtures (merged; chunk.js tiles them) =================
  const fixed = [], lit = [], signs = [];
  // put a locally-built set of geometries into the world
  function put(list, parts, x, z, yaw, y = H(x, z) + 0.03) {
    const g = merge(parts); g.rotateY(yaw); g.translate(x, y, z); list.push(g);
  }
  // sign lettering atlas: one row per text
  const texts = [], rowOf = (text, bg, fg) => { let i = texts.findIndex((t) => t[0] === text); if (i < 0) i = texts.push([text, bg, fg]) - 1; return i; };
  const ROWS = 24;
  function textQuad(w, h, row, x, y, z, ry) { // faces +z before ry
    const g = new THREE.PlaneGeometry(w, h).toNonIndexed(), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (row + 1 - uv.getY(i)) / ROWS);
    g.rotateY(ry); g.translate(x, y, z); return g;
  }

  for (const [x, z] of pts.water || []) {
    if (!ok(x, z) || vehRib(x, z)) continue;
    put(fixed, [cyl(0.13, 0.17, 0.92, 0, 0, 0, STEEL, 10), cyl(0.24, 0.16, 0.1, 0, 0.92, 0, 0xc4cace, 10), cyl(0.02, 0.02, 0.1, 0.1, 1.02, 0, DARK, 6)], x, z, rnd(x, z) * 6);
    colliders.addCircle(x, z, 0.24, H(x, z) - 1, H(x, z) + 1.1);
  }
  let bollards = 0;
  for (const [x, z] of pts.bollard || []) {
    if (!ok(x, z)) continue; bollards++;
    put(fixed, [cyl(0.085, 0.095, 0.86, 0, 0, 0, 0x3a3d42, 10), cyl(0.045, 0.085, 0.06, 0, 0.86, 0, 0x3a3d42, 10), tube(0.089, 0.089, 0.07, 0.68, YEL, 10)], x, z, 0);
    colliders.addCircle(x, z, 0.1, H(x, z) - 1, H(x, z) + 0.95);
  }
  counts.bollards = bollards;
  // gates stand open: posts at the road edges, boom raised, so a lane is never blocked
  let gates = 0;
  for (const [x, z] of pts.gate || []) {
    if (!ok(x, z)) continue;
    const n = nearestSeg(x, z, true, 4) || nearestSeg(x, z, false, 4);
    let ux = 1, uz = 0, cx = x, cz = z, half = 1.2;
    if (n) { const l = Math.hypot(n.s.bx - n.s.ax, n.s.bz - n.s.az) || 1; ux = -(n.s.bz - n.s.az) / l; uz = (n.s.bx - n.s.ax) / l; cx = n.px; cz = n.pz; half = n.s.hw + 0.15; }
    let posts = 0;
    for (const s of [-1, 1]) {
      const px = cx + ux * half * s, pz = cz + uz * half * s;
      if (!ok(px, pz) || vehRib(px, pz)) continue;
      const parts = [cyl(0.07, 0.08, 1.15, 0, 0, 0, STEEL, 8), cyl(0.085, 0.085, 0.05, 0, 1.15, 0, DARK, 8)];
      if (!posts && n?.s.car) { // raised barrier arm on the first post
        parts.push(box(0.22, 0.35, 0.22, 0, 0.75, 0, 0xc9a227));
        for (let i = 0; i < 8; i++) parts.push(box(0.09, 0.4, 0.05, 0, 1.15 + i * 0.4, 0, i % 2 ? 0xf2f2f2 : 0xc23b2a));
      }
      put(fixed, parts, px, pz, 0); colliders.addCircle(px, pz, 0.12, H(px, pz) - 1, H(px, pz) + 1.2); posts++;
    }
    if (posts) gates++;
  }
  counts.gates = gates;

  // entrances: framed double doors under a flat canopy (skip those the landmark modules model)
  const nearClaimed = (x, z) => claimedRings.some(({ r, b }) => x >= b[0] - 4 && x <= b[1] + 4 && z >= b[2] - 4 && z <= b[3] + 4);
  const entr = (pts.entrance || []).filter(([x, z]) => !nearClaimed(x, z) && !inStation(x, z) && !inAny(water, x, z));
  for (const [x, z] of entr) {
    let best = 1e9, nx = 0, nz = 1; // face away from the building: nearest footprint edge
    for (const { r, b } of rings) {
      if (x < b[0] - 3 || x > b[1] + 3 || z < b[2] - 3 || z > b[3] + 3) continue;
      for (let k = 0, j = r.length - 1; k < r.length; j = k++) {
        const [ax, az] = r[j], [ex, ez] = r[k], dx = ex - ax, dz = ez - az, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
        if (d < best) { best = d; const l = Math.sqrt(l2); nx = -dz / l; nz = dx / l; if (rings.some((q) => q.r === r) && pip((px + nx * 0.4), (pz + nz * 0.4), r)) { nx = -nx; nz = -nz; } }
      }
    }
    const FR = 0x33363b;
    put(fixed, [
      box(1.86, 2.2, 0.1, 0, 0, 0.0, FR), box(0.78, 2.0, 0.04, -0.43, 0.08, 0.05, 0x2b4350), box(0.78, 2.0, 0.04, 0.43, 0.08, 0.05, 0x2b4350),
      box(0.78, 0.05, 0.02, -0.43, 1.02, 0.08, FR), box(0.78, 0.05, 0.02, 0.43, 1.02, 0.08, FR),
      box(0.04, 0.45, 0.05, -0.1, 0.85, 0.11, 0xcfd3d6), box(0.04, 0.45, 0.05, 0.1, 0.85, 0.11, 0xcfd3d6),
      box(2.5, 0.14, 1.0, 0, 2.24, 0.45, 0x4a4d52), box(2.5, 0.04, 0.03, 0, 2.26, 0.96, 0xc9ccd0), box(2.0, 0.05, 0.55, 0, -0.02, 0.3, 0x8f8d86),
    ], x, z, Math.atan2(nx, nz), H(x, z));
  }
  counts.entrance = entr.length;

  // ---- traffic signals, pedestrian signals, stop signs
  const VEH = new Set(['trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'residential', 'unclassified', 'service']);
  const vroads = data.roads.filter((r) => VEH.has(r.kind) && !r.bridge && r.pts.length > 1 && !r.campusTunnel);
  const wOf = (r) => r.width || 7;
  function nearestOn(r, x, z) { // nearest point on a road polyline: {d, i, px, pz, dx, dz} (unit tangent)
    let best = null;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
      if (!best || d < best.d) { const l = Math.sqrt(l2); best = { d, i, px, pz, dx: dx / l, dz: dz / l }; }
    }
    return best;
  }
  function dirAlong(r, n, sgn, dist) { // unit direction away from the junction along r
    const p = r.pts; let acc = 0, ex = n.px, ez = n.pz;
    if (sgn > 0) for (let k = n.i + 1; k < p.length && acc < dist; k++) { acc += Math.hypot(p[k][0] - ex, p[k][1] - ez); ex = p[k][0]; ez = p[k][1]; }
    else for (let k = n.i; k >= 0 && acc < dist; k--) { acc += Math.hypot(p[k][0] - ex, p[k][1] - ez); ex = p[k][0]; ez = p[k][1]; }
    if (acc < 6) return null;
    const l = Math.hypot(ex - n.px, ez - n.pz) || 1;
    return [(ex - n.px) / l, (ez - n.pz) / l, wOf(r)];
  }
  // first clear verge spot, stepping outward (u) and back from the junction (v); never on a driving lane
  function post(x, z, ux = 0, uz = 0, vx = 0, vz = 0) {
    for (const v of [0, 1.5, 3, 5, 8, 11]) for (const u of [0, 0.8, 1.8, 3, 4.5, 6]) {
      const px = x + ux * u + vx * v, pz = z + uz * u + vz * v;
      if (!vehRib(px, pz) && ok(px, pz)) return [px, pz];
    }
    const o = offRibbon(x, z, vehRib); return o && ok(o[0], o[1]) && !vehRib(o[0], o[1]) ? o : null;
  }
  const signalSpots = [];
  for (const [sx, sz] of pts.signal || []) {
    const apps = [];
    for (const r of vroads) {
      const n = nearestOn(r, sx, sz);
      if (n.d > 10) continue;
      for (const sgn of [1, -1]) {
        const a = dirAlong(r, n, sgn, 15);
        if (a && !apps.some((o) => o[0] * a[0] + o[1] * a[1] > 0.9)) apps.push(a);
      }
    }
    const cw = apps.length ? apps.reduce((s, a) => s + a[2], 0) / apps.length : 7;
    for (const [ax, az, w] of apps) {
      const rx = az, rz = -ax; // right-hand side of vehicles heading -a
      const bx = sx + ax * (cw / 2 + 1.5), bz = sz + az * (cw / 2 + 1.5);
      const q = post(bx + rx * (w / 2 + 1.0), bz + rz * (w / 2 + 1.0), rx, rz, ax, az);
      if (!q) continue;
      const [x, z] = q, yaw = Math.atan2(-ax, -az), y = H(x, z) + 0.03;
      // mast arm reaches back over the lanes
      const reach = Math.min(9, Math.max(3.4, Math.abs((x - bx) * rx + (z - bz) * rz) - 0.6));
      const parts = [cyl(0.17, 0.2, 0.3, 0, 0, 0, 0x77797d, 10), tube(0.08, 0.12, 5.75, 0.25, POLE, 10), cyl(0.04, 0.09, 0.1, 0, 6.0, 0, POLE, 10),
        box(reach, 0.12, 0.12, reach / 2, 5.33, 0, POLE)];
      const lamps3 = [];
      for (const hx of [reach - 0.3, Math.max(1.0, reach - 2.7)]) {
        parts.push(box(0.38, 1.1, 0.26, hx, 4.25, 0.02, POLE), vquad(0.68, 1.38, hx, 4.8, -0.02, YEL), vquad(0.57, 1.27, hx, 4.8, -0.115, 0x121315),
          vquad(0.68, 1.38, hx, 4.8, -0.018, 0x26282c, false));
        [0xff3b2a, 0x5a430c, 0x0f4a28].forEach((c, i) => {
          const ly = 5.14 - i * 0.34;
          lamps3.push(disc(0.11, 10, hx, ly, -0.155, c, true));
          const hood = new THREE.CylinderGeometry(0.135, 0.135, 0.16, 8, 1, true, Math.PI * 0.5, Math.PI); hood.rotateX(Math.PI / 2); hood.translate(hx, ly, -0.2); parts.push(paint(hood, 0x0d0e10));
        });
      }
      put(fixed, parts, x, z, yaw, y); put(lit, lamps3, x, z, yaw, y);
      colliders.addCircle(x, z, 0.2, y - 1, y + 6); signalSpots.push([x, z]);
    }
  }
  counts.signalPoles = signalSpots.length;
  let peds = 0;
  for (const [px, pz] of pts.pedsignal || []) {
    let best = null, br = null;
    for (const r of vroads) { const n = nearestOn(r, px, pz); if (n.d < 15 && (!best || n.d < best.d)) { best = n; br = r; } }
    if (!best) continue;
    const nx = -best.dz, nz = best.dx, w = wOf(br);
    for (const s of [1, -1]) {
      const q = post(best.px + nx * s * (w / 2 + 0.8), best.pz + nz * s * (w / 2 + 0.8), nx * s, nz * s, best.dx, best.dz);
      if (!q) continue;
      const [x, z] = q, yaw = Math.atan2(nx * s, nz * s), y = H(x, z) + 0.03; // local -z faces across the road
      put(fixed, [cyl(0.11, 0.13, 0.2, 0, 0, 0, 0x77797d, 8), tube(0.055, 0.07, 2.75, 0.15, POLE, 8), box(0.42, 0.46, 0.2, 0, 2.55, 0, POLE),
        box(0.46, 0.04, 0.14, 0, 3.0, -0.15, POLE), box(0.12, 0.17, 0.09, 0, 1.0, -0.08, YEL), disc(0.028, 8, 0, 1.08, -0.127, 0xc4161c, true)], x, z, yaw, y);
      put(lit, [vquad(0.1, 0.22, 0, 2.77, -0.103, 0xff6a1a), vquad(0.09, 0.09, 0, 2.93, -0.103, 0xff6a1a)], x, z, yaw, y);
      colliders.addCircle(x, z, 0.15, y - 1, y + 3.2); peds++;
    }
  }
  counts.pedPoles = peds;
  let stops = 0;
  const paths = data.roads.filter((r) => ['footway', 'path', 'steps', 'cycleway', 'corridor'].includes(r.kind));
  for (const [px, pz] of pts.stop || []) {
    const cands = [];
    for (const r of vroads) {
      const n = nearestOn(r, px, pz);
      if (n.d > 4) continue;
      const end0 = Math.hypot(r.pts[0][0] - px, r.pts[0][1] - pz) < 5, end1 = Math.hypot(r.pts[r.pts.length - 1][0] - px, r.pts[r.pts.length - 1][1] - pz) < 5;
      cands.push({ r, n, end0, end1 });
    }
    if (!cands.length) continue;
    let fd = 1e9; for (const r of paths) fd = Math.min(fd, nearestOn(r, px, pz).d);
    if (fd < Math.min(...cands.map((c) => c.n.d)) - 0.5) continue; // the node belongs to a footway
    const ends = cands.filter((c) => c.end0 || c.end1);
    for (const c of (ends.length ? ends : [cands[0]]).slice(0, 2)) {
      const r = c.r; let ax, az;
      if (c.end0 || c.end1) {
        const k = c.end0 ? Math.min(1, r.pts.length - 1) : r.pts.length - 2, o = c.end0 ? r.pts[0] : r.pts[r.pts.length - 1];
        let ex = r.pts[k][0], ez = r.pts[k][1];
        if (Math.hypot(ex - o[0], ez - o[1]) < 3 && r.pts.length > 2) { const k2 = c.end0 ? 2 : r.pts.length - 3; ex = r.pts[Math.max(0, k2)][0]; ez = r.pts[Math.max(0, k2)][1]; }
        const l = Math.hypot(ex - o[0], ez - o[1]) || 1; ax = (ex - o[0]) / l; az = (ez - o[1]) / l;
      } else { ax = c.n.dx; az = c.n.dz; }
      const w = wOf(r), rx = az, rz = -ax;
      const q = post(px + ax * 4 + rx * (w / 2 + 1), pz + az * 4 + rz * (w / 2 + 1), rx, rz, ax, az);
      if (!q) continue;
      const [x, z] = q, yaw = Math.atan2(ax, az), y = H(x, z) + 0.03; // plate faces +z local = the approaching driver
      put(fixed, [box(0.06, 2.3, 0.04, 0, 0, 0, 0x888d93), disc(0.36, 8, 0, 2.3, 0.04, 0xf2f2f2), disc(0.32, 8, 0, 2.3, 0.043, 0xc4161c), disc(0.36, 8, 0, 2.3, 0.02, 0x777b80, true)], x, z, yaw, y);
      put(signs, [textQuad(0.46, 0.155, rowOf('STOP', '#c4161c', '#ffffff'), 0, 2.3, 0.047, 0)], x, z, yaw, y);
      colliders.addCircle(x, z, 0.1, y - 1, y + 2.7); stops++;
    }
  }
  counts.stopSigns = stops;

  // ---- road name signs at junctions of two differently named roads
  const named = data.roads.filter((r) => r.name && RCAR.has(r.kind) && !r.bridge && !r.tunnel && !r.campusTunnel && !/^Tunnel /.test(r.name) && r.pts.length > 1);
  const nodes = new Map();
  for (const r of named) r.pts.forEach((p, i) => {
    const q = r.pts[i + 1] || r.pts[i - 1], k = Math.round(p[0]) + ',' + Math.round(p[1]), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    let e = nodes.get(k); if (!e) nodes.set(k, e = { x: p[0], z: p[1], arms: [] });
    if (!e.arms.some((a) => a.name === r.name)) e.arms.push({ name: r.name, dx: (q[0] - p[0]) / l, dz: (q[1] - p[1]) / l, w: r.width || 7 });
  });
  const signAt = [];
  for (const n of nodes.values()) {
    if (n.arms.length < 2 || texts.length > ROWS - 3 || signAt.some((s) => Math.hypot(s[0] - n.x, s[1] - n.z) < 45)) continue;
    const [a, b] = n.arms;
    if (Math.abs(a.dx * b.dx + a.dz * b.dz) > 0.9) continue;
    let spot = null;
    for (const sa of [1, -1]) for (const sb of [1, -1]) {
      if (spot) break;
      const x = n.x + a.dx * sa * (b.w / 2 + 1.8) + b.dx * sb * (a.w / 2 + 1.8), z = n.z + a.dz * sa * (b.w / 2 + 1.8) + b.dz * sb * (a.w / 2 + 1.8);
      if (ok(x, z) && !vehRib(x, z)) spot = [x, z];
    }
    if (!spot) continue;
    const [x, z] = spot, y = H(x, z) + 0.03;
    signAt.push([n.x, n.z]);
    put(fixed, [tube(0.04, 0.045, 3.2, 0, 0x888d93, 8), cyl(0.05, 0.05, 0.03, 0, 3.2, 0, 0x888d93, 8)], x, z, 0, y);
    [a, b].forEach((arm, i) => {
      const row = rowOf(arm.name, '#17406b', '#ffffff'), ry = Math.atan2(-arm.dz, arm.dx), h = 2.78 + i * 0.29;
      put(signs, [textQuad(1.35, 0.25, row, 0, h, 0.012, 0), textQuad(1.35, 0.25, row, 0, h, -0.012, Math.PI)], x, z, ry, y);
    });
    colliders.addCircle(x, z, 0.08, y - 1, y + 3.4);
  }
  counts.roadSigns = signAt.length;

  // ---- hydrants along the campus roads (none are mapped in OSM): every ~90 m on the right-hand verge
  let hydrants = 0; const hyd = [];
  for (const r of named) {
    if (!/^(University Drive|Library Road|Campus Avenue)$/.test(r.name)) continue;
    let acc = 45;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], L = Math.hypot(bx - ax, bz - az);
      for (; acc < L; acc += 90) {
        const ux = (bx - ax) / L, uz = (bz - az) / L, off = (r.width || 7) / 2 + 1.1;
        const x = ax + ux * acc - uz * off, z = az + uz * acc + ux * off;
        if (!inCampus(x, z) || !ok(x, z, true) || vehRib(x, z, 0.1) || nearBusStop(x, z, 8) || hyd.some((h) => Math.hypot(h[0] - x, h[1] - z) < 40)) continue;
        const R = 0xc9251d, Y = 0xe8b820;
        put(fixed, [cyl(0.19, 0.19, 0.07, 0, 0, 0, R, 10), cyl(0.125, 0.14, 0.5, 0, 0.07, 0, R, 10), cyl(0.17, 0.17, 0.06, 0, 0.57, 0, Y, 10),
          cyl(0.05, 0.15, 0.13, 0, 0.63, 0, Y, 10), cyl(0.035, 0.035, 0.06, 0, 0.76, 0, Y, 6),
          box(0.36, 0.11, 0.11, 0, 0.37, 0, Y), box(0.15, 0.15, 0.14, 0, 0.3, 0.12, Y)], x, z, Math.atan2(uz, -ux));
        colliders.addCircle(x, z, 0.2, H(x, z) - 1, H(x, z) + 0.8); hyd.push([x, z]); hydrants++;
      }
      acc -= L;
    }
  }
  counts.hydrants = hydrants;

  // ---- emergency phone posts beside walkways
  const PHONES = [[-280, 430], [-232, 327], [-150, 248], [-62, 172], [42, 92], [152, 132], [196, -108], [-198, -346], [-336, 556], [246, 132],
    [-42, 300], [-102, 472], [-2, 446], [-232, 205], [-132, 82], [-352, 296]];
  let phones = 0;
  const lots = data.areas.filter((a) => a.kind === 'parking').map((a) => ({ r: a.outer, b: bbox(a.outer) }));
  for (const [cx, cz] of PHONES) {
    let spot = null;
    for (let r = 0; r <= 24 && !spot; r += 1.5) for (let a = 0; a < (r ? 12 : 1); a++) {
      const x = cx + Math.cos(a / 12 * 6.283) * r, z = cz + Math.sin(a / 12 * 6.283) * r;
      const n = nearestSeg(x, z, false, 4);
      if (n && ok(x, z) && !inRib(x, z) && !vehRib(x, z, 0.5) && !inAny(lots, x, z)) { spot = [x, z, Math.atan2(n.px - x, n.pz - z)]; break; }
    }
    if (!spot) continue;
    const [x, z, yaw] = spot, y = H(x, z) + 0.03, Y = 0xf0c419, BL = 0x17406b;
    put(fixed, [cyl(0.17, 0.2, 0.08, 0, 0, 0, 0x77797d, 10), box(0.2, 2.35, 0.2, 0, 0.05, 0, Y), box(0.34, 0.5, 0.14, 0, 1.0, 0.1, Y),
      box(0.22, 0.3, 0.02, 0, 1.08, 0.175, 0x2b2d31), disc(0.04, 10, 0, 1.16, 0.188, 0xc4161c), tube(0.12, 0.12, 0.04, 2.4, DARK, 10), cyl(0.04, 0.12, 0.08, 0, 2.66, 0, DARK, 10)], x, z, yaw, y);
    put(lit, [cyl(0.1, 0.1, 0.22, 0, 2.44, 0, 0x3d8bff, 10)], x, z, yaw, y);
    const row = rowOf('EMERGENCY', '#17406b', '#ffffff');
    put(signs, [textQuad(0.6, 0.11, row, 0, 2.02, 0.108, 0), textQuad(0.6, 0.11, row, 0, 2.02, -0.108, Math.PI)], x, z, yaw, y);
    // the plate is wider than the post
    put(fixed, [box(0.64, 0.14, 0.21, 0, 1.95, 0, BL)], x, z, yaw, y);
    colliders.addCircle(x, z, 0.18, y - 1, y + 2.7); phones++;
  }
  counts.phones = phones;

  let staticTris = 0;
  function addStatic(name, list, material, cast) {
    if (!list.length) return;
    const g = merge(list); staticTris += triOf(g);
    const m = new THREE.Mesh(g, material); m.name = 'props-' + name; m.castShadow = cast && shadows; m.receiveShadow = true; root.add(m);
  }
  addStatic('fixtures', fixed, mat, true);
  addStatic('lit', lit, litMat, false);
  if (signs.length) {
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 64 * ROWS / 2;
    const g2 = cv.getContext('2d'), rh = cv.height / ROWS;
    g2.textAlign = 'center'; g2.textBaseline = 'middle';
    texts.forEach(([text, bg, fg], i) => {
      g2.fillStyle = bg; g2.fillRect(0, i * rh, cv.width, rh);
      // the canvas is stretched onto the plate: draw at the plate's aspect
      const aspect = text === 'STOP' ? 3 : 5.4, sx = cv.width / (aspect * rh);
      g2.save(); g2.translate(cv.width / 2, (i + 0.54) * rh); g2.scale(sx, 1);
      g2.fillStyle = fg; g2.font = `bold ${Math.round(rh * (text === 'STOP' ? 0.95 : 0.7))}px Arial, Helvetica, sans-serif`;
      g2.fillText(text, 0, 0, aspect * rh * 0.94); g2.restore();
    });
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = ctx.quality?.aniso || 4;
    addStatic('signs', signs, new THREE.MeshLambertMaterial({ map: tex }), false);
  }

  // ================= parked cars =================
  // Lots from ground.js (ctx.parkingStalls); about 35 % of campus bays filled, clear of the drivable vehicles.
  const spots = (ctx.vehicleSpots || []).map((s) => [s[0], s[1]]).concat((ctx.vehicles?.list || []).map((v) => [v.x, v.z]));
  const world = createWorld(colliders); // everything solid so far (buildings, structures, lamps)
  const crowns = (ctx.canopy?.trees || []);
  const trunks = new Map(); // 10 m buckets
  for (const [x, z] of crowns) { const k = Math.floor(x / 10) + ',' + Math.floor(z / 10); (trunks.get(k) || trunks.set(k, []).get(k)).push([x, z]); }
  function trunkIn(x, z, fx, fz, hl, hw) { // a lidar tree trunk within 0.4 m of the car's rectangle
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [tx, tz] of trunks.get((Math.floor(x / 10) + i) + ',' + (Math.floor(z / 10) + j)) || []) {
      const dx = tx - x, dz = tz - z;
      if (Math.abs(dx * fx + dz * fz) < hl + 0.4 && Math.abs(dz * fx - dx * fz) < hw + 0.4) return true;
    }
    return false;
  }
  const PAINTS = [0xeef0f2, 0xeef0f2, 0xb7bcc2, 0xb7bcc2, 0x6b7077, 0x14161a, 0x14161a, 0x1d3f73, 0x9c1b20, 0x23503c, 0x2f7fb8, 0xb8a98c, 0x5c1f2b, 0xc96a1e];
  const HEIGHT = [1.43, 1.5, 1.73, 1.89];
  const cars = BODIES.map(() => []), far = [];
  let parked = 0;
  for (const st of ctx.parkingStalls || []) {
    const { x, z } = st;
    if (!inCampus(x, z) || rnd(x, z, 2) > 0.37) continue;
    if (inStation(x, z) || spots.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 9)) continue;
    const pick = rnd(x, z, 3), bi = pick < 0.34 ? 0 : pick < 0.62 ? 1 : pick < 0.87 ? 2 : 3, B = BODIES[bi];
    const yaw = st.yaw + (rnd(x, z, 4) < 0.3 ? Math.PI : 0) + (rnd(x, z, 5) - 0.5) * 0.06;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = -fz, rz = fx, hl = B.len / 2;
    const pts9 = [];
    for (const u of [-hl, -hl / 2, 0, hl / 2, hl]) for (const v of [-B.w, 0, B.w]) pts9.push([x + fx * u + rx * v, z + fz * u + rz * v]);
    // never on a lane or an aisle, inside a building, through a post or a tree trunk
    if (pts9.some(([px, pz]) => vehRib(px, pz, -0.25) || onStairs(px, pz) || inAny(rings, px, pz))) continue;
    if (trunkIn(x, z, fx, fz, hl, B.w)) continue;
    const y = H(x, z), yf = H(x + fx * hl * 0.7, z + fz * hl * 0.7), yb = H(x - fx * hl * 0.7, z - fz * hl * 0.7);
    if (Math.abs(yf - yb) > 0.45) continue;
    if ([-hl * 0.6, 0, hl * 0.6].some((u) => world.resolve({ x: x + fx * u, z: z + fz * u }, y + 0.25, B.w, 1.2))) continue;
    // sit on the slope
    dummy.position.set(x, (yf + yb) / 2 + 0.03, z); dummy.rotation.set(Math.atan2(yf - yb, hl * 1.4), yaw, 0, 'YXZ'); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
    const m = dummy.matrix.elements.slice(), c = tmpC.set(PAINTS[Math.floor(rnd(x, z, 6) * PAINTS.length)]).toArray();
    cars[bi].push({ x, z, m, c });
    dummy.scale.set(B.w / 0.91, HEIGHT[bi] / 1.43, B.len / 4.6); dummy.updateMatrix();
    far.push({ x, z, c, m: dummy.matrix.elements.slice() });
    dummy.rotation.set(0, 0, 0, 'XYZ'); dummy.scale.set(1, 1, 1);
    const hw = B.w;
    colliders.addPolygon([[-hl, -hw], [-hl, hw], [hl, hw], [hl, -hw]].map(([u, v]) => [x + fx * u + rx * v, z + fz * u + rz * v]), y - 0.6, y + HEIGHT[bi]);
    parked++;
  }
  const CN = 48;
  BODIES.forEach((B, i) => addSet('car' + i, carGeo(B), carMat, cars[i], 0, CN, true));
  addSet('carFar', carFarGeo(), carMat, far, CN, 280, false);
  counts.parkedCars = parked;

  refill(true);
  ctx.onUpdate(() => refill(false));

  ctx.signalSpots = signalSpots;
  counts.droppedOnStairs = droppedStairs;
  counts.staticTriangles = Math.round(staticTris);
  // live: what is being drawn right now
  const stats = () => ({ ...counts, inView: Math.round(staticTris + sets.reduce((s, q) => s + q.mesh.count * q.tri, 0)), sets: sets.map((q) => [q.name, q.mesh.count, q.items.length, q.tri]) });
  window.__propsStats = counts; window.__propsNow = stats;
  ctx.propsTriangles = counts.staticTriangles;
  if (new URLSearchParams(location.search).has('stats')) console.log('[props stats]', JSON.stringify(counts));
}
