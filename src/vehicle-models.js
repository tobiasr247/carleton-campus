// A15: original procedural vehicles (lofted bodies, no real brands). Test page: tools/vehicle-viewer.html
// 11th: the Faculty of Engineering and Design work truck (user's own request, docs/ROUND9.md row F). FED_LIVERY = false removes its door decals.
// API (A14): makeVehicle(id, THREE, ctx, {color}) -> { group, wheels:[{node,steer,front,left}], steeringWheel?, setBrake(b), setLights(b), setLOD('near'|'far') }
// group origin = ground under wheelbase centre, forward = -z, x right, metres.
// Animate: wheel node.rotation.y = steer angle (rad, + = left), node.rotation.x -= speed*dt/wheelRadius (roll forward);
//          steeringWheel.rotation.z = steer*steeringWheel.userData.ratio (+ = left; ratio is 5 for all, handlebars divide it back). Don't touch its other rotations.
// Near LOD: 6 draw calls (paint, trim, glass, lamps, 4 wheels instanced, steering wheel; 2-wheelers/cart fewer). Far: 1. Wheel meshes
// are instanced and follow the wheel nodes automatically (in updateMatrixWorld), so just rotate the nodes.
export const FED_LIVERY = true;
const S = (id, name, length, width, height, wheelBase, track, wheelRadius, mass, topSpeed, accel, brake, steerMax, grip, sound, seat, hood, dist, camH, extra) =>
  ({ id, name, length, width, height, wheelBase, track, wheelRadius, mass, topSpeed, accel, brake, steerMax, grip, sound, seat, hood, chase: { dist, height: camH }, ...extra });
export const SPECS = [
  S('escooter', 'Glide e-scooter', 1.15, 0.6, 1.18, 0.84, 0, 0.13, 90, 9, 3, 5, 0.7, 0.9, 'ev', [0, 1.56, 0.62], [0, 1.35, -0.35], 3.2, 1.9, { twoWheel: true }),
  S('moped', 'Piccola 50', 1.82, 0.72, 1.15, 1.28, 0, 0.23, 170, 18, 3.5, 6, 0.62, 0.95, 'small', [0, 1.42, 0.22], [0, 1.25, -0.6], 3.8, 1.9, { twoWheel: true }),
  S('golfcart', 'Fairway cart', 2.5, 1.26, 1.86, 1.68, 1.02, 0.23, 450, 10, 2.5, 5, 0.62, 0.9, 'ev', [-0.28, 1.5, 0.12], [0, 1.45, -0.8], 4.8, 2.3),
  S('hatch', 'Juniper hatch', 3.98, 1.76, 1.48, 2.56, 1.52, 0.325, 1200, 45, 4.2, 9, 0.6, 1.0, 'small', [-0.36, 1.2, 0.02], [0, 1.3, -0.8], 5.6, 2.1),
  S('sedan', 'Meridian sedan', 4.82, 1.86, 1.45, 2.84, 1.58, 0.345, 1550, 52, 4.5, 9, 0.58, 1.0, 'v6', [-0.37, 1.18, 0.1], [0, 1.28, -0.85], 6.2, 2.1),
  S('pickup', 'Ridgeback pickup', 5.6, 2.0, 1.93, 3.55, 1.7, 0.4, 2300, 46, 3.8, 8, 0.55, 0.92, 'v6', [-0.42, 1.66, -0.38], [0, 1.75, -1.35], 7.4, 2.7),
  S('van', 'Campus van', 5.32, 2.02, 2.34, 3.3, 1.72, 0.36, 2500, 40, 3, 8, 0.56, 0.9, 'diesel', [-0.45, 1.7, -1.25], [0, 1.8, -2.05], 7.6, 3.0),
  S('wagon80s', 'Northwind wagon', 4.74, 1.76, 1.47, 2.72, 1.48, 0.32, 1400, 41, 3.2, 7, 0.58, 0.9, 'v6', [-0.36, 1.2, 0.02], [0, 1.28, -0.85], 6.2, 2.1),
  S('coupe', 'Kestrel coupe', 4.42, 1.86, 1.3, 2.62, 1.6, 0.34, 1400, 68, 6.5, 11, 0.56, 1.1, 'v6', [-0.36, 1.06, 0.14], [0, 1.15, -0.75], 5.8, 1.9),
  S('hypercar', 'Corvida Aria', 4.66, 2.04, 1.18, 2.78, 1.7, 0.355, 1250, 106, 12, 16, 0.52, 1.35, 'v12', [-0.33, 0.96, -0.08], [0, 1.02, -0.9], 6.0, 1.75),
  S('fedtruck', 'FED truck', 5.88, 2.08, 2.16, 3.73, 1.76, 0.41, 2400, 46, 3.8, 8, 0.55, 0.92, 'v6', [-0.44, 1.74, -0.36], [0, 1.86, -1.45], 7.8, 2.8),
];

// ---------------------------------------------------------------- materials descriptors (vertex data)
let T; // THREE, set on first call
const M = (hex, rough = 0.6, metal = 0, carbon = 0, lamp = 0) => ({ hex, s: [rough, metal, carbon], l: lamp });
const PAINT = M(0xffffff), BLACK = M(0x141518, 0.62), GLOSS = M(0x07080a, 0.14, 0.1), RUBBER = M(0x121212, 0.92), CHROME = M(0xe4e8ee, 0.1, 1),
  ALU = M(0xb8bec6, 0.28, 0.9), GUN = M(0x3c4046, 0.3, 0.85), CARBON = M(0x1a1c20, 0.22, 0.3, 1), LINING = M(0x55524c, 0.95), DASH = M(0x23242a, 0.65),
  LEATHER = M(0x3a2b22, 0.5), TAN = M(0xb59a74, 0.55), CLOTH = M(0x2c2f36, 0.95), REDCAL = M(0xc01418, 0.35, 0.2), WHITE = M(0xeeeeea, 0.45),
  PLATE = M(0xf2f4f6, 0.4), INK = M(0x10245a, 0.5), SEAM = M(0x040405, 0.7), WOOD = M(0x6e4321, 0.45), LINER = M(0x0a0a0b, 1),
  HEAD = M(0xdfe8f2, 0.08, 0.6, 0, 0), TAIL = M(0xa3070d, 0.15, 0.2, 0, 1), AMBER = M(0xe07a08, 0.2, 0.2, 0, 2), GAUGE = M(0x48b8d8, 0.4, 0, 0, 3);

// ---------------------------------------------------------------- geometry builder
class Builder {
  constructor() { this.bins = {}; }
  bin(n) { return this.bins[n] ||= { p: [], n: [], c: [], s: [], l: [] }; }
  vert(b, p, n, m) { const c = colOf(m.hex); b.p.push(p.x, p.y, p.z); b.n.push(n.x, n.y, n.z); b.c.push(c.r, c.g, c.b); b.s.push(...m.s); b.l.push(m.l); }
  tri(name, m, a, b, c, na, nb, nc) {
    const B = this.bin(name);
    if (!na) { na = new T.Vector3().subVectors(b, a).cross(new T.Vector3().subVectors(c, a)); if (na.lengthSq() < 1e-14) return; na.normalize(); nb = nc = na; }
    this.vert(B, a, na, m); this.vert(B, b, nb, m); this.vert(B, c, nc, m);
  }
  quad(name, m, a, b, c, d) { this.tri(name, m, a, b, c); this.tri(name, m, a, c, d); } // CCW seen from the visible side
  // pts[i][j]; default face normal = dj x di. pick(i,j) -> [bin, mat] or null. Auto-smooth with a crease angle.
  grid(pts, pick, { flip = false, crease = 50 } = {}) {
    const I = pts.length - 1, J = pts[0].length - 1, F = [], a = new T.Vector3(), b = new T.Vector3(), cos = Math.cos(crease * Math.PI / 180);
    for (let i = 0; i < I; i++) { F[i] = []; for (let j = 0; j < J; j++) {
      a.subVectors(pts[i + 1][j + 1], pts[i][j]); b.subVectors(pts[i + 1][j], pts[i][j + 1]);
      const n = new T.Vector3().crossVectors(a, b); if (flip) n.negate();
      const l = n.length(); F[i][j] = l > 1e-9 ? n.divideScalar(l) : null;
    } }
    const vn = (i, j, f) => { const n = new T.Vector3(); for (let di = -1; di <= 0; di++) for (let dj = -1; dj <= 0; dj++) { const g = F[i + di]?.[j + dj]; if (g && g.dot(f) > cos) n.add(g); } return n.lengthSq() ? n.normalize() : f; };
    for (let i = 0; i < I; i++) for (let j = 0; j < J; j++) {
      const f = F[i][j]; if (!f) continue; const k = pick(i, j); if (!k) continue;
      const q = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]]; if (flip) q.reverse();
      const P = q.map(([x, y]) => pts[x][y]), N = q.map(([x, y]) => vn(x, y, f));
      this.tri(k[0], k[1], P[0], P[1], P[2], N[0], N[1], N[2]); this.tri(k[0], k[1], P[0], P[2], P[3], N[0], N[2], N[3]);
    }
  }
  geo(name, g, m, pos = [0, 0, 0], rot = [0, 0, 0]) { // add a three.js primitive
    const h = g.index ? g.toNonIndexed() : g;
    h.applyMatrix4(new T.Matrix4().compose(new T.Vector3(...pos), new T.Quaternion().setFromEuler(new T.Euler(...rot)), new T.Vector3(1, 1, 1)));
    const p = h.attributes.position, n = h.attributes.normal, B = this.bin(name), v = new T.Vector3(), w = new T.Vector3();
    for (let i = 0; i < p.count; i++) this.vert(B, v.fromBufferAttribute(p, i), w.fromBufferAttribute(n, i), m);
  }
  box(name, m, w, h, d, pos, rot) { this.geo(name, new T.BoxGeometry(w, h, d), m, pos, rot); }
  cyl(name, m, r0, r1, len, pos, rot, seg = 16, open = false) { this.geo(name, new T.CylinderGeometry(r0, r1, len, seg, 1, open), m, pos, rot); }
  tube(name, m, pts, r, seg = 8, n = 0) { const c = new T.CatmullRomCurve3(pts.map(p => new T.Vector3(...p)), false, 'catmullrom', 0.15); this.geo(name, new T.TubeGeometry(c, n || Math.max(2, pts.length * 4), r, Math.min(seg, r < 0.02 ? 6 : 8), false), m); }
  // superellipsoid: rounded boxes, seats, mirror housings, cowls. e=2 ellipsoid, 6 = nearly a box.
  blob(name, m, pos, rad, e = 2.6, rot = [0, 0, 0], nu = 14, nv = 8) {
    const q = new T.Quaternion().setFromEuler(new T.Euler(...rot)), pw = (v) => Math.sign(v) * Math.abs(v) ** (2 / e), pts = [];
    for (let i = 0; i <= nu; i++) { const th = i / nu * Math.PI * 2, row = []; for (let j = 0; j <= nv; j++) { const ph = (j / nv - 0.5) * Math.PI;
      row.push(new T.Vector3(rad[0] * pw(Math.cos(ph)) * pw(Math.cos(th)), rad[1] * pw(Math.sin(ph)), rad[2] * pw(Math.cos(ph)) * pw(Math.sin(th))).applyQuaternion(q).add(new T.Vector3(...pos))); } pts.push(row); }
    this.grid(pts, () => [name, m], { crease: 75 });
  }
  build(name) {
    const b = this.bins[name]; if (!b || !b.p.length) return null;
    const g = new T.BufferGeometry(), A = (k, n) => new T.Float32BufferAttribute(b[k], n);
    g.setAttribute('position', A('p', 3)); g.setAttribute('normal', A('n', 3)); g.setAttribute('color', A('c', 3)); g.setAttribute('surf', A('s', 3)); g.setAttribute('lamp', A('l', 1));
    g.computeBoundingSphere(); return g;
  }
  tris() { return Object.values(this.bins).reduce((a, b) => a + b.p.length / 9, 0); }
}
const colCache = new Map();
const colOf = hex => colCache.get(hex) || colCache.set(hex, new T.Color(hex)).get(hex);
const V = (x, y, z) => new T.Vector3(x, y, z);
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
// monotone cubic through [[x,v],..] (no overshoot, so profiles behave)
function curve(p) {
  const n = p.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d[i] = (p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]);
  for (let i = 0; i < n; i++) m[i] = i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]);
  return x => {
    if (x <= p[0][0]) return p[0][1]; if (x >= p[n - 1][0]) return p[n - 1][1];
    let i = 0; while (x > p[i + 1][0]) i++;
    const h = p[i + 1][0] - p[i][0], t = (x - p[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return p[i][1] * (2 * t3 - 3 * t2 + 1) + h * m[i] * (t3 - 2 * t2 + t) + p[i + 1][1] * (-2 * t3 + 3 * t2) + h * m[i + 1] * (t3 - t2);
  };
}

// ---------------------------------------------------------------- tiny 3x5 pixel font for plates
const FONT = { A: '25755', B: '65656', C: '34443', E: '74647', F: '74644', I: '72227', N: '57775', O: '25552', R: '65655', S: '34216', T: '72222', U: '55557', V: '55552', K: '55655', M: '57755', P: '65644', L: '44447', D: '65556', G: '34553', H: '55755', Y: '55222', W: '55775', 0: '75557', 1: '26227', 2: '61247', 3: '61216', 5: '74616', 6: '34757', 7: '71222', 8: '75757', 9: '75716', 4: '55711', ' ': '00000', '-': '00700' };
function plate(B, text, x, y, z, dir) { // dir -1 = faces front (-z), +1 = faces rear
  B.box('trim', PLATE, 0.34, 0.165, 0.012, [x, y, z]);
  B.box('trim', INK, 0.31, 0.012, 0.004, [x, y + 0.064, z + dir * 0.008]);
  const px = Math.min(0.0165, 0.29 / (text.length * 4)), py = 0.018;
  [...text].forEach((ch, c) => (FONT[ch] || FONT[' ']).split('').forEach((row, r) => { for (let k = 0; k < 3; k++) if (+row & (4 >> k)) {
    const u = (c * 4 + k - (text.length * 4 - 1) / 2 + 0) * px;
    const cx = x + dir * u, cy = y + 0.027 - r * py - 0.01, h = px / 2, hy = py / 2, zz = z + dir * 0.0075;
    B.quad('trim', INK, V(cx - dir * h, cy - hy, zz), V(cx + dir * h, cy - hy, zz), V(cx + dir * h, cy + hy, zz), V(cx - dir * h, cy + hy, zz));
  } }));
}

// ---------------------------------------------------------------- road wheels (axle = x, outer face +x)
function wheelGeo(B, o, seg = 36) {
  const { r, w, rim = 0.68, style = 'multi', spokes = 10, face = ALU, cap = GUN } = o, R = r * rim, h = w / 2;
  const lathe = (prof, m, crease = 45) => { const pts = []; for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); pts.push(prof.map(([x, q]) => V(x, q * c, q * s))); } B.grid(pts, () => ['wheel', m], { flip: true, crease }); };
  const sw = r - R;
  lathe([[-h * 0.86, R], [-h, R + sw * 0.45], [-h * 0.92, r - sw * 0.14], [-h * 0.66, r], [-h * 0.22, r], [0, r - 0.011], [h * 0.22, r], [h * 0.66, r], [h * 0.92, r - sw * 0.14], [h, R + sw * 0.45], [h * 0.86, R]], RUBBER, 60);
  lathe([[h * 0.86, R], [h * 0.93, R - 0.008], [h * 0.9, R - 0.022], [h * 0.66, R - 0.032]], face); // outer lip
  lathe([[h * 0.66, R - 0.032], [-h * 0.55, R - 0.045], [-h * 0.55, 0.01]], GUN);                   // barrel + back
  lathe([[-h * 0.86, R], [-h * 0.55, R - 0.045]], GUN);
  if (!o.noDisc) lathe([[-h * 0.2, R * 0.8], [-h * 0.05, R * 0.8], [h * 0.02, R * 0.34], [h * 0.02, 0.01]], M(0x6e7176, 0.4, 0.85));
  const hx = h * (style === 'dish' || style === 'hubcap' ? 0.66 : 0.8), hr = Math.max(0.028, R * 0.22);
  if (style === 'steel') { // pressed steel disc: ring of round holes, plain eight-lobed centre
    lathe([[h * 0.66, R - 0.034], [h * 0.5, R * 0.87], [h * 0.74, R * 0.8], [h * 0.74, R * 0.5], [h * 0.9, R * 0.42], [h * 0.9, R * 0.3]], face, 30);
    for (let k = 0; k < 14; k++) {
      const a = k / 14 * Math.PI * 2, q = R * 0.65, pos = [h * 0.74 + 0.003, q * Math.cos(a), q * Math.sin(a)];
      B.geo('wheel', new T.CircleGeometry(R * 0.095, 10), LINER, pos, [0, Math.PI / 2, 0]);
      B.geo('wheel', new T.TorusGeometry(R * 0.1, 0.005, 4, 12), ALU, pos, [0, Math.PI / 2, 0]);
    }
    lathe([[h * 0.9, R * 0.3], [h * 0.98, R * 0.27], [h * 1.04, R * 0.15], [h * 1.05, 0.002]], cap, 35);
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; B.cyl('wheel', cap, 0.022, 0.026, h * 0.2, [h * 0.95, R * 0.29 * Math.cos(a), R * 0.29 * Math.sin(a)], [0, 0, -Math.PI / 2], 8); }
  } else if (style === 'hubcap') lathe([[h * 0.66, R - 0.034], [h * 0.82, R * 0.78], [h * 0.74, R * 0.62], [h * 0.92, R * 0.34], [h * 0.98, R * 0.12], [h, 0.002]], face, 35);
  else {
    const at = (x, q, a) => V(x, q * Math.cos(a), q * Math.sin(a));
    const spoke = (a0, a1, w0, w1, x0, x1) => { // hub(a0) -> rim(a1), tapered, bevelled
      const sec = (q, a, wd, x) => { const da = wd / 2 / q; return [at(x - 0.04, q, a - da), at(x, q, a - da * 0.55), at(x, q, a + da * 0.55), at(x - 0.04, q, a + da)]; };
      B.grid([sec(hr * 0.7, a0, w0, x0), sec(R * 0.62, mix(a0, a1, 0.6), mix(w0, w1, 0.6), mix(x0, x1, 0.6) - 0.008), sec(R - 0.02, a1, w1, x1)], () => ['wheel', face], { flip: true, crease: 25 });
    };
    for (let k = 0; k < spokes; k++) {
      const a = k / spokes * Math.PI * 2;
      if (style === 'split') { for (const s of [-1, 1]) spoke(a + s * 0.07, a + s * 0.19, R * 0.11, R * 0.09, hx, h * 0.84); }
      else if (style === 'turbine') spoke(a, a + 0.55, R * 0.17, R * 0.2, hx, h * 0.84);
      else if (style === 'star') spoke(a, a, R * 0.34, R * 0.2, hx, h * 0.84);
      else spoke(a, a, R * (style === 'dish' ? 0.3 : 0.14), R * (style === 'dish' ? 0.36 : 0.12), hx, h * 0.82);
    }
    lathe([[hx - 0.05, hr * 1.15], [hx + 0.005, hr], [hx + 0.02, hr * 0.55], [hx + 0.024, 0.002]], face);
    lathe([[hx + 0.022, hr * 0.42], [hx + 0.034, hr * 0.3], [hx + 0.036, 0.002]], cap);
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + 0.3; B.cyl('wheel', CHROME, 0.008, 0.01, 0.02, [hx + 0.016, hr * 0.74 * Math.cos(a), hr * 0.74 * Math.sin(a)], [0, 0, Math.PI / 2], 4); }
  }
}

