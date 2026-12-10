// A4 vegetation (round 7): lidar-crown trees (ctx.canopy) + OSM plantings, distance-LOD instanced meshes,
// fallen leaves, falling leaves. Trunks are kept out of buildings, road/path ribbons (nudged <= 2.5 m), water, pitches.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const claims = [];

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function inRing(x, z, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
}

const segD = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  let t = l2 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
};

// uniform cell grid: objects registered by bbox, queried by point + radius
const CELL = 16;
const ck = (i, j) => i * 100003 + j;
function makeGrid() {
  const m = new Map();
  return {
    add(x0, z0, x1, z1, o) {
      for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
        for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
          const k = ck(i, j); let a = m.get(k); if (!a) m.set(k, a = []); a.push(o);
        }
    },
    each(x, z, d, cb) {
      for (let i = Math.floor((x - d) / CELL); i <= Math.floor((x + d) / CELL); i++)
        for (let j = Math.floor((z - d) / CELL); j <= Math.floor((z + d) / CELL); j++) {
          const a = m.get(ck(i, j)); if (a) for (const o of a) if (cb(o)) return true;
        }
      return false;
    },
  };
}

export function build(ctx) {
  const { THREE, scene, data, colliders } = ctx;
  const hAt = ctx.terrain.heightAt;
  const rand = rng(20261210);

  // ---- geometry helpers -------------------------------------------------
  const grad = (geo, lo, hi) => {      // vertex-colour shading: darker at bottom
    const p = geo.attributes.position, n = p.count, col = new Float32Array(n * 3);
    geo.computeBoundingBox();
    const y0 = geo.boundingBox.min.y, y1 = geo.boundingBox.max.y;
    for (let i = 0; i < n; i++) {
      const k = lo + (hi - lo) * ((p.getY(i) - y0) / (y1 - y0 || 1));
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return geo;
  };
  // crown lobe: icosahedron (20 tris), horizontal radius rx (x r), vertical ry (x h), centre (x, y, z)
  const lump = (rx, ry, x, y, z, seed) => {
    const g = new THREE.IcosahedronGeometry(1, 0);
    const rr = rng(seed), p = g.attributes.position, map = new Map();
    for (let i = 0; i < p.count; i++) {   // jitter shared verts consistently
      const k = p.getX(i).toFixed(3) + p.getY(i).toFixed(3) + p.getZ(i).toFixed(3);
      if (!map.has(k)) map.set(k, 1 + (rr() - 0.5) * 0.3);
      const f = map.get(k);
      p.setXYZ(i, p.getX(i) * f * rx + x, p.getY(i) * f * ry + y, p.getZ(i) * f * rx + z);
    }
    return g;
  };
  const finish = (parts, lo, hi) => {
    const g = mergeGeometries(parts.map(q => { q.deleteAttribute('uv'); q.deleteAttribute('normal'); if (q.index) q = q.toNonIndexed(); return q; }));
    g.computeVertexNormals();
    return grad(g, lo, hi);
  };
  const cone = (rad, hgt, y, seg, ox = 0, oz = 0) => {
    const c = new THREE.ConeGeometry(rad, hgt, seg, 1, true); c.translate(ox, y + hgt / 2, oz); return c;
  };
  // Crown units: x,z in crown radii, y in tree heights (crown base ~0.30 h). Three LODs each.
  const decidGeo = [
    finish((() => {
      const L = [lump(.62, .30, 0, .64, 0, 1), lump(.42, .17, .22, .82, .1, 2), lump(.4, .17, -.2, .8, -.18, 3)];
      for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.35; L.push(lump(.5, .22, Math.cos(a) * .5, .52 + (k & 1) * .06, Math.sin(a) * .5, 10 + k)); }
      return L;
    })(), .78, 1),
    finish([lump(.7, .30, 0, .64, 0, 21), lump(.5, .22, .42, .5, .08, 22), lump(.5, .22, -.4, .52, -.1, 23)], .78, 1),
    (() => {   // far LOD: stretched double pyramid (8 tris)
      const g = new THREE.OctahedronGeometry(1, 0), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setXYZ(i, p.getX(i) * .9, .62 + (y > 0 ? y * .38 : y * .46), p.getZ(i) * .9); }
      g.deleteAttribute('uv'); g.deleteAttribute('normal'); g.computeVertexNormals(); return grad(g, .78, 1);
    })(),
  ];
  const conifGeo = [
    (() => {   // layered white pine / spruce: 6 tiers
      const R = [1, .9, .78, .65, .5, .34], parts = [];
      for (let i = 0; i < 6; i++) parts.push(cone(R[i], i < 5 ? .33 : .25, .06 + i * .14, 7, (i % 2 ? .04 : -.04) * R[i], (i % 3 - 1) * .03 * R[i]));
      return finish(parts, .72, 1);
    })(),
    finish([cone(1, .46, .06, 6), cone(.74, .42, .34, 6), cone(.46, .38, .62, 6)], .72, 1),
    finish([cone(.85, .94, .06, 5)], .72, 1),
  ];
  const trunkGeo = (() => { const g = new THREE.CylinderGeometry(.5, .8, 1, 5, 1, true); g.translate(0, .5, 0); return g; })();
  const TRIS = { dec: [140, 60, 8], con: [42, 18, 5], trunk: 10 };

  // ---- colour palettes (Carleton_Quad_2020 / RichcraftHall_Carleton_2019: gold ash, scarlet maple, green holdouts) ----
  const hex = h => new THREE.Color(h);
  const pal = {
    red: ['#c0341f', '#b82a1c', '#cf4326', '#a8261e'],
    orange: ['#dc6a22', '#e07a2a', '#d4741f', '#c8601e'],
    yellow: ['#e6b422', '#dba51f', '#efc238', '#d99a1c'],
    green: ['#6c9238', '#5c8530', '#7aa040'],
    olive: ['#a9b032', '#9aa52c'],
    rust: ['#a8442a', '#9a3f26', '#b5552a'],
    spruce: ['#3a6a4c', '#356347', '#3f7052'],
    pine: ['#5a8060', '#52775a', '#628868'],
  };
  const pick = a => a[(rand() * a.length) | 0];

  // ---- obstacle indexes ----------------------------------------------------
  const bGrid = makeGrid();
  for (const b of data.buildings) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of b.outer) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    bGrid.add(x0, z0, x1, z1, { r: b.outer, x0, x1, z0, z1 });
  }
  // distance from a point to the nearest building (0 = inside), capped at maxD
  const distBuilding = (x, z, maxD) => {
    let best = maxD;
    bGrid.each(x, z, maxD, f => {
      if (x < f.x0 - best || x > f.x1 + best || z < f.z0 - best || z > f.z1 + best) return false;
      if (inRing(x, z, f.r)) { best = 0; return true; }
      const r = f.r;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const d = segD(x, z, r[j][0], r[j][1], r[i][0], r[i][1]); if (d < best) best = d; }
      return false;
    });
    return best;
  };
  const aGrid = makeGrid();   // water + pitch/pool polygons
  for (const a of data.areas || []) {
    const kind = a.kind === 'water' ? 'water' : (a.kind === 'pitch' || a.kind === 'pool') ? 'pitch' : null;
    if (!kind || !a.outer) continue;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of a.outer) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    aGrid.add(x0, z0, x1, z1, { a, kind, x0, x1, z0, z1 });
  }
  const areaHit = (x, z) => {   // 'water' | 'pitch' | null
    let hit = null;
    aGrid.each(x, z, 0, o => {
      if (x < o.x0 || x > o.x1 || z < o.z0 || z > o.z1) return false;
      if (inRing(x, z, o.a.outer) && !(o.a.holes && o.a.holes.some(h => inRing(x, z, h)))) { hit = o.kind; return true; }
      return false;
    });
    return hit;
  };
  const sGrid = makeGrid();   // road / path / rail ribbons (ground level only)
  const addLine = (line, half, water) => {
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i], [bx, bz] = line[i + 1];
      sGrid.add(Math.min(ax, bx) - half, Math.min(az, bz) - half, Math.max(ax, bx) + half, Math.max(az, bz) + half, { ax, az, bx, bz, h: half, water });
    }
  };
  for (const r of data.roads || []) {
    if (r.bridge || r.tunnel || r.campusTunnel || r.covered || r.kind === 'corridor') continue;
    if ((r.layer || 0) !== 0) continue;
    if (r.kind.startsWith('waterway_')) addLine(r.pts, Math.max(r.width || 4, 4) / 2, true);
    else addLine(r.pts, (r.width || 3) / 2 + 0.3, false);
  }
  for (const r of data.rail || []) if (!r.bridge && !r.tunnel && !(r.layer < 0)) addLine(r.pts, 2.6, false);
  const ribbon = (x, z) => {   // closest ribbon the point lies inside: {g, d} or null
    let best = null;
    sGrid.each(x, z, 0, g => {
      const d = segD(x, z, g.ax, g.az, g.bx, g.bz);
      if (d < g.h && (!best || d - g.h < best.d - best.g.h)) best = { g, d };
      return false;
    });
    return best;
  };

  // ---- candidates: lidar crowns + OSM trees without a crown within 3 m ------
  const stats = { lidar: 0, osm: 0, osmSkippedLidar: 0, drawn: 0, nudged: 0, dropped: { building: 0, water: 0, pitch: 0, ribbon: 0 } };
  const cand = [];   // {x,z,h,r,osm}
  const lGrid = makeGrid();
  const lid = (ctx.canopy && ctx.canopy.trees) || [];
  for (const t of lid) { const o = { x: t[0], z: t[1], h: t[2], r: t[3] }; cand.push(o); lGrid.add(o.x, o.z, o.x, o.z, o); }
  stats.lidar = lid.length;
  const lidarNear = (x, z) => lGrid.each(x, z, 3, o => Math.hypot(o.x - x, o.z - z) < 3);
  const addOsm = (x, z) => {
    if (lidarNear(x, z)) { stats.osmSkippedLidar++; return; }
    const h = 8 + rand() * 5; cand.push({ x, z, h, r: h * (0.3 + rand() * 0.06), osm: true }); stats.osm++;
  };
  for (const [x, z] of data.trees || []) addOsm(x, z);
  for (const row of data.treeRows || []) {
    const line = row.pts || row;
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i], [bx, bz] = line[i + 1];
      const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 8));
      for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; addOsm(ax + (bx - ax) * t, az + (bz - az) * t); }
    }
  }

  // ---- filter + shape each tree -------------------------------------------------
  const T = [];   // survivors
  const noise = (x, z) => Math.sin(x * .021 + 1.3) * Math.cos(z * .017 + .4) + .5 * Math.sin(x * .05 + z * .043);
  const col = new THREE.Color(), hsl = {};
  const leafSpots = [];
  for (const c of cand) {
    let { x, z } = c; const ox = x, oz = z;
    let h = Math.min(30, Math.max(3.5, c.h)), r = Math.max(0.9, Math.min(c.r, h * 0.7));
    // trunk position: out of ribbons (nudge <= 2.5 m), then clear of water/pitch/buildings
    let ok = true, reason = '';
    for (let it = 0; it < 4; it++) {
      const hit = ribbon(x, z);
      if (!hit) break;
      if (hit.g.water) { ok = false; reason = 'water'; break; }
      const g = hit.g, dx = g.bx - g.ax, dz = g.bz - g.az, l2 = dx * dx + dz * dz || 1;
      let t = ((x - g.ax) * dx + (z - g.az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const cx = g.ax + dx * t, cz = g.az + dz * t;
      let nx = x - cx, nz = z - cz; const d = Math.hypot(nx, nz);
      if (d < 1e-3) { const l = Math.sqrt(l2); nx = -dz / l; nz = dx / l; } else { nx /= d; nz /= d; }
      x = cx + nx * (g.h + 0.15); z = cz + nz * (g.h + 0.15);
      if (Math.hypot(x - ox, z - oz) > 2.5) { ok = false; reason = 'ribbon'; break; }
    }
    if (ok && ribbon(x, z)) { ok = false; reason = 'ribbon'; }
    if (ok) { const a = areaHit(x, z); if (a) { ok = false; reason = a; } }
    let db = 99;
    if (ok) { db = distBuilding(x, z, r + 1); if (db < 0.3) { ok = false; reason = 'building'; } }
    if (!ok) { stats.dropped[reason]++; continue; }
    if (x !== ox || z !== oz) stats.nudged++;
    if (db < r * 0.7) r = Math.max(1, db / 0.7);   // don't let a crown swallow a wall

    const asp = h / r, hr = rand();
    const conif = c.osm ? hr < 0.22 : ((asp >= 3.3 && h >= 8) || (asp >= 2.7 && h >= 9 && hr < 0.45));
    const gy = hAt(x, z) - 0.15;
    const o = { x, y: gy, z, h, r: conif ? Math.max(1, Math.min(r, h * 0.33)) : r, conif, rot: rand() * Math.PI * 2, jit: 0.9 + rand() * 0.2, rgb: null };
    // colour
    let base;
    if (conif) base = pick(h > 14 && hr < 0.3 ? pal.pine : (hr < 0.65 ? pal.spruce : pal.pine));
    else {
      const q = Math.max(0, Math.min(1, 0.5 + 0.22 * noise(x, z) + (rand() - 0.5) * 0.75));
      base = pick(q < 0.28 ? pal.yellow : q < 0.46 ? pal.orange : q < 0.6 ? pal.red : q < 0.68 ? pal.rust : q < 0.78 ? pal.olive : pal.green);
    }
    col.set(base); col.getHSL(hsl);
    col.setHSL(hsl.h + (rand() - .5) * .02, Math.min(1, hsl.s * (0.9 + rand() * .2)), hsl.l * (0.88 + rand() * .24));
    o.rgb = [col.r, col.g, col.b];
    o.tr = Math.max(0.16, h * 0.019) * (conif ? 0.8 : 1);
    o.th = h * (conif ? 0.28 : 0.46);
    T.push(o);
    if (!conif && r > 2 && rand() < 0.3) leafSpots.push({ x, z, r: Math.min(r, 6), base });
    colliders.addCircle(x, z, Math.min(0.5, o.tr * 0.8 + 0.05));   // trunk-sized, 2D
  }
  stats.drawn = T.length; window.__treeList = T;
  const n = T.length;

  // ---- LOD instanced meshes: 3 deciduous + 3 conifer + trunks = 7 draw calls ----------------
  const mkMat = side => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side });
  const matD = mkMat(THREE.FrontSide), matC = mkMat(THREE.DoubleSide);
  const mkIM = (geo, mat, name, shadow) => {
    const im = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
    im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 3), 3);
    im.count = 0; im.castShadow = shadow; im.receiveShadow = false; im.frustumCulled = false; im.name = name; scene.add(im); return im;
  };
  const decIM = decidGeo.map((g, i) => mkIM(g, matD, 'trees-dec' + i, i === 0));
  const conIM = conifGeo.map((g, i) => mkIM(g, matC, 'trees-con' + i, i === 0));
  const trunkIM = mkIM(trunkGeo, new THREE.MeshLambertMaterial({ color: '#5a4130', flatShading: true }), 'trees-trunks', true);
  trunkIM.instanceColor = null;
  const all = [...decIM, ...conIM, trunkIM];

  const cam = ctx.camera;
  const frustum = new THREE.Frustum(), pm = new THREE.Matrix4(), sph = new THREE.Sphere();
  const lod = new Int8Array(n);
  const lastPos = new THREE.Vector3(1e9, 0, 0), lastDir = new THREE.Vector3(), dir = new THREE.Vector3();
  let lastT = -1, TRI_CAP = 270000;
  const live = window.__treeStats = { ...stats, tris: 0, calls: 0, lod: [0, 0, 0] };

  const classify = k => {   // fills lod[], returns triangle total
    const t0 = 55 * k, t1 = 170 * k, cp = cam.position;
    let tris = 0;
    for (let i = 0; i < n; i++) {
      const o = T[i], dx = o.x - cp.x, dy = o.y + o.h * 0.5 - cp.y, dz = o.z - cp.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > 1800) { lod[i] = -1; continue; }
      if (d > 60) {
        sph.center.set(o.x, o.y + o.h * 0.5, o.z); sph.radius = Math.max(o.r, o.h * 0.5) + 1;
        if (!frustum.intersectsSphere(sph)) { lod[i] = -1; continue; }
      }
      const l = d < t0 ? 0 : d < t1 ? 1 : 2;
      lod[i] = l;
      tris += (o.conif ? TRIS.con[l] : TRIS.dec[l]) + (l < 2 ? TRIS.trunk : 0);
    }
    return tris;
  };
  const rebuild = () => {
    cam.updateMatrixWorld();
    pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); frustum.setFromProjectionMatrix(pm);
    let k = 1, tris = classify(1);
    for (let g = 0; g < 8 && tris > TRI_CAP; g++) { k *= 0.8; tris = classify(k); }
    const cnt = new Array(all.length).fill(0);
    for (let i = 0; i < n; i++) {
      const l = lod[i]; if (l < 0) continue;
      const o = T[i], c = Math.cos(o.rot), s = Math.sin(o.rot);
      const im = o.conif ? conIM[l] : decIM[l], idx = cnt[o.conif ? 3 + l : l]++;
      const sx = o.r * o.jit, sy = o.h, a = im.instanceMatrix.array, b = idx * 16;
      a[b] = c * sx; a[b + 1] = 0; a[b + 2] = -s * sx; a[b + 3] = 0;
      a[b + 4] = 0; a[b + 5] = sy; a[b + 6] = 0; a[b + 7] = 0;
      a[b + 8] = s * sx; a[b + 9] = 0; a[b + 10] = c * sx; a[b + 11] = 0;
      a[b + 12] = o.x; a[b + 13] = o.y; a[b + 14] = o.z; a[b + 15] = 1;
      const ca = im.instanceColor.array, q = idx * 3; ca[q] = o.rgb[0]; ca[q + 1] = o.rgb[1]; ca[q + 2] = o.rgb[2];
      if (l < 2) {
        const ti = cnt[6]++, ta = trunkIM.instanceMatrix.array, tb = ti * 16;
        ta[tb] = o.tr; ta[tb + 1] = 0; ta[tb + 2] = 0; ta[tb + 3] = 0;
        ta[tb + 4] = 0; ta[tb + 5] = o.th; ta[tb + 6] = 0; ta[tb + 7] = 0;
        ta[tb + 8] = 0; ta[tb + 9] = 0; ta[tb + 10] = o.tr; ta[tb + 11] = 0;
        ta[tb + 12] = o.x; ta[tb + 13] = o.y; ta[tb + 14] = o.z; ta[tb + 15] = 1;
      }
    }
    all.forEach((im, i) => {
      im.count = cnt[i]; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    });
    live.tris = tris; live.calls = cnt.filter(c => c > 0).length; live.lod = [lod.reduce((a, v) => a + (v === 0), 0), lod.reduce((a, v) => a + (v === 1), 0), lod.reduce((a, v) => a + (v === 2), 0)];
    lastPos.copy(cam.position); cam.getWorldDirection(lastDir);
  };
  ctx.onUpdate((dt, t) => {
    if (t - lastT < 0.12 && lastT >= 0) return;
    cam.getWorldDirection(dir);
    if (cam.position.distanceToSquared(lastPos) > 25 || dir.dot(lastDir) < 0.9988) { lastT = t; rebuild(); }
  });
  window.__treeRebuild = rebuild;
  rebuild();

  // ---- fallen leaves -----------------------------------------------------
  const dummy = new THREE.Object3D();
  const leafGeo = new THREE.CircleGeometry(1, 7); leafGeo.rotateX(-Math.PI / 2);
  const leafMat = new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const leafPos = [];
  for (const s of leafSpots) {
    const a = rand() * 6.283, d = 1.5 + Math.sqrt(rand()) * s.r;
    const x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d;
    if (ribbon(x, z) || areaHit(x, z) || distBuilding(x, z, 0.8) < 0.8) continue;
    leafPos.push([x, z]);
  }
  if (leafPos.length) {
    const lm = new THREE.InstancedMesh(leafGeo, leafMat, leafPos.length);
    const grass = new THREE.Color('#7f8f45'), up = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3();
    const q = new THREE.Quaternion(), qy = new THREE.Quaternion();
    leafPos.forEach(([x, z], i) => {
      const sz = 0.35 + rand() * 0.6;
      const gx = hAt(x + 0.5, z) - hAt(x - 0.5, z), gz = hAt(x, z + 0.5) - hAt(x, z - 0.5);
      nrm.set(-gx, 1, -gz).normalize();
      q.setFromUnitVectors(up, nrm); qy.setFromAxisAngle(up, rand() * 6.283); q.multiply(qy);
      dummy.position.set(x, hAt(x, z) + 0.05, z); dummy.quaternion.copy(q);
      dummy.scale.set(sz * 1.3, 1, sz); dummy.updateMatrix(); dummy.quaternion.identity();
      lm.setMatrixAt(i, dummy.matrix);
      lm.setColorAt(i, hex(pick(rand() < .5 ? pal.orange : pal.red)).lerp(grass, 0.45 + rand() * 0.2));
    });
    lm.frustumCulled = false; lm.name = 'fallen-leaves'; scene.add(lm);
  }
  stats.leafDecals = live.leafDecals = leafPos.length;
  console.info('[trees]', JSON.stringify(stats));

  // ---- falling leaves near camera ---------------------------------------
  const N = 140, R = 28, H = 14;
  const fgeo = new THREE.PlaneGeometry(0.16, 0.16);
  const fmat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const fl = new THREE.InstancedMesh(fgeo, fmat, N);
  const st = [];
  for (let i = 0; i < N; i++) {
    st.push({ x: (rand() - .5) * 2 * R, y: rand() * H, z: (rand() - .5) * 2 * R, ph: rand() * 6.28, sp: 0.5 + rand() * 0.6, rot: rand() * 6.28 });
    fl.setColorAt(i, hex(pick([...pal.orange, ...pal.red, ...pal.yellow])));
  }
  fl.frustumCulled = false; fl.name = 'falling-leaves'; scene.add(fl);

  ctx.onUpdate((dt, t) => {
    const cx = cam.position.x, cz = cam.position.z;
    for (let i = 0; i < N; i++) {
      const s = st[i];
      s.y -= s.sp * dt; s.x += Math.sin(t * 0.8 + s.ph) * 0.6 * dt + 0.3 * dt; s.z += Math.cos(t * 0.6 + s.ph) * 0.5 * dt;
      s.rot += dt * 2;
      if (s.y < 0) { s.y += H; }
      // wrap around camera
      let dx = s.x - cx, dz = s.z - cz;
      if (dx > R) s.x -= 2 * R; else if (dx < -R) s.x += 2 * R;
      if (dz > R) s.z -= 2 * R; else if (dz < -R) s.z += 2 * R;
      dummy.position.set(s.x, hAt(s.x, s.z) + s.y, s.z);
      dummy.rotation.set(s.rot, s.ph, s.rot * 0.7); dummy.scale.setScalar(1); dummy.updateMatrix();
      fl.setMatrixAt(i, dummy.matrix);
    }
    fl.instanceMatrix.needsUpdate = true;
  });
  // initialise positions relative to camera on first frame
  for (const s of st) { s.x += cam.position.x; s.z += cam.position.z; }
}
