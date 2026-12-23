// A11: outdoor structures — stairs, outdoor underpasses (cut + deck), bridges (road/foot/rail truss),
// rail tunnel portals, fences / walls / retaining walls / kerbs. Data driven from data/campus.json.
// prepare(): carves underpass cuts into the terrain. build(): merged geometry (a few materials), floors, colliders.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pip as inRing } from './geom.js';
import { pbr } from './materials.js';
import { LOCK_WAYS, LOCK_STEPS } from './locks.js'; // Hartwells gate walkways + their steps: locks.js

const COLORS = { conc: '#bdbab2', concDark: '#a39f97', metal: '#2e3135', wood: '#8b6b46', asphalt: '#3d3f43', ballast: '#8a857d', steel: '#454c55', path: '#b2afa8', tread: '#c9c5bc', riser: '#6a665f', soffit: '#4b4c50', wallDark: '#b9b5aa', stone: '#8e8a82', limestone: '#c9c2b0', brick: '#9a5a45' };
const CAR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'living_street']);
const plans = [];
const flights = [];
const flightStats = { n: 0, worst: 0, worstId: '' };
const station = { ok: false };  // round 5: station underpass (planned in prepare, built in build)
const extraDecks = [];
const noStation = typeof location !== 'undefined' && /[?&]nostation/.test(location.search); // debug: old underpass for before/after shots
const brickGeos = [];
let brickTex = null;
let keepOut = null; // fence/wall crossing segments (module level: used by build() before its later declarations)
const fenceStats = { data: 0, drawn: 0 };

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
  // open-ended prism (3 sides for thin members, 4 for heavy ones): 6-8 triangles instead of a box's 12
  const n = t > 0.14 ? 4 : 3, g = new THREE.CylinderGeometry(t * (n === 4 ? 0.7 : 0.62), t * (n === 4 ? 0.7 : 0.62), L, n, 1, true, Math.PI / n);
  g.rotateZ(-Math.PI / 2);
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

// ---------------------------------------------------------------- stairs planning (prepare): embed flights in the slope
function segDist(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
  const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L2, 0, 1);
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
}
function bldDist(data, p) {
  let best = 1e9;
  for (const b of data.buildings) {
    if (b.minHeight > 2) continue;
    const r = b.outer;
    if (Math.abs(r[0][0] - p[0]) > 120 && Math.abs(r[0][1] - p[1]) > 120) continue;
    for (let i = 0; i < r.length - 1; i++) best = Math.min(best, segDist(p, r[i], r[i + 1]));
  }
  return best;
}
// spec: { id, pts, width, steps, incline, rise (signed, along pts), ramp, noRail, covered }
function planFlight(ctx, spec) {
  const H = ctx.terrain.heightAt;
  let pts = [];
  for (const p of spec.pts) if (!pts.length || dist(p, pts[pts.length - 1]) > 0.05) pts.push([p[0], p[1]]);
  if (spec.pts.length >= 8 && pts.length >= 2 && dist(pts[0], pts[pts.length - 1]) < cum(pts).pop() * 0.6) pts = [pts[0], pts[pts.length - 1]];
  if (pts.length < 2) return;
  let L = cum(pts).pop(); if (L < 0.25) return;
  const a = pts[0], b = pts[pts.length - 1], hA = H(a[0], a[1]), hB = H(b[0], b[1]);
  let up;
  if (spec.rise) up = spec.rise > 0;
  else if (spec.incline === 'up') up = true;
  else if (spec.incline === 'down') up = false;
  else if (Math.abs(hB - hA) > 0.3) up = hB > hA;
  else up = bldDist(ctx.data, b) <= bldDist(ctx.data, a); // building entrance is the high end
  if (!up) pts.reverse();
  const lo = pts[0], hi0 = pts[pts.length - 1];
  const ramp = !!spec.ramp || !(spec.steps > 0);
  let n = ramp ? 1 : spec.steps;
  let lowY = H(lo[0], lo[1]);
  const dhT = H(hi0[0], hi0[1]) - lowY;
  let rise = spec.rise ? Math.abs(spec.rise) : ramp ? clamp(Math.abs(dhT), 0.3, 0.6) : n * 0.17;
  if (!spec.rise && !ramp) {
    const r = dhT / n;
    if (r >= 0.12 && r <= 0.25) rise = dhT;
    else if (dhT < 0.6 * rise && bldDist(ctx.data, hi0) > 15) rise = Math.max(dhT + 0.3, n * 0.12); // not at a building: cap near the terrain difference
  }
  if (spec.topY) lowY = spec.topY - rise;
  else if (spec.rise && Math.abs(dhT) < 0.5 * rise) lowY = H(hi0[0], hi0[1]) - rise; // photo features: the high end is the fixed landing (e.g. library 17.7)
  // make sure treads are walkable depth: lengthen the high end into the hill if needed
  if (!ramp && L < n * 0.26) {
    const q = pts[pts.length - 2], e = pts[pts.length - 1], u = unit(q, e), add = n * 0.26 - L;
    pts[pts.length - 1] = [e[0] + u[0] * add, e[1] + u[1] * add]; L += add;
  }
  const hi = pts[pts.length - 1], S = cum(pts), w = Math.max(spec.width || 2, 2);
  // pieces
  const pieces = [];
  let y = lowY, steps = 0;
  const segSteps = [];
  for (let i = 0; i < pts.length - 1; i++) segSteps.push(ramp ? 1 : Math.max(1, Math.round(n * (S[i + 1] - S[i]) / L)));
  const total = segSteps.reduce((s, v) => s + v, 0);
  const rps = rise / (ramp ? 1 : total); // rise per step
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i], q = pts[i + 1], ls = S[i + 1] - S[i], ns = segSteps[i];
    if (ramp) { const y1 = y + rise * ls / L; pieces.push({ type: 'ramp', x0: p[0], z0: p[1], x1: q[0], z1: q[1], y0: y, y1, ns: 1 }); y = y1; continue; }
    let k = Math.ceil(ns / 12), land = k > 1 ? 1.3 : 0;
    if (k > 1 && (ls - (k - 1) * land) / ns < 0.28) { // a landing must not squeeze the treads below ~0.28 m deep
      land = Math.min(1.3, Math.max(0, (ls - 0.28 * ns) / (k - 1)));
      if (land < 0.5) { k = 1; land = 0; }
    }
    const run = (ls - (k - 1) * land) / k;
    if (run < 0.3) { const y1 = y + rps * ns; pieces.push({ type: 'flight', x0: p[0], z0: p[1], x1: q[0], z1: q[1], y0: y, y1, ns }); y = y1; continue; }
    const u = unit(p, q);
    let at = 0, left = ns;
    for (let f = 0; f < k; f++) {
      const m = f === k - 1 ? left : Math.round(ns / k); left -= m;
      const y1 = y + rps * m;
      pieces.push({ type: 'flight', x0: p[0] + u[0] * at, z0: p[1] + u[1] * at, x1: p[0] + u[0] * (at + run), z1: p[1] + u[1] * (at + run), y0: y, y1, ns: m });
      at += run; y = y1;
      if (f < k - 1) { pieces.push({ type: 'landing', x0: p[0] + u[0] * at, z0: p[1] + u[1] * at, x1: p[0] + u[0] * (at + land), z1: p[1] + u[1] * (at + land), y0: y, y1: y, ns: 0 }); at += land; }
    }
  }
  const highY = y;
  const cw = Math.max(w + 2, 6);
  const d0 = unit(pts[0], pts[1]), d1 = unit(pts[pts.length - 2], hi);
  const pads = [
    { x0: lo[0] - d0[0] * 3, z0: lo[1] - d0[1] * 3, x1: lo[0], z1: lo[1], dx: d0[0], dz: d0[1], y: lowY },
    { x0: hi[0], z0: hi[1], x1: hi[0] + d1[0] * 3, z1: hi[1] + d1[1] * 3, dx: d1[0], dz: d1[1], y: highY },
  ];
  const mism = Math.abs(dhT - rise);
  flightStats.n++; if (mism > flightStats.worst) { flightStats.worst = mism; flightStats.worstId = spec.id; }
  flights.push({ id: spec.id, pieces, pads, w, covered: !!spec.covered, noRail: !!spec.noRail, lowY, highY, rise, preMismatch: mism });
}

// Carve all flights: aprons first, then corridors 0.5 m below the pitch (highest first), then verify and deepen where
// the ground still covers a tread; finish by levelling the top apron pad so the path arrives on the ground.
function flightOvershoot(H, fl, pc) {
  let worst = 0; const hw = fl.w / 2;
  const L = Math.hypot(pc.x1 - pc.x0, pc.z1 - pc.z0) || 1, dx = (pc.x1 - pc.x0) / L, dz = (pc.z1 - pc.z0) / L, sx = -dz, sz = dx;
  for (const t of [0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9]) for (const o of [-hw, 0, hw]) {
    const e = H(pc.x0 + dx * L * t + sx * o, pc.z0 + dz * L * t + sz * o) - (pc.y0 + (pc.y1 - pc.y0) * t - 0.05);
    if (e > worst) worst = e;
  }
  return worst;
}
function carveFlights(ctx) {
  const T = ctx.terrain, H = T.heightAt;
  const all = [];
  for (const fl of flights) for (const pc of fl.pieces) { pc.extra = 0; if (pc.type !== 'landing') all.push([fl, pc]); }
  all.sort((A, B) => Math.max(B[1].y0, B[1].y1) - Math.max(A[1].y0, A[1].y1)); // highest first: lower carves only deepen
  const padCarve = () => {
    for (const fl of flights) {
      const [lo, hi] = fl.pads;
      T.carveLine([[hi.x0 + hi.dx * 3.0, hi.z0 + hi.dz * 3.0], [hi.x0 + hi.dx * 7.5, hi.z0 + hi.dz * 7.5]], Math.max(fl.w + 2.5, 5), hi.y, hi.y, 0.5);
      T.carveLine([[lo.x1 - lo.dx * 6.5, lo.z1 - lo.dz * 6.5], [lo.x1 - lo.dx * 2.5, lo.z1 - lo.dz * 2.5]], Math.max(fl.w + 1, 3.6), lo.y, lo.y, 0.5);
    }
  };
  const corridors = () => { for (const [fl, pc] of all) T.carveLine([[pc.x0, pc.z0], [pc.x1, pc.z1]], Math.max(fl.w + 6, 10), pc.y0 - 0.5 - pc.extra, pc.y1 - 0.5 - pc.extra, 4); };
  const corridorsFor = (list) => { for (const [fl, pc] of list) T.carveLine([[pc.x0, pc.z0], [pc.x1, pc.z1]], Math.max(fl.w + 6, 10), pc.y0 - 0.5 - pc.extra, pc.y1 - 0.5 - pc.extra, 4); };
  corridors();
  for (let it = 0; it < 3; it++) {
    padCarve();
    const buried = [];
    for (const [fl, pc] of all) { const o = flightOvershoot(H, fl, pc); if (o > 0) { pc.extra = Math.min(pc.extra + o + 0.1, 0.9); buried.push([fl, pc]); } }
    if (!buried.length) break;
    corridors();
  }
  padCarve();
  // final repair: pads are in; deepen only still-buried pieces (never touches the pads of unaffected flights much)
  for (let it = 0; it < 4; it++) {
    const buried = [];
    for (const [fl, pc] of all) { const o = flightOvershoot(H, fl, pc); if (o > 0) { pc.extra = Math.min(pc.extra + o + 0.1, 0.9); buried.push([fl, pc]); } }
    if (!buried.length) break;
    corridorsFor(buried);
  }
  padCarve(); // the ground beyond each top/bottom apron meets it exactly (blend 0.5, starts 2.5 m out, never reaches the treads)
  // Orchestrator (round 4b): lower-only guarantee. Pad blends on the 4 m grid can refill a neighbour's treads; this pass can
  // only push ground DOWN under each flight (to 0.15 m below the treads), so it cannot bury anything else.
  // Skips ground on OTHER flights' landing pads, so a lower neighbour can't sink someone else's landing.
  for (const [fl, pc] of all) T.lowerBelow(pc.x0, pc.z0, pc.x1, pc.z1, fl.w, pc.y0 - 0.15, pc.y1 - 0.15, undefined, 'sides');
  // Round 7 (A11): landings and the 2.2 m aprons get the same lower-only guarantee (0.15 / 0.1 m of slack absorbs terrain.finalize's
  // 0.1 m snap), so no grass can poke through any tread, landing or apron.
  for (const fl of flights) {
    for (const pc of fl.pieces) if (pc.type === 'landing') T.lowerBelow(pc.x0, pc.z0, pc.x1, pc.z1, fl.w + 0.3, pc.y0 - 0.15, pc.y1 - 0.15, undefined, 'sides');
    for (const [pi, pad] of fl.pads.entries()) {
      const k = Math.min(2.2, Math.hypot(pad.x1 - pad.x0, pad.z1 - pad.z0));
      const ax = pi === 0 ? pad.x1 - pad.dx * k : pad.x0, az = pi === 0 ? pad.z1 - pad.dz * k : pad.z0;
      const ex = ax + pad.dx * k, ez = az + pad.dz * k, Te = H(pi === 0 ? ax : ex, pi === 0 ? az : ez) + 0.04;
      pad.yo = Te < pad.y - 0.05 && Te > pad.y - 0.5 ? Te : pad.y; // apron outer end meets the ground it leads to (a path joining there has no step)
      const yA = pi === 0 ? pad.yo : pad.y, yB = pi === 0 ? pad.y : pad.yo;
      T.lowerBelow(ax, az, ex, ez, fl.w + 0.4, yA - 0.1, yB - 0.1);
    }
  }
  let bad = 0; for (const [fl, pc] of all) if (flightOvershoot(H, fl, pc) > 0) bad++;
  flightStats.buriedPieces = bad;
}


