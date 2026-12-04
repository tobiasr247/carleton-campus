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
  const hAt = ctx.terrain.heightAt;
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
    maple: finish([lump(.38, 1, .9, 1, 0, .62, 0, 1), lump(.26, 1, .9, 1, .22, .8, .08, 2), lump(.22, 1, .9, 1, -.24, .5, -.1, 3)], .65, 1),
    oak: finish([lump(.4, 1.3, .8, 1.3, 0, .6, 0, 4), lump(.3, 1.2, .8, 1.2, .34, .68, .1, 5), lump(.24, 1.2, .8, 1.2, -.36, .5, -.12, 6)], .6, 1),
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
    red: ['#a8261e', '#b3302a', '#9a2a20'],
    orange: ['#c8641e', '#d4741f', '#bf5a1a'],
    yellow: ['#d9a02b', '#e0ad33', '#cf9524', '#e6b83a'],
    green: ['#5f8a2e', '#6f9a35', '#4f7a2a'],
    rust: ['#a8442a', '#9a3f26', '#b5552a'],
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
  // water polygons + road/rail beds: no trees there
  const waters = (data.areas || []).filter(a => a.kind === 'water' && a.outer).map(a => {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of a.outer) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    return { a, x0, x1, z0, z1 };
  });
  const segs = [];
  const addLine = (line, half) => {
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i], [bx, bz] = line[i + 1];
      segs.push({ ax, az, bx, bz, h: half, x0: Math.min(ax, bx) - half, x1: Math.max(ax, bx) + half, z0: Math.min(az, bz) - half, z1: Math.max(az, bz) + half });
    }
  };
  for (const r of data.roads || []) {
    if (r.bridge || r.tunnel || r.campusTunnel || r.covered || r.kind === 'steps' || r.kind === 'corridor') continue;
    if ((r.layer || 0) !== 0) continue;
    const w = r.kind.startsWith('waterway_') ? Math.max(r.width || 4, 4) : (r.width || 3);
    addLine(r.pts, w / 2 + 0.3);
  }
  for (const r of data.rail || []) if (!r.bridge && !r.tunnel && !(r.layer < 0)) addLine(r.pts, 3);
  const blocked = (x, z) => {
    for (const w of waters) {
      if (x < w.x0 || x > w.x1 || z < w.z0 || z > w.z1) continue;
      if (inRing(x, z, w.a.outer) && !(w.a.holes && w.a.holes.some(h => inRing(x, z, h)))) return true;
    }
    for (const g of segs) {
      if (x < g.x0 || x > g.x1 || z < g.z0 || z > g.z1) continue;
      if (segD(x, z, g.ax, g.az, g.bx, g.bz) < g.h) return true;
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
    if (a.kind !== 'wood' || !a.outer || extra >= 1700) continue;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, area = 0;
    const o = a.outer;
    for (let i = 0; i < o.length; i++) {
      const [x, z] = o[i], [x2, z2] = o[(i + 1) % o.length];
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      area += x * z2 - x2 * z;
    }
    area = Math.abs(area) / 2;
    const want = Math.min(Math.round(area / 60), 1700 - extra);
    let got = 0, tries = 0;
    while (got < want && tries++ < want * 12) {
      const x = x0 + rand() * (x1 - x0), z = z0 + rand() * (z1 - z0);
      if (!inRing(x, z, o)) continue;
      if (a.holes && a.holes.some(h => inRing(x, z, h))) continue;
      if (inBuilding(x, z)) continue;
      pts.push({ x, z, wood: true }); got++; extra++;
    }
  }

  // ---- procedural fill trees on large lawns (campus area only) ----
  {
    let bx0 = 1e9, bx1 = -1e9, bz0 = 1e9, bz1 = -1e9;
    for (const b of data.buildings) if (b.campus) for (const [x, z] of b.outer) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z); }
    const M = 120; bx0 -= M; bx1 += M; bz0 -= M; bz1 += M;
    const inRes = (x, z) => x > -110 && x < -70 && z > -227 && z < -60;
    const existing = pts.slice();
    const near = (x, z, d) => existing.some(q => Math.abs(q.x - x) < d && Math.abs(q.z - z) < d && Math.hypot(q.x - x, q.z - z) < d);
    let fill = 0;
    for (const a of data.areas || []) {
      if (a.kind !== 'grass' || !a.outer || fill >= 700) continue;
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, ar = 0; const o = a.outer;
      for (let i = 0; i < o.length; i++) {
        const [x, z] = o[i], [x2, z2] = o[(i + 1) % o.length];
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); ar += x * z2 - x2 * z;
      }
      ar = Math.abs(ar) / 2;
      if (ar < 1200 || x1 < bx0 || x0 > bx1 || z1 < bz0 || z0 > bz1) continue;
      const tries = Math.min(Math.round(ar / 150), 160);
      for (let k = 0; k < tries && fill < 700; k++) {
        const x = x0 + rand() * (x1 - x0), z = z0 + rand() * (z1 - z0);
        if (x < bx0 || x > bx1 || z < bz0 || z > bz1) continue;
        const res = inRes(x, z);
        if (!res && rand() > 0.35) continue;      // modest elsewhere, denser in the residence quad
        if (!inRing(x, z, o) || (a.holes && a.holes.some(h => inRing(x, z, h)))) continue;
        if (blocked(x, z) || nearBuilding(x, z, 6) || near(x, z, res ? 9 : 13)) continue;
        // keep clear of footpaths (blocked() only covers the bed itself)
        let onPath = false;
        for (const g of segs) { if (x < g.x0 - 2 || x > g.x1 + 2 || z < g.z0 - 2 || z > g.z1 + 2) continue; if (segD(x, z, g.ax, g.az, g.bx, g.bz) < g.h + 2) { onPath = true; break; } }
        if (onPath) continue;
        const q = { x, z, fill: true }; pts.push(q); existing.push(q); fill++;
      }
    }
  }

  // residence quad lawn is untagged ground: scatter mature trees directly
  {
    const bad = (data.areas || []).filter(a => ['parking', 'pitch', 'pool', 'water', 'platform', 'railway', 'construction'].includes(a.kind) && a.outer);
    const ex = pts.filter(q => q.x > -125 && q.x < -55 && q.z > -240 && q.z < -45);
    let got = 0;
    for (let k = 0; k < 2000 && got < 60; k++) {
      const x = -110 + rand() * 40, z = -227 + rand() * 167;
      if (blocked(x, z) || nearBuilding(x, z, 5) || bad.some(a => inRing(x, z, a.outer))) continue;
      if (ex.some(q => Math.hypot(q.x - x, q.z - z) < 8)) continue;
      let onPath = false;
      for (const g of segs) { if (x < g.x0 - 2 || x > g.x1 + 2 || z < g.z0 - 2 || z > g.z1 + 2) continue; if (segD(x, z, g.ax, g.az, g.bx, g.bz) < g.h + 2) { onPath = true; break; } }
      if (onPath) continue;
      const q = { x, z, fill: true }; pts.push(q); ex.push(q); got++;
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
    if (!p.fill && (r < 0.2 || (p.wood && r < 0.35))) { v = 'conifer'; base = pick(pal.conifer); }
    else {
      const q = rand();
      if (q < 0.15) { base = pick(pal.red); v = rand() < .7 ? 'maple' : 'oak'; }
      else if (q < 0.42) { base = pick(pal.orange); v = rand() < .7 ? 'maple' : 'oak'; }
      else if (q < 0.74) { base = pick(pal.yellow); v = rand() < .5 ? 'birch' : 'maple'; }
      else if (q < 0.84) { base = pick(pal.rust); v = 'oak'; }
      else { base = pick(pal.green); v = rand() < .5 ? 'oak' : 'maple'; }
    }
    const h = v === 'conifer' ? 7 + rand() * 5 : p.fill ? 10 + rand() * 4 : v === 'birch' ? 8 + rand() * 4 : 8 + rand() * 5;
    const w = v === 'birch' ? 0.8 : v === 'conifer' ? 0.9 : 0.7;
    const ry = rand() * Math.PI * 2;
    let wv = 0.85 + rand() * 0.3;
    const rf = { maple: 0.56, oak: 0.7, birch: 0.25, conifer: 0.3 }[v];
    wv = Math.min(wv, 4.5 / (h * w * rf));
    const crownR = h * w * wv * rf;
    if (blocked(p.x, p.z)) continue;
    if (nearBuilding(p.x, p.z, crownR + 1)) continue;
    const crownBase = v === 'conifer' ? 0.12 : 0.28;
    const decid = v !== 'conifer', cs = decid ? 0.75 : 1, lift = decid ? 0.25 : 0;
    // trunk
    const gy = hAt(p.x, p.z) - 0.15;
    dummy.position.set(p.x, gy, p.z); dummy.rotation.set(0, ry, 0);
    const th = h * (decid ? 0.55 : crownBase + 0.35), tr = Math.max(0.18, h * 0.028) * (v === 'birch' ? 0.7 : 1);
    dummy.scale.set(tr, th, tr); dummy.updateMatrix(); trunkM.push(dummy.matrix.clone());
    trunkC.push(col.set(v === 'birch' ? '#d8d2c4' : '#5a4130').offsetHSL(0, 0, (rand() - .5) * .06).clone());
    // crown
    dummy.position.set(p.x, gy + h * (v === 'conifer' ? 0.05 : lift), p.z);
    dummy.scale.set(h * w * wv, h * cs, h * w * wv); dummy.updateMatrix();
    const c = hex(base); c.getHSL(hsl);
    c.setHSL(hsl.h + (rand() - .5) * .025, Math.min(1, hsl.s * (0.9 + rand() * .2)), hsl.l * (0.88 + rand() * .24));
    lists[v].push({ m: dummy.matrix.clone(), c });
    if (!p.wood && v !== 'conifer') leafSpots.push({ x: p.x, z: p.z, r: h * 0.3, base });
    colliders.addCircle(p.x, p.z, 0.4);   // circle colliders are 2D (no y)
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
  const leafMat = new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  window.__treeTris = Object.fromEntries(Object.keys(lists).map(v=>[v, lists[v].length*geos[v].attributes.position.count/3]).concat([['trunks',trunkM.length*trunkGeo.index.count/3]]));
  const leafPos = [];
  for (const s of leafSpots) {
    if (rand() < 0.45) continue;   // sparser
    const a = rand() * 6.283, d = 1.5 + Math.sqrt(rand()) * s.r;
    const x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d;
    if (blocked(x, z) || inBuilding(x, z, 0.8)) continue;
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
      dummy.position.set(s.x, hAt(s.x, s.z) + s.y, s.z);
      dummy.rotation.set(s.rot, s.ph, s.rot * 0.7); dummy.scale.setScalar(1); dummy.updateMatrix();
      fl.setMatrixAt(i, dummy.matrix);
    }
    fl.instanceMatrix.needsUpdate = true;
  });
  // initialise positions relative to camera on first frame
  for (const s of st) { s.x += cam.position.x; s.z += cam.position.z; }
}
