// A2: generic building renderer. Walls built per footprint edge (uv in metres), one merged mesh per wall texture,
// doors, copings, rooftop plant; roofs via ShapeGeometry.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pip } from './geom.js';
import { PALETTE, FLAG, getStyle, makeFacadeMaterial, makePlainMaterial, winTypeId } from './style.js';

function signedArea(r) { let a = 0; for (let i = 0; i < r.length; i++) { const [x1, z1] = r[i], [x2, z2] = r[(i + 1) % r.length]; a += x1 * (-z2) - x2 * (-z1); } return a / 2; }
function clean(ring) {
  const o = ring.slice();
  if (o.length > 1 && o[0][0] === o[o.length - 1][0] && o[0][1] === o[o.length - 1][1]) o.pop();
  return o;
}

// Signature features taken from the photos, keyed by building name. Positions are footprint edges (e = vertex i -> i+1,
// or v:[i,j] = chord between two vertices; indices of the raw OSM ring) plus metres along it (s, w) and out from it (d).
// Heights are metres above the local ground (y0, y1) or above the roof (top).
const STONE = 0xcbc3b0, PALE = 0xbcc2c4, DARK = 0x2b2e33, CONCRETE = 0xaaa89f, OFFWHITE = 0xc4c4bf;
const glass = (o) => ({ tex: 'panel', type: 'curtain', ww: 1.3, flags: FLAG.whiteFrame, accent: 0x9aa4aa, wall: PALE, ...o });
const FEATURES = {
  'Teraanga Commons': [
    { k: 'box', e: 14, s: 0.6, w: 15, d: 2.0, dTop: 3.6, y0: 4.0, top: 2.8, tex: 'panel', type: 'piers', wall: 0x7c838a, front: glass({ type: 'glassband', ww: 1.4, fh: 1.9, inset: 0.9, flags: FLAG.whiteFrame | FLAG.mirror }) },
    { k: 'doors', e: 14, s: 2.5, w: 11, n: 3 },
    { k: 'fins', e: 14, s: 17, w: 21, step: 1.25, d: 0.45, y0: 0.4, top: 0.9, wall: OFFWHITE },
    { k: 'fins', e: 16, s: 0.5, w: 9, step: 1.25, d: 0.45, y0: 0.4, top: 0.9, wall: OFFWHITE },
    { k: 'sign', e: 14, s: 22, y: 1.6, d: 0.6 },
  ],
  'Leeds House': [
    { k: 'drum', at: [-192.4, -225.6], dir: [0.93, 0.36], r: 4.6, y0: 3.5, top: 1.4, ...glass({ ww: 1.2, wall: 0xa9aeb2, flags: FLAG.whiteFrame | FLAG.mirror }) },
    { k: 'box', v: [81, 86], s: 4.2, w: 6.4, d: 1.4, y0: -1, top: 3.6, tex: 'brick', type: 'piers', wall: 0x8b6e66, front: glass({ ww: 1.4, inset: 2.5 }) },
  ],
  'Frontenac House': [
    { k: 'box', e: 29, s: 0, w: 8.5, d: 1.3, y0: 3.6, top: 1.8, tex: 'panel', type: 'slots', ww: 0.6, sp: 2.8, wall: DARK, front: glass({ ww: 1.0, inset: 0.3, s: 3.0, w: 2.6, flags: 0, wall: 0x50575c }) },
    { k: 'box', e: 29, s: 0, w: 1.0, d: 1.2, y0: -1, y1: 3.6, tex: 'concrete', type: 'none', wall: CONCRETE },
    { k: 'box', e: 29, s: 7.5, w: 1.0, d: 1.2, y0: -1, y1: 3.6, tex: 'concrete', type: 'none', wall: CONCRETE },
    { k: 'box', e: 29, s: 9, w: 9, d: 0.08, y0: -0.2, y1: 3.4, tex: 'panel', type: 'none', wall: 0x17191c },
    { k: 'box', e: 34, s: 0, w: 7, d: 0.8, y0: -1, top: 1.8, tex: 'panel', type: 'slots', ww: 0.6, sp: 2.4, wall: DARK },
  ],
  'Southam Hall': [
    { k: 'box', e: 12, s: 40.5, w: 8.6, d: 1.8, y0: -1, top: 3.6, tex: 'brick', type: 'piers', wall: 0x7c6b6c, front: glass({ ww: 1.35, fh: 2.1, inset: 1.1 }) },
    { k: 'vestibule', e: 12, s: 38, w: 5.2, d: 2.8 },
  ],
  'Tory Building': [
    { k: 'box', e: 2, s: 0.4, w: 40, d: 1.5, y0: 4.3, top: 0.7, ...glass({ ww: 1.5, fh: 4.1, wall: 0x7f99ae, accent: 0x6c8aa4, flags: FLAG.whiteFrame | FLAG.mirror | FLAG.green }) },
    { k: 'canopy', e: 2, s: 0.4, w: 40, d: 4.2, y: 3.8, th: 0.7, wall: 0xd8d8d4, posts: 9 },
    { k: 'box', e: 2, s: 0.4, w: 40, d: 0.1, y0: -0.2, y1: 3.9, ...glass({ ww: 1.4, fh: 4.4 }) },
  ],
  'Glengarry House': [
    { k: 'ledges', step: 3.09, d: 0.14, h: 0.3, wall: OFFWHITE },
    { k: 'columns', w: 0.55, wall: OFFWHITE, top: 0.6, min: 7 },
  ],
  'Lanark House': [{ k: 'ledges', step: 3.07, d: 0.4, h: 0.26, wall: 0x55483c, top: 0.2 }],
  'Renfrew House': [{ k: 'ledges', step: 3.3, d: 0.4, h: 0.26, wall: 0x55483c, top: 0.2 }],
  'Grenville House': [{ k: 'hoods', wall: OFFWHITE }],
  'Loeb Building': [
    { k: 'skin', maxLen: 7, raise: 2.6, tex: 'brick', type: 'piers', ww: 1, flags: 0, wall: 0x80625e },
    { k: 'box', e: 26, s: 1, w: 22, d: 0.1, y0: -0.3, y1: 7.4, ...glass({ ww: 1.6, fh: 3.7, flags: 0, wall: 0x42484c, accent: 0x2e3236 }) },
    { k: 'canopy', e: 26, s: 1, w: 22, d: 2.6, y: 7.4, th: 0.9, wall: 0x7a5c56, posts: 7, post: 0.7 },
  ],
  'Paterson Hall': [
    { k: 'base', h: 3.6, ...glass({ ww: 1.5, flags: 0, wall: 0x3a4046, accent: 0x2e3236 }) },
    { k: 'ledges', step: 99, d: 1.3, h: 0.55, wall: 0x3c4046, top: 0.1 },
  ],
  "St. Patrick's Building": [
    { k: 'box', e: 19, s: 20, w: 8, d: 2.2, y0: -1, top: 2.4, tex: 'brick', type: 'piers', wall: 0x765a54 },
    { k: 'box', e: 19, s: 1, w: 18, d: 0.1, y0: -0.3, y1: 3.0, ...glass({ ww: 1.8, fh: 3.4, flags: 0, wall: 0x30343a }) },
    { k: 'canopy', e: 19, s: 1, w: 18, d: 0.5, y: 3.0, th: 1.1, wall: CONCRETE },
    { k: 'sign', e: 19, s: 10, y: 3.2, d: 0.53, text: 'A R T   G A L L E R Y', plain: true },
  ],
  'Azrieli Theatre': [
    { k: 'box', e: 2, s: 0.4, w: 30, d: 0.9, y0: 4.6, top: 0.3, ...glass({ ww: 1.2, fh: 4.4 }) },
    { k: 'canopy', e: 2, s: 18, w: 10, d: 2.4, y: 3.6, th: 0.5, wall: STONE, posts: 3, post: 0.5 },
  ],
  'Architecture Building': [
    { k: 'ledges', step: 3.7, d: 0.9, h: 0.45, wall: CONCRETE, beams: 4.6 },
  ],
  'Athletics Building': [{ k: 'plant', e: 0, s: 8, w: 9, d: 7, h: 4.2, wall: PALE }],
  'Nesbitt Building': [
    { k: 'greenhouse', ring: [24, 25, 26, 27] },
    { k: 'greenhouse', ring: [34, 35, 36, 37] },
  ],
  'Health Sciences Building': [
    { k: 'base', h: 8.2, ...glass({ type: 'glassband', ww: 1.3, wall: 0x8a9298 }) },
    { k: 'ledges', step: 8.2, d: 1.7, h: 0.55, wall: OFFWHITE, only: 1 },
    { k: 'finsAll', step: 2.9, d: 0.55, t: 0.2, y0: 8.8, wall: OFFWHITE },
  ],
  'Stormont House': [
    { k: 'skin', edges: [16, 17, 18], tex: 'brick', type: 'ribbon', ww: 1.0, flags: FLAG.whiteFrame, wall: 0x8a7470 },
    { k: 'ledges', step: 3.25, d: 0.3, h: 0.3, wall: OFFWHITE, edges: [16, 17, 18] },
  ],
};
// vertices dropped from a footprint so a greenhouse can stand there instead of a full-height wing
const CUT = { 'Nesbitt Building': [24, 25, 26, 27, 35, 36] };

