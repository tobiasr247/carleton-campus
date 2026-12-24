// Orchestrator-owned. Terrain height field from data/terrain.json (built by tools/terrain.py from
// City of Ottawa 2 m contours + LOD1 building bases). y = elevation above `datum` (metres ASL).
// ctx.terrain = { heightAt(x,z), minUnder(ring), maxUnder(ring), datum, cell, flatten(ring, y) }

import { pip } from './geom.js';
export async function loadTerrain(url = 'data/terrain.json') {
  const t = await (await fetch(url)).json();
  const bin = atob(t.h);
  const n = t.nx * t.nz;
  const h = new Float32Array(n);
  for (let i = 0; i < n; i++) h[i] = (bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8)) * t.scale;
  const { x0, z0, cell, nx, nz } = t;
  const raw = h.slice(); // the untouched lidar: what the ground really does, whatever the modules carve later

  function sample(h, x, z) {
    let fx = (x - x0) / cell, fz = (z - z0) / cell;
    fx = Math.min(Math.max(fx, 0), nx - 1.001); fz = Math.min(Math.max(fz, 0), nz - 1.001);
    const j = Math.floor(fx), i = Math.floor(fz), u = fx - j, v = fz - i, k = i * nx + j;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + nx] * (1 - u) + h[k + nx + 1] * u) * v;
  }
  const baseAt = (x, z) => sample(h, x, z), rawAt = (x, z) => sample(raw, x, z);
  // Sidewalks beside a kerb stand 15 cm above the road. The 2 m grid can't hold that edge, so ground.js (first build) hands over
  // a fine layer: index[cell] = start of (SUB+1)^2 heights to add inside that cell, or -1. heightAt = grid + lift.
  let lift = null;
  const setLift = (index, data, sub) => { lift = { index, data, sub }; };
  function liftAt(x, z) {
    if (!lift) return 0;
    const fx = (x - x0) / cell, fz = (z - z0) / cell, j = Math.floor(fx), i = Math.floor(fz);
    if (j < 0 || i < 0 || j >= nx - 1 || i >= nz - 1) return 0;
    const o = lift.index[i * nx + j]; if (o < 0) return 0;
    const S = lift.sub, d = lift.data, u = (fx - j) * S, v = (fz - i) * S, a = Math.min(S - 1, u | 0), b = Math.min(S - 1, v | 0), p = u - a, q = v - b, k = o + b * (S + 1) + a;
    return (d[k] * (1 - p) + d[k + 1] * p) * (1 - q) + (d[k + S + 1] * (1 - p) + d[k + S + 2] * p) * q;
  }
  const heightAt = (x, z) => lift ? sample(h, x, z) + liftAt(x, z) : sample(h, x, z);
  // Sample a ring's vertices, edge midpoints and centroid.
  function samples(ring) {
    const out = [];
    let cx = 0, cz = 0;
    for (let a = 0; a < ring.length; a++) {
      const [x1, z1] = ring[a], [x2, z2] = ring[(a + 1) % ring.length];
      out.push(heightAt(x1, z1), heightAt((x1 + x2) / 2, (z1 + z2) / 2));
      cx += x1; cz += z1;
    }
    out.push(heightAt(cx / ring.length, cz / ring.length));
    return out;
  }
  const minUnder = (ring) => Math.min(...samples(ring));
  const maxUnder = (ring) => Math.max(...samples(ring));

  // Flatten the height field inside a polygon to y (e.g. plazas, sports fields, water surfaces).
  // Must be called before modules sample heights (main.js calls it for water during load).
  function flatten(ring, y, feather = 0) {
    let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
    for (const [x, z] of ring) { mnx = Math.min(mnx, x); mxx = Math.max(mxx, x); mnz = Math.min(mnz, z); mxz = Math.max(mxz, z); }
    const j0 = Math.max(0, Math.floor((mnx - feather - x0) / cell)), j1 = Math.min(nx - 1, Math.ceil((mxx + feather - x0) / cell));
    const i0 = Math.max(0, Math.floor((mnz - feather - z0) / cell)), i1 = Math.min(nz - 1, Math.ceil((mxz + feather - z0) / cell));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const x = x0 + j * cell, z = z0 + i * cell;
      if (inside(x, z, ring)) h[i * nx + j] = y;
    }
  }
  // Carve/raise a corridor along a polyline to a linear profile y0 -> y1 (underpasses, ramps, rail beds).
  // width = full corridor width; `blend` extra metres each side ease back to the original terrain.
  function carveLine(pts, width, y0, y1, blend = 6) {
    let total = 0; const seg = [];
    for (let a = 0; a < pts.length - 1; a++) { const l = Math.hypot(pts[a + 1][0] - pts[a][0], pts[a + 1][1] - pts[a][1]); seg.push(l); total += l; }
    const reach = width / 2 + blend;
    let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
    for (const [x, z] of pts) { mnx = Math.min(mnx, x); mxx = Math.max(mxx, x); mnz = Math.min(mnz, z); mxz = Math.max(mxz, z); }
    const j0 = Math.max(0, Math.floor((mnx - reach - x0) / cell)), j1 = Math.min(nx - 1, Math.ceil((mxx + reach - x0) / cell));
    const i0 = Math.max(0, Math.floor((mnz - reach - z0) / cell)), i1 = Math.min(nz - 1, Math.ceil((mxz + reach - z0) / cell));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const x = x0 + j * cell, z = z0 + i * cell;
      let best = Infinity, along = 0, acc = 0;
      for (let a = 0; a < pts.length - 1; a++) {
        const [ax, az] = pts[a], [bx, bz] = pts[a + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
        const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
        if (d < best) { best = d; along = acc + seg[a] * t; }
        acc += seg[a];
      }
      if (best > reach) continue;
      const target = y0 + (y1 - y0) * (total ? along / total : 0);
      const k = best <= width / 2 ? 1 : 1 - (best - width / 2) / blend;
      const s = k * k * (3 - 2 * k);
      h[i * nx + j] = h[i * nx + j] * (1 - s) + target * s;
    }
  }
  // Grade a road: level side to side, long profile = the ground under its centreline, smoothed over ~±12 m.
  // Cells within width/2 take the profile height; `blend` metres beyond ease back to the terrain.
  function gradeRoad(pts, width, blend = 4) {
    if (pts.length < 2) return;
    const STEP = 2, prof = [], acc = [0];
    for (let a = 0; a < pts.length - 1; a++) acc.push(acc[a] + Math.hypot(pts[a + 1][0] - pts[a][0], pts[a + 1][1] - pts[a][1]));
    const total = acc[acc.length - 1];
    if (total < 1) return;
    const at = (s) => { // point at arc length s
      let a = 0; while (a < pts.length - 2 && acc[a + 1] < s) a++;
      const t = (s - acc[a]) / ((acc[a + 1] - acc[a]) || 1);
      return [pts[a][0] + (pts[a + 1][0] - pts[a][0]) * t, pts[a][1] + (pts[a + 1][1] - pts[a][1]) * t];
    };
    const n = Math.max(2, Math.ceil(total / STEP) + 1);
    for (let i = 0; i < n; i++) { const [x, z] = at(total * i / (n - 1)); prof.push(heightAt(x, z)); }
    for (let pass = 0; pass < 3; pass++) { // moving average, ends held
      const src = prof.slice(), R = 4;
      for (let i = 1; i < n - 1; i++) {
        let s = 0, c = 0;
        for (let k = Math.max(0, i - R); k <= Math.min(n - 1, i + R); k++) { s += src[k]; c++; }
        prof[i] = s / c;
      }
    }
    const profAt = (s) => { const f = s / total * (n - 1), i = Math.min(n - 2, Math.floor(f)), u = f - i; return prof[i] * (1 - u) + prof[i + 1] * u; };
    const reach = width / 2 + blend;
    // nearest segment per cell, visiting only cells within reach of each segment
    const near = new Map();
    for (let a = 0; a < pts.length - 1; a++) {
      const [ax, az] = pts[a], [bx, bz] = pts[a + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const j0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - x0) / cell)), j1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + reach - x0) / cell));
      const i0 = Math.max(0, Math.floor((Math.min(az, bz) - reach - z0) / cell)), i1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz) + reach - z0) / cell));
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const x = x0 + j * cell, z = z0 + i * cell, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
        const ex = x - ax - dx * t, ez = z - az - dz * t, d = Math.sqrt(ex * ex + ez * ez);
        if (d > reach) continue;
        const k = i * nx + j, o = near.get(k), along = acc[a] + (acc[a + 1] - acc[a]) * t;
        if (!o) near.set(k, [d, along]); else if (d < o[0]) { o[0] = d; o[1] = along; }
      }
    }
    for (const [k, [best, along]] of near) {
      const w = best <= width / 2 ? 1 : 1 - (best - width / 2) / blend, s = w * w * (3 - 2 * w);
      h[k] = h[k] * (1 - s) + profAt(along) * s;
    }
  }
  // Lower-only: every grid node within width/2 + margin of segment a->b is pushed down to at most the line y0->y1.
  // Never raises anything, so it can't bury a neighbour. margin >= cell*sqrt2 makes bilinear samples on the strip obey it.
  // Once paths are graded (protect), their nodes just beside the strip stay put: a walk past a stair flight must not get a hole;
  // the cheek walls hide a small difference; a big one (> 0.35 m) stands only beside an apron (margin < 0.8), never over treads.
  let kept = null;
  const protect = mask => { kept = mask; };
  function lowerBelow(ax, az, bx, bz, width, y0, y1, margin = cell * 1.45, skip = null) {
    const reach = width / 2 + margin, dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    const j0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - x0) / cell)), j1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + reach - x0) / cell));
    const i0 = Math.max(0, Math.floor((Math.min(az, bz) - reach - z0) / cell)), i1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz) + reach - z0) / cell));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const x = x0 + j * cell, z = z0 + i * cell;
      const tu = ((x - ax) * dx + (z - az) * dz) / L2, t = Math.max(0, Math.min(1, tu));
      const off = Math.hypot(x - ax - dx * t, z - az - dz * t); if (off > reach) continue;
      if (skip === 'sides' && (tu < 0 || tu > 1)) continue; // beside the segment only, never past its ends
      else if (typeof skip === 'function' && skip(x, z)) continue;
      const k = i * nx + j, y = y0 + (y1 - y0) * t;
      if (h[k] > y && !(kept && kept[k] && off > width / 2 + (h[k] - y < 0.35 ? 0 : margin < 0.8 ? 0.35 : 99))) h[k] = y;
    }
  }
  // After every prepare(): split the grid into 2x2-node blocks ("coarse cells", 2*cell wide). A block whose inner and
  // edge-midpoint nodes are within `tol` of the plane through its corners becomes coarse: those nodes are snapped onto
  // the corners' interpolation, so a 2-triangle mesh cell matches heightAt and shares edges with refined neighbours
  // without cracks. Returns { fine: Uint8Array(ncx*ncz), ncx, ncz } (1 = render at full resolution).
  let fineMask = null;
  function finalize(tol = 0.1) {
    const ncx = (nx - 1) >> 1, ncz = (nz - 1) >> 1, fine = new Uint8Array(ncx * ncz);
    const H = (i, j) => h[i * nx + j];
    for (let ci = 0; ci < ncz; ci++) for (let cj = 0; cj < ncx; cj++) {
      const i = ci * 2, j = cj * 2, a = H(i, j), b = H(i, j + 2), c = H(i + 2, j), d = H(i + 2, j + 2);
      const err = Math.max(Math.abs(H(i + 1, j + 1) - (a + b + c + d) / 4), Math.abs(H(i, j + 1) - (a + b) / 2),
        Math.abs(H(i + 2, j + 1) - (c + d) / 2), Math.abs(H(i + 1, j) - (a + c) / 2), Math.abs(H(i + 1, j + 2) - (b + d) / 2));
      fine[ci * ncx + cj] = err > tol ? 1 : 0;
    }
    for (let ci = 0; ci < ncz; ci++) for (let cj = 0; cj < ncx; cj++) {
      if (fine[ci * ncx + cj]) continue;
      const i = ci * 2, j = cj * 2, a = H(i, j), b = H(i, j + 2), c = H(i + 2, j), d = H(i + 2, j + 2);
      h[i * nx + j + 1] = (a + b) / 2; h[(i + 2) * nx + j + 1] = (c + d) / 2;
      h[(i + 1) * nx + j] = (a + c) / 2; h[(i + 1) * nx + j + 2] = (b + d) / 2;
      // centre on the diagonal the mesh will use (same rule as ground.js: the flatter diagonal)
      h[(i + 1) * nx + j + 1] = Math.abs(a - d) <= Math.abs(b - c) ? (a + d) / 2 : (b + c) / 2;
    }
    fineMask = { fine, ncx, ncz };
    return fineMask;
  }
  return { heightAt, baseAt, rawAt, liftAt, setLift, grid: { h, nx, nz, x0, z0, cell }, minUnder, maxUnder, flatten, carveLine, gradeRoad, lowerBelow, protect, finalize, get fineMask() { return fineMask; }, datum: t.datum, cell, bounds: { x0, z0, x1: x0 + (nx - 1) * cell, z1: z0 + (nz - 1) * cell } };
}

export const inside = pip;
