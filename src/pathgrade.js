// Round 9 (ground agent). Grades every footway / cycleway / path like a road: level across, smooth along, soft banks.
// Why paths had lumps: (1) 9-13 m wide corridors cut for stair flights ran through the paths beside them, (2) the graded
// band of a road cut into a path next to it, (3) paths along a bank lay on the bank's cross slope (canal path), (4) lidar noise.
// So: solve ONE height profile over the whole path network (junctions share a node, so they meet flush), aimed at the raw
// lidar where a stair corridor spoilt the ground and at the prepared ground elsewhere, pinned at stair ends, bridge ends,
// road edges, underpasses and ctx.levelPins; then write it into the height grid. Called from ground.js afterPrepare.
import { pip } from './geom.js';
import { LOCK_WAYS } from './locks.js';

const PATHS = new Set(['footway', 'path', 'pedestrian', 'cycleway']);
const STEP = 2, LAMBDA = 47, TOL = 1e-7;
const STATION_WAYS = new Set([1223916707, 29570197, 1036402611]); // structures.js planStation shapes these ramps itself
const smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
export const pathWidth = r => Math.max(r.width || 2.5, 2.8);

function segGrid(size = 8) { // uniform grid of tagged segments
  const m = new Map();
  return {
    add(ax, az, bx, bz, r, o) {
      const s = { ax, az, dx: bx - ax, dz: bz - az, r, o }; s.L2 = s.dx * s.dx + s.dz * s.dz || 1;
      for (let i = Math.floor((Math.min(ax, bx) - r) / size); i <= Math.floor((Math.max(ax, bx) + r) / size); i++)
        for (let j = Math.floor((Math.min(az, bz) - r) / size); j <= Math.floor((Math.max(az, bz) + r) / size); j++) { const k = i * 100003 + j; let l = m.get(k); if (!l) m.set(k, l = []); l.push(s); }
    },
    line(pts, r, o) { for (let i = 0; i + 1 < pts.length; i++) this.add(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], r, o); },
    each(x, z, f) { // f(object, distance, t along the segment)
      const l = m.get(Math.floor(x / size) * 100003 + Math.floor(z / size)); if (!l) return;
      for (const s of l) {
        const px = x - s.ax, pz = z - s.az; let t = (px * s.dx + pz * s.dz) / s.L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = px - s.dx * t, ez = pz - s.dz * t, d2 = ex * ex + ez * ez;
        if (d2 <= s.r * s.r) f(s.o, Math.sqrt(d2), t);
      }
    },
  };
}

let graded = null; // the height grid right after main.js graded roads and rail, before any module reshaped it
export function snapshot(T) { graded = T.grid.h.slice(); }

function solve(arms, target, W) { // a function of its own so it gets optimised
  const n = target.length, start = new Int32Array(n + 1); for (let i = 0; i < n; i++) start[i + 1] = start[i] + arms[i].length;
  const adj = new Int32Array(start[n]), diag = new Float64Array(n); arms.forEach((l, i) => { adj.set(l, start[i]); if (l.length > 1) { diag[i] += l.length ** 2; for (const j of l) diag[j]++; } });
  const y = Float64Array.from(target), q = new Float64Array(n), r = new Float64Array(n), p = new Float64Array(n), pre = Float64Array.from(W, (w, i) => 1 / (w + LAMBDA * diag[i]));
  mulA(n, start, adj, W, y, q); let rz = 0; for (let i = 0; i < n; i++) { r[i] = W[i] * target[i] - q[i]; p[i] = r[i] * pre[i]; rz += r[i] * p[i]; }
  const stop = rz * TOL; let it = 0;
  for (; it < 250 && rz > stop; it++) { mulA(n, start, adj, W, p, q); rz = cgStep(n, y, r, p, q, pre, rz); }
  return { y, it };
}
function mulA(n, start, adj, W, v, out) {
  for (let i = 0; i < n; i++) out[i] = W[i] * v[i];
  for (let i = 0; i < n; i++) {
    const a = start[i], b = start[i + 1], d = b - a; if (d < 2) continue;
    let s = -d * v[i]; for (let k = a; k < b; k++) s += v[adj[k]];
    s *= LAMBDA; out[i] -= d * s; for (let k = a; k < b; k++) out[adj[k]] += s;
  }
}
function cgStep(n, y, r, p, q, pre, rz) {
  let pq = 0; for (let i = 0; i < n; i++) pq += p[i] * q[i];
  const a = rz / pq; let next = 0; for (let i = 0; i < n; i++) { y[i] += a * p[i]; const e = r[i] -= a * q[i]; next += e * e * pre[i]; }
  const b = next / rz; for (let i = 0; i < n; i++) p[i] = r[i] * pre[i] + b * p[i];
  return next;
}