class Acc {
  constructor(wallAttr) { this.p = []; this.n = []; this.uv = []; this.c = []; this.w = []; this.a = []; this.d = []; this.wallAttr = wallAttr; }
  geo(THREE) {
    const g = new THREE.BufferGeometry(), F = (arr, n) => new THREE.Float32BufferAttribute(arr, n);
    g.setAttribute('position', F(this.p, 3));
    g.setAttribute('normal', F(this.n, 3));
    g.setAttribute('uv', F(this.uv, 2));
    g.setAttribute('color', F(this.c, 3));
    if (this.wallAttr) { g.setAttribute('aWin', F(this.w, 4)); g.setAttribute('aAcc', F(this.a, 3)); g.setAttribute('aDet', F(this.d, 4)); }
    return g;
  }
}

export function build(ctx) {
  const { THREE, data, scene, colliders, terrain } = ctx;
  const claimed = ctx.claimed || new Set();
  const col = new THREE.Color();
  const walls = { brick: new Acc(true), concrete: new Acc(true), panel: new Acc(true), plain: new Acc(true) };
  const trim = new Acc(false);
  const roofGeos = { c: [], h: [] };
  const look = { acc: [0.5, 0.5, 0.5], det: [0, 0, 0, -1] }; // per-building wall attributes used by quad()
  const roadPts = [];
  for (const r of data.roads || []) {
    if (r.tunnelKind || r.campusTunnel || /waterway/.test(r.kind)) continue;
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 6));
      for (let k = 0; k <= n; k++) roadPts.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
    }
  }
  let doorCount = 0, doorBuildings = 0;

  function quad(acc, A, B, y0, y1, u0, u1, nx, nz, rgb, win, vb = 0) {
    const v0 = y0 - vb, v1 = y1 - vb;
    const v = [[A[0], y0, A[1], u0, v0], [B[0], y0, B[1], u1, v0], [B[0], y1, B[1], u1, v1], [A[0], y0, A[1], u0, v0], [B[0], y1, B[1], u1, v1], [A[0], y1, A[1], u0, v1]];
    for (const q of v) {
      acc.p.push(q[0], q[1], q[2]); acc.n.push(nx, 0, nz); acc.uv.push(q[3], q[4]); acc.c.push(rgb[0], rgb[1], rgb[2]);
      if (acc.wallAttr) { acc.w.push(win[0], win[1], win[2], win[3]); acc.a.push(...look.acc); acc.d.push(...look.det); }
    }
  }
  // flat trim polygon (triangle fan) at height y
  function flat(pts, y, ny, c) {
    for (let i = 1; i < pts.length - 1; i++) for (const q of [pts[0], pts[i], pts[i + 1]]) { trim.p.push(q[0], y, q[1]); trim.n.push(0, ny, 0); trim.uv.push(0, 0); trim.c.push(c[0], c[1], c[2]); }
  }
  // prism (box or cylinder) standing on the trim mesh
  function prism(ring, ya, yb, c, topC = c) {
    let mx = 0, mz = 0; ring.forEach((p) => { mx += p[0]; mz += p[1]; }); mx /= ring.length; mz /= ring.length;
    for (let k = 0; k < ring.length; k++) {
      const A = ring[k], B = ring[(k + 1) % ring.length], ax = (A[0] + B[0]) / 2 - mx, az = (A[1] + B[1]) / 2 - mz, l = Math.hypot(ax, az) || 1;
      quad(trim, A, B, ya, yb, 0, 1, ax / l, az / l, c);
    }
    flat(ring, yb, 1, topC);
  }
  const lin = (hex) => { col.setHex(hex); return [col.r, col.g, col.b]; };

  // ---- feature geometry ----
  const signs = [];
  const V = (x, y, z) => [x, y, z];
  // any planar quad, corners bottom-left, bottom-right, top-right, top-left as seen from outside; uv in metres
  function q4(acc, P, uv, rgb, win) {
    const [a, b, c, d] = P;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const i of [0, 1, 2, 0, 2, 3]) {
      acc.p.push(...P[i]); acc.n.push(nx, ny, nz); acc.uv.push(...uv[i]); acc.c.push(...rgb);
      if (acc.wallAttr) { acc.w.push(...win); acc.a.push(...look.acc); acc.d.push(...look.det); }
    }
  }
  const ringCol = (pts, a, c) => { (ctx.a2Rings ||= []).push({ pts, a, c }); colliders.addPolygon(pts, a, c); }; // a2Rings: debug handle
  // frame of an edge: at(s, o) -> [x, z] s metres along, o metres out
  function frame(raw, f) {
    const A = raw[f.v ? f.v[0] : f.e], B = raw[f.v ? f.v[1] : (f.e + 1) % raw.length];
    if (!A || !B) return null;
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1, ex = (B[0] - A[0]) / len, ez = (B[1] - A[1]) / len, sg = signedArea(raw) < 0 ? -1 : 1;
    const nx = -ez * sg, nz = ex * sg;
    // walk so that increasing s keeps quads front-facing
    return { len, nx, nz, ex, ez, at: (s, o = 0) => [A[0] + ex * s + nx * o, A[1] + ez * s + nz * o] };
  }
  // textured wall panel between two plan points; o = {tex,type,ww,sp,fh,flags,accent,wall}
  function panel(P0, P1, ya, yb, o, vb, P0t = P0, P1t = P1) {
    const len = Math.hypot(P1[0] - P0[0], P1[1] - P0[1]);
    if (len < 0.05 || yb - ya < 0.05) return;
    const keepA = look.acc, keepD = look.det;
    look.acc = lin(o.accent ?? o.wall); look.det = [0, 0, o.flags || 0, yb - vb];
    const sp0 = o.sp || 4, sp = len / Math.max(1, Math.round(len / sp0));
    q4(walls[o.tex || 'concrete'], [V(P0[0], ya, P0[1]), V(P1[0], ya, P1[1]), V(P1t[0], yb, P1t[1]), V(P0t[0], yb, P0t[1])],
      [[0, ya - vb], [len, ya - vb], [len, yb - vb], [0, yb - vb]], lin(o.wall), [o.fh || 3.6, winTypeId(o.type || 'none'), o.ww || 1.4, sp]);
    look.acc = keepA; look.det = keepD;
  }
  // box standing out from a wall: front + two sides (textured), top and underside
  function box(fr, s, w, d, ya, yb, o, dTop = d, roof = null) {
    const rev = (-fr.ez * fr.nx + fr.ex * fr.nz) < 0; // true when s runs against the front-facing direction
    const [s0, s1] = rev ? [s + w, s] : [s, s + w];
    const a = fr.at(s0, 0), b = fr.at(s0, d), c = fr.at(s1, d), e = fr.at(s1, 0), bt = fr.at(s0, dTop), ct = fr.at(s1, dTop);
    const vb = ya;
    panel(b, c, ya, yb, o, vb, bt, ct);
    const side = { ...o, type: o.type === 'curtain' ? 'curtain' : o.type === 'none' ? 'none' : 'piers' };
    panel(a, b, ya, yb, side, vb, a, bt);
    panel(c, e, ya, yb, side, vb, ct, e);
    const top = roof || lin(o.wall).map((v) => v * 0.7);
    flat([a, bt, ct, e], yb, 1, top);
    flat([a, b, c, e], ya, -1, lin(o.wall).map((v) => v * 0.45));
  }
  const solid = (pts, ya, yb, hex) => { const c = lin(hex); prism(pts, ya, yb, c); flat(pts, ya, -1, c.map((v) => v * 0.5)); };
  const slab = (fr, s, w, d0, d1, ya, yb, hex) => solid([fr.at(s, d0), fr.at(s + w, d0), fr.at(s + w, d1), fr.at(s, d1)], ya, yb, hex);
  const ground = (fr, s, o) => { const p = fr.at(s, o); return terrain.heightAt(p[0], p[1]); };
  function doorLeaf(fr, s, w, o, gy) { // glazed double door on a plane o metres out
    const rev = (-fr.ez * fr.nx + fr.ex * fr.nz) < 0;
    const a = fr.at(rev ? s + w / 2 : s - w / 2, o), b = fr.at(rev ? s - w / 2 : s + w / 2, o);
    const keep = look.det; look.det = [0, 0, FLAG.whiteFrame, -1];
    q4(walls.panel, [V(a[0], gy, a[1]), V(b[0], gy, b[1]), V(b[0], gy + 2.55, b[1]), V(a[0], gy + 2.55, a[1])], [[0, 0], [w, 0], [w, 2.55], [0, 2.55]], lin(PALE), [4, winTypeId('door'), w, 4]);
    look.det = keep;
    for (const t of [-0.2, 0.2]) slab(fr, s + t - 0.02, 0.04, o + 0.02, o + 0.1, gy + 0.85, gy + 1.45, 0x9a9a98);
  }
  function vestibule(fr, s, w, d, gy) { // glazed entrance lobby with a thin flat roof
    box(fr, s - w / 2, w, d, gy - 0.6, gy + 3.15, glass({ ww: 1.1, fh: 3.75, accent: 0x6a7278, wall: 0x8a9094 }));
    doorLeaf(fr, s, Math.min(3.2, w - 1.2), d + 0.04, gy);
    slab(fr, s - w / 2 - 0.35, w + 0.7, -0.1, d + 0.8, gy + 3.15, gy + 3.45, 0x3a3e44);
    slab(fr, s - w / 2, w, d, d + 0.9, gy - 0.5, gy + 0.03, 0x8a8880);
    ringCol([fr.at(s - w / 2, 0), fr.at(s + w / 2, 0), fr.at(s + w / 2, d), fr.at(s - w / 2, d)], gy - 0.5, gy + 3.4);
  }
  function sign(fr, s, y, o, text, plain) { signs.push({ fr, s, y, o, text, plain }); }
  function greenhouse(pts, gy) { // white-framed glass walls, gabled glass roof along the long axis
    const [a, b, c, d] = pts, long = Math.hypot(b[0] - a[0], b[1] - a[1]) > Math.hypot(d[0] - a[0], d[1] - a[1]);
    const P = long ? [a, b, c, d] : [b, c, d, a]; // P0-P1 and P3-P2 are the long sides
    const G = glass({ ww: 0.9, fh: 4.4, wall: 0x9aa29e, accent: 0x9aa29e, flags: FLAG.whiteFrame | FLAG.green });
    let area = 0; for (let i = 0; i < 4; i++) area += P[i][0] * P[(i + 1) % 4][1] - P[(i + 1) % 4][0] * P[i][1];
    const R = area < 0 ? P : [P[1], P[0], P[3], P[2]];
    for (let i = 0; i < 4; i++) panel(R[i], R[(i + 1) % 4], gy - 1, gy + 3.2, G, gy - 1);
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], m0 = mid(R[1], R[2]), m1 = mid(R[3], R[0]), ye = gy + 3.2, yr = gy + 5.4;
    const at = (p, y) => V(p[0], y, p[1]), len = Math.hypot(R[1][0] - R[0][0], R[1][1] - R[0][1]);
    const roofWin = [2.6, winTypeId('curtain'), 0.9, 4];
    const keep = look.det, keepA = look.acc; look.det = [0, 0, FLAG.whiteFrame | FLAG.green, -1]; look.acc = lin(0x9aa29e);
    q4(walls.panel, [at(R[0], ye), at(R[1], ye), at(m0, yr), at(m1, yr)], [[0, 0], [len, 0], [len, 2.6], [0, 2.6]], lin(0x9aa29e), roofWin);
    q4(walls.panel, [at(R[2], ye), at(R[3], ye), at(m1, yr), at(m0, yr)], [[0, 0], [len, 0], [len, 2.6], [0, 2.6]], lin(0x9aa29e), roofWin);
    look.det = keep; look.acc = keepA;
    const w = lin(0x9aa29e);
    for (const [p, q, m] of [[R[1], R[2], m0], [R[3], R[0], m1]]) for (const v of [at(p, ye), at(q, ye), at(m, yr)]) { trim.p.push(...v); trim.n.push(0, 1, 0); trim.uv.push(0, 0); trim.c.push(...w); }
    slab(frame([m1, m0], { e: 0 }), 0, len, -0.08, 0.08, yr - 0.05, yr + 0.12, OFFWHITE);
    ringCol(R, gy - 1, gy + 4.5);
  }
  // features that hang off a whole building; wall-loop features (skin, base, hoods) are handled there
  function addFeatures(list, raw, b, base, y1) {
    const longEdges = (min) => raw.map((p, i) => i).filter((i) => { const q = raw[(i + 1) % raw.length]; return Math.hypot(q[0] - raw[i][0], q[1] - raw[i][1]) >= min; });
    for (const f of list) {
      if (f.k === 'greenhouse') { const p = f.ring.map((i) => raw[i]); greenhouse(p, Math.min(...p.map(([x, z]) => terrain.heightAt(x, z)))); continue; }
      if (f.k === 'ledges') {
        for (const i of f.edges || longEdges(1.5)) {
          const fr = frame(raw, { e: i }); if (!fr) continue;
          const last = f.only || Math.floor((y1 - base - 1) / f.step);
          const ys = []; for (let k = 1; k <= last; k++) ys.push(base + k * f.step);
          if (f.top != null) ys.push(y1 - f.top);
          for (const y of ys) {
            slab(fr, -f.d * 0.5, fr.len + f.d, -0.05, f.d, y - f.h / 2, y + f.h / 2, f.wall);
            if (f.beams && fr.len > 8) for (let s = 0.4; s < fr.len; s += f.beams) slab(fr, s, 0.45, f.d, f.d + 0.5, y - f.h / 2 - 0.25, y + f.h / 2 - 0.1, f.wall);
          }
        }
        continue;
      }
      if (f.k === 'columns') {
        const L = new Set(longEdges(f.min));
        raw.forEach((p, i) => { if (L.has(i) || L.has((i - 1 + raw.length) % raw.length)) { const h = f.w / 2; solid([[p[0] - h, p[1] - h], [p[0] + h, p[1] - h], [p[0] + h, p[1] + h], [p[0] - h, p[1] + h]], base - 1, y1 + f.top, f.wall); } });
        continue;
      }
      if (f.k === 'drum') { // convex glazed bay with a round canopy over the doors
        const [cx, cz] = f.at, [dx, dz] = f.dir, l = Math.hypot(dx, dz), nx = dx / l, nz = dz / l, N = 9;
        const gy = terrain.heightAt(cx + nx * (f.r + 1), cz + nz * (f.r + 1)), top = y1 + f.top;
        const pt = (i, r) => { const a = (i / N - 0.5) * Math.PI; return [cx + r * (nx * Math.cos(a) + nz * Math.sin(a)), cz + r * (nz * Math.cos(a) - nx * Math.sin(a))]; };
        const arc = (r) => Array.from({ length: N + 1 }, (_, i) => pt(i, r));
        const P = arc(f.r);
        for (let i = 0; i < N; i++) {
          let a = P[i], b = P[i + 1]; const mx = (a[0] + b[0]) / 2 - cx, mz = (a[1] + b[1]) / 2 - cz;
          if (-(b[1] - a[1]) * mx + (b[0] - a[0]) * mz < 0) [a, b] = [b, a]; // keep the face outward
          panel(a, b, gy + f.y0, top, { ...f, fh: 3.3 }, gy + f.y0);
          panel(a, b, gy - 0.5, gy + f.y0, { ...f, type: 'glassband', fh: 4.1 }, gy - 0.5);
        }
        solid(P, top, top + 0.5, 0x8a9096);
        solid(arc(f.r + 1.7), gy + 3.1, gy + f.y0 + 0.1, OFFWHITE);
        ringCol(P, gy - 0.5, top);
        continue;
      }
      if (f.k === 'finsAll') {
        for (const i of longEdges(5)) { const fr = frame(raw, { e: i }); for (let s = f.step / 2; s < fr.len; s += f.step) slab(fr, s, f.t, 0, f.d, base + f.y0, y1 + 0.9, f.wall); }
        continue;
      }
      if (f.k === 'skin' || f.k === 'base' || f.k === 'hoods') continue;
      const fr = frame(raw, f); if (!fr) continue;
      if (f.k === 'plant') { // penthouse set back on the roof
        slab(fr, f.s, f.w, -f.d - 2, -2, y1, y1 + f.h, f.wall);
        for (let s = f.s + 0.6; s < f.s + f.w; s += 1.2) slab(fr, s, 0.2, -2, -1.9, y1 + 0.3, y1 + f.h - 0.3, 0x5a6066);
        continue;
      }
      if (f.k === 'sign') { sign(fr, f.s, ground(fr, f.s, 2) + f.y, f.d, f.text || b.name, f.plain); continue; }
      const gy = ground(fr, f.s + f.w / 2, (f.d || 0) + 0.5);
      const ya = gy + (f.y0 ?? 0), yb = f.top != null ? y1 + f.top : gy + (f.y1 ?? 3);
      if (f.k === 'box') {
        box(fr, f.s, f.w, f.d, ya, yb, f, f.dTop ?? f.d, lin(0x55595e));
        const F = f.front;
        if (F) { // inset glazing on the front face, following any lean
          const m = F.inset, dTop = f.dTop ?? f.d, s = f.s + (F.s ?? m), w = F.w ?? f.w - 2 * m, lo = ya + (f.y0 > 1 ? m : 0.6 - (f.y0 || 0)), hi = yb - Math.min(m, 1);
          const out = (y) => f.d + (dTop - f.d) * (y - ya) / (yb - ya) + 0.05;
          const rev = (-fr.ez * fr.nx + fr.ex * fr.nz) < 0, [s0, s1] = rev ? [s + w, s] : [s, s + w];
          panel(fr.at(s0, out(lo)), fr.at(s1, out(lo)), lo, hi, F, lo, fr.at(s0, out(hi)), fr.at(s1, out(hi)));
        }
        if (f.y0 < 1 && f.d > 0.5) ringCol([fr.at(f.s, 0), fr.at(f.s + f.w, 0), fr.at(f.s + f.w, f.d), fr.at(f.s, f.d)], ya, yb);
      } else if (f.k === 'doors') {
        for (let i = 0; i < f.n; i++) doorLeaf(fr, f.s + (i + 0.5) * f.w / f.n, 2.3, 0.12, gy);
      } else if (f.k === 'fins') {
        for (let s = f.s; s <= f.s + f.w; s += f.step) slab(fr, s, 0.14, 0, f.d, ya, yb, f.wall);
      } else if (f.k === 'vestibule') {
        vestibule(fr, f.s + f.w / 2, f.w, f.d, ground(fr, f.s + f.w / 2, f.d + 0.5));
      } else if (f.k === 'canopy') {
        const y = gy + f.y;
        slab(fr, f.s, f.w, -0.05, f.d, y, y + f.th, f.wall);
        const r = (f.post || 0.28) / 2;
        for (let i = 0; i < (f.posts || 0); i++) {
          const s = f.s + r + 0.1 + (f.w - 2 * r - 0.2) * i / (f.posts - 1), p = fr.at(s, f.d - r - 0.1), py = terrain.heightAt(p[0], p[1]);
          slab(fr, s - r, 2 * r, f.d - 2 * r - 0.1, f.d - 0.1, py - 0.5, y, f.wall);
          colliders.addCircle(p[0], p[1], r, py - 0.5, y);
          (ctx.a2Rings ||= []).push({ pts: [[p[0] - r, p[1] - r], [p[0] + r, p[1] - r], [p[0] + r, p[1] + r], [p[0] - r, p[1] + r]], a: py - 0.5, c: y });
        }
      }
    }
  }

  for (const b0 of data.buildings) {
    // split buildings (data "split" override, e.g. P18 over the O-Train): parts share the original footprint's base, and
    // the span over the corridor gets an absolute underside (soffitY) expressed as minHeight
    const base = terrain ? terrain.minUnder(b0.baseRing || b0.outer) : 0;
    const b = b0.soffitY != null ? { ...b0, minHeight: Math.max(0, b0.soffitY - base) } : b0;
    const slope = terrain ? terrain.maxUnder(b.outer) - base : 0;
    const og = b.openGround && b.openGround.height > 0 ? b.openGround : null;
    if (ctx.skipBuildings?.has(b.id)) continue; // built by station.js / transit.js (no mass, no collider)
    if (!og) colliders.addPolygon(b.outer, base + (b.minHeight || 0), base + b.height);
    if (b.style && claimed.has(b.style)) continue;
    const st = getStyle(b), st0 = st;
    const elevated = (b.minHeight || 0) > 0.5;
    const y0 = base + (b.minHeight || 0), y1 = base + b.height;
    if (y1 - y0 < 0.5) continue;
    const ySink = elevated ? y0 : base - 1; // walls reach 1 m below base so slopes show no gaps
    const corridor = elevated && st0.windows.type === 'glassband';
    const plinthOn = !elevated && slope > 1.5 && !st.house;
    const plinthC = [0.36, 0.35, 0.33];
    const rec = new Set(); const RS = 3;
    const acc = walls[st.tex] || walls.plain;
    const rgb = lin(st.wall), trgb = lin(st.trim);
    const w = st.windows;
    let flags = st.flags;
    if (st.parapet && !elevated && !plinthOn && !corridor && !og && w.type === 'punched' && b.kind !== 'dormitory') flags |= FLAG.lobby; // lobby glazing under the punched floors
    look.acc = lin(st.accent);
    look.det = [st.bandH, st.pierW, flags, corridor ? -1 : y1 - base]; // top = wall height above base (AO, crown)
    const win = [corridor ? y1 - y0 - 0.65 : w.floorH, winTypeId(w.type), w.winW, w.spacing];
    const raw = clean(b.outer), feats = (!elevated && terrain && FEATURES[b.name]) || [];
    const skin = feats.filter((f) => f.k === 'skin'), hoods = feats.find((f) => f.k === 'hoods');
    const baseF = feats.find((f) => f.k === 'base') || (st.base != null ? { h: 3.4, tex: 'concrete', type: 'ribbon', ww: 1.3, flags: FLAG.joints, wall: st.base } : null);
    let outer = CUT[b.name] ? raw.filter((_, i) => !CUT[b.name].includes(i)) : raw;
    if (outer.length < 3) continue;
    if (signedArea(outer) < 0) outer.reverse();
    const holes = (b.holes || []).map(clean).filter((r) => r.length >= 3).map((r) => (signedArea(r) > 0 ? r.slice().reverse() : r));
    if (og) {
      const L = outer.map((p, i) => { const q = outer[(i + 1) % outer.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]); });
      const f = og.faces;
      if (Array.isArray(f)) f.forEach((i) => rec.add(i));
      else if (f === 'all') L.forEach((_, i) => rec.add(i));
      else { const mx = Math.max(...L); L.forEach((l, i) => { if (l >= mx * 0.85) rec.add(i); }); }
      const lines = outer.map((A, i) => { const B = outer[(i + 1) % outer.length], l = L[i] || 1, dx = (B[0] - A[0]) / l, dz = (B[1] - A[1]) / l, o = rec.has(i) ? RS : 0; return { x: A[0] + dz * o, z: A[1] - dx * o, dx, dz }; });
      const inset = outer.map((A, i) => {
        const a = lines[(i - 1 + outer.length) % outer.length], c = lines[i], den = a.dx * c.dz - a.dz * c.dx;
        if (Math.abs(den) < 1e-4) return [c.x, c.z];
        const t = ((c.x - a.x) * c.dz - (c.z - a.z) * c.dx) / den;
        return [a.x + a.dx * t, a.z + a.dz * t];
      });
      colliders.addPolygon(inset, base, base + og.height);
      colliders.addPolygon(outer, base + og.height, y1);
    }
    const cornerV = st.windows.type === 'fins' ? outer.reduce((m, p) => (p[0] - p[1] < m[0] - m[1] ? p : m), outer[0]) : null; // south-west-most corner
    for (const ring of [outer, ...holes]) {
      let uRun = 0;
      for (let i = 0; i < ring.length; i++) {
        const A = ring[i], B = ring[(i + 1) % ring.length];
        const dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        const nx = -dz / len, nz = dx / len;
        // fit a whole number of bays to each wall so no window is cut at a corner (short curve segments stay continuous)
        const sp0 = w.spacing, snap = !corridor && len >= sp0 * 0.9 + st.pierW;
        const spE = snap ? (len - st.pierW) / Math.max(1, Math.round((len - st.pierW) / sp0)) : sp0;
        const u = snap ? spE * 37 * (i % 23) : uRun;
        const sk = ring === outer && skin.find((f) => (f.edges ? f.edges.includes(raw.indexOf(A)) : len > 2 && len <= f.maxLen));
        if (hoods && snap && ring === outer) { // wedge-shaped window hoods
          const nb = Math.round((len - st.pierW) / spE), ex = dx / len, ez = dz / len, c = lin(hoods.wall), shade = c.map((v) => v * 0.55), half = w.winW / 2 + 0.14;
          const gm = Math.min(terrain.heightAt(A[0] + nx, A[1] + nz), terrain.heightAt(B[0] + nx, B[1] + nz));
          for (let k = 0; k < nb; k++) for (let fy = base + 0.8 * w.floorH; fy < y1 - 0.2; fy += w.floorH) {
            if (fy < gm + 1.6) continue;
            const m = k * spE + (st.pierW + spE) / 2, at = (t, o) => [A[0] + ex * t + nx * o, A[1] + ez * t + nz * o];
            const a = at(m - half, 0), bb = at(m + half, 0), a2 = at(m - half, 0.7), b2 = at(m + half, 0.7);
            const tri = (p, q, r, col2) => { for (const v of [p, q, r]) { trim.p.push(...v); trim.n.push(nx * 0.6, 0.8, nz * 0.6); trim.uv.push(0, 0); trim.c.push(...col2); } };
            const ya = fy + 0.02, yt = fy + 0.62;
            tri([a[0], yt, a[1]], [a2[0], ya, a2[1]], [b2[0], ya, b2[1]], c); tri([a[0], yt, a[1]], [b2[0], ya, b2[1]], [bb[0], yt, bb[1]], c);
            flat([a, bb, b2, a2], ya, -1, shade);
            tri([a[0], yt, a[1]], [a[0], ya, a[1]], [a2[0], ya, a2[1]], shade); tri([bb[0], yt, bb[1]], [b2[0], ya, b2[1]], [bb[0], ya, bb[1]], shade);
          }
        }
        win[3] = spE;
        if (og && ring === outer && rec.has(i)) {
          const yt = base + og.height, A2 = [A[0] - nx * RS, A[1] - nz * RS], B2 = [B[0] - nx * RS, B[1] - nz * RS];
          quad(acc, A2, B2, ySink, yt, u, u + len, nx, nz, rgb, win, base);
          quad(acc, A, A2, ySink, yt, 0, RS, dx / len, dz / len, rgb, win, base);
          quad(acc, B2, B, ySink, yt, 0, RS, -dx / len, -dz / len, rgb, win, base);
          quad(acc, A, B, yt, y1, u, u + len, nx, nz, rgb, win, base);
          const sc = [0.2, 0.2, 0.2];
          for (const q of [A, B, B2, A, B2, A2]) { trim.p.push(q[0], yt, q[1]); trim.n.push(0, -1, 0); trim.uv.push(0, 0); trim.c.push(sc[0], sc[1], sc[2]); }
          const nc = Math.max(1, Math.round(len / 6)), cc = [0.55, 0.54, 0.52];
          for (let k = 0; k < nc; k++) {
            const t = (k + 0.5) / nc, cx = A[0] + dx * t - nx * 0.3, cz = A[1] + dz * t - nz * 0.3, h = 0.3, ex = dx / len, ez = dz / len;
            const P = [[cx - ex * h - nx * h, cz - ez * h - nz * h], [cx + ex * h - nx * h, cz + ez * h - nz * h], [cx + ex * h + nx * h, cz + ez * h + nz * h], [cx - ex * h + nx * h, cz - ez * h + nz * h]];
            P.reverse(); for (let m = 0; m < 4; m++) { const a = P[m], c = P[(m + 1) % 4], mx = (a[0] + c[0]) / 2 - cx, mz = (a[1] + c[1]) / 2 - cz, l = Math.hypot(mx, mz); quad(trim, a, c, ySink, yt, 0, 0.6, mx / l, mz / l, cc); }
            colliders.addCircle(cx, cz, 0.42, base, yt);
          }
        } else if (corridor) {
          const dc = [0.725, 0.71, 0.667];
          quad(trim, A, B, y0, y0 + 0.35, 0, len, nx, nz, dc);   // concrete deck edge
          quad(acc, A, B, y0 + 0.35, y1 - 0.3, u, u + len, nx, nz, rgb, win, y0 + 0.35); // glazed side
          quad(trim, A, B, y1 - 0.3, y1, 0, len, nx, nz, dc);
        } else if (plinthOn) {
          const gm = Math.max(terrain.heightAt((A[0] + B[0]) / 2, (A[1] + B[1]) / 2), terrain.heightAt(A[0], A[1]), terrain.heightAt(B[0], B[1]));
          const top = Math.min(y1 - 1, base + Math.min(3, Math.max(0.9, gm - base + 0.5)));
          quad(trim, A, B, ySink, top, 0, len, nx, nz, plinthC);
          quad(acc, A, B, top, y1, u, u + len, nx, nz, rgb, win, base);
        } else if (cornerV && ring === outer && (A === cornerV || B === cornerV)) { // full-height glass corner strip, no fins
          const cut = Math.min(3, len / 2), win2 = [win[0], 5, win[2], win[3]];
          const f = A === cornerV ? cut / len : 1 - cut / len, M = [A[0] + dx * f, A[1] + dz * f], um = u + len * f;
          if (A === cornerV) { quad(acc, A, M, ySink, y1, u, um, nx, nz, rgb, win2, base); quad(acc, M, B, ySink, y1, um, u + len, nx, nz, rgb, win, base); }
          else { quad(acc, A, M, ySink, y1, u, um, nx, nz, rgb, win, base); quad(acc, M, B, ySink, y1, um, u + len, nx, nz, rgb, win2, base); }
        } else if (sk) { // a re-clad stretch of the footprint (curved glass bays and the like)
          const top = y1 + (sk.raise || 0);
          panel(A, B, ySink, top, { ...sk, fh: w.floorH }, base);
          if (sk.raise) flat([A, B, [B[0] - nx * 1.2, B[1] - nz * 1.2], [A[0] - nx * 1.2, A[1] - nz * 1.2]], top, 1, lin(0x8a9096));
          if (sk.canopy) { const gy = terrain.heightAt(A[0] + nx, A[1] + nz); solid([A, B, [B[0] + nx * sk.canopy, B[1] + nz * sk.canopy], [A[0] + nx * sk.canopy, A[1] + nz * sk.canopy]], gy + 3.2, gy + 3.55, OFFWHITE); }
        } else if (cornerV && ring === outer && (A === cornerV || B === cornerV)) { // full-height glass corner strip, no fins
          const cut = Math.min(3, len / 2), win2 = [win[0], 5, win[2], win[3]];
          const f = A === cornerV ? cut / len : 1 - cut / len, M = [A[0] + dx * f, A[1] + dz * f], um = u + len * f;
          if (A === cornerV) { quad(acc, A, M, ySink, y1, u, um, nx, nz, rgb, win2, base); quad(acc, M, B, ySink, y1, um, u + len, nx, nz, rgb, win, base); }
          else { quad(acc, A, M, ySink, y1, u, um, nx, nz, rgb, win, base); quad(acc, M, B, ySink, y1, um, u + len, nx, nz, rgb, win2, base); }
        } else if (sk) { // a re-clad stretch of the footprint (curved glass bays and the like)
          const top = y1 + (sk.raise || 0);
          panel(A, B, ySink, top, { ...sk, fh: w.floorH }, base);
          if (sk.raise) flat([A, B, [B[0] - nx * 1.2, B[1] - nz * 1.2], [A[0] - nx * 1.2, A[1] - nz * 1.2]], top, 1, lin(0x8a9096));
          if (sk.canopy) { const gy = terrain.heightAt(A[0] + nx, A[1] + nz); solid([A, B, [B[0] + nx * sk.canopy, B[1] + nz * sk.canopy], [A[0] + nx * sk.canopy, A[1] + nz * sk.canopy]], gy + 3.2, gy + 3.55, OFFWHITE); }
        } else if (baseF && ring === outer && y1 - base > 6) { // different ground storey (stone, or dark glazing)
          const gm = Math.max(terrain.heightAt(A[0], A[1]), terrain.heightAt(B[0], B[1])), yt = Math.min(y1 - 3, Math.max(base, gm) + baseF.h);
          panel(A, B, ySink, yt, { ...baseF, fh: yt - base }, base);
          quad(acc, A, B, yt, y1, u, u + len, nx, nz, rgb, win, base);
        } else quad(acc, A, B, ySink, y1, u, u + len, nx, nz, rgb, win, base);
        if (st.parapet) {
          const o = 0.2, oi = -0.15, yt = y1 + 0.7;
          const A2 = [A[0] + nx * o, A[1] + nz * o], B2 = [B[0] + nx * o, B[1] + nz * o];
          const A3 = [A[0] + nx * oi, A[1] + nz * oi], B3 = [B[0] + nx * oi, B[1] + nz * oi];
          quad(trim, A2, B2, y1 + 0.05, yt, 0, len, nx, nz, trgb);
          quad(trim, B3, A3, y1 + 0.05, yt, 0, len, -nx, -nz, trgb);
          // metal coping: a proud lip with its own shadow line
          const cop = st.tex === 'brick' ? [0.09, 0.095, 0.1] : [0.55, 0.54, 0.5];
          const A4 = [A[0] + nx * 0.32, A[1] + nz * 0.32], B4 = [B[0] + nx * 0.32, B[1] + nz * 0.32];
          quad(trim, A4, B4, yt - 0.16, yt + 0.06, 0, len, nx, nz, cop);
          flat([A4, B4, B3, A3], yt + 0.06, 1, cop);
          flat([A4, B4, B2, A2], yt - 0.16, -1, cop);
        }
        if (st.eave && len > 3) { // deep flat roof overhang (Azrieli)
          const ex = dx / len * 1.4, ez = dz / len * 1.4, dark = [0.045, 0.048, 0.055];
          const C = [A[0] + nx * 1.4 - ex, A[1] + nz * 1.4 - ez], D = [B[0] + nx * 1.4 + ex, B[1] + nz * 1.4 + ez];
          quad(trim, C, D, y1 + 0.55, y1 + 1.0, 0, len, nx, nz, dark);
          flat([A, B, D, C], y1 + 1.0, 1, dark);
          flat([A, B, D, C], y1 + 0.55, -1, [0.2, 0.17, 0.12]);
        }
        uRun += len;
      }
    }
    if (corridor) { // two slim columns under the deck along the principal axis
      let cx = 0, cz = 0; outer.forEach((p) => { cx += p[0]; cz += p[1]; }); cx /= outer.length; cz /= outer.length;
      let sxx = 0, szz = 0, sxz = 0; outer.forEach((p) => { const a = p[0] - cx, c = p[1] - cz; sxx += a * a; szz += c * c; sxz += a * c; });
      const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz), ax = Math.cos(ang), az = Math.sin(ang);
      let ext = 0; outer.forEach((p) => { ext = Math.max(ext, Math.abs((p[0] - cx) * ax + (p[1] - cz) * az)); });
      for (const sgn of [-1, 1]) {
        const px = cx + ax * ext * 0.45 * sgn, pz = cz + az * ext * 0.45 * sgn, gb = terrain.heightAt(px, pz) - 1, h = 0.28;
        const P = [[px + h, pz + h], [px + h, pz - h], [px - h, pz - h], [px - h, pz + h]];
        for (let m = 0; m < 4; m++) { const a = P[m], c = P[(m + 1) % 4], mx = (a[0] + c[0]) / 2 - px, mz = (a[1] + c[1]) / 2 - pz, l = Math.hypot(mx, mz); quad(trim, a, c, gb, y0, 0, 0.56, mx / l, mz / l, [0.725, 0.71, 0.667]); }
        colliders.addCircle(px, pz, 0.35, gb, y0);
      }
    }
    if (/ice house/i.test(b.name || '')) { // red entrance on the longest wall
      let bi = 0, bl = 0; outer.forEach((p, i) => { const q = outer[(i + 1) % outer.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > bl) { bl = l; bi = i; } });
      const A = outer[bi], B = outer[(bi + 1) % outer.length], dx = B[0] - A[0], dz = B[1] - A[1], nx = -dz / bl, nz = dx / bl, ex = dx / bl, ez = dz / bl;
      const mx = (A[0] + B[0]) / 2, mz = (A[1] + B[1]) / 2, gy = terrain.heightAt(mx, mz);
      const pt = (t, o) => [mx + ex * t + nx * o, mz + ez * t + nz * o];
      quad(trim, pt(-4, 0.06), pt(4, 0.06), gy, gy + 4.2, 0, 8, nx, nz, [0.72, 0.12, 0.14]);
      quad(trim, pt(-1.6, 0.1), pt(1.6, 0.1), gy, gy + 2.6, 0, 3.2, nx, nz, [0.12, 0.16, 0.2]);
    }
    if (st.windows.type === 'fins') { // projecting entrance canopy over the middle of the longest wall
      let bi = 0, bl = 0; outer.forEach((p, i) => { const q = outer[(i + 1) % outer.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > bl) { bl = l; bi = i; } });
      const A = outer[bi], B = outer[(bi + 1) % outer.length], ex = (B[0] - A[0]) / bl, ez = (B[1] - A[1]) / bl, nx = -ez, nz = ex;
      const half = Math.min(9, bl * 0.25), cy = base + 4.6, pr = 2.6, cc = [0.22, 0.23, 0.25], mx = (A[0] + B[0]) / 2, mz = (A[1] + B[1]) / 2;
      const P = (t, o) => [mx + ex * t + nx * o, mz + ez * t + nz * o];
      const c0 = P(-half, 0), c1 = P(half, 0), c2 = P(half, pr), c3 = P(-half, pr);
      quad(trim, c3, c2, cy, cy + 0.35, 0, 2 * half, nx, nz, cc);
      quad(trim, c1, c2, cy, cy + 0.35, 0, pr, ex, ez, cc);
      quad(trim, c3, c0, cy, cy + 0.35, 0, pr, -ex, -ez, cc);
      for (const [y, nyv] of [[cy + 0.35, 1], [cy, -1]]) for (const q of [c0, c1, c2, c0, c2, c3]) { trim.p.push(q[0], y, q[1]); trim.n.push(0, nyv, 0); trim.uv.push(0, 0); trim.c.push(cc[0], cc[1], cc[2]); }
    }
    // entrances: OSM entrance points on this building's wall; a named campus building with none gets a door facing the nearest path
    if (st.parapet && !elevated && !corridor && !og && terrain && w.type !== 'deck') {
      const doors = [], n = outer.length;
      const mk = (A, B, t) => { const dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz); return { px: A[0] + dx * t / len, pz: A[1] + dz * t / len, ex: dx / len, ez: dz / len }; };
      const blocked = (h) => data.buildings.some((o) => o !== b0 && pip(h.px - h.ez * 1.5, h.pz + h.ex * 1.5, o.outer));
      const addDoor = (h, osm) => { if (h && !doors.some((q) => Math.hypot(q.px - h.px, q.pz - h.pz) < 7) && !blocked(h)) doors.push({ ...h, osm }); };
      for (const e of data.points?.entrance || []) {
        let hit = null;
        // OSM entrance nodes mostly sit on a footprint corner: put the door on the longer adjoining wall, a few metres in from that corner
        const vi = outer.findIndex((p) => Math.hypot(p[0] - e[0], p[1] - e[1]) < 1.0);
        if (vi >= 0) {
          const C = outer[vi], Nx = outer[(vi + 1) % n], Pv = outer[(vi - 1 + n) % n];
          const lN = Math.hypot(Nx[0] - C[0], Nx[1] - C[1]), lP = Math.hypot(Pv[0] - C[0], Pv[1] - C[1]);
          if (Math.max(lN, lP) >= 6) hit = lN >= lP ? mk(C, Nx, Math.min(4.5, lN / 2)) : mk(Pv, C, lP - Math.min(4.5, lP / 2));
        } else {
          for (let i = 0; i < n && !hit; i++) {
            const A = outer[i], B = outer[(i + 1) % n], dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz);
            if (len < 6) continue;
            const t = ((e[0] - A[0]) * dx + (e[1] - A[1]) * dz) / len;
            if (t < 2.4 || t > len - 2.4) continue;
            if (Math.hypot(e[0] - (A[0] + dx * t / len), e[1] - (A[1] + dz * t / len)) < 2.5) hit = mk(A, B, t);
          }
        }
        addDoor(hit, true);
      }
      if (!doors.length && b.name) {
        let best = null, bd = 1e9;
        for (let i = 0; i < n; i++) {
          const A = outer[i], B = outer[(i + 1) % n], len = Math.hypot(B[0] - A[0], B[1] - A[1]);
          if (len < 7) continue;
          const h = mk(A, B, len / 2);
          if (blocked(h)) continue;
          const mx = h.px - h.ez * 4, mz = h.pz + h.ex * 4;
          let d = 1e18; for (const q of roadPts) { const u = q[0] - mx, w = q[1] - mz, e = u * u + w * w; if (e < d) d = e; } d = Math.sqrt(d);
          d -= Math.min(len, 40) * 0.1; // prefer the long front
          if (d < bd) { bd = d; best = h; }
        }
        addDoor(best);
      }
      let placed = 0;
      for (const { px, pz, ex, ez, osm } of doors) {
        const nx = -ez, nz = ex, gy = terrain.heightAt(px + nx * 0.5, pz + nz * 0.5);
        if (gy > y1 - 3.4 || gy < base - 0.8) continue;
        const P = (t, o) => [px + ex * t + nx * o, pz + ez * t + nz * o];
        const box = (t0, t1, o0, o1, ya, yb, c) => { prism([P(t0, o0), P(t1, o0), P(t1, o1), P(t0, o1)], ya, yb, c); flat([P(t0, o0), P(t1, o0), P(t1, o1), P(t0, o1)], ya, -1, c); };
        const fr = { nx, nz, ex, ez, len: 8, at: (s, o = 0) => [px + ex * s + nx * o, pz + ez * s + nz * o] };
        const clear = !roadPts.some((q) => (q[0] - (px + nx * 2.2)) ** 2 + (q[1] - (pz + nz * 2.2)) ** 2 < 4.84);
        const lobby = osm && clear && y1 - gy > 4.2;
        if (b.name && !placed) sign(fr, 0, gy + (lobby ? 3.95 : 3.75), lobby ? 2.62 : 2.14, b.name);
        if (lobby) { vestibule(fr, 0, 5.2, 1.8, gy); placed++; continue; }
        const wd = 3.2, frame = [0.33, 0.33, 0.32], keep = look.det;
        look.det = [0, 0, FLAG.whiteFrame, -1];
        quad(walls.panel, P(-wd / 2, 0.09), P(wd / 2, 0.09), gy, gy + 2.55, 0, wd, nx, nz, rgb, [4, winTypeId('door'), wd, 4], gy);
        look.det = keep;
        box(-wd / 2 - 0.35, -wd / 2, 0.0, 0.26, gy - 0.3, gy + 2.55, frame);                 // jambs
        box(wd / 2, wd / 2 + 0.35, 0.0, 0.26, gy - 0.3, gy + 2.55, frame);
        box(-wd / 2 - 0.35, wd / 2 + 0.35, 0.0, 0.26, gy + 2.55, gy + 2.95, frame);          // head
        box(-wd / 2 - 0.9, wd / 2 + 0.9, 0.0, 2.1, gy + 3.05, gy + 3.25, [0.09, 0.095, 0.11]); // canopy
        for (const t of [-0.22, 0.22]) box(t - 0.02, t + 0.02, 0.1, 0.17, gy + 0.85, gy + 1.45, [0.6, 0.6, 0.6]); // pull handles
        box(-wd / 2 - 0.3, wd / 2 + 0.3, 0.0, 0.7, gy - 0.4, gy + 0.04, [0.35, 0.34, 0.32]); // threshold slab
        placed++;
      }
      if (placed) { doorCount += placed; doorBuildings++; }
    }
    addFeatures(feats, raw, b, base, y1);
    // rooftop plant on big campus roofs: air handlers with louvres and fans, stacks, a penthouse on the largest
    if (st.parapet && !st.house && !st.eave) {
      const xs = outer.map((p) => p[0]), zs = outer.map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      const area = Math.abs(signedArea(outer));
      const cnt = area > 1500 ? 6 : area > 400 ? 3 : area > 150 ? 1 : 0;
      let seed = Math.abs(Math.floor(outer[0][0] * 7 + outer[0][1] * 13)) + 1, placed = 0;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const inside = (x, z, r) => [[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r]].every(([px, pz]) => pip(px, pz, outer) && !holes.some((hh) => pip(px, pz, hh)));
      const used = [], yb = y1 + 0.03;
      for (let t = 0; t < 60 && placed < cnt; t++) {
        const bx = x0 + rnd() * (x1 - x0), bz = z0 + rnd() * (z1 - z0), pent = placed === 0 && area > 900;
        const rx = pent ? 3.5 + rnd() * 2.5 : 1.0 + rnd() * 1.4, rz = pent ? 3 : 0.8 + rnd(), hh = pent ? 3.2 : 1.0 + rnd() * 1.1;
        const r = Math.max(rx, rz);
        if (!inside(bx, bz, r + 1.5) || used.some((q) => Math.hypot(q[0] - bx, q[1] - bz) < q[2] + r + 1)) continue;
        used.push([bx, bz, r]); placed++;
        const box = [[bx - rx, bz - rz], [bx + rx, bz - rz], [bx + rx, bz + rz], [bx - rx, bz + rz]];
        prism(box, yb, yb + hh, pent ? [0.27, 0.28, 0.29] : [0.4, 0.41, 0.42], [0.22, 0.23, 0.24]);
        for (let k = 1; k <= 3; k++) { // louvre slats on the two long faces
          const y = yb + hh * (0.2 + 0.18 * k);
          quad(trim, [bx - rx * 0.85, bz - rz - 0.02], [bx + rx * 0.85, bz - rz - 0.02], y, y + hh * 0.07, 0, 1, 0, -1, [0.08, 0.085, 0.09]);
          quad(trim, [bx + rx * 0.85, bz + rz + 0.02], [bx - rx * 0.85, bz + rz + 0.02], y, y + hh * 0.07, 0, 1, 0, 1, [0.08, 0.085, 0.09]);
        }
        const fr = Math.min(rx, rz) * 0.55, ring = (cx, cz, rr, m) => Array.from({ length: m }, (_, k) => [cx + rr * Math.cos(k * 2 * Math.PI / m), cz + rr * Math.sin(k * 2 * Math.PI / m)]);
        if (!pent) prism(ring(bx, bz, fr, 8), yb + hh, yb + hh + 0.22, [0.3, 0.31, 0.32], [0.04, 0.04, 0.045]);
        else for (const o of [-1, 1]) prism(ring(bx + o * rx * 0.5, bz, 0.28, 6), yb + hh, yb + hh + 1.6, [0.5, 0.5, 0.5], [0.05, 0.05, 0.05]);
      }
    }
    // small houses: hipped roof over the footprint's oriented bounding box (only when the footprint is close to a rectangle)
    if (st.house && !elevated && !holes.length) {
      let cx = 0, cz = 0; outer.forEach((p) => { cx += p[0]; cz += p[1]; }); cx /= outer.length; cz /= outer.length;
      let sxx = 0, szz = 0, sxz = 0; outer.forEach((p) => { const a = p[0] - cx, c = p[1] - cz; sxx += a * a; szz += c * c; sxz += a * c; });
      const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz), ax = Math.cos(ang), az = Math.sin(ang);
      let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
      outer.forEach((p) => { const a = (p[0] - cx) * ax + (p[1] - cz) * az, c = -(p[0] - cx) * az + (p[1] - cz) * ax; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, c); b1 = Math.max(b1, c); });
      const L = a1 - a0, W = b1 - b0;
      if (L > 3 && W > 3 && L * W < 400 && Math.abs(signedArea(outer)) > 0.85 * L * W) {
        const ov = 0.3, la = a0 - ov, lb = a1 + ov, wa = b0 - ov, wb = b1 + ov;
        const long = (lb - la) >= (wb - wa);
        const half = Math.min(lb - la, wb - wa) / 2, rise = Math.min(3.2, half * 0.55);
        const ra = long ? la + half : (la + lb) / 2, rb = long ? lb - half : (la + lb) / 2, rc = long ? (wa + wb) / 2 : wa + half, rd = long ? (wa + wb) / 2 : wb - half;
        // ridge from (ra,rc) to (rb,rd) in (a,c) space; eave corners at (la,wa),(lb,wa),(lb,wb),(la,wb)
        const W3 = (a, c, y) => [cx + a * ax - c * az, y, cz + a * az + c * ax];
        const yE = y1 + 0.03, yR = y1 + 0.03 + rise;
        const E = [W3(la, wa, yE), W3(lb, wa, yE), W3(lb, wb, yE), W3(la, wb, yE)];
        const R0 = W3(ra, rc, yR), R1 = W3(rb, rd, yR);
        const tris = long ? [[E[0], E[1], R1, R0], [E[1], E[2], R1], [E[2], E[3], R0, R1], [E[3], E[0], R0]] : [[E[0], E[1], R0], [E[1], E[2], R1, R0], [E[2], E[3], R1], [E[3], E[0], R0, R1]];
        col.setHex(st.roof);
        const hp = [], hn = [], hc = [];
        const emit = (A, B, C) => {
          let ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
          let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1;
          if (ny < 0) { [B, C] = [C, B]; nx = -nx; ny = -ny; nz = -nz; }
          const k = 0.9 + 0.2 * Math.max(0, Math.min(1, nx / l * 0.5 + 0.5)); // slight per-slope tone so the hip reads even in flat light
          for (const q of [A, B, C]) { hp.push(q[0], q[1], q[2]); hn.push(nx / l, ny / l, nz / l); hc.push(col.r * k, col.g * k, col.b * k); }
        };
        for (const f of tris) { if (f.length === 3) emit(f[0], f[1], f[2]); else { emit(f[0], f[1], f[2]); emit(f[0], f[2], f[3]); } }
        const hg = new THREE.BufferGeometry();
        hg.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3));
        hg.setAttribute('normal', new THREE.Float32BufferAttribute(hn, 3));
        hg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(hp.length / 3 * 2), 2));
        hg.setAttribute('color', new THREE.Float32BufferAttribute(hc, 3));
        roofGeos.h.push(hg);
        continue;
      }
    }
    // roof
    const shape = new THREE.Shape(outer.map(([x, z]) => new THREE.Vector2(x, -z)));
    for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
    const rg = new THREE.ShapeGeometry(shape).toNonIndexed();
    rg.rotateX(-Math.PI / 2);
    if (elevated) { // underside so a raised walkway reads from below
      const ug = rg.clone(), pa = ug.attributes.position.array, na = ug.attributes.normal.array;
      for (let i = 0; i < pa.length; i += 9) for (let k = 0; k < 3; k++) { const t = pa[i + 3 + k]; pa[i + 3 + k] = pa[i + 6 + k]; pa[i + 6 + k] = t; }
      for (let i = 1; i < na.length; i += 3) na[i] = -Math.abs(na[i] || 1);
      ug.translate(0, y0 - 0.03, 0);
      col.setHex(PALETTE.concreteDark);
      const uc = new Float32Array(pa.length);
      for (let i = 0; i < uc.length; i += 3) { uc[i] = col.r * 0.8; uc[i + 1] = col.g * 0.8; uc[i + 2] = col.b * 0.8; }
      ug.setAttribute('color', new THREE.BufferAttribute(uc, 3));
      roofGeos.c.push(ug);
    }
    rg.translate(0, y1 + 0.03, 0);
    col.setHex(st.roof);
    const cnt = rg.attributes.position.count, cs = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) { cs[i * 3] = col.r; cs[i * 3 + 1] = col.g; cs[i * 3 + 2] = col.b; }
    rg.setAttribute('color', new THREE.BufferAttribute(cs, 3));
    (st.house ? roofGeos.h : roofGeos.c).push(rg);
  }

  const plain = makePlainMaterial();
  const trimMat = makePlainMaterial({ doubleSide: true });
  function add(geo, mat, shadow, name) {
    if (!geo.attributes.position.count) return;
    const m = new THREE.Mesh(geo, mat);
    m.name = name; m.castShadow = shadow; m.receiveShadow = shadow;
    m.matrixAutoUpdate = false; m.updateMatrix();
    scene.add(m);
  }
  const _q = new URLSearchParams(location.search);
  if (_q.has('nobld')) return;
  for (const tex of Object.keys(walls)) { // houses ('plain') cast no shadows
    if (!walls[tex].p.length) continue;
    add(walls[tex].geo(THREE), makeFacadeMaterial({}, { perVertex: true, tex, quality: ctx.quality }), tex !== 'plain', 'bld-wall-' + tex);
  }
  if (signs.length) { // name signs: white sans-serif on red, one canvas atlas, one mesh
    const RH = 48, CW = 512, rows = Math.ceil(signs.length / 2), cv = document.createElement('canvas');
    cv.width = CW * 2; cv.height = 2 ** Math.ceil(Math.log2(rows * RH));
    const g = cv.getContext('2d'), pos = [], uv = [], nor = [];
    signs.forEach((sg, i) => {
      const cx = (i % 2) * CW, cy = Math.floor(i / 2) * RH, text = sg.text.replace(/\s*\(.*?\)/, '').replace('Advanced Research and Innovation in Smart Environments', 'ARISE');
      g.fillStyle = sg.plain ? '#8a8983' : '#b5202a'; g.fillRect(cx, cy, CW, RH);
      g.fillStyle = sg.plain ? '#17181a' : '#ffffff'; g.font = '600 30px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const tw = Math.min(CW - 24, g.measureText(text).width);
      g.fillText(text, cx + CW / 2, cy + RH / 2 + 1, CW - 24);
      const px = tw + 24, hw = px / RH * 0.3, { fr } = sg, rev = (-fr.ez * fr.nx + fr.ex * fr.nz) < 0;
      const a = fr.at(sg.s + (rev ? hw : -hw), sg.o), b = fr.at(sg.s + (rev ? -hw : hw), sg.o);
      const u0 = (cx + (CW - px) / 2) / cv.width, u1 = (cx + (CW + px) / 2) / cv.width, v0 = 1 - (cy + RH) / cv.height, v1 = 1 - cy / cv.height;
      const q = [[a[0], sg.y - 0.3, a[1], u0, v0], [b[0], sg.y - 0.3, b[1], u1, v0], [b[0], sg.y + 0.3, b[1], u1, v1], [a[0], sg.y + 0.3, a[1], u0, v1]];
      for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(q[k][0], q[k][1], q[k][2]); uv.push(q[k][3], q[k][4]); nor.push(fr.nx, 0, fr.nz); }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = ctx.quality?.aniso || 4;
    add(geo, new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.12 }), false, 'bld-signs');
  }
  console.info(`buildings.js: ${doorCount} doors on ${doorBuildings} buildings`);
  if (!new URLSearchParams(location.search).has('notrim')) add(trim.geo(THREE), trimMat, true, 'bld-trim');
  if (roofGeos.c.length) add(mergeGeometries(roofGeos.c), plain, true, 'bld-roof');
  if (roofGeos.h.length) add(mergeGeometries(roofGeos.h), plain, false, 'bld-roofhouse');
}
