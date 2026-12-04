// A11: outdoor structures — stairs, outdoor underpasses (cut + deck), bridges (road/foot/rail truss),
// rail tunnel portals, fences / walls / retaining walls / kerbs. Data driven from data/campus.json.
// prepare(): carves underpass cuts into the terrain. build(): merged geometry (a few materials), floors, colliders.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const COLORS = { conc: '#bdbab2', concDark: '#a39f97', metal: '#2e3135', wood: '#8b6b46', asphalt: '#3d3f43', ballast: '#8a857d', steel: '#454c55', path: '#b2afa8', tread: '#d6d3ca', soffit: '#4b4c50', wallDark: '#b9b5aa', stone: '#8e8a82', limestone: '#c9c2b0', brick: '#9a5a45' };
const CAR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'living_street']);
const plans = [];

// ---------------------------------------------------------------- small geometry helpers
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function dens(pts, step) {
  const out = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const L = dist(pts[i], pts[i + 1]); if (L < 1e-3) continue;
    const n = Math.max(1, Math.ceil(L / step));
    for (let k = 1; k <= n; k++) { const t = k / n; out.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t]); }
  }
  return out;
}
function cum(pts) { const s = [0]; for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + dist(pts[i - 1], pts[i])); return s; }
function normals(pts) { // left normal per vertex (averaged tangent)
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
    return [-dz / L, dx / L];
  });
}
function offsetLine(pts, d) { const n = normals(pts); return pts.map((p, i) => [p[0] + n[i][0] * d, p[1] + n[i][1] * d]); }
function segInter(p, q, r, s) {
  const d1x = q[0] - p[0], d1z = q[1] - p[1], d2x = s[0] - r[0], d2z = s[1] - r[1];
  const den = d1x * d2z - d1z * d2x; if (Math.abs(den) < 1e-9) return null;
  const rx = r[0] - p[0], rz = r[1] - p[1];
  const t = (rx * d2z - rz * d2x) / den, u = (rx * d1z - rz * d1x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
}
function inRing(x, z, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [x1, z1] = r[i], [x2, z2] = r[j];
    if ((z1 > z) !== (z2 > z) && x < (x2 - x1) * (z - z1) / (z2 - z1) + x1) c = !c;
  }
  return c;
}

// ---------------------------------------------------------------- geometry buckets
const buckets = {};
function put(key, g) {
  if (g.index) g = g.toNonIndexed();
  g.deleteAttribute('uv');
  g.clearGroups();
  (buckets[key] ||= []).push(g);
}
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _x = new THREE.Vector3(1, 0, 0);
function bar(key, x0, y0, z0, x1, y1, z1, t) {
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, L = Math.hypot(dx, dy, dz); if (L < 1e-3) return;
  const g = new THREE.BoxGeometry(L, t, t);
  g.applyQuaternion(_q.setFromUnitVectors(_x, _v.set(dx / L, dy / L, dz / L)));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  put(key, g);
}
function box(key, cx, cy, cz, sx, sy, sz, yaw = 0) {
  const g = new THREE.BoxGeometry(sx, sy, sz); g.rotateY(yaw); g.translate(cx, cy, cz); put(key, g);
}
// Extrude a (u, y) profile across `depth` (centred on side offset zc), placed at (x0,z0) heading phi.
function prof(key, profile, depth, zc, x0, z0, phi) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(profile.map(([u, y]) => new THREE.Vector2(u, y))), { depth, bevelEnabled: false });
  g.translate(0, 0, zc - depth / 2); g.rotateY(phi); g.translate(x0, 0, z0); put(key, g);
}
// sloped slab from (x0,z0,top y0) to (x1,z1,top y1), width w, thickness th
function slab(key, x0, z0, x1, z1, y0, y1, w, th, zc = 0) {
  const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz); if (L < 1e-3) return;
  prof(key, [[0, y0 - th], [L, y1 - th], [L, y1], [0, y0]], w, zc, x0, z0, -Math.atan2(dz, dx));
}
// Vertical wall strip along a polyline: per-vertex bottom/top, half thickness t.
function strip(key, pts, yb, yt, t) {
  if (pts.length < 2) return;
  const n = normals(pts), pos = [];
  const L = (i) => [pts[i][0] + n[i][0] * t, pts[i][1] + n[i][1] * t], R = (i) => [pts[i][0] - n[i][0] * t, pts[i][1] - n[i][1] * t];
  const q = (a, b, c, d) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  const P = (p, y) => [p[0], y, p[1]];
  for (let i = 0; i < pts.length - 1; i++) {
    const j = i + 1;
    q(P(L(i), yb[i]), P(L(j), yb[j]), P(L(j), yt[j]), P(L(i), yt[i]));
    q(P(R(j), yb[j]), P(R(i), yb[i]), P(R(i), yt[i]), P(R(j), yt[j]));
    q(P(L(i), yt[i]), P(L(j), yt[j]), P(R(j), yt[j]), P(R(i), yt[i]));
  }
  const e = pts.length - 1;
  q(P(R(0), yb[0]), P(L(0), yb[0]), P(L(0), yt[0]), P(R(0), yt[0]));
  q(P(L(e), yb[e]), P(R(e), yb[e]), P(R(e), yt[e]), P(L(e), yt[e]));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  put(key, g);
}
function polyColliders(colliders, pts, yb, yt, t) {
  const n = normals(pts);
  for (let i = 0; i < pts.length - 1; i++) {
    const j = i + 1, mx = Math.min(yb[i], yb[j]), Mx = Math.max(yt[i], yt[j]);
    if (Mx - mx < 0.3) continue;
    colliders.addPolygon([
      [pts[i][0] + n[i][0] * t, pts[i][1] + n[i][1] * t], [pts[j][0] + n[j][0] * t, pts[j][1] + n[j][1] * t],
      [pts[j][0] - n[j][0] * t, pts[j][1] - n[j][1] * t], [pts[i][0] - n[i][0] * t, pts[i][1] - n[i][1] * t]], mx, Mx);
  }
}
function railing(key, ptsL, ys) { // top bar + sparse posts (boxes only)
  for (let i = 0; i < ptsL.length - 1; i++) bar(key, ptsL[i][0], ys[i] + 1.0, ptsL[i][1], ptsL[i + 1][0], ys[i + 1] + 1.0, ptsL[i + 1][1], 0.07);
  for (let i = 0; i < ptsL.length; i += 2) bar(key, ptsL[i][0], ys[i], ptsL[i][1], ptsL[i][0], ys[i] + 1.0, ptsL[i][1], 0.07);
}

