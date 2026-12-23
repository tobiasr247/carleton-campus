// Orchestrator-owned. Fast point-in-polygon shared by the modules: same even-odd rule as the old copies, plus a
// cached bounding box + flat array per ring (the old per-module loops were ~40 % of the load time).
// Rings of 12+ points are cached by array identity: don't edit such a ring in place after testing against it.
const cache = new WeakMap();
export function pip(x, z, r) {
  const n = r.length;
  if (n < 12) {
    let c = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const a = r[i], b = r[j];
      if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  let f = cache.get(r);
  if (!f || f.n !== n) {
    const p = new Float64Array(2 * n); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < n; i++) { const X = p[2 * i] = r[i][0], Z = p[2 * i + 1] = r[i][1]; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Z < z0) z0 = Z; if (Z > z1) z1 = Z; }
    cache.set(r, f = { n, p, x0, x1, z0, z1 });
  }
  if (x < f.x0 || x > f.x1 || z < f.z0 || z > f.z1) return false;
  const p = f.p; let c = false;
  for (let i = 0, j = 2 * n - 2; i < 2 * n; j = i, i += 2) {
    const zi = p[i + 1], zj = p[j + 1];
    if ((zi > z) !== (zj > z) && x < (p[j] - p[i]) * (z - zi) / (zj - zi) + p[i]) c = !c;
  }
  return c;
}