// ---------------------------------------------------------------- lofted car body
// u = distance from the nose (m). z = z0 + u.
function carBody(B, c, s, far) {
  const L = s.length, wr = s.wheelRadius, z0 = -s.wheelBase / 2 - c.fo, Ra = c.arch, sill = c.sill;
  const ap = c.archPow || 2, sp = v => Math.sign(v) * Math.abs(v) ** (2 / ap); // arch outline: superellipse
  const Wc = curve(c.W), ySc = curve(c.yS), yCc = curve(c.yC), roof = curve(c.roof), gwC = curve(c.gw), kS = curve(c.side || [[0, 0.925], [0.1, 0.975], [0.45, 1], [0.72, 0.988], [0.9, 0.95], [1, 0.9]]);
  const axles = [c.fo, c.fo + s.wheelBase], pT = c.topPow || 4;
  // rounded ends: quarter circle in plan (a = width pulled in over the last r metres), top edge drops, bottom tucks up
  const endK = (e, d) => !e || d >= e.r ? 0 : 1 - Math.sqrt(1 - (1 - d / e.r) ** 2);
  const W = u => Wc(u) * (1 - (c.noseR?.a || 0) * endK(c.noseR, u) - (c.tailR?.a || 0) * endK(c.tailR, L - u));
  const drop = u => (c.tailR?.drop || 0) * endK(c.tailR, L - u) + (c.noseR?.drop || 0) * endK(c.noseR, u);
  const yS = u => ySc(u) - drop(u), yC = u => yCc(u) - drop(u), creaseY = u => yS(u) - c.shoulder;
  const yB = u => { let y = sill + (c.tailR?.tuck || 0) * smooth(L - 0.45, L, u); for (const a of axles) { const d = Math.abs(u - a); if (d < Ra) y = Math.max(y, wr + (Ra ** ap - d ** ap) ** (1 / ap)); } return Math.min(y, yS(u) - 0.05); };
  const sideX = (y, u) => {
    let x = W(u) * kS(clamp((y - sill) / (yS(u) - sill)));
    if (c.flare) for (const a of axles) { const d = (Math.abs(u - a) ** ap + Math.abs(y - wr) ** ap) ** (1 / ap) - Ra; if (d > -0.02 && d < 0.14) x += c.flare * (1 - smooth(0.02, 0.14, d)); }
    if (c.shoulder && !far) { const d = y - creaseY(u); x += 0.022 * (d < 0 ? clamp(1 + d / 0.07) : clamp(1 - d / 0.02)) * smooth(0.2, 0.6, u) * smooth(0.15, 0.55, L - u); }
    if (c.dent && !far) x -= c.dent(u, y);
    return x;
  };
  const xS = u => sideX(yS(u), u);
  const topY = (x, u) => mix(yC(u), yS(u), Math.min(1, Math.abs(x) / xS(u)) ** pT);
  const gw = u => Math.min(gwC(u), xS(u) - 0.025);
  const R = far ? [0, 0.45, 0.85, 1] : [0, 0.05, 0.14, 0.27, 0.42, 0.57, 0.7, 0.81, 0.9, 0.955, 1];
  const G = far ? [1, 0.5, 0] : [1, 0.86, 0.68, 0.46, 0.24, 0];
  const nose = c.noseBulge ?? 0.07, tail = c.tailBulge ?? 0.05;
  const gF = c.gF, gR = c.gR, bed = c.bed;

  // stations
  const zs = new Set(), add = u => { if (u >= 0 && u <= L) zs.add(Math.round(u * 1000) / 1000); };
  const step = far ? 0.6 : 0.17; for (let u = 0; u < L; u += step) add(u); add(L);
  if (!far) [0.015, 0.04, 0.08].forEach(u => { add(u); add(L - u); });
  for (const a of axles) { const q = Math.asin(clamp((sill - wr) / Ra, -1, 1)), n = far ? 4 : 14; for (let i = 0; i <= n; i++) add(a - Ra * sp(Math.cos(q + (Math.PI - 2 * q) * i / n))); if (!far) { add(a - Ra - 0.035); add(a + Ra + 0.035); } }
  if (c.stations && !far) c.stations.forEach(add);
  if (!far) for (const [e, at] of [[c.noseR, d => d], [c.tailR, d => L - d]]) if (e) for (const f of [0.015, 0.09, 0.23, 0.43, 0.66, 1]) add(at(e.r * f));
  add(gF + 0.04); add(gR - 0.04); if (bed) { add(bed[0]); add(bed[1]); }
  const us = [...zs].sort((a, b) => a - b).filter((u, i, a) => !i || u - a[i - 1] > 0.008);

  const nR = R.length - 1;
  const topXs = u => { const e = xS(u), g = gw(u); return [...(far ? [0.3, 0.72] : [0.14, 0.36, 0.64, 0.86]).map(f => mix(e, g, f)), ...G.map(f => g * f)]; };
  const rowY = u => { // side rows from the bottom edge to the shoulder; three of them pin the crease
    const b = yB(u), t = yS(u), ys = R.map(r => mix(b, t, r));
    if (c.shoulder && !far) { const cy = creaseY(u); [cy - 0.07, cy, cy + 0.02].forEach((y, i) => { ys[7 + i] = y; }); for (let i = 1; i <= 9; i++) ys[i] = Math.min(t - 0.004 * (10 - i), Math.max(ys[i], ys[i - 1] + 0.004)); }
    return ys;
  };
  const half = u => {
    const z = z0 + u, side = rowY(u).map(y => V(sideX(y, u), y, z));
    return side.concat(topXs(u).map(x => V(x, topY(x, u), z)));
  };
  const sect = u => { const h = half(u); return h.concat(h.slice(0, -1).reverse().map(p => V(-p.x, p.y, p.z))); };
  const rows = us.map(sect), N = rows[0].length - 1, nH = (N) / 2;
  const clad = c.cladding, roofOpen = nR + (far ? 3 : 5); // first column index inside the greenhouse base
  B.grid(rows, (i, j) => {
    const um = (us[i] + us[i + 1]) / 2, k = j < nH ? j : N - 1 - j; // column from the bottom edge
    if (k >= roofOpen - 1 && um > gF + 0.04 && um < gR - 0.04) return null;           // cabin opening
    if (bed && k >= nR + 1 && um > bed[0] && um < bed[1]) return null;                  // pickup bed
    if (k < (far ? 1 : 2) && clad) return ['trim', clad];
    if (c.paintAt) { const m = c.paintAt(um, k, nR); if (m) return ['trim', m]; }
    return ['paint', PAINT];
  }, { crease: c.crease || 55 });

  // end caps (rounded nose / tail) and their surface functions
  const faceZ = (x, y, front) => {
    const u = front ? 0 : L, b = yB(u), v = clamp((y - b) / (topY(x, u) - b)), a = clamp(Math.abs(x) / Math.max(0.05, sideX(mix(b, yS(u), v), u)));
    const bulge = (front ? nose : tail) * (1 - a ** 4) * (1 - Math.abs(2 * v - 1) ** 6 * 0.85) * (v > 0.999 || a > 0.999 ? 0 : 1);
    return front ? z0 - bulge : z0 + L + bulge;
  };
  for (const front of [true, false]) {
    const u = front ? 0 : L, b = yB(u), e = xS(u), half = topXs(u).map(x => x / e), base = [1, ...half], fine = base.flatMap((a, i) => i && !far && base[i - 1] - a > 0.17 ? [(a + base[i - 1]) / 2, a] : [a]), as = [...fine, ...fine.slice(0, -1).reverse().map(a => -a)];
    const vs = rowY(u).map(y => (y - b) / (yS(u) - b)), pts = as.map(a => vs.map(v => { const x = a * sideX(mix(b, yS(u), v), u), y = b + v * (topY(a * e, u) - b); return V(x, y, faceZ(x, y, front)); }));
    B.grid(pts, (i, j) => (clad && j < (far ? 1 : 2)) ? ['trim', clad] : ['paint', PAINT], { flip: front, crease: 60 });
  }

  // ---- greenhouse
  const Hmax = Math.max(...c.roof.map(p => p[1])) - yS(gF);
  const ghAt = u => { const g = gw(u), yb = topY(g, u), Hr = Math.max(0.004, roof(u) - yb), crown = (c.crown ?? 0.05) * clamp(Hr / Hmax), H = Math.max(0.003, Hr - crown); return { g, yb, H, crown, xr: g - c.tumble * H - 0.04 * clamp(H * 4) }; };
  const F = far ? [0, 0.5, 1] : [0, 0.08, 0.3, 0.55, 0.78, 0.945, 1], T2 = far ? [0.5, 0] : [0.945, 0.69, 0.46, 0.23, 0];
  const ghHalf = u => {
    const { g, yb, H, crown, xr } = ghAt(u), z = z0 + u;
    const side = F.map(f => V(g - c.tumble * H * f - (f >= 1 ? 0.028 : f >= 0.9 ? 0.006 : 0) * clamp(H * 4), yb + H * f - (f ? 0 : 0.028), z)); // base dips below the body top: no slivers
    return side.concat(T2.map(t => V(xr * t, yb + H + crown * (1 - t * t), z)));
  };
  const ghTopY = (x, u) => { const { yb, H, crown, xr } = ghAt(u); return yb + H + crown * (1 - Math.min(1, x / xr) ** 2); };
  const gz = new Set(); const addG = u => { if (u >= gF && u <= gR) gz.add(Math.round(u * 1000) / 1000); };
  [gF, gR, c.wsTop, c.rwTop, ...c.win.flat()].forEach(addG);
  const n = Math.ceil((gR - gF) / (far ? 0.5 : 0.16)); for (let i = 0; i <= n; i++) addG(gF + (gR - gF) * i / n);
  const gus = [...gz].sort((a, b) => a - b).filter((u, i, a) => !i || u - a[i - 1] > 0.004);
  const grows = gus.map(u => { const h = ghHalf(u); return h.concat(h.slice(0, -1).reverse().map(p => V(-p.x, p.y, p.z))); });
  const gN = grows[0].length - 1, gH = gN / 2, nF = F.length - 1;
  const winAt = u => c.win.some(([a, b]) => u > a && u < b);
  const paintM = c.roofMat ? ['trim', c.roofMat] : ['paint', PAINT];
  const glassy = ['glass', GLOSS];
  const ghPick = (i, j) => {
    const um = (gus[i] + gus[i + 1]) / 2, k = j < gH ? j : gN - 1 - j;
    if (k < nF) { // side
      if (!far && k === 0) return um > c.win[0][0] - 0.2 && um < c.win[c.win.length - 1][1] + 0.05 ? ['trim', c.seal || GLOSS] : ['paint', PAINT];
      if (k < nF - 1 || far && k === 0) { if (winAt(um) || (!far && um < c.win[0][0] && um > gF + 0.08)) return glassy; const inside = um > c.win[0][0] && um < c.win[c.win.length - 1][1]; return inside ? ['trim', c.pillar || GLOSS] : ['paint', PAINT]; }
      return c.blackTop && um > c.win[0][0] && um < c.win[c.win.length - 1][1] ? ['trim', GLOSS] : ['paint', PAINT];
    }
    const m = k - nF;
    if (m === 0 && !far) return ['paint', PAINT];
    if (um < c.wsTop) return glassy;
    if (um > c.rwTop) return c.solidRear ? ['paint', PAINT] : glassy;
    return paintM;
  };
  B.grid(grows, ghPick, { crease: c.crease || 40 });
  if (!far) { // headliner: the same shell, inset and facing inwards
    const inner = grows.map(r => r.map(p => V(p.x * 0.975, p.y - 0.014, p.z)));
    B.grid(inner, (i, j) => { // beside the windscreen only the roof-edge strip is lined, which keeps the A-pillars slim from the seat
      const k = j < gH ? j : gN - 1 - j, um = (gus[i] + gus[i + 1]) / 2;
      return ghPick(i, j)[0] === 'glass' || (k === nF - 1 && um < c.wsTop) ? null : ['trim', LINING];
    }, { flip: true });
  }

  // ---- surface helpers for details
  const off = 0.006;
  const face = (front, x, y) => V(x, y, faceZ(x, y, front) + (front ? -off : off));
  const kit = {
    B, L, z0, sideX, topY, yS, yC, yB, gw, ghAt, ghTopY, faceZ, axles, wr, Ra, far,
    // flat-on-the-face patch: corners [x,y] in order, mapped onto nose (front) or tail
    patch(front, m, q, bin = 'trim', lift = 0, nx = 8, ny = 4) {
      const pts = [];
      for (let i = 0; i <= nx; i++) { const t = i / nx, row = []; for (let j = 0; j <= ny; j++) { const v = j / ny;
        const x = mix(mix(q[0][0], q[1][0], t), mix(q[3][0], q[2][0], t), v), y = mix(mix(q[0][1], q[1][1], t), mix(q[3][1], q[2][1], t), v), p = face(front, x, y); p.z += front ? -lift : lift; row.push(p); } pts.push(row); }
      const nrm = new T.Vector3().subVectors(pts[0][ny], pts[0][0]).cross(new T.Vector3().subVectors(pts[nx][0], pts[0][0]));
      B.grid(pts, () => [bin, m], { flip: (nrm.z < 0) !== front, crease: 80 });
    },
    mpatch(front, m, q, bin, lift, nx, ny) { this.patch(front, m, q, bin, lift, nx, ny); this.patch(front, m, q.map(([x, y]) => [-x, y]), bin, lift, nx, ny); },
    // patch on the body side (both sides): corners [u,y]
    side(m, q, bin = 'trim', lift = 0, nx = 10, ny = 4) {
      for (const sg of [1, -1]) {
        const pts = [];
        for (let i = 0; i <= nx; i++) { const t = i / nx, row = []; for (let j = 0; j <= ny; j++) { const v = j / ny;
          const u = mix(mix(q[0][0], q[1][0], t), mix(q[3][0], q[2][0], t), v), y = mix(mix(q[0][1], q[1][1], t), mix(q[3][1], q[2][1], t), v); row.push(V(sg * (sideX(y, u) + off + lift), y, z0 + u)); } pts.push(row); }
        const nrm = new T.Vector3().subVectors(pts[0][ny], pts[0][0]).cross(new T.Vector3().subVectors(pts[nx][0], pts[0][0]));
        B.grid(pts, () => [bin, m], { flip: nrm.x * sg < 0, crease: 80 });
      }
    },
    // thin dark shut line along a path on a surface. path points [a,b]; kind 'side' [u,y] (mirrored), 'top' [x,u], 'gh' [x,u]
    seam(kind, path, width = 0.009, m = c.seamMat || SEAM) {
      const signs = [1, -1];
      for (const sg of signs) {
        const at = kind === 'side' ? (a, b) => V(sg * (sideX(b, a) + 0.004), b, z0 + a) : kind === 'top' ? (a, b) => V(sg * a, topY(a, b) + 0.005, z0 + b) : (a, b) => V(sg * a, ghTopY(a, b) + 0.005, z0 + b);
        const pts = [];
        for (let k = 0; k < path.length - 1; k++) { const [a0, b0] = path[k], [a1, b1] = path[k + 1], d = Math.max(2, Math.ceil(Math.hypot(a1 - a0, b1 - b0) / 0.14)); for (let i = k ? 1 : 0; i <= d; i++) pts.push([mix(a0, a1, i / d), mix(b0, b1, i / d)]); }
        for (let i = 0; i < pts.length - 1; i++) {
          const [a0, b0] = pts[i], [a1, b1] = pts[i + 1]; let da = a1 - a0, db = b1 - b0; const l = Math.hypot(da, db) || 1; da /= l; db /= l;
          const h = width / 2, q = [at(a0 - db * h, b0 + da * h), at(a0 + db * h, b0 - da * h), at(a1 + db * h, b1 - da * h), at(a1 - db * h, b1 + da * h)];
          const nrm = new T.Vector3().subVectors(q[1], q[0]).cross(new T.Vector3().subVectors(q[2], q[0]));
          const out = kind === 'side' ? nrm.x * sg : nrm.y; if (out < 0) q.reverse(); B.quad('trim', m, ...q);
        }
      }
    },
  };
  // Plan-arc coordinates that wrap round a corner: |q| <= half width of the end face is x, beyond that it runs back along the side.
  const wp = (front, q, y, lift = 0) => {
    const sg = q < 0 ? -1 : 1, uE = front ? 0 : L, dir = front ? 1 : -1, e = sideX(y, uE);
    const P = a => a <= e ? [a, faceZ(a, y, front)] : [sideX(y, uE + dir * (a - e)), z0 + uE + dir * (a - e)];
    const a = Math.abs(q), p = P(a), p0 = P(Math.max(0, a - 0.02)), p1 = P(a + 0.02), tx = p1[0] - p0[0], tz = p1[1] - p0[1], l = Math.hypot(tx, tz) || 1;
    const nx = dir * tz / l, nz = -dir * tx / l, o = off + lift;
    return V(sg * (p[0] + nx * o), y, p[1] + nz * o);
  };
  const bi = (q, t, v) => [0, 1].map(i => mix(mix(q[0][i], q[1][i], t), mix(q[3][i], q[2][i], t), v));
  Object.assign(kit, {
    wp,
    // quad [[q,y] x4] in wrap coordinates, order inner-bottom, outer-bottom, outer-top, inner-top
    wpatch(front, m, q, bin = 'trim', lift = 0, nx = 10, ny = 3) {
      const pts = []; for (let i = 0; i <= nx; i++) { const row = []; for (let j = 0; j <= ny; j++) { const [a, y] = bi(q, i / nx, j / ny); row.push(wp(front, a, y, lift)); } pts.push(row); }
      const n = new T.Vector3().subVectors(pts[0][ny], pts[0][0]).cross(new T.Vector3().subVectors(pts[nx][0], pts[0][0])), mid = pts[nx >> 1][0];
      const outward = n.z * (front ? -1 : 1) + n.x * Math.sign(mid.x || 1) * 0.3;
      B.grid(pts, () => [bin, m], { flip: outward < 0, crease: 80 });
    },
    // raised rim round a quad: gives lamps and intakes their depth
    rim(front, m, q, lift, r = 0.008, n = 5) {
      const pts = [];
      for (let k = 0; k < 4; k++) for (let i = 0; i < n; i++) { const a = q[k], b = q[(k + 1) % 4], p = wp(front, mix(a[0], b[0], i / n), mix(a[1], b[1], i / n), lift); pts.push([p.x, p.y, p.z]); }
      pts.push(pts[0]); B.tube('trim', m, pts, r, 6, pts.length - 1);
    },
    // mirrored lamp: dark housing, lens elements [quad, mat], raised bezel
    wlamp(front, q, lenses, bezel = GLOSS) {
      for (const sg of [1, -1]) {
        const mir = a => a.map(([x, y]) => [sg * x, y]);
        this.wpatch(front, GLOSS, mir(q), 'trim', 0.003);
        for (const [lq, m, lift = 0.008] of lenses) this.wpatch(front, m, mir(lq), 'lamp', lift, 8, 1);
        this.rim(front, bezel, mir(q), 0.012, 0.009);
      }
    },
    // sculpted bumper that wraps the end; lower third in black
    bumper(front, y0, y1, depth, ext, lower = BLACK) {
      const uE = front ? 0 : L, vs = [0, 0.1, 0.3, 0.36, 0.6, 0.86, 1], e = sideX((y0 + y1) / 2, uE), n = 28, pts = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n * 2 - 1, q = Math.sign(t) * (Math.abs(t) < 0.6 ? Math.abs(t) / 0.6 * e : e + (Math.abs(t) - 0.6) / 0.4 * ext), fade = 1 - smooth(0.7, 1, Math.abs(t));
        pts.push(vs.map(v => wp(front, q, mix(y0, y1, v), (depth * Math.min(1, Math.sin(Math.PI * clamp(v, 0.02, 0.98)) * 1.8)) * fade - off * (1 - fade) * 0.5)));
      }
      B.grid(pts, (i, j) => j < 2 && lower ? ['trim', lower] : ['paint', PAINT], { flip: !front, crease: 55 });
    },
    // smooth closed bezel on the body side from [u,y] control points
    loop(m, path, r = 0.012) {
      for (const sg of [1, -1]) {
        const cur = new T.CatmullRomCurve3(path.map(([u, y]) => V(u, y, 0)), true, 'catmullrom', 0.5), pts = cur.getPoints(36).map(p => V(sg * (sideX(p.y, p.x) + 0.008), p.y, z0 + p.x));
        B.geo('trim', new T.TubeGeometry(new T.CatmullRomCurve3(pts, true), 32, r, 4, true), m);
      }
    },
  });
  if (far) { // dark wheel-well blocks so nothing shows through the arches
    for (const a of axles) { const top = Math.min(wr + Ra, yC(a) - 0.07, yC(a - Ra) - 0.05, yC(a + Ra) - 0.05); B.box('trim', LINER, Math.max(0.2, s.track - c.tw - 0.1), top - sill, Ra * 2, [0, (top + sill) / 2, z0 + a]); }
    return kit;
  }

  // ---- underside, wheel wells, arch lips
  const inX = s.track / 2 - c.tw / 2 - 0.07;
  B.box('trim', LINER, inX * 2, 0.03, L - 0.3, [0, sill + 0.02, z0 + L / 2]);
  for (let i = 0; i < us.length - 1; i++) for (const sg of [1, -1]) { // sill return between body edge and floor pan
    const u0 = us[i], u1 = us[i + 1]; if (axles.some(a => Math.abs((u0 + u1) / 2 - a) < Ra)) continue;
    const a = V(sg * sideX(yB(u0), u0), yB(u0), z0 + u0), b = V(sg * sideX(yB(u1), u1), yB(u1), z0 + u1), d = V(sg * inX, sill + 0.01, z0 + u0), e = V(sg * inX, sill + 0.01, z0 + u1);
    if (sg > 0) B.quad('trim', BLACK, a, d, e, b); else B.quad('trim', BLACK, a, b, e, d);
  }
  for (const a of axles) for (const sg of [1, -1]) {
    const q = Math.asin(clamp((sill - wr) / Ra, -1, 1)), n2 = 14, outer = [], inner = [], hub = [], lip = [], lip2 = [];
    for (let i = 0; i <= n2; i++) {
      const th = q + (Math.PI - 2 * q) * i / n2, u = a - Ra * sp(Math.cos(th)), y = wr + Ra * sp(Math.sin(th)), x = sideX(y, u);
      outer.push(V(sg * (x - 0.004), y, z0 + u)); inner.push(V(sg * inX, y, z0 + u)); hub.push(V(sg * inX, sill, z0 + u));
      const u2 = a - (Ra + 0.035) * sp(Math.cos(th)), y2 = wr + (Ra + 0.035) * sp(Math.sin(th));
      lip.push(V(sg * (x + 0.012), y, z0 + u)); lip2.push(V(sg * (sideX(y2, u2) + 0.008), y2, z0 + u2));
    }
    for (const flip of [true, false]) { B.grid([inner, outer], () => ['trim', LINER], { flip }); B.grid([hub, inner], () => ['trim', LINER], { flip }); }
    const lm = c.lip;
    B.grid([lip, lip2], () => lm ? ['trim', lm] : ['paint', PAINT], { flip: sg > 0 });
    B.grid([outer, lip], () => ['trim', lm || BLACK], { flip: sg > 0 });
    // brake caliper behind the spokes
    const cr = wr * c.rim * 0.66, cx = sg * (s.track / 2 + c.tw * 0.12);
    for (let k = 0; k < 4; k++) { const t = -0.55 + k * 0.36; B.box('trim', c.caliper || GUN, 0.05, 0.075, cr * 0.34, [cx, wr + cr * Math.sin(t), z0 + a + cr * Math.cos(t)], [t + Math.PI / 2, 0, 0]); }
  }

  // ---- pickup bed
  if (bed) {
    const [a, b] = bed, fl = c.bedFloor, w0 = gw(a), w1 = gw(b), za = z0 + a, zb = z0 + b, y0 = topY(w0, a), y1 = topY(w1, b);
    B.quad('trim', BLACK, V(-w0, fl, za), V(-w1, fl, zb), V(w1, fl, zb), V(w0, fl, za));
    for (let k = -4; k <= 4; k++) B.box('trim', GUN, 0.05, 0.015, b - a - 0.05, [k * w0 / 5, fl + 0.006, (za + zb) / 2]);
    B.quad('trim', BLACK, V(w0, fl, zb), V(w0, fl, za), V(w0, y0, za), V(w1, y1, zb)); B.quad('trim', BLACK, V(-w0, fl, za), V(-w1, fl, zb), V(-w1, y1, zb), V(-w0, y0, za));
    B.quad('paint', PAINT, V(-w0, fl, za), V(w0, fl, za), V(w0, y0 + 0.02, za), V(-w0, y0 + 0.02, za)); B.quad('trim', BLACK, V(w1, fl, zb), V(-w1, fl, zb), V(-w1, y1, zb), V(w1, y1, zb));
    for (const sg of [1, -1]) B.tube('trim', BLACK, [[sg * (w0 + 0.03), y0 + 0.035, za], [sg * (w1 + 0.03), y1 + 0.035, zb]], 0.028, 8, 6);
    B.tube('trim', BLACK, [[-w1, y1 + 0.02, zb], [w1, y1 + 0.02, zb]], 0.025, 8, 4);
  }
  interior(kit, c, s);
  return kit;
}

