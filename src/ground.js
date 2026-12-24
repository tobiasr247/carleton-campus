// A3: terrain-following ground, areas, water, roads, paths, rail. One mesh per material (src/chunk.js tiles them).
// Triangle budget: whole module <= 300k at medium, <= 180k at low; geometry is only subdivided where the ground bends.
// Round 3: terrain mesh from ctx.terrain.heightAt; every decal is draped with small y offsets.
// Round 8: textured surfaces (materials.js tiles + world-space shaders), road markings, chamfered kerbs, 3D rail, water.
// Cars and feet ride on terrain.heightAt, so hard surfaces sit only 2-4 cm above it; the rendered terrain (not the
// height field) is dipped under them so grass never pokes through. ctx.parkingStalls = [{x,z,yaw}] is set in build().
import { LOCK_AREA, LOCK_WAYS } from './locks.js';
import { tile } from './materials.js';
import { gradePaths, snapshot, rasterLift } from './pathgrade.js';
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

// Scanline over terrain grid nodes inside (even-odd) the given rings. rows(): run(i, z, xa, xb, j0, j1) per filled span.
function rows(T, rings, run) {
  const { x0, z0, x1, z1 } = T.bounds, cell = T.cell;
  const nx = Math.round((x1 - x0) / cell) + 1, nz = Math.round((z1 - z0) / cell) + 1;
  let mnz = 1e9, mxz = -1e9;
  for (const r of rings) for (const p of r) { if (p[1] < mnz) mnz = p[1]; if (p[1] > mxz) mxz = p[1]; }
  const i0 = Math.max(0, Math.ceil((mnz - z0) / cell)), i1 = Math.min(nz - 1, Math.floor((mxz - z0) / cell));
  if (i1 < i0) return;
  const xs = Array.from({ length: i1 - i0 + 1 }, () => []);
  for (const r of rings) {
    for (let k = 0, n = r.length; k < n; k++) {
      const a = r[k], b = r[(k + 1) % n], az = a[1], bz = b[1];
      if (az === bz) continue;
      const hi = Math.min(i1, Math.ceil((Math.max(az, bz) - z0) / cell));
      for (let i = Math.max(i0, Math.floor((Math.min(az, bz) - z0) / cell)); i <= hi; i++) {
        const z = z0 + i * cell;
        if ((az > z) !== (bz > z)) xs[i - i0].push(a[0] + (z - az) * (b[0] - a[0]) / (bz - az));
      }
    }
  }
  for (let i = i0; i <= i1; i++) {
    const l = xs[i - i0]; if (l.length < 2) continue;
    l.sort((a, b) => a - b);
    for (let p = 0; p + 1 < l.length; p += 2) {
      const ja = Math.max(0, Math.ceil((l[p] - x0) / cell)), jb = Math.min(nx - 1, Math.floor((l[p + 1] - x0) / cell));
      if (jb >= ja) run(i, z0 + i * cell, l[p], l[p + 1], ja, jb);
    }
  }
}
function rasterNodes(T, rings, cb) {
  rows(T, rings, (i, z, xa, xb, ja, jb) => { for (let j = ja; j <= jb; j++) cb(i, j, T.bounds.x0 + j * T.cell, z); });
}
// terrain.flatten tests every node against every ring vertex, so hand it one thin rectangle per scanline span
function flattenFast(T, ring, y) {
  rows(T, [ring], (i, z, xa, xb) => T.flatten([[xa, z - 0.4], [xb + 1e-3, z - 0.4], [xb + 1e-3, z + 0.4], [xa, z + 0.4]], y));
}
const pct = (sorted, q) => sorted[Math.floor(q * (sorted.length - 1))]; // of an ascending array

// ---------- prepare: flatten water to sensible levels ----------
export function prepare(ctx) {
  const T = ctx.terrain, data = ctx.data;
  snapshot(T); // first prepare of all: roads are graded, nothing is carved yet
  waterPieces = [];
  const tb = T.bounds;
  for (const a of data.areas) {
    if (a.kind !== 'water' || a.outer.length < 3 || a.id === LOCK_AREA) continue; // Hartwells chambers: locks.js
    const [mnx, mnz, mxx, mxz] = ringBBox(a.outer);
    if (mxx < tb.x0 || mnx > tb.x1 || mxz < tb.z0 || mnz > tb.z1) continue;
    const all = [];
    rasterNodes(T, [a.outer], (i, j, x, z) => all.push(T.heightAt(x, z)));
    if (all.length < 2) continue;
    const sorted = Float32Array.from(all).sort();
    const base = pct(sorted, 0.15);
    // sloped polygons (canal above/below locks) get stepped in short chunks, flat ones in long chunks
    const spread = pct(sorted, 0.9) - pct(sorted, 0.1);
    const CH = spread > 1.5 ? 40 : 160;
    for (let cx = Math.floor(Math.max(mnx, tb.x0) / CH); cx <= Math.floor(Math.min(mxx, tb.x1) / CH); cx++) {
      const column = clipRect(a.outer, cx * CH, -1e7, (cx + 1) * CH, 1e7); // clip x once per column, not per tile
      if (column.length < 3) continue;
      for (let cz = Math.floor(Math.max(mnz, tb.z0) / CH); cz <= Math.floor(Math.min(mxz, tb.z1) / CH); cz++) {
        const piece = clipRect(column, cx * CH, cz * CH, (cx + 1) * CH, (cz + 1) * CH);
        if (piece.length < 3) continue;
        const hs = [];
        rasterNodes(T, [piece], (i, j, x, z) => hs.push(T.heightAt(x, z)));
        const y = hs.length >= 4 ? pct(Float32Array.from(hs).sort(), 0.15) : base;
        if (hs.length) flattenFast(T, piece, y);
        waterPieces.push({ ring: piece, y });
      }
    }
  }
  // small sports pitches: level them if they are nearly flat already
  for (const a of data.areas) {
    if (a.kind !== 'pitch' || a.outer.length < 3) continue;
    const hs = [];
    rasterNodes(T, [a.outer], (i, j, x, z) => hs.push(T.heightAt(x, z)));
    const h = Float32Array.from(hs).sort();
    if (h.length >= 6 && pct(h, 1) - pct(h, 0) < 1.5) flattenFast(T, a.outer, pct(h, 0.5));
  }
}

const CAR_KINDS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'living_street']);

// After all carving: relax kinks in the height field under vehicle roads (cars drive at speed on heightAt).
// Only grid nodes on a carriageway move, at most 0.5 m; underpasses and bridge approaches are left alone.
export function afterPrepare(ctx) {
  const T = ctx.terrain, b = T.bounds, cell = T.cell, pre = T.grid.h.slice();
  const nx = Math.round((b.x1 - b.x0) / cell) + 1, nz = Math.round((b.z1 - b.z0) / cell) + 1;
  const plans = (ctx.structures && ctx.structures.plans) || [], ends = [];
  for (const r of ctx.data.roads) if (r.bridge) ends.push(r.pts[0], r.pts[r.pts.length - 1]);
  const skip = (x, z) => ends.some(p => Math.abs(p[0] - x) < 4 && Math.abs(p[1] - z) < 4) ||
    plans.some(p => Math.hypot(x - p.X[0], z - p.X[1]) < p.S / 2 + 6);
  const mask = new Uint8Array(nx * nz), list = [];
  for (const r of ctx.data.roads) {
    if (!CAR_KINDS.has(r.kind) || r.bridge || r.tunnel || r.campusTunnel) continue;
    const reach = Math.max(4.2, (r.width || 6) / 2 + 1); // every node that wheels 1.2 m off the centre sample
    for (let s = 0; s + 1 < r.pts.length; s++) {
      const [ax, az] = r.pts[s], [bx, bz] = r.pts[s + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      for (let i = Math.max(1, Math.floor((Math.min(az, bz) - reach - b.z0) / cell)); i <= Math.min(nz - 2, Math.ceil((Math.max(az, bz) + reach - b.z0) / cell)); i++)
        for (let j = Math.max(1, Math.floor((Math.min(ax, bx) - reach - b.x0) / cell)); j <= Math.min(nx - 2, Math.ceil((Math.max(ax, bx) + reach - b.x0) / cell)); j++) {
          const k = i * nx + j, x = b.x0 + j * cell, z = b.z0 + i * cell;
          if (mask[k]) continue;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
          if (Math.hypot(x - ax - dx * t, z - az - dz * t) > reach || skip(x, z)) continue;
          mask[k] = 1; list.push(k);
        }
    }
  }
  const h = new Float32Array(nx * nz), seen = new Uint8Array(nx * nz), nbr = [-1, 1, -nx, nx];
  const load = k => { if (!seen[k]) { seen[k] = 1; h[k] = T.heightAt(b.x0 + (k % nx) * cell, b.z0 + Math.floor(k / nx) * cell); } };
  for (const k of list) { load(k); for (const o of nbr) load(k + o); }
  const h0 = Float32Array.from(list, k => h[k]);
  const STEP = 0.17 * cell; // at most ~17 % between neighbouring road nodes
  // relax with an active set: after the first pass only nodes whose neighbourhood moved are revisited
  let dirty = new Uint8Array(nx * nz), next = new Uint8Array(nx * nz);
  for (const k of list) dirty[k] = 1;
  for (let it = 0; it < 60; it++) {
    let moved = 0;
    for (let n = 0; n < list.length; n++) {
      const k = list[n]; if (!dirty[k]) continue;
      const v = h[k];
      let d = v - (h[k - 1] + h[k + 1] + h[k - nx] + h[k + nx]) / 4;
      d = Math.abs(d) > 0.015 ? -0.8 * d : 0;
      for (let q = 0; q < 4; q++) { // too steep towards another road node: meet half way
        const o = k + nbr[q]; if (!mask[o]) continue;
        const e = v - h[o]; if (e > STEP) d -= (e - STEP) * 0.3; else if (e < -STEP) d -= (e + STEP) * 0.3;
      }
      if (d === 0) continue;
      const w = Math.max(h0[n] - 0.5, Math.min(h0[n] + 0.5, v + d));
      h[k] = w;
      if (Math.abs(w - v) > 0.004) { moved++; next[k] = next[k - 1] = next[k + 1] = next[k - nx] = next[k + nx] = 1; }
    }
    if (!moved) break;
    [dirty, next] = [next, dirty]; next.fill(0);
  }
  const sq = [[0, 0], [0, 0], [0, 0], [0, 0]];
  for (let n = 0; n < list.length; n++) {
    const k = list[n]; if (Math.abs(h[k] - h0[n]) < 0.005) continue;
    const x = b.x0 + (k % nx) * cell, z = b.z0 + Math.floor(k / nx) * cell;
    sq[0][0] = sq[3][0] = x - 0.5; sq[1][0] = sq[2][0] = x + 0.5; sq[0][1] = sq[1][1] = z - 0.5; sq[2][1] = sq[3][1] = z + 0.5;
    T.flatten(sq, h[k]);
  }
  const onPath = gradePaths(ctx, { isCar: r => CAR_KINDS.has(r.kind) && !r.bridge && !r.tunnel && !r.campusTunnel, water: waterPieces, pre });
  smoothLawn(ctx, nx, nz, onPath);
}

// The raw elevation model carries +-10-20 cm of survey noise on open ground, which costs triangles and shows as lumps.
// Blur it away (at most 30 cm) everywhere nothing is built on it: not near buildings, rail, water, bridges or structures.
function smoothLawn(ctx, nx, nz, onPath) {
  const T = ctx.terrain, b = T.bounds, cell = T.cell, data = ctx.data, B = data.bounds;
  const h = new Float32Array(nx * nz), fixed = onPath.slice();
  const j0 = Math.max(1, Math.floor((B.minX - 40 - b.x0) / cell)), j1 = Math.min(nx - 2, Math.ceil((B.maxX + 40 - b.x0) / cell));
  const i0 = Math.max(1, Math.floor((B.minZ - 40 - b.z0) / cell)), i1 = Math.min(nz - 2, Math.ceil((B.maxZ + 40 - b.z0) / cell));
  for (let i = i0 - 1; i <= i1 + 1; i++) for (let j = j0 - 1; j <= j1 + 1; j++) h[i * nx + j] = T.heightAt(b.x0 + j * cell, b.z0 + i * cell);
  const near = (pts, reach, closed) => {
    for (let s = 0; s + (closed ? 0 : 1) < pts.length; s++) {
      const [ax, az] = pts[s], [bx, bz] = pts[(s + 1) % pts.length], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      for (let i = Math.max(0, Math.ceil((Math.min(az, bz) - reach - b.z0) / cell)); i <= Math.min(nz - 1, Math.floor((Math.max(az, bz) + reach - b.z0) / cell)); i++)
        for (let j = Math.max(0, Math.ceil((Math.min(ax, bx) - reach - b.x0) / cell)); j <= Math.min(nx - 1, Math.floor((Math.max(ax, bx) + reach - b.x0) / cell)); j++) {
          const x = b.x0 + j * cell - ax, z = b.z0 + i * cell - az, t = Math.max(0, Math.min(1, (x * dx + z * dz) / L2));
          const ex = x - dx * t, ez = z - dz * t;
          if (ex * ex + ez * ez <= reach * reach) fixed[i * nx + j] = 1;
        }
    }
  };
  const inside = rings => rasterNodes(T, rings, (i, j) => { fixed[i * nx + j] = 1; });
  for (const bd of data.buildings) if (bd.outer) { near(bd.outer, 6, true); inside([bd.outer]); }
  for (const r of data.rail || []) if (r.pts) near(r.pts, 10, false);
  for (const r of data.roads) if (r.bridge) { near(r.pts, 8, false); }
  for (const { ring } of waterPieces) { near(ring, 6, true); inside([ring]); }
  for (const a of data.areas) if (a.kind === 'pitch' || a.kind === 'pool') { near(a.outer, 3, true); inside([a.outer]); }
  for (const p of (ctx.structures && ctx.structures.plans) || []) near([p.X, p.X], p.S / 2 + 8, false);
  for (const w of data.roads) if (LOCK_WAYS.has(w.id)) near(w.pts, 30, false);
  const list = new Int32Array((i1 - i0 + 1) * (j1 - j0 + 1));
  let n = 0;
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (!fixed[i * nx + j]) list[n++] = i * nx + j;
  const h0 = h.slice();
  for (let it = 0; it < 8; it++) for (let q = 0; q < n; q++) {
    const k = list[q];
    const v = h[k] + 0.8 * ((h[k - 1] + h[k + 1] + h[k - nx] + h[k + nx]) / 4 - h[k]);
    h[k] = Math.max(h0[k] - 0.3, Math.min(h0[k] + 0.3, v));
  }
  // write back in runs of equal height (2.5 cm steps) along each row: far fewer flatten() calls
  const sq = [[0, 0], [0, 0], [0, 0], [0, 0]];
  const level = k => fixed[k] || Math.abs(h[k] - h0[k]) < 0.03 ? NaN : Math.round(h[k] * 40);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const v = level(i * nx + j); if (v !== v) continue;
    let e = j; while (e < j1 && level(i * nx + e + 1) === v) e++;
    const x0 = b.x0 + j * cell - 0.5, x1 = b.x0 + e * cell + 0.5, z = b.z0 + i * cell;
    sq[0][0] = sq[3][0] = x0; sq[1][0] = sq[2][0] = x1; sq[0][1] = sq[1][1] = z - 0.5; sq[2][1] = sq[3][1] = z + 0.5;
    T.flatten(sq, v / 40);
    j = e;
  }
}