// ---------------------------------------------------------------- prepare: underpass cuts
let feats = [];
const skipped = [];
export async function prepare(ctx) {
  plans.length = 0; feats = []; skipped.length = 0;
  try { planUnderpasses(ctx); } catch (e) { console.warn('structures prepare', e); }
  try {
    const res = await fetch('data/features.json');
    if (res.ok) feats = (await res.json()).features || [];
  } catch (e) { /* features.json optional */ }
  try { prepareFeatures(ctx); } catch (e) { console.warn('structures features prepare', e); }
  ctx.structures = { plans, feats, skipped }; // debug / other modules
}

function polyArea(r) { let a = 0; for (let i = 0; i < r.length; i++) { const j = (i + 1) % r.length; a += r[i][0] * r[j][1] - r[j][0] * r[i][1]; } return a / 2; }
// Reject features that fight existing geometry.
function conflict(ctx, f) {
  const { data } = ctx, ring = f.kind === 'sunken_court' || f.kind === 'raised_plaza';
  const base = ring ? [...f.pts, f.pts[0]] : f.pts;
  const samples = dens(base, 1.0);
  if (ring) { let cx = 0, cz = 0; f.pts.forEach(p => { cx += p[0]; cz += p[1]; }); samples.push([cx / f.pts.length, cz / f.pts.length]); }
  for (const a of data.areas) if (a.kind === 'water' && samples.some(q => inRing(q[0], q[1], a.outer))) return 'in water';
  let inB = 0;
  for (const b of data.buildings) {
    if (b.minHeight > 2) continue;
    for (const q of samples) if (inRing(q[0], q[1], b.outer)) inB++;
  }
  if (inB > samples.length * 0.4) return 'inside a building';
  for (const r of data.roads) {
    if (!CAR.has(r.kind) || r.tunnel || r.bridge || (r.width || 6) < 5) continue;
    for (let i = 0; i < r.pts.length - 1; i++) for (let j = 0; j < base.length - 1; j++) if (segInter(r.pts[i], r.pts[i + 1], base[j], base[j + 1])) return 'crosses road';
  }
  if (f.kind === 'stairs' || f.kind === 'ramp') {
    const m = [(f.pts[0][0] + f.pts[f.pts.length - 1][0]) / 2, (f.pts[0][1] + f.pts[f.pts.length - 1][1]) / 2];
    for (const r of data.roads) if (r.kind === 'steps' && r.pts.some((q, i) => i < r.pts.length - 1 && dist(m, [(q[0] + r.pts[i + 1][0]) / 2, (q[1] + r.pts[i + 1][1]) / 2]) < 2.5)) return 'duplicates OSM steps';
  }
  return null;
}
function prepareFeatures(ctx) {
  const H = ctx.terrain.heightAt;
  feats = feats.filter(f => {
    if (!f.pts || f.pts.length < 2) return false;
    const why = conflict(ctx, f);
    if (why) { skipped.push(f.id + ': ' + why); return false; }
    return true;
  });
  for (const f of feats) {
    if (f.kind !== 'sunken_court') continue;
    const r = f.pts;
    f._y = ctx.terrain.minUnder(r) - (f.depth || 1.5);
    // carve a corridor along the long axis (grid is 4 m, flatten() alone would miss a small ring)
    let best = [0, 1, 0];
    for (let i = 0; i < 4 && i < r.length; i++) { const l = dist(r[i], r[(i + 1) % r.length]); if (l > best[2]) best = [i, (i + 1) % r.length, l]; }
    const A = r[best[0]], B = r[best[1]], C = r[(best[1] + 1) % r.length];
    const sh = Math.abs(polyArea(r)) / (best[2] || 1);
    const o = [(C[0] - B[0]) / 2, (C[1] - B[1]) / 2];
    const mid = (p, q) => [(p[0] + q[0]) / 2 + o[0], (p[1] + q[1]) / 2 + o[1]];
    const a = [A[0] + o[0], A[1] + o[1]], b = [B[0] + o[0], B[1] + o[1]];
    ctx.terrain.carveLine([a, b], Math.max(sh + 1.5, 8), f._y, f._y, 1.5);
  }
}