function seat(B, x, y, z, m, h = 0.6, w = 0.22) {
  B.blob('trim', m, [x, y, z - 0.02], [w, 0.075, 0.24], 4, [0.06, 0, 0], 12, 6);
  B.blob('trim', m, [x, y + h * 0.5, z + 0.25], [w * 0.95, h * 0.5, 0.075], 3.5, [0.22, 0, 0], 12, 8);
  for (const s of [-1, 1]) B.blob('trim', m, [x + s * w * 0.82, y + h * 0.42, z + 0.2], [0.04, h * 0.38, 0.09], 2.5, [0.22, 0, 0], 6, 5);
  B.blob('trim', m, [x, y + h + 0.1, z + 0.39], [w * 0.5, 0.09, 0.05], 3, [0.12, 0, 0], 10, 6);
}

function interior(k, c, s) {
  const { B, z0, gw, topY } = k, floor = c.sill + 0.05, gF = c.gF, gR = c.gR, zf = z0 + gF + 0.04, zr = z0 + gR - 0.04;
  const belt = u => topY(gw(u), u), n = 8, sideRows = sg => Array.from({ length: n + 1 }, (_, i) => { const u = mix(gF + 0.04, gR - 0.04, i / n); return [V(sg * (gw(u) - 0.012), floor, z0 + u), V(sg * (gw(u) - 0.012), belt(u) - 0.1, z0 + u), V(sg * (gw(u) - 0.035), belt(u) - 0.06, z0 + u), V(sg * gw(u), belt(u), z0 + u)]; });
  for (const sg of [1, -1]) B.grid(sideRows(sg), (i, j) => ['trim', j === 0 ? (c.trimMat || CLOTH) : DASH], { flip: sg > 0 });
  const wf = gw(gF + 0.04), wr_ = gw(gR - 0.04);
  B.quad('trim', CLOTH, V(-wf, floor, zf), V(-wr_, floor, zr), V(wr_, floor, zr), V(wf, floor, zf));
  B.quad('trim', DASH, V(-wf, floor, zf), V(wf, floor, zf), V(wf, belt(gF + 0.04), zf), V(-wf, belt(gF + 0.04), zf));
  B.quad('trim', CLOTH, V(wr_, floor, zr), V(-wr_, floor, zr), V(-wr_, belt(gR - 0.04), zr), V(wr_, belt(gR - 0.04), zr));
  // dashboard
  const [ex, ey, ez] = s.seat, dz = ez - (c.wheelFwd ?? 0.46), dashY = Math.min(c.dashY ?? belt(gF + 0.3) - 0.02, ey - 0.24);
  const dw = gw(gF + 0.3) - 0.03, dBack = dz - 0.06, dFront = zf - 0.02, dm = (dBack + dFront) / 2;
  B.blob('trim', DASH, [0, dashY - 0.09, dm], [dw, 0.09, Math.max(0.1, (dBack - dFront) / 2)], 4.5, [0.03, 0, 0], 28, 10);
  B.blob('trim', c.dashAccent || GUN, [0, dashY - 0.12, dBack - 0.005], [dw * 0.93, 0.01, 0.014], 4, [0, 0, 0], 24, 6);
  B.blob('trim', DASH, [ex, dashY + 0.012, dBack - 0.07], [0.19, 0.05, 0.085], 3.5);
  for (const gx of [-0.075, 0.075]) { B.geo('lamp', new T.RingGeometry(0.038, 0.047, 20, 1, -0.6, 4.3), GAUGE, [ex + gx, dashY - 0.002, dBack + 0.022]); B.box('lamp', TAIL, 0.006, 0.036, 0.002, [ex + gx + 0.01, dashY + 0.006, dBack + 0.023], [0, 0, gx < 0 ? 0.7 : -0.5]); }
  B.box('trim', GLOSS, 0.27, 0.16, 0.03, [0.03, dashY - 0.05, dBack + 0.02], [-0.12, 0, 0]);
  B.box('lamp', M(0x123a55, 0.2, 0, 0, 3), 0.24, 0.13, 0.004, [0.03, dashY - 0.05, dBack + 0.038], [-0.12, 0, 0]);
  for (const vx of [-dw * 0.86, -0.19, 0.24, dw * 0.86]) B.box('trim', BLACK, 0.1, 0.035, 0.02, [vx, dashY - 0.045, dBack + 0.008]);
  // centre console + shifter
  const sm = c.seatMat || CLOTH, seatY = c.seatY ?? ey - 0.62;
  B.blob('trim', DASH, [0, floor + 0.12, ez - 0.14], [0.11, 0.13, 0.42], 5, [0, 0, 0], 16, 8);
  B.cyl('trim', ALU, 0.012, 0.016, 0.13, [0, floor + 0.3, ez - 0.28], [-0.2, 0, 0], 8); B.blob('trim', LEATHER, [0, floor + 0.37, ez - 0.293], [0.03, 0.03, 0.03], 2, [0, 0, 0], 10, 8);
  for (const sx of [ex, -ex]) seat(B, sx, seatY, ez - 0.02, sm, c.seatH ?? 0.56);
  if (c.rearSeat) { const u = c.rearSeat, z = z0 + u, w = gw(u) - 0.08; B.blob('trim', sm, [0, seatY, z], [w, 0.08, 0.24], 5, [0.05, 0, 0]); B.blob('trim', sm, [0, seatY + 0.28, z + 0.25], [w, 0.28, 0.08], 4.5, [0.22, 0, 0]); }
  if (c.rows) for (const u of c.rows) { const z = z0 + u; for (const sx of [-0.42, 0.42]) { B.blob('trim', sm, [sx, seatY, z], [0.36, 0.08, 0.23], 5, [0.05, 0, 0], 10, 6); B.blob('trim', sm, [sx, seatY + 0.34, z + 0.24], [0.36, 0.3, 0.07], 4.5, [0.18, 0, 0], 10, 6); } }
  // rear-view mirror
  const g = k.ghAt(c.wsTop); B.box('trim', BLACK, 0.2, 0.065, 0.035, [0, g.yb + g.H - 0.07, z0 + c.wsTop + 0.03]); B.box('trim', CHROME, 0.18, 0.05, 0.004, [0, g.yb + g.H - 0.07, z0 + c.wsTop + 0.05]);
  c.wheelPos = [ex, dashY - (c.wheelDrop ?? 0.06), dz + 0.1];
}

// steering wheel built around its hub in the XY plane (faces the driver, +z)
function steering(B, r = 0.18, spokes = 3, flat = false) {
  const pts = [];
  for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI * 2; let y = Math.sin(a) * r; if (flat) y = Math.max(y, -r * 0.72); pts.push([Math.cos(a) * r, y, 0]); }
  B.tube('sw', LEATHER, pts, 0.017, 6, 32);
  for (const a of spokes === 3 ? [0, Math.PI, -Math.PI / 2] : [0.2, Math.PI - 0.2]) B.box('sw', GUN, r, 0.032, 0.012, [Math.cos(a) * r / 2, Math.sin(a) * r / 2 * (flat ? 0.72 : 1), -0.004], [0, 0, a]);
  B.blob('sw', DASH, [0, 0, 0], [0.058, 0.048, 0.025], 3, [0, 0, 0], 14, 8);
  B.box('sw', REDCAL, 0.03, 0.012, 0.02, [0, r * 1.0, 0.006]);
  B.cyl('sw', BLACK, 0.025, 0.03, 0.2, [0, 0, -0.11], [Math.PI / 2, 0, 0], 8);
}

function mirrors(k, c, u, y, m = null, size = 1) {
  const { B, z0, sideX, gw } = k;
  for (const sg of [1, -1]) {
    const x0 = gw(u) + 0.01, x = Math.max(sideX(k.yS(u) - 0.05, u) - 0.05, x0 + 0.06) + 0.09;
    B.tube('trim', BLACK, [[sg * x0, y - 0.05, z0 + u], [sg * (x - 0.05), y, z0 + u + 0.02]], 0.022 * size, 8, 4);
    B.blob(m ? 'trim' : 'paint', m || PAINT, [sg * (x + 0.015), y + 0.02, z0 + u + 0.02], [0.115 * size, 0.068 * size, 0.06 * size], 2.6, [0, -sg * 0.12, sg * 0.05], 16, 10);
    B.blob('trim', CHROME, [sg * (x + 0.012), y + 0.02, z0 + u + 0.02 + 0.054 * size], [0.09 * size, 0.048 * size, 0.01], 3, [0, -sg * 0.12, 0], 12, 6);
    B.box('lamp', AMBER, 0.13 * size, 0.012, 0.008, [sg * (x + 0.02), y + 0.02, z0 + u + 0.02 - 0.061 * size], [0, -sg * 0.12, 0]);
  }
}
const exhaust = (B, x, y, z, r, len = 0.16) => {
  B.cyl('trim', CHROME, r, r, len, [x, y, z - len / 2 + 0.02], [Math.PI / 2, 0, 0], 14, true);
  B.geo('trim', new T.TorusGeometry(r * 0.93, r * 0.14, 5, 16), CHROME, [x, y, z + 0.02]);
  B.geo('trim', new T.CircleGeometry(r * 0.88, 14), LINER, [x, y, z]);
};
const wipers = (k, c) => { const { B, z0 } = k; for (const [x0, x1] of [[0.45, -0.05], [-0.15, -0.6]]) { const u0 = c.gF + 0.04, u1 = c.gF + 0.13; const y = (x, u) => k.ghTopY(Math.abs(x), u) + 0.016; B.tube('trim', BLACK, [[x0, y(x0, u0), z0 + u0], [x1, y(x1, u1), z0 + u1]], 0.008, 5, 6); } };
const handles = (k, us, y, m = CHROME) => { for (const u of us) for (const sg of [1, -1]) {
  if (!m) k.B.blob('trim', GLOSS, [sg * (k.sideX(y, u) + 0.001), y, k.z0 + u], [0.006, 0.028, 0.092], 3, [0, 0, 0], 10, 6);
  k.B.blob(m ? 'trim' : 'paint', m || PAINT, [sg * (k.sideX(y, u) + 0.012), y + 0.004, k.z0 + u], [0.014, 0.015, 0.078], 3, [0, 0, 0], 10, 6); } };