// Orchestrator (round 4b): flights that meet at a shared end must agree on its height. Planned one by one, chained OSM
// flights (e.g. the Tory cluster) put a 17.5 m landing on top of a 15.7 m one. For each pair of touching ends, shift
// whichever flight fits the terrain worse so the ends match (flights are rigid: rise and step count are kept).
function shiftFlight(fl, d) {
  for (const pc of fl.pieces) { pc.y0 += d; pc.y1 += d; }
  for (const p of fl.pads) p.y += d;
  fl.lowY += d; fl.highY += d;
}
function reconcileFlights(ctx) {
  const H = ctx.terrain.heightAt;
  const ends = (fl) => [{ fl, k: 0, x: fl.pads[0].x1, z: fl.pads[0].z1 }, { fl, k: 1, x: fl.pads[1].x0, z: fl.pads[1].z0 }];
  const misfit = (fl, d) => Math.abs(fl.lowY + d - H(fl.pads[0].x0, fl.pads[0].z0)) + Math.abs(fl.highY + d - H(fl.pads[1].x1, fl.pads[1].z1));
  const fixed = new Set(flights.filter(f => typeof f.id === 'string')); // photo features (fixed tops, e.g. library ramp) stay put
  for (let pass = 0; pass < 3; pass++) {
    const E = flights.flatMap(ends);
    for (let i = 0; i < E.length; i++) for (let j = i + 1; j < E.length; j++) {
      const a = E[i], b = E[j];
      if (a.fl === b.fl || Math.hypot(a.x - b.x, a.z - b.z) > 2.5) continue;
      const ya = a.k ? a.fl.highY : a.fl.lowY, yb = b.k ? b.fl.highY : b.fl.lowY, d = ya - yb;
      if (Math.abs(d) < 0.05) continue;
      // move b up by d, or a down by d; never move a flight already pinned by an earlier junction if avoidable
      const costB = misfit(b.fl, d) + (fixed.has(b.fl) ? 100 : 0), costA = misfit(a.fl, -d) + (fixed.has(a.fl) ? 100 : 0);
      if (costB <= costA) { shiftFlight(b.fl, d); fixed.add(b.fl); } else { shiftFlight(a.fl, -d); fixed.add(a.fl); }
      fixed.add(a.fl); fixed.add(b.fl);
      flightStats.reconciled = (flightStats.reconciled || 0) + 1;
    }
  }
}

let feats = [];
const skipped = [];
export async function prepare(ctx) {
  plans.length = 0; extraDecks.length = 0; station.ok = false; feats = []; skipped.length = 0; flights.length = 0; flightStats.n = 0; flightStats.worst = 0;
  if (ctx.params?.has?.('audit')) tagColliders(ctx.colliders);
  try { planStairs(ctx); } catch (e) { console.error('structures stairs', e); }
  try { planUnderpasses(ctx); } catch (e) { console.error('structures prepare', e); }
  try { planStation(ctx); } catch (e) { console.error('structures station', e); }
  try {
    const res = await fetch('data/features.json');
    if (res.ok) feats = (await res.json()).features || [];
  } catch (e) { /* features.json optional */ }
  try { prepareFeatures(ctx); } catch (e) { console.error('structures features prepare', e); }
  try { prepareBridges(ctx); } catch (e) { console.error('structures bridges prepare', e); }
  try { reconcileFlights(ctx); } catch (e) { console.error('structures flights reconcile', e); }
  try { carveFlights(ctx); } catch (e) { console.error('structures flights carve', e); }
  try { stationFinish(ctx); } catch (e) { console.error('structures station finish', e); }
  ctx.structures = { plans, feats, skipped, flights, flightStats, fenceStats, station, bridgeReport, audit: () => audit(ctx) }; // debug / other modules
}

// Round 7 (A11): locks.js re-cuts the canal chambers and flattens the bank stair tops after every prepare; re-assert the
// lower-only guarantee on those flights (narrow margin: never dent the lock aprons) so no grass pokes through the top treads.
export function afterPrepare(ctx) {
  const T = ctx.terrain;
  // round 8: later carves (stairs, paths) dented the bridge approaches filled in prepare: fill again, clear of the stairs
  const onStairs = (x, z) => flights.some(fl => fl.pieces.some(pc => segDist([x, z], [pc.x0, pc.z0], [pc.x1, pc.z1]) < fl.w / 2 + 2.5));
  for (const r of ctx.data.roads) BRIDGE_FILL[r.id]?.forEach((f, end) => f && fillApproach(T, underPaths(ctx.data), r, end, f[0], f[1], onStairs));
  for (const fl of flights) {
    for (const pc of fl.pieces) T.lowerBelow(pc.x0, pc.z0, pc.x1, pc.z1, fl.w + 0.3, pc.y0 - 0.15, pc.y1 - 0.15, 1.0, 'sides');
    for (const [pi, pad] of fl.pads.entries()) {
      const k = Math.min(2.2, Math.hypot(pad.x1 - pad.x0, pad.z1 - pad.z0));
      const ax = pi === 0 ? pad.x1 - pad.dx * k : pad.x0, az = pi === 0 ? pad.z1 - pad.dz * k : pad.z0;
      const yo = pad.yo ?? pad.y, yA = pi === 0 ? yo : pad.y, yB = pi === 0 ? pad.y : yo;
      T.lowerBelow(ax, az, ax + pad.dx * k, az + pad.dz * k, fl.w + 0.4, yA - 0.16, yB - 0.16, 0.6);
    }
  }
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
function planStairs(ctx) {
  for (const r of ctx.data.roads) {
    if (r.kind !== 'steps' || r.campusTunnel || r.tunnel) continue;
    if (r.id === 282079591) continue; // A6 owns the MacOdrum entrance steps
    if (LOCK_STEPS.has(r.id)) continue; // steps onto the Hartwells gate walkways: locks.js
    if (!(r.steps > 0) && r.pts.length > 3 && dist(r.pts[0], r.pts[r.pts.length - 1]) < 0.5) continue; // closed zero-step loop (1112174773): a ring of ramps, not a flight
    if (r.id === 29570485 && !noStation) continue;  // Nicol stairs into the station underpass: planStation()
    const p = r.pts[0]; if (Math.abs(p[0]) > 700 || Math.abs(p[1]) > 800) continue; // off campus
    planFlight(ctx, { id: r.id, pts: r.pts, width: r.width, steps: r.steps, incline: r.incline, covered: r.covered });
  }
}
const A6_OWNED = new Set(['macodrum-quad-ramp', 'macodrum-ramp-wall', 'quad-seating-steps']);
function prepareFeatures(ctx) {
  const H = ctx.terrain.heightAt;
  feats = feats.filter(f => {
    if (!f.pts || f.pts.length < 2) return false;
    // Round 7 (A6): the library NW plaza edge (broad steps, switchback ramp, limestone wall) is built from lidar by landmarks/core.js;
    // these three guessed features (straight ramp inside the plaza, seating tiers that dug pits + a shelf) are retired.
    if (A6_OWNED.has(f.id)) { skipped.push(f.id + ': built by core.js (lidar-derived plaza edge)'); return false; }
    const why = conflict(ctx, f);
    if (why) { skipped.push(f.id + ': ' + why); return false; }
    return true;
  });
  for (const f of feats) {
    const w = f.width || 2.5;
    if (f.kind === 'stairs') planFlight(ctx, { id: f.id, pts: f.pts, width: w, steps: f.steps, rise: f.rise || undefined });
    else if (f.kind === 'ramp') planFlight(ctx, { id: f.id, pts: f.pts, width: w, rise: f.rise || 0.3, ramp: true, topY: f.id === 'macodrum-quad-ramp' ? quadRampTop(H, f.pts) : undefined }); // round 6: library plaza level read from the (A6-reseated) terrain, not pinned
    else if (f.kind === 'seating_steps') planFlight(ctx, { id: f.id, pts: f.pts, width: w, steps: f.steps || 3, rise: (f.steps || 3) * (f.height || 0.4), noRail: true });
  }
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
    if (r.id === 29570197 && !noStation) continue; // station underpass: planStation()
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
    if (!best || best.f.type === 'path' || Math.abs(best.X[0]) > 700) continue; // Richcraft passage footways belong to A7
    const P0 = r.pts[0], P1 = r.pts[r.pts.length - 1];
    const am = unit(P0, P1), f = best.dir, X = best.X;
    const WW = 5.0;                       // wall-to-wall width; terrain carve is 2 m wider each side
    const sinT = Math.max(0.45, Math.abs(am[0] * f[1] - am[1] * f[0]));
    const S = (WW + 7) / sinT + 3;        // deck span along the rail/road
    const dlen = best.f.w + 1.6;          // deck length along the path
    const ya = H(X[0] - f[0] * (S / 2 + 2), X[1] - f[1] * (S / 2 + 2)), yb = H(X[0] + f[0] * (S / 2 + 2), X[1] + f[1] * (S / 2 + 2));
    const base = (ya + yb) / 2, deckTh = 0.8;
    const yp = base - deckTh - 3.0;       // 3.0 m clear under the deck
    // centre on the crossing, flat floor = deck length + 2 m each side (at least the OSM tunnel)
    const t = clamp((X[0] - P0[0]) * am[0] + (X[1] - P0[1]) * am[1], 0, dist(P0, P1));
    const C = [P0[0] + am[0] * t, P0[1] + am[1] * t];
    const hf = Math.max(dist(P0, P1) / 2, dlen / 2 + 2);
    const F0 = [C[0] - am[0] * hf, C[1] - am[1] * hf], F1 = [C[0] + am[0] * hf, C[1] + am[1] * hf];
    const E = clamp((base - yp) / 0.12, 10, 40);   // <= 12% ramps
    const A0 = [F0[0] - am[0] * E, F0[1] - am[1] * E], A1 = [F1[0] + am[0] * E, F1[1] + am[1] * E];
    const yA0 = Math.max(H(A0[0], A0[1]), yp), yA1 = Math.max(H(A1[0], A1[1]), yp);
    const cw = WW + 4;
    terrain.carveLine([A0, F0], cw, yA0, yp, 1.5);
    terrain.carveLine([F1, A1], cw, yp, yA1, 1.5);
    terrain.carveLine([F0, F1], cw, yp, yp, 1.5);
    plans.push({ way: r, W: WW, yp, S, X, f, ya, yb, base, deckTh, ftype: best.f.type, fw: best.f.w, A0, A1, F0, F1, P0, P1, yA0, yA1, E, hf, dlen });
  }
}

// ---------------------------------------------------------------- station underpass (round 5)
// Route (user): from the station the cycleway runs PARALLEL to the tracks sloping down, turns left (east) and passes
// under both tracks, then climbs out. OSM: 1223916707 + 29570197 (tunnel) + 1036402611, stairs 29570485 from Nicol.
function planStation(ctx) {
  if (noStation) return;
  const { data, terrain } = ctx, H = terrain.heightAt;
  const by = id => data.roads.find(r => r.id === id);
  const A = by(1223916707), T = by(29570197), B = by(1036402611), S = by(29570485);
  if (!A || !T || !B || !S) return;
  const vr = [...A.pts, ...T.pts.slice(1), ...B.pts.slice(1)];
  const near = (q) => { let bi = 0; vr.forEach((p, i) => { if (dist(p, q) < dist(vr[bi], q)) bi = i; }); return bi; };
  const iD0 = near([-14, 66]), iD1 = near([-16, 122]), iT0 = near([-6, 130]), iT1 = near([7, 131]), iJ = near([-10, 129]);
  const d = dens(vr, 2), cs = cum(d);
  const sOf = (q) => { let bi = 0; d.forEach((p, i) => { if (dist(p, q) < dist(d[bi], q)) bi = i; }); return cs[bi]; };
  const sD0 = sOf(vr[iD0]), sD1 = sOf(vr[iD1]), sA0 = sOf(vr[iT1]), sEnd = cs[cs.length - 1];
  // the two tracks crossing the tunnel segment (extended 6 m each side)
  const a0 = vr[iT0], a1 = vr[iT1], au = unit(a0, a1);
  const e0 = [a0[0] - au[0] * 6, a0[1] - au[1] * 6], e1 = [a1[0] + au[0] * 6, a1[1] + au[1] * 6];
  const decks = [];
  for (const r of data.rail) {
    if (r.tunnel || r.bridge) continue;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const h = segInter(e0, e1, r.pts[i], r.pts[i + 1]); if (!h) continue;
      const f = unit(r.pts[i], r.pts[i + 1]), X = [e0[0] + (e1[0] - e0[0]) * h.t, e0[1] + (e1[1] - e0[1]) * h.t];
      if (decks.some(k => dist(k.X, X) < 3)) continue;
      const Sd = 12, ya = H(X[0] - f[0] * (Sd / 2 + 2), X[1] - f[1] * (Sd / 2 + 2)), yb = H(X[0] + f[0] * (Sd / 2 + 2), X[1] + f[1] * (Sd / 2 + 2));
      decks.push({ X, f, S: Sd, ya, yb, fw: 6, ftype: 'rail', th: 0.8 });
    }
  }
  if (!decks.length) return;
  const base = decks.reduce((v, k) => v + (k.ya + k.yb) / 2, 0) / decks.length;
  const yp = base - 0.8 - 3.0;
  const gs = d.map(q => H(q[0], q[1]));
  const g0 = gs[d.findIndex((q, i) => cs[i] >= sD0)];
  const gEnd = gs[gs.length - 1];
  const prof = (s) => s <= sD0 ? 1e9 : s < sD1 ? g0 + (yp - g0) * (s - sD0) / (sD1 - sD0) : s <= sA0 ? yp : yp + (gEnd - yp) * (s - sA0) / (sEnd - sA0);
  const fy = d.map((q, i) => Math.min(gs[i], prof(cs[i])));
  const n = normals(d), HW = 1.9;
  const topL = d.map((q, i) => H(q[0] + n[i][0] * 3.2, q[1] + n[i][1] * 3.2)), topR = d.map((q, i) => H(q[0] - n[i][0] * 3.2, q[1] - n[i][1] * 3.2));
  // carve (8 m wide: grid is 4 m); walls (1.8 m thick brick blocks) hold the rest
  for (let i = 0; i < d.length - 1; i++) if (gs[i] - fy[i] > 0.05 || gs[i + 1] - fy[i + 1] > 0.05) terrain.carveLine([d[i], d[i + 1]], 8, fy[i], fy[i + 1], 1.5);
  // round 6: lidar relief leaves spikes inside the cut (visible between the rail decks): push every node within the passage down to the floor
  for (let i = 0; i < d.length - 1; i++) terrain.lowerBelow(d[i][0], d[i][1], d[i + 1][0], d[i + 1][1], 6.4, fy[i] - 0.1, fy[i + 1] - 0.1, undefined, 'sides');
  // stairs from in front of Nicol (OSM 29570485), full depth down to the path floor
  const hi = S.pts[S.pts.length - 1], rise = H(hi[0], hi[1]) - yp;
  planFlight(ctx, { id: S.id, pts: S.pts, width: 4, steps: Math.max(10, Math.round(rise / 0.17)), rise, incline: 'up', noRail: false });
  const fl = flights[flights.length - 1];
  let arm = null;
  if (fl && fl.id === S.id) {
    const J = vr[iJ], Bp = [fl.pads[0].x0, fl.pads[0].z0];
    const ad = dens([J, Bp], 1.5), an = normals(ad);
    arm = { d: ad, n: an, J, B: Bp, topL: ad.map((q, i) => H(q[0] + an[i][0] * 3.0, q[1] + an[i][1] * 3.0)), topR: ad.map((q, i) => H(q[0] - an[i][0] * 3.0, q[1] - an[i][1] * 3.0)) };
    terrain.carveLine([J, Bp], 8, yp, yp, 1.5);
    terrain.lowerBelow(J[0], J[1], Bp[0], Bp[1], 6.4, yp - 0.1, yp - 0.1, undefined, 'sides');
    terrain.lowerBelow(J[0], J[1], J[0], J[1], 6.4, yp - 0.1, yp - 0.1); // the junction itself
  }
  Object.assign(station, { ok: true, d, cs, n, fy, gs, topL, topR, arm, yp, decks, HW, sD0, sD1, sA0, sEnd, vr, descent: (g0 - yp) / (sD1 - sD0), ascent: (gEnd - yp) / (sEnd - sA0), rise });
  extraDecks.push(...decks);
}
// Round 6: the Nicol stair foot pad (carveFlights, runs after planStation) sits ~0.3 m above the arm floor and pushed terrain up
// inside the walls at the bend. Re-seat after it: the arm floor ramps from the passage floor to the pad, and the ground
// inside the arm / junction is lowered to just under that floor.
function stationFinish(ctx) {
  if (!station.ok || !station.arm) return;
  const T = ctx.terrain, { arm, yp } = station, fl = flights.find(f => f.id === 29570485);
  const padY = fl ? fl.pads[0].y : yp;
  const cs = cum(arm.d), tot = cs[cs.length - 1] || 1;
  station.armY = arm.d.map((q, i) => yp + (padY - yp) * (cs[i] / tot));
  for (let i = 0; i < arm.d.length - 1; i++) T.lowerBelow(arm.d[i][0], arm.d[i][1], arm.d[i + 1][0], arm.d[i + 1][1], 4.4, station.armY[i] - 0.1, station.armY[i + 1] - 0.1, 1.2, 'sides');
  T.lowerBelow(arm.J[0], arm.J[1], arm.J[0], arm.J[1], 4.4, yp - 0.1, yp - 0.1, 1.5);
}
function unit(a, b) { const L = dist(a, b) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; }

