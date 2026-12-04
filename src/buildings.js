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
  constructor(wallAttr) { this.p = []; this.n = []; this.uv = []; this.c = []; this.w = []; this.wallAttr = wallAttr; }
  geo() {
    const g = new this.THREE.BufferGeometry();
    g.setAttribute('position', new this.THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new this.THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new this.THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new this.THREE.Float32BufferAttribute(this.c, 3));
    if (this.wallAttr) g.setAttribute('aWin', new this.THREE.Float32BufferAttribute(this.w, 4));
    return g;
  }
}

export function build(ctx) {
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
      if (acc.wallAttr) acc.w.push(win[0], win[1], win[2], win[3]);
    }
  }

  for (const b of data.buildings) {
    const base = terrain ? terrain.minUnder(b.outer) : 0;
    const slope = terrain ? terrain.maxUnder(b.outer) - base : 0;
    colliders.addPolygon(b.outer, base + (b.minHeight || 0), base + b.height);
    if (b.style && claimed.has(b.style)) continue;
    const st = getStyle(b);
    const elevated = (b.minHeight || 0) > 0.5;
    const y0 = base + (b.minHeight || 0), y1 = base + b.height;
    if (y1 - y0 < 0.5) continue;
    const ySink = elevated ? y0 : base - 1; // walls reach 1 m below base so slopes show no gaps
    const plinthOn = !elevated && slope > 1.5 && !st.house;
    const plinthC = [0.43, 0.42, 0.40];
    const acc = st.house ? wallsH : wallsC;
    col.setHex(st.wall); const rgb = [col.r, col.g, col.b];
    col.setHex(st.trim); const trgb = [col.r, col.g, col.b];
    const w = st.windows; const win = [w.floorH, winTypeId(w.type), w.winW || 1.5, w.spacing || 4];
    let outer = clean(b.outer);
    if (outer.length < 3) continue;
    if (signedArea(outer) < 0) outer.reverse();
    const holes = (b.holes || []).map(clean).filter((r) => r.length >= 3).map((r) => (signedArea(r) > 0 ? r.slice().reverse() : r));
    for (const ring of [outer, ...holes]) {
      let u = 0;
      for (let i = 0; i < ring.length; i++) {
        const A = ring[i], B = ring[(i + 1) % ring.length];
        const dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        const nx = -dz / len, nz = dx / len;
        if (plinthOn) {
          const gm = Math.max(terrain.heightAt((A[0] + B[0]) / 2, (A[1] + B[1]) / 2), terrain.heightAt(A[0], A[1]), terrain.heightAt(B[0], B[1]));
          const top = Math.min(y1 - 1, base + Math.min(3, Math.max(0.9, gm - base + 0.5)));
          quad(trim, A, B, ySink, top, 0, len, nx, nz, plinthC);
          quad(acc, A, B, top, y1, u, u + len, nx, nz, rgb, win, base);
        } else quad(acc, A, B, ySink, y1, u, u + len, nx, nz, rgb, win, base);
        if (st.parapet) {
          const o = 0.18, A2 = [A[0] + nx * o, A[1] + nz * o], B2 = [B[0] + nx * o, B[1] + nz * o];
          quad(trim, A2, B2, y1 - 0.35, y1 + 0.7, 0, len, nx, nz, trgb);
          // inner face so the parapet reads from the roof side
          quad(trim, B2, A2, y1 - 0.35, y1 + 0.7, 0, len, -nx, -nz, trgb);
        }
        u += len;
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