function door(k, u0, u1, y1f = -0.02) { const y0 = k.c.sill + 0.07, a = k.yS(u0) + y1f, b = k.yS(u1) + y1f; k.seam('side', [[u0 + 0.02, a], [u0, (a + y0) / 2], [u0 + 0.05, y0], [u1 - 0.05, y0], [u1, y0 + 0.12], [u1, b]]); }
function hoodLines(k, u0, u1, xf = 0.86) { k.seam('top', [[k.gw(u0) * 0.3, u0], [Math.min(k.gw(u1), 0.6) * xf, u0 + 0.12], [k.gw(u1) * xf, u1]]); k.seam('top', [[0.001, u0], [k.gw(u0) * 0.3, u0]]); }

// ---------------------------------------------------------------- the cars
const rimBase = { style: 'multi', spokes: 10 };
const CARS = {
  hypercar: {
    color: 0x0a4fd0, metal: 0.55, plate: 'ARIA', tw: 0.3, rim: 0.76,
    wheel: { style: 'turbine', spokes: 11, face: M(0x2b2e35, 0.2, 0.95), cap: M(0x1c6cff, 0.2, 0.8) },
    body: {
      fo: 1.02, sill: 0.14, arch: 0.405, topPow: 3.2, crease: 45,
      W: [[0, 0.62], [0.1, 0.8], [0.35, 0.93], [1.02, 1.015], [1.75, 0.92], [2.5, 0.91], [3.3, 1.0], [3.8, 1.02], [4.35, 0.995], [4.66, 0.97]],
      tailR: { r: 0.42, a: 0.08, drop: 0.045 },
      yS: [[0, 0.4], [0.12, 0.5], [0.45, 0.68], [1.02, 0.85], [1.55, 0.79], [2.2, 0.73], [2.9, 0.76], [3.45, 0.89], [3.9, 0.95], [4.4, 0.91], [4.66, 0.87]],
      yC: [[0, 0.36], [0.15, 0.43], [0.6, 0.55], [1.2, 0.66], [1.6, 0.74], [2.6, 0.76], [3.3, 0.84], [4.0, 0.85], [4.66, 0.83]],
      side: [[0, 0.9], [0.1, 0.96], [0.3, 0.975], [0.55, 0.955], [0.75, 0.995], [0.9, 0.975], [1, 0.9]],
      dent: (u, y) => 0.09 * smooth(2.1, 2.8, u) * (1 - smooth(2.92, 3.22, u)) * smooth(0.2, 0.44, y) * (1 - smooth(0.56, 0.8, y)),
      stations: [2.1, 2.45, 2.75, 2.92, 3.02, 3.12, 3.22], gF: 1.32, wsTop: 2.36, rwTop: 2.72, gR: 3.92, win: [[1.6, 2.98]], tumble: 0.56, crown: 0.045,
      roof: [[1.32, 0.72], [1.75, 0.98], [2.1, 1.13], [2.45, 1.18], [2.85, 1.145], [3.35, 1.03], [3.92, 0.88]],
      gw: [[1.32, 0.56], [1.7, 0.67], [2.3, 0.7], [2.9, 0.63], [3.4, 0.48], [3.92, 0.3]],
      roofMat: CARBON, pillar: GLOSS, solidRear: true, caliper: M(0x1c6cff, 0.3, 0.3), lip: CARBON, flare: 0.012,
      seatMat: M(0x14161c, 0.55), trimMat: CARBON, dashAccent: M(0x1c6cff, 0.2, 0.7), seatH: 0.5, seatY: 0.3, wheelDrop: 0.05, noseBulge: 0.14, tailBulge: 0.0,
    },
    sw: { r: 0.165, flat: true }, mirror: [1.72, 0.9, CARBON, 0.85],
    detail(k, c) {
      const { B, z0, L } = k, zr = z0 + L;
      // face: central intake, side inlets, slim swept headlamps
      k.patch(true, LINER, [[-0.3, 0.17], [0.3, 0.17], [0.2, 0.33], [-0.2, 0.33]]);
      for (const y of [0.215, 0.265]) B.tube('trim', CARBON, [[-0.25, y, k.faceZ(0.25, y, true) - 0.008], [0, y, k.faceZ(0, y, true) - 0.01], [0.25, y, k.faceZ(0.25, y, true) - 0.008]], 0.008, 6, 8);
      k.mpatch(true, LINER, [[0.33, 0.17], [0.57, 0.19], [0.58, 0.31], [0.38, 0.27]]);
      // headlamps: a blade on the nose corners plus the long lenses on the fender crowns
      k.mpatch(true, GLOSS, [[0.3, 0.335], [0.585, 0.36], [0.6, 0.45], [0.46, 0.385]], 'trim', 0.006, 6, 2);
      k.mpatch(true, HEAD, [[0.34, 0.35], [0.56, 0.375], [0.585, 0.43], [0.49, 0.385]], 'lamp', 0.012, 6, 1);
      for (const sg of [1, -1]) {
        const lamp = (m, bin, pts, lift) => { const rows = pts.map(([x, u, w]) => [-1, -0.5, 0, 0.5, 1].map(t => V(sg * (x + t * w), k.topY(x + t * w, u) + lift + 0.006, z0 + u + (t + 1) * 0.01))); B.grid(rows, () => [bin, m], { flip: sg > 0, crease: 80 }); };
        lamp(GLOSS, 'trim', [[0.5, 0.1, 0.02], [0.63, 0.24, 0.085], [0.72, 0.46, 0.085], [0.8, 0.72, 0.04], [0.83, 0.9, 0.006]], 0.008);
        lamp(HEAD, 'lamp', [[0.52, 0.12, 0.016], [0.63, 0.24, 0.042], [0.72, 0.44, 0.014]], 0.016);
        lamp(HEAD, 'lamp', [[0.68, 0.27, 0.008], [0.77, 0.48, 0.01], [0.83, 0.76, 0.006]], 0.015);
      }
      // carbon splitter, sill blades, canards
      B.blob('trim', CARBON, [0, 0.135, z0 + 0.2], [0.72, 0.022, 0.3], 3, [0, 0, 0], 32, 8);
      for (const sg of [1, -1]) {
        B.blob('trim', CARBON, [sg * 0.86, 0.165, z0 + 2.42], [0.1, 0.035, 0.98], 4, [0, 0, 0], 12, 8);
        B.blob('trim', CARBON, [sg * 0.77, 0.29, z0 + 0.19], [0.075, 0.009, 0.11], 3, [0.1, sg * 0.6, -sg * 0.16], 10, 6);
        // side intake: dark throat, carbon blade
        B.blob('trim', CARBON, [sg * 0.9, 0.47, z0 + 2.72], [0.022, 0.028, 0.4], 2.5, [0.16, sg * 0.09, 0], 10, 8);
      }
      k.side(LINER, [[2.6, 0.4], [3.02, 0.33], [3.04, 0.64], [2.82, 0.6]], 'trim', 0.003, 10, 8);
      k.loop(CARBON, [[2.6, 0.4], [2.82, 0.34], [3.02, 0.33], [3.06, 0.48], [3.04, 0.64], [2.82, 0.61]], 0.018);
      k.side(AMBER, [[1.52, 0.6], [1.64, 0.61], [1.63, 0.625], [1.52, 0.615]], 'lamp', 0.004, 2, 1);
      // gullwing doors: seam runs from the sill up into the roof
      k.seam('side', [[1.62, k.yS(1.62) - 0.02], [1.52, 0.5], [1.62, 0.24], [2.45, 0.24], [2.62, 0.42], [2.92, k.yS(2.92) - 0.02]], 0.01);
      k.seam('gh', [[0.5, 1.72], [0.24, 2.3], [0.2, 2.62], [0.34, 2.9], [0.56, 3.0]], 0.01);
      k.seam('top', [[0.001, 0.55], [0.3, 0.6], [0.45, 0.85], [0.52, 1.25]]);
      // bonnet nostrils
      for (const sg of [1, -1]) { const rows = [0.72, 0.9, 1.1].map((u, i) => [V(sg * (0.17 + i * 0.03), k.topY(0.2, u) + 0.007, z0 + u), V(sg * (0.27 + i * 0.06), k.topY(0.3, u) + 0.007, z0 + u + 0.04)]); B.grid(rows, () => ['trim', LINER], { flip: sg > 0 }); }
      // engine cover: louvres + centre spine
      for (let i = 0; i < 6; i++) { const u = 3.14 + i * 0.12, y = k.ghTopY(0, u) + 0.006; B.box('trim', CARBON, k.ghAt(u).xr * 1.5, 0.014, 0.075, [0, y, z0 + u], [-0.12, 0, 0]); }
      B.tube('paint', PAINT, [[0, 1.17, z0 + 2.75], [0, 1.1, z0 + 3.2], [0, 0.955, z0 + 3.9], [0, 0.87, z0 + 4.45]], 0.016, 8, 24);
      // active rear wing
      B.blob('trim', CARBON, [0, 0.965, zr - 0.16], [0.82, 0.018, 0.14], 3, [-0.08, 0, 0], 32, 8);
      for (const sg of [1, -1]) B.box('trim', CARBON, 0.04, 0.1, 0.09, [sg * 0.42, 0.9, zr - 0.18]);
      // tail: dark fascia, thin light blade, high quad exhaust, diffuser
      k.patch(false, LINER, [[-0.76, 0.44], [0.76, 0.44], [0.8, 0.79], [-0.8, 0.79]], 'trim', 0, 16, 4);
      for (const y of [0.53, 0.57]) k.patch(false, CARBON, [[-0.77, y], [0.77, y], [0.77, y + 0.012], [-0.77, y + 0.012]], 'trim', 0.006, 12, 1);
      k.wpatch(false, TAIL, [[-1.02, 0.752], [1.02, 0.752], [1.02, 0.776], [-1.02, 0.776]], 'lamp', 0.012, 40, 1);
      k.mpatch(false, TAIL, [[0.62, 0.62], [0.76, 0.66], [0.775, 0.735], [0.73, 0.73]], 'lamp', 0.012, 4, 3);
      B.blob('trim', GUN, [0, 0.655, zr + 0.005], [0.19, 0.175, 0.028], 2.2);
      for (const x of [-0.07, 0.07]) for (const y of [0.59, 0.72]) exhaust(B, x, y, zr + 0.045, 0.05, 0.12);
      B.geo('trim', new T.TorusGeometry(0.175, 0.012, 8, 32), ALU, [0, 0.655, zr + 0.035], [0, 0, 0]);
      B.blob('trim', CARBON, [0, 0.215, zr - 0.2], [0.74, 0.02, 0.25], 4, [0.2, 0, 0], 24, 8);
      for (let i = -3; i <= 3; i++) B.box('trim', CARBON, 0.018, 0.17, 0.36, [i * 0.19, 0.235, zr - 0.1], [0.2, 0, 0]);
      k.patch(false, CARBON, [[-0.72, 0.2], [0.72, 0.2], [0.76, 0.4], [-0.76, 0.4]], 'trim', 0.003);
      plate(B, 'ARIA', 0, 0.385, zr + 0.03, 1);
    },
  },

  coupe: {
    color: 0xc21313, metal: 0.4, plate: 'KSTRL 7', tw: 0.255, rim: 0.74,
    wheel: { style: 'split', spokes: 5, face: M(0xc9ced6, 0.22, 0.95) },
    body: {
      fo: 0.94, sill: 0.19, arch: 0.4, topPow: 3, flare: 0.022,
      W: [[0, 0.66], [0.12, 0.8], [0.45, 0.89], [1, 0.925], [2.2, 0.895], [3.4, 0.93], [4.0, 0.91], [4.42, 0.89]],
      tailR: { r: 0.5, a: 0.2, drop: 0.05, tuck: 0.09 }, tailBulge: 0.12,
      yS: [[0, 0.57], [0.15, 0.66], [0.94, 0.8], [1.6, 0.85], [2.6, 0.86], [3.56, 0.94], [4.1, 0.94], [4.42, 0.88]],
      yC: [[0, 0.56], [0.2, 0.65], [1.0, 0.8], [1.7, 0.9], [2.8, 0.91], [3.9, 0.96], [4.42, 0.92]],
      side: [[0, 0.91], [0.1, 0.97], [0.3, 0.99], [0.55, 0.975], [0.75, 0.998], [0.9, 0.96], [1, 0.9]],
      gF: 1.6, wsTop: 2.45, rwTop: 2.85, gR: 3.92, win: [[1.85, 3.2]], tumble: 0.42,
      roof: [[1.6, 0.9], [2.45, 1.29], [2.75, 1.31], [3.1, 1.27], [3.92, 0.97]],
      gw: [[1.6, 0.7], [2.3, 0.75], [3.2, 0.68], [3.92, 0.52]],
      caliper: REDCAL, seatMat: M(0x241d1b, 0.5), seatH: 0.52, dashAccent: REDCAL, noseBulge: 0.12,
    },
    sw: { r: 0.17, flat: true }, mirror: [1.93, 0.95],
    detail(k, c) {
      const { B, z0, L } = k, zr = z0 + L;
      k.patch(true, LINER, [[-0.42, 0.24], [0.42, 0.24], [0.34, 0.45], [-0.34, 0.45]]);
      for (let i = 0; i < 4; i++) k.patch(true, GUN, [[-0.37, 0.27 + i * 0.045], [0.37, 0.27 + i * 0.045], [0.37, 0.28 + i * 0.045], [-0.37, 0.28 + i * 0.045]], 'trim', 0.004, 8, 1);
      k.mpatch(true, GLOSS, [[0.33, 0.5], [0.66, 0.55], [0.67, 0.64], [0.42, 0.59]]);
      k.mpatch(true, HEAD, [[0.45, 0.545], [0.62, 0.575], [0.63, 0.615], [0.49, 0.59]], 'lamp', 0.006);
      k.mpatch(true, AMBER, [[0.5, 0.28], [0.62, 0.3], [0.62, 0.33], [0.5, 0.31]], 'lamp', 0.004, 2, 1);
      B.blob('trim', BLACK, [0, 0.21, z0 + 0.14], [0.66, 0.035, 0.19], 3, [0, 0, 0], 24, 8);
      for (const sg of [1, -1]) B.blob('trim', BLACK, [sg * 0.83, 0.215, z0 + 2.25], [0.075, 0.045, 0.85], 4, [0, 0, 0], 12, 8);
      k.side(LINER, [[1.45, 0.42], [1.53, 0.42], [1.58, 0.68], [1.5, 0.68]], 'trim', 0, 3, 4);
      door(k, 1.72, 3.05); handles(k, [2.8], 0.76);
      hoodLines(k, 0.3, 1.55); k.seam('top', [[0.001, 4.18], [0.6, 4.16], [0.66, 3.98]]);
      B.blob('paint', PAINT, [0, 0.955, zr - 0.17], [0.7, 0.028, 0.11], 3, [-0.14, 0, 0], 24, 8);
      k.bumper(false, 0.29, 0.56, 0.045, 0.34);
      k.wlamp(false, [[0.24, 0.69], [0.84, 0.685], [0.84, 0.81], [0.27, 0.785]], [[[[0.3, 0.715], [0.8, 0.71], [0.8, 0.735], [0.31, 0.737]], TAIL], [[[0.32, 0.755], [0.8, 0.755], [0.8, 0.785], [0.34, 0.77]], TAIL]]);
      for (const sg of [1, -1]) exhaust(B, sg * 0.42, 0.36, k.faceZ(0.42, 0.36, false) + 0.07, 0.062);
      plate(B, 'KSTRL 7', 0, 0.65, k.faceZ(0, 0.65, false) + 0.018, 1);
      plate(B, 'KSTRL 7', 0, 0.36, k.faceZ(0, 0.36, true) - 0.016, -1);
    },
  },

  sedan: {
    color: 0x2b4a6f, metal: 0.65, plate: 'MRDN 42', tw: 0.235, rim: 0.74,
    wheel: { style: 'multi', spokes: 10 },
    body: {
      fo: 0.92, sill: 0.23, arch: 0.41, topPow: 4, flare: 0.012, shoulder: 0.11, blackTop: true,
      noseR: { r: 0.45, a: 0.13, drop: 0.02 }, tailR: { r: 0.52, a: 0.19, drop: 0.05, tuck: 0.09 }, tailBulge: 0.11,
      W: [[0, 0.78], [0.12, 0.85], [0.45, 0.9], [1.2, 0.92], [3.6, 0.92], [4.82, 0.9]],
      yS: [[0, 0.64], [0.15, 0.73], [0.9, 0.84], [1.5, 0.91], [3, 0.95], [4.1, 1.0], [4.65, 1.0], [4.82, 0.93]],
      yC: [[0, 0.63], [0.2, 0.74], [0.9, 0.87], [1.6, 0.96], [3.5, 0.99], [4.2, 1.04], [4.82, 0.99]],
      gF: 1.45, wsTop: 2.3, rwTop: 3.3, gR: 4.15, win: [[1.72, 2.62], [2.72, 3.55]], tumble: 0.36,
      roof: [[1.45, 0.96], [2.3, 1.42], [2.8, 1.46], [3.3, 1.41], [4.15, 1.05]],
      gw: [[1.45, 0.76], [2.2, 0.8], [3.4, 0.77], [4.15, 0.66]],
      rearSeat: 3.3, seatMat: TAN, trimMat: TAN, noseBulge: 0.11,
    },
    sw: { r: 0.18 }, mirror: [1.8, 1.01],
    detail(k, c) {
      const { B, z0, L } = k, zr = z0 + L;
      k.bumper(true, 0.25, 0.5, 0.03, 0.3);
      // headlamps: long blades sweeping round onto the fenders
      k.wlamp(true, [[0.33, 0.572], [0.93, 0.6], [0.95, 0.7], [0.34, 0.65]], [
        [[[0.37, 0.632], [0.9, 0.672], [0.9, 0.688], [0.37, 0.644]], HEAD, 0.009], [[[0.44, 0.592], [0.54, 0.595], [0.54, 0.63], [0.44, 0.627]], HEAD], [[[0.57, 0.597], [0.67, 0.602], [0.67, 0.644], [0.57, 0.637]], HEAD], [[[0.78, 0.613], [0.9, 0.62], [0.9, 0.652], [0.78, 0.646]], AMBER]], CHROME);
      // grille with depth
      const gr = [[-0.25, 0.42], [0.25, 0.42], [0.31, 0.64], [-0.31, 0.64]];
      k.wpatch(true, LINER, gr, 'trim', 0.012, 12, 4); k.rim(true, CHROME, gr, 0.038, 0.014);
      for (let i = 0; i < 5; i++) { const y = 0.452 + i * 0.038, w = 0.25 + (y - 0.42) * 0.25; k.wpatch(true, i === 2 ? CHROME : GUN, [[-w, y], [w, y], [w, y + 0.01], [-w, y + 0.01]], 'trim', 0.024, 10, 1); }
      // side intakes with fog lamps
      for (const sg of [1, -1]) {
        const q = [[sg * 0.45, 0.3], [sg * 0.72, 0.33], [sg * 0.7, 0.49], [sg * 0.53, 0.46]];
        k.wpatch(true, LINER, q, 'trim', 0.033, 6, 3); k.rim(true, GLOSS, q, 0.048, 0.012);
        k.wpatch(true, HEAD, [[sg * 0.54, 0.355], [sg * 0.65, 0.362], [sg * 0.65, 0.388], [sg * 0.54, 0.38]], 'lamp', 0.042, 3, 1);
        k.wpatch(true, CHROME, [[sg * 0.53, 0.42], [sg * 0.67, 0.44], [sg * 0.67, 0.452], [sg * 0.53, 0.432]], 'trim', 0.045, 3, 1);
      }
      k.wpatch(true, BLACK, [[-0.38, 0.29], [0.38, 0.29], [0.4, 0.37], [-0.4, 0.37]], 'trim', 0.035, 12, 2);
      door(k, 1.55, 2.66); door(k, 2.68, 3.55); handles(k, [2.45, 3.35], 0.79, null);
      k.side(CHROME, [[1.35, 0.42], [3.65, 0.42], [3.65, 0.44], [1.35, 0.44]], 'trim', 0.003, 16, 1);
      hoodLines(k, 0.3, 1.4); k.seam('top', [[0.001, 4.62], [0.6, 4.6], [0.66, 4.24]]);
      k.bumper(false, 0.3, 0.6, 0.045, 0.42);
      k.wlamp(false, [[0.3, 0.73], [0.93, 0.72], [0.93, 0.88], [0.33, 0.865]], [[[[0.36, 0.83], [0.89, 0.835], [0.89, 0.857], [0.36, 0.848]], TAIL], [[[0.56, 0.75], [0.89, 0.745], [0.89, 0.8], [0.58, 0.8]], TAIL], [[[0.38, 0.755], [0.52, 0.752], [0.52, 0.79], [0.39, 0.79]], HEAD]], CHROME);
      k.patch(false, CHROME, [[-0.24, 0.835], [0.24, 0.835], [0.24, 0.855], [-0.24, 0.855]], 'trim', 0.006, 8, 1);
      for (const sg of [1, -1]) exhaust(B, sg * 0.46, 0.35, k.faceZ(0.46, 0.35, false) + 0.065, 0.048);
      plate(B, 'MRDN 42', 0, 0.7, k.faceZ(0, 0.7, false) + 0.018, 1);
      plate(B, 'MRDN 42', 0, 0.34, k.faceZ(0, 0.34, true) - 0.062, -1);
    },
  },

  hatch: {
    color: 0xf2a20c, metal: 0.15, plate: 'JNPR 3', tw: 0.215, rim: 0.73,
    wheel: { style: 'star', spokes: 5, face: M(0xd5d9de, 0.28, 0.85) },
    body: {
      fo: 0.74, sill: 0.23, arch: 0.39, topPow: 3.5, flare: 0.016, shoulder: 0.12, blackTop: true,
      noseR: { r: 0.42, a: 0.13, drop: 0.02 }, tailR: { r: 0.45, a: 0.19, drop: 0.05, tuck: 0.08 }, tailBulge: 0.1,
      W: [[0, 0.77], [0.1, 0.83], [0.4, 0.87], [1, 0.88], [3.2, 0.88], [3.98, 0.86]],
      yS: [[0, 0.72], [0.15, 0.78], [0.74, 0.86], [1.1, 0.92], [2.5, 0.96], [3.7, 1.02], [3.98, 0.95]],
      yC: [[0, 0.71], [0.2, 0.8], [0.8, 0.9], [1.2, 0.96], [2.5, 0.98], [3.98, 0.98]],
      gF: 1.02, wsTop: 1.85, rwTop: 3.38, gR: 3.9, win: [[1.3, 2.28], [2.38, 3.2]], tumble: 0.3,
      roof: [[1.02, 0.96], [1.85, 1.45], [2.4, 1.49], [3.0, 1.47], [3.38, 1.42], [3.9, 1.04]],
      gw: [[1.02, 0.72], [1.8, 0.77], [3.2, 0.76], [3.9, 0.66]],
      cladding: BLACK, lip: BLACK, rearSeat: 3.02, noseBulge: 0.11, dashAccent: M(0xf2a20c, 0.35, 0.2),
    },
    sw: { r: 0.175 }, mirror: [1.38, 1.02],
    detail(k, c) {
      const { B, z0, L } = k, zr = z0 + L;
      k.bumper(true, 0.25, 0.52, 0.03, 0.18);
      // headlamps: tall teardrops wrapping onto the fenders, twin projectors
      k.wlamp(true, [[0.33, 0.585], [0.9, 0.625], [0.93, 0.755], [0.42, 0.69]], [
        [[[0.42, 0.665], [0.88, 0.72], [0.89, 0.737], [0.44, 0.68]], HEAD, 0.009], [[[0.44, 0.61], [0.56, 0.617], [0.56, 0.655], [0.46, 0.65]], HEAD], [[[0.6, 0.62], [0.72, 0.628], [0.72, 0.678], [0.6, 0.665]], HEAD], [[[0.78, 0.635], [0.88, 0.643], [0.88, 0.682], [0.78, 0.672]], AMBER]]);
      // slim upper grille between them
      const up = [[-0.29, 0.6], [0.29, 0.6], [0.32, 0.665], [-0.32, 0.665]];
      k.wpatch(true, LINER, up, 'trim', 0.003, 10, 2); k.wpatch(true, CHROME, [[-0.29, 0.626], [0.29, 0.626], [0.29, 0.638], [-0.29, 0.638]], 'trim', 0.01, 10, 1);
      // lower intake and fog lamps
      const low = [[-0.3, 0.29], [0.3, 0.29], [0.4, 0.5], [-0.4, 0.5]];
      k.wpatch(true, LINER, low, 'trim', 0.033, 12, 4); k.rim(true, BLACK, low, 0.05, 0.018);
      for (let i = 0; i < 4; i++) { const y = 0.318 + i * 0.047, w = 0.29 + (y - 0.29) * 0.46; k.wpatch(true, GUN, [[-w, y], [w, y], [w, y + 0.01], [-w, y + 0.01]], 'trim', 0.042, 10, 1); }
      for (const sg of [1, -1]) {
        const q = [[sg * 0.5, 0.34], [sg * 0.72, 0.36], [sg * 0.7, 0.47], [sg * 0.53, 0.46]];
        k.wpatch(true, LINER, q, 'trim', 0.033, 5, 2); k.rim(true, M(0xf2a20c, 0.3, 0.2), q, 0.046, 0.011);
        const p = k.wp(true, sg * 0.61, 0.405, 0.036); B.blob('lamp', HEAD, [p.x, p.y, p.z], [0.042, 0.032, 0.014], 2, [0, -sg * 0.25, 0], 12, 8);
      }
      door(k, 1.12, 2.33); door(k, 2.35, 3.2); handles(k, [2.14, 3.02], 0.8, null);
      hoodLines(k, 0.24, 0.98);
      B.blob('paint', PAINT, [0, 1.425, z0 + 3.46], [0.6, 0.022, 0.13], 3, [-0.12, 0, 0], 20, 8);
      B.box('lamp', TAIL, 0.2, 0.022, 0.012, [0, 1.42, z0 + 3.59]);
      k.bumper(false, 0.31, 0.62, 0.045, 0.24);
      k.wlamp(false, [[0.44, 0.7], [0.86, 0.69], [0.84, 0.89], [0.49, 0.875]], [[[[0.5, 0.73], [0.82, 0.72], [0.82, 0.76], [0.5, 0.765]], TAIL], [[[0.52, 0.8], [0.81, 0.795], [0.8, 0.865], [0.54, 0.85]], TAIL]]);
      exhaust(B, 0.42, 0.36, k.faceZ(0.42, 0.36, false) + 0.06, 0.04);
      plate(B, 'JNPR 3', 0, 0.74, k.faceZ(0, 0.74, false) + 0.018, 1);
      plate(B, 'JNPR 3', 0, 0.4, k.faceZ(0, 0.4, true) - 0.064, -1);
    },
  },

  wagon80s: {
    color: 0x7a1f2b, metal: 0.25, plate: 'NW 1986', tw: 0.2, rim: 0.66,
    wheel: { style: 'hubcap', face: CHROME },
    body: {
      fo: 0.86, sill: 0.25, arch: 0.385, topPow: 9, crease: 32, crown: 0,
      W: [[0, 0.83], [0.05, 0.865], [0.3, 0.875], [4.5, 0.875], [4.74, 0.84]],
      yS: [[0, 0.76], [0.06, 0.82], [1.3, 0.89], [1.5, 0.91], [4.74, 0.92]],
      yC: [[0, 0.77], [0.06, 0.84], [1.3, 0.92], [1.5, 0.93], [4.74, 0.93]],
      side: [[0, 0.95], [0.1, 0.99], [0.5, 1], [0.85, 0.99], [1, 0.955]],
      gF: 1.36, wsTop: 1.86, rwTop: 4.42, gR: 4.7, win: [[1.58, 2.44], [2.54, 3.36], [3.46, 4.3]], tumble: 0.2,
      roof: [[1.36, 0.94], [1.86, 1.44], [2.1, 1.47], [4.3, 1.465], [4.42, 1.44], [4.7, 0.95]],
      gw: [[1.36, 0.76], [1.9, 0.79], [4.4, 0.79], [4.7, 0.77]],
      seal: CHROME, pillar: BLACK, rearSeat: 3.0, seatMat: M(0x5a1a20, 0.9), trimMat: M(0x5a1a20, 0.9), dashAccent: WOOD, noseBulge: 0.02, tailBulge: 0.01,
    },
    sw: { r: 0.19, spokes: 2 }, mirror: [1.65, 1.0, CHROME, 0.85],
    detail(k, c) {
      const { B, z0, L } = k, zr = z0 + L;
      // wood side panels in a chrome frame
      k.side(WOOD, [[0.06, 0.48], [0.45, 0.48], [0.45, 0.74], [0.06, 0.74]], 'trim', 0.001, 6, 2);
      k.side(WOOD, [[1.3, 0.48], [3.15, 0.48], [3.15, 0.74], [1.3, 0.74]], 'trim', 0.001, 16, 2);
      k.side(WOOD, [[4.02, 0.48], [4.7, 0.48], [4.7, 0.74], [4.02, 0.74]], 'trim', 0.001, 6, 2);
      for (const [a, b] of [[0.06, 0.45], [1.3, 3.15], [4.02, 4.7]]) for (const y of [0.47, 0.745]) k.side(CHROME, [[a, y], [b, y], [b, y + 0.016], [a, y + 0.016]], 'trim', 0.003, 12, 1);
      // grille + quad sealed-beam headlamps
      k.patch(true, CHROME, [[-0.79, 0.53], [0.79, 0.53], [0.79, 0.73], [-0.79, 0.73]]);
      k.patch(true, LINER, [[-0.3, 0.55], [0.3, 0.55], [0.3, 0.71], [-0.3, 0.71]], 'trim', 0.004);
      for (let i = -5; i <= 5; i++) k.patch(true, CHROME, [[i * 0.05 - 0.005, 0.55], [i * 0.05 + 0.005, 0.55], [i * 0.05 + 0.005, 0.71], [i * 0.05 - 0.005, 0.71]], 'trim', 0.008, 1, 2);
      for (const [a, b] of [[0.34, 0.53], [0.55, 0.74]]) k.mpatch(true, HEAD, [[a, 0.565], [b, 0.565], [b, 0.695], [a, 0.695]], 'lamp', 0.012, 3, 3);
      k.mpatch(true, AMBER, [[0.5, 0.29], [0.7, 0.29], [0.7, 0.34], [0.5, 0.34]], 'lamp', 0.004, 2, 1);
      // chrome bumpers with rubber strip
      for (const [z, d] of [[z0 - 0.05, -1], [zr + 0.04, 1]]) { B.blob('trim', CHROME, [0, 0.43, z], [0.9, 0.07, 0.08], 6, [0, 0, 0], 32, 10); B.blob('trim', RUBBER, [0, 0.43, z + d * 0.07], [0.86, 0.025, 0.02], 4, [0, 0, 0], 24, 6); }
      door(k, 1.45, 2.5); door(k, 2.52, 3.42); handles(k, [2.3, 3.2], 0.82);
      hoodLines(k, 0.1, 1.3);
      for (const sg of [1, -1]) { B.tube('trim', CHROME, [[sg * 0.6, 1.53, z0 + 2.3], [sg * 0.6, 1.53, z0 + 4.2]], 0.018, 8, 8); for (const u of [2.3, 3.2, 4.2]) B.box('trim', BLACK, 0.045, 0.07, 0.06, [sg * 0.6, 1.49, z0 + u]); }
      for (const u of [2.6, 3.9]) B.tube('trim', CHROME, [[-0.6, 1.53, z0 + u], [0.6, 1.53, z0 + u]], 0.014, 8, 4);
      k.mpatch(false, TAIL, [[0.66, 0.55], [0.81, 0.55], [0.8, 0.9], [0.66, 0.9]], 'lamp', 0.004, 3, 4);
      k.mpatch(false, AMBER, [[0.67, 0.6], [0.8, 0.6], [0.8, 0.65], [0.67, 0.65]], 'lamp', 0.008, 2, 1);
      k.patch(false, CHROME, [[-0.6, 0.8], [0.6, 0.8], [0.6, 0.825], [-0.6, 0.825]], 'trim', 0.004, 8, 1);
      exhaust(B, 0.55, 0.3, zr + 0.06, 0.032);
      plate(B, 'NW 1986', 0, 0.66, k.faceZ(0, 0.66, false) + 0.014, 1);
      plate(B, 'NW 1986', 0, 0.3, k.faceZ(0, 0.3, true) - 0.02, -1);
    },
  },

  pickup: {
    color: 0x1f5a41, metal: 0.45, plate: 'RDGBK', tw: 0.29, rim: 0.66,
    wheel: { style: 'dish', spokes: 6, face: M(0x8c929b, 0.3, 0.9) },
    body: {
      fo: 0.95, sill: 0.45, arch: 0.5, topPow: 6, flare: 0.04, crease: 42,
      W: [[0, 0.82], [0.1, 0.94], [0.4, 0.985], [5.6, 0.985]],
      tailR: { r: 0.24, a: 0.09, drop: 0.035, tuck: 0.08 },
      yS: [[0, 0.99], [0.12, 1.12], [1.0, 1.2], [1.6, 1.29], [3.7, 1.31], [3.85, 1.31], [5.6, 1.31]],
      yC: [[0, 1.0], [0.15, 1.16], [1.0, 1.25], [1.7, 1.33], [5.6, 1.33]],
      side: [[0, 0.93], [0.1, 0.98], [0.5, 0.985], [0.68, 0.965], [0.8, 0.998], [1, 0.95]],
      gF: 1.5, wsTop: 2.12, rwTop: 3.6, gR: 3.74, win: [[1.76, 2.62], [2.74, 3.42]], tumble: 0.2,
      roof: [[1.5, 1.33], [2.12, 1.9], [2.5, 1.94], [3.55, 1.91], [3.6, 1.89], [3.74, 1.35]],
      gw: [[1.5, 0.87], [2.2, 0.9], [3.74, 0.9], [3.85, 0.91], [5.6, 0.91]],
      cladding: BLACK, lip: BLACK, bed: [3.84, 5.42], bedFloor: 0.86, rearSeat: 3.2, noseBulge: 0.04, tailBulge: 0.05, seatY: 1.02, wheelFwd: 0.44,
    },
    sw: { r: 0.2 }, mirror: [1.7, 1.45, BLACK, 1.3],
    detail(k, c) {
      const { B, z0, L } = k, zr = z0 + L;
      k.patch(true, CHROME, [[-0.56, 0.7], [0.56, 0.7], [0.62, 1.05], [-0.62, 1.05]]);
      k.patch(true, LINER, [[-0.52, 0.73], [0.52, 0.73], [0.58, 1.02], [-0.58, 1.02]], 'trim', 0.004);
      for (let i = 0; i < 4; i++) k.patch(true, i === 2 ? CHROME : GUN, [[-0.55, 0.77 + i * 0.065], [0.55, 0.77 + i * 0.065], [0.55, 0.792 + i * 0.065], [-0.55, 0.792 + i * 0.065]], 'trim', 0.01, 8, 1);
      k.mpatch(true, GLOSS, [[0.64, 0.82], [0.86, 0.82], [0.85, 1.07], [0.65, 1.07]]);
      k.mpatch(true, HEAD, [[0.67, 0.92], [0.83, 0.92], [0.82, 1.03], [0.68, 1.03]], 'lamp', 0.008);
      k.mpatch(true, AMBER, [[0.67, 0.85], [0.83, 0.85], [0.83, 0.89], [0.67, 0.89]], 'lamp', 0.008, 2, 1);
      B.blob('trim', BLACK, [0, 0.58, z0 - 0.02], [0.99, 0.13, 0.12], 6, [0, 0, 0], 32, 10);
      B.box('trim', ALU, 0.8, 0.08, 0.04, [0, 0.47, z0 - 0.1], [-0.35, 0, 0]);
      for (const sg of [1, -1]) { B.blob('lamp', HEAD, [sg * 0.68, 0.58, z0 - 0.125], [0.09, 0.035, 0.02], 3); B.box('trim', REDCAL, 0.05, 0.07, 0.06, [sg * 0.42, 0.5, z0 - 0.1]); }
      // running boards
      for (const sg of [1, -1]) { B.tube('trim', BLACK, [[sg * 1.0, 0.42, z0 + 1.55], [sg * 1.0, 0.42, z0 + 3.9]], 0.055, 10, 8); for (const u of [1.8, 3.6]) B.box('trim', BLACK, 0.15, 0.04, 0.08, [sg * 0.93, 0.44, z0 + u]); }
      door(k, 1.6, 2.68); door(k, 2.7, 3.62); handles(k, [2.45, 3.4], 1.18, BLACK);
      hoodLines(k, 0.2, 1.45);
      k.seam('side', [[3.77, 0.52], [3.77, 1.3]]);
      k.wlamp(false, [[0.76, 0.84], [0.98, 0.84], [0.98, 1.22], [0.76, 1.22]], [[[[0.8, 0.88], [0.95, 0.88], [0.95, 1.0], [0.8, 1.0]], TAIL], [[[0.8, 1.04], [0.95, 1.04], [0.95, 1.18], [0.8, 1.18]], TAIL]], CHROME);
      k.patch(false, GUN, [[-0.3, 1.08], [0.3, 1.08], [0.3, 1.16], [-0.3, 1.16]]);
      k.patch(false, SEAM, [[-0.73, 0.82], [0.73, 0.82], [0.73, 0.83], [-0.73, 0.83]], 'trim', 0.002, 8, 1);
      for (const x of [-0.74, 0.74]) k.patch(false, SEAM, [[x, 0.82], [x + 0.01, 0.82], [x + 0.01, 1.26], [x, 1.26]], 'trim', 0.002, 1, 4);
      B.tube('trim', CHROME, [-0.98, -0.95, -0.84, -0.6, 0, 0.6, 0.84, 0.95, 0.98].map(x => { const p = k.wp(false, x, 0.6, 0.05); return [p.x, p.y, p.z]; }), 0.085, 8, 28);
      for (const sg of [1, -1]) { const p = k.wp(false, sg * 0.98, 0.6, 0.05); B.blob('trim', CHROME, [p.x, p.y, p.z], [0.085, 0.085, 0.085], 2, [0, 0, 0], 8, 6); }
      B.box('trim', BLACK, 0.7, 0.03, 0.14, [0, 0.665, zr + 0.09]);
      B.box('trim', BLACK, 0.1, 0.08, 0.12, [0, 0.45, zr + 0.06]); B.blob('trim', CHROME, [0, 0.5, zr + 0.13], [0.035, 0.035, 0.035], 2);
      exhaust(B, 0.66, 0.46, zr + 0.02, 0.055);
      // cab details
      B.box('lamp', TAIL, 0.26, 0.03, 0.02, [0, 1.87, z0 + 3.66]);
      for (let i = -2; i <= 2; i++) B.blob('lamp', AMBER, [i * 0.16, k.ghTopY(Math.abs(i * 0.16), 2.3) + 0.012, z0 + 2.3], [0.035, 0.016, 0.022], 3, [0, 0, 0], 8, 6);
      plate(B, 'RDGBK', 0, 0.99, zr + 0.02, 1);
      plate(B, 'RDGBK', 0, 0.58, z0 - 0.15, -1);
    },
  },

  van: {
    color: 0xe9ecef, metal: 0.15, plate: 'CAMPUS 1', tw: 0.23, rim: 0.66,
    wheel: { style: 'dish', spokes: 8, face: M(0xc4c9d0, 0.35, 0.85) },
    body: {
      fo: 0.9, sill: 0.34, arch: 0.45, topPow: 5, flare: 0.015,
      W: [[0, 0.78], [0.1, 0.92], [0.45, 0.995], [5.1, 1.0], [5.32, 0.92]],
      yS: [[0, 0.87], [0.12, 1.02], [0.6, 1.18], [1.4, 1.3], [5.32, 1.32]],
      yC: [[0, 0.87], [0.15, 1.07], [0.6, 1.25], [1.4, 1.34], [5.32, 1.34]],
      gF: 0.62, wsTop: 1.48, rwTop: 5.14, gR: 5.28, win: [[0.95, 1.9], [2.02, 2.95], [3.05, 4.0], [4.1, 4.98]], tumble: 0.11, crown: 0.09,
      roof: [[0.62, 1.28], [1.48, 2.2], [1.9, 2.32], [2.6, 2.35], [5.05, 2.33], [5.14, 2.3], [5.28, 1.36]],
      gw: [[0.62, 0.84], [1.2, 0.94], [5.28, 0.95]],
      cladding: BLACK, lip: BLACK, rows: [2.75, 4.05], seatY: 1.1, wheelFwd: 0.42, dashY: 1.42, noseBulge: 0.1, tailBulge: 0.02, seatH: 0.55,
    },
    sw: { r: 0.21, spokes: 2 }, mirror: [1.08, 1.55, BLACK, 1.25],
    detail(k, c) {
      const { B, z0, L } = k, zr = z0 + L;
      k.patch(true, LINER, [[-0.45, 0.72], [0.45, 0.72], [0.52, 0.96], [-0.52, 0.96]]);
      for (let i = 0; i < 3; i++) k.patch(true, CHROME, [[-0.47, 0.76 + i * 0.068], [0.47, 0.76 + i * 0.068], [0.47, 0.775 + i * 0.068], [-0.47, 0.775 + i * 0.068]], 'trim', 0.006, 8, 1);
      k.mpatch(true, GLOSS, [[0.56, 0.78], [0.86, 0.8], [0.84, 1.0], [0.6, 0.98]]);
      k.mpatch(true, HEAD, [[0.6, 0.83], [0.8, 0.84], [0.79, 0.95], [0.63, 0.94]], 'lamp', 0.008);
      k.mpatch(true, AMBER, [[0.8, 0.84], [0.84, 0.84], [0.82, 0.95], [0.8, 0.95]], 'lamp', 0.008, 1, 2);
      B.blob('trim', BLACK, [0, 0.55, z0 + 0.02], [0.95, 0.15, 0.13], 5, [0, 0, 0], 32, 10);
      B.blob('trim', BLACK, [0, 0.52, zr - 0.02], [0.97, 0.13, 0.12], 5, [0, 0, 0], 32, 10);
      // red campus stripe
      for (const [a, b] of [[0.02, 0.38], [1.4, 3.7], [4.82, 5.3]]) k.side(M(0xc8102e, 0.35, 0.2), [[a, 0.92], [b, 0.92], [b, 1.04], [a, 1.04]], 'trim', 0.001, 16, 2);
      door(k, 0.98, 1.95); door(k, 2.05, 3.3); handles(k, [1.75, 2.2], 1.18, BLACK);
      k.side(BLACK, [[3.3, 1.17], [4.9, 1.17], [4.9, 1.195], [3.3, 1.195]], 'trim', 0.002, 10, 1);
      hoodLines(k, 0.12, 0.6);
      k.mpatch(false, TAIL, [[0.8, 0.8], [0.93, 0.8], [0.91, 1.28], [0.8, 1.28]], 'lamp', 0.004, 3, 4);
      k.mpatch(false, AMBER, [[0.81, 0.86], [0.91, 0.86], [0.91, 0.94], [0.81, 0.94]], 'lamp', 0.008, 2, 1);
      k.patch(false, SEAM, [[-0.004, 0.6], [0.004, 0.6], [0.004, 1.3], [-0.004, 1.3]], 'trim', 0.002, 1, 6);
      k.patch(false, BLACK, [[0.04, 1.14], [0.18, 1.14], [0.18, 1.18], [0.04, 1.18]], 'trim', 0.012, 2, 1);
      B.box('lamp', TAIL, 0.3, 0.035, 0.02, [0, 2.24, z0 + 5.19]);
      B.blob('trim', WHITE, [0, 2.37, z0 + 2.9], [0.55, 0.075, 0.75], 4);
      B.blob('lamp', AMBER, [0, 2.4, z0 + 1.85], [0.28, 0.045, 0.08], 3);
      exhaust(B, 0.6, 0.38, zr + 0.04, 0.045);
      plate(B, 'CAMPUS 1', -0.45, 0.76, zr + 0.045, 1);
      plate(B, 'CAMPUS 1', 0, 0.56, z0 - 0.125, -1);
    },
  },
  // ---- FED truck: white crew-cab work pickup, black bumpers, steel wheels, headache rack and light bar
  fedtruck: {
    color: 0xf3f4f5, metal: 0.06, plate: 'FED 11', tw: 0.3, rim: 0.65, beacon: true,
    wheel: { style: 'steel', face: M(0xc3c7cc, 0.38, 0.75), cap: M(0x8d9299, 0.4, 0.8) },
    body: {
      fo: 0.98, sill: 0.47, arch: 0.51, archPow: 3.2, topPow: 7, flare: 0.05, crease: 42, shoulder: 0.1, lip: null,
      W: [[0, 0.91], [0.1, 0.985], [0.4, 1.01], [5.88, 1.005]],
      noseR: { r: 0.2, a: 0.07, drop: 0.035 }, tailR: { r: 0.18, a: 0.045, drop: 0.02, tuck: 0.05 },
      yS: [[0, 1.33], [0.15, 1.39], [1.0, 1.42], [1.75, 1.43], [4.0, 1.43], [5.88, 1.43]],
      yC: [[0, 1.35], [0.2, 1.45], [1.0, 1.48], [1.75, 1.47], [5.88, 1.46]],
      side: [[0, 0.935], [0.1, 0.975], [0.3, 0.992], [0.82, 0.996], [1, 0.952]],
      gF: 1.62, wsTop: 2.3, rwTop: 3.78, gR: 3.9, win: [[1.9, 2.82], [2.95, 3.66]], tumble: 0.17,
      roof: [[1.62, 1.46], [2.3, 2.01], [2.7, 2.06], [3.7, 2.04], [3.78, 2.02], [3.9, 1.47]],
      gw: [[1.62, 0.9], [2.3, 0.94], [3.9, 0.95], [4.0, 0.95], [5.88, 0.95]],
      bed: [3.98, 5.72], bedFloor: 0.95, rearSeat: 3.42, seamMat: M(0x62666c, 0.6), noseBulge: 0.025, tailBulge: 0.02, seatY: 1.1, wheelFwd: 0.44,
    },
    sw: { r: 0.205 }, // tow-style mirrors are built in detail()
    detail(k, c) {
      const { B, z0, L, wr } = k, zr = z0 + L;
      // tall square face: black grille with a thick body-colour bar, stacked lamps with amber corners
      k.patch(true, GLOSS, [[-0.62, 0.79], [0.62, 0.79], [0.66, 1.24], [-0.66, 1.24]]);
      k.patch(true, LINER, [[-0.57, 0.82], [0.57, 0.82], [0.61, 1.21], [-0.61, 1.21]], 'trim', 0.004);
      for (const y of [0.88, 0.95, 1.09, 1.16]) k.patch(true, BLACK, [[-0.57, y], [0.57, y], [0.57, y + 0.018], [-0.57, y + 0.018]], 'trim', 0.012, 10, 1);
      k.patch(true, BLACK, [[-0.6, 1.005], [0.6, 1.005], [0.6, 1.055], [-0.6, 1.055]], 'trim', 0.02, 10, 1);
      const e = k.sideX(1.12, 0.05);
      k.wlamp(true, [[0.69, 0.97], [e + 0.2, 0.99], [e + 0.2, 1.23], [0.69, 1.23]], [
        [[[0.72, 1.12], [e + 0.04, 1.12], [e + 0.04, 1.2], [0.72, 1.2]], HEAD],
        [[[0.72, 1.0], [e - 0.02, 1.0], [e - 0.02, 1.085], [0.72, 1.085]], HEAD],
        [[[e - 0.01, 1.01], [e + 0.17, 1.02], [e + 0.17, 1.09], [e - 0.01, 1.085]], AMBER],
        [[[e + 0.07, 1.12], [e + 0.17, 1.12], [e + 0.17, 1.2], [e + 0.07, 1.2]], AMBER],
      ]);
      // black front bumper + lower valance
      B.blob('trim', BLACK, [0, 0.66, z0 + 0.03], [1.015, 0.125, 0.17], 7, [0, 0, 0], 36, 10);
      B.blob('trim', BLACK, [0, 0.49, z0 + 0.1], [0.86, 0.09, 0.14], 5, [0, 0, 0], 28, 8);
      k.patch(true, LINER, [[-0.42, 0.45], [0.42, 0.45], [0.46, 0.52], [-0.46, 0.52]], 'trim', 0.09);
      for (const sg of [1, -1]) { B.blob('lamp', HEAD, [sg * 0.76, 0.66, z0 - 0.135], [0.085, 0.033, 0.015], 4); B.box('trim', GUN, 0.07, 0.06, 0.05, [sg * 0.45, 0.58, z0 - 0.13]); }
      // big upright black mirrors on stalks
      for (const sg of [1, -1]) {
        const x = sg * 1.19, z = z0 + 1.9;
        B.tube('trim', BLACK, [[sg * 0.93, 1.47, z - 0.06], [sg * 1.08, 1.45, z], [x, 1.5, z]], 0.042, 8, 6);
        B.blob('trim', BLACK, [x, 1.64, z], [0.14, 0.17, 0.075], 6, [0, -sg * 0.12, 0], 20, 12);
        B.blob('trim', CHROME, [x, 1.645, z + 0.07], [0.11, 0.135, 0.01], 5, [0, -sg * 0.12, 0], 14, 8);
        B.box('lamp', AMBER, 0.15, 0.016, 0.008, [x, 1.53, z - 0.078], [0, -sg * 0.12, 0]);
      }
      // running boards with treads, mud flaps behind all four wheels
      for (const sg of [1, -1]) {
        B.blob('trim', BLACK, [sg * 1.035, 0.44, z0 + 2.75], [0.115, 0.038, 1.17], 8, [0, 0, 0], 20, 8);
        for (const u of [2.28, 3.3]) B.box('trim', GUN, 0.15, 0.012, 0.7, [sg * 1.05, 0.48, z0 + u]);
        for (const u of [1.9, 2.75, 3.6]) B.box('trim', BLACK, 0.18, 0.04, 0.08, [sg * 0.93, 0.45, z0 + u]);
        for (const a of k.axles) B.box('trim', RUBBER, 0.33, 0.4, 0.025, [sg * 0.87, 0.42, z0 + a + k.Ra + 0.035]);
      }
      // pressed creases over the square arches, and along the lower doors
      const sp = v => Math.sign(v) * Math.abs(v) ** (2 / 3.2);
      for (const a of k.axles) for (const sg of [1, -1]) {
        const pts = [];
        for (let i = 0; i <= 24; i++) { const th = 0.16 + (Math.PI - 0.32) * i / 24, u = a - (k.Ra + 0.085) * sp(Math.cos(th)), y = wr + (k.Ra + 0.085) * sp(Math.sin(th)); pts.push([sg * (k.sideX(y, u) - 0.003), y, z0 + u]); }
        B.tube('paint', PAINT, pts, 0.013, 6, 36);
      }
      for (const sg of [1, -1]) B.tube('paint', PAINT, [1.62, 2.4, 3.2, 3.85].map(u => [sg * (k.sideX(0.68, u) - 0.004), 0.68, z0 + u]), 0.012, 6, 12);
      // doors (long front, shorter rear), black handles, fuel door on the left
      door(k, 1.76, 2.87); door(k, 2.89, 3.82); handles(k, [2.66, 3.6], 1.28, BLACK);
      hoodLines(k, 0.2, 1.55);
      k.seam('side', [[3.94, 0.52], [3.94, 1.42]]);
      for (const [a, b] of [[[5.02, 1.12], [5.2, 1.12]], [[5.2, 1.12], [5.2, 1.3]], [[5.2, 1.3], [5.02, 1.3]], [[5.02, 1.3], [5.02, 1.12]]]) { const x = u => -(k.sideX(u[1], u[0]) + 0.004); B.tube('trim', SEAM, [[x(a), a[1], z0 + a[0]], [x(b), b[1], z0 + b[0]]], 0.005, 5, 2); }
      // tail: upright lamps, tailgate, black step bumper with hitch
      k.wlamp(false, [[0.8, 0.95], [1.02, 0.95], [1.02, 1.37], [0.8, 1.37]], [[[[0.84, 0.99], [0.99, 0.99], [0.99, 1.13], [0.84, 1.13]], TAIL], [[[0.84, 1.18], [0.99, 1.18], [0.99, 1.33], [0.84, 1.33]], TAIL]], GLOSS);
      k.patch(false, BLACK, [[-0.18, 1.22], [0.18, 1.22], [0.18, 1.29], [-0.18, 1.29]], 'trim', 0.012, 4, 1);
      k.patch(false, SEAM, [[-0.77, 0.87], [0.77, 0.87], [0.77, 0.882], [-0.77, 0.882]], 'trim', 0.002, 8, 1);
      for (const x of [-0.78, 0.77]) k.patch(false, SEAM, [[x, 0.87], [x + 0.012, 0.87], [x + 0.012, 1.39], [x, 1.39]], 'trim', 0.002, 1, 4);
      B.blob('trim', BLACK, [0, 0.66, zr + 0.02], [1.0, 0.11, 0.13], 7, [0, 0, 0], 36, 10);
      B.box('trim', GUN, 0.7, 0.012, 0.13, [0, 0.775, zr + 0.06]);
      B.box('trim', BLACK, 0.11, 0.09, 0.16, [0, 0.49, zr + 0.04]); B.blob('trim', CHROME, [0, 0.55, zr + 0.12], [0.032, 0.032, 0.032], 2);
      exhaust(B, 0.68, 0.46, zr - 0.02, 0.05);
      // headache rack behind the cab: two posts, cross bars, braces down to the bed rails
      const bar = (a, b, r = 0.032) => B.tube('trim', BLACK, [a, b], r, 8, 2), za = z0 + 4.04;
      for (const sg of [1, -1]) {
        bar([sg * 0.96, 1.44, za], [sg * 0.86, 2.14, za], 0.042);
        bar([sg * 0.875, 2.04, za], [sg * 0.97, 1.47, z0 + 4.72], 0.028);
        B.box('trim', BLACK, 0.09, 0.05, 0.3, [sg * 0.965, 1.47, za + 0.08]);
      }
      bar([-0.86, 2.14, za], [0.86, 2.14, za], 0.038);
      bar([-0.89, 1.9, za], [0.89, 1.9, za], 0.026);
      for (let i = -5; i <= 5; i++) bar([i * 0.14, 1.47, za], [i * 0.14, 1.9, za], 0.011);
      bar([-0.95, 1.5, za], [0.95, 1.5, za], 0.024);
      // low light bar on a short mount: clear outer lenses, amber inner, flashed with L
      const by = 2.215, bz = za - 0.1;
      for (const sg of [1, -1]) B.box('trim', BLACK, 0.06, 0.06, 0.16, [sg * 0.45, 2.17, za - 0.05]);
      B.box('trim', BLACK, 1.14, 0.028, 0.23, [0, by - 0.035, bz]);
      for (const [sg, type] of [[-1, 4], [1, 5]]) {
        const amber = { ...M(0xf08c0c, 0.15, 0.1), l: type }, clear = { ...M(0xdfe6ea, 0.08, 0.35), l: type };
        B.blob('lamp', amber, [sg * 0.15, by + 0.015, bz], [0.135, 0.045, 0.11], 5, [0, 0, 0], 16, 8);
        B.blob('lamp', clear, [sg * 0.43, by + 0.015, bz], [0.16, 0.048, 0.115], 3.5, [0, 0, 0], 14, 8);
      }
      B.box('trim', BLACK, 0.035, 0.085, 0.235, [0, by, bz]);
      B.box('lamp', TAIL, 0.24, 0.028, 0.02, [0, 1.985, z0 + 3.83]);
      plate(B, 'FED 11', 0, 1.02, zr + 0.022, 1);
      plate(B, 'FED 11', 0, 0.66, z0 - 0.15, -1);
      // side surface the door decals are laid on
      c.decalX = (y, u) => k.sideX(y, u); c.decalZ0 = z0;
    },
  },
};

