// A3: terrain-following ground, areas, water, roads, paths, rail. One merged mesh per material.
// Round 3: terrain mesh from ctx.terrain.heightAt; every decal is draped (subdivided to <= 4 m) with small y offsets.
import { LOCK_AREA } from './locks.js';
export const claims = [];

const CELL_FINE = 4;
let waterPieces = []; // [{ring, y}] filled in prepare(), consumed in build()

// ---------- geometry helpers (module level) ----------
function clipRect(ring, x0, z0, x1, z1) {
  const passes = [
    [p => p[0] >= x0, (a, b) => { const t = (x0 - a[0]) / (b[0] - a[0]); return [x0, a[1] + t * (b[1] - a[1])]; }],
    [p => p[0] <= x1, (a, b) => { const t = (x1 - a[0]) / (b[0] - a[0]); return [x1, a[1] + t * (b[1] - a[1])]; }],
    [p => p[1] >= z0, (a, b) => { const t = (z0 - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), z0]; }],
    [p => p[1] <= z1, (a, b) => { const t = (z1 - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), z1]; }],
  ];
  let out = ring;
  for (const [ins, cut] of passes) {
    const inp = out; out = [];
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i], b = inp[(i + 1) % inp.length], ia = ins(a), ib = ins(b);
      if (ia) out.push(a);
      if (ia !== ib) out.push(cut(a, b));
    }
    if (out.length < 3) return [];
  }
  return out;
}
function ringBBox(r) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, z] of r) { a = Math.min(a, x); b = Math.min(b, z); c = Math.max(c, x); d = Math.max(d, z); } return [a, b, c, d]; }

// Scanline over terrain grid nodes inside (even-odd) the given rings: cb(i, j, x, z)
function rasterNodes(T, rings, cb) {
  const { x0, z0, x1, z1 } = T.bounds, cell = T.cell;
  const nx = Math.round((x1 - x0) / cell) + 1, nz = Math.round((z1 - z0) / cell) + 1;
  let mnz = 1e9, mxz = -1e9;
  for (const r of rings) for (const p of r) { mnz = Math.min(mnz, p[1]); mxz = Math.max(mxz, p[1]); }
  const i0 = Math.max(0, Math.ceil((mnz - z0) / cell)), i1 = Math.min(nz - 1, Math.floor((mxz - z0) / cell));
  for (let i = i0; i <= i1; i++) {
    const z = z0 + i * cell, xs = [];
    for (const r of rings) {
      for (let k = 0, n = r.length; k < n; k++) {
        const [ax, az] = r[k], [bx, bz] = r[(k + 1) % n];
        if ((az > z) !== (bz > z)) xs.push(ax + (z - az) * (bx - ax) / (bz - az));
      }
    }
    xs.sort((a, b) => a - b);
    for (let p = 0; p + 1 < xs.length; p += 2) {
      const j0 = Math.max(0, Math.ceil((xs[p] - x0) / cell)), j1 = Math.min(nx - 1, Math.floor((xs[p + 1] - x0) / cell));
      for (let j = j0; j <= j1; j++) cb(i, j, x0 + j * cell, z);
    }
  }
}
const pct = (arr, q) => { const s = arr.slice().sort((a, b) => a - b); return s[Math.floor(q * (s.length - 1))]; };

// ---------- prepare: flatten water to sensible levels ----------
export function prepare(ctx) {
  const T = ctx.terrain, data = ctx.data;
  waterPieces = [];
  const tb = T.bounds;
  for (const a of data.areas) {
    if (a.kind !== 'water' || a.outer.length < 3 || a.id === LOCK_AREA) continue; // Hartwells chambers: locks.js
    const [mnx, mnz, mxx, mxz] = ringBBox(a.outer);
    if (mxx < tb.x0 || mnx > tb.x1 || mxz < tb.z0 || mnz > tb.z1) continue;
    const all = [];
    rasterNodes(T, [a.outer], (i, j, x, z) => all.push(T.heightAt(x, z)));
    if (all.length < 2) continue;
    const base = pct(all, 0.15);
    // sloped polygons (canal above/below locks) get stepped in short chunks, flat ones in long chunks
    const spread = pct(all, 0.9) - pct(all, 0.1);
    const CH = spread > 1.5 ? 40 : 160;
    for (let cx = Math.floor(Math.max(mnx, tb.x0) / CH); cx <= Math.floor(Math.min(mxx, tb.x1) / CH); cx++) {
      for (let cz = Math.floor(Math.max(mnz, tb.z0) / CH); cz <= Math.floor(Math.min(mxz, tb.z1) / CH); cz++) {
        const piece = clipRect(a.outer, cx * CH, cz * CH, (cx + 1) * CH, (cz + 1) * CH);
        if (piece.length < 3) continue;
        const hs = [];
        rasterNodes(T, [piece], (i, j, x, z) => hs.push(T.heightAt(x, z)));
        const y = hs.length >= 4 ? pct(hs, 0.15) : base;
        if (hs.length) T.flatten(piece, y);
        waterPieces.push({ ring: piece, y });
      }
    }
  }
  // small sports pitches: level them if they are nearly flat already
  for (const a of data.areas) {
    if (a.kind !== 'pitch' || a.outer.length < 3) continue;
    const hs = [];
    rasterNodes(T, [a.outer], (i, j, x, z) => hs.push(T.heightAt(x, z)));
    if (hs.length >= 6 && pct(hs, 1) - pct(hs, 0) < 1.5) T.flatten(a.outer, pct(hs, 0.5));
  }
}

