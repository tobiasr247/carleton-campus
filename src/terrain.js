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
  return { heightAt, minUnder, maxUnder, flatten, datum: t.datum, cell, bounds: { x0, z0, x1: x0 + (nx - 1) * cell, z1: z0 + (nz - 1) * cell } };
}

export function inside(x, z, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [x1, z1] = r[i], [x2, z2] = r[j];
    if ((z1 > z) !== (z2 > z) && x < (x2 - x1) * (z - z1) / (z2 - z1) + x1) c = !c;
  }
  return c;
}