// Returns a Uint8Array over the grid nodes: 1 = on or beside a graded path (the lawn smoother leaves those alone).
// pre = the height grid as the modules' prepares left it (before ground.js relaxed the roads).
export function gradePaths(ctx, { isCar, water = [], pre: prep }) {
  const T = ctx.terrain, { h, nx, nz, x0, z0, cell } = T.grid, H = T.heightAt, data = ctx.data;
  const own = ctx.ownWays || new Set(), pins = ctx.levelPins || [], S = ctx.structures || {}, plans = S.plans || [], flights = S.flights || [];
  const inside = (x, z) => x > T.bounds.x0 + 4 && x < T.bounds.x1 - 4 && z > T.bounds.z0 + 4 && z < T.bounds.z1 - 4;
  const mine = r => PATHS.has(r.kind) && !r.bridge && !r.tunnel && !r.campusTunnel && !r.tunnelKind && !LOCK_WAYS.has(r.id) && !own.has(r.id) && !STATION_WAYS.has(r.id) && r.pts.length > 1;

  // ---- what shaped the ground around here
  const cars = segGrid(), stairs = segGrid(), pads = segGrid(), keep = segGrid(), hold = segGrid();
  for (const r of data.roads) {
    if (isCar(r)) cars.line(r.pts, (r.width || 6) / 2 + 3.5, r);
    else if (LOCK_WAYS.has(r.id)) hold.line(r.pts, 11, 0);
    else if (own.has(r.id) || STATION_WAYS.has(r.id)) hold.line(r.pts, (r.width || 2.5) / 2 + 1.6, 0);
    if (r.bridge && !r.campusTunnel) keep.line(r.pts, (r.width || 3) / 2 + 2.5, 5);
  }
  for (const r of data.rail || []) if (r.pts && !r.tunnel) { keep.line(r.pts, 4, 20); if (!r.bridge) hold.line(r.pts, 3.2, 0); }
  for (const p of plans) { keep.line([p.A0, p.F0, p.F1, p.A1], 4, 30); hold.line([p.A0, p.F0, p.F1, p.A1], 4, 0); }
  for (const f of flights) {
    for (const p of f.pieces) { stairs.add(p.x0, p.z0, p.x1, p.z1, Math.max(f.w + 6, 10) / 2 + 4.5, f); hold.add(p.x0, p.z0, p.x1, p.z1, f.w / 2 + 0.6, p); }
    f.pads.forEach((p, i) => { // the outer half of each apron, and the level strip carved beyond it
      const a = i ? [p.x0, p.z0] : [p.x1, p.z1], s = i ? 1 : -1;
      pads.add(a[0], a[1], a[0] + p.dx * s * 2.5, a[1] + p.dz * s * 2.5, f.w / 2 + 0.8, p);
      stairs.add(a[0], a[1], a[0] + p.dx * s * 7.5, a[1] + p.dz * s * 7.5, f.w / 2 + 2.5, f);
    });
  }
  const grid = g => (x, z) => { // bilinear
    const fx = (x - x0) / cell, fz = (z - z0) / cell, j = Math.max(0, Math.min(nx - 2, Math.floor(fx))), i = Math.max(0, Math.min(nz - 2, Math.floor(fz))), u = fx - j, v = fz - i, k = i * nx + j;
    return (g[k] * (1 - u) + g[k + 1] * u) * (1 - v) + (g[k + nx] * (1 - u) + g[k + nx + 1] * u) * v;
  };
  const before = graded ? grid(graded) : H, prepared = prep ? grid(prep) : H;
  // raised podiums (structures.js features) stand level with the flights that climb them; the walk has to arrive at that level
  const podiums = (S.feats || []).filter(f => f.kind === 'raised_plaza').map(f => {
    const tops = flights.filter(l => { const p = l.pads[1]; return pip(p.x0, p.z0, f.pts) || f.pts.some(q => Math.hypot(q[0] - p.x0, q[1] - p.z0) < 3.5); });
    return tops.length ? { ring: f.pts, y: tops.reduce((a, l) => a + l.highY, 0) / tops.length } : null;
  }).filter(Boolean);
  const pinAt = (x, z) => {
    for (const p of podiums) if (pip(x, z, p.ring) || pip(x + 1, z, p.ring) || pip(x - 1, z, p.ring) || pip(x, z + 1, p.ring) || pip(x, z - 1, p.ring)) return p.y;
    for (const p of pins) if (pip(x, z, p.ring)) return p.y; return null; };

  // ---- network: chains between junctions, sampled evenly (about one sample per 2 m grid cell); junction samples are shared
  const key = p => Math.round(p[0] * 20) + ',' + Math.round(p[1] * 20), uses = new Map(), ways = data.roads.filter(mine);
  for (const r of ways) r.pts.forEach((p, i) => { const k = key(p); uses.set(k, (uses.get(k) || 0) + (i === 0 || i === r.pts.length - 1 ? 2 : 1)); });
  const X = [], Z = [], chains = [], node = new Map(), nb = [];
  const add = (x, z) => { X.push(x); Z.push(z); nb.push([]); return X.length - 1; };
  const shared = p => { const k = key(p); let n = node.get(k); if (n === undefined) node.set(k, n = add(p[0], p[1])); return n; };
  for (const r of ways) {
    let from = 0;
    for (let i = 1; i < r.pts.length; i++) {
      if (i < r.pts.length - 1 && uses.get(key(r.pts[i])) < 2) continue;
      const pts = r.pts.slice(from, i + 1); from = i;
      if (!pts.some(p => inside(p[0], p[1]))) continue;
      const acc = [0]; for (let k = 1; k < pts.length; k++) acc.push(acc[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
      const L = acc[acc.length - 1]; if (L < 0.05) continue;
      const m = Math.max(1, Math.round(L / STEP)), ids = [shared(pts[0])];
      for (let q = 1, a = 0; q < m; q++) {
        const s = L * q / m; while (acc[a + 1] < s) a++;
        const t = (s - acc[a]) / (acc[a + 1] - acc[a] || 1); ids.push(add(pts[a][0] + (pts[a + 1][0] - pts[a][0]) * t, pts[a][1] + (pts[a + 1][1] - pts[a][1]) * t));
      }
      ids.push(shared(pts[pts.length - 1]));
      for (let q = 1; q < ids.length; q++) if (ids[q] !== ids[q - 1]) { nb[ids[q]].push(ids[q - 1]); nb[ids[q - 1]].push(ids[q]); }
      chains.push({ pts, acc, L, m, ids, w: pathWidth(r) });
    }
  }
  const n = X.length, target = new Float64Array(n), W = new Float64Array(n);

  // ---- target height and weight per sample
  const hNow = Float64Array.from(X, (x, i) => H(x, Z[i])), hRaw = Float64Array.from(X, (x, i) => T.rawAt(x, Z[i])), med = new Float64Array(16);
  const around = (i, hs) => { // median ground level over ~15 m of path: keeps the shelf search off a ditch or a wall top
    let c = 0; const l = nb[i];
    const put = v => { let k = c++; while (k > 0 && med[k - 1] > v) { med[k] = med[k - 1]; k--; } med[k] = v; };
    put(hs[i]);
    for (let e = 0; e < 2 && e < l.length; e++) for (let a = i, b = l[e], k = 0; k < 4; k++) { put(hs[b]); const m = nb[b]; if (m.length !== 2) break; const o = m[0] === a ? m[1] : m[0]; a = b; b = o; }
    return med[c >> 1];
  };
  for (let i = 0; i < n; i++) {
    const x = X[i], z = Z[i]; let w = 1, y = null, chewed = false, near = 1e9;
    stairs.each(x, z, () => { chewed = true; });
    cars.each(x, z, (r, d) => { near = Math.min(near, d - (r.width || 6) / 2); });
    // ground only touched by a stair corridor or a road's graded band: the lidar knows better. Anything else is deliberate.
    const asIs = hNow[i], f = chewed || Math.abs(prepared(x, z) - before(x, z)) < 0.03 || asIs < hRaw[i] - 3 ? T.rawAt : H; // 3 m: a lock chamber
    const mid = around(i, f === H ? hNow : hRaw);
    // OSM lines sit up to 2-3 m off the real path: take the height of the flattest spot across, i.e. the path's own shelf
    const a = nb[i][0], b = nb[i][1] ?? i; let ux = X[b] - X[a ?? i], uz = Z[b] - Z[a ?? i]; const l = Math.hypot(ux, uz) || 1; ux /= l; uz /= l;
    let best = 1e9; for (const o of [0, -1.2, 1.2, -2.4, 2.4]) {
      const cx = x - uz * o, cz = z + ux * o, at = f(cx, cz), c = Math.abs(f(cx - uz * 1.2, cz + ux * 1.2) - f(cx + uz * 1.2, cz - ux * 1.2)) + 0.12 * Math.abs(o) + (at < mid ? 1.2 : 0.2) * Math.abs(at - mid); // the walk is on top of a bank or wall far more often than in the pit below
      if (c < best) { best = c; y = at; }
    }
    if (near < 2.2) { // crossing a carriageway / sidewalk beside one; not a path along the top of a loading dock's wall
      const g = chewed ? before(x, z) : H(x, z);
      if (near < 0.4) { y = g; w = 25; } else if (Math.abs(g - y) < 0.7 && Math.abs(g - mid) < 1) { y = g; w = 6; }
    }
    const kept = chewed ? before(x, z) : f === H ? asIs : f(x, z) < asIs + 3 ? asIs : f(x, z);
    keep.each(x, z, q => { y = kept; w = Math.max(w, q); });
    hold.each(x, z, () => { y = kept; w = Math.max(w, 20); });
    let pd = 1e9; pads.each(x, z, (p, d) => { if (d < pd && Math.abs(p.y - T.rawAt(x, z)) < 1.6) { // a flight planned metres off the lidar must not drag the path along
      pd = d; y = p.y; w = 60; } });
    const lv = pinAt(x, z); if (lv !== null) { y = lv; w = 60; }
    target[i] = y; W[i] = w;
  }

  // ---- minimise sum W (h - target)^2 + LAMBDA (graph Laplacian h)^2 : conjugate gradient, Jacobi preconditioned
  // At a junction a steep arm (a bank or missing steps, > 25 %) must not bend the flat path it leaves: leave it out of the sum.
  const slope = (i, j) => { let a = i, b = j, k = 1; for (; k < 5 && nb[b].length === 2; k++) { const c = nb[b][0] === a ? nb[b][1] : nb[b][0]; a = b; b = c; } return Math.abs(target[b] - target[i]) / (k * STEP); };
  const arms = nb.map((l, i) => { if (l.length < 3) return l; const f = l.filter(j => slope(i, j) < 0.25); return f.length >= 2 ? f : l; });
  const { y, it } = solve(arms, target, W);

  // ---- into the grid: nearest point of every chain within reach; the closest path wins, equal distances average
  const CORE = 1.8, MAXB = 5, sumG = new Float32Array(nx * nz), sumH = new Float32Array(nx * nz), dist = new Float32Array(nx * nz).fill(99), touched = [];
  const cd = new Float32Array(nx * nz), cs = new Float32Array(nx * nz), stamp = new Int32Array(nx * nz); let id = 0;
  for (const c of chains) {
    id++; const hw = c.w / 2, reach = hw + CORE + MAXB, R2 = reach * reach, list = [];
    for (let a = 0; a + 1 < c.pts.length; a++) {
      const [ax, az] = c.pts[a], [bx, bz] = c.pts[a + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const j0 = Math.max(1, Math.ceil((Math.min(ax, bx) - reach - x0) / cell)), j1 = Math.min(nx - 2, Math.floor((Math.max(ax, bx) + reach - x0) / cell));
      const i0 = Math.max(1, Math.ceil((Math.min(az, bz) - reach - z0) / cell)), i1 = Math.min(nz - 2, Math.floor((Math.max(az, bz) + reach - z0) / cell));
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const x = x0 + j * cell - ax, z = z0 + i * cell - az, q = (x * dx + z * dz) / L2, t = q < 0 ? 0 : q > 1 ? 1 : q, ex = x - dx * t, ez = z - dz * t, d2 = ex * ex + ez * ez;
        if (d2 > R2) continue;
        const k = i * nx + j; if (stamp[k] !== id) { stamp[k] = id; cd[k] = 1e9; list.push(k); }
        if (d2 < cd[k]) { cd[k] = d2; cs[k] = c.acc[a] + (c.acc[a + 1] - c.acc[a]) * t; }
      }
    }
    for (const k of list) {
      const d = Math.max(0, Math.sqrt(cd[k]) - hw), f = cs[k] / c.L * c.m, i = Math.min(c.m - 1, Math.floor(f)), u = f - i, v = y[c.ids[i]] * (1 - u) + y[c.ids[i + 1]] * u, g = 1 / (d * d * d * d + 0.06);
      if (dist[k] === 99) touched.push(k);
      sumG[k] += g; sumH[k] += g * v; if (d < dist[k]) dist[k] = d;
    }
  }
  const wet = new Uint8Array(nx * nz);
  for (const { ring } of water) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, z] of ring) { a = Math.min(a, x); b = Math.min(b, z); c = Math.max(c, x); d = Math.max(d, z); }
    for (let i = Math.max(0, Math.ceil((b - z0) / cell)); i <= Math.min(nz - 1, (d - z0) / cell); i++) for (let j = Math.max(0, Math.ceil((a - x0) / cell)); j <= Math.min(nx - 1, (c - x0) / cell); j++) if (!wet[i * nx + j] && dist[i * nx + j] < 99 && pip(x0 + j * cell, z0 + i * cell, ring)) wet[i * nx + j] = 1; }
  const near = new Uint8Array(nx * nz);
  for (const k of touched) {
    const x = x0 + (k % nx) * cell, z = z0 + Math.floor(k / nx) * cell, d = dist[k], v = sumH[k] / sumG[k], dh = Math.abs(v - h[k]);
    let s = d <= CORE ? 1 : 1 - smooth((d - CORE) / Math.max(3, Math.min(MAXB, 2.2 * dh)));
    if (s <= 0) continue;
    if (d < CORE + 1) near[k] = 1;
    if (dh < 0.01) continue; // already there
    if (wet[k] && d > CORE + 0.6) continue; // the canal wall stands at the edge of the path, not under it
    cars.each(x, z, (r, q) => { const e = q - (r.width || 6) / 2; /* a path on the wall itself may reach 0.6 m in */ s = Math.min(s, dh > 0.7 ? smooth((e + (d < 0.6 ? 0.6 : -0.1)) / 0.8) : smooth((e - 0.2) / 1.4)); }); // > 0.7 m apart: a wall between them
    hold.each(x, z, (o, q, t) => { if (!o || (t > 0 && t < 1 && Math.abs(v - o.y0 - (o.y1 - o.y0) * t) > 0.45)) s = 0; }); // on a flight, except where the path runs past its top or foot
    h[k] += (v - h[k]) * s;
  }
  // Stair aprons were sloped to meet the ground as it was before this grading: let their outer ends meet it now
  // (same rule as structures.js carveFlights; its afterPrepare and build read pad.yo).
  for (const f of flights) f.pads.forEach((pad, i) => {
    const k = Math.min(2.2, Math.hypot(pad.x1 - pad.x0, pad.z1 - pad.z0)), e = i ? [pad.x0 + pad.dx * k, pad.z0 + pad.dz * k] : [pad.x1 - pad.dx * k, pad.z1 - pad.dz * k], t = H(e[0], e[1]) + 0.04;
    let wall = false; for (let q = 0; q < n && !wall; q++) { const a = X[q] - e[0], b = Z[q] - e[1]; wall = a * a + b * b < 15 && Math.abs(y[q] - pad.y) > 0.7; }
    if (wall && k > 1) { // a walk at another level runs past right there: a short apron, so its ground isn't cut away
      if (i) { pad.x1 = pad.x0 + pad.dx; pad.z1 = pad.z0 + pad.dz; } else { pad.x0 = pad.x1 - pad.dx; pad.z0 = pad.z1 - pad.dz; }
      if (pad.yo !== undefined) pad.yo = pad.y;
    } else if (pad.yo !== undefined) pad.yo = t < pad.y - 0.05 && t > pad.y - 0.5 ? t : pad.y;
  });
  T.protect(near);
  ctx.pathGrade = { samples: n, chains, nb, iterations: it, height: y, X, Z, target, W }; // ground.js build: raised sidewalks; tools: debug
  return near;
}