// ---------------------------------------------------------------- golf cart, moped, e-scooter (built from parts)
function fender(B, name, m, x0, x1, cz, cy, r, a0, a1, seg = 14) { // curved mudguard over a wheel
  const row = (x, rr) => Array.from({ length: seg + 1 }, (_, i) => { const a = mix(a0, a1, i / seg); return V(x, cy + rr * Math.sin(a), cz - rr * Math.cos(a)); });
  const xm = (x0 + x1) / 2;
  B.grid([row(x0, r), row(mix(x0, x1, 0.15), r + 0.022), row(xm, r + 0.035), row(mix(x0, x1, 0.85), r + 0.022), row(x1, r)], () => [name, m], { flip: x1 < x0, crease: 70 });
  B.grid([row(x0, r - 0.006), row(xm, r + 0.018), row(x1, r - 0.006)], () => ['trim', BLACK], { flip: !(x1 < x0), crease: 70 });
}
const OTHERS = {
  golfcart: {
    color: 0x2f7d4f, metal: 0.2, tw: 0.2, rim: 0.56, wheel: { style: 'dish', spokes: 6, face: WHITE, noDisc: true },
    build(B, s) {
      const wr = s.wheelRadius, f = -s.wheelBase / 2, r = s.wheelBase / 2;
      B.blob('trim', BLACK, [0, 0.3, 0.02], [0.56, 0.05, 0.75], 6);
      for (let i = -4; i <= 4; i++) B.box('trim', GUN, 0.03, 0.008, 0.62, [i * 0.1, 0.354, -0.3]);
      // front cowl: lofted nose
      const cowl = curve([[0, 0.4], [0.12, 0.54], [0.4, 0.6], [0.6, 0.6]]), top = curve([[0, 0.62], [0.1, 0.74], [0.38, 0.86], [0.6, 1.0]]), rows = [];
      for (let i = 0; i <= 14; i++) { const t = i / 14 * 0.6, z = f - 0.42 + t, w = cowl(t), h = top(t), row = []; const n = 20; for (let j = 0; j <= n; j++) { const a = j / n * Math.PI, c = Math.cos(a), sn = Math.sin(a); row.push(V(w * Math.sign(c) * Math.abs(c) ** 0.45, 0.36 + (h - 0.36) * sn ** 0.5, z)); } rows.push(row); }
      B.grid(rows, () => ['paint', PAINT], { crease: 60 });
      B.blob('paint', PAINT, [0, 0.49, f - 0.415], [0.4, 0.135, 0.025], 4);
      for (const sg of [1, -1]) { B.blob('lamp', HEAD, [sg * 0.27, 0.56, f - 0.435], [0.085, 0.05, 0.02], 2.5); B.geo('trim', new T.TorusGeometry(0.07, 0.01, 8, 20), CHROME, [sg * 0.27, 0.56, f - 0.437]); B.blob('lamp', AMBER, [sg * 0.45, 0.56, f - 0.4], [0.035, 0.022, 0.02], 2.5); }
      B.blob('trim', BLACK, [0, 0.34, f - 0.43], [0.52, 0.055, 0.05], 5);
      B.blob('trim', DASH, [0, 0.99, f + 0.19], [0.55, 0.07, 0.055], 5);
      for (const x of [-0.1, 0.2]) B.cyl('trim', LINER, 0.045, 0.045, 0.02, [x, 1.0, f + 0.245], [Math.PI / 2, 0, 0], 16);
      B.box('lamp', GAUGE, 0.08, 0.035, 0.005, [-0.28, 1.035, f + 0.247]);
      // windscreen + roof
      for (const sg of [1, -1]) B.tube('trim', ALU, [[sg * 0.55, 0.95, f + 0.17], [sg * 0.56, 1.45, f + 0.3], [sg * 0.55, 1.76, f + 0.5]], 0.022);
      B.quad('glass', GLOSS, V(-0.53, 1.04, f + 0.19), V(0.53, 1.04, f + 0.19), V(0.53, 1.7, f + 0.43), V(-0.53, 1.7, f + 0.43));
      for (const sg of [1, -1]) B.tube('trim', ALU, [[sg * 0.55, 0.62, r - 0.2], [sg * 0.56, 1.2, r - 0.02], [sg * 0.55, 1.77, r - 0.12]], 0.022);
      B.blob('trim', WHITE, [0, 1.805, 0.02], [0.63, 0.052, 0.95], 5, [0.015, 0, 0], 32, 12);
      // bench
      B.blob('paint', PAINT, [0, 0.52, 0.42], [0.57, 0.19, 0.29], 5);
      B.blob('trim', TAN, [0, 0.75, 0.37], [0.55, 0.065, 0.27], 4);
      B.blob('trim', TAN, [0, 1.06, 0.65], [0.55, 0.2, 0.06], 3.5, [0.15, 0, 0]);
      for (let i = -2; i <= 2; i++) B.box('trim', LEATHER, 0.008, 0.006, 0.46, [i * 0.19, 0.815, 0.37]);
      for (const sg of [1, -1]) B.tube('trim', ALU, [[sg * 0.57, 0.6, 0.26], [sg * 0.58, 0.92, 0.3], [sg * 0.57, 0.93, 0.55], [sg * 0.55, 0.7, 0.66]], 0.018);
      // rear deck with two golf bags
      B.blob('paint', PAINT, [0, 0.55, r + 0.08], [0.55, 0.2, 0.27], 4.5);
      for (const [x, m] of [[-0.24, M(0x1d3461, 0.8)], [0.22, M(0x8a1c22, 0.8)]]) { B.cyl('trim', m, 0.13, 0.11, 0.66, [x, 0.95, r + 0.28], [0.2, 0, 0], 18); B.geo('trim', new T.TorusGeometry(0.13, 0.014, 8, 20), BLACK, [x, 1.273, r + 0.345], [Math.PI / 2 + 0.2, 0, 0]); for (let i = 0; i < 4; i++) { const dx = x + Math.cos(i * 1.8) * 0.07, dz = r + 0.36 + Math.sin(i * 1.8) * 0.06; B.tube('trim', CHROME, [[dx, 1.2, dz - 0.02], [dx, 1.45, dz + 0.03]], 0.009, 5, 2); B.blob('trim', i % 2 ? GUN : CHROME, [dx, 1.46, dz + 0.03], [0.045, 0.028, 0.022], 2.5, [0, i, 0], 8, 6); } }
      for (const sg of [1, -1]) {
        fender(B, 'paint', PAINT, sg * 0.4, sg * 0.64, f, wr, wr + 0.06, 0.1, Math.PI - 0.1);
        fender(B, 'paint', PAINT, sg * 0.4, sg * 0.64, r, wr, wr + 0.06, 0.1, Math.PI - 0.1);
        B.blob('paint', PAINT, [sg * 0.53, 0.33, 0], [0.075, 0.075, 0.52], 5);
        B.blob('lamp', TAIL, [sg * 0.42, 0.6, r + 0.345], [0.06, 0.04, 0.015], 3);
      }
      plate(B, 'CART 5', 0, 0.45, r + 0.355, 1);
      return { sw: { pos: [-0.28, 1.04, f + 0.38], tilt: -0.5, r: 0.165, spokes: 2 } };
    },
  },
  moped: {
    color: 0x58b9b0, metal: 0.2, tw: 0.11, rim: 0.62, wheel: { style: 'dish', spokes: 5, face: M(0xd9dde2, 0.22, 0.95) },
    build(B, s) {
      const wr = s.wheelRadius, f = -s.wheelBase / 2, r = s.wheelBase / 2;
      // leg shield: curved sheet, both faces
      const zc = curve([[0.27, f + 0.26], [0.45, f + 0.3], [0.8, f + 0.2], [1.0, f + 0.13]]), wd = curve([[0.27, 0.14], [0.5, 0.24], [0.8, 0.22], [1.0, 0.11]]);
      const sheet = (off) => Array.from({ length: 13 }, (_, i) => { const y = mix(0.27, 1.0, i / 12); return Array.from({ length: 13 }, (_, j) => { const t = j / 6 - 1; return V(t * wd(y), y, zc(y) + 0.12 * t * t + off); }); });
      B.grid(sheet(0), () => ['paint', PAINT], { flip: false }); B.grid(sheet(0.022), () => ['paint', PAINT], { flip: true });
      for (const sg of [1, -1]) B.tube('trim', CHROME, Array.from({ length: 9 }, (_, i) => { const y = mix(0.27, 1.0, i / 8); return [sg * wd(y), y, zc(y) + 0.131]; }), 0.012, 6, 24);
      B.tube('trim', CHROME, [[-0.11, 1.0, zc(1) + 0.13], [0, 1.02, zc(1) + 0.01], [0.11, 1.0, zc(1) + 0.13]], 0.012, 6, 16);
      // floorboard
      B.blob('paint', PAINT, [0, 0.25, -0.1], [0.19, 0.045, 0.34], 5);
      for (const x of [-0.11, -0.04, 0.04, 0.11]) B.box('trim', RUBBER, 0.035, 0.012, 0.44, [x, 0.297, -0.12]);
      // rear cowl
      B.blob('paint', PAINT, [0, 0.49, r - 0.1], [0.235, 0.23, 0.44], 2.6, [0.04, 0, 0], 32, 20);
      B.blob('paint', PAINT, [0, 0.36, 0.14], [0.15, 0.16, 0.12], 3);
      for (const sg of [1, -1]) { B.tube('trim', CHROME, [[sg * 0.226, 0.5, 0.3], [sg * 0.239, 0.55, r], [sg * 0.2, 0.55, r + 0.2]], 0.008, 6, 14); for (let i = 0; i < 4; i++) B.box('trim', BLACK, 0.006, 0.012, 0.14, [sg * 0.232, 0.42 - i * 0.026, r - 0.12]); }
      // seat
      B.blob('trim', LEATHER, [0, 0.745, 0.3], [0.15, 0.065, 0.36], 3, [-0.03, 0, 0]);
      B.tube('trim', CHROME, [[-0.14, 0.72, 0.56], [-0.13, 0.75, r + 0.23], [0, 0.755, r + 0.28], [0.13, 0.75, r + 0.23], [0.14, 0.72, 0.56]], 0.013, 8, 24);
      B.blob('lamp', TAIL, [0, 0.55, r + 0.34], [0.055, 0.04, 0.03], 2.5); plate(B, 'PIC 50', 0, 0.42, r + 0.355, 1);
      for (const sg of [1, -1]) B.blob('lamp', AMBER, [sg * 0.17, 0.55, r + 0.29], [0.028, 0.025, 0.035], 2);
      // front fender + fork
      fender(B, 'paint', PAINT, -0.095, 0.095, f, wr, wr + 0.035, 0.45, 2.9);
      for (const sg of [1, -1]) B.tube('trim', CHROME, [[sg * 0.075, wr, f], [sg * 0.06, 0.55, f + 0.09], [sg * 0.03, 0.88, f + 0.17]], 0.018, 8, 8);
      // engine, exhaust, stand
      B.cyl('trim', GUN, 0.09, 0.09, 0.2, [0, 0.26, 0.3], [0, 0, Math.PI / 2], 16);
      for (let i = 0; i < 5; i++) B.cyl('trim', ALU, 0.1, 0.1, 0.008, [0.04 + i * 0.022 - 0.04, 0.26, 0.3], [0, 0, Math.PI / 2], 14);
      B.tube('trim', CHROME, [[0.08, 0.2, 0.3], [0.14, 0.17, 0.45], [0.16, 0.2, r + 0.1]], 0.022, 10, 12); B.cyl('trim', CHROME, 0.042, 0.042, 0.3, [0.16, 0.21, r + 0.1], [Math.PI / 2 - 0.1, 0, 0], 16);
      for (const sg of [1, -1]) B.tube('trim', GUN, [[sg * 0.1, wr, r], [sg * 0.13, 0.5, r + 0.02]], 0.022, 8, 3);
      B.tube('trim', BLACK, [[-0.08, 0.22, 0.1], [-0.18, 0.02, 0.18]], 0.014, 6, 2);
      return { bar: { pos: [0, 1.04, f + 0.17], build(B) { // turns with the front wheel
        B.blob('paint', PAINT, [0, 0, -0.015], [0.12, 0.085, 0.1], 2.4);
        B.geo('trim', new T.TorusGeometry(0.068, 0.012, 8, 24), CHROME, [0, 0, -0.11]); B.blob('lamp', HEAD, [0, 0, -0.1], [0.06, 0.06, 0.028], 2);
        for (const sg of [1, -1]) {
          B.tube('trim', CHROME, [[sg * 0.09, 0, 0], [sg * 0.2, 0.025, 0.02], [sg * 0.33, 0.045, 0.06]], 0.015, 8, 10); B.tube('trim', RUBBER, [[sg * 0.25, 0.034, 0.036], [sg * 0.34, 0.047, 0.063]], 0.022, 10, 4);
          B.tube('trim', CHROME, [[sg * 0.19, 0.022, 0.02], [sg * 0.27, 0.18, -0.02]], 0.007, 6, 4); B.blob('trim', CHROME, [sg * 0.28, 0.2, -0.02], [0.055, 0.04, 0.018], 2.4); B.blob('trim', GLOSS, [sg * 0.28, 0.2, -0.004], [0.046, 0.033, 0.004], 2.4);
        }
        B.cyl('trim', CHROME, 0.035, 0.035, 0.015, [0, 0.085, 0.01], [0.3, 0, 0], 16); B.cyl('lamp', GAUGE, 0.027, 0.027, 0.002, [0, 0.094, 0.013], [0.3, 0, 0], 16);
        B.tube('trim', CHROME, [[0, -0.17, -0.01], [0, -0.06, 0]], 0.03, 10, 2);
      } } };
    },
  },
  escooter: {
    color: 0xc7f02a, metal: 0.35, tw: 0.065, rim: 0.66, wheel: { style: 'dish', spokes: 6, face: GUN, noDisc: true },
    build(B, s) {
      const wr = s.wheelRadius, f = -s.wheelBase / 2, r = s.wheelBase / 2;
      B.blob('paint', PAINT, [0, 0.135, 0.03], [0.09, 0.042, 0.31], 6, [0, 0, 0], 28, 12);
      B.blob('trim', RUBBER, [0, 0.18, 0.04], [0.078, 0.008, 0.27], 6);
      for (let i = 0; i < 9; i++) B.box('trim', GUN, 0.13, 0.004, 0.012, [0, 0.19, -0.18 + i * 0.055]);
      B.tube('paint', PAINT, [[0, 0.14, -0.26], [0, 0.2, f + 0.14], [0, 0.33, f + 0.1], [0, 0.4, f + 0.085]], 0.032, 12, 16);
      for (const sg of [1, -1]) { B.tube('trim', GUN, [[sg * 0.045, wr, f], [sg * 0.045, 0.3, f + 0.06], [0, 0.34, f + 0.09]], 0.015, 8, 8); B.tube('trim', GUN, [[sg * 0.055, 0.14, 0.27], [sg * 0.05, wr, r]], 0.017, 8, 3); B.box('lamp', AMBER, 0.006, 0.02, 0.2, [sg * 0.092, 0.14, 0.04]); }
      fender(B, 'paint', PAINT, -0.05, 0.05, r, wr, wr + 0.022, 0.6, 2.95);
      fender(B, 'trim', BLACK, -0.042, 0.042, f, wr, wr + 0.018, 0.9, 2.4);
      B.blob('lamp', TAIL, [0, wr + 0.11, r + 0.13], [0.03, 0.016, 0.014], 3);
      B.tube('trim', BLACK, [[-0.06, 0.12, 0.12], [-0.14, 0.015, 0.18]], 0.01, 6, 2);
      return { bar: { pos: [0, 1.12, f + 0.225], build(B) {
        B.tube('paint', PAINT, [[0, -0.73, -0.14], [0, -0.02, -0.004]], 0.024, 12, 4);
        B.tube('trim', BLACK, [[0, -0.73, -0.14], [0, -0.6, -0.116]], 0.033, 12, 3);
        B.tube('trim', ALU, [[-0.25, 0.01, 0.0], [-0.05, 0, 0], [0.05, 0, 0], [0.25, 0.01, 0]], 0.017, 10, 12);
        for (const sg of [1, -1]) { B.tube('trim', RUBBER, [[sg * 0.16, 0.006, 0], [sg * 0.27, 0.011, 0]], 0.024, 12, 4); B.tube('trim', CHROME, [[sg * 0.14, 0, -0.02], [sg * 0.23, -0.01, -0.07]], 0.006, 6, 2); }
        B.blob('trim', GLOSS, [0, 0.025, 0], [0.05, 0.022, 0.04], 4); B.box('lamp', GAUGE, 0.055, 0.003, 0.038, [0, 0.049, 0.002]);
        B.blob('trim', BLACK, [0, -0.07, -0.05], [0.038, 0.032, 0.035], 3); B.blob('lamp', HEAD, [0, -0.07, -0.085], [0.027, 0.023, 0.012], 2.5);
      } } };
    },
  },
};

