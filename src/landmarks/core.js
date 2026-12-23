// A6 — Dunton Tower, MacOdrum Library and the quad/plaza furniture.
// Built on the real OSM footprints (b.outer). All static geometry goes into one bucket per material (one mesh each).
// NB buildings.js already adds the solid footprint collider for claimed buildings; only add colliders for what sticks out of it.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pip } from '../geom.js';
import { pbr } from '../materials.js';

export const claims = ['dunton', 'library'];

let T; // THREE (from ctx)

// ---------------------------------------------------------------- geometry helpers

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
// MacOdrum white metal panels: one tile = 4.8 m x 1.2 m (two 0.6 m courses, staggered vertical joints)
const PANEL_W = 4.8, PANEL_H = 1.2;
const panelTex = () => {
  const t = tex(512, 128, (g, w, h) => {
    g.fillStyle = '#e3e6e9'; g.fillRect(0, 0, w, h);
    for (let r = 0; r < 2; r++) for (let k = 0; k < 2; k++) {
      const x = (k * w) / 2 + (r ? w / 4 : 0), tone = 224 + Math.floor(rnd() * 10);
      g.fillStyle = `rgb(${tone},${tone + 3},${tone + 6})`;
      for (const off of [0, -w]) g.fillRect(x + off, (r * h) / 2, w / 2, h / 2);
      g.fillStyle = '#a7adb4'; g.fillRect(x % w, (r * h) / 2, 2, h / 2);
    }
    for (let r = 0; r < 2; r++) { g.fillStyle = '#989ea6'; g.fillRect(0, (r * h) / 2, w, 3); g.fillStyle = '#f4f6f8'; g.fillRect(0, (r * h) / 2 + 3, w, 1); }
    speckle(g, w, h, 200, '90,95,100', 0.04);
  });
  t.repeat.set(1 / PANEL_W, 1 / PANEL_H);
  return t;
};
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
// one atlas for all lettering (plain sans, no logos). Regions in pixels [x, y, w, h].
const SIGNS = { campus: [0, 0, 1024, 256], library: [0, 256, 300, 240], dunton: [320, 256, 300, 200] };
const signAtlas = () => tex(1024, 512, (g) => {
  const F = 'system-ui, "Segoe UI", Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#26282b'; g.fillRect(0, 0, 1024, 256);
  g.fillStyle = '#c8102e'; g.fillRect(0, 0, 28, 256);
  g.fillStyle = '#f2f0ea'; g.font = `600 104px ${F}`; g.fillText('CARLETON', 553, 87);
  g.font = `400 64px ${F}`; g.fillText('UNIVERSITY', 553, 190);
  const red = (x, y, w, h, a, b, num) => {
    g.fillStyle = '#9c1b2a'; g.fillRect(x, y, w, h);
    g.fillStyle = '#26282b'; g.fillRect(x, y + h * 0.8, w, h * 0.2);
    g.fillStyle = '#f4f1ea'; g.font = `600 ${Math.round(h * 0.23)}px ${F}`;
    g.fillText(a, x + w / 2, y + h * 0.2); g.fillText(b, x + w / 2, y + h * 0.46);
    g.font = `600 ${Math.round(h * 0.13)}px ${F}`; g.fillText(num, x + w * 0.85, y + h * 0.69);
  };
  red(...SIGNS.library, 'MacOdrum', 'Library', '2');
  red(...SIGNS.dunton, 'Dunton', 'Tower', '17');
}, 4);

