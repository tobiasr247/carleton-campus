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
  g.fillStyle = "#6a5842"; g.fillRect(0, 0, w, h);
  glassRect(g, 3, 2, w - 6, h - 4, "#b59a74", "#7d6a4e");
  g.fillStyle = "#5a4733"; g.fillRect(0, 0, 3, h); g.fillRect(w - 3, 0, 3, h); g.fillRect(0, h - 3, w, 3);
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
const libraryTex = () => tex(256, 256, (g, w, h) => {
  g.fillStyle = '#8c4d3b'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 8) {                                                               // brick courses
    g.fillStyle = `rgba(40,15,10,0.10)`; g.fillRect(0, y, w, 1);
    for (let x = (y / 8) % 2 ? 0 : 8; x < w; x += 16) g.fillRect(x, y, 1, 8);
  }
  speckle(g, w, h, 900, '30,10,5', 0.12); speckle(g, w, h, 500, '200,120,90', 0.10);
  g.fillStyle = '#b8b4aa'; g.fillRect(0, h * 0.86, w, h * 0.14);                                 // slab edge
  g.fillStyle = '#a29f96'; g.fillRect(0, h * 0.84, w, 3);
  glassRect(g, w * 0.03, h * 0.18, w * 0.94, h * 0.5, '#6f8f9c', '#34424b');
  g.fillStyle = '#2e353a'; g.fillRect(w * 0.5 - 2, h * 0.18, 4, h * 0.5);
  g.fillRect(w * 0.03, h * 0.18, w * 0.94, 3);
});
const curtainTex = () => tex(128, 256, (g, w, h) => {
  g.fillStyle = '#46525c'; g.fillRect(0, 0, w, h);
  glassRect(g, 3, 4, w - 6, h * 0.8, '#9fc0cc', '#4d6e7c');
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
const paverTex = () => tex(128, 128, (g, w, h) => {
  g.fillStyle = '#bdbab2'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 300, '60,55,45', 0.05);
  g.fillStyle = '#a5a299'; g.fillRect(0, 0, w, 2); g.fillRect(0, 0, 2, h); g.fillRect(0, h / 2, w, 1); g.fillRect(w / 2, 0, 1, h);
});
const signTex = () => tex(1024, 256, (g, w, h) => {
  g.fillStyle = '#26282b'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#c8102e'; g.fillRect(0, 0, 28, h);
  g.fillStyle = '#f2f0ea'; g.font = 'bold 120px Georgia, "Times New Roman", serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('CARLETON', w * 0.54, h * 0.34);
  g.font = '600 76px Georgia, "Times New Roman", serif';
  g.fillText('UNIVERSITY', w * 0.54, h * 0.74);
}, 4);

// ---------------------------------------------------------------- build
export function build(ctx) {
  T = ctx.THREE;
  const { scene, data, colliders } = ctx;
  const root = new T.Group();
  root.name = 'landmarks-core';
  scene.add(root);

  const std = (o) => new T.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...o });
  const M = {
    bronze: std({ map: bronzeTex(), roughness: 0.3, metalness: 0.3 }),
    lobby: std({ map: lobbyTex(), roughness: 0.2, metalness: 0.3 }),
    bronzeDk: std({ color: 0x4a3a2a }),
    ironBrick: std({ color: 0x6b4a3a }),
    dPod: std({ map: groundTex('#a39f96') }),
    lib: std({ map: libraryTex() }),
    libGnd: std({ map: groundTex('#b4b0a6') }),
    glass: std({ map: curtainTex(), roughness: 0.25, metalness: 0.25 }),
    louvre: std({ map: louvreTex() }),
    concrete: std({ color: 0xb9b6ad }),
    concreteDk: std({ color: 0x9d9a92 }),
    roof: std({ color: 0x5a5d60, roughness: 1 }),
    metal: std({ color: 0x4a5058, roughness: 0.6, metalness: 0.3 }),
  };
  const add = (geos, mat, cast = true) => {
    const gs = geos.filter(Boolean);
    if (!gs.length) return null;
    const m = new T.Mesh(gs.length === 1 ? gs[0] : mergeGeometries(gs), mat);
    m.castShadow = cast; m.receiveShadow = true;
    root.add(m);
    return m;
  };
  const strip = (g) => { // normalise attributes so geometries can be merged together
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    return g;
  };

  const byStyle = (s) => data.buildings.find((b) => b.style === s);
  const quadC = [-215, 415]; // centre of the open quad (between Library, Dunton, Tory, Paterson, Southam)

  const dunton = byStyle('dunton');
  const lib = byStyle('library');
  const blocked = []; // rings that furniture must keep out of
  let libInfo = null;


  // ---------------------------------------------------------------- Dunton Tower
  function buildDunton(b) {
    const ring = b.outer, H = b.height || 77, o = obb(ring);
    const floors = 22, crownH = 7, topH = H - crownH, tileH = topH / (floors - 2);
    const lobbyH = 7, G = 1.6; // two-storey set-back glass lobby, wider than shaft
    const [qx, qz] = quadC;
    // shaft: bronze-tinted glass between brick corner piers, continuous glazing
    add([walls(ring, 0, topH, 3.4, tileH)], M.bronze);
    add([cap(ring, topH)], M.roof, false);
    const slabs = [], piers = [];
    for (const e of edges(ring)) {
      if (e.len < 3) continue;
      const mx = (e.a[0] + e.b[0]) / 2, mz = (e.a[1] + e.b[1]) / 2;
      for (let k = 1; k < floors - 2; k++) slabs.push(frameBox(mx + e.nx * 0.1, mz + e.nz * 0.1, e.phi, k * tileH - 0.25, e.len - 1, 0.5, 0.5));
    }
    add(slabs.map(strip), M.bronzeDk);
    // four big iron-spot brick corner piers
    const PS = 6.0;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      piers.push(obbBox(o, su * (o.hu - PS / 2 + 0.5), sv * (o.hv - PS / 2 + 0.5), 0, PS, PS, topH + 0.6));
    }
    add(piers.map(strip), M.ironBrick);
    // open screened crown: posts, rails, inner plant core
    const cr = [], core = [];
    const cRing = obbRing(o, 0.97, 0.97, -0.2);
    for (let k = 0; k <= 4; k++) {
      cr.push(...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) => null)); // placeholder keeps loop simple
    }
    cr.length = 0;
    const hu = o.hu - 0.6, hv = o.hv - 0.6;
    const nU = Math.round(hu * 2 / 3.4), nV = Math.round(hv * 2 / 3.4);
    for (let i = 0; i <= nU; i++) for (const sv of [-1, 1]) cr.push(obbBox(o, -hu + (2 * hu * i) / nU, sv * hv, topH, 0.35, 0.35, crownH));
    for (let i = 1; i < nV; i++) for (const su of [-1, 1]) cr.push(obbBox(o, su * hu, -hv + (2 * hv * i) / nV, topH, 0.35, 0.35, crownH));
    for (const [y, th] of [[topH + 0.1, 0.5], [topH + crownH / 2, 0.25], [topH + crownH - 0.3, 0.45]]) {
      cr.push(obbBox(o, 0, hv, y, hu * 2, 0.35, th), obbBox(o, 0, -hv, y, hu * 2, 0.35, th), obbBox(o, hu, 0, y, 0.35, hv * 2, th), obbBox(o, -hu, 0, y, 0.35, hv * 2, th));
    }
    cr.push(obbBox(o, 0, 0, topH + crownH - 0.3, hu * 2, hv * 2, 0.3));
    add(cr.map(strip), M.concrete);
    core.push(obbBox(o, 0, 0, topH, hu * 1.2, hv * 1.1, crownH * 0.8), obbBox(o, hu * 0.3, 0, topH + crownH, hu * 0.5, hv * 0.4, 2.2));
    core.push(cyl(...obbPt(o, -hu * 0.3, hv * 0.2), topH + crownH, 0.1, 9, 6));
    add(core.map(strip), M.louvre);
    add([cap(ring, topH + 0.01)], M.roof, false);
    // glass lobby base on a low plinth
    const podRing = obbRing(o, 1, 1, G);
    add([walls(podRing, 0.9, lobbyH, 3.2, 3.1)], M.lobby);
    add([cap(podRing, lobbyH + 0.4)], M.roof, false);
    const lb = [obbBox(o, 0, 0, lobbyH, o.hu * 2 + 2 * G + 0.8, o.hv * 2 + 2 * G + 0.8, 0.4)];
    for (const [k, h] of [[1.2, 0.9], [2.4, 0.6], [3.6, 0.3]]) lb.push(obbBox(o, 0, 0, 0, o.hu * 2 + 2 * G + k, o.hv * 2 + 2 * G + k, h));
    for (let i = 0; i < 4; i++) { const a = i < 2 ? 1 : -1; lb.push(...[0.5].map(() => obbBox(o, (i % 2 ? 1 : -1) * (o.hu - 3), (i < 2 ? 1 : -1) * (o.hv + G + 0.2), 0.9, 0.5, 0.5, lobbyH - 0.9))); }
    add(lb.map(strip), M.concrete);
    colliders.addPolygon(obbRing(o, 1, 1, G + 0.6), 0, lobbyH);
    blocked.push(obbRing(o, 1, 1, G + 0.6));
    // entry canopy + apron toward the quad
    const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([su, sv]) => {
      const q = obbPt(o, su, sv), c0 = obbPt(o, 0, 0);
      return { su, sv, score: (qx - o.cx) * (q[0] - c0[0]) + (qz - o.cz) * (q[1] - c0[1]) };
    });
    const sd = sides.reduce((p, c) => (c.score > p.score ? c : p));
    const alongU = sd.su === 0, cw = 8, cd = 3.6, base = (alongU ? o.hv : o.hu) + G + 0.6;
    const sg = alongU ? sd.sv : sd.su;
    const at = (a, d) => (alongU ? obbPt(o, a, sg * (base + d)) : obbPt(o, sg * (base + d), a));
    const cp = [alongU ? obbBox(o, 0, sg * (base + cd / 2), 3.8, cw, cd, 0.3) : obbBox(o, sg * (base + cd / 2), 0, 3.8, cd, cw, 0.3)];
    for (const s of [-1, 1]) cp.push(...column(...at(s * (cw / 2 - 0.4), cd - 0.4), 0, 0.15, 3.8));
    add(cp.map(strip), M.concrete);
    const ac = at(0, 6);
    pavedRect(ac[0], ac[1], o.a + (alongU ? 0 : Math.PI / 2), 16, 12);
    for (const s of [-1, 1]) planterSpots.push(at(s * 7, 3));
  }

  // ---------------------------------------------------------------- MacOdrum Library
  function buildLibrary(b) {
    const ring = b.outer, H = b.height || 21, floorH = H / 5;
    // brick body: ground floor glazing + 4 upper ribbon floors
    add([walls(ring, 0, floorH, 4, floorH)], M.libGnd);
    add([walls(ring, floorH, H, 4, floorH)], M.lib);
    add([cap(ring, H)], M.roof, false);
    // slab-edge ribbons + roof parapet
    const slabs = [];
    for (const e of edges(ring)) {
      if (e.len < 3) continue;
      const mx = (e.a[0] + e.b[0]) / 2, mz = (e.a[1] + e.b[1]) / 2;
      for (let k = 1; k <= 4; k++) slabs.push(frameBox(mx + e.nx * 0.1, mz + e.nz * 0.1, e.phi, k * floorH - 0.05, e.len, 0.5, 0.4));
    }
    slabs.push(...parapet(ring, H, 0.9, 0.4));
    add(slabs.map(strip), M.concrete);
    // roof plant: a couple of low mechanical boxes toward the middle
    const o = obb(ring), plant = [];
    for (const [u, v, su, sv, sh] of [[0, 0, 12, 7, 3.2], [-o.hu * 0.4, o.hv * 0.1, 6, 5, 2.4], [o.hu * 0.35, -o.hv * 0.1, 8, 5, 2.4]]) {
      const [x, z] = obbPt(o, u, v);
      if (pip(x, z, ring)) plant.push(obbBox(o, u, v, H, su, sv, sh));
    }
    add(plant.map(strip), M.louvre);

    // pick the long face that looks at the quad -> glass front
    const [qx, qz] = quadC;
    let best = null;
    for (const e of edges(ring)) {
      const mx = (e.a[0] + e.b[0]) / 2, mz = (e.a[1] + e.b[1]) / 2;
      const dl = Math.hypot(qx - mx, qz - mz) || 1;
      const sc = e.len * Math.max(0, (e.nx * (qx - mx) + e.nz * (qz - mz)) / dl);
      if (!best || sc > best.sc) best = { e, sc, mx, mz };
    }
    const e = best.e, W = Math.min(28, e.len * 0.5), D = 7.5, gh = 13.0;
    const t = 0.5, cx = e.a[0] + e.dx * e.len * t, cz = e.a[1] + e.dz * e.len * t;
    const P = (s, o2) => [cx + e.dx * s + e.nx * o2, cz + e.dz * s + e.nz * o2];
    const atr = [P(-W / 2, -0.3), P(W / 2, -0.3), P(W / 2, D), P(-W / 2, D)];
    add([walls(atr, 0, gh, 3, 4.33)], M.glass);
    add([cap(atr, gh + 0.4)], M.roof, false);
    const frame = [];
    // overhanging roof slab + fascia
    frame.push(frameBox(...P(0, D / 2 + 0.6), e.phi, gh, W + 2.4, D + 1.8, 0.4));
    // concrete piers along the glass front and at the corners, mid transom
    const nP = Math.round(W / 3);
    for (let i = 0; i <= nP; i++) {
      const s = -W / 2 + (W * i) / nP;
      frame.push(frameBox(...P(s, D + 0.1), e.phi, 0, 0.5, 0.5, gh));
    }
    for (const s of [-W / 2, W / 2]) frame.push(frameBox(...P(s, D / 2), e.phi, 0, 0.5, D, gh));
    frame.push(frameBox(...P(0, D + 0.1), e.phi, 4.1, W, 0.45, 0.35), frameBox(...P(0, D + 0.1), e.phi, 8.4, W, 0.45, 0.35));
    // entrance canopy projecting beyond the glass
    frame.push(frameBox(...P(0, D + 2.6), e.phi, 4.4, 9, 5, 0.3));
    for (const s of [-4, 4]) frame.push(...column(...P(s, D + 4.8), 0, 0.17, 4.4));
    add(frame.map(strip), M.concrete);
    colliders.addPolygon(atr, 0, gh);
    blocked.push(atr);

    // 2013 expansion also added glass on the west (far) side
    {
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
      add([walls(wr, 0, h2, 3, 4.33)], M.glass);
      add([cap(wr, h2 + 0.4)], M.roof, false);
      const f = [frameBox(...Q(0, D2 / 2 + 0.4), e2.phi, h2, W2 + 1.6, D2 + 1.2, 0.4)];
      for (let i = 0; i <= 6; i++) f.push(frameBox(...Q(-W2 / 2 + (W2 * i) / 6, D2 + 0.1), e2.phi, 0, 0.45, 0.45, h2));
      add(f.map(strip), M.concrete);
      colliders.addPolygon(wr, 0, h2);
      blocked.push(wr);
    }

    // plaza paving in front of the glass
    const ang = Math.atan2(e.dz, e.dx);
    const pc = P(0, D + 9);
    pavedRect(pc[0], pc[1], ang, W + 16, 18);
    // 'Carleton University' marker on the plaza, to one side, facing the library front
    const sp = P(W / 2 + 7, D + 14);
    carletonSign(sp[0], sp[1], ang, [e.nx, e.nz]);
    const f1 = P(-W / 2 - 1, D + 3), f2 = P(W / 2 + 1, D + 3), f3 = P(-W / 2 - 1, D + 11), f4 = P(W / 2 + 1, D + 11);
    planterSpots.push(f1, f2, f3, f4);
    return { e, P, W, D };
  }

  // ---------------------------------------------------------------- paving + sign
  const planterSpots = [];
  const paverM = (() => { const t = paverTex(); return std({ map: t, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); })();
  const pavers = [];
  function pavedRect(x, z, ang, w, d) {
    const g = new T.PlaneGeometry(w, d).toNonIndexed();
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / 3, (uv.getY(i) * d) / 3);
    g.rotateX(-Math.PI / 2); g.rotateY(-ang); g.translate(x, 0.05, z);
    pavers.push(g);
  }
  function carletonSign(x, z, ang, n) {
    const L = 6.4;
    const g = new T.Group();
    const P0 = (u, y0, al, ac, h) => frameBox(x + Math.cos(ang) * u, z + Math.sin(ang) * u, ang, y0, al, ac, h);
    const parts = [P0(0, 0, L + 0.6, 0.9, 0.18), P0(0, 0.18, L + 0.2, 0.6, 0.12)];
    for (const sg of [-1, 1]) {
      parts.push(P0(sg * (L / 2 - 0.2), 0.3, 0.55, 0.5, 1.6), P0(sg * (L / 2 - 0.2), 1.9, 0.75, 0.68, 0.14));
    }
    parts.push(P0(0, 1.62, L - 0.6, 0.45, 0.1), P0(0, 0.3, L - 0.6, 0.45, 0.1));
    add(parts.map(strip), M.concrete);
    const H = 1.2;
    const sm = new T.MeshStandardMaterial({ map: signTex(), roughness: 0.6 });
    for (const side of [1, -1]) {
      const p = new T.Mesh(new T.PlaneGeometry(L - 1.0, 1.2), sm);
      p.position.set(x + n[0] * side * 0.24, 1.0, z + n[1] * side * 0.24);
      p.rotation.y = side > 0 ? Math.atan2(n[0], n[1]) : Math.atan2(-n[0], -n[1]);
      p.castShadow = false; p.receiveShadow = true;
      root.add(p);
    }
    colliders.addPolygon([[x - 3.2, z - 0.4], [x + 3.2, z - 0.4], [x + 3.2, z + 0.4], [x - 3.2, z + 0.4]].map(([px, pz]) => {
      const dx = px - x, dz = pz - z, c = Math.cos(ang), s = Math.sin(ang);
      return [x + dx * c - dz * s, z + dx * s + dz * c];
    }), 0, 2.2);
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
            if (clear(x, z) && sep(lamps, x, z, 18)) { lamps.push([x, z]); acc = 0; side = -side; }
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
      for (const s of [-W / 2 - 3, W / 2 + 3]) lamps.push(P(s, D + 8));
      for (const s of [-W / 2 + 2, W / 2 - 2]) benches.push([...P(s, D + 12), Math.atan2(-libInfo.e.nz, -libInfo.e.nx) + Math.PI]);
    }
    for (const [x, z] of lamps) colliders.addCircle(x, z, 0.3);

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
    inst(lampGeo, vm, lamps, (d, [x, z]) => { d.position.set(x, 0, z); d.rotation.set(0, Math.atan2(quadC[0] - x, quadC[1] - z) - Math.PI / 2, 0); d.scale.set(1, 1, 1); });

    // --- benches
    const benchGeo = mergeGeometries([
      part(new T.BoxGeometry(1.9, 0.07, 0.55).translate(0, 0.47, 0), '#8a5a2e'),
      part(new T.BoxGeometry(1.9, 0.45, 0.06).translate(0, 0.78, -0.25).rotateX(-0.12), '#8a5a2e'),
      part(new T.BoxGeometry(0.08, 0.47, 0.5).translate(-0.85, 0.235, 0), '#2d3033'),
      part(new T.BoxGeometry(0.08, 0.47, 0.5).translate(0.85, 0.235, 0), '#2d3033'),
    ]);
    inst(benchGeo, vm, benches, (d, [x, z, a]) => { d.position.set(x, 0, z); d.rotation.set(0, a, 0); d.scale.set(1, 1, 1); });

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
    inst(planter('#d4731c', '#c0392b'), vm, pl.slice(0, half), (d, [x, z]) => { d.position.set(x, 0, z); d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1); });
    inst(planter('#d9a21f', '#b5481c'), vm, pl.slice(half), (d, [x, z]) => { d.position.set(x, 0, z); d.rotation.set(0, 1, 0); d.scale.set(1, 1, 1); });
    for (const [x, z] of pl) colliders.addCircle(x, z, 0.85);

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
