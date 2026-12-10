// A6 — Dunton Tower, MacOdrum Library (with glass front) and the quad/plaza furniture.
// Built on the real OSM footprints (b.outer). Own canvas textures, merged into a handful of meshes.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const claims = ['dunton', 'library'];

let T; // THREE (from ctx)

// ---------------------------------------------------------------- geometry helpers
const pip = (x, z, r) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
};

// minimum-area oriented bounding box. u axis = (cos a, sin a), v axis = (-sin a, cos a) in (x,z)
function obb(ring) {
  let best = null;
  for (let a = 0; a < 90; a += 0.5) {
    const r = (a * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const [x, z] of ring) {
      const u = x * c + z * s, v = -x * s + z * c;
      if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
    }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) best = { a: r, u0, u1, v0, v1, area };
  }
  const c = Math.cos(best.a), s = Math.sin(best.a);
  const mu = (best.u0 + best.u1) / 2, mv = (best.v0 + best.v1) / 2;
  return { a: best.a, cx: mu * c - mv * s, cz: mu * s + mv * c, hu: (best.u1 - best.u0) / 2, hv: (best.v1 - best.v0) / 2 };
}
const obbPt = (o, u, v) => {
  const c = Math.cos(o.a), s = Math.sin(o.a);
  return [o.cx + u * c - v * s, o.cz + u * s + v * c];
};
const obbRing = (o, su = 1, sv = 1, grow = 0) =>
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => obbPt(o, a * (o.hu * su + grow), b * (o.hv * sv + grow)));

// axis-aligned (in local frame) box at obb-local (u,v), base y0
function obbBox(o, u, v, y0, su, sv, sh) {
  const g = new T.BoxGeometry(su, sh, sv).toNonIndexed();
  g.rotateY(-o.a);
  const [x, z] = obbPt(o, u, v);
  g.translate(x, y0 + sh / 2, z);
  return g;
}
// box in a free frame: centre (x,z), rotation phi (local x -> (cos phi, sin phi)), size along/across/height
function frameBox(x, z, phi, y0, along, across, sh) {
  const g = new T.BoxGeometry(along, sh, across).toNonIndexed();
  g.rotateY(-phi);
  g.translate(x, y0 + sh / 2, z);
  return g;
}
function column(x, z, y0, r, h) {
  return [cyl(x, z, y0, r, h, 10), frameBox(x, z, 0, y0 + h, r * 3.4, r * 3.4, 0.14), frameBox(x, z, Math.PI / 4, y0 + h + 0.14, r * 2.6, r * 2.6, 0.1),
    frameBox(x, z, 0, y0, r * 3, r * 3, 0.16)];
}
function cyl(x, z, y0, r, h, seg = 12) {
  const g = new T.CylinderGeometry(r, r, h, seg).toNonIndexed();
  g.translate(x, y0 + h / 2, z);
  return g;
}

// edge info for a ring: [{a,b,len,dx,dz,nx,nz,phi}] with outward normals
function edges(ring) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    let nx = dz / len, nz = -dx / len;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    if (pip(mx + nx * 0.3, mz + nz * 0.3, ring)) { nx = -nx; nz = -nz; }
    out.push({ a, b, len, dx: dx / len, dz: dz / len, nx, nz, phi: Math.atan2(dz, dx) });
  }
  return out;
}

// facade strip around a ring. u = bays (rounded per edge), v = y / tileH
function walls(ring, y0, y1, bayW, tileH) {
  const pos = [], nor = [], uv = [];
  const v0 = y0 / tileH, v1 = y1 / tileH;
  for (const e of edges(ring)) {
    const bays = e.len < bayW * 0.7 ? e.len / bayW : Math.max(1, Math.round(e.len / bayW));
    const A0 = [e.a[0], y0, e.a[1]], B0 = [e.b[0], y0, e.b[1]], B1 = [e.b[0], y1, e.b[1]], A1 = [e.a[0], y1, e.a[1]];
    const flip = -e.dz * e.nx + e.dx * e.nz < 0;
    const quad = flip
      ? [[A0, 0, v0], [B1, bays, v1], [B0, bays, v0], [A0, 0, v0], [A1, 0, v1], [B1, bays, v1]]
      : [[A0, 0, v0], [B0, bays, v0], [B1, bays, v1], [A0, 0, v0], [B1, bays, v1], [A1, 0, v1]];
    for (const [p, u, v] of quad) { pos.push(...p); nor.push(e.nx, 0, e.nz); uv.push(u, v); }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  return g;
}
function cap(ring, y) {
  const g = new T.ShapeGeometry(new T.Shape(ring.map(([x, z]) => new T.Vector2(x, -z))));
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g.toNonIndexed();
}
// thin parapet boxes inside every ring edge
function parapet(ring, y, h, t = 0.35) {
  const gs = [];
  for (const e of edges(ring)) {
    if (e.len < 1.5) continue;
    const mx = (e.a[0] + e.b[0]) / 2 - e.nx * t / 2, mz = (e.a[1] + e.b[1]) / 2 - e.nz * t / 2;
    gs.push(frameBox(mx, mz, e.phi, y, e.len, t, h));
  }
  return gs;
}

// lowest ground along a ring's edges (every ~2 m): how deep a skirt must reach so no wall edge floats on a slope
function lowestAlong(terrain, ring) {
  let m = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
    for (let k = 0; k < n; k++) m = Math.min(m, terrain.heightAt(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n));
  }
  return m;
}

// ---------------------------------------------------------------- terrain-aware layouts (shared by prepare + build)
const QUAD = [-215, 415]; // centre of the open quad (between Library, Dunton, Tory, Paterson, Southam)
const S = {};             // state computed in prepare()
const rotRect = (cx, cz, ang, w, d, grow = 0) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
  const u = a * (w / 2 + grow), v = b * (d / 2 + grow), c = Math.cos(ang), s = Math.sin(ang);
  return [cx + u * c - v * s, cz + u * s + v * c];
});

function dunLayout(b) {
  const ring = b.outer, o = obb(ring), [qx, qz] = QUAD, G = 1.6;
  const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([su, sv]) => {
    const q = obbPt(o, su, sv), c0 = obbPt(o, 0, 0);
    return { su, sv, score: (qx - o.cx) * (q[0] - c0[0]) + (qz - o.cz) * (q[1] - c0[1]) };
  });
  const sd = sides.reduce((p, c) => (c.score > p.score ? c : p));
  const alongU = sd.su === 0, cw = 8, cd = 3.6, base = (alongU ? o.hv : o.hu) + G + 0.6;
  const sg = alongU ? sd.sv : sd.su;
  const at = (a, d) => (alongU ? obbPt(o, a, sg * (base + d)) : obbPt(o, sg * (base + d), a));
  return { ring, o, G, alongU, cw, cd, base, sg, at, ac: at(0, 6), ang: o.a + (alongU ? 0 : Math.PI / 2) };
}

// the long library face that looks at the quad (-> glass atrium), as a local frame (s along face, o outward)
function libFront(ring) {
  const [qx, qz] = QUAD;
  let best = null;
  for (const e of edges(ring)) {
    const mx = (e.a[0] + e.b[0]) / 2, mz = (e.a[1] + e.b[1]) / 2;
    const dl = Math.hypot(qx - mx, qz - mz) || 1;
    const sc = e.len * Math.max(0, (e.nx * (qx - mx) + e.nz * (qz - mz)) / dl);
    if (!best || sc > best.sc) best = { e, sc };
  }
  const e = best.e, W = Math.min(28, e.len * 0.5), D = 7.5;
  const c = [e.a[0] + e.dx * e.len * 0.5, e.a[1] + e.dz * e.len * 0.5];
  const n = [e.nx, e.nz], zd = [-e.nz, e.nx];
  const P2 = (s, o) => [c[0] + zd[0] * s + n[0] * o, c[1] + zd[1] * s + n[1] * o];
  const rect = (s0, s1, o0, o1) => [P2(s0, o0), P2(s1, o0), P2(s1, o1), P2(s0, o1)];
  const dist = (x, z) => (x - c[0]) * n[0] + (z - c[1]) * n[1];
  return { e, W, D, c, n, zd, P2, rect, dist };
}
// entrance geometry: landing at the library floor, ~5 steps + a ramp down to the plaza level
function libPlan(f, lb, plazaY) {
  const rise = Math.max(0.4, lb - plazaY), N = Math.max(3, Math.ceil(rise / 0.17)), n = N - 1, riser = rise / N;
  const o0 = f.D + 2.5, oS = o0 + n * 0.3;
  return { lb, plazaY, rise, N, n, riser, o0, oS };
}

// North-west plaza edge (lidar: plaza E ~20.4 drops ~3.4 m to the quad lawn L ~17.0 along a straight line s = sE of the
// library-front frame). Layout shared by prepare (terrain) and build (stone): broad steps + a two-leg switchback ramp.
function nwLayout(f, nw) {
  const { E, L, sE, oHi } = nw, TREAD = 0.3, LAND = 1.4, MAXR = 0.17;
  const N = Math.max(2, Math.ceil((E - L) / MAXR)), riser = (E - L) / N, k = Math.ceil(N / 12), nf = Math.round(N / k);
  const oS0 = 1.0, oS1 = 6.0;                       // broad steps (library-side cheek at oS0, ramp-side cheek at oS1)
  const segs = []; let cur = sE, idx = 0;            // treads / landings walking outward (-s); y = top of each
  for (let fl = 0; fl < k; fl++) {
    const cnt = fl === k - 1 ? N - idx : nf;
    for (let j = 1; j <= cnt; j++) {
      idx++;
      if (idx === N) break;                         // the last riser lands on the lawn
      const last = j === cnt && fl < k - 1;         // end of a flight: a landing instead of a tread
      const dep = last ? LAND : TREAD;
      segs.push({ s0: cur - dep, s1: cur, y: nw.E - idx * riser, landing: last });
      cur -= dep;
    }
  }
  const sEnd = cur;
  // Straight railed ramp beside the steps, running out over the lawn (Dunton's footprint closes the lawn at o ~ 14.6)
  const oE = 14.4, oR0 = 8.0, oR1 = 10.4, sR = sE - 30.5, sRt = sE - 0.5;
  const yR = (sv) => L + (Math.max(sR, Math.min(sRt, sv)) - sR) / (sRt - sR) * (E - L);
  return { N, riser, k, segs, sEnd, oS0, oS1, oE, oR0, oR1, sR, sRt, yR, base: L - 0.5 };
}