// ---------------------------------------------------------------- build
export function build(ctx) {
  T = ctx.THREE;
  const { scene, data, colliders, terrain, floors } = ctx;
  const hAt = (x, z) => terrain.heightAt(x, z);
  const root = new T.Group();
  root.name = 'landmarks-core';
  scene.add(root);
  const reflect = !!(ctx.quality?.reflections && ctx.envMap), low = ctx.quality?.level === 'low';

  const std = (o) => new T.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...o });
  const surf = (name, o) => new T.MeshStandardMaterial(pbr(name, o));
  const env = (o, intensity) => std(reflect ? { ...o, envMap: ctx.envMap, envMapIntensity: intensity } : { ...o, metalness: Math.min(o.metalness ?? 0, 0.2) });
  const offs = (n) => ({ polygonOffset: true, polygonOffsetFactor: -n, polygonOffsetUnits: -n });

  // one mesh per bucket: [material, castShadow, uvMode ('world' = metres), keep vertex colours]
  const B = {};
  const bucket = (name, mat, cast = true, world = false, color = false) => { B[name] = { mat, cast, world, color, geos: [] }; };
  bucket('brick', surf('brick', { color: 0xc4a590 }), true, true);
  bucket('brickDk', surf('brick', { color: 0x8c7468 }), false, true);
  bucket('conc', surf('concrete', { color: 0xcbc6ba }), true, true);
  bucket('concDk', surf('concrete', { color: 0x8a867e }), true, true);
  bucket('concDS', surf('concrete', { color: 0xcbc6ba, side: T.DoubleSide }), false, true);
  bucket('roof', std({ color: 0x55585c, roughness: 1 }), false);
  bucket('metal', std({ color: 0x24272b, roughness: 0.55, metalness: 0.4 }), true);
  bucket('alu', env({ color: 0xb9bec4, roughness: 0.42, metalness: 0.55 }, 0.9), true);
  bucket('panel', env({ map: panelTex(), color: 0xf2f4f6, roughness: 0.45, metalness: 0.3 }, 0.8), true, true);
  bucket('glass', env({ color: 0xffffff, vertexColors: true, roughness: low ? 0.25 : 0.06, metalness: 0.85 }, 1.05), true, false, true);
  // the blue sky mirrors as royal blue: warm the reflectance so sunlit glass lands near the photos (grey-blue Dunton,
  // pale neutral library). On low there is no sky to mirror: just lift the tints so glass is not black.
  if (reflect) B.glass.mat.color.setRGB(3, 1.8, 0.95); else B.glass.mat.color.setScalar(1.8);
  bucket('lime', surf('limestone', { color: 0xbab8ae }), true, true);
  bucket('paver', surf('sidewalk', { color: 0xefe9dc, ...offs(2) }), false, true);
  bucket('brickPaver', std({ map: brickPaverTex(), roughness: 1, ...offs(3) }), false);
  bucket('mulch', std({ color: 0x8e4429, roughness: 1, ...offs(2) }), false);
  const vm = std({ vertexColors: true, roughness: 0.75 });
  bucket('vc', vm, true, false, true);
  bucket('signs', std({ map: signAtlas(), roughness: 0.55 }), false);

  // add geometries to a bucket; y lifts them (buildings are authored with local y = 0 at their entrance level)
  const add = (name, geos, y = 0) => {
    const b = B[name];
    for (let g of [].concat(geos)) {
      if (!g) continue;
      if (g.index) g = g.toNonIndexed();
      if (y) g.translate(0, y, 0);
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k) && !(k === 'color' && b.color)) g.deleteAttribute(k);
      if (!g.attributes.uv) g.setAttribute('uv', new T.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (b.world) worldUV(g);
      b.geos.push(g);
    }
  };
  // metre UVs: walls u along the wall, v = height; flat faces x,z
  const worldUV = (g) => {
    const P = g.attributes.position, N = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i);
      if (Math.abs(ny) > 0.6) uv.setXY(i, x, z);
      else { const l = Math.hypot(nx, nz) || 1; uv.setXY(i, (-x * nz + z * nx) / l, y); }
    }
  };
  const paint = (g, c) => {
    const cc = new T.Color(c), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < a.length; i += 3) { a[i] = cc.r; a[i + 1] = cc.g; a[i + 2] = cc.b; }
    g.setAttribute('color', new T.BufferAttribute(a, 3));
    return g;
  };
  const part = (g, c) => paint(g.index ? g.toNonIndexed() : g, c);
  // flat quad facing n=(nx,nz): from p0 to p1, y0..y1, pushed out by d
  const face = (p0, p1, n, y0, y1, d = 0) => {
    let [ax, az] = p0, [bx, bz] = p1;
    if (-(bz - az) * n[0] + (bx - ax) * n[1] < 0) [ax, az, bx, bz] = [bx, bz, ax, az];
    ax += n[0] * d; az += n[1] * d; bx += n[0] * d; bz += n[1] * d;
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute([ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az], 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(Array(6).fill([n[0], 0, n[1]]).flat(), 3));
    g.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
    return g;
  };
  // curtain wall: one glass quad per pane with a slightly tilted normal and its own tint (real walls never reflect as one
  // flat mirror), then thin mullions / floor transoms standing proud of it
  function curtain(p0, p1, n, y0, y1, o) {
    const { paneW = 1.3, floorH = 3.2, tint = 0x52627a, sill = 0, mull = 'metal', spandrel = null, mw = 0.07 } = o;
    const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), nc = Math.max(1, Math.round(len / paneW)), nr = Math.max(1, Math.round((y1 - y0) / floorH));
    const dx = (p1[0] - p0[0]) / nc, dz = (p1[1] - p0[1]) / nc, fh = (y1 - y0) / nr;
    const at = (i) => [p0[0] + dx * i, p0[1] + dz * i];
    const base = new T.Color(tint), sp = spandrel != null ? new T.Color(spandrel) : null;
    const pane = (i, ya, yb, colr) => {
      const g = face(at(i), at(i + 1), n, ya, yb);
      const N = g.attributes.normal, t = (rnd() - 0.5) * 0.035, up = (rnd() - 0.5) * 0.028;
      for (let k = 0; k < 6; k++) { const v = new T.Vector3(n[0] - n[1] * t, up, n[1] + n[0] * t).normalize(); N.setXYZ(k, v.x, v.y, v.z); }
      const c = colr.clone().multiplyScalar(0.9 + rnd() * 0.2), a = [];
      for (let k = 0; k < 6; k++) a.push(c.r, c.g, c.b);
      g.setAttribute('color', new T.Float32BufferAttribute(a, 3));
      add('glass', g);
    };
    for (let r = 0; r < nr; r++) for (let i = 0; i < nc; i++) {
      const ya = y0 + r * fh, mid = ya + fh * sill;
      if (sill > 0) pane(i, ya, mid, sp || base);
      pane(i, mid, ya + fh, base);
    }
    for (let i = 0; i <= nc; i++) {
      const [x, z] = at(i), tx = dx / (Math.hypot(dx, dz) || 1), tz = dz / (Math.hypot(dx, dz) || 1);
      add(mull, face([x - tx * mw / 2, z - tz * mw / 2], [x + tx * mw / 2, z + tz * mw / 2], n, y0, y1, 0.05));
    }
    for (let r = 0; r <= nr; r++) {
      const y = y0 + r * fh;
      add(mull, face(p0, p1, n, y - mw / 2, y + mw / 2, 0.06));
      if (sill > 0 && r < nr) add(mull, face(p0, p1, n, y + fh * sill - 0.02, y + fh * sill + 0.02, 0.06));
    }
  }
  // black picket railing along 3D points [x, y, z] (photo MainQuad_Carleton_2019): posts, two rails, pickets
  function picket(pts3, h = 1.05, gap = 0.16) {
    const bar = (a, b, t) => {
      const d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
      const g = new T.BoxGeometry(len, t, t);
      g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(1, 0, 0), d.normalize()));
      g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
      add('metal', g);
    };
    const up = (p, dy) => [p[0], p[1] + dy, p[2]];
    pts3.forEach((p) => add('metal', new T.BoxGeometry(0.07, h + 0.04, 0.07).translate(p[0], p[1] + h / 2, p[2])));
    for (let i = 0; i < pts3.length - 1; i++) {
      const a = pts3[i], b = pts3[i + 1], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / gap));
      bar(up(a, h), up(b, h), 0.06); bar(up(a, 0.14), up(b, 0.14), 0.035);
      const ry = Math.atan2(-(b[2] - a[2]), b[0] - a[0]);
      for (let k = 1; k < n; k++) { // single quad per picket, facing across the run (seen from both sides: two quads)
        const t = k / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, z = a[2] + (b[2] - a[2]) * t;
        for (const r of [0, Math.PI]) add('metal', new T.PlaneGeometry(0.035, h - 0.14).rotateY(ry + r).translate(x, y + 0.14 + (h - 0.14) / 2, z));
      }
    }
  }
  // paving draped on the (final) terrain over every grid cell whose centre passes inside(u, v) in a rotated frame
  function drape(name, P, u0, u1, v0, v1, step, inside, lift, scale = 1) {
    const pos = [], uv = [], nor = [];
    const nu = Math.max(1, Math.round((u1 - u0) / step)), nv = Math.max(1, Math.round((v1 - v0) / step)), su = (u1 - u0) / nu, sv = (v1 - v0) / nv;
    const vtx = (u, v) => { const [x, z] = P(u, v); pos.push(x, hAt(x, z) + lift, z); uv.push(x * scale, z * scale); nor.push(0, 1, 0); };
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const a = u0 + i * su, b = v0 + j * sv;
      if (!inside(a + su / 2, b + sv / 2)) continue;
      const q = [[a, b], [a + su, b], [a + su, b + sv], [a, b + sv]].map(([u, v]) => [u, v, P(u, v)]);
      const [ax, az] = q[0][2], [bx, bz] = q[1][2], [cx, cz] = q[2][2];
      const ccw = (bz - az) * (cx - ax) - (bx - ax) * (cz - az) > 0; // normal up
      for (const k of ccw ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) vtx(q[k][0], q[k][1]);
    }
    if (!pos.length) return;
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    add(name, g);
  }
  const signQuad = (key, x, y, z, n, w, h) => {
    const [px, py, pw, ph] = SIGNS[key];
    const g = new T.PlaneGeometry(w, h).toNonIndexed(), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (px + uv.getX(i) * pw) / 1024, 1 - (py + (1 - uv.getY(i)) * ph) / 512);
    g.rotateY(Math.atan2(n[0], n[1])); g.translate(x, y, z);
    add('signs', g);
  };

  const byStyle = (s) => data.buildings.find((b) => b.style === s);
  const quadC = QUAD;

  const dunton = byStyle('dunton');
  const lib = byStyle('library');
  const blocked = []; // rings that furniture must keep out of
  let libInfo = null;
  const planterSpots = [], beds = [], boulders = [], yellow = [], shrubs = [];

  // ---------------------------------------------------------------- Dunton Tower
  // Photos: Dunton_Tower_Carleton_University_2014 / Dunton_Tower / Carleton_Quad_2020: four brick corner piers, a dark
  // mirror curtain wall with a fine grid between them on every face, a crown of deep vertical vent fins under a concrete
  // band, a soffit over a set-back glazed ground floor, aerials on the roof.
  function buildDunton(b) {
    const L = dunLayout(b), ring = L.ring, o = L.o, H = b.height || 77;
    const base = S.dunLevel ?? terrain.minUnder(ring); // quad-side apron level
    const lowG = Math.min(base, lowestAlong(terrain, obbRing(o, 1, 1, 1.5))), sk = lowG - 0.8; // bottom of the walls (world y)
    const SOF = base + 4.6, TOP = base + H - 7.4, ROOF = base + H;
    const P = (u, v) => obbPt(o, u, v);
    const box = (name, u, v, y0, su, sv, sh) => add(name, obbBox(o, u, v, y0, su, sv, sh));
    const PS = 6.2, OUT = 0.45; // pier size, how far the piers stand outside the footprint box
    // four brick corner piers, ground to roof, with a slim set-back strip beside each (the dark vertical reveal)
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      box('brick', su * (o.hu - PS / 2 + OUT), sv * (o.hv - PS / 2 + OUT), sk, PS, PS, ROOF + 0.7 - sk);
      box('conc', su * (o.hu - PS / 2 + OUT), sv * (o.hv - PS / 2 + OUT), ROOF + 0.7, PS + 0.1, PS + 0.1, 0.25);
      box('brickDk', su * (o.hu - PS + OUT - 0.25), sv * (o.hv - 0.1), sk, 0.5, 0.5, ROOF - sk);
      box('brickDk', su * (o.hu - 0.1), sv * (o.hv - PS + OUT - 0.25), sk, 0.5, 0.5, ROOF - sk);
      colliders.addPolygon(rotRect(...P(su * (o.hu - 0.7), sv * (o.hv - 0.7)), o.a, 2.3, 2.3), sk, base + 8);
    }
    // the four faces between the piers
    for (const [su, sv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const depth = su ? o.hu : o.hv, half = (su ? o.hv : o.hu) - PS + OUT;
      const n = su ? [Math.cos(o.a) * su, Math.sin(o.a) * su] : [-Math.sin(o.a) * sv, Math.cos(o.a) * sv];
      const Pf = (t, d) => (su ? P(su * d, t) : P(t, sv * d));
      const fbox = (name, t, d, y0, wide, deep, h) => (su ? box(name, su * d, t, y0, deep, wide, h) : box(name, t, sv * d, y0, wide, deep, h));
      const gd = depth + 0.05; // glass plane
      curtain(Pf(-half, gd), Pf(half, gd), n, SOF + 0.7, TOP, { paneW: 1.22, floorH: (TOP - SOF - 0.7) / 20, tint: 0x364a65, sill: 0.28, spandrel: 0x2d3d53 });
      // soffit fascia under the glass and the soffit slab itself
      fbox('concDk', 0, depth - 0.35, SOF, half * 2, 1.1, 0.7);
      // crown: dark recess, deep vertical fins, concrete header
      fbox('metal', 0, depth - 0.7, TOP, half * 2, 0.1, ROOF - TOP);
      fbox('concDk', 0, depth - 0.2, TOP, half * 2, 0.7, 0.35);
      const nf = Math.round((half * 2) / 1.35);
      for (let i = 0; i <= nf; i++) fbox('conc', -half + (half * 2 * i) / nf, depth - 0.25, TOP + 0.3, 0.3, 0.75, ROOF - TOP - 1.1);
      fbox('conc', 0, depth - 0.15, ROOF - 0.8, half * 2, 0.8, 1.0);
    }
    add('roof', cap(obbRing(o, 1, 1, -0.3), ROOF));
    add('concDk', cap(obbRing(o, 1, 1, -0.3), SOF + 0.02));
    // roof plant, lattice mast with dishes, whip aerials
    box('concDk', o.hu * 0.15, 0, ROOF, o.hu * 0.7, o.hv * 0.55, 2.4);
    const mu = -o.hu * 0.3, mv = o.hv * 0.15;
    for (const [a, c] of [[-0.55, -0.55], [0.55, -0.55], [0.55, 0.55], [-0.55, 0.55]]) box('alu', mu + a, mv + c, ROOF, 0.12, 0.12, 9);
    for (let y = 1.5; y <= 9; y += 1.5) { box('alu', mu, mv - 0.55, ROOF + y, 1.2, 0.07, 0.07); box('alu', mu, mv + 0.55, ROOF + y, 1.2, 0.07, 0.07); box('alu', mu - 0.55, mv, ROOF + y, 0.07, 1.2, 0.07); box('alu', mu + 0.55, mv, ROOF + y, 0.07, 1.2, 0.07); }
    add('alu', cyl(...P(mu, mv), ROOF + 9, 0.07, 4.5, 5));
    for (const [du, dv, y] of [[0.75, 0.3, 6], [-0.3, -0.75, 8]]) add('alu', new T.SphereGeometry(0.75, 10, 6, 0, Math.PI * 2, 0, 1.1).rotateX(Math.PI / 2).translate(P(mu + du, mv + dv)[0], ROOF + y, P(mu + du, mv + dv)[1]));
    for (const [u, v] of [[-13, -10], [13, -10], [13, 10], [-13, 10], [6, 11], [-5, -11]]) add('alu', cyl(...P(u, v), ROOF + 0.9, 0.05, 2.4, 4));

    // ground floor on the footprint itself (buildings.js makes exactly that solid): stone base, tall dark glazing, band
    const doorP = P(o.hu - 0.45, 0), yF = hAt(...P(o.hu + 0.2, 0)) + 0.3; // threshold level (the flight lands here)
    for (const e of edges(ring)) {
      if (e.len < 1) continue;
      const n = [e.nx, e.nz];
      add('concDk', face(e.a, e.b, n, sk, yF - 0.02, 0.06));
      if (e.len > 2) curtain([e.a[0] + e.nx * 0.02, e.a[1] + e.nz * 0.02], [e.b[0] + e.nx * 0.02, e.b[1] + e.nz * 0.02], n, yF, SOF, { paneW: 1.7, floorH: SOF - yF, tint: 0x39444e, sill: 0.72, spandrel: 0x4a5058, mull: 'alu', mw: 0.09 });
      else add('concDk', face(e.a, e.b, n, yF, SOF, 0.06));
    }
    // main doors on the quad face, exactly where OSM flight 532780353 arrives: four glazed leaves, red frames as on campus
    const n = [Math.cos(o.a), Math.sin(o.a)], uf = 15.19, dv = 1.3;
    box('concDk', uf - 0.02, 0, yF, 0.12, dv * 4 + 0.5, 3.15);
    for (let i = 0; i < 4; i++) {
      const v = (i - 1.5) * dv;
      add('glass', paint(face(P(uf + 0.05, v - dv * 0.4), P(uf + 0.05, v + dv * 0.4), n, yF + 0.25, yF + 2.45), 0x5d6e7e));
      for (const e of [-1, 1]) box('vc0', uf + 0.08, v + e * dv * 0.44, yF, 0.07, 0.11, 2.6);
      box('vc0', uf + 0.08, v, yF, 0.07, dv * 0.95, 0.24); box('vc0', uf + 0.08, v, yF + 2.45, 0.07, dv * 0.95, 0.15);
      box('alu', uf + 0.13, v + (i % 2 ? -0.3 : 0.3), yF + 1.0, 0.05, 0.05, 0.45);
    }
    add('glass', paint(face(P(uf + 0.05, -dv * 2), P(uf + 0.05, dv * 2), n, yF + 2.68, yF + 3.05), 0x5d6e7e));
    box('alu', uf + 0.6, 0, yF + 3.15, 1.5, dv * 4 + 0.8, 0.18); // flat door canopy
    box('conc', uf, 0, yF - 0.9, 0.7, dv * 4 + 0.6, 0.9);        // threshold, under the stair's landing
    // red building sign on the pier right of the door
    const sg = P(o.hu + OUT + 0.06, -(o.hv - 3));
    signQuad('dunton', sg[0], yF + 2.6, sg[1], n, 2.1, 1.4);

    // the sunken entrance court: paving under the overhang side and a picket railing along the apron edge with a gap at the flight
    drape('paver', P, 15.0, 17.6, -11.5, 11.5, 1.0, () => true, 0.05);
    for (const s of [-1, 1]) {
      const pts = [];
      for (let k = 0; k <= 4; k++) { const [x, z] = P(18.1, s * (2.4 + (9.0 * k) / 4)); pts.push([x, hAt(x, z) - 0.02, z]); }
      picket(pts);
      for (let k = 0; k < 4; k++) colliders.addPolygon(rotRect(...P(18.1, s * (2.4 + 9.0 * (k + 0.5) / 4)), o.a, 0.2, 9.0 / 4), pts[k][1] - 0.5, Math.max(pts[k][1], pts[k + 1][1]) + 1.1);
    }
    blocked.push(obbRing(o, 1, 1, 2.8));
    // apron paving toward the quad (apron graded level in prepare)
    const { at } = L, ca = Math.cos(L.ang), sa = Math.sin(L.ang);
    drape('paver', (a, c) => [L.ac[0] + a * ca - c * sa, L.ac[1] + a * sa + c * ca], -8, 8, -6, 6, 1.5, () => true, 0.045);
    for (const s of [-1, 1]) planterSpots.push(at(s * 7, 3));
    S.dunDoor = { x: doorP[0], z: doorP[1], yF };
  }

  // ---------------------------------------------------------------- MacOdrum Library
  // Photos: MacOdrumLibrary_Carleton_2019 + macodrum thumb: a white metal-panel tower with irregular ribbon windows,
  // glass curtain walls either side of it, a flat canopy over the doors, red sign to the right.
  function buildLibrary(b) {
    const ring = b.outer, H = b.height || 26.6;
    const lb = S.lib ? S.lib.E : terrain.minUnder(ring); // entrance = paved plaza level (lidar); the west side drops
    const low0 = Math.min(lb, lowestAlong(terrain, ring)) - 0.8;
    const f = libFront(ring), { W, D, P2, rect, e } = f;
    const n = f.n, zd = f.zd, phi = Math.atan2(zd[1], zd[0]);
    const fb = (name, s, o2, y0, al, ac, h) => add(name, frameBox(...P2(s, o2), phi, y0, al, ac, h));
    const GL = { paneW: 1.55, floorH: (H - 0.6) / 5, tint: 0x6c8a94, sill: 0.3, spandrel: 0x49606b, mull: 'alu', mw: 0.08 };
    const sHalf = e.len / 2, B0 = -15, B1 = 1, BD = 1.2; // panel block extent along the front, and how far it stands out

    // front face: glass wings
    for (const [s0, s1] of [[B1, sHalf - 0.1], [-sHalf + 0.1, B0]]) {
      curtain(P2(s0, 0.12), P2(s1, 0.12), n, lb + 0.1, lb + H - 0.5, GL);
      fb('alu', (s0 + s1) / 2, 0.25, lb + H - 0.5, s1 - s0, 0.5, 0.7);
      fb('conc', (s0 + s1) / 2, 0.15, lb - 0.5, s1 - s0, 0.4, 0.6);
    }
    // white panel tower
    const blockTop = lb + H + 1.6, bc = (B0 + B1) / 2, bw = B1 - B0;
    add('panel', face(P2(B0, BD), P2(B1, BD), n, lb + 4.7, blockTop));
    for (const [s, d] of [[B0, -1], [B1, 1]]) add('panel', face(P2(s, -0.3), P2(s, BD), [zd[0] * d, zd[1] * d], lb - 0.5, blockTop));
    add('roof', cap(rect(B0, B1, -0.3, BD), blockTop));
    fb('alu', bc, BD / 2, blockTop, bw + 0.15, BD + 0.45, 0.2);
    colliders.addPolygon(rect(B0, B1, -0.3, BD), low0, blockTop);
    // ribbon windows, placed from the photo: [u from the viewer's left 0..1 (x2), sill y, head y] in a 16 m wide tower
    const WIN = [[0.12, 0.3, 24.2, 24.95], [0.53, 0.93, 24.35, 25.1], [0.3, 0.93, 21.6, 23.0], [0.1, 0.28, 18.4, 19.1], [0.52, 0.93, 18.4, 19.2],
      [0.1, 0.75, 15.9, 17.4], [0.08, 0.5, 12.4, 13.2], [0.75, 0.93, 12.4, 13.2], [0.07, 0.26, 9.9, 11.5], [0.5, 0.93, 9.8, 11.4]];
    for (const [u0, u1, y0, y1] of WIN) {
      const s0 = B1 - u1 * bw, s1 = B1 - u0 * bw, sc = (s0 + s1) / 2, wl = s1 - s0, ya = lb + y0 * (H / 26.6), yb = lb + y1 * (H / 26.6);
      curtain(P2(s0, BD + 0.02), P2(s1, BD + 0.02), n, ya, yb, { paneW: 3.6, floorH: yb - ya, tint: 0x7d939c, mull: 'metal', mw: 0.07 });
      fb('alu', sc, BD + 0.09, ya - 0.1, wl + 0.2, 0.18, 0.1); fb('alu', sc, BD + 0.09, yb, wl + 0.2, 0.18, 0.1);
      for (const s of [s0 - 0.05, s1 + 0.05]) fb('alu', s, BD + 0.09, ya, 0.1, 0.18, yb - ya);
    }
    // ground floor of the tower: dark glazing, four entrance doors, deep flat canopy
    curtain(P2(B0, BD), P2(B1, BD), n, lb, lb + 4.7, { paneW: 2.0, floorH: 4.7, tint: 0x27313a, sill: 0.7, spandrel: 0x22292f, mull: 'alu', mw: 0.1 });
    for (let i = 0; i < 4; i++) {
      const s = -4.7 - i * 1.5;
      add('glass', paint(face(P2(s - 0.55, BD + 0.1), P2(s + 0.55, BD + 0.1), n, lb + 0.2, lb + 2.55), 0x55666f));
      for (const k of [-0.62, 0.62]) fb('alu', s + k, BD + 0.14, lb, 0.14, 0.1, 2.75);
      fb('alu', s, BD + 0.14, lb, 1.2, 0.1, 0.22); fb('alu', s, BD + 0.14, lb + 2.55, 1.2, 0.1, 0.2);
      fb('metal', s + (i % 2 ? -0.38 : 0.38), BD + 0.22, lb + 0.95, 0.05, 0.05, 0.5);
    }
    fb('alu', -8.4, BD + 1.6, lb + 4.55, 14.2, 3.4, 0.28);
    fb('alu', -8.4, BD + 3.3, lb + 4.4, 14.2, 0.14, 0.6);
    colliders.addPolygon(rect(-10.1, -3.9, -0.3, BD + 0.15), lb - 1, lb + 3);

    // all other faces: the faces looking at the spawn point (north-west) are glazed, the rest panel with ribbon windows
    const floorH = H / 5;
    for (const e1 of edges(ring)) {
      const isFront = e1.len > 50 && Math.abs(e1.nx - n[0]) < 0.05 && Math.abs(e1.nz - n[1]) < 0.05;
      const nn = [e1.nx, e1.nz], at = (t, d) => [e1.a[0] + e1.dx * t + e1.nx * d, e1.a[1] + e1.dz * t + e1.nz * d];
      const yg = Math.min(...[0, 0.5, 1].map((k) => hAt(...at(e1.len * k, 0.8))));
      const lower = !isFront && e1.len > 4 && lb - yg > 1.4;
      add('concDk', face(e1.a, e1.b, nn, low0, lower ? yg + 0.35 : lb - 0.5, 0.04));
      if (lower) {
        curtain(at(0.4, 0.09), at(e1.len - 0.4, 0.09), nn, yg + 0.35, lb - 0.5, { paneW: 2.0, floorH: lb - 0.85 - yg, tint: 0x3c4a54, mull: 'alu', mw: 0.14 });
        for (const [t0, t1] of [[0, 0.4], [e1.len - 0.4, e1.len]]) add('conc', face(at(t0, 0), at(t1, 0), nn, yg, lb - 0.5, 0.1));
      }
      if (isFront) continue;
      const glazed = e1.len > 20 && (e1.nx * -0.83 + e1.nz * 0.56 < 0.4); // away from the quad-side returns
      if (glazed) {
        curtain(at(2.4, 0.1), at(e1.len - 2.4, 0.1), nn, lb - 0.5, lb + H - 0.5, GL);
        for (const [t0, t1] of [[0, 2.4], [e1.len - 2.4, e1.len]]) add('panel', face(at(t0, 0), at(t1, 0), nn, lb - 0.5, lb + H - 0.5, 0.14));
      } else {
        add('panel', face(e1.a, e1.b, nn, lb - 0.5, lb + H - 0.5, 0.1));
        if (e1.len > 3) for (let k = 0; k < 5; k++) {
          const y = lb + k * floorH + (k ? 1.6 : 0.5), h = k ? 1.6 : 3.2;
          curtain(at(0.6, 0.13), at(e1.len - 0.6, 0.13), nn, y, y + h, { paneW: 2.4, floorH: h, tint: 0x718893, mull: 'alu', mw: 0.1 });
        }
      }
      add('alu', face(e1.a, e1.b, nn, lb + H - 0.5, lb + H + 0.2, 0.2));
    }
    // the 2013 expansion's glass bay standing out from the face furthest from the quad (the first thing seen from the spawn)
    {
      let wb = null;
      for (const e2 of edges(ring)) {
        const mx = (e2.a[0] + e2.b[0]) / 2, mz = (e2.a[1] + e2.b[1]) / 2, dl = Math.hypot(quadC[0] - mx, quadC[1] - mz) || 1;
        const sc = e2.len * Math.max(0, -(e2.nx * (quadC[0] - mx) + e2.nz * (quadC[1] - mz)) / dl);
        if (!wb || sc > wb.sc) wb = { e2, sc };
      }
      const e2 = wb.e2, W2 = Math.min(22, e2.len * 0.5), D2 = 5, h2 = 13, nn = [e2.nx, e2.nz];
      const cx2 = e2.a[0] + e2.dx * e2.len * 0.5, cz2 = e2.a[1] + e2.dz * e2.len * 0.5;
      const Qw = (s, o2) => [cx2 + e2.dx * s + e2.nx * o2, cz2 + e2.dz * s + e2.nz * o2];
      const wr = [Qw(-W2 / 2, -0.3), Qw(W2 / 2, -0.3), Qw(W2 / 2, D2), Qw(-W2 / 2, D2)];
      const wy = Math.min(lb, terrain.minUnder(wr));
      curtain(Qw(-W2 / 2, D2), Qw(W2 / 2, D2), nn, wy + 0.4, wy + h2, GL);
      for (const [s, d] of [[-W2 / 2, -1], [W2 / 2, 1]]) curtain(Qw(s, 0), Qw(s, D2), [e2.dx * d, e2.dz * d], wy + 0.4, wy + h2, GL);
      add('concDk', [frameBox(...Qw(0, D2 / 2), e2.phi, wy - 1.5, W2 - 0.1, D2 - 0.1, 1.9)]);
      add('alu', frameBox(...Qw(0, D2 / 2 + 0.4), e2.phi, wy + h2, W2 + 1.6, D2 + 1.2, 0.4));
      for (let i = 0; i <= 6; i++) add('alu', frameBox(...Qw(-W2 / 2 + (W2 * i) / 6, D2 + 0.12), e2.phi, wy - 1, 0.3, 0.3, h2 + 1));
      colliders.addPolygon(wr, wy - 1, wy + h2);
      blocked.push(wr);
    }
    add('roof', cap(ring, lb + H));
    for (const g of parapet(ring, lb + H, 0.8, 0.4)) add('conc', g);
    // roof plant
    const o = obb(ring);
    for (const [u, v, su, sv, sh] of [[0, 0, 12, 7, 3.0], [-o.hu * 0.4, o.hv * 0.1, 6, 5, 2.2], [o.hu * 0.35, -o.hv * 0.1, 8, 5, 2.2]]) {
      const [x, z] = obbPt(o, u, v);
      if (!pip(x, z, ring)) continue;
      add('concDk', obbBox(o, u, v, lb + H, su, sv, sh));
      for (let k = 0.5; k < sh - 0.3; k += 0.45) add('metal', obbBox(o, u, v, lb + H + k, su + 0.1, sv + 0.1, 0.12));
    }

    // plaza level = library floor level (lb). Broad steps + a front wall with picket rail run along the plaza's quad edge.
    const Q = S.lib ? S.lib.Q : lb - 0.5, rise = lb - Q, N = Math.max(2, Math.ceil(rise / 0.17)), nT = N - 1, riser = rise / N, tread = 0.32;
    const Opl = D + 20.5, sS0 = -8, sS1 = 16, oEnd = Opl + nT * tread;
    // a single shallow step sits mostly in the smoothed lawn: keep its top just under the plaza so the grass never covers it
    const treadY = (k) => (nT === 1 ? lb - 0.06 : lb - k * riser);
    const sE0 = -12, sE1 = -3.2, o0e = 2.5;
    const sbox = (s0, s1, oa, ob, y0, y1) => frameBox(...P2((s0 + s1) / 2, (oa + ob) / 2), phi, y0, s1 - s0, ob - oa, y1 - y0);
    const prism = (s0, s1, prof) => {
      const g = new T.ExtrudeGeometry(new T.Shape(prof.map(([oo, y]) => new T.Vector2(oo, y))), { depth: s1 - s0, bevelEnabled: false });
      const [x0, z0] = P2(s0, 0);
      g.applyMatrix4(new T.Matrix4().makeBasis(new T.Vector3(n[0], 0, n[1]), new T.Vector3(0, 1, 0), new T.Vector3(zd[0], 0, zd[1])).setPosition(x0, 0, z0));
      return g.index ? g.toNonIndexed() : g;
    };
    const lowY = (S.lib ? S.lib.low : Q) - 0.4;
    add('conc', sbox(sE0, sE1, -0.3, o0e, lb - 0.4, lb));              // entrance landing, flush with the plaza
    for (let k = 1; k <= nT; k++) {
      add('conc', sbox(sS0, sS1, Opl + (k - 1) * tread, Opl + k * tread, lowY, treadY(k)));
      add('concDk', sbox(sS0, sS1, Opl + k * tread - 0.04, Opl + k * tread + 0.005, treadY(k) - 0.03, treadY(k) + 0.004)); // nosing
    }
    add('lime', [sbox(-26, sS0 - 0.3, Opl - 0.4, Opl, lowY, lb), sbox(sS1 + 0.3, 22, Opl - 0.4, Opl, lowY, lb)]); // front retaining walls
    for (const [a, c2] of [[sS0 - 0.3, sS0], [sS1, sS1 + 0.3]]) add('lime', prism(a, c2, [[Opl - 0.4, lowY], [oEnd + 0.3, lowY], [oEnd + 0.3, Q + 0.9], [Opl - 0.4, lb + 0.9]]));
    add('conc', [sbox(-26, sS0 - 0.3, Opl - 0.45, Opl + 0.06, lb, lb + 0.08), sbox(sS1 + 0.3, 22, Opl - 0.45, Opl + 0.06, lb, lb + 0.08)]); // coping
    for (const [a, c2] of [[-26, sS0 - 0.35], [sS1 + 0.35, 22]]) {
      const m = Math.ceil((c2 - a) / 2.4), pts = [];
      for (let i = 0; i <= m; i++) { const [x, z] = P2(a + ((c2 - a) * i) / m, Opl - 0.2); pts.push([x, lb + 0.06, z]); }
      picket(pts);
    }
    for (const sr of [sS0 - 0.15, sS1 + 0.15, (sS0 + sS1) / 2]) { // stair handrails
      add('metal', prism(sr - 0.03, sr + 0.03, [[Opl - 0.3, lb + 1.0], [oEnd + 0.4, Q + 1.0], [oEnd + 0.4, Q + 1.07], [Opl - 0.3, lb + 1.07]]));
      for (let k = 0; k <= nT + 1; k += 2) { const oo = Opl + k * tread - 0.1, yy = Math.max(Q, lb - k * riser); add('metal', sbox(sr - 0.03, sr + 0.03, oo, oo + 0.06, yy - 0.1, yy + 1.0)); }
    }
    // walkable surfaces
    const oOf = (x, z) => f.dist(x, z);
    floors.push({ kind: 'landing', ring: rect(sE0, sE1, -0.3, o0e), heightAt: () => lb });
    floors.push({ kind: 'stairs', ring: rect(sS0, sS1, Opl, oEnd), heightAt: (x, z) => (nT === 1 ? lb - 0.06 : Math.min(lb, Math.max(Q, lb - riser * ((oOf(x, z) - Opl) / tread + 0.5)))) });
    colliders.addPolygon(rect(-26, sS0 - 0.3, Opl - 0.4, Opl), lowY, lb + 1.0);
    colliders.addPolygon(rect(sS1 + 0.3, 22, Opl - 0.4, Opl), lowY, lb + 1.0);
    colliders.addPolygon(rect(sS0 - 0.3, sS0, Opl, oEnd + 0.3), lowY, lb + 0.9);
    colliders.addPolygon(rect(sS1, sS1 + 0.3, Opl, oEnd + 0.3), lowY, lb + 0.9);
    blocked.push(rect(-15, 1, -0.5, 4), rect(sS0 - 1, sS1 + 1, Opl - 1, oEnd + 1), rect(-sHalf, sHalf, -0.5, 1.5));

    if (S.nw) buildNW(f);

    // plaza paving + mulch beds with limestone boulders and low junipers beside the entrance
    drape('paver', P2, -12, 12, 2.5, Opl - 0.45, 1.5, () => true, 0.045);
    for (const [sa, sb, oa, ob] of [[5, 13, 4, 11], [-24, -16, 4, 11]]) {
      drape('mulch', P2, sa, sb, oa, ob, 1.0, (s, o2) => ((s - (sa + sb) / 2) / ((sb - sa) / 2)) ** 2 + ((o2 - (oa + ob) / 2) / ((ob - oa) / 2)) ** 2 < 1.15, 0.07);
      beds.push(rect(sa, sb, oa, ob));
      for (let i = 0; i < 6; i++) {
        const [bx, bz] = P2(sa + 1.2 + rnd() * (sb - sa - 2.4), oa + 1.2 + rnd() * (ob - oa - 2.4));
        if (i < 3) boulders.push([bx, bz, 0.3 + rnd() * 0.35, rnd() * 6]);
        else shrubs.push([bx, bz, 0.5 + rnd() * 0.35, rnd() * 6]);
      }
    }
    // red 'MacOdrum Library' sign on two posts, right of the doors
    {
      const [sx, sz] = P2(-12.8, 5.0), sy = hAt(sx, sz);
      for (const k of [-0.55, 0.55]) fb('metal', -12.8 + k, 5.0, sy - 0.1, 0.09, 0.09, 1.6);
      add('metal', frameBox(sx, sz, phi, sy + 1.25, 1.32, 0.07, 1.08));
      for (const side of [1, -1]) signQuad('library', sx + n[0] * side * 0.045, sy + 1.79, sz + n[1] * side * 0.045, [n[0] * side, n[1] * side], 1.25, 1.0);
      colliders.addPolygon(rect(-13.5, -12.1, 4.9, 5.1), sy - 0.5, sy + 2.3);
    }
    // 'Carleton University' marker on the plaza, to one side, facing the library front
    const ang = Math.atan2(e.dz, e.dx);
    const Pe = (s, o2) => [f.c[0] + e.dx * s + e.nx * o2, f.c[1] + e.dz * s + e.nz * o2];
    campusSign(...Pe(W / 2 + 7, D + 14), ang, [e.nx, e.nz]);
    planterSpots.push(P2(3, 3), P2(-17.5, 2.5));
    return { e, P: Pe, W, D, plazaY: lb };
  }

  // ---- north-west plaza edge: dressed limestone retaining wall, broad steps down to the lawn, ramp (lidar-derived)
  function buildNW(f) {
    const nw = S.nw, Lt = nwLayout(f, nw), { E, L, sE } = nw, { P2, rect } = f, phi = Math.atan2(f.zd[1], f.zd[0]);
    const fbx = (s0, s1, o0, o1, y0, y1) => frameBox(...P2((s0 + s1) / 2, (o0 + o1) / 2), phi, y0, s1 - s0, o1 - o0, y1 - y0);
    const sOf = (x, z) => (x - f.c[0]) * f.zd[0] + (z - f.c[1]) * f.zd[1];
    let lowB = Lt.base; // walls reach below the smoothed lawn wherever it is
    for (let s = Lt.sR; s <= sE; s += 2) for (let o = 0; o <= Lt.oE; o += 2) lowB = Math.min(lowB, hAt(...P2(s, o)) - 0.3);
    const railLine = (sc, o0, o1, y, dz = 2.4) => {
      const m = Math.max(1, Math.ceil(Math.abs(o1 - o0) / dz)), pts = [];
      for (let i = 0; i <= m; i++) { const [x, z] = P2(sc, o0 + ((o1 - o0) * i) / m); pts.push([x, y, z]); }
      picket(pts);
    };
    const wallRange = (o0, o1) => {
      add('lime', fbx(sE - 2.4, sE - 0.05, o0, o1, lowB, E));
      add('conc', fbx(sE - 2.52, sE + 0.1, o0, o1, E, E + 0.08));
      railLine(sE - 2.3, o0, o1, E + 0.08);
      colliders.addPolygon(rect(sE - 2.45, sE - 0.2, o0, o1), lowB, E + 1.05);
    };
    wallRange(0, Lt.oS0 - 0.35);
    wallRange(Lt.oS1 + 0.6, Lt.oR0 - 0.1);
    wallRange(Lt.oR1 + 0.1, Lt.oE);
    // broad steps: treads from lowB up (solid), cheek walls with a cap and stepped black rails
    const railW = [], railE = [];
    for (const sg of Lt.segs) {
      add('conc', fbx(sg.s0, sg.s1, Lt.oS0, Lt.oS1, lowB, sg.y));
      const top = sg.y + 0.95;
      for (const [oa, ob] of [[Lt.oS0 - 0.35, Lt.oS0], [Lt.oS1, Lt.oS1 + 0.6]]) { add('lime', fbx(sg.s0, sg.s1, oa, ob, lowB, top)); add('conc', fbx(sg.s0 - 0.02, sg.s1 + 0.02, oa - 0.04, ob + 0.04, top, top + 0.07)); }
      [Lt.oS0 - 0.17, Lt.oS1 + 0.3].forEach((o, i) => { const [x, z] = P2((sg.s0 + sg.s1) / 2, o); (i ? railE : railW).push([x, top + 0.07, z]); });
      if (!sg.landing) add('concDk', fbx(sg.s0, sg.s0 + 0.035, Lt.oS0, Lt.oS1, sg.y - 0.02, sg.y + 0.008));
    }
    for (const rl of [railW, railE]) for (let i = 0; i < rl.length - 1; i++) {
      const a = rl[i], b = rl[i + 1], d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
      add('metal', new T.BoxGeometry(len, 0.05, 0.05).applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(1, 0, 0), d.normalize())).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 0.45, (a[2] + b[2]) / 2));
      if (i % 3 === 0) add('metal', new T.BoxGeometry(0.05, 0.45, 0.05).translate(a[0], a[1] + 0.22, a[2]));
    }
    for (const [oa, ob] of [[Lt.oS0 - 0.35, Lt.oS0], [Lt.oS1, Lt.oS1 + 0.6]]) {
      colliders.addPolygon(rect(Lt.sEnd, sE + 0.1, oa, ob), lowB, E + 1.05);
      add('lime', fbx(sE - 0.05, sE + 0.05, oa, ob, lowB, E));
    }
    floors.push({ kind: 'stairs', ring: rect(Lt.sEnd, sE + 3.6, Lt.oS0, Lt.oS1), heightAt: (x, z) => {
      const sv = sOf(x, z);
      if (sv >= sE) return E;
      for (const sg of Lt.segs) if (sv >= sg.s0 && sv <= sg.s1) return sg.y;
      return L;
    } });
    floors.push({ kind: 'plaza', ring: rect(sE - 2.4, sE + 3.6, Lt.oS1, Lt.oE), heightAt: () => E });
    floors.push({ kind: 'plaza', ring: rect(sE - 2.4, sE + 3.6, 0, Lt.oS0), heightAt: () => E });
    drape('paver', P2, sE, sE + 3.6, 0.65, Lt.oS0 - 0.35, 1.2, () => true, 0.045);
    drape('paver', P2, sE - 0.1, sE + 3.6, Lt.oS1 + 0.6, Lt.oE, 1.2, () => true, 0.045);
    // straight ramp: lawn (far end) up to the plaza edge, solid deck with a picket rail each side
    {
      const oc = (Lt.oR0 + Lt.oR1) / 2, [x0, z0] = P2(Lt.sR, oc), [x1, z1] = P2(Lt.sRt, oc), w = Lt.oR1 - Lt.oR0;
      const len = Math.hypot(x1 - x0, z1 - z0), px = (-(z1 - z0) / len) * w / 2, pz = ((x1 - x0) / len) * w / 2;
      // the ramp starts exactly on the (smoothed) lawn
      const Lr = hAt(x0, z0) + 0.01, yR = (sv) => Lr + ((Math.max(Lt.sR, Math.min(Lt.sRt, sv)) - Lt.sR) / (Lt.sRt - Lt.sR)) * (E - Lr);
      const al = [x0 + px, z0 + pz], ar = [x0 - px, z0 - pz], bl = [x1 + px, z1 + pz], br = [x1 - px, z1 - pz];
      const V = (c, y) => [c[0], y, c[1]], pos = [], q = (a, b, c, d) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      q(V(al, Lr), V(ar, Lr), V(br, E), V(bl, E));
      q(V(al, lowB), V(al, Lr), V(bl, E), V(bl, lowB));
      q(V(ar, Lr), V(ar, lowB), V(br, lowB), V(br, E));
      q(V(al, lowB), V(ar, lowB), V(ar, Lr), V(al, Lr));
      q(V(bl, E), V(br, E), V(br, lowB), V(bl, lowB));
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      add('concDS', g);
      floors.push({ kind: 'ramp', ring: rect(Lt.sR, Lt.sRt + 0.5, Lt.oR0, Lt.oR1), heightAt: (x, z) => yR(sOf(x, z)) });
      for (const oo of [Lt.oR0 - 0.08, Lt.oR1 + 0.08]) {
        const m = Math.ceil((Lt.sRt - Lt.sR) / 2.4), pts = [];
        for (let i = 0; i <= m; i++) { const sv = Lt.sR + ((Lt.sRt - Lt.sR) * i) / m, [x, z] = P2(sv, oo); pts.push([x, yR(sv), z]); }
        picket(pts);
        for (let i = 0; i < m; i++) { const s0 = Lt.sR + ((Lt.sRt - Lt.sR) * i) / m, s1 = Lt.sR + ((Lt.sRt - Lt.sR) * (i + 1)) / m; colliders.addPolygon(rect(s0, s1, oo - 0.1, oo + 0.1), lowB, yR(s1) + 1.1); }
      }
    }
    blocked.push(rect(Lt.sR - 1, sE + 1, -0.5, Lt.oE + 0.5));
    S.nwBuilt = { N: Lt.N, riser: Lt.riser, flights: Lt.k, segs: Lt.segs.length, sEnd: Lt.sEnd, lowB };
  }

  // ---------------------------------------------------------------- campus marker sign
  function campusSign(x, z, ang, n) {
    const L = 6.4, gy = hAt(x, z);
    const P0 = (u, y0, al, ac, h) => frameBox(x + Math.cos(ang) * u, z + Math.sin(ang) * u, ang, gy + y0 - 0.2, al, ac, h);
    const parts = [P0(0, 0, L + 0.6, 0.9, 0.38), P0(0, 0.18, L + 0.2, 0.6, 0.12)];
    for (const sg of [-1, 1]) parts.push(P0(sg * (L / 2 - 0.2), 0.3, 0.55, 0.5, 1.6), P0(sg * (L / 2 - 0.2), 1.9, 0.75, 0.68, 0.14));
    parts.push(P0(0, 1.62, L - 0.6, 0.45, 0.1), P0(0, 0.3, L - 0.6, 0.45, 0.1));
    add('conc', parts);
    add('metal', frameBox(x, z, ang, gy + 0.2, L - 1.0, 0.4, 1.2));
    for (const side of [1, -1]) signQuad('campus', x + n[0] * side * 0.21, gy + 0.8, z + n[1] * side * 0.21, [n[0] * side, n[1] * side], L - 1.0, 1.2);
    colliders.addPolygon(rotRect(x, z, ang, 6.4, 0.8), gy - 0.2, gy + 2.2);
  }

  // ---------------------------------------------------------------- quad furniture
  function buildQuad() {
    const inBox = (x, z) => x > -310 && x < -140 && z > 330 && z < 480;
    const lawn = (data.areas.filter((a) => a.kind === 'grass' && a.outer.some(([x, z]) => inBox(x, z)))
      .sort((p, q) => q.outer.length - p.outer.length)[0] || {}).outer || null;
    // everything queried below lies in the quad box, on the lawn or at a planter: drop what is nowhere near that region
    const extent = (pts) => pts.reduce((m, [x, z]) => [Math.min(m[0], x), Math.max(m[1], x), Math.min(m[2], z), Math.max(m[3], z)], [1e9, -1e9, 1e9, -1e9]);
    const region = extent([[-310, 330], [-140, 480], ...(lawn || []), ...planterSpots]);
    const nearRegion = (pts, m = 20) => { const e = extent(pts); return e[1] >= region[0] - m && e[0] <= region[1] + m && e[3] >= region[2] - m && e[2] <= region[3] + m; };
    const all = data.buildings.map((b) => b.outer).filter((r) => nearRegion(r));
    const inBuilding = (x, z) => {
      for (const r of all) if (pip(x, z, r)) return true;
      for (const r of blocked) if (pip(x, z, r)) return true;
      return false;
    };
    const clear = (x, z, m = 1.4) => !(inBuilding(x, z) || inBuilding(x + m, z) || inBuilding(x - m, z) || inBuilding(x, z + m) || inBuilding(x, z - m));

    // does (x,z) stand on a mapped walkway/road ribbon (centreline distance < half width + margin)?
    const ribbons = data.roads.filter((r) => r.pts && r.pts.length > 1 && !String(r.kind).startsWith('waterway') && !r.bridge && !r.campusTunnel && !r.tunnelKind && nearRegion(r.pts));
    const segD = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)); return Math.hypot(ax + dx * t - x, az + dz * t - z); };
    const ribbonHit = (x, z, m = 0.4) => ribbons.some((r) => { const hw = (r.width || 2) / 2 + m; for (let i = 0; i < r.pts.length - 1; i++) if (segD(x, z, ...r.pts[i], ...r.pts[i + 1]) < hw) return true; return false; });

    const paths = data.roads.filter((r) => ['footway', 'path', 'pedestrian'].includes(r.kind) && r.pts.length > 1 && !r.bridge && r.pts.some(([x, z]) => inBox(x, z)));
    const stepRoads = data.roads.filter((r) => r.kind === 'steps' && r.pts.length > 1 && r.pts.some(([x, z]) => inBox(x, z)));
    const pathHW = (r) => Math.max(r.width || 2.5, 2.8) / 2; // ground.js draws footways at max(width, 2.8)
    const nearPath = (x, z) => {
      let best = { d: 1e9, px: x, pz: z };
      for (const r of paths) for (let i = 0; i < r.pts.length - 1; i++) {
        const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
        if (d < best.d) best = { d, px, pz, hw: pathHW(r) };
      }
      return best;
    };
    const stairRings = (floors || []).filter((f) => ['stairs', 'steps', 'ramp', 'landing', 'court'].includes(f.kind) && f.ring && f.ring.some(([x, z]) => inBox(x, z)));
    const onStairs = (x, z, m = 0.9) => {
      for (const r of stairRings) if (pip(x, z, r) || pip(x + m, z, r) || pip(x - m, z, r) || pip(x, z + m, r) || pip(x, z - m, r)) return true;
      for (const rd of stepRoads) for (let i = 0; i < rd.pts.length - 1; i++) if (segD(x, z, ...rd.pts[i], ...rd.pts[i + 1]) < (rd.width || 2) / 2 + m) return true;
      return false;
    };
    const cityAll = (ctx.streetlights?.lights || ctx.streetlights || []).filter((c) => nearRegion([c]));
    const lamps = [], benches = [];
    // lamps and benches: the OSM points in the quad (props.js skips them here)
    for (const [x, z] of data.points.lamp || []) {
      if (!inBox(x, z) || inBuilding(x, z) || onStairs(x, z, 0.5) || ribbonHit(x, z, -0.2)) continue;
      if (cityAll.some((c) => Math.hypot(c[0] - x, c[1] - z) < 6)) continue;
      lamps.push([x, z]);
    }
    for (const [x, z] of data.points.bench || []) {
      if (!inBox(x, z) || !clear(x, z, 0.8) || onStairs(x, z, 0.6) || ribbonHit(x, z, -0.25)) continue;
      const n = nearPath(x, z);
      benches.push([x, z, Math.atan2(n.px - x, n.pz - z)]);
    }
    if (libInfo) { // extra lamps / benches flanking the library front
      const { P, W, D } = libInfo;
      for (const s of [-W / 2 - 3, W / 2 + 3]) { const q = P(s, D + 8); if (!ribbonHit(q[0], q[1])) lamps.push(q); }
      for (const s of [-W / 2 + 2, W / 2 - 2]) benches.push([...P(s, D + 12), Math.atan2(-libInfo.e.nz, -libInfo.e.nx) + Math.PI]);
    }
    for (const [x, z] of lamps) colliders.addCircle(x, z, 0.3);

    const inst = (geo, list, place) => {
      if (!list.length) return;
      const m = new T.InstancedMesh(geo, vm, list.length), d = new T.Object3D();
      list.forEach((it, i) => { place(d, it); d.updateMatrix(); m.setMatrixAt(i, d.matrix); });
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      root.add(m);
    };
    const put = (d, x, z, a = 0, s = 1, dy = 0) => { d.position.set(x, hAt(x, z) + dy, z); d.rotation.set(0, a, 0); d.scale.set(s, s, s); };
    const BLK = '#202326';
    // campus lamp post: black pole with a tapered glass lantern and cap (photo Carleton_Quad_2020)
    const lampGeo = mergeGeometries([
      part(new T.CylinderGeometry(0.14, 0.2, 0.55, 10).translate(0, 0.27, 0), BLK),
      part(new T.CylinderGeometry(0.065, 0.095, 3.7, 8).translate(0, 2.35, 0), BLK),
      part(new T.CylinderGeometry(0.13, 0.09, 0.1, 10).translate(0, 4.22, 0), BLK),
      part(new T.CylinderGeometry(0.24, 0.14, 0.45, 8).translate(0, 4.5, 0), '#e9e4cf'),
      part(new T.ConeGeometry(0.34, 0.24, 10).translate(0, 4.84, 0), BLK),
      part(new T.SphereGeometry(0.06, 6, 4).translate(0, 5.0, 0), BLK),
    ]);
    inst(lampGeo, lamps, (d, [x, z]) => put(d, x, z));
    // black steel slat bench with curled arm ends
    const bench = (col) => {
      const g = [];
      for (let i = 0; i < 4; i++) g.push(part(new T.BoxGeometry(1.8, 0.035, 0.1).translate(0, 0.46, -0.18 + i * 0.125), col));
      for (let i = 0; i < 3; i++) g.push(part(new T.BoxGeometry(1.8, 0.1, 0.03).translate(0, 0.6 + i * 0.14, -0.27 - i * 0.025), col));
      for (const s of [-0.9, 0.9]) {
        g.push(part(new T.TorusGeometry(0.24, 0.028, 5, 12, Math.PI * 1.5).rotateY(Math.PI / 2).translate(s, 0.25, 0.02), BLK));
        g.push(part(new T.BoxGeometry(0.06, 0.05, 0.55).translate(s, 0.66, -0.02), BLK));
        g.push(part(new T.BoxGeometry(0.05, 0.9, 0.05).rotateX(-0.14).translate(s, 0.45, -0.27), BLK));
        g.push(part(new T.BoxGeometry(0.05, 0.24, 0.05).translate(s, 0.54, 0.22), BLK));
      }
      return mergeGeometries(g);
    };
    inst(bench(BLK), benches, (d, [x, z, a]) => { // follows the slope along its length
      const dx = Math.cos(a) * 0.9, dz = -Math.sin(a) * 0.9, h1 = hAt(x + dx, z + dz), h0 = hAt(x - dx, z - dz);
      d.position.set(x, (h0 + h1) / 4 + hAt(x, z) / 2, z); d.rotation.set(0, a, Math.atan2(h1 - h0, 1.8), 'YXZ'); d.scale.set(1, 1, 1);
    });
    for (const [x, z] of benches) colliders.addCircle(x, z, 0.6);
    // planters: concrete drum with a fall shrub
    const pl = planterSpots.filter(([x, z]) => clear(x, z, 0.8));
    const planterGeo = mergeGeometries([
      part(new T.CylinderGeometry(0.8, 0.72, 0.7, 14).translate(0, 0.35, 0), '#aaa79e'),
      part(new T.CylinderGeometry(0.72, 0.72, 0.05, 14).translate(0, 0.7, 0), '#4a3a2a'),
      part(new T.IcosahedronGeometry(0.55, 1).translate(0.1, 1.02, 0), '#b5631c'),
      part(new T.IcosahedronGeometry(0.4, 1).translate(-0.3, 0.93, 0.2), '#8f3a22'),
      part(new T.IcosahedronGeometry(0.35, 1).translate(0.2, 0.98, -0.35), '#c99420'),
    ]);
    inst(planterGeo, pl, (d, [x, z]) => put(d, x, z));
    for (const [x, z] of pl) colliders.addCircle(x, z, 0.85);
    // limestone boulders and low junipers in the mulch beds
    const rock = new T.IcosahedronGeometry(1, 1), rp = rock.attributes.position;
    for (let i = 0; i < rp.count; i++) { const k = 0.8 + (Math.abs(Math.sin(rp.getX(i) * 12.9 + rp.getY(i) * 78.2 + rp.getZ(i) * 37.7) * 43758.5) % 1) * 0.4; rp.setXYZ(i, rp.getX(i) * k, rp.getY(i) * k, rp.getZ(i) * k); }
    rock.computeVertexNormals();
    inst(part(rock.scale(1.2, 0.6, 0.9).translate(0, 0.3, 0), '#b4b3aa'), boulders, (d, [x, z, s, a]) => put(d, x, z, a, s * 1.4, -0.05));
    for (const [x, z, s] of boulders) colliders.addCircle(x, z, s * 1.1);
    for (const [x, z, s, a] of shrubs) for (const [dx, dz, k, c] of [[0, 0, 1, '#2f4a2a'], [0.55, 0.2, 0.7, '#3d5a30'], [-0.4, 0.4, 0.65, '#35522c']]) {
      const px = x + dx * s, pz = z + dz * s;
      add('vc', part(new T.IcosahedronGeometry(s * k, 1).scale(1, 0.55, 1).rotateY(a).translate(px, hAt(px, pz) + s * k * 0.3, pz), c));
    }

    // ---- paved centre: the busiest footway junction on the quad lawn gets a draped paver patch (photo: Carleton_Quad_2020)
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
    if (hub) {
      drape('brickPaver', (x, z) => [x, z], hub[0] - 6.5, hub[0] + 6.5, hub[1] - 6.5, hub[1] + 6.5, 1.0,
        (x, z) => Math.hypot(x - hub[0], z - hub[1]) < 6.5 && !inBuilding(x, z) && !onStairs(x, z, 0.3), 0.07, 1 / 2.4);
      // yellow bench on the paved centre (photo), facing the junction centre from the lawn side
      const bx = hub[0] + 3.2, bz = hub[1] - 2.2;
      if (clear(bx, bz, 1) && !ribbonHit(bx, bz, -0.1)) {
        add('vc', bench('#e2b81c').rotateY(Math.atan2(hub[0] - bx, hub[1] - bz)).translate(bx, hAt(bx, bz), bz));
        yellow.push([bx, bz]); colliders.addCircle(bx, bz, 0.6);
      }
    }

    // ---- rust-brown steel totem (photo: Carleton_Quad_2020): on the open lawn, clear of paths, crowns and furniture
    let sculpt = null;
    if (lawn && hub) {
      const crowns = new Map(), CELL = 12; // lidar crowns bucketed: only those within 12 m of a sample matter
      for (const t of (ctx.canopy && ctx.canopy.trees) || []) if (nearRegion([t])) { const k = `${Math.floor(t[0] / CELL)},${Math.floor(t[1] / CELL)}`; if (!crowns.has(k)) crowns.set(k, []); crowns.get(k).push(t); }
      const trees = (data.trees || []).filter((t) => nearRegion([t]));
      const furn = [...benches, ...lamps, ...(data.points.picnic || []), ...(data.points.bin || [])];
      let best = null;
      const bb = extent(lawn);
      for (let x = bb[0]; x <= bb[1]; x += 1.5) for (let z = bb[2]; z <= bb[3]; z += 1.5) {
        if (!pip(x, z, lawn) || !clear(x, z, 3) || onStairs(x, z, 3)) continue;
        let c = Math.min(8, nearPath(x, z).d - 1.4);
        if (c < 2.5) continue; // c only shrinks from here
        const i0 = Math.floor(x / CELL), j0 = Math.floor(z / CELL);
        for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (const [tx, tz, , r] of crowns.get(`${i},${j}`) || []) if (Math.abs(tx - x) < 12 && Math.abs(tz - z) < 12) c = Math.min(c, Math.hypot(tx - x, tz - z) - (r || 3));
        if (c < 2.5) continue;
        for (const [tx, tz] of trees) if (Math.abs(tx - x) < 8 && Math.abs(tz - z) < 8) c = Math.min(c, Math.hypot(tx - x, tz - z) - 1.5);
        for (const [fx, fz] of furn) if (Math.abs(fx - x) < 8 && Math.abs(fz - z) < 8) c = Math.min(c, Math.hypot(fx - x, fz - z) - 0.5);
        if (c < 2.5) continue;
        const sc = c - 0.12 * Math.hypot(x - hub[0], z - hub[1]);
        if (!best || sc > best.sc) best = { x, z, sc };
      }
      if (best) sculpt = [best.x, best.z, Math.atan2(hub[0] - best.x, hub[1] - best.z)];
    }
    if (sculpt) {
      const [sx, sz, sa] = sculpt, rust = ['#6e3a22', '#7b4128', '#5c301c'];
      const geo = mergeGeometries([
        part(new T.BoxGeometry(0.8, 0.12, 0.7).translate(0, 0.05, 0), '#5a2f1c'),
        part(new T.CylinderGeometry(0.25, 0.3, 2.7, 10).scale(1, 1, 0.75).translate(0, 1.4, 0), rust[0]),
        part(new T.BoxGeometry(0.12, 2.3, 0.5).translate(-0.24, 1.5, 0), rust[2]),
        part(new T.CylinderGeometry(0.3, 0.26, 0.6, 10).translate(0.04, 3.0, 0), rust[1]),
        part(new T.CylinderGeometry(0.17, 0.17, 0.62, 10).rotateX(Math.PI / 2).translate(0.22, 3.3, 0), rust[0]),
        part(new T.TorusGeometry(0.42, 0.05, 6, 16, Math.PI).rotateZ(Math.PI / 2).translate(0.02, 1.6, 0.22), '#3a1d10'),
      ]);
      add('vc', geo.rotateY(sa).translate(sx, hAt(sx, sz) - 0.05, sz));
      colliders.addCircle(sx, sz, 0.55);
      S.sculpture = { x: sx, z: sz };
    }
    S.hub = hub;
    S.quad = { lamps, benches, planters: pl, boulders };
  }

  bucket('vc0', std({ color: 0xa31f2c, roughness: 0.5, metalness: 0.2 }), false); // red door frames
  if (dunton) buildDunton(dunton);
  if (lib) libInfo = buildLibrary(lib);
  buildQuad();

  // flush: one mesh per material
  for (const [name, b] of Object.entries(B)) {
    if (!b.geos.length) continue;
    const m = new T.Mesh(mergeGeometries(b.geos), b.mat);
    m.name = 'core-' + name;
    m.castShadow = b.cast; m.receiveShadow = true;
    root.add(m);
    b.geos.forEach((g) => g.dispose());
  }
  ctx.coreState = S; // debug / tests
}
