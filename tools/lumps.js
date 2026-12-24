// Path and road smoothness audit on the REAL walking surface (terrain + stairs, decks, kerbs): node tools/run.mjs tools/lumps.js
// Samples every way at 1 m. A sample is bad when: bump > 0.25 m against the chord 4 m either side; side tilt > 15 % across the
// way; a step > 0.25 m within 0.5 m; or a mound/hole > 0.35 m that rises and falls again within 12 m. Neighbours within 10 m = 1 cluster.
// Skipped: stair flights and tunnels, bridges, the Hartwells lock structure, indoor stretches. `exempt` = the lidar itself
// (5 m mean) climbs > 25 % along the way there; listed apart, never silently dropped. window.__lumpsAll = true returns every cluster.
(() => {
  const c = __campus, T = c.terrain, D = c.data, G = c.player.ground, raw = T.rawAt || T.heightAt, S = c.structures || {}, STEP = 0.45;
  const PATH = new Set(['footway', 'path', 'pedestrian', 'cycleway']), CAR = new Set(['living_street', 'service', 'tertiary', 'secondary', 'residential', 'unclassified', 'primary']);
  const LOCK = [[-296, 125], [-285, 245], [-335, 245], [-335, 125]], pip = (x, z, r) => { let q = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [a, b] = r[i], [e, f] = r[j]; if ((b > z) !== (f > z) && x < (e - a) * (z - b) / (f - b) + a) q = !q; } return q; };
  const seg = (x, z, p) => { const dx = p.x1 - p.x0, dz = p.z1 - p.z0, t = Math.max(0, Math.min(1, ((x - p.x0) * dx + (z - p.z0) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - p.x0 - dx * t, z - p.z0 - dz * t); };
  const flights = (S.flights || []).flatMap(f => f.pieces.map(p => [p, f.w / 2 + 0.6])), stairsFl = c.floors.filter(f => f.kind === 'stairs' || f.kind === 'ramp');
  const onStairs = (x, z) => flights.some(([p, r]) => Math.abs(p.x0 - x) < 40 && Math.abs(p.z0 - z) < 40 && seg(x, z, p) < r) || stairsFl.some(f => Math.abs(f.ring[0][0] - x) < 40 && Math.abs(f.ring[0][1] - z) < 40 && pip(x, z, f.ring));
  const indoor = (x, z) => D.buildings.some(b => !(b.minHeight > 2) && Math.abs(b.outer[0][0] - x) < 150 && Math.abs(b.outer[0][1] - z) < 150 && pip(x, z, b.outer));
  // a way that starts on a terrace deck or at a stair top starts up there, not on the ground underneath
  const topAt = (x, z) => { const t = T.heightAt(x, z); let y = t + STEP; for (const f of c.floors) if (/plaza|stairs|landing|court|ramp|deck/.test(f.kind) && pip(x, z, f.ring)) { const h = f.heightAt(x, z); if (h > y && h < t + 4.5) y = h; } return y; };
  const run = kinds => {
    const bad = [], ex = []; let km = 0, skipped = 0;
    for (const r of D.roads) {
      if (!kinds.has(r.kind) || r.bridge || r.tunnel || r.campusTunnel || r.tunnelKind) continue;
      const P = []; for (let i = 0; i < r.pts.length - 1; i++) { const [a, b] = r.pts[i], [e, f] = r.pts[i + 1], L = Math.hypot(e - a, f - b), m = Math.max(1, Math.round(L)); for (let j = 0; j < m; j++) P.push([a + (e - a) * j / m, b + (f - b) * j / m]); } P.push(r.pts[r.pts.length - 1]);
      const n = P.length, h = [], hw = (r.width || 2) / 2; km += n / 1000; let feet = topAt(P[0][0], P[0][1]);
      for (const [x, z] of P) { feet = G.groundAt(x, z, feet); h.push(feet); }
      const step = new Float32Array(n); for (let i = 1; i < n; i++) { const m = G.groundAt((P[i][0] + P[i - 1][0]) / 2, (P[i][1] + P[i - 1][1]) / 2, h[i - 1]); step[i] = Math.max(Math.abs(m - h[i - 1]), Math.abs(h[i] - m)); }
      for (let i = 1; i < n - 1; i++) {
        const [x, z] = P[i], dx = P[i + 1][0] - P[i - 1][0], dz = P[i + 1][1] - P[i - 1][1], l = Math.hypot(dx, dz) || 1, a = i >= 4 && i < n - 4;
        const bump = a ? h[i] - (h[i - 4] + h[i + 4]) / 2 : 0, tilt = Math.abs(G.groundAt(x - dz / l * hw, z + dx / l * hw, h[i]) - G.groundAt(x + dz / l * hw, z - dx / l * hw, h[i])) / (2 * hw);
        const L = h.slice(Math.max(0, i - 6), i), Q = h.slice(i + 1, i + 7), cut = Math.max(h[i] - Math.max(Math.min(...L), Math.min(...Q)), Math.min(Math.max(...L), Math.max(...Q)) - h[i]);
        if (Math.abs(bump) <= 0.25 && tilt <= 0.15 && step[i] <= 0.25 && cut <= 0.35) continue;
        if (pip(x, z, LOCK) || onStairs(x, z) || onStairs(...P[i - 1]) || onStairs(...P[i + 1]) || indoor(x, z)) { skipped++; continue; }
        const lid = k => { let s = 0, q = 0; for (let j = Math.max(0, i + k - 2); j <= Math.min(n - 1, i + k + 2); j++) { s += raw(P[j][0], P[j][1]); q++; } return s / q; };
        const o = { id: r.id, k: r.kind, x: Math.round(x), z: Math.round(z), bump: +bump.toFixed(2), tilt: +tilt.toFixed(2), step: +step[i].toFixed(2), cut: +cut.toFixed(2), n: 1 };
        (tilt <= 0.15 && Math.abs(lid(4) - lid(-4)) / 8 > 0.25 ? ex : bad).push(o);
      }
    }
    const sev = o => Math.abs(o.bump) + o.tilt + o.step + o.cut, group = b => { const cl = []; for (const o of b.sort((a, b) => sev(b) - sev(a))) { const q = cl.find(q => Math.hypot(q.x - o.x, q.z - o.z) < 10); if (q) q.n++; else cl.push(o); } return cl; };
    const all = group(bad), inC = q => q.x > -420 && q.x < 250 && q.z > -300 && q.z < 620, campus = all.filter(inC), e = group(ex).filter(inC);
    return { km: +km.toFixed(1), all: all.length, campus: campus.length, worstBump: Math.max(0, ...campus.map(q => Math.abs(q.bump))), over04: campus.filter(q => Math.abs(q.bump) > 0.4).length, skippedSamples: skipped, exempt: e.map(q => `${q.x},${q.z} ${q.bump}`), list: (window.__lumpsAll ? all : campus).slice(0, 60).map(q => `${q.id} ${q.k} ${q.x},${q.z} bump ${q.bump} tilt ${q.tilt} step ${q.step} cut ${q.cut} n${q.n}`) };
  };
  return { paths: run(PATH), roads: run(CAR), load: c.loadTimes };
})()
