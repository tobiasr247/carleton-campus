// A4 vegetation: stylized fall trees (instanced), fallen leaves, falling leaves.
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

export function build(ctx) {
  const { THREE, scene, data, colliders } = ctx;
  const rand = rng(20261204);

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
  const lump = (r, sx, sy, sz, x, y, z, seed) => {
    const g = new THREE.IcosahedronGeometry(r, 0);
    const rr = rng(seed), p = g.attributes.position, map = new Map();
    for (let i = 0; i < p.count; i++) {   // jitter shared verts consistently
      const k = p.getX(i).toFixed(3) + p.getY(i).toFixed(3) + p.getZ(i).toFixed(3);
      if (!map.has(k)) map.set(k, 1 + (rr() - 0.5) * 0.35);
      const f = map.get(k);
      p.setXYZ(i, p.getX(i) * f * sx + x, p.getY(i) * f * sy + y, p.getZ(i) * f * sz + z);
    }
    return g.toNonIndexed();
  };
  const finish = (parts, lo, hi) => {
    const g = mergeGeometries(parts.map(q => { q.deleteAttribute('uv'); q.deleteAttribute('normal'); return q; }));
    g.computeVertexNormals();
    return grad(g, lo, hi);
  };

  // unit-height trees (crown heights ~1 => scale by tree height)
  const geos = {
    maple: finish([lump(.38, 1, .9, 1, 0, .62, 0, 1), lump(.26, 1, .9, 1, .18, .84, .08, 2)], .65, 1),
    oak: finish([lump(.4, 1.3, .8, 1.3, 0, .6, 0, 4), lump(.3, 1.2, .8, 1.2, .3, .68, .1, 5)], .6, 1),
    birch: finish([lump(.22, 1, 1.9, 1, 0, .68, 0, 7)], .7, 1),
    conifer: (() => {
      const c1 = new THREE.ConeGeometry(.3, .65, 6, 1, true), c2 = new THREE.ConeGeometry(.2, .5, 6, 1, true);
      c1.translate(0, .4, 0); c2.translate(0, .72, 0);
      return finish([c1, c2].map(c => c.toNonIndexed()), .55, 1);
    })(),
  };
  const trunkGeo = (() => { const g = new THREE.CylinderGeometry(.5, .8, 1, 5, 1, true); g.translate(0, .5, 0); return g; })();

  // ---- colour palettes ---------------------------------------------------
  const hex = h => new THREE.Color(h);
  const pal = {
    red: ['#b3261e', '#c0392b', '#9e1b1b', '#d1432b'],
    orange: ['#e8731a', '#dd6b20', '#f08a24'],
    yellow: ['#e9c02e', '#f2cf45', '#d9b020'],
    green: ['#5f8a2e', '#6f9a35', '#4f7a2a'],
    rust: ['#a8501f', '#9a4a22', '#b8672a'],
    conifer: ['#1f4a2c', '#24542f', '#1a3f27'],
  };
  const pick = a => a[(rand() * a.length) | 0];

  // ---- gather positions --------------------------------------------------
  const footprints = data.buildings.map(b => {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of b.outer) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    return { r: b.outer, x0, x1, z0, z1 };
  });
  const inBuilding = (x, z, m = 0.5) => {
    for (const f of footprints)
      if (x > f.x0 - m && x < f.x1 + m && z > f.z0 - m && z < f.z1 + m && inRing(x, z, f.r)) return true;
    return false;
  };

  const segD = (px, pz, ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    let t = l2 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(px - ax - dx * t, pz - az - dz * t);
  };
  const nearBuilding = (x, z, d) => {   // inside, or within d of any footprint edge
    for (const f of footprints) {
      if (x < f.x0 - d || x > f.x1 + d || z < f.z0 - d || z > f.z1 + d) continue;
      if (inRing(x, z, f.r)) return true;
      const r = f.r;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++)
        if (segD(x, z, r[j][0], r[j][1], r[i][0], r[i][1]) < d) return true;
    }
    return false;
  };
  const pts = []; // {x,z,wood}
  for (const [x, z] of data.trees || []) if (!inBuilding(x, z)) pts.push({ x, z, real: true });
  for (const row of data.treeRows || []) {
    const line = row.pts || row;
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i], [bx, bz] = line[i + 1];
      const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 8));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        if (!inBuilding(x, z)) pts.push({ x, z, real: true });
      }
    }
  }
  let extra = 0;
  for (const a of data.areas || []) {
    if (a.kind !== 'wood' || !a.outer || extra >= 2000) continue;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, area = 0;
    const o = a.outer;
    for (let i = 0; i < o.length; i++) {
      const [x, z] = o[i], [x2, z2] = o[(i + 1) % o.length];
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      area += x * z2 - x2 * z;
    }
    area = Math.abs(area) / 2;
    const want = Math.min(Math.round(area / 60), 2000 - extra);
    let got = 0, tries = 0;
    while (got < want && tries++ < want * 12) {
      const x = x0 + rand() * (x1 - x0), z = z0 + rand() * (z1 - z0);
      if (!inRing(x, z, o)) continue;
      if (a.holes && a.holes.some(h => inRing(x, z, h))) continue;
      if (inBuilding(x, z)) continue;
      pts.push({ x, z, wood: true }); got++; extra++;
    }
  }

  // ---- assign variants ---------------------------------------------------
  const lists = { maple: [], oak: [], birch: [], conifer: [] };
  const leafSpots = [];
  const trunkM = [], trunkC = [];
  const dummy = new THREE.Object3D();
  const col = new THREE.Color(), hsl = {};
  for (const p of pts) {
    const r = rand();
    let v, base;
    if (r < 0.15 || (p.wood && r < 0.3)) { v = 'conifer'; base = pick(pal.conifer); }
    else {
      const q = rand();
      if (q < 0.34) { base = pick(pal.red); v = rand() < .7 ? 'maple' : 'oak'; }
      else if (q < 0.62) { base = pick(pal.orange); v = rand() < .7 ? 'maple' : 'oak'; }
      else if (q < 0.84) { base = pick(pal.yellow); v = rand() < .6 ? 'birch' : 'maple'; }
      else if (q < 0.92) { base = pick(pal.rust); v = 'oak'; }
      else { base = pick(pal.green); v = rand() < .5 ? 'oak' : 'maple'; }
    }
    const h = v === 'conifer' ? 7 + rand() * 5 : v === 'birch' ? 6 + rand() * 6 : 6 + rand() * 8;
    const w = v === 'birch' ? 0.8 : v === 'conifer' ? 0.9 : 1;
    const ry = rand() * Math.PI * 2;
    let wv = 0.85 + rand() * 0.3;
    const rf = { maple: 0.56, oak: 0.7, birch: 0.25, conifer: 0.3 }[v];
    wv = Math.min(wv, 4.5 / (h * w * rf));
    const crownR = h * w * wv * rf;
    if (nearBuilding(p.x, p.z, crownR + 1)) continue;
    const crownBase = v === 'conifer' ? 0.12 : 0.28;
    // trunk
    dummy.position.set(p.x, 0, p.z); dummy.rotation.set(0, ry, 0);
    const th = h * (crownBase + 0.35), tr = Math.max(0.18, h * 0.028) * (v === 'birch' ? 0.7 : 1);
    dummy.scale.set(tr, th, tr); dummy.updateMatrix(); trunkM.push(dummy.matrix.clone());
    trunkC.push(col.set(v === 'birch' ? '#d8d2c4' : '#5a4130').offsetHSL(0, 0, (rand() - .5) * .06).clone());
    // crown
    dummy.position.set(p.x, h * (v === 'conifer' ? 0.05 : 0.0), p.z);
    dummy.scale.set(h * w * wv, h, h * w * wv); dummy.updateMatrix();
    const c = hex(base); c.getHSL(hsl);
    c.setHSL(hsl.h + (rand() - .5) * .025, Math.min(1, hsl.s * (0.9 + rand() * .2)), hsl.l * (0.88 + rand() * .24));
    lists[v].push({ m: dummy.matrix.clone(), c });
    if (!p.wood && v !== 'conifer') leafSpots.push({ x: p.x, z: p.z, r: h * 0.35, base });
    colliders.addCircle(p.x, p.z, 0.4);
  }

  // ---- instanced meshes --------------------------------------------------
  const crownMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  for (const v of Object.keys(lists)) {
    const L = lists[v]; if (!L.length) continue;
    const im = new THREE.InstancedMesh(geos[v], crownMat, L.length);
    L.forEach((e, i) => { im.setMatrixAt(i, e.m); im.setColorAt(i, e.c); });
    im.castShadow = true; im.receiveShadow = false; im.frustumCulled = false;
    im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true;
    im.name = 'trees-' + v; scene.add(im);
  }
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ flatShading: true }), trunkM.length);
  trunkM.forEach((m, i) => { trunks.setMatrixAt(i, m); trunks.setColorAt(i, trunkC[i]); });
  trunks.castShadow = true; trunks.frustumCulled = false; trunks.name = 'trees-trunks'; scene.add(trunks);

  // ---- fallen leaves -----------------------------------------------------
  const leafGeo = new THREE.CircleGeometry(1, 7); leafGeo.rotateX(-Math.PI / 2);
  const leafMat = new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    window.__treeTris = Object.fromEntries(Object.keys(lists).map(v=>[v, lists[v].length*geos[v].attributes.position.count/3]).concat([['trunks',trunkM.length*trunkGeo.index.count/3]]));
  const nLeaf = leafSpots.length * 2;
  if (nLeaf) {
    const lm = new THREE.InstancedMesh(leafGeo, leafMat, nLeaf);
    let i = 0;
    for (const s of leafSpots) for (let k = 0; k < 2; k++, i++) {
      const a = rand() * 6.283, d = 1 + Math.sqrt(rand()) * s.r, sz = 0.7 + rand() * 1.3;
      dummy.position.set(s.x + Math.cos(a) * d, 0.06, s.z + Math.sin(a) * d);
      dummy.rotation.set(0, rand() * 6.283, 0); dummy.scale.set(sz * 1.3, 1, sz); dummy.updateMatrix();
      lm.setMatrixAt(i, dummy.matrix);
      lm.setColorAt(i, hex(pick(rand() < .5 ? pal.orange : pal.red)).offsetHSL(0, 0, (rand() - .5) * .08));
    }
    lm.receiveShadow = true; lm.frustumCulled = false; lm.name = 'fallen-leaves'; scene.add(lm);
  }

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
  const cam = ctx.camera;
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
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(s.rot, s.ph, s.rot * 0.7); dummy.scale.setScalar(1); dummy.updateMatrix();
      fl.setMatrixAt(i, dummy.matrix);
    }
    fl.instanceMatrix.needsUpdate = true;
  });
  // initialise positions relative to camera on first frame
  for (const s of st) { s.x += cam.position.x; s.z += cam.position.z; }
}