export function prepare(ctx) {
  const { terrain, data } = ctx;
  const dun = data.buildings.find((b) => b.style === 'dunton');
  const lib = data.buildings.find((b) => b.style === 'library');
  const dL = dun ? dunLayout(dun) : null;
  let dLvl = 0;
  if (lib) {
    // The quad lawn keeps the real 1 m lidar relief (it is NOT flattened). Only the paved library plaza is level: E = median
    // lidar height over the plaza, nudged up so the broad stair always has >= 0.3 m of rise to the lawn at its foot (Q).
    const f = libFront(lib.outer), Opl = f.D + 20.5;
    const med = (a) => a.sort((p, q) => p - q)[a.length >> 1];
    const at = (s0, o0) => { const [x, z] = f.P2(s0, o0); return terrain.heightAt(x, z); };
    const plaza = [], foot = [], edge = [];
    for (let s0 = -12; s0 <= 12; s0 += 2) for (let o0 = 3; o0 <= Opl - 1; o0 += 2) plaza.push(at(s0, o0));
    for (let s0 = -8; s0 <= 16; s0 += 2) foot.push(at(s0, Opl + 3));
    for (let s0 = -26; s0 <= 22; s0 += 2) edge.push(at(s0, Opl + 1));
    const Q = med(foot), E = Math.max(med(plaza), Q + 0.3);
    // NW plaza edge: measure the quad lawn below it (L), the edge line (sE) and how far the lawn pocket reaches (oHi)
    const lawnS = [];
    for (let s0 = -41; s0 <= -35; s0 += 1) for (let o0 = 2; o0 <= 20; o0 += 2) lawnS.push(at(s0, o0));
    const Ln = med(lawnS), crosses = [];
    for (let o0 = 4; o0 <= 20; o0 += 2) for (let s0 = -34; s0 <= -20; s0 += 0.25) if (at(s0, o0) >= (E + Ln) / 2) { crosses.push(s0); break; }
    const sE = crosses.length ? med(crosses) : -28;
    let oHi = 22.6;
    for (let o0 = 10; o0 <= 30; o0 += 0.5) if (at(-35, o0) > Ln + 0.6) { oHi = o0 - 0.7; break; }
    S.nw = { E, L: Ln, sE, oHi };
    terrain.flatten(f.rect(sE - 1.2, 22, -2, Opl), E);
    S.lib = { E, Q, low: Math.min(Q, ...edge) };
    { const Lz = nwLayout(f, S.nw); ctx.coreZones = [f.rect(Lz.sR - 1.5, sE + 1.5, -0.3, Lz.oE + 1.0)]; } // structures.js slopeWalls() keeps out of this zone
    // terrain under the broad steps and the ramp legs never rises above the stone (lower-only; the plaza and the library are skipped)
    {
      const nw = S.nw, Lt = nwLayout(f, nw), sOf = (x, z) => (x - f.c[0]) * f.zd[0] + (z - f.c[1]) * f.zd[1];
      const skipSteps = (x, z) => sOf(x, z) > sE + 0.2 || f.dist(x, z) < -0.3;   // steps: the plaza nodes under the first treads go down too
      const low = (s0, s1, o0, o1, y0, y1, w, skip) => { const a = f.P2(s0, o0), b = f.P2(s1, o1); terrain.lowerBelow(a[0], a[1], b[0], b[1], w, y0 - 0.15, y1 - 0.15, 1.0, skip); };
      const oc = (Lt.oS0 + Lt.oS1) / 2;
      for (const sg of Lt.segs) low(sg.s1, sg.s0, oc, oc, sg.y, sg.y, Lt.oS1 - Lt.oS0, skipSteps);
    }
  }
  if (dun) {
    // Dunton stands on a slope: the quad (SE) face is at lawn level, the other sides drop ~3 m. Level = median lidar height
    // over the entrance apron; the downhill sides get a concrete skirt in build().
    const pad = [];
    for (let u = -7; u <= 7; u += 1.5) for (let v = -5; v <= 5; v += 1.5) { const c = Math.cos(dL.ang), sn = Math.sin(dL.ang); pad.push(terrain.heightAt(dL.ac[0] + u * c - v * sn, dL.ac[1] + u * sn + v * c)); }
    dLvl = pad.sort((p, q) => p - q)[pad.length >> 1];
    terrain.flatten(rotRect(dL.ac[0], dL.ac[1], dL.ang, 16, 12, 2), dLvl);
    S.dunLevel = dLvl;
  }
}

// ---------------------------------------------------------------- textures
function tex(w, h, draw, aniso = 8) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function speckle(g, w, h, n, base = '0,0,0', a = 0.05) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = `rgba(${base},${rnd() * a})`;
    g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 2);
  }
}
function glassRect(g, x, y, w, h, c0 = '#5d6f7a', c1 = '#2e3a42') {
  const gr = g.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, c0); gr.addColorStop(1, c1);
  g.fillStyle = gr; g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(255,255,255,0.10)';
  g.beginPath(); g.moveTo(x, y + h * 0.7); g.lineTo(x + w * 0.45, y); g.lineTo(x + w * 0.6, y); g.lineTo(x + w * 0.1, y + h); g.lineTo(x, y + h); g.fill();
}