// Turns the lift per path sample into terrain's fine layer (a function of its own: inside ground.js' huge build() it never got optimised).
// Covers the path plus the strip up to the road edge when that is at most `gapMax` wide.
export function rasterLift(T, { X, Z, chains }, up, roadsNear, segD, gapMax) {
  const { nx, nz, x0, z0, cell } = T.grid;
  const SUB = 6, M = SUB + 1, index = new Int32Array(nx * nz).fill(-1), st = cell / SUB; let data_ = new Float32Array(1 << 18), used = 0;
  for (const c of chains) for (let q = 0; q < c.m; q++) {
    const a = c.ids[q], b = c.ids[q + 1], la = up[a], lb = up[b]; if (la + lb < 0.005) continue;
    const dx = X[b] - X[a], dz = Z[b] - Z[a], L2 = dx * dx + dz * dz || 1, hw = c.w / 2, r = hw + gapMax + 0.1, mx = (X[a] + X[b]) / 2, mz = (Z[a] + Z[b]) / 2;
    const roads = roadsNear(mx, mz).filter(sg => segD(sg, mx, mz) < r + 1.2);
    const j0 = Math.floor((Math.min(X[a], X[b]) - r - x0) / cell), j1 = Math.floor((Math.max(X[a], X[b]) + r - x0) / cell), i0 = Math.floor((Math.min(Z[a], Z[b]) - r - z0) / cell), i1 = Math.floor((Math.max(Z[a], Z[b]) + r - z0) / cell);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const qx = x0 + (j + 0.5) * cell - X[a], qz = z0 + (i + 0.5) * cell - Z[a], w = Math.max(0, Math.min(1, (qx * dx + qz * dz) / L2)), ex = qx - dx * w, ez = qz - dz * w;
      if (ex * ex + ez * ez > (r + 1.42) ** 2) continue;
      let o = index[i * nx + j];
      for (let v = 0; v < M; v++) for (let u = 0; u < M; u++) {
        const x = x0 + j * cell + u * st, z = z0 + i * cell + v * st, t = Math.max(0, Math.min(1, ((x - X[a]) * dx + (z - Z[a]) * dz) / L2));
        const fx = x - X[a] - dx * t, fz = z - Z[a] - dz * t, d = Math.sqrt(fx * fx + fz * fz) - hw; if (d > gapMax) continue;
        const y = la + (lb - la) * t; if (o >= 0 && data_[o + v * M + u] >= y) continue; // a neighbouring span already covers it
        let e = 1e9; for (let g = 0; g < roads.length; g++) { const s = segD(roads[g], x, z); if (s < e) e = s; }
        if (e < 0.12 || (d > 0.12 && e > gapMax + 0.1)) continue;
        if (o < 0) { if (used + M * M > data_.length) { const g = new Float32Array(data_.length * 2); g.set(data_); data_ = g; } o = index[i * nx + j] = used; used += M * M; }
        data_[o + v * M + u] = y;
      }
    }
  }
  T.setLift(index, data_.slice(0, used), SUB);
}