export function build(ctx) {
  const { THREE, scene, data, colliders, onUpdate } = ctx;
  const T = ctx.terrain, B = data.bounds;
  const H = (x, z) => T.heightAt(x, z);
  const tb = T.bounds, cell = T.cell;
  const nx = Math.round((tb.x1 - tb.x0) / cell) + 1, nz = Math.round((tb.z1 - tb.z0) / cell) + 1;

  // ---------- helpers ----------
  const bufs = new Map(); // key -> {pos, nor, col}
  const mats = {};
  function buf(key) { if (!bufs.has(key)) bufs.set(key, { pos: [], nor: [], col: [] }); return bufs.get(key); }
  const tmpC = new THREE.Color();
  function hash(n) { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); }
  function nrm(x, z) {
    const e = cell, hx = (H(x + e, z) - H(x - e, z)) / (2 * e), hz = (H(x, z + e) - H(x, z - e)) / (2 * e);
    const l = Math.hypot(hx, 1, hz); return [-hx / l, 1 / l, -hz / l];
  }
  function vtx(b, x, z, off, c) {
    b.pos.push(x, H(x, z) + off, z);
    const n = nrm(x, z); b.nor.push(n[0], n[1], n[2]);
    b.col.push(c.r, c.g, c.b);
  }
  // one triangle draped on the terrain (vertices at terrain + off), wound to face up
  function tri(b, ax, az, bx, bz, cx, cz, off, c) {
    if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) < 0) { [bx, cx] = [cx, bx]; [bz, cz] = [cz, bz]; }
    vtx(b, ax, az, off, c); vtx(b, bx, bz, off, c); vtx(b, cx, cz, off, c);
  }
  // recursively bisect longest edge until all edges <= maxE
  // tol (round 6, lidar terrain): also bisect while the terrain under the triangle departs from its plane by > tol
  // (edge midpoints + centroid), down to ~1 m edges, so big fills don't bridge over dips such as underpass cuts.
  const flatErr = (ax, az, bx, bz, cx, cz) => {
    const ha = H(ax, az), hb = H(bx, bz), hc = H(cx, cz);
    return Math.max(Math.abs(H((ax + bx) / 2, (az + bz) / 2) - (ha + hb) / 2), Math.abs(H((bx + cx) / 2, (bz + cz) / 2) - (hb + hc) / 2),
      Math.abs(H((cx + ax) / 2, (cz + az) / 2) - (hc + ha) / 2), Math.abs(H((ax + bx + cx) / 3, (az + bz + cz) / 3) - (ha + hb + hc) / 3));
  };
  function drapeTri(b, ax, az, bx, bz, cx, cz, off, c, maxE = 4.2, tol = 0) {
    const st = [ax, az, bx, bz, cx, cz];
    while (st.length) {
      const cz_ = st.pop(), cx_ = st.pop(), bz_ = st.pop(), bx_ = st.pop(), az_ = st.pop(), ax_ = st.pop();
      const lab = Math.hypot(bx_ - ax_, bz_ - az_), lbc = Math.hypot(cx_ - bx_, cz_ - bz_), lca = Math.hypot(ax_ - cx_, az_ - cz_);
      const m = Math.max(lab, lbc, lca);
      if (m <= maxE && (!tol || m < 1.1 || flatErr(ax_, az_, bx_, bz_, cx_, cz_) <= tol)) { tri(b, ax_, az_, bx_, bz_, cx_, cz_, off, c); continue; }
      if (m === lab) { const mx = (ax_ + bx_) / 2, mz = (az_ + bz_) / 2; st.push(ax_, az_, mx, mz, cx_, cz_, mx, mz, bx_, bz_, cx_, cz_); }
      else if (m === lbc) { const mx = (bx_ + cx_) / 2, mz = (bz_ + cz_) / 2; st.push(bx_, bz_, mx, mz, ax_, az_, mx, mz, cx_, cz_, ax_, az_); }
      else { const mx = (cx_ + ax_) / 2, mz = (cz_ + az_) / 2; st.push(cx_, cz_, mx, mz, bx_, bz_, mx, mz, ax_, az_, bx_, bz_); }
    }
  }
  const cleanRing = r => { const o = r.map(([x, z]) => new THREE.Vector2(x, -z)); if (o.length > 1 && o[0].equals(o[o.length - 1])) o.pop(); return o; };
  // Polygon (with holes) draped on terrain at +off.
  function fillPoly(key, outer, holes, off, color, maxE = 8, tol = 0.12) {
    const o = cleanRing(outer);
    if (o.length < 3) return;
    const h = (holes || []).map(cleanRing).filter(r => r.length >= 3);
    const all = o.concat(...h), b = buf(key);
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(o, h)) {
      const p = all[i], q = all[j], r = all[k];
      drapeTri(b, p.x, -p.y, q.x, -q.y, r.x, -r.y, off, color, maxE, tol);
    }
  }
  // A11's underpass decks carry the crossing rail/road: skip decals within S/2 of X along f
  const plans = (ctx.structures && ctx.structures.plans) || [];
  const cutKeys = new Set(['road', 'path', 'mark', 'rail', 'area']); // 'area' strips = rail ballast + shore band (fills are not strips)
  function cut(key, x, z) {
    if (!plans.length || !cutKeys.has(key)) return false;
    for (const p of plans) {
      const dx = x - p.X[0], dz = z - p.X[1];
      if (Math.abs(dx * p.f[0] + dz * p.f[1]) < p.S / 2 && Math.abs(dx * p.f[1] - dz * p.f[0]) < (p.fw || 3) / 2 + 2.5) return true;
    }
    return false;
  }
  // Straight strip from (x0,z0) to (x1,z1), width w, subdivided to <= 4 m along and across.
  function strip(key, x0, z0, x1, z1, w, off, color) {
    const L = Math.hypot(x1 - x0, z1 - z0); if (L < 1e-3) return;
    const b = buf(key), ux = (x1 - x0) / L, uz = (z1 - z0) / L, nx_ = -uz, nz_ = ux;
    const na = Math.max(1, Math.ceil(L / 4)), nc = Math.max(1, Math.ceil(w / 6));
    for (let a = 0; a < na; a++) {
      const t0 = a / na * L, t1 = (a + 1) / na * L;
      if (cut(key, x0 + ux * (t0 + t1) / 2, z0 + uz * (t0 + t1) / 2)) continue;
      for (let c = 0; c < nc; c++) {
        const s0 = -w / 2 + c / nc * w, s1 = -w / 2 + (c + 1) / nc * w;
        const P = (t, s) => [x0 + ux * t + nx_ * s, z0 + uz * t + nz_ * s];
        const p00 = P(t0, s0), p01 = P(t0, s1), p10 = P(t1, s0), p11 = P(t1, s1);
        tri(b, p00[0], p00[1], p01[0], p01[1], p10[0], p10[1], off, color);
        tri(b, p10[0], p10[1], p01[0], p01[1], p11[0], p11[1], off, color);
      }
    }
  }
  // Continuous ribbon: ONE strip per way with shared vertices at every joint.
  // sections(): cross-sections along the polyline. Each has a centre (x,z) and a unit-width offset vector (ox,oz) so the
  // left edge at distance d is P + o*d. Gentle bends are mitred (offset along the bisector, scaled 1/cos(half-angle),
  // so <= 1.155 below 60 deg); sharper turns get two sections at the joint (one per segment normal) plus a bevel triangle.
  // Long segments are subdivided every <= step m so each vertex is draped on the terrain.
  function sections(pts, step) {
    const P = [pts[0]];
    for (let i = 1; i < pts.length; i++) if (Math.hypot(pts[i][0] - P[P.length - 1][0], pts[i][1] - P[P.length - 1][1]) > 0.05) P.push(pts[i]);
    const secs = [], bevels = [];
    if (P.length < 2) return { secs, bevels };
    const U = [], N = [];
    for (let i = 0; i < P.length - 1; i++) {
      const dx = P[i + 1][0] - P[i][0], dz = P[i + 1][1] - P[i][1], L = Math.hypot(dx, dz);
      U.push([dx / L, dz / L, L]); N.push([-dz / L, dx / L]);
    }
    const sec = (x, z, ox, oz, link) => { secs.push({ x, z, ox, oz, link }); return secs.length - 1; };
    for (let i = 0; i < P.length - 1; i++) {
      const [ux, uz, L] = U[i], [nx_, nz_] = N[i];
      // start of segment i
      if (i === 0) sec(P[0][0], P[0][1], nx_, nz_, false);
      else {
        const [px, pz] = U[i - 1], [mx, mz] = N[i - 1];
        const cs = px * ux + pz * uz;
        if (cs < 0.5) { // turn > 60 deg: bevel
          const a = sec(P[i][0], P[i][1], mx, mz, true), b = sec(P[i][0], P[i][1], nx_, nz_, false);
          bevels.push([a, b, px * uz - pz * ux]); // sign: >0 turns toward +normal, so the outer side is the right (-o) one
        } else {
          let sx = mx + nx_, sz = mz + nz_; const sl = Math.hypot(sx, sz) || 1; sx /= sl; sz /= sl;
          const k = 1 / Math.max(0.866, sx * nx_ + sz * nz_);
          sec(P[i][0], P[i][1], sx * k, sz * k, true);
        }
      }
      const m = Math.ceil(L / step);
      for (let j = 1; j < m; j++) sec(P[i][0] + ux * L * j / m, P[i][1] + uz * L * j / m, nx_, nz_, true);
    }
    const e = P.length - 1, [nx_, nz_] = N[e - 1];
    sec(P[e][0], P[e][1], nx_, nz_, true);
    return { secs, bevels };
  }
  function ribbon(key, pts, w, off, color, capStart = true, capEnd = true) {
    const b = buf(key), hw = w / 2, nc = Math.max(1, Math.ceil(w / 6));
    const { secs, bevels } = sections(pts, 4);
    if (secs.length < 2) return;
    const at = (s, f) => [s.x + s.ox * hw * f, s.z + s.oz * hw * f];
    for (let i = 1; i < secs.length; i++) {
      if (!secs[i].link) continue;
      const s0 = secs[i - 1], s1 = secs[i];
      if (cut(key, (s0.x + s1.x) / 2, (s0.z + s1.z) / 2)) continue;
      for (let c = 0; c < nc; c++) {
        const f0 = -1 + 2 * c / nc, f1 = -1 + 2 * (c + 1) / nc;
        const p00 = at(s0, f0), p01 = at(s0, f1), p10 = at(s1, f0), p11 = at(s1, f1);
        tri(b, p00[0], p00[1], p01[0], p01[1], p10[0], p10[1], off, color);
        tri(b, p10[0], p10[1], p01[0], p01[1], p11[0], p11[1], off, color);
      }
    }
    for (const [ia, ib, sg] of bevels) {
      const A = secs[ia], B = secs[ib]; if (cut(key, A.x, A.z)) continue;
      const f = sg > 0 ? -1 : 1, pa = at(A, f), pb = at(B, f);
      tri(b, A.x, A.z, pa[0], pa[1], pb[0], pb[1], off, color);
    }
    // round caps (fan on the end section's edge vertices)
    const n = hw > 4 ? 8 : 4;
    const cap = (s, dir) => {
      if (cut(key, s.x, s.z)) return;
      const nlen = Math.hypot(s.ox, s.oz) || 1, nx_ = s.ox / nlen, nz_ = s.oz / nlen, tx = nz_ * dir, tz = -nx_ * dir;
      let px = s.x + nx_ * hw, pz = s.z + nz_ * hw;
      for (let k = 1; k <= n; k++) {
        const a = k / n * Math.PI, qx = s.x + (nx_ * Math.cos(a) + tx * Math.sin(a)) * hw, qz = s.z + (nz_ * Math.cos(a) + tz * Math.sin(a)) * hw;
        tri(b, s.x, s.z, px, pz, qx, qz, off, color); px = qx; pz = qz;
      }
    };
    if (capStart) cap(secs[0], -1);
    if (capEnd) { cap(secs[secs.length - 1], 1); }
  }
  function dashed(key, pts, w, off, color, dash = 3, gap = 6) {
    let carry = 0, on = true;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
      const L = Math.hypot(x1 - x0, z1 - z0); if (L < 1e-3) continue;
      const ux = (x1 - x0) / L, uz = (z1 - z0) / L;
      let t = 0;
      while (t < L) {
        const seg = on ? dash : gap;
        const e = Math.min(L, t + (seg - carry));
        if (on) strip(key, x0 + ux * t, z0 + uz * t, x0 + ux * e, z0 + uz * e, w, off, color);
        carry += e - t; t = e;
        if (carry >= seg - 1e-6) { carry = 0; on = !on; }
      }
    }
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
  float lo = vn(q*0.012)*0.4 + vn(q*0.045)*0.25 + vn(q*0.16)*0.2 + 0.2;
  float sp = vn(q*2.3)*0.6 + vn(q*7.0)*0.4;
  float stripe = smoothstep(0.35,0.65, sin(q.x*0.9 + q.y*0.35 + lo*6.0)*0.5+0.5);
  vec3 warm = vec3(1.12,1.0,0.78), cool = vec3(0.82,0.95,0.85);
  vec3 tint = mix(cool, warm, smoothstep(0.25,0.75,lo));
  float g = diffuseColor.g - diffuseColor.b;
  float isGrass = smoothstep(0.02, 0.08, g);
  float v = (0.8 + 0.35*lo) * (0.92 + 0.16*sp) * (0.985 + 0.03*stripe);
  vec3 gcol = diffuseColor.rgb * tint * v;
  vec2 lc = floor(q*2.2); float lr = h21(lc*1.7+3.1);
  if (lr < 0.025) { vec2 lf = fract(q*2.2) - 0.5; if (dot(lf,lf) < 0.05) gcol = mix(vec3(0.75,0.38,0.08), vec3(0.78,0.62,0.12), h21(lc+9.0)) * (0.8+0.4*h21(lc+4.0)); }
  diffuseColor.rgb = mix(diffuseColor.rgb, gcol, isGrass);
}`);
  };
  mat('ground', 0); mat('area', 1);
  mats.ground.onBeforeCompile = noiseHook; mats.area.onBeforeCompile = noiseHook;
  mat('road', 3, { emissive: '#222222' }); mat('path', 4, { emissive: '#242322' }); mat('mark', 5, { emissive: '#222222' }); mat('rail', 6, { emissive: '#222222' });

  const C = s => new THREE.Color(s);
  const BASE = C('#6f8f3e'), GRASS = C('#76963f'), WOOD = C('#566b32'), ASPH = C('#68696b'), ASPH2 = C('#7e7f7e');
  const CONC = C('#cdb9a2'), CYCLE = C('#a9a398');

  // ---------- terrain mesh ----------
  // node colours: base lawn, grass/wood polygons painted per node (crisp polygons would need 4 m tessellation anyway)
  const nodeCol = new Float32Array(nx * nz * 3);
  for (let k = 0; k < nx * nz; k++) { nodeCol[3 * k] = BASE.r; nodeCol[3 * k + 1] = BASE.g; nodeCol[3 * k + 2] = BASE.b; }
  const kindY = { grass: 0.07, wood: 0.07, parking: 0.09, pitch: 0.08, pool: 0.09, wetland: 0.07, construction: 0.08, railway: 0.08 };
  const kindCol = {
    grass: GRASS, wood: WOOD, parking: ASPH2, pitch: C('#5e9a3c'), pool: C('#4aa6c8'),
    wetland: C('#5f7a45'), construction: C('#6f9444'), railway: C('#8a857a'),
  };
  {
    const paint = kind => data.areas.forEach((a, i) => {
      if (a.kind !== kind) return;
      const [mnx, mnz, mxx, mxz] = ringBBox(a.outer);
      if (mxx < tb.x0 || mnx > tb.x1 || mxz < tb.z0 || mnz > tb.z1) return;
      tmpC.copy(kindCol[kind]).multiplyScalar(0.94 + hash(i + 1) * 0.12);
      rasterNodes(T, [a.outer, ...(a.holes || [])], (ii, jj) => { const k = 3 * (ii * nx + jj); nodeCol[k] = tmpC.r; nodeCol[k + 1] = tmpC.g; nodeCol[k + 2] = tmpC.b; });
    });
    paint('grass'); paint('wood');
  }
  {
    const pos = [], nor = [], col = [], idx = [];
    // perimeter min height -> far ground plane level
    let farY = 1e9;
    for (let j = 0; j < nx; j++) farY = Math.min(farY, H(tb.x0 + j * cell, tb.z0), H(tb.x0 + j * cell, tb.z1));
    for (let i = 0; i < nz; i++) farY = Math.min(farY, H(tb.x0, tb.z0 + i * cell), H(tb.x1, tb.z0 + i * cell));
    farY -= 0.3;
    const axis = (a, b, s) => { const o = []; for (let v = a; v < b; v += s) o.push(v); o.push(b); return o; };
    function region(js, is) {
      const base = pos.length / 3, W = js.length;
      for (const i of is) for (const j of js) {
        const x = tb.x0 + j * cell, z = tb.z0 + i * cell;
        pos.push(x, H(x, z), z); const n = nrm(x, z); nor.push(n[0], n[1], n[2]);
        const k = 3 * (i * nx + j); col.push(nodeCol[k], nodeCol[k + 1], nodeCol[k + 2]);
      }
      const y = (a, b) => pos[(base + b * W + a) * 3 + 1];
      for (let b = 0; b + 1 < is.length; b++) for (let a = 0; a + 1 < W; a++) {
        const p00 = base + b * W + a, p10 = p00 + 1, p01 = p00 + W, p11 = p01 + 1;
        if (Math.abs(y(a, b) - y(a + 1, b + 1)) <= Math.abs(y(a + 1, b) - y(a, b + 1))) idx.push(p00, p01, p11, p00, p11, p10);
        else idx.push(p00, p01, p10, p10, p01, p11);
      }
      const top = [], bot = [], left = [], right = [];
      for (let a = 0; a < W; a++) { top.push(base + a); bot.push(base + (is.length - 1) * W + a); }
      for (let b = 0; b < is.length; b++) { left.push(base + b * W); right.push(base + b * W + W - 1); }
      skirt(top); skirt(bot); skirt(left); skirt(right);
    }
    // skirts hide cracks between resolutions
    function skirt(list) {
      const s0 = pos.length / 3;
      for (const v of list) {
        const px = pos[v * 3], py = pos[v * 3 + 1], pz = pos[v * 3 + 2];
        const perim = px <= tb.x0 + 0.01 || px >= tb.x1 - 0.01 || pz <= tb.z0 + 0.01 || pz >= tb.z1 - 0.01;
        pos.push(px, perim ? Math.min(py - 3, farY - 0.2) : py - 3, pz); nor.push(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]); col.push(col[v * 3], col[v * 3 + 1], col[v * 3 + 2]);
      }
      for (let q = 0; q + 1 < list.length; q++) idx.push(list[q], s0 + q, list[q + 1], list[q + 1], s0 + q, s0 + q + 1);
    }
    // Core: 2-node (2*cell) blocks; blocks the terrain marked fine (T.fineMask, see terrain.finalize) get full resolution.
    function adaptive(j0, j1, i0, i1) {
      const W = j1 - j0 + 1, vid = new Int32Array(W * (i1 - i0 + 1)).fill(-1), { fine, ncx } = T.fineMask;
      const V = (i, j) => {
        const k = (i - i0) * W + (j - j0);
        if (vid[k] < 0) {
          vid[k] = pos.length / 3;
          const x = tb.x0 + j * cell, z = tb.z0 + i * cell;
          pos.push(x, H(x, z), z); const n = nrm(x, z); nor.push(n[0], n[1], n[2]);
          const c3 = 3 * (i * nx + j); col.push(nodeCol[c3], nodeCol[c3 + 1], nodeCol[c3 + 2]);
        }
        return vid[k];
      };
      const quad = (i, j, s) => {
        const p00 = V(i, j), p10 = V(i, j + s), p01 = V(i + s, j), p11 = V(i + s, j + s), y = (p) => pos[p * 3 + 1];
        if (Math.abs(y(p00) - y(p11)) <= Math.abs(y(p10) - y(p01))) idx.push(p00, p01, p11, p00, p11, p10);
        else idx.push(p00, p01, p10, p10, p01, p11);
      };
      for (let i = i0; i < i1; i += 2) for (let j = j0; j < j1; j += 2) {
        if (fine[(i >> 1) * ncx + (j >> 1)]) { quad(i, j, 1); quad(i, j + 1, 1); quad(i + 1, j, 1); quad(i + 1, j + 1, 1); }
        else quad(i, j, 2);
      }
      const top = [], bot = [], left = [], right = [];
      for (let j = j0; j <= j1; j += 2) { top.push(V(i0, j)); bot.push(V(i1, j)); }
      for (let i = i0; i <= i1; i += 2) { left.push(V(i, j0)); right.push(V(i, j1)); }
      skirt(top); skirt(bot); skirt(left); skirt(right);
    }
    // Core (campus): adaptive 4 m / 2 m (lidar detail), 8 m for the rest of the data bounds, 16 m beyond. Aligned to 8 nodes.
    const al = (v, f) => f ? Math.floor(v / 8) * 8 : Math.ceil(v / 8) * 8;
    const ix = x => (x - tb.x0) / cell, iz = z => (z - tb.z0) / cell;
    const cl = (v, m) => Math.max(0, Math.min(m, v));
    const jc0 = cl(al(ix(-500), 1), nx - 1), jc1 = cl(al(ix(350), 0), nx - 1), ic0 = cl(al(iz(-460), 1), nz - 1), ic1 = cl(al(iz(750), 0), nz - 1);
    const jm0 = cl(Math.min(jc0, al(ix(B.minX - 40), 1)), nx - 1), jm1 = cl(Math.max(jc1, al(ix(B.maxX + 40), 0)), nx - 1);
    const im0 = cl(Math.min(ic0, al(iz(B.minZ - 40), 1)), nz - 1), im1 = cl(Math.max(ic1, al(iz(B.maxZ + 40), 0)), nz - 1);
    const ring = (j0, j1, i0, i1, jj0, jj1, ii0, ii1, s) => { // rect [j0,j1]x[i0,i1] minus inner [jj0,jj1]x[ii0,ii1]
      if (ii0 > i0) region(axis(j0, j1, s), axis(i0, ii0, s));
      if (ii1 < i1) region(axis(j0, j1, s), axis(ii1, i1, s));
      if (jj0 > j0) region(axis(j0, jj0, s), axis(ii0, ii1, s));
      if (jj1 < j1) region(axis(jj1, j1, s), axis(ii0, ii1, s));
    };
    adaptive(jc0, jc1, ic0, ic1);
    ring(jm0, jm1, im0, im1, jc0, jc1, ic0, ic1, 4);
    ring(0, nx - 1, 0, nz - 1, jm0, jm1, im0, im1, 8);
    // far plane beyond the terrain bounds
    {
      const R = 6000, cx = (tb.x0 + tb.x1) / 2, cz = (tb.z0 + tb.z1) / 2, s0 = pos.length / 3;
      for (const [x, z] of [[cx - R, cz - R], [cx + R, cz - R], [cx - R, cz + R], [cx + R, cz + R]]) { pos.push(x, farY - 0.25, z); nor.push(0, 1, 0); col.push(BASE.r, BASE.g, BASE.b); }
      idx.push(s0, s0 + 2, s0 + 1, s0 + 1, s0 + 2, s0 + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, mats.ground);
    m.receiveShadow = true; m.renderOrder = 0; m.frustumCulled = false; m.name = 'ground-terrain';
    scene.add(m); 
  }

  // ---------- areas ----------
  const waterAreas = [], platforms = [];
  data.areas.forEach((a, i) => {
    if (a.kind === 'water') { if (a.id !== LOCK_AREA) waterAreas.push(a); return; }
    if (a.kind === 'platform') { platforms.push(a); return; }
    if (a.kind === 'grass' || a.kind === 'wood') return; // painted into the terrain vertex colours
    const c = kindCol[a.kind]; if (!c) return;
    fillPoly('area', a.outer, a.holes, kindY[a.kind] ?? 0.08, c);
    if (a.kind === 'pitch') pitchLines(a);
    if (a.kind === 'parking') parkingLines(a);
  });

  function bbox(r) { return ringBBox(r); }
  function pitchLines(a) {
    if (a.outer.length > 40) return;
    const W = C('#f2f2ea'), r = a.outer;
    const [x0, z0, x1, z1] = bbox(r);
    if ((x1 - x0) * (z1 - z0) > 20000) return;
    ribbon('mark', [...r, r[0]].map(([x, z]) => [x * 0.97 + (x0 + x1) / 2 * 0.03, z * 0.97 + (z0 + z1) / 2 * 0.03]), 0.18, 0.15, W);
  }
  function parkingLines(a) {
    const [x0, z0, x1, z1] = bbox(a.outer);
    if ((x1 - x0) * (z1 - z0) > 40000 || (x1 - x0) < 8 || (z1 - z0) < 8) return;
    const L = C('#f0f0ea');
    const inside = (px, pz) => { let c = false, r = a.outer; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > pz) !== (zj > pz) && px < (xj - xi) * (pz - zi) / (zj - zi) + xi) c = !c; } return c; };
    const along = (x1 - x0) > (z1 - z0);
    for (let t = (along ? x0 : z0) + 2.7; t < (along ? x1 : z1); t += 2.7) {
      for (let s = (along ? z0 : x0); s < (along ? z1 : x1); s += 5.5) {
        const e = s + 5.5, m = (s + e) / 2;
        const ok = along ? inside(t, m) && inside(t, s + 1) && inside(t, e - 1) : inside(m, t) && inside(s + 1, t) && inside(e - 1, t);
        if (!ok) continue;
        if (along) strip('mark', t, s + 0.5, t, e - 0.5, 0.1, 0.15, L); else strip('mark', s + 0.5, t, e - 0.5, t, 0.1, 0.15, L);
      }
    }
  }

  // ---------- roads & paths ----------
  const carKinds = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'living_street']);
  const pathKinds = new Set(['footway', 'path', 'pedestrian', 'cycleway', 'corridor', 'track']);
  // spatial grid of drawn vehicle-road segments (for kerb / sidewalk clipping)
  const GC = 24;
  function mkGrid() { return new Map(); }
  function gAdd(grid, seg) {
    const r = seg.hw + 1;
    for (let i = Math.floor((Math.min(seg.ax, seg.bx) - r) / GC); i <= Math.floor((Math.max(seg.ax, seg.bx) + r) / GC); i++)
      for (let j = Math.floor((Math.min(seg.az, seg.bz) - r) / GC); j <= Math.floor((Math.max(seg.az, seg.bz) + r) / GC); j++) {
        const k = i * 100003 + j; let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(seg);
      }
  }
  function gHit(grid, x, z, excl, margin) { // true if (x,z) is within seg.hw+margin of any seg not of road excl
    const a = grid.get(Math.floor(x / GC) * 100003 + Math.floor(z / GC)); if (!a) return false;
    for (const sg of a) {
      if (sg.id === excl) continue;
      const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - sg.ax) * dx + (z - sg.az) * dz) / L2));
      if (Math.hypot(x - sg.ax - dx * t, z - sg.az - dz * t) < sg.hw + margin) return true;
    }
    return false;
  }
  const isCar = r => r.pts && r.pts.length > 1 && !r.tunnel && !r.campusTunnel && !r.bridge && carKinds.has(r.kind);
  const gAll = mkGrid(), gMain = mkGrid(), gPath = mkGrid();
  for (const r of data.roads) {
    if (r.pts && r.pts.length > 1 && !r.tunnel && !r.campusTunnel && !r.bridge && pathKinds.has(r.kind)) {
      for (let i = 0; i < r.pts.length - 1; i++) gAdd(gPath, { id: r.id, ax: r.pts[i][0], az: r.pts[i][1], bx: r.pts[i + 1][0], bz: r.pts[i + 1][1], hw: 0.2 });
    }
  }
  // OSM widths are guesses: where a parallel sidewalk centreline lies inside the guessed carriageway, narrow the road so
  // the sidewalk sits beside the kerb (path half-width 1.4 + kerb 0.2).
  const hwEff = new Map();
  function effHW(r) {
    if (hwEff.has(r.id)) return hwEff.get(r.id);
    const hw0 = (r.width || 6) / 2, cands = [];
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 1) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L;
      for (let t = 1; t < L; t += 3) {
        const x = ax + ux * t, z = az + uz * t;
        let best = 1e9;
        for (let ci = -1; ci <= 1; ci++) for (let cj = -1; cj <= 1; cj++) {
          const a = gPath.get((Math.floor(x / GC) + ci) * 100003 + Math.floor(z / GC) + cj); if (!a) continue;
          for (const sg of a) {
            const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, l = Math.hypot(dx, dz) || 1;
            if (Math.abs((dx * ux + dz * uz) / l) < 0.92) continue;
            const q = Math.max(0, Math.min(1, ((x - sg.ax) * dx + (z - sg.az) * dz) / (l * l)));
            const d = Math.hypot(x - sg.ax - dx * q, z - sg.az - dz * q);
            if (d > 1.5 && d < hw0 + 1.4 && d < best) best = d;
          }
        }
        if (best < 1e8) cands.push(best - 1.6);
      }
    }
    let hw = hw0;
    if (cands.length >= 2) { cands.sort((a, b) => a - b); hw = Math.min(hw0, Math.max(2.8, cands[Math.floor(cands.length * 0.2)])); }
    hwEff.set(r.id, hw); return hw;
  }
  for (const r of data.roads) {
    if (isCar(r)) {
      const hw = effHW(r);
      for (let i = 0; i < r.pts.length - 1; i++) {
        const sg = { id: r.id, ax: r.pts[i][0], az: r.pts[i][1], bx: r.pts[i + 1][0], bz: r.pts[i + 1][1], hw };
        gAdd(gAll, sg); if (r.kind !== 'service') gAdd(gMain, sg);
      }
    }
  }
  // footway/path runs outside the main carriageways (crossings get zebra bars instead)
  function pathRuns(pts) {
    const runs = []; let cur = null;
    const flush = (capEnd) => { if (cur && cur.length > 1) runs.push({ pts: cur, capStart: cur.capStart, capEnd }); cur = null; };
    const inRoad = (x, z) => !/nokerb/.test(location.search) && gMain.size && gHit(gMain, x, z, -1, 0.1);
    let prevIn = inRoad(pts[0][0], pts[0][1]);
    if (!prevIn) { cur = [pts[0]]; cur.capStart = true; }
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 0.5));
      for (let k = 1; k <= n; k++) {
        const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, inn = inRoad(x, z);
        if (inn !== prevIn) {
          if (inn) { if (cur) cur.push([x, z]); flush(false); }
          else { cur = [[x, z]]; cur.capStart = false; }
          prevIn = inn;
        }
      }
      if (!prevIn && cur) cur.push(pts[i + 1]);
    }
    flush(true);
    return runs;
  }
  const bridges = [];
  const streams = [];
  data.roads.forEach((r, i) => {
    if (!r.pts || r.pts.length < 2) return;
    if (r.bridge) bridges.push(r);            // A11 builds decks; kept for bank-collider gaps
    if (r.tunnel || r.campusTunnel || r.bridge) return;
    if (r.kind.startsWith('waterway_')) { streams.push(r); return; }
    if (r.kind === 'steps') return;           // A11 builds stairs
    if (carKinds.has(r.kind)) {
      const w = effHW(r) * 2;
      ribbon('road', r.pts, w, 0.11 + (r.kind === 'service' ? 0 : 0.005), ASPH);
      if (w >= 5.6 && r.kind !== 'service') dashed('mark', r.pts, 0.15, 0.17, C('#d8c34a'), 3, 6);
    } else if (pathKinds.has(r.kind)) {
      const w = Math.max(r.width || 2.5, 2.8);
      for (const run of pathRuns(r.pts)) ribbon('path', run.pts, w, 0.14, r.kind === 'cycleway' ? CYCLE : CONC, run.capStart, run.capEnd);
    }
  });

  // ---------- zebra crossings ----------
  const crossPts = [...(data.points.crossing || []), ...(data.points.pedsignal || [])];
  {
    const WHITE = C('#f2f2ea');
    for (const [cx, cz] of crossPts) {
      let best = null, bd = 1e9;
      for (const r of data.roads) {
        if (!isCar(r) || r.kind === 'service') continue;
        const hw = effHW(r);
        for (let i = 0; i < r.pts.length - 1; i++) {
          const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((cx - ax) * dx + (cz - az) * dz) / L2));
          const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(cx - px, cz - pz) - hw;
          if (d < bd) { bd = d; const L = Math.sqrt(L2); best = { px, pz, ux: dx / L, uz: dz / L, hw }; }
        }
      }
      if (!best || bd > 2.5) continue;
      const nxv = -best.uz, nzv = best.ux;
      for (let s = -best.hw + 0.5; s <= best.hw - 0.4; s += 1.0) {
        const x = best.px + nxv * s, z = best.pz + nzv * s;
        strip('mark', x - best.ux * 1.4, z - best.uz * 1.4, x + best.ux * 1.4, z + best.uz * 1.4, 0.5, 0.17, WHITE);
      }
    }
  }

  let kerbTris = 0;
  // ---------- kerbs (one merged mesh) ----------
  if (!/nokerb/.test(location.search)) {
    const KH = 0.26, KW = 0.18, kb = { pos: [], nor: [] };
    const parking = data.areas.filter(a => a.kind === 'parking').map(a => ({ r: a.outer, bb: ringBBox(a.outer) }));
    const inParking = (x, z) => parking.some(({ r, bb }) => x > bb[0] && x < bb[2] && z > bb[1] && z < bb[3] && pointIn(x, z, r));
    function pointIn(x, z, r) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; }
    const nearCross = (x, z) => crossPts.some(([cx, cz]) => Math.abs(cx - x) < 3 && Math.abs(cz - z) < 3 && Math.hypot(cx - x, cz - z) < 3);
    const quad = (p0, p1, p2, p3, n) => { // p* = [x,y,z]; wound so the face normal agrees with n
      for (const t of [[p0, p1, p2], [p0, p2, p3]]) {
        const [a, b, c] = t;
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        const d = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
        const o = d < 0 ? [a, c, b] : [a, b, c];
        for (const q of o) { kb.pos.push(q[0], q[1], q[2]); kb.nor.push(n[0], n[1], n[2]); }
      }
    };
    for (const r of data.roads) {
      if (!isCar(r)) continue;
      const hw = effHW(r);
      if (r.pts[0][0] < B.minX - 40 || r.pts[0][0] > B.maxX + 40 || r.pts[0][1] < B.minZ - 40 || r.pts[0][1] > B.maxZ + 40) continue;
      // same mitred sections as the carriageway ribbon, so kerbs follow the strip edge with no gaps
      const { secs, bevels } = sections(r.pts, 6);
      const kt = (s, d, side, y) => { const x = s.x + s.ox * d * side, z = s.z + s.oz * d * side; return [x, H(x, z) + y, z]; };
      const keepAt = (x, z) => !(gHit(gAll, x, z, r.id, 0.3) || gHit(gPath, x, z, -1, 1.0) || nearCross(x, z) || (r.kind === 'service' && inParking(x, z)));
      for (const side of [-1, 1]) {
        for (let i = 1; i < secs.length; i++) {
          if (!secs[i].link) continue;
          const s0 = secs[i - 1], s1 = secs[i];
          const mx = (s0.x + s1.x) / 2 + (s0.ox + s1.ox) / 2 * side * (hw + KW / 2), mz = (s0.z + s1.z) / 2 + (s0.oz + s1.oz) / 2 * side * (hw + KW / 2);
          if (!keepAt(mx, mz)) continue;
          const i0 = kt(s0, hw, side, KH), o0 = kt(s0, hw + KW, side, KH), i1 = kt(s1, hw, side, KH), o1 = kt(s1, hw + KW, side, KH);
          const nl = Math.hypot(s0.ox + s1.ox, s0.oz + s1.oz) || 1, fn = [-(s0.ox + s1.ox) / nl * side, 0, -(s0.oz + s1.oz) / nl * side];
          quad(i0, i1, o1, o0, [0, 1, 0]);
          quad(kt(s0, hw, side, 0.09), kt(s1, hw, side, 0.09), i1, i0, fn);
        }
      }
      for (const [ia, ib, sg] of bevels) { // kerb bevel on the outer side of a sharp turn
        const side = sg > 0 ? -1 : 1, A = secs[ia], Bs = secs[ib];
        const mx = A.x + (A.ox + Bs.ox) / 2 * side * (hw + KW / 2), mz = A.z + (A.oz + Bs.oz) / 2 * side * (hw + KW / 2);
        if (!keepAt(mx, mz)) continue;
        quad(kt(A, hw, side, KH), kt(A, hw + KW, side, KH), kt(Bs, hw + KW, side, KH), kt(Bs, hw, side, KH), [0, 1, 0]);
      }
    }
    if (kb.pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(kb.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(kb.nor, 3));
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#c9c6bd', emissive: '#222222', roughness: 0.95, metalness: 0 }));
      m.receiveShadow = true; m.frustumCulled = false; m.name = 'ground-kerb';
      scene.add(m);
      kerbTris = kb.pos.length / 9;
    }
  }

  // ---------- rail (bridge/tunnel segments are A11's) ----------
  const BALLAST = C('#a39b8a'), STEEL = C('#4a4a4e'), TIE = C('#5a4a3a');
  for (const r of data.rail) {
    if (r.tunnel || r.bridge) continue;
    ribbon('area', r.pts, 4.2, 0.1, BALLAST);
    let acc = 0;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [x0, z0] = r.pts[i], [x1, z1] = r.pts[i + 1];
      const L = Math.hypot(x1 - x0, z1 - z0); if (L < 1e-3) continue;
      const ux = (x1 - x0) / L, uz = (z1 - z0) / L;
      for (let t = acc; t < L; t += 1.6) {
        const px = x0 + ux * t, pz = z0 + uz * t;
        strip('rail', px - ux * 0.15, pz - uz * 0.15, px + ux * 0.15, pz + uz * 0.15, 2.7, 0.16, TIE);
      }
      acc = ((acc - L) % 1.6 + 1.6) % 1.6;
    }
    for (const off of [-0.72, 0.72]) {
      const side = r.pts.map(([x, z], i) => {
        const j = Math.min(i + 1, r.pts.length - 1), k = Math.max(i - 1, 0);
        const dx = r.pts[j][0] - r.pts[k][0], dz = r.pts[j][1] - r.pts[k][1], L = Math.hypot(dx, dz) || 1;
        return [x - dz / L * off, z + dx / L * off];
      });
      ribbon('rail', side, 0.12, 0.2, STEEL);
    }
  }

  // ---------- small streams (draped); wide river/canal centrelines are covered by the water polygons ----------
  const STREAMC = C('#4d8aa0');
  for (const r of streams) if (r.kind === 'waterway_stream') ribbon('path', r.pts, Math.max(r.width || 2, 1.5), 0.12, STREAMC);

  // ---------- platforms (0.9 m above local ground) ----------
  const platGeos = [];
  for (const a of platforms) {
    const pts = a.outer.map(([x, z]) => new THREE.Vector2(x, -z));
    if (pts[0].equals(pts[pts.length - 1])) pts.pop();
    const lo = T.minUnder(a.outer), hi = T.maxUnder(a.outer), top = (lo + hi) / 2 + 0.9, base = lo - 0.6;
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: top - base, bevelEnabled: false });
    g.rotateX(-Math.PI / 2); g.translate(0, base, 0);
    platGeos.push(g.index ? g.toNonIndexed() : g);
    colliders.addPolygon(a.outer, base, top);
    if (ctx.floors) ctx.floors.push({ ring: a.outer, heightAt: () => top, kind: 'platform' });
  }

  // ---------- pale shore band along water edges (draped) ----------
  {
    const SH = C('#cdc3a2');
    for (const a of waterAreas) {
      const r = a.outer; if (r.length < 4) continue;
      const segs = [r[0]];
      for (const p of r) { const q = segs[segs.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= 3) segs.push(p); }
      for (let i = 0; i < segs.length - 1; i++) {
        const [x0, z0] = segs[i], [x1, z1] = segs[i + 1];
        if (x0 < B.minX - 80 || x0 > B.maxX + 80 || z0 < B.minZ - 80 || z0 > B.maxZ + 80) continue;
        strip('area', x0, z0, x1, z1, 4.5, 0.05, SH);
      }
    }
  }

  // ---------- flush merged buffers into meshes ----------
  const order = { area: 1, road: 2, path: 3, mark: 4, rail: 5 };
  for (const [key, b] of bufs) {
    if (!b.pos.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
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
  const WOFF = 0.07;
  for (const { ring, y } of waterPieces) {
    const o = cleanRing(ring); if (o.length < 3) continue;
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(o, [])) {
      let p = o[i], q = o[j], r = o[k];
      if ((q.y - p.y) * (r.x - p.x) * -1 - (q.x - p.x) * (r.y - p.y) * -1 < 0) [q, r] = [r, q];
      // (x,-z) -> world (x, y, z); orientation chosen so the normal faces up
      const ax = p.x, az = -p.y, bx = q.x, bz = -q.y, cx = r.x, cz = -r.y;
      let tri3 = [[ax, az], [bx, bz], [cx, cz]];
      if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) < 0) tri3 = [[ax, az], [cx, cz], [bx, bz]];
      for (const [x, z] of tri3) { wpos.push(x, y + WOFF, z); wuv.push(x / 22, z / 22); }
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
    ctx.waterMaterial = waterMat; // shared with locks.js (lock chambers)
    scene.add(m);
    onUpdate((dt, t) => {
      wtex.offset.set(t * 0.012, t * 0.007);
      waterMat.emissiveIntensity = 0.9 + Math.sin(t * 0.6) * 0.15;
    });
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
      const gy = H(mx, mz);
      colliders.addPolygon([[x0 + nx, z0 + nz], [x1 + nx, z1 + nz], [x1 - nx, z1 - nz], [x0 - nx, z0 - nz]], gy - 4, gy + 3);
    }
  }
}
