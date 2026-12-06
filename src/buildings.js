// A2: generic building renderer. Walls built per footprint edge (uv in metres), roofs via ShapeGeometry.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE, getStyle, makeFacadeMaterial, makePlainMaterial, winTypeId } from './style.js';

function signedArea(r) { let a = 0; for (let i = 0; i < r.length; i++) { const [x1, z1] = r[i], [x2, z2] = r[(i + 1) % r.length]; a += x1 * (-z2) - x2 * (-z1); } return a / 2; }
function pip(x, z, ring) {
  let ins = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins;
  }
  return ins;
}
function clean(ring) {
  const o = ring.slice();
  if (o.length > 1 && o[0][0] === o[o.length - 1][0] && o[0][1] === o[o.length - 1][1]) o.pop();
  return o;
}

class Acc {
  constructor(wallAttr) { this.p = []; this.n = []; this.uv = []; this.c = []; this.w = []; this.t = []; this.top = -1; this.wallAttr = wallAttr; }
  geo() {
    const g = new this.THREE.BufferGeometry();
    g.setAttribute('position', new this.THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new this.THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new this.THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new this.THREE.Float32BufferAttribute(this.c, 3));
    if (this.wallAttr) { g.setAttribute('aWin', new this.THREE.Float32BufferAttribute(this.w, 4)); g.setAttribute('aTop', new this.THREE.Float32BufferAttribute(this.t, 1)); }
    return g;
  }
}