// Dunton: bronze-tinted glass between mullions, one bay x one floor
const bronzeTex = () => tex(128, 128, (g, w, h) => {
  g.fillStyle = "#5d6b79"; g.fillRect(0, 0, w, h);
  glassRect(g, 2, 2, w - 4, h - 4, "#8fa6b8", "#4a5a6a");
  g.fillStyle = "#4b5663"; g.fillRect(0, 0, 2, h); g.fillRect(w - 2, 0, 2, h); g.fillRect(0, h - 3, w, 3);
});
// (old) concrete grid
const duntonTex = () => tex(256, 256, (g, w, h) => {
  g.fillStyle = '#b3b0a7'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 500, '60,55,45', 0.07); speckle(g, w, h, 300, '255,255,255', 0.08);
  g.fillStyle = '#bdbab1'; g.fillRect(0, 0, w * 0.1, h); g.fillRect(w * 0.9, 0, w * 0.1, h); // piers
  g.fillStyle = '#9d9a91'; g.fillRect(0, h * 0.8, w, h * 0.2);                                 // spandrel
  const wx = w * 0.13, wy = h * 0.2, ww = w * 0.74, wh = h * 0.58;
  g.fillStyle = '#6e6b64'; g.fillRect(wx - 5, wy - 5, ww + 10, wh + 10);                        // recess shadow
  glassRect(g, wx, wy, ww, wh, '#5a6b76', '#2b353c');
  g.fillStyle = '#3a4147'; g.fillRect(wx + ww / 2 - 2, wy, 4, wh);                              // mullion
  g.fillStyle = '#cfccc3'; g.fillRect(wx - 5, wy + wh + 3, ww + 10, 5);                         // sill
});
// podium / ground floors: dark glazing between concrete piers
const groundTex = (conc = '#a9a69d') => tex(256, 256, (g, w, h) => {
  g.fillStyle = conc; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 400, '60,55,45', 0.07);
  glassRect(g, w * 0.06, h * 0.14, w * 0.88, h * 0.68, '#6d848f', '#2f3a41');
  g.fillStyle = conc;
  g.fillRect(w * 0.33 - 4, 0, 8, h); g.fillRect(w * 0.66 - 4, 0, 8, h);
  g.fillStyle = '#3a4147'; g.fillRect(0, h * 0.48, w, 3);
});
const curtainTex = () => tex(128, 256, (g, w, h) => {
  g.fillStyle = '#3a4a54'; g.fillRect(0, 0, w, h);
  glassRect(g, 3, 4, w - 6, h * 0.8, '#6f9fb4', '#2f5568');
  glassRect(g, 3, h * 0.84, w - 6, h * 0.14, '#3f5560', '#2d3d46');
  g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(3, h * 0.35, w - 6, 3);
});
const lobbyTex = () => tex(128, 256, (g, w, h) => {
  g.fillStyle = '#5a4733'; g.fillRect(0, 0, w, h);
  glassRect(g, 3, 3, w - 6, h * 0.9, '#c8b48e', '#7d6a4e');
  g.fillStyle = '#5a4733'; g.fillRect(w / 2 - 1.5, 0, 3, h); g.fillRect(0, h * 0.42, w, 3);
  g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(3, 3, w - 6, 6);
});
const louvreTex = () => tex(128, 128, (g, w, h) => {
  g.fillStyle = '#aaa79e'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 200, '60,55,45', 0.07);
  for (let y = 12; y < h - 8; y += 12) { g.fillStyle = '#3f4346'; g.fillRect(10, y, w - 20, 6); g.fillStyle = '#c9c6bd'; g.fillRect(10, y + 6, w - 20, 1); }
});
// Dunton crown: dark vertical vent slots
const ventTex = () => tex(128, 128, (g, w, h) => {
  g.fillStyle = '#1d1f24'; g.fillRect(0, 0, w, h);
  for (let x = 6; x < w - 6; x += 16) { g.fillStyle = '#3a3d44'; g.fillRect(x, 8, 9, h - 16); g.fillStyle = '#0c0d10'; g.fillRect(x + 2, 8, 5, h - 16); }
});
// MacOdrum core: pale metal cladding with horizontal reveals + ribbon windows
const libraryTex = () => tex(256, 256, (g, w, h) => {
  g.fillStyle = '#c3c8ce'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += h / 8) { g.fillStyle = 'rgba(60,66,74,0.5)'; g.fillRect(0, y, w, 2); }
  g.fillStyle = 'rgba(70,75,80,0.18)'; g.fillRect(w * 0.5 - 1, 0, 2, h);
  speckle(g, w, h, 300, '60,65,70', 0.05);
  g.fillStyle = '#6a6f74'; g.fillRect(w * 0.06 - 3, h * 0.28 - 3, w * 0.78 + 6, h * 0.34 + 6);   // window frame
  glassRect(g, w * 0.06, h * 0.28, w * 0.78, h * 0.34, '#7f9aa4', '#41555f');
  g.fillStyle = '#6a6f74'; g.fillRect(w * 0.33, h * 0.28, 3, h * 0.34);
  g.fillRect(w * 0.58, h * 0.28, 3, h * 0.34);
});
const paverTex = () => tex(128, 128, (g, w, h) => {
  g.fillStyle = '#bdbab2'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 300, '60,55,45', 0.05);
  g.fillStyle = '#a5a299'; g.fillRect(0, 0, w, 2); g.fillRect(0, 0, 2, h); g.fillRect(0, h / 2, w, 1); g.fillRect(w / 2, 0, 1, h);
});
// herringbone-ish red-brown clay pavers (quad centre; photo: Carleton_Quad_2020 shows a pinkish-tan paved square)
const brickPaverTex = () => tex(256, 256, (g, w, h) => {
  g.fillStyle = '#9a8f86'; g.fillRect(0, 0, w, h);
  const cols = ['#b9806c', '#c08a74', '#b07663', '#c4927c', '#a96f5d'];
  for (let y = 0; y < h; y += 16) for (let x = 0; x < w; x += 32) {
    const o = (y / 16) % 2 ? 16 : 0;
    g.fillStyle = cols[Math.floor(rnd() * cols.length)]; g.fillRect(x + o + 1, y + 1, 30, 14);
  }
  speckle(g, w, h, 300, '60,45,40', 0.06);
});
// random-ashlar grey limestone (MacOdrumLibrary_Carleton_2019 / MainQuad_Carleton_2019 retaining walls)
const limestoneTex = () => tex(256, 256, (g, w, h) => {
  g.fillStyle = '#7c7d79'; g.fillRect(0, 0, w, h);
  const hs = [42, 28, 36, 22, 34, 40, 30, 24]; let y = 0;
  for (const bh of hs) {
    let x = -rnd() * 40;
    while (x < w) {
      const bw = 38 + rnd() * 52, tone = 138 + Math.floor(rnd() * 34);
      g.fillStyle = `rgb(${tone},${tone + 1},${tone - 4})`; g.fillRect(x + 2, y + 2, bw - 3, bh - 3);
      x += bw;
    }
    y += bh;
  }
  speckle(g, w, h, 500, '40,40,36', 0.08); speckle(g, w, h, 200, '230,230,220', 0.07);
});
const signTex = () => tex(1024, 256, (g, w, h) => {
  g.fillStyle = '#26282b'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#c8102e'; g.fillRect(0, 0, 28, h);
  g.fillStyle = '#f2f0ea'; g.font = '600 104px system-ui, "Segoe UI", Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('CARLETON', w * 0.54, h * 0.34);
  g.font = '400 64px system-ui, "Segoe UI", Arial, sans-serif';
  g.fillText('UNIVERSITY', w * 0.54, h * 0.74);
}, 4);

const libSignTex = () => tex(256, 208, (g, w, h) => {
  g.fillStyle = '#9c1b2a'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#f4f1ea'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '600 48px system-ui, Arial, sans-serif'; g.fillText('MacOdrum', w / 2, h * 0.22); g.fillText('Library', w / 2, h * 0.5);
}, 4);