function planUnderpasses(ctx) {
  const { data, terrain } = ctx, H = terrain.heightAt;
  const feats = [];
  for (const r of data.rail) if (!r.tunnel && !r.bridge) feats.push({ type: 'rail', pts: r.pts, w: 6, pri: 3 });
  for (const r of data.roads) {
    if (r.tunnel || r.bridge || (r.layer || 0) < 0 || r.campusTunnel || r.kind.startsWith('waterway_') || r.kind === 'steps') continue;
    const car = CAR.has(r.kind);
    feats.push({ type: car ? 'road' : 'path', pts: r.pts, w: r.width || (car ? 6 : 2.5), pri: car ? 2 : 1 });
  }
  for (const r of data.roads) {
    if (!r.tunnel || r.campusTunnel || r.tunnelKind === 'building_passage' || r.kind.startsWith('waterway_') || r.pts.length < 2) continue;
    // find the thing crossing above (way extended 3 m at both ends)
    const pts = r.pts.map(p => p.slice());
    const ext = (a, b) => { const L = dist(a, b) || 1; a[0] += (a[0] - b[0]) / L * 3; a[1] += (a[1] - b[1]) / L * 3; };
    const e = pts.map(p => p.slice()); ext(e[0], pts[1]); ext(e[e.length - 1], pts[pts.length - 2]);
    let best = null;
    for (const f of feats) for (let a = 0; a < f.pts.length - 1; a++) for (let b = 0; b < e.length - 1; b++) {
      const h = segInter(e[b], e[b + 1], f.pts[a], f.pts[a + 1]);
      if (!h) continue;
      if (!best || f.pri > best.f.pri) {
        const d = [f.pts[a + 1][0] - f.pts[a][0], f.pts[a + 1][1] - f.pts[a][1]], L = Math.hypot(...d) || 1;
        best = { f, X: [e[b][0] + (e[b + 1][0] - e[b][0]) * h.t, e[b][1] + (e[b + 1][1] - e[b][1]) * h.t], dir: [d[0] / L, d[1] / L] };
      }
    }
    if (!best) continue;
    const P0 = r.pts[0], P1 = r.pts[r.pts.length - 1];
    const u0 = unit(r.pts[0], r.pts[1]), u1 = unit(r.pts[r.pts.length - 2], P1);
    const am = unit(P0, P1);
    const W = 8.5;
    const sinT = Math.max(0.45, Math.abs(am[0] * best.dir[1] - am[1] * best.dir[0]));
    const S = W / sinT + 3;
    const f = best.dir, X = best.X;
    const ya = H(X[0] - f[0] * (S / 2 + 2), X[1] - f[1] * (S / 2 + 2)), yb = H(X[0] + f[0] * (S / 2 + 2), X[1] + f[1] * (S / 2 + 2));
    const h0 = H(P0[0], P0[1]), h1 = H(P1[0], P1[1]);
    const yp = Math.max(Math.min(h0, h1, Math.min(ya, yb) - 3.8), Math.min(h0, h1) - 6);
    const dip = Math.min(h0, h1) - yp;
    const E = clamp(dip / 0.11, 7, 30);
    const A0 = [P0[0] - u0[0] * E, P0[1] - u0[1] * E], A1 = [P1[0] + u1[0] * E, P1[1] + u1[1] * E];
    terrain.carveLine([A0, P0.slice()], W, H(A0[0], A0[1]), yp, 2);
    terrain.carveLine([P1.slice(), A1], W, yp, H(A1[0], A1[1]), 2);
    terrain.carveLine(r.pts, W, yp, yp, 2);
    plans.push({ way: r, W, yp, S, X, f, ya, yb, ftype: best.f.type, fw: best.f.w, A0, A1, P0, P1 });
  }
}
function unit(a, b) { const L = dist(a, b) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; }