export function build(ctx) {
  const ND = /[?&]nodetail/.test(location.search); // debug: r6 entrances + glazed ground floor off (before shots)
  const { THREE, data, scene, colliders, terrain } = ctx;
  const claimed = ctx.claimed || new Set();
  const col = new THREE.Color();
  const wallsC = new Acc(true), wallsH = new Acc(true), trim = new Acc(false);
  [wallsC, wallsH, trim].forEach((a) => (a.THREE = THREE));
  const roofGeos = { c: [], h: [] };

  function quad(acc, A, B, y0, y1, u0, u1, nx, nz, rgb, win, vb = 0) {
    const v0 = y0 - vb, v1 = y1 - vb;
    const v = [[A[0], y0, A[1], u0, v0], [B[0], y0, B[1], u1, v0], [B[0], y1, B[1], u1, v1], [A[0], y0, A[1], u0, v0], [B[0], y1, B[1], u1, v1], [A[0], y1, A[1], u0, v1]];
    for (const q of v) {
      acc.p.push(q[0], q[1], q[2]); acc.n.push(nx, 0, nz); acc.uv.push(q[3], q[4]); acc.c.push(rgb[0], rgb[1], rgb[2]);
      if (acc.wallAttr) { acc.w.push(win[0], win[1], win[2], win[3]); acc.t.push(acc.top); }
    }
  }

  for (const b0 of data.buildings) {
    // split buildings (data "split" override, e.g. P18 over the O-Train): parts share the original footprint's base, and
    // the span over the corridor gets an absolute underside (soffitY) expressed as minHeight
    const base = terrain ? terrain.minUnder(b0.baseRing || b0.outer) : 0;
    const b = b0.soffitY != null ? { ...b0, minHeight: Math.max(0, b0.soffitY - base) } : b0;
    const slope = terrain ? terrain.maxUnder(b.outer) - base : 0;
    const og = b.openGround && b.openGround.height > 0 ? b.openGround : null;
    if (!og) colliders.addPolygon(b.outer, base + (b.minHeight || 0), base + b.height);
    if (b.style && claimed.has(b.style)) continue;
    const st = getStyle(b), st0 = st;
    const elevated = (b.minHeight || 0) > 0.5;
    const y0 = base + (b.minHeight || 0), y1 = base + b.height;
    if (y1 - y0 < 0.5) continue;
    const ySink = elevated ? y0 : base - 1; // walls reach 1 m below base so slopes show no gaps
    const corridor = elevated && st0.windows.type === 'glassband';
    const plinthOn = !elevated && slope > 1.5 && !st.house;
    const plinthC = [0.43, 0.42, 0.40];
    const rec = new Set(); const RS = 3;
    let outerPre = null;
    const acc = st.house ? wallsH : wallsC;
    acc.top = corridor ? -1 : y1 - base; // wall height above base (shader AO under the parapet)
    col.setHex(st.wall); const rgb = [col.r, col.g, col.b];
    col.setHex(st.trim); const trgb = [col.r, col.g, col.b];
    const w = st.windows;
    const glazedGround = !ND && st.parapet && !elevated && !plinthOn && !corridor && !og && w.type === 'punched'; // lobby-height glazing under the punched floors (shader type 2.25)
    const win = [corridor ? y1 - y0 - 0.65 : w.floorH, winTypeId(w.type) + (glazedGround ? 0.25 : 0), w.winW || 1.5, w.spacing || 4];
    let outer = clean(b.outer);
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
      let u = 0;
      for (let i = 0; i < ring.length; i++) {
        const A = ring[i], B = ring[(i + 1) % ring.length];
        const dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        const nx = -dz / len, nz = dx / len;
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
        } else quad(acc, A, B, ySink, y1, u, u + len, nx, nz, rgb, win, base);
        if (st.parapet) {
          const o = 0.2, oi = -0.15, yt = y1 + 0.7;
          const A2 = [A[0] + nx * o, A[1] + nz * o], B2 = [B[0] + nx * o, B[1] + nz * o];
          const A3 = [A[0] + nx * oi, A[1] + nz * oi], B3 = [B[0] + nx * oi, B[1] + nz * oi];
          quad(trim, A2, B2, y1 + 0.05, yt, 0, len, nx, nz, trgb);
          quad(trim, B3, A3, y1 + 0.05, yt, 0, len, -nx, -nz, trgb);
          for (const q of [A2, B2, B3, A2, B3, A3]) { trim.p.push(q[0], yt, q[1]); trim.n.push(0, 1, 0); trim.uv.push(0, 0); trim.c.push(trgb[0], trgb[1], trgb[2]); }
        }
        u += len;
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
    // entrances: OSM entrance points that sit on this campus building's wall get a dark glazed door, a frame and a small canopy (all in the trim mesh)
    if (!ND && st.parapet && !elevated && !corridor && !og && terrain && data.points && data.points.entrance) {
      const used = [];
      for (const e of data.points.entrance) {
        let hit = null;
        // OSM entrance nodes mostly sit on a footprint corner: put the door on the longer adjoining wall, a few metres in from that corner
        let vi = -1; for (let i = 0; i < outer.length; i++) if (Math.hypot(outer[i][0] - e[0], outer[i][1] - e[1]) < 1.0) { vi = i; break; }
        const mk = (A, B, t) => { const dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz); return { px: A[0] + dx * t / len, pz: A[1] + dz * t / len, ex: dx / len, ez: dz / len }; };
        if (vi >= 0) {
          const n = outer.length, C = outer[vi], Nx = outer[(vi + 1) % n], Pv = outer[(vi - 1 + n) % n];
          const lN = Math.hypot(Nx[0] - C[0], Nx[1] - C[1]), lP = Math.hypot(Pv[0] - C[0], Pv[1] - C[1]);
          if (Math.max(lN, lP) >= 6) hit = lN >= lP ? mk(C, Nx, Math.min(4.5, lN / 2)) : mk(Pv, C, lP - Math.min(4.5, lP / 2));
        } else {
          for (let i = 0; i < outer.length && !hit; i++) {
            const A = outer[i], B = outer[(i + 1) % outer.length], dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz);
            if (len < 6) continue;
            const t = ((e[0] - A[0]) * dx + (e[1] - A[1]) * dz) / len;
            if (t < 2.4 || t > len - 2.4) continue;
            if (Math.hypot(e[0] - (A[0] + dx * t / len), e[1] - (A[1] + dz * t / len)) < 2.5) hit = mk(A, B, t);
          }
        }
        if (!hit || used.some((q) => Math.hypot(q[0] - hit.px, q[1] - hit.pz) < 5)) continue;
        used.push([hit.px, hit.pz]);
        const { px, pz, ex, ez } = hit, nx = -ez, nz = ex;
        const gy = terrain.heightAt(px + nx * 0.5, pz + nz * 0.5);
        const P = (t, o) => [px + ex * t + nx * o, pz + ez * t + nz * o];
        const box = (t0, t1, o0, o1, ya, yb, c) => {
          quad(trim, P(t0, o1), P(t1, o1), ya, yb, 0, 1, nx, nz, c);
          quad(trim, P(t0, o0), P(t0, o1), ya, yb, 0, 1, -ex, -ez, c);
          quad(trim, P(t1, o1), P(t1, o0), ya, yb, 0, 1, ex, ez, c);
          for (const [yy, ny] of [[yb, 1], [ya, -1]]) for (const q of [P(t0, o0), P(t1, o0), P(t1, o1), P(t0, o0), P(t1, o1), P(t0, o1)]) { trim.p.push(q[0], yy, q[1]); trim.n.push(0, ny, 0); trim.uv.push(0, 0); trim.c.push(c[0], c[1], c[2]); }
        };
        const frame = [0.62, 0.60, 0.56], dark = [0.06, 0.09, 0.12];
        box(-1.1, 1.1, 0.0, 0.05, gy, gy + 2.5, dark);                       // glazed doors, recessed between the jambs
        box(-0.04, 0.04, 0.04, 0.08, gy, gy + 2.5, [0.55, 0.55, 0.53]);      // centre mullion
        box(-1.4, -1.1, 0.0, 0.2, gy, gy + 2.5, frame);                      // jambs
        box(1.1, 1.4, 0.0, 0.2, gy, gy + 2.5, frame);
        box(-1.4, 1.4, 0.0, 0.2, gy + 2.5, gy + 2.78, frame);                // head
        box(-2.1, 2.1, 0.0, 2.3, gy + 3.0, gy + 3.2, [0.24, 0.25, 0.27]);    // canopy slab
      }
    }
    // rooftop mechanical boxes on big campus roofs
    if (st.parapet && !st.house) {
      const xs = outer.map((p) => p[0]), zs = outer.map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      const area = Math.abs(signedArea(outer));
      const cnt = area > 1500 ? 3 : area > 400 ? 2 : area > 150 ? 1 : 0;
      let seed = Math.abs(Math.floor(outer[0][0] * 7 + outer[0][1] * 13)) + 1, placed = 0;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const inside = (x, z, r) => [[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r]].every(([px, pz]) => pip(px, pz, outer) && !holes.some((hh) => pip(px, pz, hh)));
      for (let t = 0; t < 30 && placed < cnt; t++) {
        const bx = x0 + rnd() * (x1 - x0), bz = z0 + rnd() * (z1 - z0), r = 1.2 + rnd() * 1.6, hh = 1.2 + rnd() * 1.6;
        if (!inside(bx, bz, r + 1.5)) continue;
        placed++;
        const mrgb = [0.42, 0.43, 0.44];
        const c = [[bx - r, bz - r], [bx + r, bz - r], [bx + r, bz + r], [bx - r, bz + r]];
        const yb = y1 + 0.03;
        for (let k = 0; k < 4; k++) {
          const A = c[k], B = c[(k + 1) % 4], ax = (A[0] + B[0]) / 2 - bx, az = (A[1] + B[1]) / 2 - bz, l = Math.hypot(ax, az);
          quad(trim, A, B, yb, yb + hh, 0, 2 * r, ax / l, az / l, mrgb);
        }
        // top face
        const T = [[c[0], c[3], c[2]], [c[0], c[2], c[1]]];
        for (const tri of T) for (const q of tri) { trim.p.push(q[0], yb + hh, q[1]); trim.n.push(0, 1, 0); trim.uv.push(0, 0); trim.c.push(0.5, 0.51, 0.52); }
      }
    }
    // small houses: hipped roof over the footprint's oriented bounding box (only when the footprint is close to a rectangle)
    if (!ND && st.house && !elevated && !holes.length) {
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

  const facade = makeFacadeMaterial({}, { perVertex: true });
  const plain = makePlainMaterial();
  const trimMat = makePlainMaterial({ doubleSide: true });
  function add(geo, mat, shadow) {
    if (!geo.attributes.position.count) return;
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = shadow; m.receiveShadow = shadow;
    m.matrixAutoUpdate = false; m.updateMatrix();
    scene.add(m);
  }
  const _q = new URLSearchParams(location.search);
  if (_q.has('nobld')) return;
  add(wallsC.geo(), facade, true);
  add(wallsH.geo(), facade, false);
  if (!new URLSearchParams(location.search).has('notrim')) add(trim.geo(), trimMat, true);
  if (roofGeos.c.length) add(mergeGeometries(roofGeos.c), plain, true);
  if (roofGeos.h.length) add(mergeGeometries(roofGeos.h), plain, false);
}