// ---------------------------------------------------------------- build
export function build(ctx) {
  T = ctx.THREE;
  const { scene, data, colliders, terrain, floors } = ctx;
  const hAt = (x, z) => terrain.heightAt(x, z);
  const root = new T.Group();
  root.name = 'landmarks-core';
  scene.add(root);

  const std = (o) => new T.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...o });
  const M = {
    bronze: std({ map: bronzeTex(), roughness: 0.3, metalness: 0.3 }),
    lobby: (() => { const t = lobbyTex(); return std({ map: t, emissive: 0xffd9a0, emissiveMap: t, emissiveIntensity: 0.45, roughness: 0.2, metalness: 0.3 }); })(),
    bronzeDk: std({ color: 0x77828d }),
    ironBrick: std({ color: 0x8b7d70 }),
    vent: std({ map: ventTex() }),
    dPod: std({ map: groundTex('#a39f96') }),
    lib: std({ map: libraryTex(), color: 0xe4ecf6 }),
    libGnd: std({ map: groundTex('#b4b0a6') }),
    glass: std({ map: curtainTex(), roughness: 0.25, metalness: 0.25 }),
    louvre: std({ map: louvreTex() }),
    concrete: std({ color: 0xb9b6ad }),
    concreteDk: std({ color: 0x9d9a92 }),
    roof: std({ color: 0x5a5d60, roughness: 1 }),
    concreteDS: std({ color: 0xb9b6ad, side: T.DoubleSide }),
    limestone: std({ map: limestoneTex(), roughness: 1 }),
    metal: std({ color: 0x4a5058, roughness: 0.6, metalness: 0.3 }),
  };
  const add = (geos, mat, cast = true, y = 0) => {
    const gs = geos.filter(Boolean);
    if (!gs.length) return null;
    if (gs.some(g => !g.attributes.uv)) for (const g of gs) if (!g.attributes.uv) // merge needs matching attributes
      g.setAttribute('uv', new T.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const m = new T.Mesh(gs.length === 1 ? gs[0] : mergeGeometries(gs), mat);
    m.castShadow = cast; m.receiveShadow = true; m.position.y = y;
    root.add(m);
    return m;
  };
  // world-space UVs for stone walls: u along the wall (tangent t) or across it for end faces (n), v = y; tops use x,z
  const limeUV = (g, t, n, k = 0.42) => {
    const P = g.attributes.position, N = g.attributes.normal, uv = g.attributes.uv || (g.setAttribute('uv', new T.BufferAttribute(new Float32Array(P.count * 2), 2)), g.attributes.uv);
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      if (Math.abs(N.getY(i)) > 0.6) uv.setXY(i, x * k, z * k);
      else if (Math.abs(N.getX(i) * t[0] + N.getZ(i) * t[1]) > 0.7) uv.setXY(i, (x * n[0] + z * n[1]) * k, y * k);
      else uv.setXY(i, (x * t[0] + z * t[1]) * k, y * k);
    }
  };
  const strip = (g) => { // normalise attributes so geometries can be merged together
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    return g;
  };

  const byStyle = (s) => data.buildings.find((b) => b.style === s);
  const quadC = QUAD;

  const dunton = byStyle('dunton');
  const lib = byStyle('library');
  const blocked = []; // rings that furniture must keep out of
  let libInfo = null;


  // ---------------------------------------------------------------- Dunton Tower
  function buildDunton(b) {
    const L = dunLayout(b), ring = L.ring, o = L.o, G = L.G, H = b.height || 77;
    const base = S.dunLevel ?? terrain.minUnder(ring); // entrance (quad-side) level; ground falls away on the other sides
    const low = Math.min(base, lowestAlong(terrain, obbRing(o, 1, 1, G + 4))), sk = base - low + 1; // skirt depth
    const A = (g, m, c) => add(g, m, c, base); // geometry below is local (0 = base); walls sink 1 m
    const floors_ = 22, crownH = 7, topH = H - crownH, tileH = topH / (floors_ - 2);
    const lobbyH = 7;
    // shaft: bronze-tinted glass between brick corner piers, continuous glazing
    A([walls(ring, -1, topH, 3.4, tileH)], M.bronze);
    if (sk > 1.1) A([walls(ring, -sk, -0.9, 4, 3)], M.concreteDk);
    A([cap(ring, topH)], M.roof, false);
    const slabs = [], piers = [];
    for (const e of edges(ring)) {
      if (e.len < 3) continue;
      const mx = (e.a[0] + e.b[0]) / 2, mz = (e.a[1] + e.b[1]) / 2;
      for (let k = 1; k < floors_ - 2; k++) slabs.push(frameBox(mx + e.nx * 0.1, mz + e.nz * 0.1, e.phi, k * tileH - 0.25, e.len - 1, 0.5, 0.5));
    }
    A(slabs.map(strip), M.bronzeDk);
    // four big iron-spot brick corner piers
    const PS = 7.0;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      piers.push(obbBox(o, su * (o.hu - PS / 2 + 0.5), sv * (o.hv - PS / 2 + 0.5), -sk, PS, PS, topH + crownH + sk));
    }
    A(piers.map(strip), M.ironBrick);
    // crown: dark vent-slot band between the brick piers, flat roof, antenna mast
    const cRing = obbRing(o, 1, 1, -0.5);
    A([walls(cRing, topH, topH + crownH, 1.7, crownH)], M.vent);
    A([cap(ring, topH + crownH)], M.roof, false);
    const core = [obbBox(o, o.hu * 0.2, 0, topH + crownH, o.hu * 0.5, o.hv * 0.4, 2.2), cyl(...obbPt(o, -o.hu * 0.3, o.hv * 0.2), topH + crownH, 0.14, 12, 6)];
    core.push(obbBox(o, -o.hu * 0.3, o.hv * 0.2, topH + crownH + 8, 1.6, 0.2, 0.2), obbBox(o, -o.hu * 0.3, o.hv * 0.2, topH + crownH + 11, 1.1, 0.2, 0.2));
    A(core.map(strip), M.metal);
    // glass lobby base on a low plinth
    const podRing = obbRing(o, 1, 1, G);
    A([walls(podRing, 0.9, lobbyH, 3.2, 3.1)], M.lobby);
    A([cap(podRing, lobbyH + 0.4)], M.roof, false);
    const lb = [obbBox(o, 0, 0, lobbyH, o.hu * 2 + 2 * G + 0.8, o.hv * 2 + 2 * G + 0.8, 0.4)];
    for (const [k, h] of [[1.2, 0.9], [2.4, 0.6], [3.6, 0.3]]) lb.push(obbBox(o, 0, 0, -sk, o.hu * 2 + 2 * G + k, o.hv * 2 + 2 * G + k, h + sk));
    for (let i = 0; i < 4; i++) lb.push(obbBox(o, (i % 2 ? 1 : -1) * (o.hu - 3), (i < 2 ? 1 : -1) * (o.hv + G + 0.2), 0.9, 0.5, 0.5, lobbyH - 0.9));
    A(lb.map(strip), M.concrete);
    colliders.addPolygon(obbRing(o, 1, 1, G + 0.6), base - sk, base + lobbyH);
    blocked.push(obbRing(o, 1, 1, G + 0.6));
    // entry canopy + apron toward the quad (apron graded level in prepare)
    const { alongU, cw, cd, sg, at } = L, bs = L.base;
    const cp = [alongU ? obbBox(o, 0, sg * (bs + cd / 2), 3.8, cw, cd, 0.3) : obbBox(o, sg * (bs + cd / 2), 0, 3.8, cd, cw, 0.3)];
    for (const s of [-1, 1]) cp.push(...column(...at(s * (cw / 2 - 0.4), cd - 0.4), 0, 0.15, 3.8));
    // columns are placed in world xz but local y: column() already uses y0 passed in -> local
    A(cp.map(strip), M.concrete);
    pavedRect(L.ac[0], L.ac[1], L.ang, 16, 12);
    for (const s of [-1, 1]) planterSpots.push(at(s * 7, 3));
  }

  // ---------------------------------------------------------------- MacOdrum Library
  function buildLibrary(b) {
    const ring = b.outer, H = b.height || 21, floorH = H / 5;
    const lb = S.lib ? S.lib.E : terrain.minUnder(ring); // entrance = paved plaza level (lidar); the west side drops, so skirt below
    const sk = Math.max(1, lb - lowestAlong(terrain, ring) + 0.8);
    const A = (g, m, c) => add(g, m, c, lb);           // local y: 0 = library floor, walls sink 1 m
    const plazaY = lb;
    const f = libFront(ring), { W, D, P2, rect, e } = f;
    // brick body: ground floor glazing + 4 upper ribbon floors
    A([walls(ring, -1, floorH, 4, floorH)], M.libGnd);
    if (sk > 1.1) A([walls(ring, -sk, -0.9, 4, 3)], M.concreteDk);
    A([walls(ring, floorH, H, 4, floorH)], M.lib);
    A([cap(ring, H)], M.roof, false);
    // slab-edge ribbons + roof parapet
    const slabs = [];
    for (const e1 of edges(ring)) {
      if (e1.len < 3) continue;
      const mx = (e1.a[0] + e1.b[0]) / 2, mz = (e1.a[1] + e1.b[1]) / 2;
      for (let k = 1; k <= 4; k++) slabs.push(frameBox(mx + e1.nx * 0.1, mz + e1.nz * 0.1, e1.phi, k * floorH - 0.05, e1.len, 0.5, 0.4));
    }
    slabs.push(...parapet(ring, H, 0.9, 0.4));
    A(slabs.map(strip), M.concrete);
    // roof plant: a couple of low mechanical boxes toward the middle
    const o = obb(ring), plant = [];
    for (const [u, v, su, sv, sh] of [[0, 0, 12, 7, 3.2], [-o.hu * 0.4, o.hv * 0.1, 6, 5, 2.4], [o.hu * 0.35, -o.hv * 0.1, 8, 5, 2.4]]) {
      const [x, z] = obbPt(o, u, v);
      if (pip(x, z, ring)) plant.push(obbBox(o, u, v, H, su, sv, sh));
    }
    A(plant.map(strip), M.louvre);

    // glass atrium on the quad face (east half; the west half of the face is the real entrance, with A11's ramp)
    const gh = 13.0, sA0 = 0, sA1 = W / 2, WA = sA1 - sA0, sAc = (sA0 + sA1) / 2;
    const P = (s, o2) => P2(s, o2);
    const atr = [P(sA0, -0.3), P(sA1, -0.3), P(sA1, D), P(sA0, D)];
    A([walls(atr, -1, gh, 3, 4.33)], M.glass);
    A([cap(atr, gh + 0.4)], M.roof, false);
    const phi = Math.atan2(f.zd[1], f.zd[0]);
    const fb = (s, o2, y0, al, ac, h) => frameBox(...P(s, o2), phi, y0, al, ac, h);
    const frame = [];
    frame.push(fb(sAc, D / 2 + 0.6, gh, WA + 2.4, D + 1.8, 0.4));      // overhanging roof slab
    const nP = Math.max(2, Math.round(WA / 3));
    for (let i = 0; i <= nP; i++) frame.push(fb(sA0 + (WA * i) / nP, D + 0.1, -1, 0.5, 0.5, gh + 1));
    for (const s of [sA0, sA1]) frame.push(fb(s, D / 2, -1, 0.5, D, gh + 1));
    frame.push(fb(sAc, D + 0.1, 4.1, WA, 0.45, 0.35), fb(sAc, D + 0.1, 8.4, WA, 0.45, 0.35));
    // flat projecting canopy over the real entrance doors at ~4 m (cantilevered, with a deep fascia)
    const sE0 = -12, sE1 = -3.2, o0e = 2.5;
    frame.push(fb((sE0 + sE1) / 2, 2.9, 3.9, sE1 - sE0 + 0.6, 6.0, 0.28), fb((sE0 + sE1) / 2, 5.85, 3.75, sE1 - sE0 + 0.6, 0.12, 0.55));
    A(frame.map(strip), M.concrete);
    // entrance doors in the main face
    A([fb(-7.4, 0.12, 0, 5.6, 0.2, 2.7)], M.bronzeDk);
    colliders.addPolygon(atr, lb - sk, lb + gh);
    blocked.push(atr);

    // plaza level = library floor level (lb); the quad lawn is Q lower (~1.7 m, REFS s.4). Broad steps + a front wall
    // with black rail run along the plaza's quad edge. A11's ramp (features.json macodrum-quad-ramp) reaches the west
    // end of the entrance landing at ~17.7 (flush with lb), so the levels meet.
    const Q = S.lib ? S.lib.Q : lb - 0.5, rise = lb - Q, N = Math.max(2, Math.ceil(rise / 0.17)), nT = N - 1, riser = rise / N, tread = 0.32;
    const Opl = D + 20.5, sS0 = -8, sS1 = 16, oEnd = Opl + nT * tread;
    const o0a = D + 2.5, oSe = 6, oSa = Opl;
    const sbox = (s0, s1, oa, ob, y0, y1) => strip(frameBox(...P2((s0 + s1) / 2, (oa + ob) / 2), phi, y0, s1 - s0, ob - oa, y1 - y0));
    const prism = (s0, s1, prof) => {
      const g = new T.ExtrudeGeometry(new T.Shape(prof.map(([oo, y]) => new T.Vector2(oo, y))), { depth: s1 - s0, bevelEnabled: false });
      const [x0, z0] = P2(s0, 0);
      g.applyMatrix4(new T.Matrix4().makeBasis(new T.Vector3(f.n[0], 0, f.n[1]), new T.Vector3(0, 1, 0), new T.Vector3(f.zd[0], 0, f.zd[1])).setPosition(x0, 0, z0));
      return strip(g.toNonIndexed());
    };
    const lowY = (S.lib ? S.lib.low : Q) - 0.4, treads = [], wl = [], rails = [];
    treads.push(sbox(sE0, sE1, -0.3, o0e, lb - 0.4, lb));              // entrance landing, flush with the plaza
    for (let k = 1; k <= nT; k++) {
      treads.push(sbox(sS0, sS1, Opl + (k - 1) * tread, Opl + k * tread, lowY, lb - k * riser));
      wl.push(sbox(sS0, sS1, Opl + k * tread - 0.04, Opl + k * tread, lb - k * riser - riser, lb - k * riser - riser + 0.03));
    }
    add(treads, M.concrete, true, 0);
    wl.push(sbox(-26, sS0 - 0.3, Opl - 0.4, Opl, lowY, lb), sbox(sS1 + 0.3, 22, Opl - 0.4, Opl, lowY, lb));   // front retaining walls
    for (const [a, c2] of [[sS0 - 0.3, sS0], [sS1, sS1 + 0.3]]) wl.push(prism(a, c2, [[Opl - 0.4, lowY], [oEnd + 0.3, lowY], [oEnd + 0.3, Q + 0.9], [Opl - 0.4, lb + 0.9]]));
    for (const g of wl) limeUV(g, f.zd, f.n);
    add(wl, M.limestone, true, 0);
    add([sbox(-26, sS0 - 0.3, Opl - 0.45, Opl + 0.06, lb, lb + 0.08), sbox(sS1 + 0.3, 22, Opl - 0.45, Opl + 0.06, lb, lb + 0.08)], M.concrete, true, 0); // coping
    // black rails: along the wall tops and both sides of the steps
    for (const [a, c2] of [[-26, sS0 - 0.3], [sS1 + 0.3, 22]]) {
      rails.push(sbox(a, c2, Opl - 0.25, Opl - 0.17, lb + 1.0, lb + 1.07));
      for (let s = a; s <= c2 + 0.01; s += 2.4) rails.push(sbox(s - 0.03, s + 0.03, Opl - 0.25, Opl - 0.17, lb, lb + 1.0));
    }
    for (const sr of [sS0 - 0.15, sS1 + 0.15, (sS0 + sS1) / 2]) {
      rails.push(prism(sr - 0.04, sr + 0.04, [[Opl - 0.3, lb + 1.0], [oEnd + 0.4, Q + 1.0], [oEnd + 0.4, Q + 1.07], [Opl - 0.3, lb + 1.07]]));
      for (let k = 0; k <= nT + 1; k += 2) { const oo = Opl + k * tread - 0.1, yy = Math.max(Q, lb - k * riser); rails.push(sbox(sr - 0.03, sr + 0.03, oo, oo + 0.06, yy, yy + 1.0)); }
    }
    add(rails, M.metal, true, 0);
    // walkable surfaces
    const oOf = (x, z) => f.dist(x, z);
    floors.push({ kind: 'landing', ring: rect(sE0, sE1, -0.3, o0e), heightAt: () => lb });
    floors.push({ kind: 'stairs', ring: rect(sS0, sS1, Opl, oEnd), heightAt: (x, z) => Math.min(lb, Math.max(Q, lb - riser * ((oOf(x, z) - Opl) / tread + 0.5))) });
    colliders.addPolygon(rect(-26, sS0 - 0.3, Opl - 0.4, Opl), lowY, lb + 1.0);
    colliders.addPolygon(rect(sS1 + 0.3, 22, Opl - 0.4, Opl), lowY, lb + 1.0);
    colliders.addPolygon(rect(sS0 - 0.3, sS0, Opl, oEnd + 0.3), lowY, lb + 0.9);
    colliders.addPolygon(rect(sS1, sS1 + 0.3, Opl, oEnd + 0.3), lowY, lb + 0.9);
    blocked.push(rect(-12, -3, -0.5, 3.5), rect(sS0 - 1, sS1 + 1, Opl - 1, oEnd + 1));

    // ---- north-west plaza edge: dressed limestone retaining wall, broad steps down to the lawn, switchback ramp (lidar-derived)
    if (S.nw) {
      const nw = S.nw, Lt = nwLayout(f, nw), { E, L, sE } = nw, lowB = Lt.base;
      const fbx = (s0, s1, o0, o1, y0, y1) => strip(frameBox(...P2((s0 + s1) / 2, (o0 + o1) / 2), phi, y0, s1 - s0, o1 - o0, y1 - y0));
      const sOf = (x, z) => (x - f.c[0]) * f.zd[0] + (z - f.c[1]) * f.zd[1];
      const stone = [], cope = [], conc = [], rl = [];
      // rails: posts at each point + top and mid rail between them (points are [x, y, z] at deck level)
      const rail = (pts3, h = 1.0) => {
        for (const [x, y, z] of pts3) rl.push(strip(new T.BoxGeometry(0.06, h, 0.06).toNonIndexed().translate(x, y + h / 2, z)));
        for (let i = 0; i < pts3.length - 1; i++) for (const hh2 of [h, h * 0.5]) {
          const a = pts3[i], b = pts3[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
          const g = new T.BoxGeometry(len, 0.05, 0.05).toNonIndexed();
          g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(1, 0, 0), new T.Vector3(dx / len, dy / len, dz / len)));
          g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + hh2, (a[2] + b[2]) / 2);
          rl.push(strip(g));
        }
      };
      const railLine = (sc, o0, o1, yf, h = 1.0, dz = 2.4) => { // along o at constant s
        const n = Math.max(1, Math.ceil(Math.abs(o1 - o0) / dz)), pts3 = [];
        for (let i = 0; i <= n; i++) { const o = o0 + ((o1 - o0) * i) / n, [x, z] = P2(sc, o); pts3.push([x, yf(o), z]); }
        rail(pts3, h);
      };
      // sloped slab (ramp leg / landing): top follows y0 -> y1 along the centre line, solid down to yb
      const decks = [];
      const slab = (x0, z0, y0, x1, z1, y1, w, yb) => {
        const len = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / len, uz = (z1 - z0) / len, px = -uz * w / 2, pz = ux * w / 2;
        const al = [x0 + px, z0 + pz], ar = [x0 - px, z0 - pz], bl = [x1 + px, z1 + pz], br = [x1 - px, z1 - pz];
        const V = (c, y) => [c[0], y, c[1]], pos = [];
        const q = (a, b, c, d) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
        q(V(al, y0), V(ar, y0), V(br, y1), V(bl, y1));              // top
        q(V(al, yb), V(al, y0), V(bl, y1), V(bl, yb));              // left side
        q(V(ar, y0), V(ar, yb), V(br, yb), V(br, y1));              // right side
        q(V(al, yb), V(ar, yb), V(ar, y0), V(al, y0));              // start end
        q(V(bl, y1), V(br, y1), V(br, yb), V(bl, yb));              // far end
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
        const uv = []; for (let i = 0; i < pos.length; i += 3) uv.push(pos[i] * 0.5, pos[i + 2] * 0.5);
        g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
        g.computeVertexNormals();
        decks.push(g);
      };
      // -- retaining wall along the edge (steps cheeks cut it), coping, rail
      const wallRange = (o0, o1) => {
        stone.push(fbx(sE - 2.4, sE - 0.05, o0, o1, lowB, E));
        cope.push(fbx(sE - 2.52, sE + 0.1, o0, o1, E, E + 0.08));
        colliders.addPolygon(rect(sE - 2.45, sE - 0.2, o0, o1), lowB, E + 1.05);
      };
      wallRange(0, Lt.oS0 - 0.35);
      wallRange(Lt.oS1 + 0.6, Lt.oR0 - 0.1);
      wallRange(Lt.oR1 + 0.1, Lt.oE);
      railLine(sE - 2.3, 0, Lt.oS0 - 0.35, () => E + 0.08);
      railLine(sE - 2.3, Lt.oS1 + 0.6, Lt.oR0 - 0.1, () => E + 0.08);
      railLine(sE - 2.3, Lt.oR1 + 0.1, Lt.oE, () => E + 0.08);
      // -- broad steps: treads from lowB up (solid), cheek walls with a cap and stepped black rails
      const trs = [], railW = [], railE = [];
      for (const sg of Lt.segs) {
        trs.push(fbx(sg.s0, sg.s1, Lt.oS0, Lt.oS1, lowB, sg.y));
        const top = sg.y + 0.95;
        for (const [oa, ob] of [[Lt.oS0 - 0.35, Lt.oS0], [Lt.oS1, Lt.oS1 + 0.6]]) { stone.push(fbx(sg.s0, sg.s1, oa, ob, lowB, top)); cope.push(fbx(sg.s0 - 0.02, sg.s1 + 0.02, oa - 0.04, ob + 0.04, top, top + 0.07)); }
        [Lt.oS0 - 0.17, Lt.oS1 + 0.3].forEach((o, i) => { const [x, z] = P2((sg.s0 + sg.s1) / 2, o); (i ? railE : railW).push([x, top + 0.07, z]); });
        // a darker nosing line on each tread edge
        if (!sg.landing) cope.push(fbx(sg.s0, sg.s0 + 0.035, Lt.oS0, Lt.oS1, sg.y, sg.y + 0.012));
      }
      rail(railW, 0.9); rail(railE, 0.9);
      for (const [oa, ob] of [[Lt.oS0 - 0.35, Lt.oS0], [Lt.oS1, Lt.oS1 + 0.6]]) {
        colliders.addPolygon(rect(Lt.sEnd, sE + 0.1, oa, ob), lowB, E + 1.05);
        stone.push(fbx(sE - 0.05, sE + 0.05, oa, ob, lowB, E));
      }
      add(trs, M.concrete, true, 0);
      floors.push({ kind: 'stairs', ring: rect(Lt.sEnd, sE + 3.6, Lt.oS0, Lt.oS1), heightAt: (x, z) => {
        const sv = sOf(x, z);
        if (sv >= sE) return E;
        for (const sg of Lt.segs) if (sv >= sg.s0 && sv <= sg.s1) return sg.y;
        return L;
      } });
      floors.push({ kind: 'plaza', ring: rect(sE - 2.4, sE + 3.6, Lt.oS1, Lt.oE), heightAt: () => E });
      floors.push({ kind: 'plaza', ring: rect(sE - 2.4, sE + 3.6, 0, Lt.oS0), heightAt: () => E });
      pavedRing(rect(sE, sE + 3.6, 0.65, Lt.oS0 - 0.35)); pavedRing(rect(sE - 0.1, sE + 3.6, Lt.oS1 + 0.6, Lt.oE));
      // -- straight ramp: lawn (far end) up to the plaza edge, solid deck with a rail each side
      {
        const oc = (Lt.oR0 + Lt.oR1) / 2, [rx0, rz0] = P2(Lt.sR, oc), [rx1, rz1] = P2(Lt.sRt, oc);
        slab(rx0, rz0, L, rx1, rz1, E, Lt.oR1 - Lt.oR0, lowB);
        floors.push({ kind: 'ramp', ring: rect(Lt.sR, Lt.sRt + 0.5, Lt.oR0, Lt.oR1), heightAt: (x, z) => Lt.yR(sOf(x, z)) });
        for (const oo of [Lt.oR0 - 0.08, Lt.oR1 + 0.08]) {
          const n = Math.ceil((Lt.sRt - Lt.sR) / 2.4), pts3 = [];
          for (let i = 0; i <= n; i++) { const sv = Lt.sR + ((Lt.sRt - Lt.sR) * i) / n, [x, z] = P2(sv, oo); pts3.push([x, Lt.yR(sv), z]); }
          rail(pts3, 1.0);
          for (let i = 0; i < n; i++) { const s0 = Lt.sR + ((Lt.sRt - Lt.sR) * i) / n, s1 = Lt.sR + ((Lt.sRt - Lt.sR) * (i + 1)) / n; colliders.addPolygon(rect(s0, s1, oo - 0.1, oo + 0.1), lowB, Lt.yR(s1) + 1.1); }
        }
      }
      blocked.push(rect(Lt.sR - 1, sE + 1, -0.5, Lt.oE + 0.5));
      for (const g of stone) limeUV(g, f.zd, f.n);
      add(stone, M.limestone, true, 0);
      add(cope.concat(conc), M.concrete, true, 0);
      add(rl, M.metal, true, 0);
      if (decks.length) { const m = new T.Mesh(mergeGeometries(decks.map(strip)), M.concreteDS); m.castShadow = true; m.receiveShadow = true; root.add(m); }
      S.nwBuilt = { N: Lt.N, riser: Lt.riser, flights: Lt.k, segs: Lt.segs.length, sEnd: Lt.sEnd };
    }

    // 2013 expansion also added glass on the west (far) side
    {
      const [qx, qz] = quadC;
      let wb = null;
      for (const e2 of edges(ring)) {
        const mx = (e2.a[0] + e2.b[0]) / 2, mz = (e2.a[1] + e2.b[1]) / 2, dl = Math.hypot(qx - mx, qz - mz) || 1;
        const sc = e2.len * Math.max(0, -(e2.nx * (qx - mx) + e2.nz * (qz - mz)) / dl);
        if (!wb || sc > wb.sc) wb = { e2, sc };
      }
      const e2 = wb.e2, W2 = Math.min(22, e2.len * 0.5), D2 = 5, h2 = 13;
      const cx2 = e2.a[0] + e2.dx * e2.len * 0.5, cz2 = e2.a[1] + e2.dz * e2.len * 0.5;
      const Q = (s, o2) => [cx2 + e2.dx * s + e2.nx * o2, cz2 + e2.dz * s + e2.nz * o2];
      const wr = [Q(-W2 / 2, -0.3), Q(W2 / 2, -0.3), Q(W2 / 2, D2), Q(-W2 / 2, D2)];
      const wy = Math.min(lb, terrain.minUnder(wr));
      const A2 = (g, m, c) => add(g, m, c, wy);
      A2([walls(wr, -1, h2, 3, 4.33)], M.glass);
      A2([cap(wr, h2 + 0.4)], M.roof, false);
      const ff = [frameBox(...Q(0, D2 / 2 + 0.4), e2.phi, h2, W2 + 1.6, D2 + 1.2, 0.4)];
      for (let i = 0; i <= 6; i++) ff.push(frameBox(...Q(-W2 / 2 + (W2 * i) / 6, D2 + 0.1), e2.phi, -1, 0.45, 0.45, h2 + 1));
      A2(ff.map(strip), M.concrete);
      colliders.addPolygon(wr, wy - 1, wy + h2);
      blocked.push(wr);
    }

    // plaza paving + mulch beds with limestone boulders beside the entrance
    pavedRing(rect(-11, 12, 3.5, Opl - 0.5));
    for (const [sa, sb, oa, ob] of [[12, 18, o0a, D + 11], [-22, -13, oSe + 1.5, D + 9]]) {
      beds.push(cap(rect(sa, sb, oa, ob), plazaY + 0.06));
      for (let i = 0; i < 7; i++) {
        const [bx, bz] = P2(sa + 0.8 + rnd() * (sb - sa - 1.6), oa + 0.8 + rnd() * (ob - oa - 1.6));
        boulders.push([bx, bz, 0.35 + rnd() * 0.45, rnd() * 6]);
      }
    }
    // red 'MacOdrum Library' sign on a post beside the steps
    {
      const [sx, sz] = P2(-2.2, 4.6), sy = plazaY;
      const post = [strip(frameBox(sx, sz, phi, sy, 0.12, 0.12, 2.3))];
      add(post, M.metal);
      const sm = new T.MeshStandardMaterial({ map: libSignTex(), roughness: 0.5 });
      for (const side of [1, -1]) {
        const p = new T.Mesh(new T.PlaneGeometry(1.1, 0.9), sm);
        p.position.set(sx + f.n[0] * side * 0.07, sy + 1.7, sz + f.n[1] * side * 0.07);
        p.rotation.y = side > 0 ? Math.atan2(f.n[0], f.n[1]) : Math.atan2(-f.n[0], -f.n[1]);
        root.add(p);
      }
      colliders.addCircle(sx, sz, 0.2);
    }
    // 'Carleton University' marker on the plaza, to one side, facing the library front
    const ang = Math.atan2(e.dz, e.dx);
    const sp = P(W / 2 + 7, D + 14);
    carletonSign(sp[0], sp[1], ang, [e.nx, e.nz]);
    planterSpots.push(P(W / 2 + 1, D + 3), P(W / 2 + 1, D + 11));
    return { e, P: (s, o2) => [f.c[0] + e.dx * s + e.nx * o2, f.c[1] + e.dz * s + e.nz * o2], W, D, plazaY };
  }

  // ---------------------------------------------------------------- paving + sign
  const planterSpots = [], beds = [], boulders = [], brickPavers = [], yellow = [];
  let kerbGeo = null, sculpt = null;
  const paverM = (() => { const t = paverTex(); return std({ map: t, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); })();
  const brickM = std({ map: brickPaverTex(), roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const kerbM = std({ color: 0xc9c6bd, roughness: 1, side: T.DoubleSide });
  const bedM = std({ color: 0x9a4a2e, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const pavers = [];
  function pavedRing(ring) {
    let y = 0;
    for (const [x, z] of ring) y += hAt(x, z);
    const g = cap(ring, y / ring.length + 0.05);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3, uv.getY(i) / 3);
    pavers.push(g);
  }
  const pavedRect = (x, z, ang, w, d) => pavedRing(rotRect(x, z, ang, w, d));
  function carletonSign(x, z, ang, n) {
    const L = 6.4, gy = hAt(x, z);
    const P0 = (u, y0, al, ac, h) => frameBox(x + Math.cos(ang) * u, z + Math.sin(ang) * u, ang, gy + y0 - 0.2, al, ac, h);
    const parts = [P0(0, 0, L + 0.6, 0.9, 0.38), P0(0, 0.18, L + 0.2, 0.6, 0.12)];
    for (const sg of [-1, 1]) {
      parts.push(P0(sg * (L / 2 - 0.2), 0.3, 0.55, 0.5, 1.6), P0(sg * (L / 2 - 0.2), 1.9, 0.75, 0.68, 0.14));
    }
    parts.push(P0(0, 1.62, L - 0.6, 0.45, 0.1), P0(0, 0.3, L - 0.6, 0.45, 0.1));
    add(parts.map(strip), M.concrete);
    const sm = new T.MeshStandardMaterial({ map: signTex(), roughness: 0.6 });
    for (const side of [1, -1]) {
      const p = new T.Mesh(new T.PlaneGeometry(L - 1.0, 1.2), sm);
      p.position.set(x + n[0] * side * 0.24, gy + 1.0, z + n[1] * side * 0.24);
      p.rotation.y = side > 0 ? Math.atan2(n[0], n[1]) : Math.atan2(-n[0], -n[1]);
      p.castShadow = false; p.receiveShadow = true;
      root.add(p);
    }
    colliders.addPolygon(rotRect(x, z, ang, 6.4, 0.8), gy - 0.2, gy + 2.2);
  }

  // ---------------------------------------------------------------- quad furniture
  function buildQuad() {
    const all = data.buildings.map((b) => b.outer);
    const inBuilding = (x, z) => {
      for (const r of all) if (pip(x, z, r)) return true;
      for (const r of blocked) if (pip(x, z, r)) return true;
      return false;
    };
    const clear = (x, z, m = 1.4) => !(inBuilding(x, z) || inBuilding(x + m, z) || inBuilding(x - m, z) || inBuilding(x, z + m) || inBuilding(x, z - m));
    const inBox = (x, z) => x > -310 && x < -140 && z > 330 && z < 480;

    // does (x,z) stand on a mapped walkway/road ribbon (centreline distance < half width + margin)?
    const ribbons = data.roads.filter((r) => r.pts && r.pts.length > 1 && !String(r.kind).startsWith('waterway') && !r.bridge && !r.campusTunnel && !r.tunnelKind);
    const ribbonHit = (x, z, m = 0.4) => {
      for (const r of ribbons) {
        const hw = (r.width || 2) / 2 + m;
        for (let i = 0; i < r.pts.length - 1; i++) {
          const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
          if (Math.hypot(x - (ax + dx * t), z - (az + dz * t)) < hw) return true;
        }
      }
      return false;
    };

    // ---- quad data: footways, stairs, existing street furniture (all from data / registered floors)
    const paths = data.roads.filter((r) => ['footway', 'path', 'pedestrian'].includes(r.kind) && r.pts.length > 1 && !r.bridge && r.pts.some(([x, z]) => inBox(x, z)));
    const stepRoads = data.roads.filter((r) => r.kind === 'steps' && r.pts.length > 1 && r.pts.some(([x, z]) => inBox(x, z)));
    const segD = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)); return Math.hypot(ax + dx * t - x, az + dz * t - z); };
    const pathHW = (r) => Math.max(r.width || 2.5, 2.8) / 2; // ground.js draws footways at max(width, 2.8)
    // nearest footway centreline: {d, px, pz}
    const nearPath = (x, z, list = paths) => {
      let best = { d: 1e9, px: x, pz: z, hw: 1.4 };
      for (const r of list) for (let i = 0; i < r.pts.length - 1; i++) {
        const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
        if (d < best.d) best = { d, px, pz, hw: pathHW(r) };
      }
      return best;
    };
    const stairRings = (floors || []).filter((f) => ['stairs', 'steps', 'ramp', 'landing', 'court'].includes(f.kind) && f.ring && f.ring.some(([x, z]) => inBox(x, z)));
    const onStairs = (x, z, m = 0.9) => {
      for (const r of stairRings) {
        if (pip(x, z, r) || pip(x + m, z, r) || pip(x - m, z, r) || pip(x, z + m, r) || pip(x, z - m, r)) return true;
      }
      for (const rd of stepRoads) for (let i = 0; i < rd.pts.length - 1; i++) if (segD(x, z, ...rd.pts[i], ...rd.pts[i + 1]) < (rd.width || 2) / 2 + m) return true;
      return false;
    };
    const cityAll = ctx.streetlights?.lights || ctx.streetlights || [];
    const lamps = [], benches = [];
    // lamps: the OSM lamp points in the quad (props.js skips them here); drop those that a City light already covers
    for (const [x, z] of data.points.lamp || []) {
      if (!inBox(x, z) || inBuilding(x, z) || onStairs(x, z, 0.5) || ribbonHit(x, z, -0.2)) continue;
      if (cityAll.some((c) => Math.hypot(c[0] - x, c[1] - z) < 6)) continue;
      lamps.push([x, z]);
    }
    // benches: the OSM bench points in the quad (props.js skips them here), seat turned toward the nearest footway
    for (const [x, z] of data.points.bench || []) {
      if (!inBox(x, z) || !clear(x, z, 0.8) || onStairs(x, z, 0.6) || ribbonHit(x, z, -0.25)) continue;
      const n = nearPath(x, z);
      benches.push([x, z, Math.atan2(n.px - x, n.pz - z)]);
    }
    // extra lamps / benches flanking the glass front
    if (libInfo) {
      const { P, W, D } = libInfo;
      for (const s of [-W / 2 - 3, W / 2 + 3]) { const q = P(s, D + 8); if (!ribbonHit(q[0], q[1])) lamps.push(q); }
      for (const s of [-W / 2 + 2, W / 2 - 2]) benches.push([...P(s, D + 12), Math.atan2(-libInfo.e.nz, -libInfo.e.nx) + Math.PI]);
    }
    for (const [x, z] of lamps) colliders.addCircle(x, z, 0.3);
    const hh = hAt;

    // --- lamp posts (instanced, vertex-coloured)
    const col = (g, c) => {
      const cc = new T.Color(c), a = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < a.length; i += 3) { a[i] = cc.r; a[i + 1] = cc.g; a[i + 2] = cc.b; }
      g.setAttribute('color', new T.BufferAttribute(a, 3));
      return g;
    };
    const part = (g, c) => col(g.toNonIndexed(), c);
    const vm = std({ vertexColors: true, roughness: 0.7 });
    const inst = (geo, mat, list, place) => {
      if (!list.length) return;
      const m = new T.InstancedMesh(geo, mat, list.length);
      const d = new T.Object3D();
      list.forEach((it, i) => { place(d, it); d.updateMatrix(); m.setMatrixAt(i, d.matrix); });
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      root.add(m);
    };
    const lampGeo = mergeGeometries([
      part(new T.CylinderGeometry(0.2, 0.26, 0.5, 8).translate(0, 0.25, 0), '#33373b'),
      part(new T.CylinderGeometry(0.07, 0.1, 4.6, 8).translate(0, 2.55, 0), '#3a3e42'),
      part(new T.BoxGeometry(1.0, 0.07, 0.07).translate(0.4, 4.8, 0), '#3a3e42'),
      part(new T.BoxGeometry(0.55, 0.12, 0.3).translate(0.85, 4.78, 0), '#2d3033'),
      part(new T.BoxGeometry(0.45, 0.04, 0.22).translate(0.85, 4.7, 0), '#f6efd2'),
    ]);
    inst(lampGeo, vm, lamps, (d, [x, z]) => { d.position.set(x, hh(x, z), z); d.rotation.set(0, Math.atan2(quadC[0] - x, quadC[1] - z) - Math.PI / 2, 0); d.scale.set(1, 1, 1); });

    // --- benches
    const benchGeo = mergeGeometries([
      part(new T.BoxGeometry(1.9, 0.07, 0.55).translate(0, 0.47, 0), '#8a5a2e'),
      part(new T.BoxGeometry(1.9, 0.45, 0.06).translate(0, 0.78, -0.25).rotateX(-0.12), '#8a5a2e'),
      part(new T.BoxGeometry(0.08, 0.47, 0.5).translate(-0.85, 0.235, 0), '#2d3033'),
      part(new T.BoxGeometry(0.08, 0.47, 0.5).translate(0.85, 0.235, 0), '#2d3033'),
    ]);
    inst(benchGeo, vm, benches, (d, [x, z, a]) => { d.position.set(x, hh(x, z), z); d.rotation.set(0, a, 0); d.scale.set(1, 1, 1); });

    // --- planters (concrete drum + fall shrub), two foliage colours
    const planter = (leaf, leaf2) => mergeGeometries([
      part(new T.CylinderGeometry(0.8, 0.85, 0.7, 14).translate(0, 0.35, 0), '#aaa79e'),
      part(new T.CylinderGeometry(0.7, 0.7, 0.05, 14).translate(0, 0.7, 0), '#4a3a2a'),
      part(new T.IcosahedronGeometry(0.55, 1).translate(0.1, 1.05, 0), leaf),
      part(new T.IcosahedronGeometry(0.4, 1).translate(-0.3, 0.95, 0.2), leaf2),
      part(new T.IcosahedronGeometry(0.35, 1).translate(0.2, 1.0, -0.35), leaf2),
    ]);
    // extra planters scattered along the quad edge of the library and between benches
    const pl = planterSpots.filter(([x, z]) => clear(x, z, 0.8));
    const half = Math.ceil(pl.length / 2);
    inst(planter('#d4731c', '#c0392b'), vm, pl.slice(0, half), (d, [x, z]) => { d.position.set(x, hh(x, z), z); d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1); });
    inst(planter('#d9a21f', '#b5481c'), vm, pl.slice(half), (d, [x, z]) => { d.position.set(x, hh(x, z), z); d.rotation.set(0, 1, 0); d.scale.set(1, 1, 1); });
    for (const [x, z] of pl) colliders.addCircle(x, z, 0.85);

    // limestone boulders in the mulch beds
    const boulderGeo = part(new T.IcosahedronGeometry(1, 1).scale(1, 0.62, 0.85).translate(0, 0.35, 0), '#b4b3aa');
    inst(boulderGeo, vm, boulders, (d, [x, z, sc, ry]) => { d.position.set(x, hh(x, z) - 0.1, z); d.rotation.set(0, ry, 0); d.scale.set(sc * 1.4, sc * 1.4, sc * 1.4); });
    for (const [x, z, sc] of boulders) colliders.addCircle(x, z, sc * 1.1);
    if (beds.length) { const m = new T.Mesh(mergeGeometries(beds.map(strip)), bedM); m.receiveShadow = true; root.add(m); }

    // ---- paved centre: the busiest footway junction on the quad lawn gets a draped paver patch (photo: Carleton_Quad_2020)
    const lawn = (data.areas.filter((a) => a.kind === 'grass' && a.outer.some(([x, z]) => inBox(x, z)))
      .sort((p, q) => q.outer.length - p.outer.length)[0] || {}).outer || null;
    let hub = null;
    {
      const nodes = [];
      for (const r of paths) for (const [x, z] of r.pts) if (inBox(x, z) && (!lawn || pip(x, z, lawn))) nodes.push([x, z, r]);
      let bestScore = -1;
      for (const [x, z] of nodes) {
        const ways = new Set(nodes.filter(([a, b]) => Math.hypot(a - x, b - z) < 6).map((n) => n[2])).size;
        const open = clear(x, z, 4) && !onStairs(x, z, 3) ? 1 : 0;
        const sc = open * (ways * 100 - Math.hypot(x - quadC[0], z - quadC[1]));
        if (sc > bestScore) { bestScore = sc; hub = [x, z]; }
      }
    }
    const drapedPatch = (cx, cz, rad, lift) => {
      const step = 1.25, pos = [], uv = [], nor = [];
      const vtx = (x, z) => { pos.push(x, hh(x, z) + lift, z); uv.push(x / 2.4, z / 2.4); nor.push(0, 1, 0); };
      const inside = (x, z) => { const q = Math.hypot(x - cx, z - cz) / rad; return q < 1 && !inBuilding(x, z) && !onStairs(x, z, 0.3); };
      for (let x = cx - rad; x < cx + rad; x += step) for (let z = cz - rad; z < cz + rad; z += step) {
        if (!(inside(x + step / 2, z + step / 2))) continue;
        vtx(x, z); vtx(x, z + step); vtx(x + step, z); vtx(x + step, z); vtx(x, z + step); vtx(x + step, z + step);
      }
      if (!pos.length) return null;
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      return g;
    };
    if (hub) { const g = drapedPatch(hub[0], hub[1], 6.5, 0.07); if (g) brickPavers.push(g); }
    // yellow bench on the paved centre (photo), facing the junction centre from the lawn side
    if (hub) {
      const bx = hub[0] + 3.2, bz = hub[1] - 2.2;
      if (clear(bx, bz, 1) && !ribbonHit(bx, bz, -0.1)) yellow.push([bx, bz, Math.atan2(hub[0] - bx, hub[1] - bz)]);
    }

    // ---- concrete path edges: a low kerb strip along both sides of every quad footway (skipped at crossings, stairs, buildings)
    {
      const pos = [], nor = [], uvA = [];
      const KW = 0.16, KH = 0.1, KD = 0.04, STEP = 1.6;
      const quad4 = (a, b, c, d, n) => { for (const p of [a, b, c, a, c, d]) { pos.push(...p); nor.push(...n); uvA.push(p[0] / 4, p[2] / 4); } };
      for (const r of paths) {
        const hw = pathHW(r), pts = [];
        // resample the polyline every STEP metres
        for (let i = 0; i < r.pts.length - 1; i++) {
          const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], L = Math.hypot(bx - ax, bz - az);
          for (let k = 0; k < Math.max(1, Math.ceil(L / STEP)); k++) { const t = k / Math.max(1, Math.ceil(L / STEP)); pts.push([ax + (bx - ax) * t, az + (bz - az) * t, (bx - ax) / L, (bz - az) / L]); }
        }
        const last = r.pts[r.pts.length - 1], pl = pts[pts.length - 1] || [0, 0, 1, 0];
        pts.push([last[0], last[1], pl[2], pl[3]]);
        for (const sg of [-1, 1]) {
          const prev = [];
          for (const [x, z, dx, dz] of pts) {
            const ox = x - dz * (hw + KW / 2) * sg, oz = z + dx * (hw + KW / 2) * sg;
            const others = paths.filter((q) => q !== r);
            const crossing = nearPath(ox, oz, others).d < nearPath(ox, oz, others).hw + 0.5;
            const ok2 = inBox(ox, oz) && !inBuilding(ox, oz) && !onStairs(ox, oz, 1.2) && !crossing && !(hub && Math.hypot(ox - hub[0], oz - hub[1]) < 6.7);
            prev.push(ok2 ? [ox, oz, dx, dz] : null);
          }
          for (let i = 0; i < prev.length - 1; i++) {
            const A = prev[i], B = prev[i + 1];
            if (!A || !B || Math.hypot(A[0] - B[0], A[1] - B[1]) > STEP * 2) continue;
            const hwK = KW / 2;
            const e = (P, o) => [P[0] - P[3] * o * sg, P[1] + P[2] * o * sg]; // lateral offset around the kerb centre
            const mk = (P, o, up) => { const [x, z] = e(P, o); return [x, hh(P[0], P[1]) + up, z]; };
            const yT = (P) => hh(P[0], P[1]) + KH, yB = (P) => hh(P[0], P[1]) - KD;
            const tl = (P, o, y) => { const [x, z] = e(P, o); return [x, y, z]; };
            // top
            quad4(tl(A, -hwK, yT(A)), tl(B, -hwK, yT(B)), tl(B, hwK, yT(B)), tl(A, hwK, yT(A)), [0, 1, 0]);
            // inner (path-side) and outer sides
            quad4(tl(A, -hwK, yB(A)), tl(B, -hwK, yB(B)), tl(B, -hwK, yT(B)), tl(A, -hwK, yT(A)), [-(-A[3]) * sg * -1, 0, 0]);
            quad4(tl(B, hwK, yB(B)), tl(A, hwK, yB(A)), tl(A, hwK, yT(A)), tl(B, hwK, yT(B)), [0, 0, 0]);
          }
        }
      }
      if (pos.length) {
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new T.Float32BufferAttribute(uvA, 2));
        g.computeVertexNormals();
        kerbGeo = g;
      }
    }

    // ---- rust-brown abstract sculpture (photo: Carleton_Quad_2020): on the open lawn, best clearance from paths, buildings,
    // lidar crowns, OSM trees and furniture, preferring the neighbourhood of the paved centre
    if (lawn && hub) {
      const crowns = (ctx.canopy && ctx.canopy.trees) || [];
      const furn = [...benches, ...lamps, ...(data.points.picnic || []), ...(data.points.bin || [])];
      let best = null;
      const bb = lawn.reduce((m, [x, z]) => [Math.min(m[0], x), Math.max(m[1], x), Math.min(m[2], z), Math.max(m[3], z)], [1e9, -1e9, 1e9, -1e9]);
      for (let x = bb[0]; x <= bb[1]; x += 1.5) for (let z = bb[2]; z <= bb[3]; z += 1.5) {
        if (!pip(x, z, lawn) || !clear(x, z, 3) || onStairs(x, z, 3)) continue;
        let c = Math.min(8, nearPath(x, z).d - 1.4);
        for (const [tx, tz, , r] of crowns) { if (Math.abs(tx - x) < 12 && Math.abs(tz - z) < 12) c = Math.min(c, Math.hypot(tx - x, tz - z) - (r || 3)); }
        for (const [tx, tz] of data.trees || []) if (Math.abs(tx - x) < 8 && Math.abs(tz - z) < 8) c = Math.min(c, Math.hypot(tx - x, tz - z) - 1.5);
        for (const [fx, fz] of furn) if (Math.abs(fx - x) < 8 && Math.abs(fz - z) < 8) c = Math.min(c, Math.hypot(fx - x, fz - z) - 0.5);
        if (c < 2.5) continue;
        const sc = c - 0.12 * Math.hypot(x - hub[0], z - hub[1]);
        if (!best || sc > best.sc) best = { x, z, sc, c };
      }
      if (best) sculpt = [best.x, best.z, Math.atan2(hub[0] - best.x, hub[1] - best.z)];
    }
    if (kerbGeo) { const m = new T.Mesh(kerbGeo, kerbM); m.receiveShadow = true; m.castShadow = false; root.add(m); }
    if (brickPavers.length) { const m = new T.Mesh(mergeGeometries(brickPavers.map(strip)), brickM); m.receiveShadow = true; root.add(m); }
    // yellow bench + sculpture (vertex-coloured, instanced / merged)
    const yellowBenchGeo = mergeGeometries([
      part(new T.BoxGeometry(1.9, 0.07, 0.55).translate(0, 0.47, 0), '#e2b81c'),
      part(new T.BoxGeometry(1.9, 0.45, 0.06).translate(0, 0.78, -0.25).rotateX(-0.12), '#e2b81c'),
      part(new T.BoxGeometry(0.08, 0.47, 0.5).translate(-0.85, 0.235, 0), '#2d3033'),
      part(new T.BoxGeometry(0.08, 0.47, 0.5).translate(0.85, 0.235, 0), '#2d3033'),
    ]);
    if (yellow.length) inst(yellowBenchGeo, vm, yellow, (d, [x, z, a]) => { d.position.set(x, hh(x, z), z); d.rotation.set(0, a, 0); d.scale.set(1, 1, 1); });
    if (sculpt) {
      const [sx, sz, sa] = sculpt, sy = hh(sx, sz);
      const rust = ['#6e3a22', '#7b4128', '#5c301c'];
      const gs = [
        part(new T.BoxGeometry(0.8, 0.12, 0.7).translate(0, 0.06, 0), '#5a2f1c'),                     // plinth plate
        part(new T.BoxGeometry(0.55, 2.7, 0.42).translate(0, 1.47, 0), rust[0]),                      // main slab
        part(new T.BoxGeometry(0.62, 0.55, 0.5).translate(0.04, 3.0, 0.02), rust[1]),                 // head block
        part(new T.BoxGeometry(0.28, 0.5, 0.36).translate(0.34, 3.28, 0), rust[2]),                   // crest
        part(new T.BoxGeometry(0.2, 1.1, 0.3).translate(-0.4, 1.9, 0.06), rust[2]),                   // side fin
        part(new T.BoxGeometry(0.3, 0.14, 0.44).translate(-0.02, 2.52, 0.02), '#3a1d10'),             // shadow gap
      ];
      const geo = mergeGeometries(gs);
      geo.rotateY(sa);
      geo.translate(sx, sy - 0.05, sz);
      const m = new T.Mesh(geo, vm); m.castShadow = true; m.receiveShadow = true; root.add(m);
      colliders.addCircle(sx, sz, 0.55);
      S.sculpture = { x: sx, z: sz };
    }
    S.hub = hub;

    // paving
    if (pavers.length) {
      const m = new T.Mesh(mergeGeometries(pavers.map(strip)), paverM);
      m.receiveShadow = true; root.add(m);
    }
  }

  if (dunton) buildDunton(dunton);
  if (lib) libInfo = buildLibrary(lib);
  buildQuad();
  ctx.coreState = S; // debug / tests: S.hub, S.sculpture, S.lib
}