// ---------------------------------------------------------------- FED truck door livery (drawn here, no image files)
const decalFns = {};
let fedMat = null, fedGeo = null;
function fedCanvas() {
  const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 512; // = 1.48 m x 0.37 m on the door
  const g = cv.getContext('2d'), INKC = '#14161a';
  const slab = '"Roboto Slab", "Zilla Slab", Rockwell, "Rockwell Nova", Georgia, serif', sans = 'Barlow, "Segoe UI", Arial, sans-serif';
  // shield: dark, red maple leaf over two white waves
  const shield = () => { g.beginPath(); g.moveTo(10, 62); g.lineTo(326, 62); g.lineTo(326, 312); g.quadraticCurveTo(312, 420, 168, 488); g.quadraticCurveTo(24, 420, 10, 312); g.closePath(); };
  shield(); g.fillStyle = INKC; g.fill(); g.save(); shield(); g.clip();
  const leaf = [[0, -100], [20, -60], [42, -71], [33, -20], [62, -48], [70, -30], [99, -36], [86, 6], [97, 13], [48, 54], [54, 75], [5, 67], [6, 108]];
  g.save(); g.translate(188, 196); g.rotate(0.06); g.beginPath();
  for (const [i, [x, y]] of [...leaf, ...leaf.slice().reverse().map(([x, y]) => [-x, y])].entries()) g[i ? 'lineTo' : 'moveTo'](x * 1.3, y * 1.3);
  g.closePath(); g.fillStyle = '#d6101f'; g.strokeStyle = '#fff'; g.lineWidth = 9; g.stroke(); g.fill(); g.restore();
  g.strokeStyle = '#fff'; g.lineWidth = 25;
  for (const y of [358, 412]) { g.beginPath(); g.moveTo(-10, y); g.bezierCurveTo(80, y - 44, 150, y - 30, 196, y - 6); g.bezierCurveTo(248, y + 20, 290, y - 6, 345, y - 40); g.stroke(); }
  g.restore();
  g.fillStyle = INKC; g.textBaseline = 'alphabetic';
  const fit = (text, x, y, w) => { g.save(); g.translate(x, y); g.scale(w / g.measureText(text).width, 1); g.fillText(text, 0, 0); g.restore(); };
  g.font = `700 252px ${slab}`; fit('Carleton', 388, 260, 1085);
  g.font = `600 158px ${slab}`; fit('University', 394, 445, 770);
  g.fillRect(1548, 70, 9, 410); // thin bar
  g.font = `600 90px ${sans}`;
  ['Faculty of', 'Engineering', 'and Design'].forEach((t, i) => fit(t, 1625, 172 + i * 116, g.measureText(t).width * Math.min(1, 415 / g.measureText('Engineering').width)));
  return cv;
}
function fedDecals(parent, s, ctx) {
  const c = decalFns[s.id]; if (!c) return;
  if (!fedMat) {
    const map = new T.CanvasTexture(fedCanvas()); map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = ctx?.renderer?.capabilities?.getMaxAnisotropy?.() || 8;
    fedMat = new T.MeshStandardMaterial({ map, transparent: true, alphaTest: 0.04, depthWrite: false, roughness: 0.38, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const pos = [], uv = [], nrm = [], Y0 = 0.845, Y1 = 1.215, W = 1.48;
    // a strip of canvas columns [t0, t1] laid on one side from u0 (reader's left) to u1
    const strip = (sg, t0, t1, u0, u1) => {
      const nx = Math.max(2, Math.ceil(Math.abs(u1 - u0) / 0.07)), ny = 6;
      const P = (i, j) => { const u = mix(u0, u1, i / nx), y = mix(Y0, Y1, j / ny); return { p: [sg * (c.decalX(y, u) + 0.011), y, c.decalZ0 + u], t: [mix(t0, t1, i / nx), j / ny] }; };
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
        const q = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)];
        for (const n of [0, 1, 2, 0, 2, 3]) { pos.push(...q[n].p); uv.push(...q[n].t); nrm.push(sg, 0, 0); }
      }
    };
    // left side (seen from -x the front of the truck is on the reader's left): one piece, as in the photo
    strip(-1, 0, 1, 1.8, 1.8 + W);
    // right side (front is on the reader's right): wordmark on the front door, faculty name + bar on the rear door
    const U = 1.8 + 0.73 * W;
    strip(1, 0, 0.73, U, 1.8);
    strip(1, 0.785, 1, U + 0.09 + 0.215 * W, U + 0.09);
    strip(1, 0.745, 0.775, U + 0.083, U + 0.041);
    fedGeo = new T.BufferGeometry();
    fedGeo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); fedGeo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); fedGeo.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3));
  }
  const m = new T.Mesh(fedGeo, fedMat); m.name = 'fed-livery'; m.receiveShadow = true; m.renderOrder = 1; parent.add(m);
}