// ---------------------------------------------------------------- round 6: bridge deck profile from lidar (prepare + build)
// ctx.surface.bridges[id] = {s, y}: lidar first-surface deck heights every 2 m (trees / post-2020 bridges make it noisy).
// Robust fit: median filter, polynomial (deg 2, deg 3 if poor) with iterative >0.8 m rejection; needs >=60% inliers AND
// real clearance over the DTM, else the deck falls back to a straight line between the end ground heights.
const KEEP_BRIDGES = new Set([130298110, 304600802, 1331404969]); // Campus Ave bridge: the user likes it, unchanged
const bridgeReport = [];
// Bridges built after the 2020 lidar: deck ends set to their approach paths (abutment fill), cambered span.
// 1119504204 Rideau River Active Transportation Bridge (opened 2024, 65 m steel): approach cycleways at 3.5-3.6 m (south,
// Vincent Massey Park) and 4.7-4.9 m (north, Carleton); river 1.8 m. OSM's way starts at the water's edge (2.3 m).
// ends: approach ground height per end (null = keep), fill: embankment length beyond each end (default 6 m)
// 43932582 O-Train over the Rideau: the DTM drops to 6 m at the south abutment (bridge removed by the lidar ground filter),
// which made the deck dive 3.7 m (12 % grade) and the approach track dip in a V; real track is level at ~12 m to 76735454.
const BRIDGE_OVERRIDE = { 1119504204: { ends: [3.6, 4.8], camber: 1.2 }, 43932582: { ends: [12.0, null], fill: [24, 0], back: -1, blend: 2 } }; // back/blend: keep the fill off the Rideau River Eastern Pathway passing under the south end
function solveLin(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    if (Math.abs(A[i][i]) < 1e-12) return null;
    for (let k = i + 1; k < n; k++) { const f = A[k][i] / A[i][i]; for (let j = i; j < n; j++) A[k][j] -= f * A[i][j]; b[k] -= f * b[i]; }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let v = b[i]; for (let j = i + 1; j < n; j++) v -= A[i][j] * x[j]; x[i] = v / A[i][i]; }
  return x;
}
function polyFit(u, y, idx, deg) {
  const m = deg + 1, A = Array.from({ length: m }, () => new Array(m).fill(0)), b = new Array(m).fill(0);
  for (const i of idx) for (let r = 0; r < m; r++) { b[r] += y[i] * u[i] ** r; for (let c = 0; c < m; c++) A[r][c] += u[i] ** (r + c); }
  return solveLin(A, b);
}
const polyEv = (c, u) => c.reduce((v, k, i) => v + k * u ** i, 0);
function medianFilter(a, k) { return a.map((_, i) => { const w = a.slice(Math.max(0, i - k), i + k + 1).sort((p, q) => p - q); return w[w.length >> 1]; }); }
function polyAtArc(pts, s, d) {
  let i = 0; while (i < s.length - 2 && s[i + 1] < d) i++;
  const t = clamp((d - s[i]) / ((s[i + 1] - s[i]) || 1), 0, 1);
  return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
}
function lidarDeck(surface, r, H) {
  const b = surface && surface.bridges && surface.bridges[String(r.id)];
  if (!b || b.s.length < 6) return { ok: false, reason: b ? 'fewer than 6 lidar samples' : 'no lidar samples (post-2020 or not covered)', pits: [] };
  const rs = cum(r.pts), L = rs[rs.length - 1], n = b.s.length;
  const ym = medianFilter(b.y, 2), u = b.s.map(d => d / L);
  const gnd = b.s.map(d => { const q = polyAtArc(r.pts, rs, Math.min(d, L)); return H(q[0], q[1]); });
  // pits: lidar surface well below the DTM (lock chambers): terrain gets cut down to it
  const pits = ym.map((y, i) => (gnd[i] - y > 1.5 && b.s[i] > 2 && b.s[i] < L - 2) ? i : -1).filter(i => i >= 0);
  let idx, c;
  const run = (dg) => {
    idx = [...Array(n).keys()]; c = null;
    for (let it = 0; it < 4; it++) {
      const cc = polyFit(u, ym, idx, dg); if (!cc) break; c = cc;
      const next = []; for (let i = 0; i < n; i++) if (Math.abs(ym[i] - polyEv(c, u[i])) < 0.8) next.push(i);
      if (next.length < 4) break; idx = next;
    }
  };
  const rms = () => Math.sqrt(idx.reduce((v, i) => v + (ym[i] - polyEv(c, u[i])) ** 2, 0) / (idx.length || 1));
  let deg = 2; run(2);
  if (c && rms() > 0.35) { deg = 3; run(3); }
  if (!c) return { ok: false, reason: 'fit failed', pits };
  const inl = []; for (let i = 0; i < n; i++) if (Math.abs(ym[i] - polyEv(c, u[i])) < 0.8) inl.push(i);
  const share = inl.length / n, clear = inl.reduce((v, i) => v + (ym[i] - gnd[i]), 0) / (inl.length || 1);
  const res = { share, n, deg, rms: rms(), clear, pits, ym, bs: b.s, inl, L };
  if (share < 0.6) return { ...res, ok: false, reason: 'only ' + Math.round(share * 100) + '% of lidar samples agree (trees / clutter)' };
  if (clear < 0.8) return { ...res, ok: false, reason: 'lidar reads the ground (mean clearance ' + clear.toFixed(1) + ' m): not a measured deck' };
  const cf = c.slice();
  return { ...res, ok: true, f: (d) => polyEv(cf, clamp(d / L, 0, 1)) };
}
function bridgeDims(r, type) {
  const kind = type === 'rail' ? 'rail' : CAR.has(r.kind) ? 'road' : (r.surface === 'wood' || /Locks/i.test(r.name || '')) ? 'wood' : 'path';
  const w0 = type === 'rail' ? 5.4 : (r.width || (kind === 'road' ? 6 : 2.5));
  return { kind, w: w0 + (kind === 'road' ? 0.8 : 0.6) };
}
// Deck heights along the (densified) way. Lidar mode: robust fit, then both ends pinned to the approach ground
// (blend length |delta| / 12 %, 8 m min, 40 % of the span max). Fallback: straight line between end grounds, never below ground.
function bridgeProfile(r, type, H, surface) {
  // the deck starts OFF = 2.5 m before / ends 2.5 m after the way ends, so it meets the approach ground beyond any cliff the DTM
  // has at the exact way end (Bronson: 1.9 m drop in the last 2 m)
  const OFF = 2.5, base = dens(r.pts, 6), ua = unit(base[1], base[0]), ub = unit(base[base.length - 2], base[base.length - 1]);
  const pts = [[base[0][0] + ua[0] * OFF, base[0][1] + ua[1] * OFF], ...base, [base[base.length - 1][0] + ub[0] * OFF, base[base.length - 1][1] + ub[1] * OFF]];
  const s = cum(pts), L = s[s.length - 1];
  const lid = lidarDeck(surface, r, H);
  const e0 = H(pts[0][0], pts[0][1]), e1 = H(pts[pts.length - 1][0], pts[pts.length - 1][1]);
  const ys = new Array(pts.length), blend = [0, 0];
  if (lid.ok) {
    const raw = s.map(d => lid.f(d - OFF));
    const dl0 = e0 - raw[0], dl1 = e1 - raw[raw.length - 1];
    const T0 = clamp(Math.abs(dl0) / 0.12, 8, 0.4 * L), T1 = clamp(Math.abs(dl1) / 0.12, 8, 0.4 * L);
    blend[0] = T0; blend[1] = T1;
    for (let i = 0; i < pts.length; i++) {
      const w0 = Math.max(0, 1 - s[i] / T0), w1 = Math.max(0, 1 - (L - s[i]) / T1);
      let y = raw[i] + dl0 * w0 + dl1 * w1;
      if (w0 > 0 || w1 > 0) y = Math.max(y, H(pts[i][0], pts[i][1]) + 0.05); // never buried inside the blend zones
      ys[i] = y;
    }
  } else {
    const cam = BRIDGE_OVERRIDE[r.id]?.camber || 0;
    for (let i = 0; i < pts.length; i++) { const t = s[i] / L; ys[i] = Math.max(e0 + (e1 - e0) * t + cam * 4 * t * (1 - t), H(pts[i][0], pts[i][1]) + 0.05); }
  }
  ys[0] = e0; ys[pts.length - 1] = e1;
  return { pts, s, L, ys, lid, e0, e1, blend, off: OFF };
}
function bridgeThick(kind, type, L) { return kind === 'road' ? 1.0 : (type === 'rail' && L > 40) ? 0.6 : 0.5; }
// Round 8: vehicle bridge approaches. The bare-earth lidar removes the bridge and leaves the abutment face in the road
// (Bronson over Colonel By drops 5 m before its deck). Fill outward from each way end to the lidar deck height:
// [height at the end, metres until it eases back into the terrain] per end (null = terrain already meets the deck).
const BRIDGE_FILL = { 76421025: [[13.4, 30], [10.6, 24]], 76421407: [[10.6, 24], [13.4, 28]], 130298110: [[9.7, 10], [10.35, 10]] };
function fillApproach(terrain, paths, r, end, Y, F, skip) {
  const H = terrain.heightAt, b = terrain.bounds, c = terrain.cell;
  const p = end ? r.pts[r.pts.length - 1] : r.pts[0], q = end ? r.pts[r.pts.length - 2] : r.pts[1], u = unit(q, p);
  const flat = (r.width || 8) / 2 + 2, side = 6, far = H(p[0] + u[0] * F, p[1] + u[1] * F), R = F + flat + side;
  // footways that pass under the bridge end (well below the deck) keep their ground: never fill them in
  const under = (x, z) => H(x, z) < Y - 2.5 && paths.some(w => w.pts.some((q, i) => i && segDist([x, z], w.pts[i - 1], q) < 3.5));
  const nodes = [];
  for (let x = b.x0 + Math.floor((p[0] - R - b.x0) / c) * c; x <= p[0] + R; x += c) for (let z = b.z0 + Math.floor((p[1] - R - b.z0) / c) * c; z <= p[1] + R; z += c) {
    const a = (x - p[0]) * u[0] + (z - p[1]) * u[1], v = Math.abs((x - p[0]) * u[1] - (z - p[1]) * u[0]);
    if (a < -3 || a > F || v > flat + side || skip?.(x, z) || under(x, z)) continue;
    const t = Y + (far - Y) * clamp(a / F, 0, 1), k = clamp((flat + side - v) / side, 0, 1), h = H(x, z);
    if (t > h) nodes.push([x, z, h + (t - h) * k]);
  }
  for (const [x, z, y] of nodes) terrain.flatten([[x - 0.5, z - 0.5], [x + 0.5, z - 0.5], [x + 0.5, z + 0.5], [x - 0.5, z + 0.5]], y);
}
const underPaths = data => data.roads.filter(r => (r.kind === 'footway' || r.kind === 'path' || r.kind === 'cycleway') && !r.bridge && !r.tunnel && !r.campusTunnel);
function prepareBridges(ctx) {
  const { data, terrain } = ctx, H = terrain.heightAt;
  bridgeReport.length = 0;
  const ways = [...data.roads.filter(r => r.bridge && !r.kind.startsWith('waterway_') && r.kind !== 'steps' && !r.campusTunnel && r.pts.length >= 2).map(r => [r, 'road']),
    ...data.rail.filter(r => r.bridge && r.pts.length >= 2).map(r => [r, 'rail'])];
  for (const [r, type] of ways) if (type === 'road') BRIDGE_FILL[r.id]?.forEach((f, end) => f && fillApproach(terrain, underPaths(data), r, end, f[0], f[1]));
  for (const [r, type] of ways) {
    if (KEEP_BRIDGES.has(r.id) || LOCK_WAYS.has(r.id)) continue;
    const ov = BRIDGE_OVERRIDE[r.id];
    if (ov) for (const end of [0, 1]) { // abutment fill: the approach ground meets the deck end
      if (ov.ends[end] == null) continue;
      const p = end ? r.pts[r.pts.length - 1] : r.pts[0], q = end ? r.pts[r.pts.length - 2] : r.pts[1], u = unit(q, p), F = ov.fill?.[end] || 6;
      terrain.carveLine([[p[0] + u[0] * F, p[1] + u[1] * F], [p[0] - u[0] * (ov.back ?? 1.5), p[1] - u[1] * (ov.back ?? 1.5)]], (r.width || 3) + 3, ov.ends[end], ov.ends[end], ov.blend ?? 4);
    }
    const P = bridgeProfile(r, type, H, ctx.surface), { kind, w } = bridgeDims(r, type), thick = bridgeThick(kind, type, P.L);
    let lowered = 0;
    if (P.lid.ok) {
      for (let i = 0; i < P.pts.length - 1; i++) {
        if (P.s[i] < 7 || P.s[i + 1] > P.L - 7) continue;
        const mx = (P.pts[i][0] + P.pts[i + 1][0]) / 2, mz = (P.pts[i][1] + P.pts[i + 1][1]) / 2;
        if ((P.ys[i] + P.ys[i + 1]) / 2 - thick - H(mx, mz) < 1.5) continue; // lidar shows no clearance here
        terrain.lowerBelow(P.pts[i][0], P.pts[i][1], P.pts[i + 1][0], P.pts[i + 1][1], w, P.ys[i] - thick - 0.8, P.ys[i + 1] - thick - 0.8, undefined, 'sides');
        lowered++;
      }
    } else if (P.lid.pits && P.lid.pits.length) { // lock chambers: cut the DTM down to the lidar water / floor surface
      const rs = cum(r.pts);
      for (const k of P.lid.pits) {
        const q = polyAtArc(r.pts, rs, P.lid.bs[k]);
        terrain.lowerBelow(q[0], q[1], q[0], q[1], w + 1, P.lid.ym[k] - 0.3, P.lid.ym[k] - 0.3);
        lowered++;
      }
    }
    bridgeReport.push({ id: r.id, name: r.name || r.kind, type, mode: P.lid.ok ? 'lidar' : 'ends', reason: P.lid.reason || '', share: P.lid.share, n: P.lid.n, deg: P.lid.deg, rms: P.lid.rms, clear: P.lid.clear, blend: P.blend.map(v => +v.toFixed(0)), lowered, L: +P.L.toFixed(0) });
  }
}

