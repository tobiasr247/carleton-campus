// A3: flat ground, areas, water, roads, paths, rail. One merged mesh per material.
export const claims = [];

export function build(ctx) {
  const { THREE, scene, data, colliders, onUpdate } = ctx;
  const B = data.bounds;

  // ---------- helpers ----------
  const bufs = new Map(); // key -> {pos:[], col:[]}
  const mats = {};
  function buf(key) { if (!bufs.has(key)) bufs.set(key, { pos: [], col: [] }); return bufs.get(key); }
  const tmpC = new THREE.Color();
  function pushTri(b, ax, ay, az, bx, by, bz, cx, cy, cz, c) {
    b.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    for (let i = 0; i < 3; i++) b.col.push(c.r, c.g, c.b);
  }
  function hash(n) { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); }

  // Polygon (with holes) filled flat at height y.
  function fillPoly(key, outer, holes, y, color) {
    const clean = r => { const o = r.map(([x, z]) => new THREE.Vector2(x, -z)); if (o.length > 1 && o[0].equals(o[o.length - 1])) o.pop(); return o; };
    const o = clean(outer);
    if (o.length < 3) return;
    const h = (holes || []).map(clean).filter(r => r.length >= 3);
    const tris = THREE.ShapeUtils.triangulateShape(o, h);
    const all = o.concat(...h);
    const b = buf(key);
    for (const [i, j, k] of tris) {
      const p = all[i], q = all[j], r = all[k];
      // (x, -z) space is CCW from above-north; flip so normals face up
      pushTri(b, p.x, y, -p.y, r.x, y, -r.y, q.x, y, -q.y, color);
    }
  }

  // Ribbon along a polyline with round-ish joints.
  function ribbon(key, pts, w, y, color) {
    const b = buf(key), hw = w / 2;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
      const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
      if (L < 1e-3) continue;
      const nx = -dz / L * hw, nz = dx / L * hw;
      // quad: (x0+n) (x0-n) (x1-n) (x1+n); up-facing winding
      pushTri(b, x0 + nx, y, z0 + nz, x1 + nx, y, z1 + nz, x0 - nx, y, z0 - nz, color);
      pushTri(b, x0 - nx, y, z0 - nz, x1 + nx, y, z1 + nz, x1 - nx, y, z1 - nz, color);
    }
    const n = hw > 4 ? 12 : 6;
    for (const [x, z] of pts) {
      for (let k = 0; k < n; k++) {
        const a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2;
        pushTri(b, x, y, z, x + Math.sin(a1) * hw, y, z + Math.cos(a1) * hw, x + Math.sin(a0) * hw, y, z + Math.cos(a0) * hw, color);
      }
    }
  }

  function dashed(key, pts, w, y, color, dash = 3, gap = 6) {
    let carry = 0, on = true;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
      const L = Math.hypot(x1 - x0, z1 - z0); if (L < 1e-3) continue;
      const ux = (x1 - x0) / L, uz = (z1 - z0) / L;
      let t = 0;
      while (t < L) {
        const seg = on ? dash : gap;
        const e = Math.min(L, t + (seg - carry));
        if (on) ribbonFlat(key, x0 + ux * t, z0 + uz * t, x0 + ux * e, z0 + uz * e, w, y, color);
        carry += e - t; t = e;
        if (carry >= seg - 1e-6) { carry = 0; on = !on; }
      }
    }
  }
  function ribbonFlat(key, x0, z0, x1, z1, w, y, color) {
    const L = Math.hypot(x1 - x0, z1 - z0); if (L < 1e-3) return;
    const hw = w / 2, nx = -(z1 - z0) / L * hw, nz = (x1 - x0) / L * hw, b = buf(key);
    pushTri(b, x0 + nx, y, z0 + nz, x1 + nx, y, z1 + nz, x0 - nx, y, z0 - nz, color);
    pushTri(b, x0 - nx, y, z0 - nz, x1 + nx, y, z1 + nz, x1 - nx, y, z1 - nz, color);
  }

  // layer materials: polygonOffset grows with layer to beat z-fighting
  function mat(key, layer, extra = {}) {
    mats[key] = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 1, metalness: 0, emissive: '#2c3416', side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -layer, polygonOffsetUnits: -layer, ...extra,
    });
    return mats[key];
  }
  const noiseHook = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp =(modelMatrix * vec4(transformed,1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWp;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{ vec2 q = vWp.xz;
  float lo = vn(q*0.012)*0.5 + vn(q*0.045)*0.3 + vn(q*0.16)*0.35;
  float sp = vn(q*2.3)*0.6 + vn(q*7.0)*0.4;
  float stripe = smoothstep(0.35,0.65, sin(q.x*0.9 + q.y*0.35 + lo*6.0)*0.5+0.5);
  vec3 warm = vec3(1.12,1.0,0.78), cool = vec3(0.82,0.95,0.85);
  vec3 tint = mix(cool, warm, smoothstep(0.25,0.75,lo));
  float g = diffuseColor.g - diffuseColor.b;
  float isGrass = smoothstep(0.02, 0.08, g);
  float v = (0.74 + 0.6*lo) * (0.9 + 0.2*sp) * (0.985 + 0.03*stripe);
  diffuseColor.rgb *= mix(vec3(1.0), tint * v, isGrass);
}`);
  };
  mat('ground', 0); mat('area', 1);
  mats.ground.onBeforeCompile = noiseHook; mats.area.onBeforeCompile = noiseHook;
 mat('road', 3); mat('path', 4); mat('mark', 5); mat('rail', 6);

  const C = s => new THREE.Color(s);
  const GRASS = C('#8fa052'), WOOD = C('#66723a'), ASPH = C('#3d3f42'), ASPH2 = C('#4a4c4f');
  const CONC = C('#bdbab2'), CYCLE = C('#a9a398');

  // ---------- base ground ----------
  const cx = (B.minX + B.maxX) / 2, cz = (B.minZ + B.maxZ) / 2, R = 6000;
  fillPoly('ground', [[cx - R, cz - R], [cx - R, cz + R], [cx + R, cz + R], [cx + R, cz - R]], null, 0, C('#8a9a4e'));

  // ---------- areas ----------
  const waterAreas = [], platforms = [];
  const kindY = { grass: 0.020, wood: 0.024, parking: 0.030, pitch: 0.026, pool: 0.028, wetland: 0.022, construction: 0.026, railway: 0.028 };
  const kindCol = {
    grass: GRASS, wood: WOOD, parking: ASPH2, pitch: C('#5e9a3c'), pool: C('#4aa6c8'),
    wetland: C('#5f7a45'), construction: C('#9a7a52'), railway: C('#8d8982'),
  };
  data.areas.forEach((a, i) => {
    if (a.kind === 'water') { waterAreas.push(a); return; }
    if (a.kind === 'platform') { platforms.push(a); return; }
    const c = kindCol[a.kind]; if (!c) return;
    const v = 0.94 + hash(i + 1) * 0.12;
    tmpC.copy(c).multiplyScalar(a.kind === 'grass' || a.kind === 'wood' ? v : 1);
    fillPoly('area', a.outer, a.holes, kindY[a.kind] ?? 0.012, tmpC.clone());
    if (a.kind === 'pitch') pitchLines(a);
    if (a.kind === 'parking') parkingLines(a);
  });

  function bbox(r) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, z] of r) { a = Math.min(a, x); b = Math.min(b, z); c = Math.max(c, x); d = Math.max(d, z); } return [a, b, c, d]; }
  function pitchLines(a) {
    // white outline just inside the polygon, only for small simple polygons
    if (a.outer.length > 40) return;
    const W = C('#f2f2ea'), y = 0.09, r = a.outer;
    const [x0, z0, x1, z1] = bbox(r);
    if ((x1 - x0) * (z1 - z0) > 20000) return;
    ribbon('mark', [...r, r[0]].map(([x, z]) => [x * 0.97 + (x0 + x1) / 2 * 0.03, z * 0.97 + (z0 + z1) / 2 * 0.03]), 0.18, y, W);
  }
  function parkingLines(a) {
    // faint stall lines across the bbox, kept only where the midpoint is inside the polygon
    const [x0, z0, x1, z1] = bbox(a.outer);
    if ((x1 - x0) * (z1 - z0) > 40000 || (x1 - x0) < 8 || (z1 - z0) < 8) return;
    const L = C('#6b6d70');
    const inside = (px, pz) => { let c = false, r = a.outer; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > pz) !== (zj > pz) && px < (xj - xi) * (pz - zi) / (zj - zi) + xi) c = !c; } return c; };
    const along = (x1 - x0) > (z1 - z0);
    for (let t = (along ? x0 : z0) + 2.7; t < (along ? x1 : z1); t += 2.7) {
      for (let s = (along ? z0 : x0); s < (along ? z1 : x1); s += 5.5) {
        const e = s + 5.5, m = (s + e) / 2;
        const ok = along ? inside(t, m) && inside(t, s + 1) && inside(t, e - 1) : inside(m, t) && inside(s + 1, t) && inside(e - 1, t);
        if (!ok) continue;
        if (along) ribbonFlat('mark', t, s + 0.5, t, e - 0.5, 0.1, 0.09, L); else ribbonFlat('mark', s + 0.5, t, e - 0.5, t, 0.1, 0.09, L);
      }
    }
  }

  // ---------- roads & paths ----------
  const carKinds = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'living_street']);
  const pathKinds = new Set(['footway', 'path', 'pedestrian', 'steps', 'cycleway', 'corridor', 'track']);
  const bridges = [];
  const canalsRivers = [];
  data.roads.forEach((r, i) => {
    if (r.tunnel || !r.pts || r.pts.length < 2) return;
    if (r.kind.startsWith('waterway_')) { canalsRivers.push(r); return; }
    if (r.bridge) bridges.push(r);
    const lift = (r.bridge ? 0.02 : 0) + (r.layer > 0 ? 0.0 : 0);
    if (carKinds.has(r.kind)) {
      const w = r.width || 6;
      ribbon('road', r.pts, w, 0.045 + lift + (r.kind === 'service' ? 0 : 0.005), ASPH);
      if (w >= 6 && r.kind !== 'service') dashed('mark', r.pts, 0.15, 0.09 + lift, C('#d8c34a'), 3, 6);
    } else if (pathKinds.has(r.kind)) {
      const w = Math.max(r.width || 2.5, r.kind === 'steps' ? 2 : 2.8);
      const col = r.kind === 'cycleway' ? CYCLE : r.kind === 'steps' ? C('#b0ada5') : CONC;
      ribbon('path', r.pts, w, 0.07 + lift, col);
    }
  });

  // ---------- rail ----------
  const BALLAST = C('#8a857d'), STEEL = C('#4a4a4e'), TIE = C('#5a4a3a');
  for (const r of data.rail) {
    if (r.tunnel) continue;
    ribbon('area', r.pts, 4.2, 0.04, BALLAST);
    // sleepers + rails
    let acc = 0;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [x0, z0] = r.pts[i], [x1, z1] = r.pts[i + 1];
      const L = Math.hypot(x1 - x0, z1 - z0); if (L < 1e-3) continue;
      const ux = (x1 - x0) / L, uz = (z1 - z0) / L;
      for (let t = acc; t < L; t += 1.6) {
        const px = x0 + ux * t, pz = z0 + uz * t;
        ribbonFlat('rail', px - ux * 0.15, pz - uz * 0.15, px + ux * 0.15, pz + uz * 0.15, 2.7, 0.10, TIE);
      }
      acc = ((acc - L) % 1.6 + 1.6) % 1.6;
    }
    for (const off of [-0.72, 0.72]) {
      const side = r.pts.map(([x, z], i) => {
        const j = Math.min(i + 1, r.pts.length - 1), k = Math.max(i - 1, 0);
        const dx = r.pts[j][0] - r.pts[k][0], dz = r.pts[j][1] - r.pts[k][1], L = Math.hypot(dx, dz) || 1;
        return [x - dz / L * off, z + dx / L * off];
      });
      ribbon('rail', side, 0.12, 0.12, STEEL);
    }
  }

  // ---------- platforms (raised 0.9 m) ----------
  const platGeos = [];
  for (const a of platforms) {
    const pts = a.outer.map(([x, z]) => new THREE.Vector2(x, -z));
    if (pts[0].equals(pts[pts.length - 1])) pts.pop();
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: 0.9, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    platGeos.push(g.index ? g.toNonIndexed() : g);
    colliders.addPolygon(a.outer, 0, 0.9);
  }

  // ---------- flush merged buffers into meshes ----------
  const order = { ground: 0, area: 1, road: 2, path: 3, mark: 4, rail: 5 };
  for (const [key, b] of bufs) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
    g.computeVertexNormals();
    // force upward normals (winding varies by input)
    const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
    const m = new THREE.Mesh(g, mats[key]);
    m.receiveShadow = true; m.renderOrder = order[key] ?? 0; m.frustumCulled = false;
    m.name = 'ground-' + key;
    scene.add(m);
  }
  if (platGeos.length) {
    const g = platGeos.length > 1 ? mergeSimple(platGeos) : platGeos[0];
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#cfcbc2', roughness: 0.9 }));
    m.receiveShadow = true; m.castShadow = true; m.name = 'ground-platform';
    scene.add(m);
  }
  function mergeSimple(geos) {
    const pos = [], nor = [];
    for (const g of geos) { pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); }
    const o = new THREE.BufferGeometry();
    o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    o.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    return o;
  }

  // ---------- water ----------
  const wcv = document.createElement('canvas'); wcv.width = wcv.height = 256;
  {
    const g = wcv.getContext('2d');
    g.fillStyle = '#3f7f98'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 160; i++) {
      const x = hash(i) * 256, y = hash(i + 500) * 256, l = 10 + hash(i + 900) * 30;
      g.strokeStyle = `rgba(${hash(i + 7) > 0.5 ? '210,235,245' : '30,80,105'},${0.10 + hash(i + 3) * 0.14})`;
      g.lineWidth = 1 + hash(i + 11) * 1.5;
      for (const dx of [-256, 0, 256]) { g.beginPath(); g.moveTo(x + dx, y); g.lineTo(x + dx + l, y + (hash(i + 2) - 0.5) * 4); g.stroke(); }
    }
  }
  const wtex = new THREE.CanvasTexture(wcv);
  wtex.wrapS = wtex.wrapT = THREE.RepeatWrapping; wtex.colorSpace = THREE.SRGBColorSpace; wtex.anisotropy = 4;
  const waterMat = new THREE.MeshStandardMaterial({
    map: wtex, color: '#ffffff', emissive: '#1d4a60', roughness: 0.35, metalness: 0.0, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const wpos = [], wuv = [];
  const wTri = (a, b, c, y) => {
    for (const p of [a, c, b]) { wpos.push(p.x, y, -p.y); wuv.push(p.x / 22, -p.y / 22); }
  };
  function waterPoly(outer, holes, y) {
    const clean = r => { const o = r.map(([x, z]) => new THREE.Vector2(x, -z)); if (o.length > 1 && o[0].equals(o[o.length - 1])) o.pop(); return o; };
    const o = clean(outer); if (o.length < 3) return;
    const h = (holes || []).map(clean).filter(r => r.length >= 3);
    const all = o.concat(...h);
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(o, h)) wTri(all[i], all[j], all[k], y);
  }
  for (const a of waterAreas) waterPoly(a.outer, a.holes, 0.03);
  // waterway polylines as ribbons (rivers/canals wide, streams thin)
  for (const r of canalsRivers) {
    const w = Math.max(r.width || 2, 1.5);
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [x0, z0] = r.pts[i], [x1, z1] = r.pts[i + 1];
      const L = Math.hypot(x1 - x0, z1 - z0); if (L < 1e-3) continue;
      const nx = -(z1 - z0) / L * w / 2, nz = (x1 - x0) / L * w / 2;
      const V = (x, z) => ({ x, y: -z });
      wTri(V(x0 + nx, z0 + nz), V(x1 + nx, z1 + nz), V(x0 - nx, z0 - nz), 0.025);
      wTri(V(x0 - nx, z0 - nz), V(x1 + nx, z1 + nz), V(x1 - nx, z1 - nz), 0.025);
    }
  }
  if (wpos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(wuv, 2));
    const n = []; for (let i = 0; i < wpos.length / 3; i++) n.push(0, 1, 0);
    g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    const m = new THREE.Mesh(g, waterMat);
    m.receiveShadow = true; m.renderOrder = 1; m.frustumCulled = false; m.name = 'ground-water';
    scene.add(m);
    onUpdate((dt, t) => {
      wtex.offset.set(t * 0.012, t * 0.007);
      waterMat.emissiveIntensity = 0.9 + Math.sin(t * 0.6) * 0.15;
    });
  }

  // pale shore band along water edges (under the water surface, outside half visible)
  {
    const SH = C('#cdc3a2');
    for (const a of waterAreas) {
      const r = a.outer; if (r.length < 4) continue;
      const pts = r.filter(([x, z]) => x > B.minX - 80 && x < B.maxX + 80 && z > B.minZ - 80 && z < B.maxZ + 80);
      if (pts.length < 4) continue;
      const segs = [r[0]];
      for (const p of r) { const q = segs[segs.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= 3) segs.push(p); }
      for (let i = 0; i < segs.length - 1; i++) {
        const [x0, z0] = segs[i], [x1, z1] = segs[i + 1];
        if (x0 < B.minX - 80 || x0 > B.maxX + 80 || z0 < B.minZ - 80 || z0 > B.maxZ + 80) continue;
        ribbonFlat('area', x0, z0, x1, z1, 4.5, 0.027, SH);
      }
    }
  }

  // ---------- water colliders ----------
  // Bank walls (thin quads along simplified outer rings), skipped near bridges so they stay walkable.
  const bridgeSegs = [];
  for (const r of bridges) for (let i = 0; i < r.pts.length - 1; i++) bridgeSegs.push([r.pts[i], r.pts[i + 1], (r.width || 4) / 2 + 4]);
  function nearBridge(x, z) {
    for (const [[ax, az], [bx, bz], d] of bridgeSegs) {
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
      if (Math.hypot(x - (ax + dx * t), z - (az + dz * t)) < d) return true;
    }
    return false;
  }
  const M = 60;
  const inB = (x, z) => x > B.minX - M && x < B.maxX + M && z > B.minZ - M && z < B.maxZ + M;
  for (const a of waterAreas) {
    const r = a.outer.slice(); if (r.length < 4) continue;
    // simplify: keep points >= 5 m apart
    const s = [r[0]];
    for (const p of r) { const q = s[s.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= 5) s.push(p); }
    if (s.length < 3) continue;
    const t = 1.2;
    for (let i = 0; i < s.length; i++) {
      const [x0, z0] = s[i], [x1, z1] = s[(i + 1) % s.length];
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      if (!inB(mx, mz)) continue;
      if (nearBridge(x0, z0) || nearBridge(x1, z1) || nearBridge(mx, mz)) continue;
      const L = Math.hypot(x1 - x0, z1 - z0); if (L < 1e-3) continue;
      const nx = -(z1 - z0) / L * t, nz = (x1 - x0) / L * t;
      colliders.addPolygon([[x0 + nx, z0 + nz], [x1 + nx, z1 + nz], [x1 - nx, z1 - nz], [x0 - nx, z0 - nz]], -5, 5);
    }
  }
}
