// Orchestrator-owned. Terrain height field from data/terrain.json (built by tools/terrain.py from
// City of Ottawa 2 m contours + LOD1 building bases). y = elevation above `datum` (metres ASL).
// ctx.terrain = { heightAt(x,z), minUnder(ring), maxUnder(ring), datum, cell, flatten(ring, y) }

export async function loadTerrain(url = 'data/terrain.json') {
  const t = await (await fetch(url)).json();
  const bin = atob(t.h);
  const n = t.nx * t.nz;
  const h = new Float32Array(n);
  for (let i = 0; i < n; i++) h[i] = (bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8)) * t.scale;
  const { x0, z0, cell, nx, nz } = t;

  function heightAt(x, z) {
    let fx = (x - x0) / cell, fz = (z - z0) / cell;
    fx = Math.min(Math.max(fx, 0), nx - 1.001); fz = Math.min(Math.max(fz, 0), nz - 1.001);
    const j = Math.floor(fx), i = Math.floor(fz), u = fx - j, v = fz - i, k = i * nx + j;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + nx] * (1 - u) + h[k + nx + 1] * u) * v;
  }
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
    let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
    for (const [x, z] of pts) { mnx = Math.min(mnx, x); mxx = Math.max(mxx, x); mnz = Math.min(mnz, z); mxz = Math.max(mxz, z); }
    const j0 = Math.max(0, Math.floor((mnx - reach - x0) / cell)), j1 = Math.min(nx - 1, Math.ceil((mxx + reach - x0) / cell));
    const i0 = Math.max(0, Math.floor((mnz - reach - z0) / cell)), i1 = Math.min(nz - 1, Math.ceil((mxz + reach - z0) / cell));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const x = x0 + j * cell, z = z0 + i * cell;
      let best = Infinity, along = 0;
      for (let a = 0; a < pts.length - 1; a++) {
        const [ax, az] = pts[a], [bx, bz] = pts[a + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
        const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
        if (d < best) { best = d; along = acc[a] + (acc[a + 1] - acc[a]) * t; }
      }
      if (best > reach) continue;
      const k = best <= width / 2 ? 1 : 1 - (best - width / 2) / blend, s = k * k * (3 - 2 * k);
      h[i * nx + j] = h[i * nx + j] * (1 - s) + profAt(along) * s;
    }
  }
  // Lower-only: every grid node within width/2 + margin of segment a->b is pushed down to at most the line y0->y1.
  // Never raises anything, so it can't bury a neighbour. margin >= cell*sqrt2 makes bilinear samples on the strip obey it.
  function lowerBelow(ax, az, bx, bz, width, y0, y1, margin = cell * 1.45, skip = null) {
    const reach = width / 2 + margin, dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    const j0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - x0) / cell)), j1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + reach - x0) / cell));
    const i0 = Math.max(0, Math.floor((Math.min(az, bz) - reach - z0) / cell)), i1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz) + reach - z0) / cell));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const x = x0 + j * cell, z = z0 + i * cell;
      const tu = ((x - ax) * dx + (z - az) * dz) / L2, t = Math.max(0, Math.min(1, tu));
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) > reach) continue;
      if (skip === 'sides' && (tu < 0 || tu > 1)) continue; // beside the segment only, never past its ends
      else if (typeof skip === 'function' && skip(x, z)) continue;
      const k = i * nx + j, y = y0 + (y1 - y0) * t;
      if (h[k] > y) h[k] = y;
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
  return { heightAt, minUnder, maxUnder, flatten, carveLine, gradeRoad, lowerBelow, finalize, get fineMask() { return fineMask; }, datum: t.datum, cell, bounds: { x0, z0, x1: x0 + (nx - 1) * cell, z1: z0 + (nz - 1) * cell } };
}

export function inside(x, z, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [x1, z1] = r[i], [x2, z2] = r[j];
    if ((z1 > z) !== (z2 > z) && x < (x2 - x1) * (z - z1) / (z2 - z1) + x1) c = !c;
  }
  return c;
}
