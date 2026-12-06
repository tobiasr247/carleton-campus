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
    terrain.flatten(f.rect(-26, 22, -2, Opl), E);
    S.lib = { E, Q, low: Math.min(Q, ...edge) };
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
    add(wl, M.concreteDk, true, 0);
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
  const planterSpots = [], beds = [], boulders = [];
  const paverM = (() => { const t = paverTex(); return std({ map: t, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); })();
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

    // walk footways that cross the quad
    const paths = data.roads.filter((r) => ['footway', 'path', 'pedestrian'].includes(r.kind) && r.pts.length > 1 && !r.bridge && r.pts.some(([x, z]) => inBox(x, z)));
    const lamps = [], benches = [];
    const sep = (list, x, z, d) => list.every(([a, b]) => Math.hypot(a - x, b - z) > d);
    let side = 1;
    for (const r of paths) {
      let acc = 15, accB = 22;
      for (let i = 0; i < r.pts.length - 1; i++) {
        const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
        const len = Math.hypot(bx - ax, bz - az); if (len < 0.1) continue;
        const dx = (bx - ax) / len, dz = (bz - az) / len;
        for (let s = 0; s < len; s += 1) {
          acc += 1; accB += 1;
          const px = ax + dx * s, pz = az + dz * s;
          if (!inBox(px, pz)) continue;
          if (acc > 30) {
            const x = px - dz * 2.7 * side, z = pz + dx * 2.7 * side;
            if (clear(x, z) && !ribbonHit(x, z) && sep(lamps, x, z, 18)) { lamps.push([x, z]); acc = 0; side = -side; }
          }
          if (accB > 52) {
            const x = px + dz * 2.4 * side, z = pz - dx * 2.4 * side;
            if (clear(x, z, 1.2) && sep(benches, x, z, 25) && sep(lamps, x, z, 5)) {
              benches.push([x, z, Math.atan2(dz * side, -dx * side)]); accB = 0;
            }
          }
        }
      }
    }
    // extra lamps flanking the glass front and the sign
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

    // paving
    if (pavers.length) {
      const m = new T.Mesh(mergeGeometries(pavers.map(strip)), paverM);
      m.receiveShadow = true; root.add(m);
    }
  }

  if (dunton) buildDunton(dunton);
  if (lib) libInfo = buildLibrary(lib);
  buildQuad();
}