// ---------- shared textures made here ----------
function noiseTexture(THREE) { // tiling value noise; R,G,B,A = 8/16/32/64 cells per tile
  const N = 256, d = new Uint8Array(N * N * 4);
  [8, 16, 32, 64].forEach((c, ch) => {
    let s = 1234 + ch * 77;
    const g = Array.from({ length: c * c }, () => (s = (s * 16807) % 2147483647) / 2147483647);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fx = x / N * c, fy = y / N * c, i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
      const at = (a, b) => g[(b % c) * c + (a % c)];
      d[(y * N + x) * 4 + ch] = 255 * ((at(i, j) * (1 - su) + at(i + 1, j) * su) * (1 - sv) + (at(i, j + 1) * (1 - su) + at(i + 1, j + 1) * su) * sv);
    }
  });
  const t = new THREE.DataTexture(d, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
function waveTexture(THREE) { // tiling wave normals (world x,z slopes in R,G) from periodic sines
  const N = 256, d = new Uint8Array(N * N * 4), W = [];
  let s = 99; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  while (W.length < 24) { const kx = Math.round(rnd() * 16 - 8), kz = Math.round(rnd() * 16 - 8), k = Math.hypot(kx, kz); if (k > 2) W.push([kx, kz, rnd() * 6.283, 1 / k ** 1.3]); }
  const sum = new Float32Array(N * N * 2), tab = new Float32Array(N);
  for (const [kx, kz, p, a] of W) {
    for (let i = 0; i < N; i++) tab[i] = Math.cos(i / N * 6.2832 + p) * a;
    for (let y = 0, o = 0; y < N; y++) for (let x = 0; x < N; x++, o += 2) { const c = tab[(kx * x + kz * y) & 255]; sum[o] += c * kx; sum[o + 1] += c * kz; }
  }
  for (let i = 0; i < N * N; i++) { d[i * 4] = Math.max(0, Math.min(255, 128 + sum[i * 2] * 70)); d[i * 4 + 1] = Math.max(0, Math.min(255, 128 + sum[i * 2 + 1] * 70)); d[i * 4 + 2] = d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}

export function build(ctx) {
  const { THREE, scene, data, colliders, onUpdate } = ctx;
  const T = ctx.terrain, B = data.bounds, Q = ctx.quality || {};
  const low = Q.level === 'low';
  const timings = ctx.groundTimings = {}; // ms per build stage (debug)
  let last = performance.now();
  const stage = name => { const now = performance.now(); timings[name] = Math.round((timings[name] || 0) + now - last); last = now; };
  const H = T.baseAt; // the grid only: raised sidewalks add their own lift
  const tb = T.bounds, cell = T.cell;
  const nx = Math.round((tb.x1 - tb.x0) / cell) + 1, nz = Math.round((tb.z1 - tb.z0) / cell) + 1;

  // ---------- materials ----------
  const noise = noiseTexture(THREE);
  // Linear-space means of the tiles (tools/textures.py): detail = texel / mean, so vertex colours stay the palette.
  const MEAN = { grass: [0.078, 0.14, 0.019], asphalt: [0.078, 0.078, 0.082], sidewalk: [0.446, 0.429, 0.392], paver: [0.244, 0.093, 0.069], ballast: [0.135, 0.128, 0.114] };
  const HEAD = `
varying vec3 vWp; varying vec3 vWn; varying vec2 vUv2;
uniform sampler2D uMap, uNoise; uniform vec3 uMean;
#ifdef USE_NRM
uniform sampler2D uNrm;
#endif
vec3 det(vec3 t){ vec3 w = vec3(0.3,0.6,0.1); return mix(vec3(dot(t,w)/dot(uMean,w)), t/uMean, 0.35); }
vec4 nz4(vec2 p){ return texture2D(uNoise, p); }
`;
  // per-surface albedo code; q = world xz (metres), vUv2 = per-surface metres
  const BODY = {
    grass: `
  vec3 d = det(texture2D(uMap, q/3.0).rgb);
  #ifndef LOWQ
  d = mix(d, det(texture2D(uMap, vec2(q.y,-q.x)/13.7 + 0.37).rgb), 0.45);
  #endif
  vec4 m = nz4(q/190.0), m2 = nz4(q/61.0 + 0.3);
  vec3 tint = mix(vec3(0.84,0.97,0.9), vec3(1.2,1.04,0.7), smoothstep(0.3,0.72, m.r*0.6 + m2.g*0.4));
  vec3 c = diffuseColor.rgb * tint * (0.8 + 0.42*m2.r) * mix(vec3(1.0), d, 0.85);
  float wood = vUv2.x; // forest floor: brown leaf litter in patches
  c = mix(c, vec3(0.13,0.075,0.028) * (0.6 + 0.9*nz4(q/9.0).a) * d.g, wood * smoothstep(0.3, 0.62, nz4(q/17.0).g));
  float lf = 0.55*nz4(q/7.3 + 0.11).a + 0.45*nz4(vec2(q.x*0.8+q.y*0.6, q.y*0.8-q.x*0.6)/4.9).a; // scattered fallen leaves
  float lm = smoothstep(0.73 - 0.1*wood, 0.77 - 0.1*wood, lf) * smoothstep(0.45, 0.65, nz4(q/23.0).b);
  diffuseColor.rgb = mix(c, mix(vec3(0.55,0.17,0.02), vec3(0.6,0.36,0.03), nz4(q/2.1).b), lm*0.8);`,
    asphalt: `
  vec3 d = det(texture2D(uMap, q/3.0).rgb);
  vec4 big = nz4(q/47.0);
  float v = 0.86 + 0.28*big.r;
  #ifndef LOWQ
  d = mix(d, det(texture2D(uMap, vec2(q.y,-q.x)/11.3 + 0.21).rgb), 0.35);
  // repair patches (rectangles) and sealed cracks
  vec2 pc = q/vec2(4.3,6.1) + nz4(q/150.0).rg*3.0;
  float ph = fract(sin(dot(floor(pc), vec2(127.1,311.7)))*43758.5453);
  vec2 pf = abs(fract(pc)-0.5);
  float patchM = step(ph, 0.025) * step(max(pf.x, pf.y), 0.36);
  v *= 1.0 - 0.12*patchM;
  float cn = 0.75*nz4(q/11.0).g + 0.25*nz4(vec2(q.y,-q.x)/29.0).g + 0.12*nz4(q/2.3).b - 0.06;
  float fw = fwidth(cn), cw = fw*0.4 + 0.0022;
  float crack = (1.0 - smoothstep(cw*0.4, cw, abs(cn-0.5))) * smoothstep(0.71, 0.82, nz4(q/53.0 + 0.5).a) * (1.0 - smoothstep(0.004, 0.016, fw));
  v *= 1.0 - 0.2*crack;
  #endif
  float hw = vUv2.y, x = vUv2.x;
  if (hw > 2.0) { // tyre tracks in each lane, gritty paler gutters
    float t = abs(abs(x) - hw*0.5);
    v *= 1.0 - 0.13*smoothstep(0.45, 0.05, abs(t - 0.82));
    v *= 1.0 + 0.22*smoothstep(hw-0.75, hw-0.1, abs(x)) * nz4(q/5.0).b;
  }
  diffuseColor.rgb *= d * v;`,
    concrete: `
  vec3 d = det(texture2D(uMap, vUv2/1.5).rgb);
  diffuseColor.rgb *= d * (0.86 + 0.28*nz4(q/29.0).r) * (0.93 + 0.14*nz4(vUv2/6.0).g);`,
    paver: `
  vec3 t = texture2D(uMap, q/1.6).rgb;
  diffuseColor.rgb *= mix(vec3(dot(t,vec3(0.3,0.6,0.1))/0.128), t/uMean, 0.6) * (0.88 + 0.24*nz4(q/23.0).g);`,
    gravel: `
  diffuseColor.rgb *= mix(vec3(1.0), det(texture2D(uMap, q/1.05).rgb), 0.6) * (0.82 + 0.36*nz4(q/19.0).g);`,
    dust: `
  float dk = 1.0 - smoothstep(5.0, 30.0, length(vViewPosition)); // stone dust: fine grain, flat colour further off
  vec3 t = texture2D(uMap, q/0.27).rgb;
  float g = dot(t, vec3(0.3,0.6,0.1))/dot(uMean, vec3(0.3,0.6,0.1));
  diffuseColor.rgb *= mix(1.0, g, 0.22*dk) * (0.93 + 0.14*nz4(q/11.0).g);`,
    slab: `
  vec2 uv = abs(vWn.y) > 0.5 ? q : vec2(q.x + q.y, vWp.y);
  diffuseColor.rgb *= det(texture2D(uMap, uv/1.5).rgb) * (0.86 + 0.28*nz4(uv/11.0).g);`,
    paint: `
  vec4 w = nz4(q/1.7);
  diffuseColor.rgb *= 0.9 + 0.18*nz4(q/6.0).b;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16), smoothstep(0.66, 0.8, w.b*0.6 + nz4(q/0.6).a*0.4)*0.55);`,
  };
  const NRM = { grass: ['q/3.0', 0.45], asphalt: ['q/3.0', 0.55], paver: ['q/1.6', 0.5], gravel: ['q/1.05', 0.55] };
  function surface(kind, texName, layer, extra = {}) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, polygonOffset: layer > 0, polygonOffsetFactor: -layer, polygonOffsetUnits: -layer, ...extra });
    const t = texName ? tile(texName) : null, useN = !!(t && t.normalMap && NRM[kind] && !low);
    const mean = MEAN[texName] || [1, 1, 1];
    m.onBeforeCompile = sh => {
      sh.uniforms.uNoise = { value: noise }; sh.uniforms.uMean = { value: new THREE.Vector3(...mean) };
      sh.uniforms.uMap = { value: t ? t.map : noise }; if (useN) sh.uniforms.uNrm = { value: t.normalMap };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aUv;\nvarying vec3 vWp; varying vec3 vWn; varying vec2 vUv2;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(transformed,1.0)).xyz; vWn = normal; vUv2 = aUv;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + HEAD)
        .replace('#include <color_fragment>', `#include <color_fragment>\n{ vec2 q = vec2(vWp.x, -vWp.z);${BODY[kind]}\n}`);
      if (useN) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ vec2 q = vec2(vWp.x, -vWp.z); vec2 n2 = texture2D(uNrm, ${NRM[kind][0]}).xy*2.0-1.0;
  normal = normalize(normal + (viewMatrix*vec4(n2.x, 0.0, -n2.y, 0.0)).xyz * ${NRM[kind][1].toFixed(2)}); }`);
    };
    const hook = m.onBeforeCompile;
    m.onBeforeCompile = sh => { // the blue sky environment turned flat ground purple-grey: mostly neutral, faint reflection
      hook(sh);
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
#if defined( RE_IndirectDiffuse )
irradiance = mix(irradiance, vec3(dot(irradiance, vec3(0.2126,0.7152,0.0722))), ${kind === 'asphalt' ? '0.7' : '0.2'});
#endif
#ifdef USE_ENVMAP
iblIrradiance = mix(iblIrradiance, vec3(dot(iblIrradiance, vec3(0.2126,0.7152,0.0722))), ${kind === 'asphalt' ? '0.85' : '0.5'}) * 0.9;
radiance *= ${kind === 'asphalt' ? '0.15' : '0.3'};
#endif`);
    };
    m.defines = { ...(m.defines || {}), ...(low ? { LOWQ: '' } : {}), ...(useN ? { USE_NRM: '' } : {}) };
    m.customProgramCacheKey = () => 'ground-' + kind + (useN ? 'n' : '') + (low ? 'l' : '');
    return m;
  }
  // key -> material. polygonOffset grows with layer to beat z-fighting.
  const mats = {
    ground: surface('grass', 'grass', 0),
    turf: surface('grass', 'grass', 1),
    gravel: surface('gravel', 'ballast', 2),
    dust: surface('dust', 'ballast', 5), // stone-dust footpaths
    road: surface('asphalt', 'asphalt', 3, { roughness: 0.9 }),
    path: surface('concrete', 'sidewalk', 5),
    paver: surface('paver', 'paver', 5),
    mark: surface('paint', null, 7, { roughness: 0.75 }),
    kerb: surface('concrete', 'sidewalk', 0),
    steel: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.75 }),
  };

  mats.road.color.setRGB(0.88, 0.98, 1.12); // cancels the warm sun: asphalt should read neutral grey, not brown
  stage('materials');
  // ---------- geometry buffers ----------
  const bufs = new Map(); // key -> growable typed arrays, n = vertex count
  const grow = (a, len) => { const o = new Float32Array(len); o.set(a); return o; };
  const newBuf = () => ({ n: 0, cap: 3072, pos: new Float32Array(9216), nor: new Float32Array(9216), col: new Float32Array(9216), uv: new Float32Array(6144) });
  function buf(key) {
    let b = bufs.get(key);
    if (!b) bufs.set(key, b = newBuf());
    return b;
  }
  function push(b, x, y, z, ax, ay, az, c, u, v) {
    if (b.n === b.cap) { b.cap *= 2; b.pos = grow(b.pos, b.cap * 3); b.nor = grow(b.nor, b.cap * 3); b.col = grow(b.col, b.cap * 3); b.uv = grow(b.uv, b.cap * 2); }
    const i = b.n * 3, j = b.n * 2; b.n++;
    b.pos[i] = x; b.pos[i + 1] = y; b.pos[i + 2] = z; b.nor[i] = ax; b.nor[i + 1] = ay; b.nor[i + 2] = az;
    b.col[i] = c.r; b.col[i + 1] = c.g; b.col[i + 2] = c.b; b.uv[j] = u; b.uv[j + 1] = v;
  }
  const tmpC = new THREE.Color();
  function hash(n) { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); }
  // terrain normals, computed once per grid node and reused by every vertex nearest to it
  const sx = new Float32Array(nx * nz), sz = new Float32Array(nx * nz), sy = new Float32Array(nx * nz);
  const nOut = [0, 1, 0];
  function nrm(x, z) {
    const j = Math.max(0, Math.min(nx - 1, Math.round((x - tb.x0) / cell))), i = Math.max(0, Math.min(nz - 1, Math.round((z - tb.z0) / cell))), k = i * nx + j;
    if (sy[k] === 0) {
      const px = tb.x0 + j * cell, pz = tb.z0 + i * cell, hx = (H(px + cell, pz) - H(px - cell, pz)) / (2 * cell), hz = (H(px, pz + cell) - H(px, pz - cell)) / (2 * cell);
      const l = Math.hypot(hx, 1, hz); sx[k] = -hx / l; sy[k] = 1 / l; sz[k] = -hz / l;
    }
    nOut[0] = sx[k]; nOut[1] = sy[k]; nOut[2] = sz[k]; return nOut;
  }
  // p = [x, z, u, v] (u,v optional: surface-local metres)
  function vtx(b, p, off, c) {
    const x = p[0], z = p[1];
    const n = nrm(x, z);
    push(b, x, H(x, z) + off + (p[4] || 0), z, n[0], n[1], n[2], c, p[2] || 0, p[3] || 0);
  }
  // one triangle draped on the terrain (vertices at terrain + off), wound to face up
  function tri(b, p, q, r, off, c) {
    if ((q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]) < 0) [q, r] = [r, q];
    vtx(b, p, off, c); vtx(b, q, off, c); vtx(b, r, off, c);
  }
  const cleanRing = r => { const o = r.map(([x, z]) => new THREE.Vector2(x, -z)); if (o.length > 1 && o[0].equals(o[o.length - 1])) o.pop(); return o; };
  // Polygon (with holes) draped at +off: clipped into square cells that split only where the ground leaves a plane.
  function fillPoly(key, outer, holes, off, color, tol = FLAT) {
    if (outer.length < 3) return;
    const [mnx, mnz, mxx, mxz] = ringBBox(outer), b = buf(key), S = 32;
    const bent = (x, z, s) => {
      const a = H(x, z), bx = H(x + s, z), c = H(x, z + s), d = H(x + s, z + s);
      if (Math.abs(a + d - bx - c) / 4 > tol * 0.6) return true;
      for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
        const u = i / 4, v = j / 4;
        if (Math.abs(H(x + u * s, z + v * s) - (a * (1 - u) * (1 - v) + bx * u * (1 - v) + c * (1 - u) * v + d * u * v)) > tol) return true;
      }
      return false;
    };
    const cell_ = (x, z, s, ring) => {
      const piece = clipRect(ring, x, z, x + s, z + s);
      if (piece.length < 3) return;
      if (s > 2.5 && bent(x, z, s)) { const h = s / 2; cell_(x, z, h, piece); cell_(x + h, z, h, piece); cell_(x, z + h, h, piece); cell_(x + h, z + h, h, piece); return; }
      const o = cleanRing(piece);
      if (o.length < 3) return;
      const hs = (holes || []).map(r => clipRect(r, x, z, x + s, z + s)).filter(r => r.length >= 3).map(cleanRing);
      const all = o.concat(...hs);
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(o, hs)) {
        const p = all[i], q = all[j], r = all[k];
        tri(b, [p.x, -p.y], [q.x, -q.y], [r.x, -r.y], off, color);
      }
    };
    for (let x = Math.floor(mnx / S) * S; x < mxx; x += S) for (let z = Math.floor(mnz / S) * S; z < mxz; z += S) cell_(x, z, S, outer);
  }
  // A11's underpass decks carry the crossing rail/road: skip decals within S/2 of X along f
  const plans = (ctx.structures && ctx.structures.plans) || [];
  const cutKeys = new Set(['road', 'path', 'paver', 'gravel', 'dust', 'mark', 'steel']);
  function cut(key, x, z) {
    if (!plans.length || !cutKeys.has(key)) return false;
    for (const p of plans) {
      const dx = x - p.X[0], dz = z - p.X[1];
      if (Math.abs(dx * p.f[0] + dz * p.f[1]) < p.S / 2 && Math.abs(dx * p.f[1] - dz * p.f[0]) < (p.fw || 3) / 2 + 2.5) return true;
    }
    return false;
  }
  const FLAT = low ? 0.042 : 0.02; // metres the ground may leave a chord before a surface is subdivided
  // Keep the first and last of the candidates and only as many between as the ground needs. Candidates: {d, req, h:[..]}
  function simplify(c, maxLen) {
    const keep = [0];
    let a = 0;
    for (let j = 1; j < c.length; j++) {
      let ok = c[j].d - c[a].d <= maxLen;
      if (ok) for (let k = a + 1; k < j && ok; k++) {
        const t = (c[k].d - c[a].d) / ((c[j].d - c[a].d) || 1);
        for (let q = 0; q < c[k].h.length; q++) if (Math.abs(c[k].h[q] - c[a].h[q] - (c[j].h[q] - c[a].h[q]) * t) > FLAT) { ok = false; break; }
      }
      if (!ok && j - 1 > a) { a = j - 1; keep.push(a); j--; continue; }
      if (c[j].req || j === c.length - 1) { a = j; keep.push(j); }
    }
    return keep.map(i => c[i]);
  }
  // Straight strip from (x0,z0) to (x1,z1), width w, one quad across.
  function strip(key, x0, z0, x1, z1, w, off, color) {
    const L = Math.hypot(x1 - x0, z1 - z0); if (L < 1e-3) return;
    const b = buf(key), ux = (x1 - x0) / L, uz = (z1 - z0) / L, nx_ = -uz * w / 2, nz_ = ux * w / 2;
    const na = Math.max(1, Math.ceil(L / 2)), c = [];
    for (let a = 0; a <= na; a++) {
      const t = a / na * L, x = x0 + ux * t, z = z0 + uz * t;
      c.push({ d: t, x, z, h: na > 1 ? [H(x - nx_, z - nz_), H(x + nx_, z + nz_)] : [] });
    }
    const k = na > 1 ? simplify(c, 16) : c;
    for (let i = 1; i < k.length; i++) {
      const p = k[i - 1], q = k[i];
      if (cut(key, (p.x + q.x) / 2, (p.z + q.z) / 2)) continue;
      const a0 = [p.x - nx_, p.z - nz_, -w / 2, p.d], a1 = [p.x + nx_, p.z + nz_, w / 2, p.d], b0 = [q.x - nx_, q.z - nz_, -w / 2, q.d], b1 = [q.x + nx_, q.z + nz_, w / 2, q.d];
      tri(b, a0, a1, b0, off, color); tri(b, b0, a1, b1, off, color);
    }
  }
  // Continuous ribbon: ONE strip per way with shared vertices at every joint.
  // sections(): cross-sections along the polyline. Each has a centre (x,z) and a unit-width offset vector (ox,oz) so the
  // left edge at distance d is P + o*d. Gentle bends are mitred (offset along the bisector, scaled 1/cos(half-angle),
  // so <= 1.155 below 60 deg); sharper turns get two sections at the joint (one per segment normal) plus a bevel triangle.
  // Straight runs stay one quad long until the ground under an edge or the centre leaves the chord.
  const secCache = new Map(); // the carriageway, its markings and its kerbs share one set of sections
  function sections(pts, halfW = 2) {
    let c = secCache.get(pts);
    if (!c || Math.abs(c.halfW - halfW) > 0.01) secCache.set(pts, c = { halfW, out: makeSections(pts, halfW) });
    return c.out;
  }
  // drop polyline vertices that are within tol metres of the line through their neighbours
  function thin(pts, tol) {
    const out = [pts[0]];
    let a = 0;
    for (let j = 2; j < pts.length; j++) {
      const [ax, az] = pts[a], dx = pts[j][0] - ax, dz = pts[j][1] - az, L = Math.hypot(dx, dz) || 1;
      for (let k = a + 1; k < j; k++) if (Math.abs((pts[k][0] - ax) * dz - (pts[k][1] - az) * dx) / L > tol) { a = j - 1; out.push(pts[a]); break; }
    }
    out.push(pts[pts.length - 1]);
    return out;
  }
  function makeSections(pts, halfW) {
    const Q0 = [pts[0]];
    for (let i = 1; i < pts.length; i++) if (Math.hypot(pts[i][0] - Q0[Q0.length - 1][0], pts[i][1] - Q0[Q0.length - 1][1]) > 0.05) Q0.push(pts[i]);
    const secs = [], bevels = [];
    if (Q0.length < 2) return { secs, bevels };
    const P = thin(Q0, low ? 0.2 : 0.1);
    const U = [], N = [];
    for (let i = 0; i < P.length - 1; i++) {
      const dx = P[i + 1][0] - P[i][0], dz = P[i + 1][1] - P[i][1], L = Math.hypot(dx, dz) || 1e-6;
      U.push([dx / L, dz / L, L]); N.push([-dz / L, dx / L]);
    }
    const sec = (x, z, ox, oz, req, d, link = true) => {
      const h = [H(x - ox * halfW, z - oz * halfW), H(x, z), H(x + ox * halfW, z + oz * halfW), T.liftAt(x, z)]; // h[3]: how far this stretch of sidewalk is raised
      return { x, z, ox, oz, d, req, link, h };
    };
    let run = [sec(P[0][0], P[0][1], N[0][0], N[0][1], true, 0, false)], dist = 0;
    const flushRun = () => { const k = simplify(run, low ? 40 : 28); for (let i = secs.length ? 1 : 0; i < k.length; i++) secs.push(k[i]); };
    for (let i = 0; i < P.length - 1; i++) {
      const [ux, uz, L] = U[i], [nx_, nz_] = N[i];
      if (i > 0) {
        const [px, pz] = U[i - 1], [mx, mz] = N[i - 1];
        const cs = px * ux + pz * uz;
        if (cs < 0.5) { // turn > 60 deg: bevel
          run.push(sec(P[i][0], P[i][1], mx, mz, true, dist)); flushRun();
          const a = secs.length - 1;
          secs.push(sec(P[i][0], P[i][1], nx_, nz_, true, dist, false));
          run = [secs[secs.length - 1]];
          bevels.push([a, secs.length - 1, px * uz - pz * ux]); // sign: >0 turns toward +normal, so the outer side is the right (-o) one
        } else {
          let sx = mx + nx_, sz = mz + nz_; const sl = Math.hypot(sx, sz) || 1; sx /= sl; sz /= sl;
          const k = 1 / Math.max(0.866, sx * nx_ + sz * nz_);
          run.push(sec(P[i][0], P[i][1], sx * k, sz * k, cs < 0.9995, dist));
        }
      }
      const m = Math.ceil(L / 1.6);
      for (let j = 1; j < m; j++) run.push(sec(P[i][0] + ux * L * j / m, P[i][1] + uz * L * j / m, nx_, nz_, false, dist + L * j / m));
      dist += L;
    }
    const e = P.length - 1, [nx_, nz_] = N[e - 1];
    run.push(sec(P[e][0], P[e][1], nx_, nz_, true, dist));
    flushRun();
    return { secs, bevels };
  }
  // columns across a carriageway/path between two sections: 2 only when the ground is crowned or dished
  const across = (s0, s1) => Math.max(Math.abs(s0.h[1] - (s0.h[0] + s0.h[2]) / 2), Math.abs(s1.h[1] - (s1.h[0] + s1.h[2]) / 2)) > FLAT ? 2 : 1;
  // uvMode: 'road' (u = metres across, v = half width: tyre tracks) or 'along' (across, along)
  function ribbon(key, pts, w, off, color, capStart = true, capEnd = true, uvMode = 'along') {
    const b = buf(key), hw = w / 2;
    const { secs, bevels } = sections(pts, hw);
    if (secs.length < 2) return;
    const road = uvMode === 'road';
    const at = (s, f) => [s.x + s.ox * hw * f, s.z + s.oz * hw * f, hw * f, road ? hw : s.d, road ? 0 : s.h[3]];
    for (let i = 1; i < secs.length; i++) {
      if (!secs[i].link) continue;
      const s0 = secs[i - 1], s1 = secs[i];
      if (cut(key, (s0.x + s1.x) / 2, (s0.z + s1.z) / 2)) continue;
      const nc = across(s0, s1);
      for (let c = 0; c < nc; c++) {
        const f0 = -1 + 2 * c / nc, f1 = -1 + 2 * (c + 1) / nc;
        const p00 = at(s0, f0), p01 = at(s0, f1), p10 = at(s1, f0), p11 = at(s1, f1);
        tri(b, p00, p01, p10, off, color);
        tri(b, p10, p01, p11, off, color);
      }
      if (!road && s0.h[3] + s1.h[3] > 0.02) for (const f of [-1, 1]) { // sides of a raised sidewalk
        const p = at(s0, f), q = at(s1, f), yp = H(p[0], p[1]), yq = H(q[0], q[1]);
        quad3(buf('kerb'), [p[0], yp - 0.08, p[1]], [q[0], yq - 0.08, q[1]], [q[0], yq + off + q[4], q[1]], [p[0], yp + off + p[4], p[1]], [s0.ox * f, 0, s0.oz * f], KERBC, [s0.d, 0], [s1.d, 0], [s1.d, 0.2], [s0.d, 0.2]);
      }
    }
    for (const [ia, ib, sg] of bevels) {
      const A = secs[ia], Bs = secs[ib]; if (cut(key, A.x, A.z)) continue;
      const f = sg > 0 ? -1 : 1;
      tri(b, [A.x, A.z, 0, road ? hw : A.d, road ? 0 : A.h[3]], at(A, f), at(Bs, f), off, color);
    }
    // round caps (fan on the end section's edge vertices)
    const n = hw > 4 ? 4 : 3;
    const cap = (s, dir) => {
      if (cut(key, s.x, s.z)) return;
      const nlen = Math.hypot(s.ox, s.oz) || 1, nx_ = s.ox / nlen, nz_ = s.oz / nlen, tx = nz_ * dir, tz = -nx_ * dir;
      const up = road ? 0 : s.h[3];
      let p = [s.x + nx_ * hw, s.z + nz_ * hw, hw, road ? 0 : s.d, up];
      for (let k = 1; k <= n; k++) {
        const a = k / n * Math.PI, q = [s.x + (nx_ * Math.cos(a) + tx * Math.sin(a)) * hw, s.z + (nz_ * Math.cos(a) + tz * Math.sin(a)) * hw,
          Math.cos(a) * hw, road ? 0 : s.d + Math.sin(a) * hw * dir, up];
        tri(b, [s.x, s.z, 0, road ? 0 : s.d, up], p, q, off, color); p = q;
      }
    };
    if (capStart) cap(secs[0], -1);
    if (capEnd) { cap(secs[secs.length - 1], 1); }
  }
  // Solid quad with a given outward normal (p* = [x,y,z]; wound so the face agrees with n)
  function quad3(b, p0, p1, p2, p3, n, c, uv0 = ZERO, uv1 = uv0, uv2 = uv0, uv3 = uv0) {
    const nx_ = n[0], ny_ = n[1], nz_ = n[2];
    const emit = (p, t) => push(b, p[0], p[1], p[2], nx_, ny_, nz_, c, t[0], t[1]);
    const face = (q, r, uq, ur) => {
      const ux = q[0] - p0[0], uy = q[1] - p0[1], uz = q[2] - p0[2], vx = r[0] - p0[0], vy = r[1] - p0[1], vz = r[2] - p0[2];
      const flip = (uy * vz - uz * vy) * nx_ + (uz * vx - ux * vz) * ny_ + (ux * vy - uy * vx) * nz_ < 0;
      emit(p0, uv0); if (flip) { emit(r, ur); emit(q, uq); } else { emit(q, uq); emit(r, ur); }
    };
    face(p1, p2, uv1, uv2); face(p2, p3, uv2, uv3);
  }
  // Extrude a cross-section profile [[lateral, height above ground]..] (listed left to right over the top) between two
  // sections. base = lateral position of the profile origin, side = mirror (+1/-1).
  function extrude(b, s0, s1, prof, base, side, colors) {
    const P = (s, o, y) => { const x = s.x + s.ox * (base + o) * side, z = s.z + s.oz * (base + o) * side; return [x, H(x, z) + y, z]; };
    const l = Math.hypot(s0.ox + s1.ox, s0.oz + s1.oz) || 1, ox = (s0.ox + s1.ox) / l * side, oz = (s0.oz + s1.oz) / l * side;
    let v = 0;
    for (let i = 0; i + 1 < prof.length; i++) {
      const [o0, y0] = prof[i], [o1, y1] = prof[i + 1], m = Math.hypot(o1 - o0, y1 - y0), lat = -(y1 - y0) / m, up = (o1 - o0) / m;
      quad3(b, P(s0, o0, y0), P(s1, o0, y0), P(s1, o1, y1), P(s0, o1, y1), [ox * lat, up, oz * lat], Array.isArray(colors) ? colors[i] : colors,
        [s0.d, v], [s1.d, v], [s1.d, v + m], [s0.d, v + m]);
      v += m;
    }
  }

  const C = s => new THREE.Color(s), KERBC = C('#c6c3ba');
  const ZERO = [0, 0], UP = [0, 1, 0];
  const onCampus = (x, z) => x > -520 && x < 380 && z > -480 && z < 760;
  const BASE = C('#72923c'), GRASS = C('#7a9a40'), WOOD = C('#5d6f34'), ASPH = C('#64605a'), LOT = C('#6f6b64');
  const CONC = C('#c2bbae'), PAVE = C('#a87b68'), GRAVEL = C('#b4a993'), PLANK = C('#8a6844'), APATH = C('#7b766e');
  const WHITE = C('#e6e6de'), YELLOW = C('#dcae1e');
  const OFF = { area: 0.012, road: 0.025, path: 0.033, mark: 0.045 };

  // ---------- spatial grid of road / path segments (kerb, marking and terrain clipping) ----------
  const carKinds = CAR_KINDS;
  const pathKinds = new Set(['footway', 'path', 'pedestrian', 'cycleway', 'corridor', 'track']);
  const GC = 24;
  function mkGrid() { return new Map(); }
  function gAdd(grid, seg) {
    const r = seg.hw + 3;
    for (let i = Math.floor((Math.min(seg.ax, seg.bx) - r) / GC); i <= Math.floor((Math.max(seg.ax, seg.bx) + r) / GC); i++)
      for (let j = Math.floor((Math.min(seg.az, seg.bz) - r) / GC); j <= Math.floor((Math.max(seg.az, seg.bz) + r) / GC); j++) {
        const k = i * 100003 + j; let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(seg);
      }
  }
  // true if (x,z) is within seg.hw+margin of any seg not of road excl; dir [ux,uz] ignores near-parallel segments
  function gHit(grid, x, z, excl, margin, dir) {
    const a = grid.get(Math.floor(x / GC) * 100003 + Math.floor(z / GC)); if (!a) return false;
    for (const sg of a) {
      if (sg.id === excl) continue;
      const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, L2 = dx * dx + dz * dz || 1;
      if (dir && Math.abs(dx * dir[0] + dz * dir[1]) / Math.sqrt(L2) > 0.8) continue;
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
  const pointIn = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
  const parking = data.areas.filter(a => a.kind === 'parking').map(a => ({ a, r: a.outer, bb: ringBBox(a.outer) }));
  const inParking = (x, z) => parking.some(({ r, bb }) => x > bb[0] && x < bb[2] && z > bb[1] && z < bb[3] && pointIn(x, z, r));

  stage('grids+widths');
  // ---------- raised sidewalks: a path running along a kerb stands KERB above the road ----------
  // Lift per path sample: 1 beside a carriageway, 0 where the path meets one (dropped kerb), ramps between and into side paths.
  const KERB = 0.15, GAPMAX = 0.9; // widest strip between road edge and sidewalk that is paved over
  const crossPts = [...(data.points.crossing || []), ...(data.points.pedsignal || [])];
  const gCross = mkGrid();
  for (const [x, z] of crossPts) gAdd(gCross, { id: 0, ax: x, az: z, bx: x, bz: z, hw: 3 });
  const nearCross = (x, z, d = 3) => gHit(gCross, x, z, -1, d - 3);
  const segD = (sg, x, z) => { const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, t = Math.max(0, Math.min(1, ((x - sg.ax) * dx + (z - sg.az) * dz) / (dx * dx + dz * dz || 1))); const ex = x - sg.ax - dx * t, ez = z - sg.az - dz * t; return Math.sqrt(ex * ex + ez * ez) - sg.hw; };
  const cellSegs = (g, x, z) => g.get(Math.floor(x / GC) * 100003 + Math.floor(z / GC)) || [];
  if (ctx.pathGrade && !/nokerb/.test(location.search)) {
    const { X, Z, nb, W, chains } = ctx.pathGrade, n = X.length, up = new Float32Array(n), cap = new Float32Array(n).fill(1);
    for (let i = 0; i < n; i++) {
      const x = X[i], z = Z[i]; if (!onCampus(x, z)) { cap[i] = 0; continue; }
      const a = nb[i][0] ?? i, b = nb[i][1] ?? i, L = Math.hypot(X[b] - X[a], Z[b] - Z[a]) || 1, ux = (X[b] - X[a]) / L, uz = (Z[b] - Z[a]) / L;
      let gap = 1e9, side = null;
      for (const sg of cellSegs(gAll, x, z)) { const d = segD(sg, x, z); if (d < gap) { gap = d; side = sg; } }
      if (gap < 0.6 || W[i] === 60 || W[i] === 20 || W[i] === 30 || nearCross(x, z, 2.2)) { cap[i] = 0; continue; }
      if (gap > 1.4 + GAPMAX) continue;
      const dx = side.bx - side.ax, dz = side.bz - side.az, l = Math.hypot(dx, dz) || 1;
      if (Math.abs(dx * ux + dz * uz) / l < 0.93) continue;
      const t = Math.max(0, Math.min(1, ((x - side.ax) * dx + (z - side.az) * dz) / (l * l)));
      if (Math.abs(H(x, z) - H(side.ax + dx * t, side.az + dz * t)) < 0.3) up[i] = 1;
    }
    const spread = (v, better, rate) => { // relax along the network in both directions
      for (let pass = 0; pass < 6; pass++) { let ch = 0; for (const rev of [0, 1]) for (let q = 0; q < n; q++) { const i = rev ? n - 1 - q : q; for (const j of nb[i]) { const c = v[j] + rate * Math.hypot(X[i] - X[j], Z[i] - Z[j]); if (better(c, v[i])) { v[i] = c; ch = 1; } } } if (!ch) break; }
    };
    spread(up, (c, v) => c > v + 1e-4, -1 / 3); spread(cap, (c, v) => c < v - 1e-4, 1 / 1.8);
    for (let i = 0; i < n; i++) up[i] = Math.min(up[i], cap[i]) * KERB;
    rasterLift(T, ctx.pathGrade, up, (x, z) => cellSegs(gAll, x, z), segD, GAPMAX);
  }
  stage('sidewalk lift');
  const order = { ground: 0, turf: 1, gravel: 1, road: 2, path: 3, paver: 3, dust: 3, mark: 4 };
  function addMesh(key, b, index) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(b.pos.slice(0, b.n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(b.nor.slice(0, b.n * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(b.col.slice(0, b.n * 3), 3));
    g.setAttribute('aUv', new THREE.BufferAttribute(b.uv.slice(0, b.n * 2), 2));
    if (index) g.setIndex(new THREE.BufferAttribute(index, 1));
    const m = new THREE.Mesh(g, mats[key]);
    m.receiveShadow = true; m.renderOrder = order[key] ?? 0; m.name = 'ground-' + key;
    scene.add(m);
  }

  // ---------- terrain mesh ----------
  // node colours: base lawn, grass/wood polygons painted per node (crisp polygons would need 4 m tessellation anyway)
  const nodeCol = new Float32Array(nx * nz * 3);
  for (let k = 0; k < nx * nz; k++) { nodeCol[3 * k] = BASE.r; nodeCol[3 * k + 1] = BASE.g; nodeCol[3 * k + 2] = BASE.b; }
  const woodW = new Uint8Array(nx * nz); // forest floor weight per node
  const kindCol = { grass: GRASS, wood: WOOD };
  {
    const paint = kind => data.areas.forEach((a, i) => {
      if (a.kind !== kind) return;
      const [mnx, mnz, mxx, mxz] = ringBBox(a.outer);
      if (mxx < tb.x0 || mnx > tb.x1 || mxz < tb.z0 || mnz > tb.z1) return;
      tmpC.copy(kindCol[kind]).multiplyScalar(0.94 + hash(i + 1) * 0.12);
      rasterNodes(T, [a.outer, ...(a.holes || [])], (ii, jj) => { const k = 3 * (ii * nx + jj); nodeCol[k] = tmpC.r; nodeCol[k + 1] = tmpC.g; nodeCol[k + 2] = tmpC.b; woodW[ii * nx + jj] = kind === 'wood' ? 1 : 0; });
    });
    paint('grass'); paint('wood');
  }
  // The rendered terrain is a crack-free quadtree over the 2 m height grid: a cell splits only while some grid node is
  // further from its two triangles than that spot tolerates.
  //   lawn: +-tol.  hard = under or beside a road, path, lot or water: never more than 1.5 cm ABOVE the height field, so
  //   the decal on top is never pierced.  hidden = inside a building footprint: anything goes.
  // Nodes inside roads and paths are also dipped a few cm so big triangles pass below the decals.
  const hard = new Uint8Array(nx * nz), dip = new Float32Array(nx * nz), hidden = new Uint8Array(nx * nz);
  {
    // nodes around road / path centrelines; only the cells around each segment are visited
    const near = (grid, reach, inner, depth) => {
      for (const list of grid.values()) for (const sg of list) {
        if (sg.done) continue; sg.done = true;
        const r = sg.hw + reach, ri = sg.hw + inner;
        const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, L2 = dx * dx + dz * dz || 1;
        const j1 = Math.min(nx - 1, Math.floor((Math.max(sg.ax, sg.bx) + r - tb.x0) / cell)), i1 = Math.min(nz - 1, Math.floor((Math.max(sg.az, sg.bz) + r - tb.z0) / cell));
        for (let i = Math.max(0, Math.ceil((Math.min(sg.az, sg.bz) - r - tb.z0) / cell)); i <= i1; i++)
          for (let j = Math.max(0, Math.ceil((Math.min(sg.ax, sg.bx) - r - tb.x0) / cell)); j <= j1; j++) {
            const x = tb.x0 + j * cell - sg.ax, z = tb.z0 + i * cell - sg.az, t = Math.max(0, Math.min(1, (x * dx + z * dz) / L2));
            const d = Math.hypot(x - dx * t, z - dz * t), k = i * nx + j;
            if (d < r) hard[k] = 1;
            if (d < ri && dip[k] < depth) dip[k] = depth;
          }
      }
    };
    near(gAll, 0.9, -0.2, 0.09); near(gPath, 1.5, 0.9, 0.07);
    const gRail = mkGrid(); // track bed: grass must not cover the ballast
    for (const r of data.rail || []) if (r.pts && !r.tunnel && !r.bridge) for (let i = 0; i + 1 < r.pts.length; i++) gAdd(gRail, { ax: r.pts[i][0], az: r.pts[i][1], bx: r.pts[i + 1][0], bz: r.pts[i + 1][1], hw: 1.6 });
    near(gRail, 1.4, 0.4, 0.06);
    if (!low) { // rubble canal banks: the stone lanes drawn below need the ground to stay under them
      const gShore = mkGrid();
      for (const w of data.areas) if (w.kind === 'water' && w.id !== LOCK_AREA) for (let i = 0; i + 1 < w.outer.length; i++) { const [ax, az] = w.outer[i], [bx, bz] = w.outer[i + 1]; if (onCampus(ax, az) && ax < 0) gAdd(gShore, { ax, az, bx, bz, hw: 3 }); }
      near(gShore, 0.6, 0.2, 0.12);
    }
    for (const { r, a } of parking) rasterNodes(T, [r, ...(a.holes || [])], (i, j, x, z) => {
      const k = i * nx + j; hard[k] = 1;
      if (pointIn(x + 1.5, z, r) && pointIn(x - 1.5, z, r) && pointIn(x, z + 1.5, r) && pointIn(x, z - 1.5, r) && dip[k] < 0.08) dip[k] = 0.08;
    });
    for (const a of data.areas) if (a.kind === 'pitch' || a.kind === 'construction' || a.kind === 'wetland' || a.kind === 'pool') rasterNodes(T, [a.outer], (i, j, x, z) => {
      const k = i * nx + j, r = a.outer; hard[k] = 1;
      if (pointIn(x + 1.5, z, r) && pointIn(x - 1.5, z, r) && pointIn(x, z + 1.5, r) && pointIn(x, z - 1.5, r) && dip[k] < 0.09) dip[k] = 0.09;
    });
    for (const { ring } of waterPieces) rasterNodes(T, [ring], (i, j) => { hard[i * nx + j] = 1; });
    for (const bd of data.buildings) {
      if (bd.minHeight > 0 || !bd.outer || (ctx.claimed && ctx.claimed.has(bd.style)) || (ctx.skipBuildings && ctx.skipBuildings.has(bd.id))) continue;
      const r = bd.outer;
      rasterNodes(T, [r], (i, j, x, z) => {
        if (pointIn(x + 2, z, r) && pointIn(x - 2, z, r) && pointIn(x, z + 2, r) && pointIn(x, z - 2, r)) hidden[i * nx + j] = 1;
      });
    }
  }
  stage('terrain masks');
  {
    const HT = new Float32Array(nx * nz), Y = new Float32Array(nx * nz); // height field, rendered vertex height
    for (let i = 0, k = 0; i < nz; i++) for (let j = 0; j < nx; j++, k++) { HT[k] = H(tb.x0 + j * cell, tb.z0 + i * cell); Y[k] = HT[k] - dip[k]; }
    // perimeter min height -> far ground plane level
    let farY = 1e9;
    for (let j = 0; j < nx; j++) farY = Math.min(farY, HT[j], HT[(nz - 1) * nx + j]);
    for (let i = 0; i < nz; i++) farY = Math.min(farY, HT[i * nx], HT[i * nx + nx - 1]);
    farY -= 0.3;
    // tolerance and largest cell (in grid steps) by distance from where people go
    const LV = low ? [[0.68, 16], [2.5, 32], [4, 64]] : [[0.24, 8], [0.9, 32], [2.5, 64]];
    const inBox = (x0, z0, x1, z1, b) => x1 > b[0] && x0 < b[2] && z1 > b[1] && z0 < b[3];
    const CORE = [-520, -480, 380, 760], MAP = [B.minX - 40, B.minZ - 40, B.maxX + 40, B.maxZ + 40];
    const zone = (i, j, s) => {
      const x0 = tb.x0 + j * cell, z0 = tb.z0 + i * cell, x1 = x0 + s * cell, z1 = z0 + s * cell;
      return inBox(x0, z0, x1, z1, CORE) ? 0 : inBox(x0, z0, x1, z1, MAP) ? 1 : 2;
    };
    const fits = (i, j, w, h, zn) => { // every node of the cell close enough to its two triangles?
      const tol = LV[zn][0], hardUp = low ? (zn ? 0.14 : 0.03) : zn ? 0.1 : 0.02, hardDown = zn ? 1.2 : 0.45;
      const k00 = i * nx + j, k10 = k00 + w, k01 = k00 + h * nx, k11 = k01 + w;
      const a = Y[k00], b = Y[k10], c = Y[k01], d = Y[k11], diag = Math.abs(a - d) <= Math.abs(b - c);
      for (let y = 0; y <= h; y++) for (let x = 0, k = k00 + y * nx; x <= w; x++, k++) {
        if (hidden[k]) continue;
        const u = x / w, v = y / h;
        const p = diag ? (u >= v ? a + (b - a) * u + (d - b) * v : a + (c - a) * v + (d - c) * u)
          : (u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v));
        const e = p - HT[k];
        if (hard[k] && zn < 2) { if (e > (dip[k] ? hardUp : 3 * hardUp + 0.01) || e < -hardDown) return false; } // lawn beside a surface may sit a little higher
        else if (e > tol || e < -tol - dip[k]) return false;
      }
      return true;
    };
    const leaves = [], used = new Uint8Array(nx * nz);
    const split = (i, j, s) => {
      if (i >= nz - 1 || j >= nx - 1) return;
      const w = Math.min(s, nx - 1 - j), h = Math.min(s, nz - 1 - i), zn = zone(i, j, s);
      if (s > 1 && (s > LV[zn][1] || w < s || h < s || !fits(i, j, w, h, zn))) {
        const m = s / 2;
        split(i, j, m); split(i, j + m, m); split(i + m, j, m); split(i + m, j + m, m);
        return;
      }
      leaves.push(i, j, s);
      used[i * nx + j] = used[i * nx + j + s] = used[(i + s) * nx + j] = used[(i + s) * nx + j + s] = 1;
    };
    for (let i = 0; i < nz - 1; i += 64) for (let j = 0; j < nx - 1; j += 64) split(i, j, 64);

    const G = newBuf(), idx = [], vid = new Int32Array(nx * nz).fill(-1);
    const V = (i, j) => {
      const k = i * nx + j;
      if (vid[k] < 0) {
        vid[k] = G.n;
        const x = tb.x0 + j * cell, z = tb.z0 + i * cell, n = nrm(x, z), c3 = 3 * k;
        tmpC.setRGB(nodeCol[c3], nodeCol[c3 + 1], nodeCol[c3 + 2]);
        push(G, x, Y[k], z, n[0], n[1], n[2], tmpC, woodW[k], 0);
      }
      return vid[k];
    };
    const edge = [];
    for (let l = 0; l < leaves.length; l += 3) {
      const i = leaves[l], j = leaves[l + 1], s = leaves[l + 2];
      // boundary nodes a finer neighbour uses, walked counter-clockwise seen from above (down the west side first)
      edge.length = 0;
      for (let t = 0; t < s; t++) if (used[(i + t) * nx + j]) edge.push(i + t, j);
      for (let t = 0; t < s; t++) if (used[(i + s) * nx + j + t]) edge.push(i + s, j + t);
      for (let t = s; t > 0; t--) if (used[(i + t) * nx + j + s]) edge.push(i + t, j + s);
      for (let t = s; t > 0; t--) if (used[i * nx + j + t]) edge.push(i, j + t);
      if (edge.length === 8) {
        const p00 = V(i, j), p01 = V(i + s, j), p11 = V(i + s, j + s), p10 = V(i, j + s);
        if (Math.abs(Y[i * nx + j] - Y[(i + s) * nx + j + s]) <= Math.abs(Y[i * nx + j + s] - Y[(i + s) * nx + j])) idx.push(p00, p01, p11, p00, p11, p10);
        else idx.push(p00, p01, p10, p10, p01, p11);
        continue;
      }
      // fan from a side's only midpoint where there is one (k-2 triangles), else from a centre vertex (k triangles)
      const n = edge.length / 2, corner = e => (edge[e] === i || edge[e] === i + s) && (edge[e + 1] === j || edge[e + 1] === j + s);
      let m = -1;
      for (let e = 0; e < edge.length && m < 0; e += 2) if (!corner(e) && corner((e + edge.length - 2) % edge.length) && corner((e + 2) % edge.length)) m = e / 2;
      if (m >= 0) {
        const at = t => { const e = ((m + t) % n) * 2; return V(edge[e], edge[e + 1]); };
        for (let t = 1; t + 1 < n; t++) idx.push(at(0), at(t), at(t + 1));
      } else {
        const c = V(i + s / 2, j + s / 2);
        for (let e = 0; e < edge.length; e += 2) { const f = (e + 2) % edge.length; idx.push(c, V(edge[e], edge[e + 1]), V(edge[f], edge[f + 1])); }
      }
    }
    // skirt down to the far plane round the outer edge
    const rim = [];
    for (let j = 0; j < nx; j++) if (used[j]) rim.push(0, j);
    for (let i = 1; i < nz; i++) if (used[i * nx + nx - 1]) rim.push(i, nx - 1);
    for (let j = nx - 2; j >= 0; j--) if (used[(nz - 1) * nx + j]) rim.push(nz - 1, j);
    for (let i = nz - 2; i >= 0; i--) if (used[i * nx]) rim.push(i, 0);
    let pv = -1, pl = -1;
    for (let e = 0; e < rim.length; e += 2) {
      const v = V(rim[e], rim[e + 1]), low_ = G.n;
      tmpC.setRGB(G.col[v * 3], G.col[v * 3 + 1], G.col[v * 3 + 2]);
      push(G, G.pos[v * 3], farY - 0.3, G.pos[v * 3 + 2], 0, 1, 0, tmpC, 0, 0);
      if (pv >= 0) idx.push(pv, v, pl, v, low_, pl);
      pv = v; pl = low_;
    }
    // far plane beyond the terrain bounds
    {
      const R = 6000, cx = (tb.x0 + tb.x1) / 2, cz = (tb.z0 + tb.z1) / 2, fy = farY - 0.25, s0 = G.n;
      for (const [x, z] of [[cx - R, cz - R], [cx + R, cz - R], [cx - R, cz + R], [cx + R, cz + R]]) push(G, x, fy, z, 0, 1, 0, BASE, 0, 0);
      idx.push(s0, s0 + 2, s0 + 1, s0 + 1, s0 + 2, s0 + 3);
    }
    addMesh('ground', G, new Uint32Array(idx));
  }

  stage('terrain');
  // ---------- areas ----------
  const waterAreas = [], platforms = [];
  const fills = { parking: ['road', LOT], pitch: ['turf', C('#5f9c40')], pool: ['mark', C('#4aa6c8')], wetland: ['turf', C('#637e46')], construction: ['gravel', C('#9a8a70')], railway: ['gravel', C('#8d877c')] };
  data.areas.forEach(a => {
    if (a.kind === 'water') { if (a.id !== LOCK_AREA) waterAreas.push(a); return; }
    if (a.kind === 'platform') { platforms.push(a); return; }
    const f = fills[a.kind]; if (!f) return; // grass and wood are painted into the terrain vertex colours
    fillPoly(f[0], a.outer, a.holes, OFF.area, f[1], a.kind === 'parking' ? (low ? 0.042 : 0.028) : low ? 0.16 : 0.055);
    if (a.kind === 'pitch') pitchLines(a);
  });

  function pitchLines(a) {
    if (a.outer.length > 40) return;
    const r = a.outer;
    const [x0, z0, x1, z1] = ringBBox(r);
    if ((x1 - x0) * (z1 - z0) > 20000) return;
    const c = [...r, r[0]].map(([x, z]) => [x * 0.97 + (x0 + x1) / 2 * 0.03, z * 0.97 + (z0 + z1) / 2 * 0.03]);
    for (let i = 0; i + 1 < c.length; i++) strip('mark', c[i][0], c[i][1], c[i + 1][0], c[i + 1][1], 0.18, OFF.mark, WHITE);
  }

  stage('areas');
  // ---------- parking stalls: double rows of 2.7 x 5.5 m bays with 7 m aisles, aligned to the lot's longest edge ----------
  const stalls = ctx.parkingStalls = [];
  for (const { r, bb } of parking) {
    if ((bb[2] - bb[0]) * (bb[3] - bb[1]) > 60000 || (bb[2] - bb[0]) < 8 || (bb[3] - bb[1]) < 8) continue;
    let ux = 1, uz = 0, best = 0;
    for (let i = 0; i < r.length; i++) { const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length], L = Math.hypot(bx - ax, bz - az); if (L > best) { best = L; ux = (bx - ax) / L; uz = (bz - az) / L; } }
    const uv = r.map(([x, z]) => [x * ux + z * uz, -x * uz + z * ux]), [u0, v0, u1, v1] = ringBBox(uv);
    const W = (u, v) => [u * ux - v * uz, u * uz + v * ux];
    const clear = (u, v) => { const [x, z] = W(u, v); return pointIn(x, z, r) && !gHit(gAll, x, z, -1, 0.1); };
    for (let v = v0 + 0.4, row = 0; v + 5.3 < v1; row++, v += row % 2 ? 5.5 : 12.5) {
      const drawn = new Set();
      for (let k = 0; u0 + 0.4 + (k + 1) * 2.7 < u1; k++) {
        const a = u0 + 0.4 + k * 2.7, b = a + 2.7;
        if (![a, b].every(u => clear(u, v + 0.2) && clear(u, v + 5.2))) continue;
        for (const u of [a, b]) {
          const key = u.toFixed(1); if (drawn.has(key)) continue; drawn.add(key);
          const p = W(u, v + 0.15), q = W(u, v + 5.35); strip('mark', p[0], p[1], q[0], q[1], 0.11, OFF.mark, WHITE);
        }
        const [x, z] = W(a + 1.35, v + 2.75), f = row % 2 ? [-uz, ux] : [uz, -ux];
        stalls.push({ x, z, yaw: Math.atan2(-f[0], -f[1]) });
      }
    }
  }

  stage('stalls');
  // ---------- roads & paths ----------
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
  // a way end needs a round cap unless it runs straight into the next way, or ends on a junction of three or more
  const ends = new Map(), ekey = p => Math.round(p[0] * 2) + ',' + Math.round(p[1] * 2);
  for (const r of data.roads) {
    if (!r.pts || r.pts.length < 2 || r.bridge || r.tunnel || r.campusTunnel || !(carKinds.has(r.kind) || pathKinds.has(r.kind))) continue;
    r.pts.forEach((p, i) => {
      const k = ekey(p); let l = ends.get(k); if (!l) ends.set(k, l = []);
      for (const j of [i - 1, i + 1]) if (r.pts[j]) { const dx = r.pts[j][0] - p[0], dz = r.pts[j][1] - p[1], d = Math.hypot(dx, dz) || 1; l.push([dx / d, dz / d, carKinds.has(r.kind)]); }
    });
  }
  const needsCap = (p, car) => {
    const arms = (ends.get(ekey(p)) || []).filter(a => a[2] === car);
    if (arms.length >= 3) return false;
    return !(arms.length === 2 && arms[0][0] * arms[1][0] + arms[0][1] * arms[1][1] < -0.95);
  };
  const bridges = [];
  const streams = [];
  const lighter = C('#6c6861');
  const surfaceOf = r => {
    const s = r.surface || '';
    if (s === 'paving_stones' || (r.kind === 'pedestrian' && !s)) return ['paver', PAVE];
    if (/gravel|ground|unpaved|dirt|grass/.test(s)) return ['dust', GRAVEL];
    if (s === 'wood') return ['path', PLANK, 8]; // boards: the concrete joints every 1.5 m / 8
    if (s === 'asphalt') return ['road', APATH];
    return ['path', r.kind === 'cycleway' ? C('#b3aea4') : CONC];
  };
  data.roads.forEach(r => {
    if (!r.pts || r.pts.length < 2) return;
    if (r.bridge) bridges.push(r);            // A11 builds decks; kept for bank-collider gaps
    if (r.tunnel || r.campusTunnel || r.bridge) return;
    if (r.kind.startsWith('waterway_')) { streams.push(r); return; }
    if (r.kind === 'steps') return;           // A11 builds stairs
    if (carKinds.has(r.kind)) {
      const service = r.kind === 'service';
      ribbon('road', r.pts, effHW(r) * 2, OFF.road - (service ? 0.003 : 0), service ? lighter : ASPH, needsCap(r.pts[0], true), needsCap(r.pts[r.pts.length - 1], true), 'road');
    } else if (pathKinds.has(r.kind)) {
      const w = Math.max(r.width || 2.5, 2.8), [key, col, vScale] = surfaceOf(r), from = buf(key).n;
      for (const run of pathRuns(r.pts)) ribbon(key, run.pts, w, OFF.path, col,
        run.capStart && needsCap(run.pts[0], false), run.capEnd && needsCap(run.pts[run.pts.length - 1], false));
      if (vScale) { const b = buf(key); for (let v = from; v < b.n; v++) b.uv[v * 2 + 1] *= vScale; }
    }
  });

  stage('roads+paths');
  // ---------- road markings ----------
  const gCarr = mkGrid(); // non-service carriageway segments, to find the road under a crossing
  for (const r of data.roads) if (isCar(r) && r.kind !== 'service') {
    const hw = effHW(r);
    for (let i = 0; i + 1 < r.pts.length; i++) gAdd(gCarr, { ax: r.pts[i][0], az: r.pts[i][1], bx: r.pts[i + 1][0], bz: r.pts[i + 1][1], hw: hw + 2 });
  }
  // a marking line at lateral offset `off`; dash = [on, off] metres or null for solid. It is interpolated on the
  // carriageway's own sections, so it lies exactly on the asphalt with one quad per span.
  // Broken where it would cross another (non-parallel) road or a crosswalk.
  const LIFT = OFF.mark - OFF.road;
  function laneLine(secs, hw, off, width, color, dash, id) {
    const b = buf('mark');
    for (let i = 1; i < secs.length; i++) {
      if (!secs[i].link) continue;
      const s0 = secs[i - 1], s1 = secs[i], L = s1.d - s0.d; if (L < 1e-3) continue;
      const dir = [(s1.x - s0.x) / L, (s1.z - s0.z) / L], nc = across(s0, s1);
      const hAt = (s, o) => { // carriageway height at lateral offset o of section s
        const f = Math.max(-1, Math.min(1, o / hw));
        if (nc === 1) return s.h[0] + (s.h[2] - s.h[0]) * (f + 1) / 2;
        return f < 0 ? s.h[1] + (s.h[0] - s.h[1]) * -f : s.h[1] + (s.h[2] - s.h[1]) * f;
      };
      const P = (d, o) => {
        const t = (d - s0.d) / L, h0 = hAt(s0, o), h1 = hAt(s1, o);
        return [s0.x + (s1.x - s0.x) * t + (s0.ox + (s1.ox - s0.ox) * t) * o, h0 + (h1 - h0) * t + OFF.road + LIFT, s0.z + (s1.z - s0.z) * t + (s0.oz + (s1.oz - s0.oz) * t) * o];
      };
      // runs of this span that are painted, tested every 1.5 m
      const span_ = (a, e) => {
        const n = Math.max(1, Math.ceil((e - a) / 1.5));
        let from = -1;
        for (let k = 0; k <= n; k++) {
          let ok = false;
          if (k < n) { const m = P(a + (e - a) * (k + 0.5) / n, off); ok = !gHit(gMain, m[0], m[2], id, 0.4, dir) && !nearCross(m[0], m[2], 2.4) && !cut('mark', m[0], m[2]); }
          if (ok && from < 0) from = k;
          if (!ok && from >= 0) {
            const d0 = a + (e - a) * from / n, d1 = a + (e - a) * k / n;
            quad3(b, P(d0, off - width / 2), P(d1, off - width / 2), P(d1, off + width / 2), P(d0, off + width / 2), UP, color);
            from = -1;
          }
        }
      };
      if (!dash) span_(s0.d, s1.d);
      else {
        const per = dash[0] + dash[1];
        for (let k = Math.floor(s0.d / per); k * per < s1.d; k++) {
          const a = Math.max(s0.d, k * per), e = Math.min(s1.d, k * per + dash[0]);
          if (e - a > 0.05) span_(a, e);
        }
      }
    }
  }
  for (const r of data.roads) {
    if (!isCar(r) || r.kind === 'service' || /_link$/.test(r.kind)) continue;
    const hw = effHW(r); if (hw < 2.8) continue;
    const { secs } = sections(r.pts, hw);
    const major = /primary|secondary|trunk|motorway/.test(r.kind);
    if (major) { laneLine(secs, hw, -0.12, 0.11, YELLOW, null, r.id); laneLine(secs, hw, 0.12, 0.11, YELLOW, null, r.id); }
    else laneLine(secs, hw, 0, 0.13, YELLOW, [3, 6], r.id);
    if (r.kind !== 'residential' && !(low && !major)) for (const side of [-1, 1]) laneLine(secs, hw, side * (hw - 0.32), 0.12, WHITE, null, r.id);
    if (major && hw >= 5 && !low) for (const side of [-1, 1]) laneLine(secs, hw, side * hw * 0.5, 0.11, WHITE, [3, 6], r.id);
  }

  // stop bars + straight-ahead arrows: on the right-hand (approach) half before a stop sign or signal
  {
    const juncs = new Map(), key = p => Math.round(p[0]) + ',' + Math.round(p[1]);
    const mains = data.roads.filter(r => isCar(r) && r.kind !== 'service');
    for (const r of mains) r.pts.forEach((p, i) => {
      const k = key(p); let j = juncs.get(k); if (!j) juncs.set(k, j = { p, arms: [] });
      if (i > 0) j.arms.push({ r, i, step: -1 });
      if (i < r.pts.length - 1) j.arms.push({ r, i, step: 1 });
    });
    const J = [...juncs.values()].filter(j => j.arms.length >= 3);
    const signals = data.points.signal || [], stopPts = data.points.stop || [];
    const near = (list, p, d) => list.some(s => Math.hypot(s[0] - p[0], s[1] - p[1]) < d);
    const done = [];
    for (const j of J) {
      const signal = near(signals, j.p, 25), stop = near(stopPts, j.p, 25);
      if (!signal && !stop) continue;
      for (const { r, i, step } of j.arms) {
        const hw = effHW(r), other = Math.max(...j.arms.filter(a => a.r !== r).map(a => effHW(a.r)), 3);
        let rest = Math.min(other, 8) + 2.5, k = i, pos = null;
        while (r.pts[k + step]) { // walk away from the junction along the road
          const [ax, az] = r.pts[k], [bx, bz] = r.pts[k + step], L = Math.hypot(bx - ax, bz - az);
          if (L >= rest) { pos = { x: ax + (bx - ax) * rest / L, z: az + (bz - az) * rest / L, vx: (ax - bx) / L, vz: (az - bz) / L }; break; }
          rest -= L; k += step;
        }
        if (!pos) continue;
        const { x, z, vx, vz } = pos, rx = -vz, rz = vx; // v = direction of travel toward the junction, r = its right
        if (!signal && !near(stopPts, [x, z], 16)) continue;
        if (near(done, [x, z], 5) || cut('mark', x, z)) continue;
        done.push([x, z]);
        strip('mark', x + rx * 0.25, z + rz * 0.25, x + rx * (hw - 0.4), z + rz * (hw - 0.4), 0.45, OFF.mark, WHITE);
        if (signal && hw >= 3.4 && !/_link$/.test(r.kind)) {
          const at = (along, side) => [x - vx * along + rx * (hw * 0.5 + side), z - vz * along + rz * (hw * 0.5 + side)];
          const s0 = at(10, 0), s1 = at(8, 0); strip('mark', s0[0], s0[1], s1[0], s1[1], 0.18, OFF.mark, WHITE);
          tri(buf('mark'), at(8, -0.45), at(8, 0.45), at(6.6, 0), OFF.mark, WHITE);
        }
      }
    }
  }

  stage('markings');
  // manholes (iron cover + raised ring) along the carriageways
  if (!low) {
    const IRON = C('#3c3b3a'), RIM = C('#77736c');
    let n = 0;
    for (const r of data.roads) {
      if (!isCar(r)) continue;
      const hw = effHW(r), gap = r.kind === 'service' ? 55 : 34;
      let acc = gap * hash(r.pts.length + r.pts[0][0]);
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 1e-3) continue;
        const ux = (bx - ax) / L, uz = (bz - az) / L;
        for (; acc < L; acc += gap) {
          const side = (n++ % 2 ? 1 : -1) * hw * 0.42, x = ax + ux * acc - uz * side, z = az + uz * acc + ux * side;
          if (!onCampus(x, z) || cut('mark', x, z) || nearCross(x, z)) continue;
          const b = buf('mark'), disc = (rad, col, off) => { // octagon: 6 triangles
            const p = k => [x + Math.cos(k / 8 * 6.2832) * rad, z + Math.sin(k / 8 * 6.2832) * rad];
            for (let k = 1; k < 7; k++) tri(b, p(0), p(k), p(k + 1), off, col);
          };
          disc(0.38, RIM, OFF.mark - 0.004); disc(0.3, IRON, OFF.mark);
        }
        acc -= L;
      }
    }
  }

  // ---------- zebra crossings ----------
  {
    for (const [cx, cz] of crossPts) {
      let best = null, bd = 1e9;
      for (const sg of gCarr.get(Math.floor(cx / GC) * 100003 + Math.floor(cz / GC)) || []) {
        const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, L2 = dx * dx + dz * dz || 1, hw = sg.hw - 2;
        const t = Math.max(0, Math.min(1, ((cx - sg.ax) * dx + (cz - sg.az) * dz) / L2));
        const px = sg.ax + dx * t, pz = sg.az + dz * t, d = Math.hypot(cx - px, cz - pz) - hw;
        if (d < bd) { bd = d; const L = Math.sqrt(L2); best = { px, pz, ux: dx / L, uz: dz / L, hw }; }
      }
      if (!best || bd > 2.5) continue;
      const nxv = -best.uz, nzv = best.ux;
      for (let s = -best.hw + 0.5; s <= best.hw - 0.4; s += 1.0) {
        const x = best.px + nxv * s, z = best.pz + nzv * s;
        strip('mark', x - best.ux * 1.4, z - best.uz * 1.4, x + best.ux * 1.4, z + best.uz * 1.4, 0.5, OFF.mark, WHITE);
      }
    }
  }

  stage('manholes+zebra');
  // ---------- kerbs along campus roads and lots: battered face + top, 15 cm, dropped to 3 cm at crossings and drives ----------
  if (!/nokerb/.test(location.search)) {
    const b = buf('kerb'), DROP = 0.03;
    // edge(t, o, h): world point o metres outside the road edge at fraction t, h above it. cls(x, z): kerb height there, 0 = none
    const run = (edge, L, d, n3, cls) => {
      const n = Math.max(1, Math.round(L / 0.8)), k = [], wide = [];
      for (let i = 0; i < n; i++) { const m = edge((i + 0.5) / n, 0.12, 0); k.push(cls(m[0], m[2])); const e = edge((i + 0.5) / n, 0.6, 0); wide.push(T.liftAt(e[0], e[2]) > 0.02); }
      const at = i => { const p = k[Math.max(0, i - 1)], q = k[Math.min(n - 1, i)]; return Math.min(p || DROP, q || DROP); }; // height at the joint: tapers next to a lower or missing piece
      for (let i = 0; i < n;) {
        if (!k[i]) { i++; continue; }
        const h0 = at(i); let e = i + 1; while (e < n && k[e] && wide[e] === wide[i] && at(e) === h0 && at(e + 1) === h0) e++;
        if (at(i + 1) !== h0) e = i + 1;
        const h1 = at(e), t0 = i / n, t1 = e / n, d0 = d + L * t0, d1 = d + L * t1, back = wide[i] ? 0.95 : 0.26;
        const A = (o, h) => edge(t0, o, h), B = (o, h) => edge(t1, o, h), f0 = wide[i] ? h0 : 0, f1 = wide[i] ? h1 : 0;
        quad3(b, A(0, -0.1), B(0, -0.1), B(0.045, h1), A(0.045, h0), [-n3[0], 0.18, -n3[1]], KERBC, [d0, 0], [d1, 0], [d1, 0.25], [d0, 0.25]);
        quad3(b, A(0.045, h0), B(0.045, h1), B(0.2, h1), A(0.2, h0), UP, KERBC, [d0, 0.25], [d1, 0.25], [d1, 0.4], [d0, 0.4]);
        quad3(b, A(0.2, h0), B(0.2, h1), B(back, wide[i] ? f1 : -0.02), A(back, wide[i] ? f0 : -0.02), wide[i] ? UP : [n3[0], 0.4, n3[1]], KERBC, [d0, 0.4], [d1, 0.4], [d1, 0.6], [d0, 0.6]);
        i = e;
      }
    };
    for (const r of data.roads) {
      if (!isCar(r)) continue;
      const hw = effHW(r);
      if (!r.pts.some(p => onCampus(p[0], p[1]))) continue;
      const { secs, bevels } = sections(r.pts, hw);
      for (let i = 1; i < secs.length; i++) {
        if (!secs[i].link) continue;
        const s0 = secs[i - 1], s1 = secs[i], L = s1.d - s0.d;
        if (L < 1e-3 || !onCampus(s0.x, s0.z)) continue;
        const dir = [(s1.x - s0.x) / L, (s1.z - s0.z) / L];
        const cls = (x, z) => gHit(gAll, x, z, r.id, 0.3) || cut('road', x, z) || (r.kind === 'service' && inParking(x, z)) ? 0 : nearCross(x, z) || gHit(gPath, x, z, -1, 1.2, dir) ? DROP : KERB;
        for (const side of [-1, 1]) {
          const y0 = s0.h[side > 0 ? 2 : 0], y1 = s1.h[side > 0 ? 2 : 0], l = Math.hypot(s0.ox + s1.ox, s0.oz + s1.oz) || 1;
          const edge = (t, o, h) => { const ox = s0.ox + (s1.ox - s0.ox) * t, oz = s0.oz + (s1.oz - s0.oz) * t; return [s0.x + (s1.x - s0.x) * t + ox * (hw + o) * side, y0 + (y1 - y0) * t + h, s0.z + (s1.z - s0.z) * t + oz * (hw + o) * side]; };
          run(edge, L, s0.d, [(s0.ox + s1.ox) / l * side, (s0.oz + s1.oz) / l * side], cls);
        }
      }
      for (const [ia, ib, sg] of bevels) { // kerb top on the outer side of a sharp turn
        const side = sg > 0 ? -1 : 1, A = secs[ia], Bs = secs[ib];
        const mx = A.x + (A.ox + Bs.ox) / 2 * side * (hw + 0.1), mz = A.z + (A.oz + Bs.oz) / 2 * side * (hw + 0.1);
        if (!onCampus(A.x, A.z) || gHit(gAll, mx, mz, r.id, 0.3) || gHit(gPath, mx, mz, -1, 1) || nearCross(mx, mz)) continue;
        const kt = (s, d, h) => { const x = s.x + s.ox * d * side, z = s.z + s.oz * d * side; return [x, H(x, z) + h, z]; };
        quad3(b, kt(A, hw + 0.045, KERB), kt(A, hw + 0.26, 0), kt(Bs, hw + 0.26, 0), kt(Bs, hw + 0.045, KERB), UP, KERBC);
      }
    }
    // parking lots: the same kerb round the outline, open where a road or drive comes in, dropped at paths
    for (const { r, bb } of parking) {
      if (!onCampus((bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2)) continue;
      let area = 0; for (let i = 0; i < r.length; i++) { const a = r[i], c = r[(i + 1) % r.length]; area += a[0] * c[1] - c[0] * a[1]; }
      const s = area > 0 ? 1 : -1; let d = 0;
      for (let i = 0; i < r.length; i++) {
        const [ax, az] = r[i], [cx, cz] = r[(i + 1) % r.length], L = Math.hypot(cx - ax, cz - az); if (L < 0.3) continue;
        const ux = (cx - ax) / L, uz = (cz - az) / L, nx_ = uz * s, nz_ = -ux * s, m = Math.max(1, Math.ceil(L / 4)); // outward normal; 4 m chords follow the ground
        const cls = (x, z) => gHit(gAll, x, z, -1, 0.35) || inParking(x + nx_ * 0.3, z + nz_ * 0.3) || cut('road', x, z) ? 0 : nearCross(x, z) || gHit(gPath, x, z, -1, 1.2, [ux, uz]) ? DROP : KERB;
        for (let q = 0; q < m; q++) {
          const x0 = ax + ux * L * q / m, z0 = az + uz * L * q / m, l = L / m, y0 = H(x0, z0), y1 = H(x0 + ux * l, z0 + uz * l);
          run((t, o, h) => [x0 + ux * l * t + nx_ * o, y0 + (y1 - y0) * t + h, z0 + uz * l * t + nz_ * o], l, d, [nx_, nz_], cls); d += l;
        }
      }
    }
  }

  stage('kerbs');
  // ---------- rail (bridge/tunnel segments are A11's): ballast bed, concrete sleepers, flat-bottom rail ----------
  // Heights above ground: ballast crown 0.11, sleeper top 0.16, rail head 0.255 (station.js builds around these).
  {
    const BALLAST = C('#837c70'), TIE = C('#968d80'), RUST = C('#6a4c3c'), HEADC = C('#b9bcc0');
    const BED = [[-2.45, -0.03], [-1.65, 0.11], [1.65, 0.11], [2.45, -0.03]];
    const RAIL = [[-0.045, 0.165], [-0.036, 0.255], [0.036, 0.255], [0.045, 0.165]];
    const RC = [RUST, HEADC, RUST];
    for (const r of data.rail) {
      if (r.tunnel || r.bridge) continue;
      const { secs } = sections(r.pts, 1.6);
      for (let i = 1; i < secs.length; i++) {
        if (!secs[i].link) continue;
        const s0 = secs[i - 1], s1 = secs[i];
        if (cut('gravel', (s0.x + s1.x) / 2, (s0.z + s1.z) / 2)) continue;
        extrude(buf('gravel'), s0, s1, BED, 0, 1, BALLAST);
        for (const off of [-0.75, 0.75]) extrude(buf('steel'), s0, s1, RAIL, off, 1, RC);
      }
      let acc = 0;
      const STEP_TIE = low ? 1.3 : 0.7;
      const tie = buf('kerb');
      for (let i = 0; i < r.pts.length - 1; i++) {
        const [x0, z0] = r.pts[i], [x1, z1] = r.pts[i + 1];
        const L = Math.hypot(x1 - x0, z1 - z0); if (L < 1e-3) continue;
        const ux = (x1 - x0) / L, uz = (z1 - z0) / L;
        for (let t = acc; t < L; t += STEP_TIE) {
          const px = x0 + ux * t, pz = z0 + uz * t;
          if (cut('gravel', px, pz)) continue;
          const y = H(px, pz), P = (a, s, h) => [px + ux * a - uz * s, y + h, pz + uz * a + ux * s];
          quad3(tie, P(-0.14, -1.3, 0.16), P(0.14, -1.3, 0.16), P(0.14, 1.3, 0.16), P(-0.14, 1.3, 0.16), [0, 1, 0], TIE);
          if (low || Math.abs(pz) > 130 || Math.abs(px - 10) > 40) continue; // sleeper sides only by the station
          for (const a of [-0.14, 0.14]) quad3(tie, P(a, -1.3, 0.09), P(a, -1.3, 0.16), P(a, 1.3, 0.16), P(a, 1.3, 0.09), [ux * Math.sign(a), 0, uz * Math.sign(a)], TIE);
        }
        acc = ((acc - L) % STEP_TIE + STEP_TIE) % STEP_TIE;
      }
    }
  }

  stage('rail');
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

  // ---------- shore band along water edges (draped) ----------
  {
    const SH = C('#b3a688');
    for (const a of waterAreas) {
      const r = a.outer; if (r.length < 4) continue;
      const segs = [r[0]];
      for (const p of r) { const q = segs[segs.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= (low ? 14 : 7)) segs.push(p); }
      for (let i = 0; i < segs.length - 1; i++) {
        const [x0, z0] = segs[i], [x1, z1] = segs[i + 1];
        if (x0 < B.minX - 80 || x0 > B.maxX + 80 || z0 < B.minZ - 80 || z0 > B.maxZ + 80) continue;
        const L = Math.hypot(x1 - x0, z1 - z0) || 1, ox = -(z1 - z0) / L, oz = (x1 - x0) / L, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
        const steep = !low && onCampus(mx, mz) && Math.abs(H(mx + ox * 2, mz + oz * 2) - H(mx - ox * 2, mz - oz * 2)) > 0.8;
        if (!steep) { strip('gravel', x0, z0, x1, z1, 3.5, 0.02, SH); continue; }
        for (const o of [-2.4, -1.2, 0, 1.2, 2.4]) strip('gravel', x0 + ox * o, z0 + oz * o, x1 + ox * o, z1 + oz * o, 1.25, 0.03, SH); // rubble bank: narrow lanes follow the slope
      }
    }
  }

  stage('platforms+shore');
  // ---------- flush merged buffers: one mesh per material (src/chunk.js splits them for culling) ----------
  for (const [key, b] of bufs) if (b.n) addMesh(key, b);
  if (platGeos.length) {
    const g = platGeos.length > 1 ? mergeSimple(platGeos) : platGeos[0];
    const n = g.attributes.position.count;
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(0.62), 3));
    g.setAttribute('aUv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
    const m = new THREE.Mesh(g, surface('slab', 'sidewalk', 0, { roughness: 0.9 }));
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

  stage('flush');
  // ---------- water: rippled normals, fresnel sky reflection, darker deep colour ----------
  const waves = waveTexture(THREE), uTime = { value: 0 };
  const waterMat = new THREE.MeshStandardMaterial({ color: '#21454b', roughness: 0.12, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  // the environment map (sky.js, medium/high) already reflects; without it the analytic sky does all the work
  const skyAmt = { value: scene.environment && Q.reflections !== false ? 0.45 : 1.0 };
  waterMat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uWave: { value: waves }, uTime, uSkyAmt: skyAmt });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;\nuniform sampler2D uWave; uniform float uTime, uSkyAmt;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec2 wq = vWp.xz;
vec2 sl = (texture2D(uWave, wq/9.0 + uTime*vec2(0.021, 0.013)).rg - 0.5) + (texture2D(uWave, wq.yx/23.0 - uTime*vec2(0.009, 0.016)).rg - 0.5);
sl *= 0.22 / (1.0 + length(vViewPosition)*0.012);
vec3 wn = normalize(vec3(-sl.x, 1.0, -sl.y));
normal = normalize((viewMatrix*vec4(wn, 0.0)).xyz);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ vec3 V = normalize(cameraPosition - vWp); vec3 R = reflect(-V, wn);
  float F = 0.03 + 0.97*pow(1.0 - clamp(dot(V, wn), 0.0, 1.0), 4.0);
  vec3 sky = mix(vec3(0.52,0.64,0.74), vec3(0.11,0.27,0.54), clamp(R.y*1.6, 0.0, 1.0));
  totalEmissiveRadiance += sky * F * uSkyAmt + vec3(0.004, 0.018, 0.02); }`);
  };
  const wpos = [];
  const WOFF = 0.07;
  for (const { ring, y } of waterPieces) {
    const o = cleanRing(ring); if (o.length < 3) continue;
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(o, [])) {
      // (x,-z) -> world (x, y, z); orientation chosen so the normal faces up
      let t = [o[i], o[j], o[k]].map(p => [p.x, -p.y]);
      if ((t[1][1] - t[0][1]) * (t[2][0] - t[0][0]) - (t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) < 0) t = [t[0], t[2], t[1]];
      for (const [x, z] of t) wpos.push(x, y + WOFF, z);
    }
  }
  for (const r of streams) if (r.kind === 'waterway_stream') { // small streams, draped
    const hw = Math.max(r.width || 2, 1.5) / 2, { secs } = sections(r.pts, hw);
    const P = (s, f) => { const x = s.x + s.ox * hw * f, z = s.z + s.oz * hw * f; return [x, H(x, z) + 0.04, z]; };
    for (let i = 1; i < secs.length; i++) if (secs[i].link) {
      const a = P(secs[i - 1], -1), b = P(secs[i - 1], 1), c = P(secs[i], -1), d = P(secs[i], 1);
      wpos.push(...a, ...b, ...c, ...c, ...b, ...d);
    }
  }
  if (wpos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3));
    const n = []; for (let i = 0; i < wpos.length / 3; i++) n.push(0, 1, 0);
    g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    const m = new THREE.Mesh(g, waterMat);
    m.receiveShadow = true; m.renderOrder = 1; m.name = 'ground-water';
    ctx.waterMaterial = waterMat; // shared with locks.js (lock chambers)
    scene.add(m);
    onUpdate((dt, t) => { uTime.value = t; });
  }

  stage('water');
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
  stage('colliders');
}