// ---------------------------------------------------------------- materials
function patch(mat, lampU) {
  mat.onBeforeCompile = sh => {
    if (lampU) { sh.uniforms.uBrake = lampU.brake; sh.uniforms.uLights = lampU.lights; sh.uniforms.uBar = lampU.bar; }
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 surf; attribute float lamp; varying vec3 vSurf; varying vec3 vObj; varying float vLamp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf; vObj = position; vLamp = lamp;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSurf; varying vec3 vObj; varying float vLamp; uniform float uBrake; uniform float uLights; uniform vec2 uBar;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      if (vSurf.z > 0.5) { // carbon weave, fading out with distance
        vec2 w = vec2(vObj.x + vObj.z * 0.35, vObj.y + vObj.z) * 85.0;
        float f = clamp(1.0 - length(fwidth(w)) * 0.9, 0.0, 1.0);
        vec2 c = floor(w); float a = mod(c.x + floor(c.y * 0.5), 2.0);
        diffuseColor.rgb *= 1.0 + f * (a > 0.5 ? 0.9 : -0.2) + (1.0 - f) * 0.3;
      }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y * metalness;')
      .replace('#include <emissivemap_fragment>', lampU ? `#include <emissivemap_fragment>
      { float g = vLamp < -0.5 ? 0.0 : vLamp < 0.5 ? 0.12 + uLights * 2.6 : vLamp < 1.5 ? 0.22 + uLights * 0.5 + uBrake * 3.0 : vLamp < 2.5 ? 0.12 : vLamp < 3.5 ? 0.9 : vLamp < 4.5 ? 0.12 + uBar.x : 0.12 + uBar.y; // 4, 5 = roof light bar halves
        totalEmissiveRadiance += diffuseColor.rgb * g; }` : '#include <emissivemap_fragment>');
  };
  mat.customProgramCacheKey = () => lampU ? 'veh-lamp' : 'veh-trim';
  return mat;
}
const geoCache = new Map(), matCache = new Map();
const mat = (key, make) => matCache.get(key) || matCache.set(key, make()).get(key);

