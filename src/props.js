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
  const ok = (x, z, skipA6) => !inAny(rings, x, z) && !inAny(water, x, z) && !(skipA6 && inA6(x, z));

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

  place('lamp', pts.lamp || [], { skipA6: true, r: 0.3 });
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
  counts.triangles = Math.round(tris);
  if (new URLSearchParams(location.search).has('stats')) console.log('[props stats]', JSON.stringify(counts));
  ctx.propsTriangles = counts.triangles;
}