// ---------------------------------------------------------------- build
export function build(ctx) {
  const { scene, data, colliders, terrain } = ctx, H = terrain.heightAt;
  for (const k in buckets) delete buckets[k];
  const guard = (name, fn) => { try { fn(); } catch (e) { console.warn('structures: ' + name, e); } };

  data.roads.forEach((r, i) => { if (r.kind === 'steps' && !r.campusTunnel) guard('stairs ' + i, () => stairs(r)); });
  plans.forEach((p, i) => guard('underpass ' + i, () => underpass(p)));
  data.roads.forEach((r, i) => {
    if (r.bridge && !r.kind.startsWith('waterway_') && r.kind !== 'steps' && !r.campusTunnel && r.pts.length >= 2) guard('bridge ' + i, () => bridge(r, 'road'));
  });
  data.rail.forEach((r, i) => { if (r.bridge && r.pts.length >= 2) guard('rail bridge ' + i, () => bridge(r, 'rail')); });
  guard('mm_bridge', mmBridges);
  guard('portals', portals);
  data.barriers.forEach((b, i) => guard('barrier ' + i, () => barrier(b)));
  feats.forEach(f => guard('feature ' + f.id, () => feature(f)));
  guard('slope walls', slopeWalls);

  // ---- merge + add
  const mats = {
    conc: new THREE.MeshStandardMaterial({ color: COLORS.conc, roughness: 0.92, side: THREE.DoubleSide }),
    concDark: new THREE.MeshStandardMaterial({ color: COLORS.concDark, roughness: 0.95, side: THREE.DoubleSide }),
    path: new THREE.MeshStandardMaterial({ color: COLORS.path, roughness: 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    metal: new THREE.MeshStandardMaterial({ color: COLORS.metal, roughness: 0.55, metalness: 0.5, side: THREE.DoubleSide }),
    steel: new THREE.MeshStandardMaterial({ color: COLORS.steel, roughness: 0.6, metalness: 0.4, side: THREE.DoubleSide }),
    wood: new THREE.MeshStandardMaterial({ color: COLORS.wood, roughness: 0.9, side: THREE.DoubleSide }),
    asphalt: new THREE.MeshStandardMaterial({ color: COLORS.asphalt, roughness: 0.95, side: THREE.DoubleSide }),
    ballast: new THREE.MeshStandardMaterial({ color: COLORS.ballast, roughness: 1, side: THREE.DoubleSide }),
    tread: new THREE.MeshStandardMaterial({ color: COLORS.tread, roughness: 0.9, side: THREE.DoubleSide }),
    soffit: new THREE.MeshStandardMaterial({ color: COLORS.soffit, roughness: 1, side: THREE.DoubleSide }),
    wallDark: new THREE.MeshStandardMaterial({ color: COLORS.wallDark, roughness: 0.95, side: THREE.DoubleSide }),
    limestone: new THREE.MeshStandardMaterial({ color: COLORS.limestone, roughness: 0.9, side: THREE.DoubleSide }),
    brick: new THREE.MeshStandardMaterial({ color: COLORS.brick, roughness: 0.95, side: THREE.DoubleSide }),
    stone: new THREE.MeshStandardMaterial({ color: COLORS.stone, roughness: 0.95, side: THREE.DoubleSide }),
    black: new THREE.MeshBasicMaterial({ color: 0x08080a, side: THREE.DoubleSide }),
    mesh: new THREE.MeshStandardMaterial({ color: 0x70767c, roughness: 0.6, metalness: 0.5, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }),
  };
  for (const k in buckets) {
    const g = mergeGeometries(buckets[k], false);
    if (!g) continue;
    const m = new THREE.Mesh(g, mats[k]);
    m.name = 'structures-' + k;
    m.castShadow = k !== 'mesh' && k !== 'path'; m.receiveShadow = k !== 'mesh';
    m.frustumCulled = false;
    scene.add(m);
    buckets[k].forEach(x => x.dispose());
  }

  // ============================================================ stairs
  function stairs(r) {
    let pts = r.pts;
    if (pts.length >= 8 && dist(pts[0], pts[pts.length - 1]) < cum(pts).pop() * 0.6) pts = [pts[0], pts[pts.length - 1]]; // spiral/covered: use chord
    const S = cum(pts), total = S[S.length - 1];
    if (total < 0.3) return;
    const w = Math.max(r.width || 2, 2);
    const pa = pts[0], pb = pts[pts.length - 1];
    const hA = H(pa[0], pa[1]), hB = H(pb[0], pb[1]), dh = hB - hA;
    const sign = r.rise ? Math.sign(r.rise) : r.incline === 'up' ? 1 : r.incline === 'down' ? -1 : (dh >= 0 ? 1 : -1);
    let n = r.steps > 0 ? r.steps : 0, rise, yA, yB;
    if (r.rise) {
      rise = Math.abs(r.rise); n = r.ramp ? 1 : (n || Math.max(2, Math.round(rise / 0.17)));
      const c = (hA + hB) / 2; yA = c - sign * rise / 2; yB = c + sign * rise / 2;
    } else if (n) {
      const nominal = n * 0.16;
      if (Math.sign(dh) === sign && Math.abs(Math.abs(dh) - nominal) < nominal * 0.55) { rise = Math.abs(dh); yA = hA; yB = hB; }
      else { rise = nominal; const c = (hA + hB) / 2; yA = c - sign * rise / 2; yB = c + sign * rise / 2; }
    } else {
      rise = Math.max(Math.abs(dh), 0.5); n = Math.max(2, Math.round(rise / 0.17));
      const c = (hA + hB) / 2; yA = c - sign * rise / 2; yB = c + sign * rise / 2;
    }
    for (let s = 0; s < pts.length - 1; s++) {
      const a = pts[s], b = pts[s + 1], ls = S[s + 1] - S[s]; if (ls < 0.25) continue;
      const ta = S[s] / total, tb = S[s + 1] / total;
      const y0 = yA + (yB - yA) * ta, y1 = yA + (yB - yA) * tb;
      const ns = Math.max(1, Math.round(n * (tb - ta)));
      const dx = (b[0] - a[0]) / ls, dz = (b[1] - a[1]) / ls, phi = -Math.atan2(dz, dx);
      const R = y1 - y0, sd = Math.sign(R) || 1, base = Math.min(y0, y1) - 0.9;
      // tread profile (always rising with u when R>0; flip by mirroring when descending)
      const prf = [[0, base], [ls, base]];
      const ys = (i) => y0 + R * i / ns;
      prf.push([ls, ys(ns)]);
      for (let i = ns - 1; i >= 0; i--) { prf.push([ls * (i + 1) / ns - ls / ns, ys(i + 1)]); if (i > 0) prf.push([ls * i / ns, ys(i)]); }
      // after loop: (0, y1step1) -> add (0, y0)
      prf.push([0, ys(0)]);
      // remove consecutive duplicates
      const clean = prf.filter((p, i) => i === 0 || Math.hypot(p[0] - prf[i - 1][0], p[1] - prf[i - 1][1]) > 1e-4);
      if (r.ramp) prof('conc', [[0, base], [ls, base], [ls, y1], [0, y0]], w, 0, a[0], a[1], phi);
      else {
        prof('conc', clean, w, 0, a[0], a[1], phi);
        for (let i = 0; i < ns; i++) prof('tread', [[ls * i / ns - 0.05, ys(i + 1)], [ls * (i + 1) / ns, ys(i + 1)], [ls * (i + 1) / ns, ys(i + 1) + 0.03], [ls * i / ns - 0.05, ys(i + 1) + 0.03]], w + 0.02, 0, a[0], a[1], phi);
      }
      // cheeks
      const hi = Math.max(0.3, 0.32);
      for (const sgn of [-1, 1]) prof('concDark', [[0, base], [ls, base], [ls, y1 + hi], [0, y0 + hi]], 0.24, sgn * (w / 2 + 0.12), a[0], a[1], phi);
      if (Math.abs(R) > 0.45 && !r.noRail) { // handrails
        const sx = -dz, sz = dx;
        for (const sgn of [-1, 1]) {
          const off = sgn * (w / 2 + 0.12);
          const px = a[0] + sx * off, pz = a[1] + sz * off, qx = b[0] + sx * off, qz = b[1] + sz * off;
          bar('metal', px, y0 + 1.0, pz, qx, y1 + 1.0, qz, 0.06);
          const np = Math.max(1, Math.round(ls / 5));
          for (let k = 0; k <= np; k++) { const t = k / np; bar('metal', px + (qx - px) * t, y0 + (y1 - y0) * t + hi, pz + (qz - pz) * t, px + (qx - px) * t, y0 + (y1 - y0) * t + 1.0, pz + (qz - pz) * t, 0.06); }
        }
      }
      if (r.covered) {
        slab('steel', a[0], a[1], b[0], b[1], y0 + 2.7, y1 + 2.7, w + 1.0, 0.14);
        const sx = -dz, sz = dx;
        for (const sgn of [-1, 1]) for (const [px, pz, yy] of [[a[0], a[1], y0], [b[0], b[1], y1]])
          bar('steel', px + sx * sgn * (w / 2 + 0.3), yy, pz + sz * sgn * (w / 2 + 0.3), px + sx * sgn * (w / 2 + 0.3), yy + 2.7, pz + sz * sgn * (w / 2 + 0.3), 0.12);
      }
      // floor ramp
      const sx = -dz * w / 2, sz = dx * w / 2;
      const ring = [[a[0] + sx, a[1] + sz], [b[0] + sx, b[1] + sz], [b[0] - sx, b[1] - sz], [a[0] - sx, a[1] - sz]];
      const half = r.ramp ? 0 : Math.abs(R) / ns / 2 * sd;
      ctx.floors.push({ ring, kind: 'stairs', heightAt: (x, z) => { const u = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / ls, 0, 1); return y0 + R * u + half; } });
    }
  }

  // ============================================================ outdoor underpasses
  function underpass(p) {
    const { W, yp, S, X, f, ya, yb, ftype, fw, A0, A1, way } = p;
    const axis = [A0, ...way.pts, A1];
    const d = dens(axis, 4);
    const hp = d.map(q => H(q[0], q[1]));
    const n = normals(d), side = W / 2 + 0.25;
    // retaining walls (tops follow the surrounding ground)
    for (const sg of [-1, 1]) {
      const line = d.map((q, i) => [q[0] + n[i][0] * sg * side, q[1] + n[i][1] * sg * side]);
      const yb0 = hp.map(h => h - 0.3);
      const yt = d.map((q, i) => {
        const o = H(q[0] + n[i][0] * sg * (side + 2.4), q[1] + n[i][1] * sg * (side + 2.4));
        return Math.max(o + 0.12, hp[i] - 0.3 + (o - hp[i] > 0.3 ? 0 : 0));
      }).map((t, i) => (t - hp[i] < 0.35 ? yb0[i] : t));
      strip('wallDark', line, yb0, yt, 0.22);
      polyColliders(colliders, line, yb0, yt, 0.3);
      // cap ledge (hides the gap where the banked terrain starts)
      const cap = d.map((q, i) => [q[0] + n[i][0] * sg * (side + 0.7), q[1] + n[i][1] * sg * (side + 0.7)]);
      { const idx = []; line.forEach((q, i) => { if (yt[i] - hp[i] > 0.8) idx.push(i); }); const rl = idx.map(i => cap[i]); if (rl.length > 1) railing('metal', rl.map((q, k) => [q[0] - n[idx[k]][0] * sg * 0.55, q[1] - n[idx[k]][1] * sg * 0.55]), idx.map(i => yt[i] + 0.06)); }
      strip('tread', cap, yt.map(v => v - 0.15), yt.map(v => v + 0.06), 0.8);
    }
    // path surface through the cut
    const wd = dens(way.pts, 2.5);
    strip('path', wd, wd.map(q => H(q[0], q[1]) + 0.01), wd.map(q => H(q[0], q[1]) + 0.07), (way.width || 2.5) / 2 + 0.3);
    // concrete floor slab under whole deck span so the cut bottom looks finished
    // deck carrying the feature above
    const fx = f[0], fz = f[1], x0 = X[0] - fx * S / 2, z0 = X[1] - fz * S / 2, x1 = X[0] + fx * S / 2, z1 = X[1] + fz * S / 2;
    const dw = fw + (ftype === 'path' ? 1.2 : 1.6);
    deckPiece({ x0, z0, x1, z1, y0: ya, y1: yb, w: dw, th: 0.9, kind: ftype, parapet: ftype !== 'path' ? 'solid' : 'rail', body: 'soffit' });
    // underside + short side beams look
    // dark gaps: nothing else
  }

  // Generic deck piece: slab + surface + parapets + floor + colliders. kind: rail | road | path | wood
  function deckPiece({ x0, z0, x1, z1, y0, y1, w, th, kind, parapet, body = 'conc' }) {
    const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz); if (L < 0.3) return;
    const ux = dx / L, uz = dz / L, sx = -uz, sz = ux;
    slab(body, x0, z0, x1, z1, y0, y1, w, th);
    const surf = kind === 'rail' ? 'ballast' : kind === 'road' ? 'asphalt' : kind === 'wood' ? 'wood' : 'path';
    slab(surf, x0, z0, x1, z1, y0 + 0.05, y1 + 0.05, kind === 'rail' ? w - 1.0 : w - 0.5, 0.06);
    if (kind === 'rail') for (const o of [-0.72, 0.72]) bar('steel', x0 + sx * o, y0 + 0.16, z0 + sz * o, x1 + sx * o, y1 + 0.16, z1 + sz * o, 0.1);
    const hw = w / 2 - 0.15;
    for (const sg of [-1, 1]) {
      const a = [x0 + sx * sg * hw, z0 + sz * sg * hw], b = [x1 + sx * sg * hw, z1 + sz * sg * hw];
      if (parapet === 'solid') {
        strip(kind === 'wood' ? 'wood' : 'conc', [a, b], [y0 - 0.1, y1 - 0.1], [y0 + 0.9, y1 + 0.9], 0.14);
      } else {
        const m = Math.max(1, Math.round(L / 4));
        const pl = [], ys = [];
        for (let k = 0; k <= m; k++) { pl.push([a[0] + (b[0] - a[0]) * k / m, a[1] + (b[1] - a[1]) * k / m]); ys.push(y0 + (y1 - y0) * k / m); }
        railing(kind === 'wood' ? 'wood' : 'metal', pl, ys, 1);
      }
      colliders.addPolygon([[a[0] + sx * 0.15, a[1] + sz * 0.15], [b[0] + sx * 0.15, b[1] + sz * 0.15], [b[0] - sx * 0.15, b[1] - sz * 0.15], [a[0] - sx * 0.15, a[1] - sz * 0.15]], Math.min(y0, y1), Math.max(y0, y1) + 1.2);
    }
    const hw2 = w / 2 - 0.2;
    const ring = [[x0 + sx * hw2, z0 + sz * hw2], [x1 + sx * hw2, z1 + sz * hw2], [x1 - sx * hw2, z1 - sz * hw2], [x0 - sx * hw2, z0 - sz * hw2]];
    ctx.floors.push({ ring, kind: 'bridge', heightAt: (x, z) => y0 + (y1 - y0) * clamp(((x - x0) * ux + (z - z0) * uz) / L, 0, 1) + 0.05 });
  }

  // ============================================================ bridges (road / foot / rail)
  function bridge(r, type) {
    const pts = dens(r.pts, 9);
    const s = cum(pts), total = s[s.length - 1]; if (total < 3) return;
    const kind = type === 'rail' ? 'rail' : CAR.has(r.kind) ? 'road' : (r.surface === 'wood' || /Locks/i.test(r.name || '')) ? 'wood' : 'path';
    const w0 = type === 'rail' ? 5.4 : (r.width || (kind === 'road' ? 6 : 2.5));
    const w = w0 + (kind === 'road' ? 0.8 : 0.6);
    const hA = H(pts[0][0], pts[0][1]), hB = H(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    const ys = pts.map((q, i) => Math.max(hA + (hB - hA) * s[i] / total, H(q[0], q[1]) + 0.05));
    const truss = type === 'rail' && total > 40;
    const thick = kind === 'road' ? 1.0 : truss ? 0.6 : 0.5;
    for (let i = 0; i < pts.length - 1; i++) {
      deckPiece({ x0: pts[i][0], z0: pts[i][1], x1: pts[i + 1][0], z1: pts[i + 1][1], y0: ys[i], y1: ys[i + 1], w, th: thick, kind, parapet: truss ? 'none' : kind === 'road' || kind === 'rail' ? 'solid' : 'rail' });
    }
    // piers
    const step = kind === 'path' || kind === 'wood' ? 18 : 24;
    for (let i = 1; i < pts.length - 1; i++) {
      if (s[i] % step > 6 && i !== Math.round(pts.length / 2)) continue;
      const g = H(pts[i][0], pts[i][1]);
      if (ys[i] - g < 2.2) continue;
      const a = unit(pts[i - 1], pts[i + 1]);
      const top = ys[i] - thick, bot = g - 1.2;
      box('concDark', pts[i][0], (top + bot) / 2, pts[i][1], 1.3, top - bot, w * 0.8, -Math.atan2(a[1], a[0]));
    }
    if (truss) trussFor(pts, ys, w);
  }
  function trussFor(pts, ys, w) {
    const n = normals(pts), hw = w / 2 - 0.05, h = 5.4;
    const at = (i, sg, dy) => [pts[i][0] + n[i][0] * sg * hw, ys[i] + dy, pts[i][1] + n[i][1] * sg * hw];
    for (let i = 0; i < pts.length; i++) {
      for (const sg of [-1, 1]) {
        const lo = at(i, sg, 0.3), hi = at(i, sg, h);
        bar('steel', lo[0], lo[1], lo[2], hi[0], hi[1], hi[2], 0.28);
        if (i < pts.length - 1) {
          const lo2 = at(i + 1, sg, 0.3), hi2 = at(i + 1, sg, h);
          bar('steel', lo[0], lo[1], lo[2], lo2[0], lo2[1], lo2[2], 0.3);
          bar('steel', hi[0], hi[1], hi[2], hi2[0], hi2[1], hi2[2], 0.36);
          if (i % 2 === 0) bar('steel', lo[0], lo[1], lo[2], hi2[0], hi2[1], hi2[2], 0.22); else bar('steel', hi[0], hi[1], hi[2], lo2[0], lo2[1], lo2[2], 0.22);
        }
      }
      const a = at(i, -1, h), b = at(i, 1, h); bar('steel', a[0], a[1], a[2], b[0], b[1], b[2], 0.22);
    }
  }

  // man_made=bridge polygons that no bridge way covers: plain slab
  function mmBridges() {
    const ways = [...data.roads.filter(r => r.bridge && r.pts.length >= 2), ...data.rail.filter(r => r.bridge)];
    for (const a of data.areas) {
      if (a.kind !== 'mm_bridge' || a.outer.length < 3) continue;
      const covered = ways.some(r => { for (let i = 0; i < r.pts.length - 1; i++) { if (inRing((r.pts[i][0] + r.pts[i + 1][0]) / 2, (r.pts[i][1] + r.pts[i + 1][1]) / 2, a.outer) || inRing(r.pts[i][0], r.pts[i][1], a.outer)) return true; } return false; });
      if (covered) continue;
      const ring = a.outer.slice(); if (dist(ring[0], ring[ring.length - 1]) < 1e-3) ring.pop();
      const y = terrain.maxUnder(ring) + 0.1;
      const sh = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.6, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, y - 0.6, 0);
      put('conc', g);
      ctx.floors.push({ ring, kind: 'bridge', heightAt: () => y });
    }
  }

  // ============================================================ rail tunnel portals
  function portals() {
    const T = data.rail.filter(r => r.tunnel && r.pts.length >= 2);
    const ends = [];
    T.forEach((r, ri) => { ends.push({ p: r.pts[0], q: r.pts[1], ri }); ends.push({ p: r.pts[r.pts.length - 1], q: r.pts[r.pts.length - 2], ri }); });
    for (const e of ends) {
      if (ends.some(o => o.ri !== e.ri && dist(o.p, e.p) < 3)) continue;
      const d = unit(e.p, e.q), sx = -d[1], sz = d[0];
      const y = H(e.p[0], e.p[1]);
      const ahead = H(e.p[0] + d[0] * 3, e.p[1] + d[1] * 3);
      const ht = clamp(ahead - y + 1.2, 6.5, 14), wd = 11;
      // face: wall with arched opening
      const sh = new THREE.Shape([new THREE.Vector2(-wd / 2, -0.4), new THREE.Vector2(wd / 2, -0.4), new THREE.Vector2(wd / 2, ht), new THREE.Vector2(-wd / 2, ht)]);
      const hole = new THREE.Path(); const hw = 2.9, hh = 4.6;
      hole.moveTo(-hw, 0); hole.lineTo(hw, 0); hole.lineTo(hw, hh); hole.absarc(0, hh, hw, 0, Math.PI, false); hole.lineTo(-hw, 0);
      sh.holes.push(hole);
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.9, bevelEnabled: false, curveSegments: 10 });
      // local x = across (side), y up, z = into the tunnel; rotate so +z -> d, +x -> side
      const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(-sx, 0, -sz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(d[0], 0, d[1]));
      g.applyMatrix4(m); g.translate(e.p[0], y, e.p[1]); put('conc', g);
      const dark = new THREE.BoxGeometry(hw * 2 - 0.1, hh + hw, 12); dark.applyMatrix4(m); dark.translate(e.p[0], y + (hh + hw) / 2, e.p[1]); put('black', dark);
      // cornice
      box('concDark', e.p[0] - d[0] * 0.2, y + ht + 0.15, e.p[1] - d[1] * 0.2, wd + 0.8, 0.3, 1.5, Math.atan2(-d[0], -d[1]));
      // wing walls diverging outwards
      for (const sg of [-1, 1]) {
        const line = []; const yb2 = [], yt2 = [];
        for (let k = 0; k <= 5; k++) {
          const t = k * 2.2, lat = wd / 2 + t * 0.35;
          const x = e.p[0] + sx * sg * lat - d[0] * t, z = e.p[1] + sz * sg * lat - d[1] * t;
          line.push([x, z]); const gh = H(x + sx * sg * 1.2, z + sz * sg * 1.2);
          yb2.push(Math.min(gh, y) - 0.4); yt2.push(Math.max(gh + 0.1, y + 0.6));
        }
        strip('conc', line, yb2, yt2, 0.25);
        polyColliders(colliders, line, yb2, yt2, 0.3);
      }
      // block walking into the dark opening
      const c = [[-wd / 2, 0], [wd / 2, 0], [wd / 2, 9], [-wd / 2, 9]].map(([a, b]) => [e.p[0] + sx * a + d[0] * b, e.p[1] + sz * a + d[1] * b]);
      colliders.addPolygon(c, y - 1.5, y + ht);
    }
  }

  // ============================================================ photo-derived features
  function feature(f) {
    const mat = f.material === 'limestone' ? 'limestone' : f.material === 'brick' ? 'brick' : 'conc';
    const w = f.width || 2.5;
    if (f.kind === 'stairs') stairs({ pts: f.pts, width: w, steps: f.steps, rise: f.rise });
    else if (f.kind === 'ramp') stairs({ pts: f.pts, width: w, rise: f.rise || 0.3, ramp: true });
    else if (f.kind === 'seating_steps') stairs({ pts: f.pts, width: w, steps: f.steps || 3, rise: (f.steps || 3) * (f.height || 0.4), noRail: true });
    else if (f.kind === 'retaining_wall') barrier({ kind: 'retaining_wall', pts: f.pts, height: f.height || 1.2, mat, thick: (f.width || 0.4) / 2 });
    else if (f.kind === 'planter_wall') barrier({ kind: 'wall', pts: f.pts, height: f.height || 0.6, mat, thick: (f.width || 0.4) / 2 });
    else if (f.kind === 'footbridge') {
      const pts = dens(f.pts, 5), s = cum(pts), tot = s[s.length - 1] || 1;
      const hA = H(pts[0][0], pts[0][1]), hB = H(pts[pts.length - 1][0], pts[pts.length - 1][1]);
      const ys = pts.map((q, i) => hA + (hB - hA) * s[i] / tot + (f.rise || 0) * s[i] / tot + (f.height || 1));
      for (let i = 0; i < pts.length - 1; i++) deckPiece({ x0: pts[i][0], z0: pts[i][1], x1: pts[i + 1][0], z1: pts[i + 1][1], y0: ys[i], y1: ys[i + 1], w: w + 0.4, th: 0.4, kind: 'path', parapet: 'rail' });
      for (let i = 0; i < pts.length; i += 2) { const g = H(pts[i][0], pts[i][1]); if (ys[i] - g > 0.4) box('concDark', pts[i][0], (g + ys[i] - 0.4) / 2, pts[i][1], 0.4, ys[i] - 0.4 - g + 0.3, w * 0.8); }
    } else if (f.kind === 'raised_plaza') {
      const ring = f.pts.slice();
      const top = terrain.maxUnder(ring) + (f.height || 1);
      const sh = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
      const bot = terrain.minUnder(ring) - 0.5;
      const g = new THREE.ExtrudeGeometry(sh, { depth: top - bot, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, bot, 0);
      put('path', g); // top reads as paving; sides share the same light concrete
      const closed = [...ring, ring[0]];
      strip(mat, closed, closed.map(() => bot), closed.map(() => top + 0.15), 0.12);
      ctx.floors.push({ ring, kind: 'plaza', heightAt: () => top });
    } else if (f.kind === 'sunken_court') {
      const ring = f.pts, y = f._y;
      const closed = dens([...ring, ring[0]], 3);
      const area = polyArea(ring), sgn = area > 0 ? 1 : -1;
      const nn = normals(closed);
      const yb2 = closed.map(() => y - 0.2);
      const yt2 = closed.map((q, i) => Math.max(H(q[0] + nn[i][0] * sgn * 1.5, q[1] + nn[i][1] * sgn * 1.5), H(q[0] - nn[i][0] * sgn * 1.5, q[1] - nn[i][1] * sgn * 1.5), y + 0.3) + 0.05);
      strip(mat === 'conc' ? 'wallDark' : mat, closed, yb2, yt2, 0.2);
      strip('tread', closed, yt2.map(v => v - 0.1), yt2.map(v => v + 0.06), 0.45);
      railing('metal', closed, yt2);
      polyColliders(colliders, closed, yb2, yt2.map(v => v + 1.0), 0.28);
      // floor + sparse steps down along the long side
      const ex = ring.map(q => q[0]), ez = ring.map(q => q[1]);
      const fl = ring.slice();
      put('path', (() => { const g = new THREE.ExtrudeGeometry(new THREE.Shape(fl.map(([x, z]) => new THREE.Vector2(x, -z))), { depth: 0.1, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, y - 0.1, 0); return g; })());
      ctx.floors.push({ ring: fl, kind: 'court', heightAt: () => y + 0.02 });
    }
  }

  // Stone retaining walls + black rail on the downhill side of paths where the ground drops > 0.6 m (library slope).
  function slopeWalls() {
    const box = [-330, -180, 380, 570];
    for (const r of data.roads) {
      if (!['footway', 'path', 'pedestrian', 'cycleway'].includes(r.kind) || r.tunnel || r.bridge || r.campusTunnel || r.pts.length < 2) continue;
      if (!r.pts.some(q => q[0] > box[0] && q[0] < box[1] && q[1] > box[2] && q[1] < box[3])) continue;
      const pts = dens(r.pts, 3), n = normals(pts), off = (r.width || 2.5) / 2 + 0.45;
      for (const sg of [-1, 1]) {
        let run = [];
        const flush = () => {
          if (run.length >= 3) {
            const line = run.map(i => [pts[i][0] + n[i][0] * sg * off, pts[i][1] + n[i][1] * sg * off]);
            const top = run.map(i => H(pts[i][0], pts[i][1]) + 0.02);
            const bot = run.map((i, k) => Math.min(H(line[k][0] + n[i][0] * sg * 1.2, line[k][1] + n[i][1] * sg * 1.2), top[k] - 0.5) - 0.25);
            strip('stone', line, bot, top, 0.2);
            polyColliders(colliders, line, bot, top.map(v => v + 1.0), 0.25);
            const rl = line.map((q, k) => [q[0] + n[run[k]][0] * sg * 0.1, q[1] + n[run[k]][1] * sg * 0.1]);
            railing('metal', rl, top);
          }
          run = [];
        };
        for (let i = 0; i < pts.length; i++) {
          const drop = H(pts[i][0], pts[i][1]) - H(pts[i][0] + n[i][0] * sg * (off + 1.5), pts[i][1] + n[i][1] * sg * (off + 1.5));
          if (drop > 0.6) run.push(i); else flush();
        }
        flush();
      }
    }
  }

  // ============================================================ barriers
  function barrier(b) {
    if (b.pts.length < 2 || b.kind === 'cliff') return;
    let pts = b.closed ? [...b.pts, b.pts[0]] : b.pts;
    pts = dens(pts, b.kind === 'fence' ? 12 : 6);
    const g = pts.map(q => H(q[0], q[1]));
    const h = b.height || (b.kind === 'fence' ? 1.8 : b.kind === 'kerb' ? 0.15 : 1.2);
    if (b.kind === 'fence') {
      // one translucent panel (single quad per span) + a post and top rail per span
      const yb = g.map(v => v + 0.05), yt = g.map(v => v + h);
      const pos = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const A = [pts[i][0], pts[i][1]], B = [pts[i + 1][0], pts[i + 1][1]];
        pos.push(A[0], yb[i], A[1], B[0], yb[i + 1], B[1], B[0], yt[i + 1], B[1], A[0], yb[i], A[1], B[0], yt[i + 1], B[1], A[0], yt[i], A[1]);
      }
      const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gg.computeVertexNormals(); put('mesh', gg);
      for (let i = 0; i < pts.length; i += 2) bar('metal', pts[i][0], g[i], pts[i][1], pts[i][0], g[i] + h, pts[i][1], 0.07);
      polyColliders(colliders, pts, g.map(v => v - 0.2), g.map(v => v + h), 0.12);
    } else if (b.kind === 'kerb') {
      strip('concDark', pts, g.map(v => v - 0.05), g.map(v => v + h), 0.12);
    } else if (b.kind === 'retaining_wall') {
      const n = normals(pts);
      const hi = pts.map((q, i) => Math.max(H(q[0] + n[i][0] * 1.6, q[1] + n[i][1] * 1.6), H(q[0] - n[i][0] * 1.6, q[1] - n[i][1] * 1.6)));
      const lo = pts.map((q, i) => Math.min(H(q[0] + n[i][0] * 1.6, q[1] + n[i][1] * 1.6), H(q[0] - n[i][0] * 1.6, q[1] - n[i][1] * 1.6)));
      const yt = hi.map((v, i) => Math.max(v + 0.1, lo[i] + 0.8));
      strip(b.mat || 'conc', pts, lo.map(v => v - 0.4), yt, b.thick || 0.25);
      polyColliders(colliders, pts, lo.map(v => v - 0.4), yt, 0.3);
    } else { // wall
      const yt = g.map(v => v + h);
      strip(b.mat || 'concDark', pts, g.map(v => v - 0.4), yt, b.thick || 0.18);
      polyColliders(colliders, pts, g.map(v => v - 0.2), yt, 0.22);
    }
  }
}