// ---------------------------------------------------------------- assembly
function buildNear(s) {
  if (geoCache.has(s.id)) return geoCache.get(s.id);
  const B = new Builder(), car = CARS[s.id], o = car || OTHERS[s.id];
  let sw = null;
  if (car) {
    const c = { ...car.body, tw: car.tw, rim: car.rim };
    const k = carBody(B, c, s, false); k.c = c;
    car.detail(k, c); if (c.decalX) decalFns[s.id] = c; if (car.mirror) mirrors(k, c, car.mirror[0], car.mirror[1], car.mirror[2], car.mirror[3]); wipers(k, c);
    steering(B, car.sw.r, car.sw.spokes || 3, car.sw.flat);
    sw = { pos: c.wheelPos, tilt: -0.32 };
  } else {
    const out = o.build(B, s);
    if (out.sw) { steering(B, out.sw.r, out.sw.spokes, false); sw = { pos: out.sw.pos, tilt: out.sw.tilt }; }
    else { const h = new Builder(); out.bar.build(h); // handlebars: local z = vertical steering axis
      sw = { pos: out.bar.pos, tilt: -Math.PI / 2, bar: h }; }
  }
  wheelGeo(B, { r: s.wheelRadius, w: o.tw, rim: o.rim, ...rimBase, ...o.wheel }, s.wheelRadius < 0.25 ? 20 : 22);
  const g = { paint: B.build('paint'), trim: B.build('trim'), glass: B.build('glass'), lamp: B.build('lamp'), wheel: B.build('wheel'), sw: B.build('sw'), swInfo: sw };
  if (sw.bar) { // merge the bar bins into one geometry (its own draw); paint parts take the body colour as vertex colour
    const all = new Builder().bin('x');
    for (const [name, b] of Object.entries(sw.bar.bins)) { const col = colOf(o.color); for (const k of ['p', 'n', 's']) all[k].push(...b[k]); all.l.push(...b.l.map((v, i) => name === 'lamp' ? v : -1)); if (name === 'paint') { for (let i = 0; i < b.p.length / 3; i++) all.c.push(col.r, col.g, col.b); for (let i = all.s.length - b.s.length; i < all.s.length; i += 3) { all.s[i] = 0.3; all.s[i + 1] = o.metal; } } else all.c.push(...b.c); }
    const h = new Builder(); h.bins.x = all; g.bar = h.build('x'); g.bar.rotateX(Math.PI / 2); // into the steering node frame
  }
  g.tris = ['paint', 'trim', 'glass', 'lamp', 'sw', 'bar'].reduce((a, k) => a + (g[k] ? g[k].attributes.position.count / 3 : 0), 0) + g.wheel.attributes.position.count / 3 * (s.twoWheel ? 2 : 4);
  geoCache.set(s.id, g); return g;
}

function buildFar(s, color) {
  const key = s.id + ':far:' + color; if (geoCache.has(key)) return geoCache.get(key);
  const B = new Builder(), car = CARS[s.id], o = car || OTHERS[s.id], paint = M(color, 0.3, o.metal);
  if (car) {
    const c = { ...car.body, tw: car.tw, rim: car.rim }, k = carBody(B, c, s, true);
    for (const sg of [1, -1]) { k.patch(true, HEAD, [[sg * 0.35, k.yS(0) - 0.13], [sg * 0.58, k.yS(0) - 0.11], [sg * 0.58, k.yS(0) - 0.05], [sg * 0.35, k.yS(0) - 0.07]], 'trim', 0.01, 1, 1); k.patch(false, TAIL, [[sg * 0.35, k.yS(k.L) - 0.2], [sg * 0.68, k.yS(k.L) - 0.2], [sg * 0.68, k.yS(k.L) - 0.1], [sg * 0.35, k.yS(k.L) - 0.1]], 'trim', 0.01, 1, 1); }
  } else {
    const b = (m, p, r, e = 4) => B.blob('trim', m, p, r, e, [0, 0, 0], 10, 6), wb = s.wheelBase / 2;
    if (s.id === 'golfcart') { b(paint, [0, 0.55, -wb - 0.15], [0.55, 0.28, 0.3]); b(paint, [0, 0.55, 0.55], [0.58, 0.22, 0.6]); b(TAN, [0, 0.95, 0.55], [0.55, 0.2, 0.15]); b(WHITE, [0, 1.8, 0], [0.63, 0.05, 0.95]); b(BLACK, [0, 0.3, 0], [0.56, 0.05, 0.8]); for (const sx of [-0.54, 0.54]) for (const z of [-wb + 0.35, wb - 0.1]) B.box('trim', ALU, 0.045, 1.2, 0.045, [sx, 1.18, z]); }
    else if (s.id === 'moped') { b(paint, [0, 0.62, -wb + 0.3], [0.22, 0.4, 0.06]); b(paint, [0, 0.49, wb - 0.1], [0.23, 0.23, 0.44], 2.5); b(paint, [0, 0.25, -0.1], [0.18, 0.05, 0.35]); b(LEATHER, [0, 0.75, 0.3], [0.15, 0.06, 0.36]); b(paint, [0, 1.04, -wb + 0.15], [0.13, 0.09, 0.1], 2); B.box('trim', CHROME, 0.66, 0.035, 0.035, [0, 1.07, -wb + 0.2]); B.box('trim', CHROME, 0.06, 0.8, 0.05, [0, 0.62, -wb + 0.08], [0.22, 0, 0]); }
    else { b(paint, [0, 0.15, 0.02], [0.09, 0.045, 0.34]); B.box('trim', paint, 0.05, 0.92, 0.05, [0, 0.62, -wb + 0.15], [0.2, 0, 0]); B.box('trim', BLACK, 0.52, 0.035, 0.035, [0, 1.07, -wb + 0.23]); }
  }
  const all = { p: [], n: [], c: [], s: [], l: [] }, col = colOf(color);
  for (const [name, b] of Object.entries(B.bins)) {
    for (const k of ['p', 'n', 'l']) all[k].push(...b[k]);
    for (let i = 0; i < b.p.length / 3; i++) {
      if (name === 'paint') { all.c.push(col.r, col.g, col.b); all.s.push(0.3, o.metal, 0); }
      else if (name === 'glass') { all.c.push(0.02, 0.028, 0.04); all.s.push(0.06, 0.4, 0); }
      else { all.c.push(b.c[i * 3], b.c[i * 3 + 1], b.c[i * 3 + 2]); all.s.push(b.s[i * 3], b.s[i * 3 + 1], b.s[i * 3 + 2]); }
    }
  }
  const W = new Builder(), wr = s.wheelRadius;
  for (const z of [-1, 1]) for (const x of s.twoWheel ? [0] : [-1, 1]) {
    const pos = [x * s.track / 2, wr, z * s.wheelBase / 2];
    W.cyl('x', RUBBER, wr, wr, o.tw, pos, [0, 0, Math.PI / 2], 10);
    W.cyl('x', ALU, wr * o.rim * 0.9, wr * o.rim * 0.9, o.tw + 0.01, pos, [0, 0, Math.PI / 2], 8);
  }
  for (const k of ['p', 'n', 'c', 's', 'l']) all[k].push(...W.bins.x[k]);
  const h = new Builder(); h.bins.x = all; const g = h.build('x');
  geoCache.set(key, g); return g;
}

export function makeVehicle(id, THREE, ctx, { color } = {}) {
  T = THREE;
  const s = SPECS.find(v => v.id === id) || SPECS[3], o = CARS[s.id] || OTHERS[s.id];
  const refl = ctx?.quality?.reflections !== false, low = ctx?.quality?.level === 'low';
  color ??= o.color;
  const g = buildNear(s);
  const trim = mat('trim' + refl, () => patch(new T.MeshStandardMaterial({ vertexColors: true, metalness: refl ? 1 : 0.35, roughness: 0.6 })));
  const paint = mat(`paint:${color}:${o.metal}:${refl}:${low}`, () => low
    ? new T.MeshStandardMaterial({ color, roughness: 0.32, metalness: o.metal * 0.3 })
    : new T.MeshPhysicalMaterial({ color, roughness: 0.34, metalness: refl ? o.metal : o.metal * 0.3, clearcoat: 1, clearcoatRoughness: 0.06 }));
  const glass = mat('glass' + refl, () => new T.MeshStandardMaterial({ color: 0x223140, roughness: 0.04, metalness: refl ? 0.6 : 0.1, transparent: true, opacity: 0.42, depthWrite: false, envMapIntensity: 1.8 }));
  const lampU = { brake: { value: 0 }, lights: { value: 0 }, bar: { value: new T.Vector2() } };
  const lampMat = patch(new T.MeshStandardMaterial({ vertexColors: true, metalness: refl ? 1 : 0.35, roughness: 0.2 }), lampU);

  const group = new T.Group(); group.name = 'veh-' + s.id;
  const near = new T.Group(); group.add(near);
  const mesh = (geo, m, cast, parent = near) => { if (!geo) return null; const x = new T.Mesh(geo, m); x.castShadow = cast; x.receiveShadow = true; parent.add(x); return x; };
  mesh(g.paint, paint, true); mesh(g.trim, trim, true); mesh(g.glass, glass, false); mesh(g.lamp, lampMat, false);

  // wheel nodes + one InstancedMesh that follows them
  const wheels = [], flips = [];
  for (const fz of [-1, 1]) for (const sx of s.twoWheel ? [0] : [-1, 1]) {
    const node = new T.Object3D(); node.rotation.order = 'YXZ'; node.position.set(sx * s.track / 2, s.wheelRadius, fz * s.wheelBase / 2); near.add(node);
    wheels.push({ node, steer: fz < 0, front: fz < 0, left: sx < 0 }); flips.push(new T.Matrix4().makeRotationY(sx < 0 ? Math.PI : 0));
  }
  const inst = new T.InstancedMesh(g.wheel, trim, wheels.length); inst.castShadow = true; inst.receiveShadow = true;
  const tmp = new T.Matrix4();
  const sync = () => { wheels.forEach((w, i) => { w.node.updateMatrix(); inst.setMatrixAt(i, tmp.multiplyMatrices(w.node.matrix, flips[i])); }); inst.instanceMatrix.needsUpdate = true; };
  sync(); inst.computeBoundingSphere(); inst.boundingSphere.radius += 0.2;
  inst.updateMatrixWorld = function (force) { sync(); T.InstancedMesh.prototype.updateMatrixWorld.call(this, force); };
  near.add(inst);

  const info = g.swInfo, holder = new T.Object3D(); holder.position.set(...info.pos); holder.rotation.x = info.tilt; near.add(holder);
  let steeringWheel;
  if (info.bar) { // handlebars turn 1:1 with the front wheel but are driven with the same ratio as a car wheel
    const bar = mesh(g.bar, lampMat, true, holder), handle = steeringWheel = new T.Object3D();
    bar.updateMatrixWorld = function (force) { bar.rotation.z = handle.rotation.z / 5; T.Mesh.prototype.updateMatrixWorld.call(this, force); };
  } else steeringWheel = mesh(g.sw, trim, false, holder);
  steeringWheel.userData.ratio = 5;

  if (s.id === 'fedtruck' && FED_LIVERY && typeof document !== 'undefined') fedDecals(near, s, ctx);

  // roof light bar: the two halves double-flash in turn
  let beacon = null;
  if (o.beacon) {
    let on = false; const lm = near.children.find(x => x.material === lampMat);
    lm.onBeforeRender = () => {
      const p = performance.now() / 1000 % 0.9, flash = q => on && q >= 0 && q < 0.45 && q % 0.2 < 0.11 ? 3.2 : 0;
      lampU.bar.value.set(flash(p), flash(p - 0.45));
    };
    beacon = v => { if (v !== undefined) on = !!v; else on = !on; if (!on) lampU.bar.value.set(0, 0); return on; };
  }

  let far = null;
  return {
    group, wheels, steeringWheel, tris: g.tris, beacon,
    setBrake(b) { lampU.brake.value = b ? 1 : 0; },
    setLights(b) { lampU.lights.value = b ? 1 : 0; },
    setLOD(l) {
      const isFar = l === 'far';
      if (isFar && !far) { far = new T.Mesh(buildFar(s, color), trim); far.castShadow = false; far.receiveShadow = true; group.add(far); }
      near.visible = !isFar; if (far) far.visible = isFar;
    },
  };
}