// ---------------------------------------------------------------- build
export function build(ctx) {
  const { scene, data, colliders, terrain } = ctx, H = terrain.heightAt;
  for (const k in buckets) delete buckets[k];
  keepOut = null; fenceStats.data = 0; fenceStats.drawn = 0; brickGeos.length = 0;
  const guard = (name, fn) => { try { fn(); } catch (e) { console.error('structures: ' + name, e); } };

  plans.forEach((p, i) => guard('underpass ' + i, () => underpass(p)));
  guard('station underpass', stationBuild);
  const carBridges = data.roads.filter(r => r.bridge && CAR.has(r.kind) && r.pts.length >= 2);
  const onRoadDeck = r => !CAR.has(r.kind) && dens(r.pts, 2).every(q => carBridges.some(c => c.pts.some((a, i) => i && segDist(q, c.pts[i - 1], a) < (c.width || 6) / 2 + 0.3)));
  const sidewalks = [];
  [...data.roads.entries()].sort((a, b) => CAR.has(b[1].kind) - CAR.has(a[1].kind)).forEach(([i, r]) => {
    if (r.bridge && !r.kind.startsWith('waterway_') && r.kind !== 'steps' && !r.campusTunnel && r.pts.length >= 2) {
      if (onRoadDeck(r)) sidewalks.push(r); else guard('bridge ' + i, () => bridge(r, 'road'));
    }
  });
  for (const r of sidewalks) guard('sidewalk ' + r.id, () => { // painted pale strip, flush with the road deck
    const pts = dens(r.pts, 2), L = offsetLine(pts, 0.9), R = offsetLine(pts, -0.9), pos = [];
    const P = q => { let y = -1e9; for (const f of ctx.floors) if (f.kind === 'bridge' && inRing(q[0], q[1], f.ring)) y = Math.max(y, f.heightAt(q[0], q[1])); return y < -1e8 ? null : [q[0], y + 0.012, q[1]]; };
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = P(L[i]), b = P(L[i + 1]), c = P(R[i + 1]), d = P(R[i]);
      if (a && b && c && d) pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); put('path', g);
  });
  data.rail.forEach((r, i) => { if (r.bridge && r.pts.length >= 2) guard('rail bridge ' + i, () => bridge(r, 'rail')); });
  guard('mm_bridge', mmBridges);
  guard('portals', portals);
  data.barriers.forEach((b, i) => guard('barrier ' + i, () => barrier(b)));
  feats.forEach(f => guard('feature ' + f.id, () => feature(f)));
  guard('slope walls', slopeWalls);
  flights.forEach((fl, i) => guard('flight ' + i, () => flightBuild(fl))); // after the features: snapTop() looks for their plaza floors

  // ---- merge + add (round 8): a few materials; each bucket's colour is baked into vertex colours so look-alikes share one mesh
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, ...o });
  const flat = (o) => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, ...o });
  const concrete = std(pbr('concrete', { roughness: 0.93 }));
  const asphalt = std({ ...pbr('asphalt', { roughness: 0.95 }), polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  asphalt.color.setRGB(1 / 0.078, 1 / 0.078, 1 / 0.082); // the tile's mean: texture = detail only, vertex colour = ground.js road colour
  const mats = { concrete, asphalt, steel: std({ roughness: 0.42, metalness: 0.65 }), wood: std({ roughness: 0.9 }), dark: flat(),
    mesh: std({ roughness: 0.6, metalness: 0.5, transparent: true, opacity: 0.38, depthWrite: false }) };
  const BUCKET = { // bucket -> [material, colour]
    conc: ['concrete', COLORS.conc], concDark: ['concrete', COLORS.concDark], wallDark: ['concrete', COLORS.wallDark], wallBack: ['concrete', '#8a8a86'],
    riser: ['concrete', COLORS.riser], tread: ['concrete', COLORS.tread], nosing: ['concrete', '#e4e1d8'], limestone: ['concrete', COLORS.limestone],
    stone: ['concrete', COLORS.stone], brick: ['concrete', COLORS.brick], soffit: ['concrete', COLORS.soffit], path: ['concrete', COLORS.path],
    asphalt: ['asphalt', '#5c5e62'], ballast: ['asphalt', COLORS.ballast], metal: ['steel', COLORS.metal], steel: ['steel', '#56616d'], rail: ['steel', '#0c0d0f'],
    wood: ['wood', COLORS.wood], black: ['dark', '#08080a'], tunnel: ['dark', null], tunnel_joint: ['dark', '#0c0c0e'], mesh: ['mesh', '#70767c'],
  };
  const groups = {};
  for (const k in buckets) {
    const [mk, colour] = BUCKET[k] || ['concrete', COLORS.conc], c = colour && new THREE.Color(colour);
    for (const g of buckets[k]) {
      const n = g.attributes.position.count;
      if (c) { const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
      if (mk === 'dark') g.deleteAttribute('normal');
      else { // metre UVs from the dominant normal axis (textures repeat every few metres)
        const p = g.attributes.position, nm = g.attributes.normal, uv = new Float32Array(n * 2);
        for (let i = 0; i < n; i++) {
          const ax = Math.abs(nm.getX(i)), ay = Math.abs(nm.getY(i)), az = Math.abs(nm.getZ(i));
          uv[i * 2] = ay >= ax && ay >= az ? p.getX(i) : ax > az ? p.getZ(i) : p.getX(i);
          uv[i * 2 + 1] = ay >= ax && ay >= az ? p.getZ(i) : p.getY(i);
        }
        g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      }
      (groups[mk] ||= []).push(g);
    }
  }
  if (brickGeos.length) {
    const g = mergeGeometries(brickGeos.map(x => x.index ? x.toNonIndexed() : x), false);
    if (g) { const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: brickTexture(), roughness: 0.95, side: THREE.DoubleSide })); m.name = 'structures-brickwall'; m.receiveShadow = true; scene.add(m); }
    brickGeos.forEach(x => x.dispose());
  }
  for (const k in groups) {
    const g = mergeGeometries(groups[k], false);
    if (!g) { console.error('structures: could not merge ' + k); continue; }
    const m = new THREE.Mesh(g, mats[k]); // chunk.js tiles these after build
    m.name = 'structures-' + k;
    m.castShadow = k === 'concrete' || k === 'steel' || k === 'wood'; m.receiveShadow = k !== 'mesh';
    scene.add(m);
    groups[k].forEach(x => x.dispose());
  }

  // ============================================================ stairs (round 4: embedded flights)
  // Round 7 (A11): another module's floor (a podium / plaza registered earlier) can sit right at a flight's top. Where it is within
  // +/-0.5 m of the top tread, stretch the flight so it arrives exactly on that floor (rise per step stays <= 0.2 m).
  function snapTop(fl) {
    const hi = fl.pads[1], last = fl.pieces[fl.pieces.length - 1];
    const Ll = Math.hypot(last.x1 - last.x0, last.z1 - last.z0) || 1, ux = (last.x1 - last.x0) / Ll, uz = (last.z1 - last.z0) / Ll;
    let best = null, edge = null;
    for (let u = Ll * 0.3; u <= Ll + 1.4; u += 0.1) { // walk the centreline: the first other-module floor near the top height
      const x = last.x0 + ux * u, z = last.z0 + uz * u;
      for (const f of ctx.floors) {
        if (f.kind === 'stairs' || !inRing(x, z, f.ring)) continue;
        const h = f.heightAt(x, z);
        if (h > fl.highY - 0.5 && h < fl.highY + 0.5 && (best === null || h > best)) { best = h; if (edge === null) edge = u; }
      }
      if (edge !== null && u > edge + 0.5) break;
    }
    if (best === null) return;
    const steps = fl.pieces.reduce((a, pc) => a + (pc.type === 'flight' ? pc.ns : 0), 0), rise = best - fl.lowY;
    if (rise < 0.2) return;
    const trunc = edge !== null && edge < Ll - 0.3 && last.type === 'flight' && edge >= Math.max(0.26 * last.ns, 0.5 * Ll);
    if (steps && rise / steps > 0.2) return;
    if (Math.abs(best - fl.highY) < 0.02 && !trunc) return;
    const k = rise / (fl.highY - fl.lowY);
    for (const pc of fl.pieces) { pc.y0 = fl.lowY + (pc.y0 - fl.lowY) * k; pc.y1 = fl.lowY + (pc.y1 - fl.lowY) * k; }
    if (trunc) { last.x1 = last.x0 + ux * edge; last.z1 = last.z0 + uz * edge; hi.x0 = last.x1; hi.z0 = last.z1; hi.skip = true; } // the flight ends where the podium begins
    hi.y = best; fl.highY = best; fl.rise = rise; fl.snapped = (fl.snapped || 0) + 1; if (trunc) fl.truncated = +edge.toFixed(2);
  }
  function flightBuild(fl) {
    guard('snapTop', () => snapTop(fl));
    const w = fl.w, hw = w / 2, railed = fl.rise > 0.4 && !fl.noRail;
    fl.walls = [];
    for (const pc of fl.pieces) {
      const ls = Math.hypot(pc.x1 - pc.x0, pc.z1 - pc.z0); if (ls < 0.2) continue;
      const dx = (pc.x1 - pc.x0) / ls, dz = (pc.z1 - pc.z0) / ls, phi = -Math.atan2(dz, dx), sx = -dz, sz = dx;
      const { x0, z0, y0, y1 } = pc, R = y1 - y0;
      let gmin = 1e9;
      for (let k = 0; k <= 4; k++) for (const o of [-hw - 0.4, 0, hw + 0.4]) gmin = Math.min(gmin, H(x0 + dx * ls * k / 4 + sx * o, z0 + dz * ls * k / 4 + sz * o));
      const base = Math.min(Math.min(y0, y1) - 0.5, gmin - 0.3);
      if (pc.type !== 'flight') {
        prof('tread', [[0, base], [ls, base], [ls, y1], [0, y0]], w, 0, x0, z0, phi);
      } else {
        // solid stepped mass (dark risers), a light tread plate per step that overhangs the riser, and a pale nosing line on its front edge
        const ns = pc.ns, ys = i => y0 + R * i / ns, prf = [[0, base], [ls, base], [ls, ys(ns)]];
        for (let i = ns - 1; i >= 0; i--) { prf.push([ls * i / ns, ys(i + 1)]); if (i > 0) prf.push([ls * i / ns, ys(i)]); }
        prf.push([0, ys(0)]);
        prof('riser', prf.filter((p, i) => i === 0 || Math.hypot(p[0] - prf[i - 1][0], p[1] - prf[i - 1][1]) > 1e-4), w, 0, x0, z0, phi);
        for (let i = 0; i < ns; i++) {
          const u0 = ls * i / ns, u1 = ls * (i + 1) / ns, yt = ys(i + 1);
          prof('tread', [[u0 - 0.035, yt], [u1, yt], [u1, yt + 0.05], [u0 - 0.035, yt + 0.05]], w + 0.02, 0, x0, z0, phi);
          { const hn = w / 2 + 0.01, P = (u, o, y) => [x0 + dx * u + sx * o, y, z0 + dz * u + sz * o], a = u0 - 0.037, b = u0 + 0.06, y = yt + 0.056; // nosing: top stripe + front lip
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute([...P(a, -hn, y), ...P(a, hn, y), ...P(b, hn, y), ...P(a, -hn, y), ...P(b, hn, y), ...P(b, -hn, y), ...P(a, -hn, y - 0.04), ...P(a, hn, y - 0.04), ...P(a, hn, y), ...P(a, -hn, y - 0.04), ...P(a, hn, y), ...P(a, -hn, y)], 3));
            g.computeVertexNormals(); put('nosing', g); }
        }
      }
      // cheek / retaining walls (0.24 thick, pale cap): top = max(pitch + 0.32, ground beside + 0.06), bottom below both
      const m = Math.max(2, Math.ceil(ls / 1.2));
      for (const sg of [-1, 1]) {
        const line = [], yb = [], yt = [], pit = [];
        for (let k = 0; k <= m; k++) {
          const t = k / m, px = x0 + dx * ls * t + sx * sg * (hw + 0.12), pz = z0 + dz * ls * t + sz * sg * (hw + 0.12);
          const pitch = y0 + R * t, gs = Math.max(H(px + sx * sg * 1.6, pz + sz * sg * 1.6), H(px + sx * sg * 0.5, pz + sz * sg * 0.5), H(px, pz));
          line.push([px, pz]); pit.push(pitch); yt.push(Math.max(pitch + 0.32, gs + 0.06)); yb.push(Math.min(pitch - 0.6, gs - 0.3));
        }
        strip('conc', line, yb, yt, 0.12);
        strip('nosing', line, yt, yt.map(v => v + 0.05), 0.17);
        fl.walls.push({ line, yt });
        if (railed) { // black steel handrail on the wall: top rail 1.0 m above the pitch line, mid rail, posts at each sample
          for (let k = 0; k <= m; k++) {
            if (yt[k] > pit[k] + 0.8) continue; // wall is a retaining bank here: nothing to hold
            bar('rail', line[k][0], yt[k] + 0.02, line[k][1], line[k][0], pit[k] + 1.0, line[k][1], 0.05);
            if (k < m && yt[k + 1] <= pit[k + 1] + 0.8) {
              bar('rail', line[k][0], pit[k] + 1.0, line[k][1], line[k + 1][0], pit[k + 1] + 1.0, line[k + 1][1], 0.06);
              bar('rail', line[k][0], pit[k] + 0.62, line[k][1], line[k + 1][0], pit[k + 1] + 0.62, line[k + 1][1], 0.035);
            }
          }
        }
      }
      if (railed && w > 3) { // centre rail on wide flights
        const mc = Math.max(1, Math.round(ls / 2.4));
        for (let k = 0; k <= mc; k++) {
          const t = k / mc, px = x0 + dx * ls * t, pz = z0 + dz * ls * t, py = y0 + R * t;
          bar('rail', px, py - 0.02, pz, px, py + 1.0, pz, 0.05);
          if (k < mc) { const t2 = (k + 1) / mc; bar('rail', px, py + 1.0, pz, x0 + dx * ls * t2, y0 + R * t2 + 1.0, z0 + dz * ls * t2, 0.06); }
        }
      }
      if (fl.covered) {
        slab('steel', x0, z0, pc.x1, pc.z1, y0 + 2.7, y1 + 2.7, w + 1.0, 0.14);
        for (const sg of [-1, 1]) for (const [px, pz, yy] of [[x0, z0, y0], [pc.x1, pc.z1, y1]])
          bar('steel', px + sx * sg * (hw + 0.3), yy, pz + sz * sg * (hw + 0.3), px + sx * sg * (hw + 0.3), yy + 2.7, pz + sz * sg * (hw + 0.3), 0.12);
      }
      const ring = [[x0 + sx * hw, z0 + sz * hw], [pc.x1 + sx * hw, pc.z1 + sz * hw], [pc.x1 - sx * hw, pc.z1 - sz * hw], [x0 - sx * hw, z0 - sz * hw]];
      const half = pc.type === 'flight' ? R / pc.ns / 2 : 0;
      ctx.floors.push({ ring, kind: 'stairs', heightAt: (x, z) => y0 + R * clamp(((x - x0) * dx + (z - z0) * dz) / ls, 0, 1) + half });
    }
    // bends: consecutive pieces are rectangles, so the outer side of a bend has a wedge hole. Fill it with a level prism (mass + floor
    // + a short cheek wall) at the joint height so the player never falls through the corner.
    for (let i = 0; i + 1 < fl.pieces.length; i++) {
      const a = fl.pieces[i], b = fl.pieces[i + 1];
      const la = Math.hypot(a.x1 - a.x0, a.z1 - a.z0), lb = Math.hypot(b.x1 - b.x0, b.z1 - b.z0); if (la < 0.2 || lb < 0.2) continue;
      const da = [(a.x1 - a.x0) / la, (a.z1 - a.z0) / la], db = [(b.x1 - b.x0) / lb, (b.z1 - b.z0) / lb];
      if (Math.abs(da[0] * db[1] - da[1] * db[0]) < 0.06) continue; // straight enough
      const V = [a.x1, a.z1], yj = a.y1;
      const inPiece = (q, pc, l, d) => { const u = (q[0] - pc.x0) * d[0] + (q[1] - pc.z0) * d[1], v = -(q[0] - pc.x0) * d[1] + (q[1] - pc.z0) * d[0]; return u > -0.01 && u < l + 0.01 && Math.abs(v) < hw - 0.01; };
      for (const sg of [-1, 1]) {
        const A = [V[0] - da[1] * hw * sg, V[1] + da[0] * hw * sg], B = [V[0] - db[1] * hw * sg, V[1] + db[0] * hw * sg];
        const cen = [(V[0] + A[0] + B[0]) / 3, (V[1] + A[1] + B[1]) / 3];
        if (inPiece(cen, a, la, da) || inPiece(cen, b, lb, db)) continue; // inner side of the bend: already covered
        const tri = [V, A, B];
        const g = new THREE.ExtrudeGeometry(new THREE.Shape(tri.map(q => new THREE.Vector2(q[0], -q[1]))), { depth: 1.0, bevelEnabled: false });
        g.rotateX(-Math.PI / 2); g.translate(0, yj - 1.0, 0); // same extrude trick as buildings: footprint at y = 0, height along +y
        put('tread', g);
        ctx.floors.push({ ring: tri, kind: 'stairs', heightAt: () => yj });
        const Aw = [V[0] - da[1] * (hw + 0.12) * sg, V[1] + da[0] * (hw + 0.12) * sg], Bw = [V[0] - db[1] * (hw + 0.12) * sg, V[1] + db[0] * (hw + 0.12) * sg];
        strip('conc', [Aw, Bw], [yj - 0.6, yj - 0.6], [yj + 0.32, yj + 0.32], 0.12);
        strip('nosing', [Aw, Bw], [yj + 0.32, yj + 0.32], [yj + 0.37, yj + 0.37], 0.17);
      }
    }
    // level aprons (2 m) straight out from the bottom step and past the top step
    for (const pad of fl.pads) {
      if (pad.skip) continue;
      const len = Math.hypot(pad.x1 - pad.x0, pad.z1 - pad.z0), k = Math.min(2.2, len), phi = -Math.atan2(pad.dz, pad.dx);
      const ax = pad.x0 === pad.x1 && pad.z0 === pad.z1 ? pad.x0 : (pad === fl.pads[0] ? pad.x1 - pad.dx * k : pad.x0);
      const az = pad === fl.pads[0] ? pad.z1 - pad.dz * k : pad.z0;
      const ab = Math.min(pad.y - 0.8, H(ax, az) - 0.4, H(ax + pad.dx * k, az + pad.dz * k) - 0.4);
      // the apron's outer end meets the ground it leads to (when that is up to 0.9 m lower), so a path joining here has no step
      const low = pad === fl.pads[0];
      const yo = Math.min(pad.yo ?? pad.y, pad.y);
      const yA = low ? yo : pad.y, yB = low ? pad.y : yo; // height at u = 0 (x0 side) and u = k
      prof('tread', [[0, Math.min(ab, yA - 0.3)], [k, Math.min(ab, yB - 0.3)], [k, yB], [0, yA]], w + 0.4, 0, ax, az, phi);
      { const sx2 = -pad.dz * (w + 0.4) / 2, sz2 = pad.dx * (w + 0.4) / 2, ex = ax + pad.dx * k, ez = az + pad.dz * k;
        ctx.floors.push({ ring: [[ax + sx2, az + sz2], [ex + sx2, ez + sz2], [ex - sx2, ez - sz2], [ax - sx2, az - sz2]], kind: 'stairs', heightAt: (x, z) => yA + (yB - yA) * clamp(((x - ax) * pad.dx + (z - az) * pad.dz) / k, 0, 1) }); }
    }
    // retaining walls beside the top / bottom landing pads where the ground is higher than the pad
    for (const pad of fl.pads) {
      if (pad.skip) continue;
      const sx = -pad.dz, sz = pad.dx, len = Math.hypot(pad.x1 - pad.x0, pad.z1 - pad.z0);
      for (const sg of [-1, 1]) {
        const line = [], yb = [], yt = [];
        for (let k = 0; k <= 3; k++) {
          const t = k / 3, px = pad.x0 + pad.dx * len * t + sx * sg * (hw + 0.12), pz = pad.z0 + pad.dz * len * t + sz * sg * (hw + 0.12);
          const gs = H(px + sx * sg * 1.6, pz + sz * sg * 1.6);
          line.push([px, pz]); yb.push(Math.min(pad.y - 0.5, gs - 0.3));
          yt.push(Math.abs(gs - pad.y) > 0.3 ? Math.max(gs + 0.06, pad.y + 0.1) : yb[k]);
        }
        strip('conc', line, yb, yt, 0.12);
      }
    }
  }

  // ============================================================ station underpass (round 5)
  function brickTexture() {
    if (brickTex) return brickTex;
    const W = 512, Hh = 512, cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
    const g = cv.getContext('2d'); g.fillStyle = '#a3a39f'; g.fillRect(0, 0, W, Hh); // mortar
    const cols = ['#8d8d8a', '#8a8a87', '#7b7b78', '#848481', '#92928e', '#777774'];
    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const bw = W / 5, bh = Hh / 8;           // 5 bricks x 8 courses per tile = 1.075 m x 0.52 m
    for (let r = 0; r < 8; r++) for (let c = -1; c < 5; c++) {
      g.fillStyle = cols[Math.floor(rnd() * cols.length)];
      const x = c * bw + (r % 2 ? bw / 2 : 0);
      g.fillRect(x + 2, r * bh + 2, bw - 4, bh - 4);
      g.fillRect(x + 2 + W, r * bh + 2, bw - 4, bh - 4);
    }
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return (brickTex = t);
  }
  // wall pair along a centre line: block (flat grey back/outer/top), brick inner face (uv), concrete coping, guard rail
  function brickWall(d, n, cs, fy, ytop, sg, hwIn, skip) {
    const T = 0.9, N = d.length;
    const off = (i, o) => [d[i][0] + n[i][0] * sg * o, d[i][1] + n[i][1] * sg * o];
    let run = [];
    const flush = () => {
      if (run.length >= 2) {
        const idx = run, ctr = idx.map(i => off(i, hwIn + T)), yb = idx.map(i => fy[i] - 0.3), yt = idx.map(i => ytop[i]);
        strip('wallBack', ctr, yb, yt, T);
        polyColliders(colliders, ctr, yb, yt, T + 0.05);
        const pos = [], uv = [];
        for (let k = 0; k < idx.length - 1; k++) {
          const i = idx[k], j = idx[k + 1], A = off(i, hwIn - 0.02), Bq = off(j, hwIn - 0.02);
          const u0 = cs[i] / 1.075, u1 = cs[j] / 1.075, b0 = fy[i] - 0.3, b1 = fy[j] - 0.3, t0 = ytop[i], t1 = ytop[j], V = 1 / 0.52;
          pos.push(A[0], b0, A[1], Bq[0], b1, Bq[1], Bq[0], t1, Bq[1], A[0], b0, A[1], Bq[0], t1, Bq[1], A[0], t0, A[1]);
          uv.push(u0, b0 * V, u1, b1 * V, u1, t1 * V, u0, b0 * V, u1, t1 * V, u0, t0 * V);
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); brickGeos.push(g);
        const cap = idx.map(i => off(i, hwIn + 0.33));
        strip('conc', cap, yt.map(v => v - 0.04), yt.map(v => v + 0.1), 0.38);
        // guard rail where the drop is more than 0.9 m
        let rr = [];
        const fr = () => { if (rr.length > 1) railing('metal', rr.map(k => off(idx[k], hwIn + 0.25)), rr.map(k => yt[k] + 0.1)); rr = []; };
        idx.forEach((i, k) => { if (yt[k] - fy[i] > 0.9) rr.push(k); else fr(); }); fr();
      }
      run = [];
    };
    for (let i = 0; i < N; i++) { if (ytop[i] - fy[i] > 0.12 && !skip(i, sg)) run.push(i); else flush(); }
    flush();
  }
  function stationBuild() {
    if (!station.ok) return;
    const { d, cs, n, fy, topL, topR, arm, yp, decks, HW } = station;
    // under the rail decks the wall tops stop inside the slab
    const deckBottom = (x, z) => { for (const k of decks) { const u = (x - k.X[0]) * k.f[0] + (z - k.X[1]) * k.f[1], v = -(x - k.X[0]) * k.f[1] + (z - k.X[1]) * k.f[0]; if (Math.abs(u) <= k.S / 2 + 0.2 && Math.abs(v) <= 6.5) return k.ya + (k.yb - k.ya) * (u + k.S / 2) / k.S - 0.5; } return null; };
    const tops = (src, sg, pts, nn) => src.map((g, i) => { const db = deckBottom(pts[i][0], pts[i][1]); const t = g + 0.05; return db === null ? t : Math.min(t, db); });
    const yL = tops(topL, 1, d, n), yR = tops(topR, -1, d, n);
    const armDist = (i) => { if (!arm) return 99; const q = d[i], a = [arm.J[0] + (arm.B[0] - arm.J[0]) * 0.3, arm.J[1] + (arm.B[1] - arm.J[1]) * 0.3]; return segDist(q, a, arm.B); };
    const skipMain = (i, sg) => armDist(i) < 3.1 + (Math.abs(sg) ? 0 : 0) && Math.abs(d[i][1] - arm.J[1]) < 6 && ((d[i][1] + n[i][1] * sg * (HW + 0.9)) > arm.J[1] + 0.5);
    brickWall(d, n, cs, fy, yL, 1, HW, skipMain);
    brickWall(d, n, cs, fy, yR, -1, HW, skipMain);
    strip('asphalt', d, fy.map(v => v - 0.6), d.map((q, i) => Math.max(fy[i] + 0.1, H(q[0], q[1]) + 0.04)), HW + 0.05); // slab never under the carved terrain grid
    if (arm) {
      const ytA = (src, pts) => src.map(g => g + 0.05);
      const fA = station.armY || arm.d.map(() => yp);
      brickWall(arm.d, arm.n, arm.d.map((q, i) => i * 1.5), fA, ytA(arm.topL), 1, 2.1, () => false);
      brickWall(arm.d, arm.n, arm.d.map((q, i) => i * 1.5), fA, ytA(arm.topR), -1, 2.1, () => false);
      strip('asphalt', arm.d, fA.map(v => v - 0.6), arm.d.map((q, i) => Math.max(fA[i] + 0.1, H(q[0], q[1]) + 0.04)), 2.15);
    }
    // rail decks over the opening (siding + main track)
    for (const k of decks) {
      const x0 = k.X[0] - k.f[0] * k.S / 2, z0 = k.X[1] - k.f[1] * k.S / 2, x1 = k.X[0] + k.f[0] * k.S / 2, z1 = k.X[1] + k.f[1] * k.S / 2;
      deckPiece({ x0, z0, x1, z1, y0: k.ya, y1: k.yb, w: k.fw + 0.6, th: k.th, kind: 'rail', parapet: 'none', body: 'soffit' });
      // edge girders + end-face fascia so the underside reads as a real bridge deck, not a flat slab
      const gw = (k.fw + 0.6) / 2 - 0.25, gx = -k.f[1], gz = k.f[0];
      for (const sg of [-1, 1]) strip('concDark', [[x0 + gx * sg * gw, z0 + gz * sg * gw], [x1 + gx * sg * gw, z1 + gz * sg * gw]], [k.ya - k.th - 0.6, k.yb - k.th - 0.6], [k.ya - k.th + 0.05, k.yb - k.th + 0.05], 0.22);
    }
    // measured check data for the report
    station.check = [];
    for (let s = 0; s <= cs[cs.length - 1]; s += 5) {
      let i = cs.findIndex(v => v >= s); if (i < 0) i = cs.length - 1;
      station.check.push({ s: Math.round(s), x: +d[i][0].toFixed(1), z: +d[i][1].toFixed(1), floor: +fy[i].toFixed(2), terrain: +H(d[i][0], d[i][1]).toFixed(2), wallL: +yL[i].toFixed(2), wallR: +yR[i].toFixed(2) });
    }
  }

  // ============================================================ outdoor underpasses
  function underpass(p) {
    const { W, yp, S, X, f, ya, yb, ftype, fw, A0, A1, F0, F1, yA0, yA1, E, hf } = p;
    const axis = [A0, F0, F1, A1];
    const d = dens(axis, 2);
    // ideal floor profile along the axis (flat in the middle, <=12% ramps)
    const cs = cum(d), tot = cs[cs.length - 1], r0 = E, r1 = tot - E;
    const fy = d.map((q, i) => cs[i] < r0 ? yp + (yA0 - yp) * (1 - cs[i] / r0) : cs[i] > r1 ? yp + (yA1 - yp) * ((cs[i] - r1) / E) : yp);
    const n = normals(d), side = W / 2 + 0.5;
    for (const sg of [-1, 1]) {
      const line = d.map((q, i) => [q[0] + n[i][0] * sg * side, q[1] + n[i][1] * sg * side]);
      const yb0 = fy.map(h => h - 0.3);
      // top = surrounding ground (sampled 2.5 m behind the wall), never below floor
      const yt = d.map((q, i) => Math.max(H(q[0] + n[i][0] * sg * (side + 2.0), q[1] + n[i][1] * sg * (side + 2.0)) + 0.1, fy[i]));
      const ytw = yt.map((t, i) => (t - fy[i] < 0.3 ? yb0[i] : t));
      strip('wallDark', line, yb0, ytw, 0.5);       // 1 m thick solid block: vertical inner face, holds the earth
      polyColliders(colliders, line, yb0, ytw, 0.55);
      // handrail along the top of the wall, only over consecutive runs where the wall is tall
      let run = [];
      const flush = () => { if (run.length > 1) railing('metal', run.map(i => [line[i][0] - n[i][0] * sg * 0.3, line[i][1] - n[i][1] * sg * 0.3]), run.map(i => ytw[i] + 0.04)); run = []; };
      for (let i = 0; i < d.length; i++) { if (ytw[i] - fy[i] > 0.8) run.push(i); else flush(); }
      flush();
    }
    // floor slab over the cut (hides any terrain spikes), follows the ideal profile
    strip('path', d, fy.map(v => v - 0.6), fy.map(v => v + 0.12), W / 2 + 0.2);
    // deck carrying the rail/road over the opening, at rail level
    const fx = f[0], fz = f[1], x0 = X[0] - fx * S / 2, z0 = X[1] - fz * S / 2, x1 = X[0] + fx * S / 2, z1 = X[1] + fz * S / 2;
    const dw = fw + (ftype === 'path' ? 1.2 : 1.6);
    deckPiece({ x0, z0, x1, z1, y0: ya, y1: yb, w: dw, th: 0.8, kind: ftype, parapet: ftype !== 'path' ? 'solid' : 'rail', body: 'soffit' });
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

  // ============================================================ vehicle bridge decks (round 8)
  // One continuous mitred ribbon (no wedge holes at bends). Floor height = deck + 0.025; over the last END_BLEND metres it
  // eases into terrain + 0.025 (the road surface ground.js draws) so cars cross both ends without a step.
  function roadDeck(r, ctrl, cys, w, thick) {
    const END_BLEND = 12, pts = dens(ctrl, 2), cs = cum(ctrl), s = cum(pts), L = s[s.length - 1];
    let j = 0;
    const base = s.map(d => { while (j < cs.length - 2 && cs[j + 1] < d) j++; return cys[j] + (cys[j + 1] - cys[j]) * clamp((d - cs[j]) / ((cs[j + 1] - cs[j]) || 1), 0, 1) + 0.025; });
    const joins = (p) => data.roads.some(o => o !== r && o.bridge && CAR.has(o.kind) && o.pts.some(q => dist(p, q) < 0.5));
    const free0 = !joins(r.pts[0]), free1 = !joins(r.pts[r.pts.length - 1]);
    const endLine = (i, j) => { // terrain across the deck end through pts[i], at the lateral position of (x,z)
      const t = unit(pts[i], pts[j]), n = [-t[1], t[0]];
      const mid = H(pts[i][0], pts[i][1]); // kept within 15 cm of the centre height: the deck never twists
      return (x, z) => { const o = clamp((x - pts[i][0]) * n[0] + (z - pts[i][1]) * n[1], -w / 2, w / 2); return clamp(H(pts[i][0] + n[0] * o, pts[i][1] + n[1] * o), mid - 0.15, mid + 0.15) + 0.025; };
    };
    const end0 = endLine(0, 1), end1 = endLine(pts.length - 1, pts.length - 2);
    const height = (x, z, d, y) => {
      const k0 = free0 ? 1 - d / END_BLEND : 0, k1 = free1 ? 1 - (L - d) / END_BLEND : 0, k = Math.max(k0, k1);
      return k > 0 ? y + clamp(k, 0, 1) * ((k0 > k1 ? end0 : end1)(x, z) - y) : y;
    };
    const dirs = pts.slice(1).map((q, i) => unit(pts[i], q));
    const mit = pts.map((_, i) => { // mitre vector: p + m * offset keeps both neighbouring segments offset wide
      const a = dirs[Math.max(0, i - 1)], b = dirs[Math.min(dirs.length - 1, i)];
      const k = Math.max(0.5, 1 + a[0] * b[0] + a[1] * b[1]);
      return [-(a[1] + b[1]) / k, (a[0] + b[0]) / k];
    });
    const twins = []; // centreline segments of the other vehicle bridges (deck ends included)
    for (const o of data.roads) if (o !== r && o.bridge && CAR.has(o.kind)) {
      const n = o.pts.length, u = unit(o.pts[1], o.pts[0]), v = unit(o.pts[n - 2], o.pts[n - 1]);
      const q = [[o.pts[0][0] + u[0] * 2.5, o.pts[0][1] + u[1] * 2.5], ...o.pts, [o.pts[n - 1][0] + v[0] * 2.5, o.pts[n - 1][1] + v[1] * 2.5]];
      for (let i = 0; i < q.length - 1; i++) twins.push([q[i], q[i + 1]]);
    }
    // twin carriageways (Bronson, Riverside) overlap: clip each deck at the midline so floors, slabs and parapets don't
    // reach into the other one's lanes
    const limit = [-1, 1].map(sg => pts.map((p, i) => {
      let lo = 0, hi = w / 2;
      const own = (m) => twins.every(([a, b]) => segDist([p[0] + mit[i][0] * sg * m, p[1] + mit[i][1] * sg * m], a, b) >= m - 0.1);
      if (own(hi)) return hi;
      for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; if (own(m)) lo = m; else hi = m; }
      return lo;
    }));
    const side = (i, sg) => limit[sg < 0 ? 0 : 1][i];
    const at = (i, o) => { const m = side(i, o < 0 ? -1 : 1), c = clamp(o, -m, m); return [pts[i][0] + mit[i][0] * c, pts[i][1] + mit[i][1] * c]; };
    const V = (i, o, dy) => { const q = at(i, o); return [q[0], height(q[0], q[1], s[i], base[i]) + dy, q[1]]; };
    const conc = [], asph = [];
    const quad = (out, a, b, c, d) => out.push(...a, ...b, ...c, ...a, ...c, ...d);
    const hw = w / 2, ha = hw - 0.25, hf = hw - 0.05;
    for (let i = 0; i < pts.length - 1; i++) {
      const k = i + 1;
      quad(conc, V(i, hw, -0.03), V(k, hw, -0.03), V(k, -hw, -0.03), V(i, -hw, -0.03));
      quad(conc, V(i, -hw, -thick), V(k, -hw, -thick), V(k, hw, -thick), V(i, hw, -thick));
      for (const sg of [-1, 1]) quad(conc, V(i, sg * hw, -thick), V(k, sg * hw, -thick), V(k, sg * hw, -0.03), V(i, sg * hw, -0.03));
      for (const [o0, o1] of [[-ha, 0], [0, ha]]) quad(asph, V(i, o0, 0), V(i, o1, 0), V(k, o1, 0), V(k, o0, 0));
      // floor: height follows the two mitre lines, so it is continuous from quad to quad
      const A = pts[i], B = pts[k], u = dirs[i];
      const na = [mit[i][1], -mit[i][0]], nb = [mit[k][1], -mit[k][0]];
      const sa = na[0] * u[0] + na[1] * u[1] < 0 ? -1 : 1, sb = nb[0] * u[0] + nb[1] * u[1] < 0 ? -1 : 1;
      const la = Math.hypot(...na) || 1, lb = Math.hypot(...nb) || 1, ya = base[i], yb = base[k], da = s[i], db = s[k];
      ctx.floors.push({ ring: [at(i, hf), at(k, hf), at(k, -hf), at(i, -hf)], kind: 'bridge', heightAt: (x, z) => {
        const p = Math.max(0, ((x - A[0]) * na[0] + (z - A[1]) * na[1]) * sa / la), q = Math.max(0, ((B[0] - x) * nb[0] + (B[1] - z) * nb[1]) * sb / lb);
        const t = p + q > 0 ? p / (p + q) : 0;
        return height(x, z, da + (db - da) * t, ya + (yb - ya) * t);
      } });
    }
    for (const [key, pos] of [['conc', conc], ['asphalt', asph]]) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); put(key, g);
    }
    for (const sg of [-1, 1]) { // parapets + the only colliders: along the deck edges, never across the carriageway
      const line = pts.map((_, i) => at(i, sg * (hw - 0.15))), yf = line.map((q, i) => height(q[0], q[1], s[i], base[i]));
      // no parapet where this side was clipped against a twin carriageway
      let run = [];
      const flush = () => {
        if (run.length > 1) {
          const l = run.map(i => line[i]), y = run.map(i => yf[i]);
          strip('conc', l, y.map(v => v - 0.15), y.map(v => v + 0.82), 0.14);
          strip('nosing', l, y.map(v => v + 0.82), y.map(v => v + 0.92), 0.19);
          polyColliders(colliders, l, y.map(v => v - 0.15), y.map(v => v + 1.2), 0.15);
        }
        run = [];
      };
      line.forEach((q, i) => { if (side(i, sg) < hw - 0.3) flush(); else run.push(i); });
      flush();
    }
  }

  // ============================================================ bridges (road / foot / rail)
  // Round 6: lidar-fitted deck + edge girders + abutments + piers. The Campus Ave bridge keeps bridgeKeep (unchanged).
  function bridge(r, type) {
    if (LOCK_WAYS.has(r.id)) return; // Hartwells gate walkways: locks.js
    if (KEEP_BRIDGES.has(r.id)) return bridgeKeep(r, type);
    const P = bridgeProfile(r, type, H, ctx.surface), { pts, s, ys, L } = P, { kind, w } = bridgeDims(r, type);
    if (L < 3) return;
    const truss = type === 'rail' && L > 40, thick = bridgeThick(kind, type, L);
    if (kind === 'road') roadDeck(r, pts, ys, w, thick);
    else for (let i = 0; i < pts.length - 1; i++) {
      deckPiece({ x0: pts[i][0], z0: pts[i][1], x1: pts[i + 1][0], z1: pts[i + 1][1], y0: ys[i], y1: ys[i + 1], w, th: thick, kind, parapet: truss ? 'none' : kind === 'rail' ? 'solid' : 'rail' });
    }
    // edge girders: a darker beam under each deck edge, deeper than the slab
    const gd = kind === 'road' ? 0.8 : kind === 'rail' ? 0.7 : 0.5;
    for (const sg of [-1, 1]) {
      const line = offsetLine(pts, sg * (w / 2 - 0.25));
      strip('concDark', line, ys.map(y => y - thick - gd), ys.map(y => y - thick + 0.05), 0.2);
    }
    // abutments at both ends: a block under the deck end running down to the ground just inside
    for (const end of [0, 1]) {
      const i = end ? pts.length - 2 : 1, j = end ? i - 1 : 2, a = unit(pts[i], pts[j]); // the original way ends
      const q = [pts[i][0] + a[0] * 0.9, pts[i][1] + a[1] * 0.9], q2 = [pts[i][0] + a[0] * 2.5, pts[i][1] + a[1] * 2.5];
      const top = ys[i] - thick + 0.05, bot = Math.min(H(pts[i][0], pts[i][1]), H(q2[0], q2[1])) - 0.8;
      if (top - bot < 0.3) continue;
      box('concDark', q[0], (top + bot) / 2, q[1], 1.8, top - bot, w * 0.95, -Math.atan2(a[1], a[0]));
    }
    // piers where there is room under the deck
    const spacing = kind === 'path' || kind === 'wood' ? 16 : 22, nP = Math.floor(L / spacing);
    for (let k = 1; k <= nP; k++) {
      const d = k * L / (nP + 1); if (d < 7 || d > L - 7) continue;
      let i = 1; while (i < s.length - 2 && s[i] < d) i++;
      const g = H(pts[i][0], pts[i][1]), top = ys[i] - thick - 0.05, bot = g - 1.2;
      if (top - g < 1.8) continue;
      const a = unit(pts[i - 1], pts[i + 1]);
      box('concDark', pts[i][0], (top + bot) / 2, pts[i][1], 1.3, top - bot, w * 0.7, -Math.atan2(a[1], a[0]));
    }
    if (truss) trussFor(pts, ys, w);
    // measured numbers for the report
    const rep = bridgeReport.find(b => b.id === r.id);
    if (rep) {
      rep.steps = [ys[0] + 0.05 - H(pts[0][0], pts[0][1]), ys[ys.length - 1] + 0.05 - H(pts[pts.length - 1][0], pts[pts.length - 1][1])].map(v => +v.toFixed(2));
      if (P.lid.ok) { // deck vs lidar median over the samples outside the end blend zones
        let mx = 0, sq = 0, c = 0;
        for (const i of P.lid.inl) { const d = P.lid.bs[i] + P.off; if (d < P.blend[0] || d > L - P.blend[1]) continue; const e = Math.abs(P.lid.ym[i] - ysAt(P, d)); mx = Math.max(mx, e); sq += e * e; c++; }
        rep.deckVsLidarMax = +mx.toFixed(2); rep.deckVsLidarRms = c ? +Math.sqrt(sq / c).toFixed(2) : null; rep.interiorSamples = c;
      }
    }
  }
  function ysAt(P, d) { let i = 0; while (i < P.s.length - 2 && P.s[i + 1] < d) i++; const t = clamp((d - P.s[i]) / ((P.s[i + 1] - P.s[i]) || 1), 0, 1); return P.ys[i] + (P.ys[i + 1] - P.ys[i]) * t; }
  function bridgeKeep(r, type) {
    const pts = dens(r.pts, 9);
    const s = cum(pts), total = s[s.length - 1]; if (total < 3) return;
    const kind = type === 'rail' ? 'rail' : CAR.has(r.kind) ? 'road' : (r.surface === 'wood' || /Locks/i.test(r.name || '')) ? 'wood' : 'path';
    const w0 = type === 'rail' ? 5.4 : (r.width || (kind === 'road' ? 6 : 2.5));
    const w = w0 + (kind === 'road' ? 0.8 : 0.6);
    const hA = H(pts[0][0], pts[0][1]), hB = H(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    const ys = pts.map((q, i) => Math.max(hA + (hB - hA) * s[i] / total, H(q[0], q[1]) + 0.05));
    const truss = type === 'rail' && total > 40;
    const thick = kind === 'road' ? 1.0 : truss ? 0.6 : 0.5;
    if (kind === 'road') roadDeck(r, pts, ys, w, thick);
    else for (let i = 0; i < pts.length - 1; i++) {
      deckPiece({ x0: pts[i][0], z0: pts[i][1], x1: pts[i + 1][0], z1: pts[i + 1][1], y0: ys[i], y1: ys[i + 1], w, th: thick, kind, parapet: truss ? 'none' : kind === 'rail' ? 'solid' : 'rail' });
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

  // ============================================================ rail tunnel portals (round 5)
  // Concrete headwall with a rectangular opening, retaining wing walls, a 14 m lined tunnel box with a darkening
  // gradient (vertex colours, not a solid black face), track running into it and a dark end that reads as "continues".
  function portals() {
    const T = data.rail.filter(r => r.tunnel && r.pts.length >= 2);
    const ends = [];
    T.forEach((r, ri) => { ends.push({ p: r.pts[0], q: r.pts[1], ri, r }); ends.push({ p: r.pts[r.pts.length - 1], q: r.pts[r.pts.length - 2], ri, r }); });
    for (const e of ends) {
      if (ends.some(o => o.ri !== e.ri && dist(o.p, e.p) < 3)) continue;
      portal(e);
    }
  }
  function TG(key, pos, col) { // gradient quad list -> geometry with vertex colours in bucket `key`
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    put(key, g);
  }
  function portal(e) {
    const NE = [-60, -333], SW = [-114, -415];
    const gNE = dist(e.p, NE) < 6, gSW = dist(e.p, SW) < 6, garage = gNE || gSW; // P18 span: soffit at 8.6 (data/overrides.json)
    const d = garage ? unit(e.p, gNE ? SW : NE) : unit(e.p, e.q), lat = [d[1], -d[0]];            // d = into the tunnel, lat = across
    const P = (l, dep) => [e.p[0] + lat[0] * l + d[0] * dep, e.p[1] + lat[1] * l + d[1] * dep];
    const y = H(e.p[0], e.p[1]);
    const top = garage ? 8.65 : y + clamp(H(e.p[0] + d[0] * 3, e.p[1] + d[1] * 3) - y + 1.2, 6.5, 14);
    const wd = garage ? 10.8 : 12, ow = 3.4, oh = garage ? 5.4 : 5.0, DEEP = garage ? dist(NE, SW) : 14;  // opening half width, clear height, tunnel depth
    const lb = (key, l0, l1, dep0, dep1, y0, y1) => {              // axis-aligned (in portal space) box
      const w = Math.abs(l1 - l0), dp = Math.abs(dep1 - dep0), g = new THREE.BoxGeometry(w, y1 - y0, dp);
      g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(lat[0], 0, lat[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(d[0], 0, d[1])));
      const c = P((l0 + l1) / 2, (dep0 + dep1) / 2); g.translate(c[0], (y0 + y1) / 2, c[1]); put(key, g);
    };
    // headwall: two piers + lintel (proud of the garage / hill face by 0.5 m)
    for (const sg of [-1, 1]) lb('conc', sg * ow, sg * wd / 2, -0.5, 0.6, y - 0.6, top);
    lb('conc', -ow, ow, -0.5, 0.6, y + oh + 0.3, top);
    if (!garage) lb('concDark', -wd / 2 - 0.2, wd / 2 + 0.2, -0.55, 0.7, top, top + 0.28);                   // coping
    lb('concDark', -ow - 0.15, ow + 0.15, -0.55, 0.65, y + oh, y + oh + 0.3);                         // lintel soffit band
    // wing walls: diverge outwards, retain the slope, concrete coping
    for (const sg of [-1, 1]) {
      const line = [], yb = [], yt = [];
      for (let k = 0; k <= 6; k++) {
        const t = k * 2.0, l = (wd / 2 - 0.2 + t * 0.4) * sg, q = P(l, -0.5 - t);
        const gh = Math.max(H(...P(l + sg * 1.4, -0.5 - t)), H(...q));
        line.push(q); yb.push(Math.min(gh, y) - 0.5); yt.push(Math.max(gh + 0.15, y + 0.9));
      }
      strip('conc', line, yb, yt, 0.25);
      strip('concDark', line, yt.map(v => v - 0.02), yt.map(v => v + 0.12), 0.38);
      polyColliders(colliders, line, yb, yt, 0.3);
      const tall = []; line.forEach((q, i) => { if (yt[i] - y > 2) tall.push(i); });
      if (tall.length > 1) railing('metal', tall.map(i => line[i]), tall.map(i => yt[i] + 0.1));
    }
    // lined tunnel box. Hillside portals: gradient to a dark end. P18 (garage): a through passage, daylight at the far
    // end, dark-grey soffit with lights; built once from the NE end for the full 98 m.
    if (!gSW) {
      const SL = garage ? Math.ceil(DEEP / 6) : 7, pos = [], col = [];
      const shade = (dep) => { if (garage) return 0.6 - 0.12 * Math.sin(Math.PI * clamp(dep / DEEP, 0, 1)); const t = clamp(dep / DEEP, 0, 1); return 0.58 * Math.pow(1 - t, 1.6) + 0.03; };
      const v = (l, dep, yy) => { const q = P(l, dep); return [q[0], yy, q[1]]; };
      const quad = (A, B, C, D, sa, sb) => { pos.push(...A, ...B, ...C, ...A, ...C, ...D); const c = (s2) => [s2 * 0.96, s2, s2 * 0.92]; col.push(...c(sa), ...c(sb), ...c(sb), ...c(sa), ...c(sb), ...c(sa)); };
      for (let k = 0; k < SL; k++) {
        const d0 = DEEP * k / SL, d1 = DEEP * (k + 1) / SL, s0 = shade(d0), s1 = shade(d1);
        quad(v(-ow, d0, y + 0.04), v(ow, d0, y + 0.04), v(ow, d1, y + 0.04), v(-ow, d1, y + 0.04), s0 * 0.7, s1 * 0.7);
        quad(v(-ow, d0, y + oh), v(ow, d0, y + oh), v(ow, d1, y + oh), v(-ow, d1, y + oh), garage ? 0.22 : s0 * 0.9, garage ? 0.22 : s1 * 0.9);
        quad(v(-ow, d0, y + 0.04), v(-ow, d1, y + 0.04), v(-ow, d1, y + oh), v(-ow, d0, y + oh), s0, s1);
        quad(v(ow, d0, y + 0.04), v(ow, d1, y + 0.04), v(ow, d1, y + oh), v(ow, d0, y + oh), s0, s1);
      }
      if (!garage) quad(v(-ow, DEEP, y + 0.04), v(ow, DEEP, y + 0.04), v(ow, DEEP, y + oh), v(-ow, DEEP, y + oh), 0.02, 0.02);
      if (garage) for (let dep = 6; dep < DEEP - 3; dep += 8) for (const o of [-1.4, 1.4]) { // ceiling lights (unlit bright quads)
        quad(v(o - 0.25, dep - 0.9, y + oh - 0.03), v(o + 0.25, dep - 0.9, y + oh - 0.03), v(o + 0.25, dep + 0.9, y + oh - 0.03), v(o - 0.25, dep + 0.9, y + oh - 0.03), 1.5, 1.5);
      }
      TG('tunnel', pos, col);
      const step = garage ? 12 : 3.5;
      for (let dep = step; dep < DEEP - 1; dep += step) for (const sg of [-1, 1]) lb(garage ? 'conc' : 'tunnel_joint', sg * (ow - 0.02), sg * (ow - (garage ? 0.5 : 0.05)), dep - (garage ? 0.4 : 0.05), dep + (garage ? 0.4 : 0.05), y + 0.04, y + oh);
    }
    // track: two rails + sleepers running out of the opening (to 8 m outside) and into the tunnel
    const tEnd = gSW ? 0 : garage ? DEEP : DEEP - 0.5; // garage: rails run the whole passage from the NE end
    for (const o of [-0.72, 0.72]) { const a = P(o, -8), b2 = P(o, tEnd); bar('steel', a[0], y + 0.18, a[1], b2[0], y + 0.18, b2[1], 0.12); }
    for (let dep = -8; dep < tEnd; dep += 0.9) lb('wood', -1.3, 1.3, dep - 0.12, dep + 0.12, y + 0.04, y + 0.12);
    // floor + colliders: walk in, blocked at the dark end and by the lining sides
    if (!gSW) {
      ctx.floors.push({ ring: [P(-ow, 0), P(ow, 0), P(ow, DEEP), P(-ow, DEEP)], kind: 'tunnel', heightAt: () => y + 0.05 });
      if (!garage) colliders.addPolygon([P(-ow - 0.5, DEEP), P(ow + 0.5, DEEP), P(ow + 0.5, DEEP + 1), P(-ow - 0.5, DEEP + 1)], y - 1.5, y + oh + 3);
      for (const sg of [-1, 1]) colliders.addPolygon([P(sg * ow, 0), P(sg * (ow + 0.6), 0), P(sg * (ow + 0.6), DEEP), P(sg * ow, DEEP)], y - 1.5, garage ? y + oh : top);
    }
    for (const sg of [-1, 1]) colliders.addPolygon([P(sg * ow, -0.5), P(sg * wd / 2, -0.5), P(sg * wd / 2, 0.6), P(sg * ow, 0.6)], y - 1.5, top);
  }

  // ============================================================ photo-derived features
  function feature(f) {
    const mat = f.material === 'limestone' ? 'limestone' : f.material === 'brick' ? 'brick' : 'conc';
    const w = f.width || 2.5;
    if (f.kind === 'stairs' || f.kind === 'ramp' || f.kind === 'seating_steps') return; // flights, planned in prepare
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
      let top = terrain.maxUnder(ring) + (f.height || 1);
      const tops = flights.filter(fl => { const hp = fl.pads[1]; return inRing(hp.x0, hp.z0, ring) || ring.some(q => dist(q, [hp.x0, hp.z0]) < 3.5); }).map(fl => fl.highY);
      if (tops.length) top = tops.reduce((a, b2) => a + b2, 0) / tops.length;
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

  // Round 7 (A11): is (x,z) on a stair flight, its landings or its 2.2 m aprons (+ margin m)? Used to keep slope walls off flights.
  function nearFlight(x, z, m) {
    const hit = (x0, z0, x1, z1, hw) => {
      const L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.05) return false;
      const dx = (x1 - x0) / L, dz = (z1 - z0) / L, u = (x - x0) * dx + (z - z0) * dz, v = -(x - x0) * dz + (z - z0) * dx;
      return u > -m && u < L + m && Math.abs(v) < hw + m;
    };
    for (const fl of flights) {
      for (const pc of fl.pieces) if (hit(pc.x0, pc.z0, pc.x1, pc.z1, fl.w / 2 + 0.3)) return true;
      for (const [pi, pad] of fl.pads.entries()) {
        if (pad.skip) continue;
        const k = Math.min(2.2, Math.hypot(pad.x1 - pad.x0, pad.z1 - pad.z0)), ax = pi === 0 ? pad.x1 - pad.dx * k : pad.x0, az = pi === 0 ? pad.z1 - pad.dz * k : pad.z0;
        if (hit(ax, az, ax + pad.dx * k, az + pad.dz * k, fl.w / 2 + 0.3)) return true;
      }
    }
    return false;
  }
  // Stone retaining walls + black rail on the downhill side of paths where the ground drops > 0.6 m (library slope).
  // Round 7 (A6): landmarks/core.js builds its own limestone wall, broad steps and ramp along the library NW plaza edge (ctx.coreZones).
  function slopeWalls() {
    const inCoreZone = (x, z) => (ctx.coreZones || []).some(r => inRing(x, z, r)); // inside: slopeWalls runs before this line would (TDZ)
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
          if (drop > 0.6 && !nearFlight(pts[i][0] + n[i][0] * sg * off, pts[i][1] + n[i][1] * sg * off, 1.2) && !inCoreZone(pts[i][0] + n[i][0] * sg * off, pts[i][1] + n[i][1] * sg * off)) run.push(i); else flush(); // never across a stair flight
        }
        flush();
      }
    }
  }

  // ============================================================ barriers
  // Walkable ways that fences / walls must not block. Round 5: a fence is only cut where it actually CROSSES one
  // (gap = way width + 1 m, widened for oblique crossings); runs that merely sit beside a path or the rail stay whole.
  // (keepOut lives at module level: it used to be declared further down build() and threw a TDZ error, which silently
  // dropped EVERY fence / wall / kerb in round 4.)
  function buildKeepOut() {
    keepOut = [];
    for (const r of data.roads) {
      if (!r.pts || r.pts.length < 2 || r.tunnel || r.campusTunnel || r.bridge || r.kind.startsWith('waterway_')) continue;
      const hwr = Math.max(r.width || (CAR.has(r.kind) ? 6 : 2.5), 2) / 2;
      for (let i = 0; i < r.pts.length - 1; i++) keepOut.push([r.pts[i], r.pts[i + 1], hwr, null]);
    }
    if (station.ok) {
      for (let i = 0; i < station.d.length - 1; i++) if (station.gs[i] - station.fy[i] > 0.3 || station.cs[i] > station.sD0 - 1) keepOut.push([station.d[i], station.d[i + 1], 2.8, true]);
      if (station.arm) for (let i = 0; i < station.arm.d.length - 1; i++) keepOut.push([station.arm.d[i], station.arm.d[i + 1], 2.8, true]);
    }
    for (const p of plans) {
      const line = [p.A0, p.F0, p.F1, p.A1];
      for (let i = 0; i < line.length - 1; i++) keepOut.push([line[i], line[i + 1], p.W / 2 + 0.6, p]);
    }
  }
  // inside the deck footprint of an underpass? returns deck top y or null
  function deckAt(x, z) {
    for (const p of [...plans, ...extraDecks]) {
      const u = (x - p.X[0]) * p.f[0] + (z - p.X[1]) * p.f[1], v = -(x - p.X[0]) * p.f[1] + (z - p.X[1]) * p.f[0];
      const dw = p.fw + (p.ftype === 'path' ? 1.2 : 1.6);
      if (Math.abs(u) <= p.S / 2 && Math.abs(v) <= dw / 2 + 0.3) return p.ya + (p.yb - p.ya) * (u + p.S / 2) / p.S + 0.05;
    }
    return null;
  }
  function groundY(x, z) { const h = H(x, z), d = deckAt(x, z); return d === null ? h : Math.max(h, d); }
  function nearRail(q) { return data.rail.some(r => { for (let i = 0; i < r.pts.length - 1; i++) if (segDist(q, r.pts[i], r.pts[i + 1]) < 25) return true; return false; }); }
  function clipAtCrossings(pts) {
    const S = cum(pts), tot = S[S.length - 1], gaps = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const P = pts[i], Q = pts[i + 1], L = S[i + 1] - S[i]; if (L < 1e-3) continue;
      const fx = (Q[0] - P[0]) / L, fz = (Q[1] - P[1]) / L;
      const x0 = Math.min(P[0], Q[0]) - 12, x1 = Math.max(P[0], Q[0]) + 12, z0 = Math.min(P[1], Q[1]) - 12, z1 = Math.max(P[1], Q[1]) + 12;
      for (const ko of keepOut) {
        const kb = ko.bb ||= [Math.min(ko[0][0], ko[1][0]), Math.max(ko[0][0], ko[1][0]), Math.min(ko[0][1], ko[1][1]), Math.max(ko[0][1], ko[1][1])];
        if (kb[1] < x0 || kb[0] > x1 || kb[3] < z0 || kb[2] > z1) continue;
        const [a, b2, hw, plan] = ko;
        const h = segInter(P, Q, a, b2); if (!h) continue;
        const X = [P[0] + (Q[0] - P[0]) * h.t, P[1] + (Q[1] - P[1]) * h.t];
        if (plan && deckAt(X[0], X[1]) !== null) continue; // fence runs over the deck: no gap
        const el = Math.hypot(b2[0] - a[0], b2[1] - a[1]) || 1, sinT = Math.abs(fx * (b2[1] - a[1]) / el - fz * (b2[0] - a[0]) / el);
        const half = Math.min(10, (hw + 0.5) / Math.max(sinT, 0.3));
        gaps.push([S[i] + h.t * L - half, S[i] + h.t * L + half]);
      }
    }
    gaps.sort((p, q) => p[0] - q[0]);
    const merged = [];
    for (const g of gaps) { const l = merged[merged.length - 1]; if (l && g[0] <= l[1]) l[1] = Math.max(l[1], g[1]); else merged.push(g.slice()); }
    const at = (s) => { let i = 0; while (i < pts.length - 2 && S[i + 1] < s) i++; const L = S[i + 1] - S[i] || 1, t = clamp((s - S[i]) / L, 0, 1); return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t]; };
    const runs = []; let s0 = 0;
    const emit = (a, b2) => {
      if (b2 - a < 1.5) return;
      const run = [at(a)]; for (let i = 0; i < pts.length; i++) if (S[i] > a + 0.05 && S[i] < b2 - 0.05) run.push(pts[i]); run.push(at(b2)); runs.push(run);
    };
    for (const g of merged) { emit(s0, Math.min(g[0], tot)); s0 = Math.max(s0, g[1]); }
    emit(s0, tot);
    return runs;
  }
  function barrier(b, clipped) {
    if (b.pts.length < 2 || b.kind === 'cliff') return;
    let pts = b.closed ? [...b.pts, b.pts[0]] : b.pts;
    pts = dens(pts, 6);
    if (!clipped && (b.kind === 'fence' || b.kind === 'wall')) {
      if (!keepOut) buildKeepOut();
      const runs = clipAtCrossings(pts);
      if (b.kind === 'fence') { // stats: data vs drawn length along the rail
        const S0 = cum(pts); for (let i = 0; i < pts.length - 1; i++) if (nearRail(pts[i])) fenceStats.data += S0[i + 1] - S0[i];
        for (const run of runs) { const Sr = cum(run); for (let i = 0; i < run.length - 1; i++) if (nearRail(run[i])) fenceStats.drawn += Sr[i + 1] - Sr[i]; }
      }
      for (const run of runs) if (run.length > 1) barrier({ ...b, pts: run, closed: false }, true);
      return;
    }
    const g = pts.map(q => (b.kind === 'fence' || b.kind === 'wall') ? groundY(q[0], q[1]) : H(q[0], q[1]));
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
      for (let i = 0; i < pts.length; i++) bar('metal', pts[i][0], g[i], pts[i][1], pts[i][0], g[i] + h, pts[i][1], 0.07);
      for (let i = 0; i < pts.length - 1; i++) bar('metal', pts[i][0], g[i] + h, pts[i][1], pts[i + 1][0], g[i + 1] + h, pts[i + 1][1], 0.05);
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

// Round 6: top of the Main Quad ramp = ground 3 m beyond its top end (the library plaza, set by core.js prepare which runs first).
function quadRampTop(H, pts) {
  const a = pts[pts.length - 2], b = pts[pts.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const ys = [1, 2, 3, 4].map(k => H(b[0] + (b[0] - a[0]) / L * k, b[1] + (b[1] - a[1]) / L * k));
  return ys.sort((p, q) => p - q)[1]; // robust: second lowest of 4 samples
}

// ---------------------------------------------------------------- round 8: drivability audit (console: __campus.structures.audit())
// steps: height jumps > 5 cm per 0.25 m on every vehicle road (centre and +-1.5 m), following the feet like a car does.
// blocks: colliders within 1 m of a vehicle road centreline. gaps: bridge deck edges a car could leave. (?audit tags collider owners.)
function tagColliders(colliders) {
  for (const fn of ['addPolygon', 'addCircle']) {
    const orig = colliders[fn].bind(colliders), list = fn === 'addPolygon' ? colliders.polys : colliders.circles;
    colliders[fn] = (...a) => {
      const n = list.length, r = orig(...a), who = (new Error().stack.split('\n')[2] || '').match(/\/src\/([\w/-]+)\.js/);
      for (let i = n; i < list.length; i++) list[i].owner = who ? who[1] : '?';
      return r;
    };
  }
}
function audit(ctx) {
  const { data, colliders, terrain } = ctx, H = terrain.heightAt, t0 = performance.now();
  // same rule as player.js ground.groundAt (highest floor <= feet + 0.45, else terrain), with a grid so the scan is fast
  const fg = new Map();
  for (const f of ctx.floors) {
    const xs = f.ring.map(q => q[0]), zs = f.ring.map(q => q[1]);
    for (let i = Math.floor(Math.min(...xs) / 8); i <= Math.floor(Math.max(...xs) / 8); i++) for (let j = Math.floor(Math.min(...zs) / 8); j <= Math.floor(Math.max(...zs) / 8); j++) { const k = i * 100003 + j; (fg.get(k) || fg.set(k, []).get(k)).push(f); }
  }
  const G = (x, z, feet) => {
    let g = H(x, z);
    for (const f of fg.get(Math.floor(x / 8) * 100003 + Math.floor(z / 8)) || []) { if (!inRing(x, z, f.ring)) continue; const h = f.heightAt(x, z); if (h > g && h <= feet + 0.45) g = h; }
    return g;
  };
  const cars = data.roads.filter(r => CAR.has(r.kind) && !r.tunnel && !r.campusTunnel && r.pts.length > 1);
  const bridges = cars.filter(r => r.bridge);
  const onDeckNode = p => bridges.some(b => b.pts.some(q => dist(p, q) < 0.3));
  const ends = bridges.flatMap(b => [b.pts[0], b.pts[b.pts.length - 1]]);
  const nearBridge = q => { let best = null, bd = 22; for (const b of bridges) for (let i = 0; i < b.pts.length - 1; i++) { const d = segDist(q, b.pts[i], b.pts[i + 1]); if (d < bd) { bd = d; best = b.id; } } return best; };
  const CELL = 20, grid = new Map();
  const add = (x0, x1, z0, z1, o) => { for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) { const k = i + ':' + j; (grid.get(k) || grid.set(k, []).get(k)).push(o); } };
  for (const p of colliders.polys) { const xs = p.ring.map(q => q[0]), zs = p.ring.map(q => q[1]); add(Math.min(...xs) - 1.5, Math.max(...xs) + 1.5, Math.min(...zs) - 1.5, Math.max(...zs) + 1.5, p); }
  for (const c of colliders.circles) add(c.x - c.r - 1.5, c.x + c.r + 1.5, c.z - c.r - 1.5, c.z + c.r + 1.5, c);
  const hits = (x, z, y, R) => (grid.get(Math.floor(x / CELL) + ':' + Math.floor(z / CELL)) || []).filter(o => {
    if (o.minY > y + 1.7 || o.maxY < y + 0.3) return false;
    if (!o.ring) return Math.hypot(x - o.x, z - o.z) < o.r + R;
    if (inRing(x, z, o.ring)) return true;
    for (let i = 0, j = o.ring.length - 1; i < o.ring.length; j = i++) if (segDist([x, z], o.ring[j], o.ring[i]) < R) return true;
    return false;
  });
  const steps = [], blocks = new Map(), gaps = [];
  for (const r of cars) {
    const d = dens(r.pts, 0.25), n = normals(d), s = cum(d);
    for (const off of [0, -1.5, 1.5]) {
      let y = null, prev = null;
      for (let i = 0; i < d.length; i++) {
        const x = d[i][0] + n[i][0] * off, z = d[i][1] + n[i][1] * off;
        const g = G(x, z, y === null ? (r.bridge || onDeckNode(r.pts[0]) ? 1e9 : H(x, z) + 0.45) : y);
        if (prev !== null && Math.abs(g - y) > 0.05) steps.push({ x: +x.toFixed(1), z: +z.toFixed(1), dy: +(g - y).toFixed(2), id: r.id, road: r.name || r.kind, off, bridge: !!r.bridge, near: nearBridge([x, z]), deck: g > H(x, z) + 0.001 || y > H(prev[0], prev[1]) + 0.001 });
        y = g; prev = [x, z];
        if (off === 0 && i % 2 === 0) for (const o of hits(x, z, g, 1.0)) {
          const k = (o.owner || (o.ring ? 'poly' : 'circle')) + '|' + r.id;
          const e = blocks.get(k) || blocks.set(k, { owner: o.owner || (o.ring ? 'poly' : 'circle'), id: r.id, road: r.name || r.kind, n: 0, at: [+x.toFixed(1), +z.toFixed(1)], y: +g.toFixed(1), c: [+o.minY?.toFixed(1), +o.maxY?.toFixed(1)] }).get(k);
          e.n++;
        }
      }
    }
    if (!r.bridge) continue;
    // edges: march sideways from the centreline; a collider must stop a car before it leaves the deck
    const hw = ((r.width || 6) + 0.8) / 2;
    let y = null;
    for (let i = 0; i < d.length; i++) {
      y = G(d[i][0], d[i][1], y === null ? 1e9 : y);
      if (i % 4 || s[i] < 1 || s[s.length - 1] - s[i] < 1 || y - H(d[i][0], d[i][1]) < 0.6) continue;
      for (const sg of [-1, 1]) {
        let stop = false;
        for (let o = 0; o <= hw + 0.6 && !stop; o += 0.25) {
          const x = d[i][0] + n[i][0] * o * sg, z = d[i][1] + n[i][1] * o * sg;
          if (hits(x, z, y, 0.35).length || G(x, z, y) > y - 0.3 && o > hw) stop = true;
        }
        if (!stop) gaps.push({ id: r.id, x: +d[i][0].toFixed(1), z: +d[i][1].toFixed(1), side: sg });
      }
    }
  }
  return { ms: Math.round(performance.now() - t0), ways: cars.length, bridgeWays: bridges.length, floors: ctx.floors.length, steps, blocks: [...blocks.values()], gaps };
}
