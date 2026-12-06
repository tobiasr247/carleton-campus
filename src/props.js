// A12 — street furniture from real OSM points. One InstancedMesh per kind (<= 9 draw calls).
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
export function build(ctx) {
  const { THREE, scene, data, colliders, terrain } = ctx;
  const pts = data.points;
  if (!pts) return;
  const H = terrain.heightAt;

  // ---- exclusion tests
  const rings = data.buildings.map((b) => ({ r: b.outer, b: bbox(b.outer) }));
  const water = data.areas.filter((a) => a.kind === 'water').map((a) => ({ r: a.outer, b: bbox(a.outer) }));
  const claimedRings = rings.filter((_, i) => ctx.claimed?.has(data.buildings[i].style));
  const A6_BOX = [-310, -140, 330, 480]; // library quad: A6 places its own lamps/benches here
  function bbox(r) { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (const [x, z] of r) { if (x < a) a = x; if (x > b) b = x; if (z < c) c = z; if (z > d) d = z; } return [a, b, c, d]; }
  function pip(x, z, ring) {
    let ins = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, zi] = ring[i], [xj, zj] = ring[j];
      if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins;
    }
    return ins;
  }
  const inAny = (list, x, z) => list.some(({ r, b }) => x >= b[0] && x <= b[1] && z >= b[2] && z <= b[3] && pip(x, z, r));
  const inA6 = (x, z) => x > A6_BOX[0] && x < A6_BOX[1] && z > A6_BOX[2] && z < A6_BOX[3];
  // stair flights: registered floors (stairs/steps/ramp/landing) + 'steps' roads, with a 0.8 m buffer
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
    if (inAny(rings, x, z) || inAny(water, x, z) || (skipA6 && inA6(x, z))) return false;
    if (onStairs(x, z)) { droppedStairs++; return false; }
    return true;
  };

  // ---- path segments for bench orientation (bucketed grid)
  const segs = new Map(), CS = 25;
  for (const r of data.roads) {
    if (!['footway', 'path', 'pedestrian', 'service', 'residential', 'cycleway'].includes(r.kind) || r.bridge) continue;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
      const s = [ax, az, bx, bz];
      const x0 = Math.floor(Math.min(ax, bx) / CS), x1 = Math.floor(Math.max(ax, bx) / CS);
      const z0 = Math.floor(Math.min(az, bz) / CS), z1 = Math.floor(Math.max(az, bz) / CS);
      for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
        const k = cx + ',' + cz; (segs.get(k) || segs.set(k, []).get(k)).push(s);
      }
    }
  }
  // returns yaw so that +z local (front) faces nearest path, or random
  function faceNearestPath(x, z) {
    let best = 1e9, bx = 0, bz = 0;
    const cx = Math.floor(x / CS), cz = Math.floor(z / CS);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const [ax, az, ex, ez] of segs.get((cx + i) + ',' + (cz + j)) || []) {
        const dx = ex - ax, dz = ez - az, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
        if (d < best) { best = d; bx = px; bz = pz; }
      }
    }
    if (best > 15) return Math.random() * Math.PI * 2;
    return Math.atan2(bx - x, bz - z);
  }

  // ---- geometry helpers (vertex coloured, footprint at y=0)
  function box(w, h, d, x, y, z, col) {
    const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y + h / 2, z); return paint(g, col);
  }
  function cyl(rt, rb, h, x, y, z, col, seg = 6) {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg); g.translate(x, y + h / 2, z); return paint(g, col);
  }
  function paint(g, col) {
    const c = new THREE.Color(col), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g.index ? g.toNonIndexed() : g;
  }
  const merge = (arr) => {
    if (mergeGeometries) return mergeGeometries(arr);
    // fallback: manual concat of non-indexed geometries
    let n = 0; for (const g of arr) n += g.attributes.position.count;
    const out = {}; for (const k of ['position', 'normal', 'color']) out[k] = new Float32Array(n * 3);
    let o = 0;
    for (const g of arr) { for (const k of ['position', 'normal', 'color']) out[k].set(g.attributes[k].array, o * 3); o += g.attributes.position.count; }
    const G = new THREE.BufferGeometry();
    for (const k in out) G.setAttribute(k, new THREE.BufferAttribute(out[k], 3));
    return G;
  };

  const BLACK = 0x1c1d20, DARK = 0x2b2d31, WOOD = 0x8a5a33, GREEN = 0x2f4a3a, STEEL = 0x8a9096;
  function quad(w, d, x, y, z, col) { // single upward-facing plane
    const g = new THREE.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2); g.translate(x, y, z); return paint(g, col);
  }
  function tube(rt, rb, h, y, col, seg = 4) { // open-ended low-poly cylinder
    const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, true); g.translate(0, y + h / 2, 0); return paint(g, col);
  }
  const kinds = {
    lamp: () => merge([ // slim 4-sided pole (8) + yellow band at 2 m (8) + 6-sided black lantern (12) = 28 tris
      tube(0.05, 0.05, 3.6, 0, BLACK),
      tube(0.068, 0.068, 0.3, 1.85, 0xd6a82a),
      tube(0.17, 0.15, 0.4, 3.6, BLACK, 6),
    ]),
    bench: () => merge([ // 36
      box(1.7, 0.06, 0.45, 0, 0.44, 0, WOOD),
      box(1.7, 0.4, 0.06, 0, 0.62, -0.22, WOOD),
      box(1.5, 0.44, 0.08, 0, 0, 0, DARK),
    ]),
    bin: () => merge([cyl(0.25, 0.22, 0.9, 0, 0, 0, 0x16171a, 4), tube(0.27, 0.27, 0.12, 0.4, 0x4a4d52, 4)]), // black can, slat bands
    bike: () => merge([ // 24
      box(0.05, 0.8, 0.05, 0, 0, 0, STEEL),
      box(1.7, 0.05, 0.05, 0, 0.8, 0, STEEL),
    ]),
    picnic: () => merge([ // 28
      box(1.8, 0.06, 0.75, 0, 0.74, 0, WOOD),
      box(0.12, 0.74, 1.4, 0, 0, 0, DARK),
      quad(1.8, 0.28, 0, 0.44, 0.7, WOOD), quad(1.8, 0.28, 0, 0.44, -0.7, WOOD),
    ]),
    water: () => merge([cyl(0.14, 0.18, 0.9, 0, 0, 0, STEEL, 6), box(0.4, 0.1, 0.4, 0, 0.9, 0, 0xb8bec4)]),
    bollard: () => merge([cyl(0.09, 0.09, 0.9, 0, 0, 0, 0x3a3d42, 6)]),
    gate: () => merge([box(0.12, 1.2, 0.12, -1.2, 0, 0, STEEL), box(0.12, 1.2, 0.12, 1.2, 0, 0, STEEL), box(2.4, 0.08, 0.06, 0, 1.0, 0, 0xc23b2a)]),
    entrance: () => merge([box(1.8, 2.1, 0.12, 0, 0, 0, 0x2a2623), box(2.4, 0.1, 0.9, 0, 2.15, 0.35, 0x3a3d42)]),
  };

  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const root = new THREE.Group(); root.name = 'props'; scene.add(root);
  const dummy = new THREE.Object3D();
  const counts = {};
  let tris = 0;

  function place(kind, list, opts = {}) {
    const items = [];
    for (const p of list) {
      const x = p[0], z = p[1];
      if (!ok(x, z, opts.skipA6)) continue;
      if (opts.filter && !opts.filter(p)) continue;
      items.push([x, z]);
    }
    const tri = (geo0 => (geo0.index ? geo0.index.count : geo0.attributes.position.count) / 3)(kinds[kind]());
    counts[kind] = items.length; tris += tri * items.length;
    if (!items.length) return;
    const geo = kinds[kind]();
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    items.forEach(([x, z], i) => {
      const yaw = opts.yaw ? opts.yaw(x, z) : Math.random() * Math.PI * 2;
      dummy.position.set(x, H(x, z) + 0.04, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (opts.r) colliders.addCircle(x, z, opts.r);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false; // spread over whole campus; cheap enough
    root.add(mesh);
  }

  // ================= Round 6 (item 3): lamps off the road/path ribbons + City of Ottawa street lights =================
  const RCAR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'living_street']);
  const RPATH = new Set(['footway', 'path', 'pedestrian', 'cycleway', 'corridor', 'track']);
  const ribs = []; // ribbon segments, hw = rendered half width + 0.3 m
  for (const r of data.roads) {
    if (!r.pts || r.pts.length < 2 || r.bridge || r.tunnel || r.campusTunnel) continue;
    const car = RCAR.has(r.kind); if (!car && !RPATH.has(r.kind)) continue;
    const hw = (car ? (r.width || 6) : Math.max(r.width || 2.5, 2.8)) / 2 + 0.3;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
      ribs.push({ ax, az, bx, bz, hw, car, x0: Math.min(ax, bx) - hw, x1: Math.max(ax, bx) + hw, z0: Math.min(az, bz) - hw, z1: Math.max(az, bz) + hw });
    }
  }
  function ribNear(s, x, z) { // closest point on segment + distance
    const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
    const px = s.ax + dx * t, pz = s.az + dz * t; return [px, pz, Math.hypot(px - x, pz - z)];
  }
  const inRib = (x, z) => { for (const s of ribs) if (x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1 && ribNear(s, x, z)[2] < s.hw) return true; return false; };
  // nearest car-road centreline point (for aiming cobra arms)
  function nearCar(x, z) { let b = null, bd = 1e9; for (const s of ribs) { if (!s.car) continue; const n = ribNear(s, x, z); if (n[2] < bd) { bd = n[2]; b = n; } } return bd < 40 ? b : null; }
  // move a lamp out of a ribbon: perpendicular to the nearest centreline, to edge + 0.8 m; null = drop
  function offRibbon(x, z) {
    if (!inRib(x, z)) return [x, z, false];
    let bs = null, bp = null, bpen = -1;
    for (const s of ribs) { if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue; const n = ribNear(s, x, z); if (n[2] < s.hw && s.hw - n[2] > bpen) { bpen = s.hw - n[2]; bs = s; bp = n; } }
    let ux = x - bp[0], uz = z - bp[1]; const d = Math.hypot(ux, uz);
    if (d < 0.05) { const l = Math.hypot(bs.bx - bs.ax, bs.bz - bs.az) || 1; ux = -(bs.bz - bs.az) / l; uz = (bs.bx - bs.ax) / l; } else { ux /= d; uz /= d; }
    for (const sg of [1, -1]) {
      const T = bs.hw + 0.5, nx = bp[0] + ux * sg * T, nz = bp[1] + uz * sg * T;
      if (Math.hypot(nx - x, nz - z) > 6 || inRib(nx, nz) || !ok(nx, nz, true)) continue;
      return [nx, nz, true];
    }
    return null;
  }
  const lampStats = { osm: (pts.lamp || []).length, osmInRibBefore: 0, osmInRibVeh: 0, osmDupCity: 0, osmMoved: 0, osmDropped: 0, city: (ctx.streetlights?.lights || ctx.streetlights || []).length, cityWall: 0, cityMoved: 0, cityDropped: 0 };
  const vehRib = (x, z) => { for (const s of ribs) if (s.car && x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1 && ribNear(s, x, z)[2] < s.hw) return true; return false; };
  const cityAll = ctx.streetlights?.lights || ctx.streetlights || [];
  const cityLamps = []; // [x, z, h, cobra?, wood?]
  for (const L of cityAll) {
    const [cx, cz, ch, head, poleType, lt] = L;
    if (lt === 'WP' || poleType === 'WALL') { lampStats.cityWall++; continue; }
    if (!ok(cx, cz, false)) { lampStats.cityDropped++; continue; }
    const o = offRibbon(cx, cz); if (!o) { lampStats.cityDropped++; continue; }
    if (o[2]) lampStats.cityMoved++;
    const cobra = /COBRA|GCM|GCL|GLCL|GA02|GULLWING/.test(head) || /DAVIT/.test(poleType);
    cityLamps.push([o[0], o[1], ch || (cobra ? 9 : 4.5), cobra, /WOOD/.test(poleType)]);
  }
  const osmLamps = [];
  for (const p of pts.lamp || []) {
    const x = p[0], z = p[1];
    if (inRib(x, z)) { lampStats.osmInRibBefore++; if (vehRib(x, z)) lampStats.osmInRibVeh++; }
    if (cityAll.some((c) => Math.hypot(c[0] - x, c[1] - z) < 6)) { lampStats.osmDupCity++; continue; }
    if (!ok(x, z, true)) continue;
    const o = offRibbon(x, z); if (!o) { lampStats.osmDropped++; continue; }
    if (o[2]) lampStats.osmMoved++;
    osmLamps.push([o[0], o[1]]);
  }
  lampStats.finalInRibbon = osmLamps.filter((p) => inRib(p[0], p[1])).length + cityLamps.filter((p) => inRib(p[0], p[1])).length;
  const oldLamps = /oldlamps/.test(location.search); // before/after switch (A12 r6)
  place('lamp', oldLamps ? (pts.lamp || []) : osmLamps, { skipA6: true, r: 0.3 });
  if (!oldLamps) { // City lights: one InstancedMesh per (style, whole-metre height, wood)
    const groups = new Map();
    for (const l of cityLamps) { const k = (l[3] ? 'c' : 'p') + Math.round(l[2]) + (l[4] ? 'w' : 'a'); (groups.get(k) || groups.set(k, []).get(k)).push(l); }
    for (const [k, list] of groups) {
      const cobra = k[0] === 'c', h = +k.slice(1, -1), col = k.endsWith('w') ? 0x6b4a2f : 0x9aa0a6;
      const geo = cobra
        ? merge([tube(0.07, 0.11, h, 0, col), box(0.07, 0.07, 2.0, 0, h - 0.12, 1.0, col), box(0.34, 0.12, 0.7, 0, h - 0.2, 2.0, 0x3b3e43)])
        : merge([tube(0.05, 0.08, h - 0.5, 0, 0x2c2e32), cyl(0.2, 0.12, 0.5, 0, h - 0.5, 0, 0x2c2e32, 6), cyl(0.07, 0.2, 0.12, 0, h, 0, 0x2c2e32, 6)]);
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach(([x, z], i) => {
        const n = cobra ? nearCar(x, z) : null;
        dummy.position.set(x, H(x, z) + 0.04, z); dummy.rotation.set(0, n ? Math.atan2(n[0] - x, n[1] - z) : Math.random() * 6.28, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix); colliders.addCircle(x, z, 0.25);
      });
      mesh.frustumCulled = false; root.add(mesh);
      tris += (geo.attributes.position.count / 3) * list.length;
    }
    counts.cityLamps = cityLamps.length; counts.cityLampMeshes = groups.size;
  }
  counts.lampStats = lampStats;
  place('bench', pts.bench || [], { skipA6: true, yaw: faceNearestPath });
  place('bin', pts.bin || [], { r: 0.3 });
  place('bike', pts.bike || []);
  place('picnic', pts.picnic || [], { r: 1.0 });
  place('water', pts.water || [], { r: 0.25 });
  place('bollard', pts.bollard || [], { r: 0.12 });
  place('gate', pts.gate || []);
  // entrances: skip those inside/at landmark footprints (A6/A7 model them)
  const nearClaimed = (x, z) => claimedRings.some(({ r, b }) => x >= b[0] - 4 && x <= b[1] + 4 && z >= b[2] - 4 && z <= b[3] + 4);
  // entrance points sit on the wall, so ok() would reject them if inside; allow within 1.5 m of a footprint edge
  const entr = (pts.entrance || []).filter(([x, z]) => !nearClaimed(x, z) && !inAny(water, x, z));
  if (entr.length) {
    const geo = kinds.entrance();
    const mesh = new THREE.InstancedMesh(geo, mat, entr.length);
    entr.forEach(([x, z], i) => {
      // face away from the building: find nearest building edge
      let best = 1e9, nx = 0, nz = 1;
      for (const { r, b } of rings) {
        if (x < b[0] - 3 || x > b[1] + 3 || z < b[2] - 3 || z > b[3] + 3) continue;
        for (let k = 0, j = r.length - 1; k < r.length; j = k++) {
          const [ax, az] = r[j], [ex, ez] = r[k], dx = ex - ax, dz = ez - az, l2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
          const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
          if (d < best) { best = d; nx = x - px; nz = z - pz; }
        }
      }
      const inside = rings.some(({ r, b }) => x >= b[0] && x <= b[1] && z >= b[2] && z <= b[3] && pip(x, z, r));
      let yaw = Math.atan2(nx, nz); if (inside) yaw += Math.PI;
      dummy.position.set(x, H(x, z), z); dummy.rotation.set(0, yaw, 0); dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.frustumCulled = false;
    root.add(mesh);
    counts.entrance = entr.length; tris += geo.attributes.position.count / 3 * entr.length;
  }

  // ================= Round 4: traffic signals, pedestrian signals, stop signs =================
  const VEH = new Set(['trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'residential', 'unclassified', 'service']);
  const vroads = data.roads.filter((r) => VEH.has(r.kind) && !r.bridge && r.pts.length > 1 && !r.campusTunnel);
  const POLE = 0x2c2e32, YEL = 0xe8b820;
  function vquad(w, h, x, y, z, col) { const g = new THREE.PlaneGeometry(w, h); g.rotateY(Math.PI); g.translate(x, y, z); return paint(g, col); }
  function disc(r, seg, x, y, z, col, flip) { const g = new THREE.CircleGeometry(r, seg); if (flip) g.rotateY(Math.PI); g.translate(x, y, z); return paint(g, col); }
  function sigHead(x) {
    return [box(0.38, 1.05, 0.3, x, 4.28, 0, POLE), vquad(0.66, 1.36, x, 4.8, -0.05, YEL), vquad(0.58, 1.28, x, 4.8, -0.06, 0x16171a)];
  }
  function sigLights(x) {
    return [disc(0.12, 6, x, 5.13, -0.16, 0xff3b2a, true), disc(0.12, 6, x, 4.8, -0.16, 0xffb81c, true), disc(0.12, 6, x, 4.47, -0.16, 0x2bd96a, true)];
  }
  const mats2 = { lit: new THREE.MeshBasicMaterial({ vertexColors: true }) };
  const R4 = {
    sig: () => merge([tube(0.07, 0.09, 5.5, 0, POLE), box(6, 0.14, 0.14, 3, 5.33, 0, POLE), ...sigHead(2.2), ...sigHead(4.6)]),
    sigL: () => merge([...sigLights(2.2), ...sigLights(4.6)]),
    ped: () => merge([tube(0.06, 0.07, 2.9, 0, POLE), box(0.4, 0.45, 0.2, 0, 2.55, 0, POLE), box(0.1, 0.14, 0.08, 0, 1.1, -0.08, YEL)]),
    pedL: () => merge([disc(0.13, 6, 0, 2.55, -0.11, 0xff6a1a, true)]),
    stop: () => merge([tube(0.035, 0.035, 2.3, 0, 0x888d93), disc(0.34, 8, 0, 2.05, 0.05, 0xf2f2f2), disc(0.29, 8, 0, 2.05, 0.055, 0xc4161c), disc(0.34, 8, 0, 2.05, 0.04, 0x777b80, true)]),
  };
  function mkInst(name, list, material) {
    if (!list.length) return;
    const geo = R4[name]();
    const mesh = new THREE.InstancedMesh(geo, material, list.length);
    list.forEach(([x, z, yaw], i) => {
      dummy.position.set(x, H(x, z) + 0.04, z); dummy.rotation.set(0, yaw, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.frustumCulled = false; root.add(mesh);
    tris += geo.attributes.position.count / 3 * list.length;
  }
  const faceYaw = (fx, fz) => Math.atan2(-fx, -fz); // local -z faces (fx,fz)
  // nearest point on road polyline: {d, i, t, px, pz, dx, dz} (unit tangent)
  function nearestOn(r, x, z) {
    let best = null;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
      if (!best || d < best.d) { const l = Math.sqrt(l2); best = { d, i, t, px, pz, dx: dx / l, dz: dz / l }; }
    }
    return best;
  }
  const sigList = [], sigLit = [], pedList = [], stopList = [];
  const wOf = (r) => r.width || 7;
  // walk along road from nearest point in direction sgn for dist metres; returns unit direction away from S
  function dirAlong(r, near, sgn, dist) {
    const pts = r.pts; let px = near.px, pz = near.pz, i = near.i, acc = 0, ex = px, ez = pz;
    if (sgn > 0) { for (let k = i + 1; k < pts.length && acc < dist; k++) { acc += Math.hypot(pts[k][0] - ex, pts[k][1] - ez); ex = pts[k][0]; ez = pts[k][1]; } }
    else { for (let k = i; k >= 0 && acc < dist; k--) { acc += Math.hypot(pts[k][0] - ex, pts[k][1] - ez); ex = pts[k][0]; ez = pts[k][1]; } }
    if (acc < 6) return null;
    const l = Math.hypot(ex - near.px, ez - near.pz) || 1;
    return [(ex - near.px) / l, (ez - near.pz) / l, wOf(r)];
  }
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
      const x = sx + ax * (cw / 2 + 1.5) + rx * (w / 2 + 1.0), z = sz + az * (cw / 2 + 1.5) + rz * (w / 2 + 1.0);
      if (!ok(x, z)) continue;
      const armYaw = Math.atan2(-ax, -az); // local +x -> (-az, ax)  [cos=-az, -sin=ax]
      sigList.push([x, z, armYaw]); colliders.addCircle(x, z, 0.2);
    }
  }
  counts.signalPoles = sigList.length;
  for (const [px, pz] of pts.pedsignal || []) {
    let best = null, br = null;
    for (const r of vroads) { const n = nearestOn(r, px, pz); if (n.d < 15 && (!best || n.d < best.d)) { best = n; br = r; } }
    if (!best) continue;
    const nx = -best.dz, nz = best.dx, w = wOf(br);
    for (const s of [1, -1]) {
      const x = best.px + nx * s * (w / 2 + 0.8), z = best.pz + nz * s * (w / 2 + 0.8);
      if (!ok(x, z)) continue;
      pedList.push([x, z, faceYaw(-nx * s, -nz * s)]); colliders.addCircle(x, z, 0.15);
    }
  }
  counts.pedPoles = pedList.length;
  for (const [px, pz] of pts.stop || []) {
    const cands = [];
    for (const r of vroads) {
      const n = nearestOn(r, px, pz);
      if (n.d > 4) continue;
      const end0 = Math.hypot(r.pts[0][0] - px, r.pts[0][1] - pz) < 5, end1 = Math.hypot(r.pts[r.pts.length - 1][0] - px, r.pts[r.pts.length - 1][1] - pz) < 5;
      cands.push({ r, n, end0, end1 });
    }
    if (!cands.length) continue;
    // nearest-road-is-a-footway nodes are skipped
    let fd = 1e9; for (const r of data.roads) if (!VEH.has(r.kind) && ['footway', 'path', 'steps', 'cycleway', 'corridor'].includes(r.kind)) fd = Math.min(fd, nearestOn(r, px, pz).d);
    if (fd < Math.min(...cands.map((c) => c.n.d)) - 0.5) continue;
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
      const x = px + ax * 4 + rx * (w / 2 + 1), z = pz + az * 4 + rz * (w / 2 + 1);
      if (!ok(x, z)) continue;
      stopList.push([x, z, Math.atan2(ax, az)]); colliders.addCircle(x, z, 0.1);
    }
  }
  counts.stopSigns = stopList.length;
  mkInst('sig', sigList, mat); mkInst('sigL', sigList, mats2.lit);
  mkInst('ped', pedList, mat); mkInst('pedL', pedList, mats2.lit);
  mkInst('stop', stopList, mat);
  ctx.signalSpots = sigList.map(([x, z, y]) => [x, z]);
  counts.droppedOnStairs = droppedStairs; counts.stairFloors = stairRings.length;
  counts.triangles = Math.round(tris);
  if (new URLSearchParams(location.search).has('stats')) console.log('[props stats]', JSON.stringify(counts));
  ctx.propsTriangles = counts.triangles; window.__propsStats = counts;
}
