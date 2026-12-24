// A4 vegetation (round 8): lidar-crown trees (ctx.canopy) + OSM plantings, species from the City of Ottawa tree
// inventory (ctx.cityTrees), branching trunks with leaf-cluster cards (atlas drawn by tools/leaf_atlas.py),
// near cards -> mid cards -> baked cross-billboard impostors with dithered cross-fade, wind, grass tufts, litter.
// Trunks are kept out of buildings, road/path ribbons (nudged <= 2.5 m), water, pitches.

export const claims = [];

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function inRing(x, z, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
}

const segD = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  let t = l2 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
};

// point-in-rings test with the edges bucketed by z, so huge polygons (the river) stay cheap
function slabTest(rings, z0, z1) {
  const H = 24, n = Math.max(1, Math.ceil((z1 - z0) / H)), bins = Array.from({ length: n }, () => []);
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    const a = Math.max(0, Math.floor((Math.min(zi, zj) - z0) / H)), b = Math.min(n - 1, Math.floor((Math.max(zi, zj) - z0) / H));
    for (let k = a; k <= b; k++) bins[k].push(xi, zi, xj, zj);
  }
  return (x, z) => {
    const e = bins[Math.floor((z - z0) / H)];
    let c = false;
    if (e) for (let i = 0; i < e.length; i += 4) if ((e[i + 1] > z) !== (e[i + 3] > z) && x < (e[i + 2] - e[i]) * (z - e[i + 1]) / (e[i + 3] - e[i + 1]) + e[i]) c = !c;
    return c;
  };
}

// uniform cell grid: objects registered by bbox, queried by point + radius
const CELL = 16;
const ck = (i, j) => i * 100003 + j;
function makeGrid() {
  const m = new Map();
  return {
    add(x0, z0, x1, z1, o) {
      for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
        for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
          const k = ck(i, j); let a = m.get(k); if (!a) m.set(k, a = []); a.push(o);
        }
    },
    each(x, z, d, cb) {
      for (let i = Math.floor((x - d) / CELL); i <= Math.floor((x + d) / CELL); i++)
        for (let j = Math.floor((z - d) / CELL); j <= Math.floor((z + d) / CELL); j++) {
          const a = m.get(ck(i, j)); if (a) for (const o of a) if (cb(o)) return true;
        }
      return false;
    },
  };
}

// ---- atlas layout: 4x4 cells (tools/leaf_atlas.py); v = 0 is the TOP of a cell -----------------------
const C_MAPLE = 0, C_OAK = 1, C_OVATE = 2, C_LOCUST = 3, C_BIRCH = 4, C_PINE = 5, C_SPRUCE = 6, C_CEDAR = 7,
  C_BARK = 8, C_BARKB = 9, C_GRASS = 10, C_LITTER = 11, C_LEAF = 12;
const uvAt = (cell, s, t) => {
  const inset = cell === C_BARK || cell === C_BARKB ? 0.04 : 0.006;
  return [((cell % 4) + inset + s * (1 - 2 * inset)) / 4, (Math.floor(cell / 4) + inset + t * (1 - 2 * inset)) / 4];
};

// Mip chain that keeps the alpha-test coverage of every atlas cell (plain mipmaps make leaves thin out and vanish).
function mipTexture(THREE, data, W, H, cw, ch, aniso) {
  const cols = W / cw, rows = H / ch, cov = [];
  const hist = new Uint32Array(256);
  const histCell = (d, w, x0, y0, x1, y1) => {
    hist.fill(0);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) hist[d[(y * w + x) * 4 + 3]]++;
  };
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    histCell(data, W, c * cw, r * ch, (c + 1) * cw, (r + 1) * ch);
    let n = 0; for (let a = 128; a < 256; a++) n += hist[a];
    cov.push(n / (cw * ch));
  }
  const mips = [{ data, width: W, height: H }];
  let src = data, w = W, h = H;
  for (let level = 1; w > 1 || h > 1; level++) {
    const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1), d = new Uint8Array(nw * nh * 4);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      const x0 = Math.min(w - 1, x * 2), x1 = Math.min(w - 1, x * 2 + 1), y0 = Math.min(h - 1, y * 2), y1 = Math.min(h - 1, y * 2 + 1);
      const a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, e = (y1 * w + x1) * 4, o = (y * nw + x) * 4;
      for (let k = 0; k < 4; k++) d[o + k] = (src[a + k] + src[b + k] + src[c + k] + src[e + k] + 2) >> 2;
    }
    const out = d.slice(), tw = cw >> level, th = ch >> level;
    if (tw >= 4 && th >= 4) {
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const want = cov[r * cols + c] * tw * th;
        if (want <= 0 || want >= tw * th) continue;
        histCell(d, nw, c * tw, r * th, (c + 1) * tw, (r + 1) * th);
        let acc = 0, t = 255; while (t > 1 && acc + hist[t] < want) acc += hist[t--];
        const s = 128 / t;
        for (let y = r * th; y < (r + 1) * th; y++) for (let x = c * tw; x < (c + 1) * tw; x++) {
          const i = (y * nw + x) * 4 + 3; out[i] = Math.min(255, d[i] * s + 0.5);
        }
      }
    }
    mips.push({ data: out, width: nw, height: nh });
    src = d; w = nw; h = nh;
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  tex.mipmaps = mips; tex.generateMipmaps = false;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = aniso; tex.needsUpdate = true;
  return tex;
}

async function loadAtlas(THREE, aniso) {
  const loader = new THREE.ImageLoader();
  const [c, a] = await Promise.all([loader.loadAsync('assets/tex/leaf_color.jpg'), loader.loadAsync('assets/tex/leaf_alpha.png')]);
  const cv = document.createElement('canvas'); cv.width = c.width; cv.height = c.height;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(c, 0, 0); const col = g.getImageData(0, 0, cv.width, cv.height).data;
  g.drawImage(a, 0, 0); const al = g.getImageData(0, 0, cv.width, cv.height).data;
  const out = new Uint8Array(col.length);
  for (let i = 0; i < out.length; i += 4) { out[i] = col[i]; out[i + 1] = col[i + 1]; out[i + 2] = col[i + 2]; out[i + 3] = al[i]; }
  return mipTexture(THREE, out, cv.width, cv.height, cv.width / 4, cv.height / 4, aniso);
}

// ---- archetypes ----------------------------------------------------------------------------------
// Design space: x,z in crown radii, y in the same unit, tree height = A (so a tree with h/r == A is undistorted).
const ARCH = ['maple', 'oak', 'linden', 'locust', 'elm', 'birch', 'pine', 'spruce', 'cedar'];
const ASPECT = { maple: 2.6, oak: 2.3, linden: 2.7, locust: 2.4, elm: 2.6, birch: 3.1, pine: 3.3, spruce: 3.6, cedar: 4.0 };
const MID_OF = { maple: 'maple', oak: 'maple', linden: 'maple', elm: 'maple', locust: 'locust', birch: 'birch', pine: 'pine', spruce: 'spruce', cedar: 'cedar' };
const BROAD = {
  //        crown centre / half height (x H), clumps, cards per clump, card size, trunk top (x H)
  maple:  { cy: .63, ry: .36, clumps: 15, per: 7, size: .60, fork: .28, cell: C_MAPLE, taper: .15 },
  oak:    { cy: .62, ry: .36, clumps: 13, per: 8, size: .60, fork: .26, cell: C_OAK, taper: 0 },
  linden: { cy: .60, ry: .39, clumps: 15, per: 7, size: .55, fork: .24, cell: C_OVATE, taper: .45 },
  locust: { cy: .67, ry: .32, clumps: 12, per: 6, size: .66, fork: .34, cell: C_LOCUST, taper: -.1 },
  elm:    { cy: .69, ry: .30, clumps: 14, per: 7, size: .57, fork: .30, cell: C_OVATE, taper: -.35 },
  birch:  { cy: .63, ry: .35, clumps: 13, per: 6, size: .60, fork: .45, cell: C_BIRCH, taper: .3 },
};

function makeGeo(THREE, name, mid, low = false) {
  const A = ASPECT[name], rr = rng(1000 + ARCH.indexOf(name) * 37);
  const pos = [], nor = [], uv = [], leaf = [], seed = [], ao = [], idx = [];
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const vert = (p, n, t, isLeaf, sd, o) => {
    pos.push(p.x, p.y / A, p.z); nor.push(n.x, n.y * A, n.z); uv.push(t[0], t[1]); leaf.push(isLeaf); seed.push(sd); ao.push(o);
    return pos.length / 3 - 1;
  };
  // tapered branch segment
  const tube = (p0, p1, r0, r1, sides, cell = C_BARK, shade = 0.9) => {
    const d = p1.clone().sub(p0).normalize();
    const u = Math.abs(d.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0);
    u.cross(d).normalize(); const w = d.clone().cross(u);
    const base = pos.length / 3;
    for (let i = 0; i <= sides; i++) {
      const a = i / sides * Math.PI * 2, n = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a));
      vert(p0.clone().addScaledVector(n, r0), n, uvAt(cell, i / sides, 1), 0, 0, shade);
      vert(p1.clone().addScaledVector(n, r1), n, uvAt(cell, i / sides, 0), 0, 0, shade);
    }
    for (let i = 0; i < sides; i++) { const k = base + i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  };
  // leaf card: centre c, half axes U (width) and W (towards the top of the texture)
  const card = (c, U, W, cell, centre, ry, o, sd) => {
    const base = pos.length / 3;
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = c.clone().addScaledVector(U, s).addScaledVector(W, t);
      // normal bent outward from the crown centre (ellipsoid), tipped up
      const n = V((p.x - centre.x), (p.y - centre.y) / (ry * ry), (p.z - centre.z)).normalize();
      n.y += 0.35; n.normalize();
      vert(p, n, uvAt(cell, (s + 1) / 2, (1 - t) / 2), 1, sd, o);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const rv = (a = 1) => (rr() - 0.5) * 2 * a;
  // card facing roughly outward along `out`, randomly rolled
  const facing = (out, size) => {
    const n = out.clone().normalize().add(V(rv(.8), rv(.6) + .25, rv(.8))).normalize();
    const U = Math.abs(n.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0).cross(n).normalize();
    const W = n.clone().cross(U);
    const a = rv(Math.PI), c = Math.cos(a), s = Math.sin(a);
    return [U.clone().multiplyScalar(c).addScaledVector(W, s).multiplyScalar(size), W.clone().multiplyScalar(c).addScaledVector(U, -s).multiplyScalar(size)];
  };
  const barkCell = name === 'birch' ? C_BARKB : C_BARK;
  const trunkR = 0.019 * A * 1.15;

  if (BROAD[name]) {
    const B = BROAD[name], cy = B.cy * A, ry = B.ry * A, centre = V(0, cy, 0);
    const width = y => { const q = (y - cy) / ry; return 1 - B.taper * q; };
    const clumps = [];
    for (let i = 0; i < B.clumps; i++) {
      // spread over the ellipsoid: golden-angle directions, mostly near the shell
      const t = 1 - 2 * (i + 0.5) / B.clumps, a = i * 2.39996 + rv(.3), h = Math.sqrt(1 - t * t);
      const q = i < 3 ? 0.3 : 0.68 + rr() * 0.14;
      const y = cy + t * ry * q, w = Math.max(0.3, width(y));
      clumps.push(V(Math.cos(a) * h * q * w, y, Math.sin(a) * h * q * w));
    }
    // trunk, leader and limbs
    const lean = name === 'birch' ? .14 : .03;
    const fork = V(rv(lean), B.fork * A, rv(lean)), top = V(rv(.1), cy + ry * 0.45, rv(.1));
    const sides = mid ? 4 : 7;
    tube(V(0, -0.05, 0), V(fork.x * .1, A * .04, fork.z * .1), trunkR * 1.5, trunkR * 1.02, sides, barkCell, .92);
    tube(V(fork.x * .1, A * .04, fork.z * .1), fork, trunkR * 1.02, trunkR * .8, sides, barkCell);
    tube(fork, top, trunkR * .78, trunkR * .2, mid ? 3 : 5, barkCell, .75);
    if (!mid) {
      clumps.forEach((c, i) => {
        if (i > 10) return;
        const k = Math.max(0, Math.min(1, (c.y - fork.y) / (top.y - fork.y) - .35));
        const from = fork.clone().lerp(top, k * .8);
        const m = from.clone().lerp(c, .5); m.y += name === 'elm' ? .25 : .1;
        tube(from, m, trunkR * .42, trunkR * .25, 4, barkCell, .7);
        tube(m, c, trunkR * .25, trunkR * .07, 3, barkCell, .65);
      });
      if (name === 'birch') {   // second stem
        const s2 = V(.3, cy, .18);
        tube(V(.04, 0, .03), V(.2, A * .3, .1), trunkR * .7, trunkR * .5, 5, barkCell);
        tube(V(.2, A * .3, .1), s2, trunkR * .5, trunkR * .12, 4, barkCell);
      }
    }
    const per = mid ? 2 : low ? 3 : B.per, size = B.size * (mid ? 1.5 : low ? 1.4 : 1);
    for (const c of clumps) for (let k = 0; k < per; k++) {
      const p = c.clone().add(V(rv(.3), rv(.24), rv(.3)));
      const out = p.clone().sub(centre); out.y /= ry;
      const [U, W] = facing(out, size * (0.8 + rr() * 0.35) * 0.62);
      const depth = Math.min(1, Math.hypot(p.x, (p.y - cy) / ry, p.z));
      const o = (0.5 + 0.5 * depth) * (0.82 + 0.18 * Math.max(0, Math.min(1, (p.y - cy) / ry + 0.6)));
      card(p, U, W, B.cell, centre, ry, o, rr());
    }
  } else if (name === 'pine' || name === 'spruce') {
    const pine = name === 'pine', centre = V(0, A * .5, 0), ry = A * .5;
    tube(V(0, -0.05, 0), V(0, A * .5, 0), trunkR * (pine ? 1.15 : 1), trunkR * .6, mid ? 4 : 7, C_BARK, .75);
    tube(V(0, A * .5, 0), V(0, A * .97, 0), trunkR * .6, trunkR * .08, mid ? 3 : 5, C_BARK, .65);
    const tiers = pine ? (mid ? 5 : 9) : (mid ? 6 : 12);
    const y0 = (pine ? .36 : .17) * A, y1 = .93 * A;
    for (let i = 0; i < tiers; i++) {
      const f = i / (tiers - 1), y = y0 + (y1 - y0) * f;
      const R = pine ? (1.15 - .78 * f) * (.75 + rr() * .45) : (1.08 - .9 * f);
      const nB = pine ? (mid ? 3 : 4) : (mid ? 4 : 6), a0 = i * 2.1 + rv(.4);
      for (let k = 0; k < nB; k++) {
        const a = a0 + k / nB * Math.PI * 2 + rv(.35), dir = V(Math.cos(a), 0, Math.sin(a)), side = V(-dir.z, 0, dir.x);
        const len = R * (pine ? .65 + rr() * .55 : .85 + rr() * .3);
        const o = .62 + .38 * f + rv(.08);
        if (pine) {
          // long, slightly upswept limb with flat needle pads toward the end
          const from = V(0, y + rv(.1), 0), end = from.clone().addScaledVector(dir, len * .95); end.y += .12 + rv(.12);
          if (!mid) tube(from, end, trunkR * .22, trunkR * .05, 3, C_BARK, .55);
          const pads = mid ? [[.68, 1.45]] : [[.45, .8], [.85, 1]];
          for (const [t, s] of pads) {
            const c = from.clone().lerp(end, t); c.y += .05;
            const w = Math.max(.24, len * .42) * s;
            card(c, side.clone().multiplyScalar(w), dir.clone().multiplyScalar(w * .9).add(V(0, w * (.25 + rv(.15)), 0)), C_PINE, centre, ry, o, rr());
            if (!mid) card(c, dir.clone().multiplyScalar(w * .95), V(rv(.04), w * .62, rv(.04)), C_PINE, centre, ry, o * .9, rr());
          }
        } else {
          // drooping bough: texture top (v=0) is the trunk end
          const rootP = V(0, y + .28, 0), tip = V(dir.x * len, y - len * .42 + rv(.1), dir.z * len);
          const c = rootP.clone().add(tip).multiplyScalar(.5), W = rootP.clone().sub(tip).multiplyScalar(.56);
          card(c, side.clone().multiplyScalar(Math.max(.2, len * (mid ? .66 : .52))), W, C_SPRUCE, centre, ry, o, rr());
        }
      }
    }
    // leader + inner core so the crown is never see-through
    const leader = pine ? [[A * .9, .34, .34, C_PINE]] : [[A * .9, .22, .5, C_SPRUCE]];
    if (!pine) leader.push([A * .5, .55, A * .34, C_SPRUCE], [A * .72, .34, A * .24, C_SPRUCE]);
    for (const [y, w, h, cell] of leader) for (let k = 0; k < 2; k++) {
      const a = k * Math.PI / 2 + y;
      card(V(0, y, 0), V(Math.cos(a) * w, 0, Math.sin(a) * w), V(0, h, 0), cell, centre, ry, y < A * .8 ? .55 : .95, rr() * .5 + .5);
    }
  } else {   // cedar: dense column of flat sprays down to the ground
    const centre = V(0, A * .48, 0), ry = A * .5;
    tube(V(0, -0.05, 0), V(0, A * .4, 0), trunkR, trunkR * .5, mid ? 3 : 6, C_BARK, .6);
    const rows = mid ? 6 : 11, per = mid ? 3 : 6, size = mid ? .72 : .48;
    for (let i = 0; i < rows; i++) {
      const f = (i + .4) / rows, y = A * (.04 + .92 * f);
      const R = .72 * Math.min(1, .55 + f * 2) * Math.min(1, (1.04 - f) * 2.1);
      for (let k = 0; k < per; k++) {
        const a = k / per * Math.PI * 2 + i * 1.9 + rv(.3), dir = V(Math.cos(a), 0, Math.sin(a));
        const c = V(dir.x * R, y + rv(.12), dir.z * R), s = size * Math.min(1, .5 + R);
        card(c, V(-dir.z, 0, dir.x).multiplyScalar(s), V(dir.x * .2, s * 1.35, dir.z * .2), C_CEDAR, centre, ry, .7 + .3 * f + rv(.1), rr());
      }
    }
    for (let k = 0; k < 2; k++) {
      const a = k * Math.PI / 2 + .4;
      card(V(0, A * .5, 0), V(Math.cos(a) * .62, 0, Math.sin(a) * .62), V(0, A * .48, 0), C_CEDAR, centre, ry, .55, .9);
    }
  }
  const g = new THREE.BufferGeometry();
  const attr = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
  let base = 1; for (let i = 0; i < leaf.length; i++) if (leaf[i]) base = Math.min(base, pos[i * 3 + 1]);
  attr('aBase', new Array(leaf.length).fill(Math.max(0.02, base)), 1);
  attr('position', pos, 3); attr('normal', nor, 3); attr('uv', uv, 2); attr('aLeaf', leaf, 1); attr('aSeed', seed, 1); attr('aAO', ao, 1);
  g.setIndex(idx);
  return g;
}

// ---- shaders: per-instance tint, wind, dithered LOD cross-fade, unflipped crown normals -----------
const VERT_HEAD = `
attribute float aLeaf; attribute float aSeed; attribute float aAO; attribute float aBase; attribute vec4 aTint;
uniform float uTime; uniform vec3 uEye; uniform vec4 uBand;
varying vec3 vTint; varying vec2 vFade; varying float vLeaf; varying float vTile;`;
const VERT_BODY = `
{
  vec3 ip = instanceMatrix[3].xyz;
  float sx = length(instanceMatrix[0].xyz), sy = length(instanceMatrix[1].xyz);
  float d = distance(ip.xz, uEye.xz);
  vFade = vec2(smoothstep(uBand.x - uBand.y, uBand.x + uBand.y, d), smoothstep(uBand.z - uBand.w, uBand.z + uBand.w, d));
  vec3 leafCol = aTint.rgb * 1.45 * vec3(0.88 + 0.26 * aSeed, 0.9 + 0.22 * fract(aSeed * 7.31), 0.95);
  vTint = mix(vec3(1.0), leafCol, aLeaf) * aAO;
  vLeaf = aLeaf;
  float ph = ip.x * 0.37 + ip.z * 0.23;
  float gust = (sin(uTime * 1.1 + ph) + 0.5 * sin(uTime * 2.3 + ph * 1.7)) * 0.006 * sy * position.y * position.y;
  float fl = aLeaf * sin(uTime * 4.3 + aSeed * 40.0 + position.x * 7.0) * 0.035;
  vec3 wv = vec3(gust + fl, 0.0, gust * 0.6 + fl);
  transformed.x += dot(instanceMatrix[0].xyz, wv) / (sx * sx);
  transformed.z += dot(instanceMatrix[2].xyz, wv) / (sx * sx);
  transformed.y += fl * 0.4 / sy;
  // aTint.a = lift percent + bare fraction. Lift: squeeze everything above the natural crown base upward.
  float lift = floor(aTint.a) * 0.01, bare = fract(aTint.a);
  if (lift > aBase) transformed.y = transformed.y < aBase ? transformed.y * lift / aBase : lift + (transformed.y - aBase) * (1.0 - lift) / (1.0 - aBase);
  // big crowns have big cards: repeat the cluster 2x2 on them so leaves stay leaf-sized
  vTile = aLeaf > 0.5 && sx > 4.2 ? 2.0 : 1.0;
  // half-bare trees drop cards; fully faded instances are collapsed (no fragments)
  if ((aLeaf > 0.5 && aSeed < bare) || vFade.x <= 0.0 || vFade.y >= 1.0) transformed *= 0.0;
}`;
const FRAG_HEAD = 'varying vec3 vTint; varying vec2 vFade; varying float vLeaf; varying float vTile;';
const FRAG_DITHER = `
{ float dn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (dn >= vFade.x || dn < vFade.y) discard; }`;
// leaf cards seen edge-on would show as streaks: dissolve them
const FRAG_EDGE = `
if (vLeaf > 0.5) { vec3 fn = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
  float facing = abs(dot(fn, normalize(vViewPosition)));
  // ... and foliage right in front of the lens (walking or driving under a low bough)
  if (fract(dot(gl_FragCoord.xy, vec2(0.7548777, 0.5698403))) > smoothstep(0.04, 0.24, facing) * smoothstep(1.5, 2.8, length(vViewPosition))) discard; }`;
// vFade.x = how much of the fragment the LOD has faded IN (1 = fully), vFade.y = how much it has faded OUT.

const MAP_TILED = `
{ vec2 g = vMapUv * 4.0, cell = floor(g);
  vec2 uvT = (cell + fract((g - cell) * vTile)) * 0.25;
  diffuseColor *= textureGrad(map, vTile > 1.5 ? uvT : vMapUv, dFdx(vMapUv) * vTile, dFdy(vMapUv) * vTile); }`;

function hook(material, U, band, tag) {
  material.onBeforeCompile = sh => {
    sh.uniforms.uTime = U.time; sh.uniforms.uEye = U.eye; sh.uniforms.uBand = band;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>' + VERT_HEAD)
      .replace('#include <begin_vertex>', '#include <begin_vertex>' + VERT_BODY);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
      .replace('#include <map_fragment>', FRAG_DITHER + '\n' + (tag === 'card' ? MAP_TILED : '#include <map_fragment>') + (tag === 'depth' ? '' : '\ndiffuseColor.rgb *= vTint;') + (tag === 'card' ? FRAG_EDGE : ''))
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (0.08 + 0.17 * vLeaf);');
  };
  material.customProgramCacheKey = () => 'tree-' + tag;
  return material;
}

// start the atlas download early: it then overlaps the other modules' builds
let atlasJob = null;
export function prepare(ctx) { atlasJob = loadAtlas(ctx.THREE, (ctx.quality || {}).aniso || 4); atlasJob.catch(() => {}); }

export async function build(ctx) {
  const { THREE, scene, data, colliders, renderer } = ctx;
  const hAt = ctx.terrain.heightAt;
  const t0 = performance.now(), ms = {}, mark = k => { ms[k] = Math.round(performance.now() - t0); };
  const rand = rng(20261210);
  const Q = ctx.quality || { level: 'medium', treeNear: 45, treeMid: 150, grass: 0.5, grassR: 28, aniso: 4 };
  const hex = h => new THREE.Color(h);
  const pick = a => a[(rand() * a.length) | 0];

  // ---- obstacle indexes ----------------------------------------------------
  const bGrid = makeGrid();
  for (const b of data.buildings) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of b.outer) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    bGrid.add(x0, z0, x1, z1, { r: b.outer, x0, x1, z0, z1 });
  }
  // distance from a point to the nearest building (0 = inside), capped at maxD
  const distBuilding = (x, z, maxD) => {
    let best = maxD;
    bGrid.each(x, z, maxD, f => {
      if (x < f.x0 - best || x > f.x1 + best || z < f.z0 - best || z > f.z1 + best) return false;
      if (inRing(x, z, f.r)) { best = 0; return true; }
      const r = f.r;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const d = segD(x, z, r[j][0], r[j][1], r[i][0], r[i][1]); if (d < best) best = d; }
      return false;
    });
    return best;
  };
  // extent of everything that can be planted: polygons and ribbons outside it are ignored
  const EX = [1e9, 1e9, -1e9, -1e9];
  for (const [x, z] of [...((ctx.canopy && ctx.canopy.trees) || []), ...(data.trees || []), ...(data.treeRows || []).flatMap(r => r.pts || r)]) {
    if (x < EX[0]) EX[0] = x; if (z < EX[1]) EX[1] = z; if (x > EX[2]) EX[2] = x; if (z > EX[3]) EX[3] = z;
  }
  EX[0] -= 40; EX[1] -= 40; EX[2] += 40; EX[3] += 40;
  const aGrid = makeGrid();   // water + pitch/pool polygons
  for (const a of data.areas || []) {
    const kind = a.kind === 'water' ? 'water' : (a.kind === 'pitch' || a.kind === 'pool') ? 'pitch' : null;
    if (!kind || !a.outer) continue;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of a.outer) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    x0 = Math.max(x0, EX[0]); z0 = Math.max(z0, EX[1]); x1 = Math.min(x1, EX[2]); z1 = Math.min(z1, EX[3]);
    if (x0 > x1 || z0 > z1) continue;
    aGrid.add(x0, z0, x1, z1, { kind, x0, x1, z0, z1, has: slabTest([a.outer, ...(a.holes || [])], z0, z1) });
  }
  const areaHit = (x, z) => {   // 'water' | 'pitch' | null
    let hit = null;
    aGrid.each(x, z, 0, o => {
      if (x < o.x0 || x > o.x1 || z < o.z0 || z > o.z1 || !o.has(x, z)) return false;
      hit = o.kind; return true;
    });
    return hit;
  };
  const VEHICLE = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service|living_street)(_link)?$/;
  const sGrid = makeGrid();   // road / path / rail ribbons (ground level only)
  const addLine = (line, half, water) => {
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i], [bx, bz] = line[i + 1];
      if (Math.max(ax, bx) < EX[0] || Math.min(ax, bx) > EX[2] || Math.max(az, bz) < EX[1] || Math.min(az, bz) > EX[3]) continue;
      sGrid.add(Math.min(ax, bx) - half, Math.min(az, bz) - half, Math.max(ax, bx) + half, Math.max(az, bz) + half, { ax, az, bx, bz, h: half, water });
    }
  };
  for (const r of data.roads || []) {
    if (r.bridge || r.tunnel || r.campusTunnel || r.covered || r.kind === 'corridor') continue;
    if ((r.layer || 0) !== 0) continue;
    if (r.kind.startsWith('waterway_')) addLine(r.pts, Math.max(r.width || 4, 4) / 2, true);
    else addLine(r.pts, (r.width || 3) / 2 + (VEHICLE.test(r.kind) ? 0.6 : 0.3), false);
  }
  for (const r of data.rail || []) if (!r.bridge && !r.tunnel && !(r.layer < 0)) addLine(r.pts, 2.6, false);
  const ribbon = (x, z) => {   // closest ribbon the point lies inside: {g, d} or null
    let best = null;
    sGrid.each(x, z, 0, g => {
      const d = segD(x, z, g.ax, g.az, g.bx, g.bz);
      if (d < g.h && (!best || d - g.h < best.d - best.g.h)) best = { g, d };
      return false;
    });
    return best;
  };

  // ---- candidates: lidar crowns + OSM trees without a crown within 3 m ------
  const stats = { lidar: 0, osm: 0, osmSkippedLidar: 0, drawn: 0, nudged: 0, dropped: { building: 0, water: 0, pitch: 0, ribbon: 0 } };
  const cand = [];   // {x,z,h,r,osm}
  const lGrid = makeGrid();
  const lid = (ctx.canopy && ctx.canopy.trees) || [];
  for (const t of lid) { const o = { x: t[0], z: t[1], h: t[2], r: t[3] }; cand.push(o); lGrid.add(o.x, o.z, o.x, o.z, o); }
  stats.lidar = lid.length;
  const lidarNear = (x, z) => lGrid.each(x, z, 3, o => Math.hypot(o.x - x, o.z - z) < 3);
  const addOsm = (x, z) => {
    if (lidarNear(x, z)) { stats.osmSkippedLidar++; return; }
    const h = 8 + rand() * 5; cand.push({ x, z, h, r: h * (0.3 + rand() * 0.06), osm: true }); stats.osm++;
  };
  for (const [x, z] of data.trees || []) addOsm(x, z);
  for (const row of data.treeRows || []) {
    const line = row.pts || row;
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i], [bx, bz] = line[i + 1];
      const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 8));
      for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; addOsm(ax + (bx - ax) * t, az + (bz - az) * t); }
    }
  }

  // ---- species: City of Ottawa inventory within 6 m, else a weighted Ottawa mix -------------------
  // class: [archetype, fall colours (sRGB), green holdout colour]
  const CLS = {
    sugar:  ['maple', ['#e88f1f', '#e76c1c', '#d84a1d', '#eda522', '#c8341f'], '#6f8c30'],
    redm:   ['maple', ['#d04430', '#c2373a', '#de5a2a', '#b83a34', '#e27028'], '#667f30'],
    silver: ['maple', ['#c8c048', '#a8b23e', '#d6bf4a'], '#7f9a48'],
    norway: ['maple', ['#dcc02c', '#e8c62e', '#a8a630', '#a8423c'], '#5e7e2a'],
    redoak: ['oak', ['#b45634', '#a8572c', '#c46c2c', '#9a6434'], '#6a8434'],
    buroak: ['oak', ['#bc8c34', '#a48c3a', '#ae7c32'], '#748a36'],
    linden: ['linden', ['#cdbc36', '#dfc032', '#a2a836'], '#6e8c30'],
    locust: ['locust', ['#e6bb2a', '#f0c838', '#ccb230'], '#8c9e34'],
    elm:    ['elm', ['#d2ae2e', '#b3a432', '#d8a628'], '#6e8632'],
    ash:    ['elm', ['#d8b42c', '#8e4058', '#b6842c'], '#6a7e32'],
    birch:  ['birch', ['#f2c824', '#eabb1e', '#f4d23c'], '#80a036'],
    gold:   ['linden', ['#f2c81e', '#eab91a'], '#90a832'],
    small:  ['linden', ['#c86420', '#a43a28', '#caa22c'], '#5e7e32'],
    other:  ['elm', ['#c9a52e', '#b9762a', '#a0962e'], '#667e30'],
    pine:   ['pine', ['#6e946c', '#628664', '#789a6e'], '#6e946c'],
    spruce: ['spruce', ['#65906c', '#5c8668', '#6e9672'], '#65906c'],
    blue:   ['spruce', ['#6e908c', '#5f8480'], '#6e908c'],
    larch:  ['spruce', ['#c9a232', '#d4ae38'], '#8a9a3c'],
    cedar:  ['cedar', ['#64803a', '#6e8a42', '#597438'], '#64803a'],
  };
  const classOf = name => {
    const has = (...k) => k.some(s => name.includes(s));
    if (has('Lilac', 'Crabapple', 'Serviceberry', 'Cherry', 'Mountain Ash', 'Apple', 'Pear', 'Hawthorn', 'Redbud', 'Nannyberry', 'Magnolia', 'Sumac')) return 'small';
    if (has('Maple Sugar', 'Maple Black')) return 'sugar';
    if (has('Maple Red', 'Maple Freeman', 'Maple Amur')) return 'redm';
    if (has('Maple Silver', 'Maple Manitoba')) return 'silver';
    if (has('Maple Norway', 'Maple Hedge')) return 'norway';
    if (has('Maple')) return 'sugar';
    if (has('Oak Red', 'Oak Pin')) return 'redoak';
    if (has('Oak')) return 'buroak';
    if (has('Linden', 'Basswood')) return 'linden';
    if (has('Locust', 'Coffeetree')) return 'locust';
    if (has('Elm')) return 'elm';
    if (has('Ash ')) return 'ash';
    if (has('Birch', 'Aspen', 'Cottonwood')) return 'birch';
    if (has('Ginkgo', 'Katsura')) return 'gold';
    if (has('Larch')) return 'larch';
    if (has('Pine')) return 'pine';
    if (has('Blue')) return 'blue';
    if (has('Spruce', 'Fir', 'Hemlock')) return 'spruce';
    if (has('Cedar', 'Juniper', 'Yew', 'Cypress')) return 'cedar';
    return 'other';
  };
  const CONIF = new Set(['pine', 'spruce', 'blue', 'larch', 'cedar']);
  const mix = [['sugar', 17], ['redm', 13], ['norway', 13], ['silver', 6], ['linden', 12], ['locust', 9], ['redoak', 7], ['buroak', 4], ['elm', 9], ['birch', 5], ['ash', 3], ['other', 2]];
  const mixSum = mix.reduce((a, m) => a + m[1], 0);
  const fromMix = () => { let q = rand() * mixSum; for (const [k, w] of mix) if ((q -= w) <= 0) return k; return 'sugar'; };
  const cGrid = makeGrid();
  const city = ctx.cityTrees;
  if (city) for (const [x, z, s] of city.trees) cGrid.add(x, z, x, z, { x, z, cls: classOf(city.species[s] || '') });
  const cityNear = (x, z) => {
    let best = null, bd = 6;
    cGrid.each(x, z, 6, o => { const d = Math.hypot(o.x - x, o.z - z); if (d < bd) { bd = d; best = o; } return false; });
    return best && best.cls;
  };

  const nearWay = (x, z, reach) => sGrid.each(x, z, reach, g => !g.water && segD(x, z, g.ax, g.az, g.bx, g.bz) < g.h + reach);
  // ---- filter + shape each tree -------------------------------------------------
  const T = [];   // survivors
  const col = new THREE.Color(), hsl = {};
  stats.cityMatched = 0; stats.species = {};
  for (const c of cand) {
    let { x, z } = c; const ox = x, oz = z;
    let h = Math.min(30, Math.max(3.5, c.h)), r = Math.max(0.9, Math.min(c.r, h * 0.7));
    // trunk position: out of ribbons (nudge <= 2.5 m), then clear of water/pitch/buildings
    let ok = true, reason = '';
    for (let it = 0; it < 4; it++) {
      const hit = ribbon(x, z);
      if (!hit) break;
      if (hit.g.water) { ok = false; reason = 'water'; break; }
      const g = hit.g, dx = g.bx - g.ax, dz = g.bz - g.az, l2 = dx * dx + dz * dz || 1;
      let t = ((x - g.ax) * dx + (z - g.az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const cx = g.ax + dx * t, cz = g.az + dz * t;
      let nx = x - cx, nz = z - cz; const d = Math.hypot(nx, nz);
      if (d < 1e-3) { const l = Math.sqrt(l2); nx = -dz / l; nz = dx / l; } else { nx /= d; nz /= d; }
      x = cx + nx * (g.h + 0.15); z = cz + nz * (g.h + 0.15);
      if (Math.hypot(x - ox, z - oz) > 2.5) { ok = false; reason = 'ribbon'; break; }
    }
    if (ok && ribbon(x, z)) { ok = false; reason = 'ribbon'; }
    if (ok) { const a = areaHit(x, z); if (a) { ok = false; reason = a; } }
    let db = 99;
    if (ok) { db = distBuilding(x, z, r + 1); if (db < 0.3) { ok = false; reason = 'building'; } }
    if (ok && (ctx.stationZone || []).some(ring => inRing(x, z, ring))) { ok = false; reason = 'station'; }
    if (!ok) { stats.dropped[reason] = (stats.dropped[reason] || 0) + 1; continue; }
    if (x !== ox || z !== oz) stats.nudged++;
    if (db < r * 0.7) r = Math.max(1, db / 0.7);   // don't let a crown swallow a wall

    let cls = cityNear(ox, oz);
    if (cls) stats.cityMatched++;
    else {
      const asp = h / r, hr = rand();   // lidar shape: tall and narrow = conifer
      const conifShape = c.osm ? hr < 0.22 : ((asp >= 3.3 && h >= 8) || (asp >= 2.7 && h >= 9 && hr < 0.45));
      const k = rand();
      cls = conifShape ? (h < 9 && k < 0.6 ? 'cedar' : k < 0.45 ? 'pine' : k < 0.9 ? 'spruce' : 'cedar') : fromMix();
    }
    const [arch, colours, green] = CLS[cls];
    const conif = CONIF.has(cls);
    if (arch === 'cedar') r = Math.max(0.8, Math.min(r, h * 0.24));
    else if (conif) r = Math.max(1, Math.min(r, h * 0.34));
    else r = Math.min(r, h * 0.55);

    // colour: per tree, some still green, a few half bare
    const u = rand();
    col.set(!conif && u < 0.17 ? green : pick(colours)); col.getHSL(hsl);
    col.setHSL(hsl.h + (rand() - .5) * .025, Math.min(1, hsl.s * (0.9 + rand() * .2)), hsl.l * (0.88 + rand() * .24));
    const v = rand(), bare = conif ? 0 : v < 0.08 ? 0.35 + rand() * 0.3 : v < 0.35 ? rand() * 0.15 : 0;
    const tr = Math.max(0.16, h * 0.019) * (conif ? 0.8 : 1);
    // a path or road under the crown: lift the foliage so it starts about 2.5 m up (cars and buses pass below)
    const lift = nearWay(x, z, r * 1.15 + 0.5) ? Math.min(0.5, 2.5 / h) : 0;
    T.push({ lift, x, y: hAt(x, z) - 0.12, z, h, r, arch: ARCH.indexOf(arch), conif, rot: rand() * Math.PI * 2, jit: 0.92 + rand() * 0.16, rgb: [col.r, col.g, col.b], bare, hex: '#' + col.getHexString() });
    stats.species[cls] = (stats.species[cls] || 0) + 1;
    colliders.addCircle(x, z, Math.min(0.5, tr * 0.8 + 0.05));   // trunk-sized, 2D
  }
  stats.drawn = T.length; window.__treeList = T;
  const n = T.length;

  mark('placed');
  // ---- textures, materials ----------------------------------------------------------------------
  const atlas = await (atlasJob || loadAtlas(THREE, Q.aniso));
  mark('atlas');
  const U = { time: { value: 0 }, eye: { value: new THREE.Vector3() } };
  const nearBand = { value: new THREE.Vector4(-1e4, 1, Q.treeNear, 4) };
  const midBand = { value: new THREE.Vector4(Q.treeNear, 4, Q.treeMid, 10) };
  const farBand = { value: new THREE.Vector4(Q.treeMid, 10, 1e5, 1) };
  const leafMat = (band, tag, map, Cls = THREE.MeshLambertMaterial) =>
    hook(new Cls({ map, alphaTest: 0.5, alphaToCoverage: Q.antialias !== false, side: THREE.DoubleSide }), U, band, tag);
  const depthMat = band => hook(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: atlas, alphaTest: 0.5, side: THREE.DoubleSide }), U, band, 'depth');
  const nearMat = leafMat(nearBand, 'card', atlas), midMat = leafMat(midBand, 'card', atlas);
  const nearDepth = depthMat(nearBand), midDepth = depthMat(midBand);

  // ---- bake cross-billboard impostors (one atlas, albedo only; lit at run time) ------------------
  const nA = ARCH.length, IW = 256, IH = 384, ICOL = 5, IROW = Math.ceil(nA / ICOL);
  const HALF = 1.45, TOP = 1.05;   // impostor extent: x in crown radii, y in tree heights
  const nearGeos = ARCH.map(a => makeGeo(THREE, a, false, Q.level === 'low'));
  const rt = new THREE.WebGLRenderTarget(IW * ICOL, IH * IROW, { samples: 4, colorSpace: THREE.SRGBColorSpace });
  {
    const bakeMat = leafMat({ value: new THREE.Vector4(-1e4, 1, 1e5, 1) }, 'bake', atlas, THREE.MeshBasicMaterial);
    bakeMat.alphaToCoverage = false; bakeMat.fog = false;
    const sc = new THREE.Scene(), cam = new THREE.OrthographicCamera(-HALF, HALF, 1, 0, 0.1, 100);
    cam.position.set(0, 0, 20);
    const prevClear = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha(), prevRT = renderer.getRenderTarget();
    renderer.setClearColor(0x8a7a40, 0);
    rt.scissorTest = false; renderer.setRenderTarget(rt); renderer.clear();
    nearGeos.forEach((geo, i) => {
      const A = ASPECT[ARCH[i]], g = geo.clone();
      g.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array([0.62, 0.62, 0.62, 0]), 4));
      const im = new THREE.InstancedMesh(g, bakeMat, 1);
      im.setMatrixAt(0, new THREE.Matrix4().makeScale(1, A, 1)); im.frustumCulled = false; sc.add(im);
      cam.top = TOP * A; cam.updateProjectionMatrix();
      rt.viewport.set((i % ICOL) * IW, Math.floor(i / ICOL) * IH, IW, IH);
      rt.scissor.copy(rt.viewport); rt.scissorTest = true;
      renderer.setRenderTarget(rt); renderer.render(sc, cam);
      sc.remove(im); g.dispose();
    });
    renderer.setRenderTarget(prevRT); renderer.setClearColor(prevClear, prevA);
    bakeMat.dispose();
  }
  mark('bakeDraw');
  const pix = new Uint8Array(IW * ICOL * IH * IROW * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, IW * ICOL, IH * IROW, pix);
  rt.dispose();
  mark('readback');
  {   // bleed leaf colour into the empty texels (mip borders must not pull in the clear colour)
    const W = IW * ICOL, H = IH * IROW;
    for (let pass = 0; pass < 4; pass++) {
      const solid = new Uint8Array(W * H);
      for (let i = 0; i < W * H; i++) solid[i] = pix[i * 4 + 3] > (pass ? 0 : 40) ? 1 : 0;
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const i = y * W + x; if (solid[i]) continue;
        const j = solid[i - 1] ? i - 1 : solid[i + 1] ? i + 1 : solid[i - W] ? i - W : solid[i + W] ? i + W : -1;
        if (j >= 0) { pix[i * 4] = pix[j * 4]; pix[i * 4 + 1] = pix[j * 4 + 1]; pix[i * 4 + 2] = pix[j * 4 + 2]; pix[i * 4 + 3] = 1; }
      }
    }
  }
  const impTex = mipTexture(THREE, pix, IW * ICOL, IH * IROW, IW, IH, Q.aniso);

  // impostor: two crossed quads, normals fanned outward so they shade like a rounded crown
  const impGeo = () => {
    const p = [], nn = [], uv = [], idx = [];
    const quads = Q.level === 'low' ? 1 : 2;
    for (let k = 0; k < quads; k++) {
      for (const [s, t] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
        const ax = k ? 0 : 1, az = k ? 1 : 0;
        p.push(ax * s * HALF, t * TOP, az * s * HALF);
        nn.push(ax * s * 0.8 + az * 0.25, (t ? 1.3 : 0.1) * 2.6, az * s * 0.8 + ax * 0.25);
        uv.push((s + 1) / 2 / ICOL, t / IROW);
      }
      const b = k * 4; idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const g = new THREE.BufferGeometry(), f = (name, a, sz) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, sz));
    f('position', p, 3); f('normal', nn, 3); f('uv', uv, 2);
    const nv = quads * 4;
    f('aBase', new Array(nv).fill(1), 1); f('aLeaf', new Array(nv).fill(1), 1); f('aSeed', new Array(nv).fill(0.5), 1); f('aAO', new Array(nv).fill(1.05), 1);
    g.setIndex(idx); return g;
  };
  const farMat = leafMat(farBand, 'imp', impTex);
  {   // per-instance atlas cell + tint compensation (bake used 0.62 grey x 1.45)
    const base = farMat.onBeforeCompile;
    farMat.onBeforeCompile = sh => {
      base(sh);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aCell;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv += aCell;')
        .replace('vec3(0.88 + 0.26 * aSeed, 0.9 + 0.22 * fract(aSeed * 7.31), 0.95)', 'vec3(1.1)')
        .replace('aSeed < bare', 'false').replace('sx > 4.2', 'false')
        .replace('float fl = aLeaf *', 'float fl = 0.0 *');
    };
    farMat.customProgramCacheKey = () => 'tree-imp';
  }

  mark('baked');
  // ---- instanced meshes --------------------------------------------------------------------------
  const mkIM = (geo, mat, depth, name, cap, shadow, cell) => {
    const g = geo.clone();
    const tint = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aTint', tint);
    if (cell) g.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2).setUsage(THREE.DynamicDrawUsage));
    const im = new THREE.InstancedMesh(g, mat, cap);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.count = 0; im.visible = false; im.frustumCulled = false; im.name = name;
    im.castShadow = shadow; if (depth) im.customDepthMaterial = depth;
    scene.add(im); return im;
  };
  const perArch = ARCH.map(() => 0);
  for (const o of T) perArch[o.arch]++;
  const midNames = [...new Set(Object.values(MID_OF))];
  const midIndex = ARCH.map(a => midNames.indexOf(MID_OF[a]));
  const LOW = Q.level === 'low';
  const nearIM = ARCH.map((a, i) => mkIM(nearGeos[i], nearMat, nearDepth, 'trees-near-' + a, Math.max(1, Math.min(700, perArch[i])), true));
  const midIM = midNames.map((a, i) => mkIM(makeGeo(THREE, a, true), midMat, midDepth, 'trees-mid-' + a,
    Math.max(1, Math.min(2200, perArch.reduce((s, v, j) => s + (midIndex[j] === i ? v : 0), 0))), !LOW));
  const meshes = [...nearIM, ...midIM];
  const trisOf = meshes.map(im => im.geometry.index.count / 3);

  const writeInstance = (a, b, o) => {
    const sx = o.r * o.jit, c = Math.cos(o.rot) * sx, s = Math.sin(o.rot) * sx;
    a[b] = c; a[b + 2] = -s; a[b + 5] = o.h; a[b + 8] = s; a[b + 10] = c;
    a[b + 12] = o.x; a[b + 13] = o.y; a[b + 14] = o.z; a[b + 15] = 1;
  };
  const tint = (t, q, o, far) => {
    const k = far ? 1 - o.bare * 0.35 : 1;
    t[q] = o.rgb[0] * k; t[q + 1] = o.rgb[1] * k; t[q + 2] = o.rgb[2] * k;
    t[q + 3] = far ? 0 : Math.round(o.lift * 100) + Math.min(0.9, o.bare);
  };

  // ---- far impostors: static, one mesh per 900 m tile, frustum-culled by three.js; the shader hides the near ones
  const FAR_TILE = 900, farTiles = new Map();
  for (const o of T) {
    const k = Math.floor(o.x / FAR_TILE) + ',' + Math.floor(o.z / FAR_TILE);
    let l = farTiles.get(k); if (!l) farTiles.set(k, l = []); l.push(o);
  }
  const farProto = impGeo();
  for (const list of farTiles.values()) {
    const im = mkIM(farProto, farMat, null, 'trees-far', list.length, false, true);
    const a = im.instanceMatrix.array, t = im.geometry.attributes.aTint.array, e = im.geometry.attributes.aCell.array;
    list.forEach((o, i) => {
      writeInstance(a, i * 16, o); tint(t, i * 4, o, true);
      e[i * 2] = (o.arch % ICOL) / ICOL; e[i * 2 + 1] = Math.floor(o.arch / ICOL) / IROW;
    });
    im.count = list.length; im.visible = true; im.frustumCulled = true;
    im.computeBoundingSphere(); im.boundingSphere.radius += 3;
  }

  // ---- near + mid: trees pre-packed per 24 m cell, so an update only copies blocks ----------------
  const TC = 24, cells = new Map();
  for (const o of T) {
    const i = Math.floor(o.x / TC), j = Math.floor(o.z / TC), k = ck(i, j);
    let c = cells.get(k); if (!c) cells.set(k, c = { i, j, list: [], y0: 1e9, y1: -1e9, d: 0 });
    c.list.push(o); c.y0 = Math.min(c.y0, o.y); c.y1 = Math.max(c.y1, o.y + o.h);
  }
  for (const c of cells.values()) {
    const groups = new Map();
    for (const o of c.list) for (const slot of [o.arch, ARCH.length + midIndex[o.arch]]) {
      let g = groups.get(slot); if (!g) groups.set(slot, g = []); g.push(o);
    }
    c.blocks = [...groups].map(([slot, l]) => {
      const m = new Float32Array(l.length * 16), t = new Float32Array(l.length * 4);
      l.forEach((o, i) => { writeInstance(m, i * 16, o); tint(t, i * 4, o, false); });
      return { slot, count: l.length, m, t };
    });
    c.count = c.list.length; delete c.list;
    c.cx = (c.i + 0.5) * TC; c.cz = (c.j + 0.5) * TC; c.cy = (c.y0 + c.y1) / 2;
    c.radius = Math.hypot(TC * 0.71, (c.y1 - c.y0) / 2) + 4;
  }

  const cam = ctx.camera;
  const frustum = new THREE.Frustum(), pm = new THREE.Matrix4(), sph = new THREE.Sphere();
  const lastPos = new THREE.Vector3(1e9, 0, 0), lastDir = new THREE.Vector3(), dir = new THREE.Vector3();
  let lastT = -1;
  const NEAR_CAP = { low: 60, medium: 150, high: 320 }[Q.level] || 150;
  const live = window.__treeStats = { ...stats, tris: 0, calls: 0, lod: [0, 0], far: farTiles.size };
  const vis = [];
  const rebuild = () => {
    const t0 = performance.now();
    cam.updateMatrixWorld();
    pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); frustum.setFromProjectionMatrix(pm);
    const cp = cam.position, M = Q.treeMid, DIAG = TC * 0.71;
    const reach = M + 10 + DIAG + 12, R = Math.ceil(reach / TC), ci = Math.floor(cp.x / TC), cj = Math.floor(cp.z / TC);
    vis.length = 0;
    for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) {
      const c = cells.get(ck(i, j)); if (!c) continue;
      c.d = Math.hypot(c.cx - cp.x, c.cz - cp.z);
      if (c.d > reach) continue;
      if (c.d > 36) {   // generous margin: the view may turn and move before the next update
        sph.center.set(c.cx, c.cy, c.cz); sph.radius = c.radius + 6 + c.d * 0.12;
        if (!frustum.intersectsSphere(sph)) continue;
      }
      vis.push(c);
    }
    vis.sort((a, b) => a.d - b.d);   // front to back: less overdraw
    // in a wood, pull the near ring in so it never holds more than NEAR_CAP trees
    let N = Q.treeNear, seen = 0;
    for (const c of vis) { seen += c.count; if (seen > NEAR_CAP) { N = Math.max(20, Math.min(N, c.d)); break; } }
    nearBand.value.z = N; midBand.value.x = N;
    for (const im of meshes) im.count = 0;
    for (const c of vis) {
      const near = c.d - DIAG < N + 4 + 6, mid = c.d + DIAG > N - 4 - 6 && c.d - DIAG < M + 10 + 6;
      for (const b of c.blocks) {
        const isNear = b.slot < ARCH.length;
        if (isNear ? !near : !mid) continue;
        const im = meshes[b.slot], at = im.count;
        if (at + b.count > im.instanceMatrix.count) continue;
        im.instanceMatrix.array.set(b.m, at * 16);
        im.geometry.attributes.aTint.array.set(b.t, at * 4);
        im.count = at + b.count;
      }
    }
    let tris = 0, calls = 0;
    meshes.forEach((im, k) => {
      im.visible = im.count > 0;
      if (!im.count) return;
      tris += im.count * trisOf[k]; calls++;
      for (const a of [im.instanceMatrix, im.geometry.attributes.aTint]) {
        a.clearUpdateRanges(); a.addUpdateRange(0, im.count * a.itemSize); a.needsUpdate = true;
      }
    });
    live.tris = tris; live.calls = calls; live.near = N;
    live.lod = [nearIM.reduce((a, m) => a + m.count, 0), midIM.reduce((a, m) => a + m.count, 0)];
    live.updateMs = performance.now() - t0;
    lastPos.copy(cp); cam.getWorldDirection(lastDir);
  };
  ctx.onUpdate((dt, t) => {
    U.time.value = t; U.eye.value.copy(cam.position);
    if (t - lastT < 0.08 && lastT >= 0) return;
    cam.getWorldDirection(dir);
    if (cam.position.distanceToSquared(lastPos) > 6 || dir.dot(lastDir) < 0.999) { lastT = t; rebuild(); }
  });
  window.__treeRebuild = rebuild;
  U.eye.value.copy(cam.position);
  rebuild();

  // ---- ground cover: grass tufts + fallen-leaf patches around the player --------------------------
  // Paved mask (1 m): every near-flat triangle other modules laid 2-70 cm above the terrain (roads, paths, pavers, lots).
  const MX0 = -900, MZ0 = -900, MN = 1900, paved = new Uint8Array(MN * MN);
  {
    scene.updateMatrixWorld(true);
    const roots = scene.children.filter(o => /^(ground-(road|path|paver|gravel|turf|mark)|landmarks-)/.test(o.name));
    const v = new THREE.Vector3(), P = new Float64Array(9);
    for (const root of roots) root.traverse(m => {
      if (!m.isMesh || m.isInstancedMesh || !m.geometry.attributes.position) return;
      const known = m.name.startsWith('ground-');   // ground.js paving counts at any height
      const p = m.geometry.attributes.position, ix = m.geometry.index, cnt = ix ? ix.count : p.count;
      const e = m.matrixWorld.elements, plain = m.matrixWorld.determinant() === 1 && e[12] === 0 && e[13] === 0 && e[14] === 0 && e[0] === 1 && e[10] === 1;
      for (let i = 0; i + 2 < cnt; i += 3) {
        for (let k = 0; k < 3; k++) {
          const q = ix ? ix.array[i + k] : i + k;
          v.set(p.getX(q), p.getY(q), p.getZ(q)); if (!plain) v.applyMatrix4(m.matrixWorld);
          P[k * 3] = v.x; P[k * 3 + 1] = v.y; P[k * 3 + 2] = v.z;
        }
        const [ax, ay, az, bx, by, bz, cx, cy, cz] = P;
        const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
        if (area < 1e-3 && area > -1e-3) continue;   // degenerate or vertical
        const x0 = Math.min(ax, bx, cx), x1 = Math.max(ax, bx, cx), z0 = Math.min(az, bz, cz), z1 = Math.max(az, bz, cz);
        if (x1 - x0 > 200 || z1 - z0 > 200 || x0 < MX0 || z0 < MZ0 || x1 >= MX0 + MN - 1 || z1 >= MZ0 + MN - 1) continue;
        if (!known) {
          const dy = (ay + by + cy) / 3 - hAt((ax + bx + cx) / 3, (az + bz + cz) / 3);
          if (dy < 0.018 || dy > 0.7) continue;
        }
        for (let gz = Math.floor(z0); gz <= Math.floor(z1); gz++) for (let gx = Math.floor(x0); gx <= Math.floor(x1); gx++) {
          const px = gx + 0.5, pz = gz + 0.5;
          if (((bx - ax) * (pz - az) - (bz - az) * (px - ax)) / area > -0.15 && ((cx - bx) * (pz - bz) - (cz - bz) * (px - bx)) / area > -0.15
            && ((ax - cx) * (pz - cz) - (az - cz) * (px - cx)) / area > -0.15) paved[(gz - MZ0) * MN + gx - MX0] = 1;
        }
      }
    });
  }
  const floorGrid = makeGrid();
  for (const f of ctx.floors || []) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of f.ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    floorGrid.add(x0, z0, x1, z1, f.ring);
  }
  const hard = (data.areas || []).filter(a => a.outer && /^(parking|construction|platform|railway)$/.test(a.kind)).map(a => a.outer);
  const hardGrid = makeGrid();
  for (const ring of hard) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    hardGrid.add(x0, z0, x1, z1, { has: slabTest([ring], z0, z1), x0, x1 });
  }
  const lawn = (x, z) => {
    if (hardGrid.each(x, z, 0, o => x >= o.x0 && x <= o.x1 && o.has(x, z))) return false;
    const i = Math.floor(x) - MX0, j = Math.floor(z) - MZ0;
    if (i > 0 && j > 0 && i < MN - 1 && j < MN - 1 && (paved[j * MN + i] || paved[j * MN + i + 1] || paved[j * MN + i - 1] || paved[(j + 1) * MN + i] || paved[(j - 1) * MN + i])) return false;
    return !ribbon(x, z) && !areaHit(x, z) && distBuilding(x, z, 0.5) >= 0.5 && !floorGrid.each(x, z, 0, r => inRing(x, z, r));
  };

  const groundGeo = (quads, cell) => {   // flat or upright quads with up-facing normals
    const p = [], nn = [], uv = [], idx = [];
    quads.forEach((q, k) => {
      for (const [v, s, t] of q) { p.push(...v); nn.push(0, 1, 0); uv.push(...uvAt(cell, s, t)); }
      const b = k * 4; idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    const g = new THREE.BufferGeometry(), f = (name, a, sz) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, sz));
    f('position', p, 3); f('normal', nn, 3); f('uv', uv, 2); g.setIndex(idx); return g;
  };
  const groundR = { value: Q.grassR || 30 };
  const groundMat = (tag, extra) => {
    const m = new THREE.MeshLambertMaterial({ map: atlas, alphaTest: 0.5, alphaToCoverage: Q.antialias !== false, side: THREE.DoubleSide, ...extra });
    m.onBeforeCompile = sh => {
      sh.uniforms.uEye = U.eye; sh.uniforms.uR = groundR; sh.uniforms.uTime = U.time;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uEye; uniform float uR, uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          { vec3 ip = instanceMatrix[3].xyz; float k = 1.0 - smoothstep(uR * 0.65, uR, distance(ip.xz, uEye.xz));
            ${tag === 'grass' ? 'transformed.y *= k; transformed.x += sin(uTime * 2.0 + ip.x * 1.7 + ip.z) * 0.08 * position.y; transformed.xz *= step(0.01, k);' : 'transformed *= step(0.01, k);'} }`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
    };
    m.customProgramCacheKey = () => 'ground-' + tag;
    return m;
  };
  const upright = a => { const c = Math.cos(a) * 0.5, s = Math.sin(a) * 0.5; return [[[-c, 0, -s], 0, 1], [[c, 0, s], 1, 1], [[c, 1, s], 1, 0], [[-c, 1, -s], 0, 0]]; };
  const flat = [[[-0.5, 0, 0.5], 0, 1], [[0.5, 0, 0.5], 1, 1], [[0.5, 0, -0.5], 1, 0], [[-0.5, 0, -0.5], 0, 0]];
  const STEP = 0.82, GR = Q.grass > 0 ? Q.grassR : 0, LR = GR ? GR + 18 : 35;
  const grassCap = GR ? Math.ceil(Math.PI * (GR + 9) ** 2 / (STEP * STEP) * Math.min(1, Q.grass * 1.2)) : 1;
  const mkGround = (geo, mat, cap, name) => {
    const im = new THREE.InstancedMesh(geo, mat, cap);
    im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    im.count = 0; im.visible = false; im.frustumCulled = false; im.receiveShadow = true; im.name = name; scene.add(im); return im;
  };
  const grassIM = mkGround(groundGeo([upright(0.3), upright(1.87)], C_GRASS), groundMat('grass'), grassCap, 'grass-tufts');
  const litterIM = mkGround(groundGeo([flat], C_LITTER), groundMat('litter', { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 900, 'fallen-leaves');
  const hash = (i, j, k) => { let s = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2246822519); s = Math.imul(s ^ (s >>> 13), 1274126177); return ((s ^ (s >>> 16)) >>> 0) / 4294967296; };
  const dummy = new THREE.Object3D(), up = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3(), qy = new THREE.Quaternion(), gc = new THREE.Color(), dry = hex('#b9a455');
  const tGrid = makeGrid();
  for (const o of T) if (!o.conif) tGrid.add(o.x, o.z, o.x, o.z, o);
  const grassBase = hex('#a9c264');
  // a grass tile: every tuft whose lattice point falls in the 8 m square
  const GT = 8, grassTiles = new Map(), litterSets = new Map();
  const grassTile = (ti, tj) => {
    const m = [], c = [];
    for (let j = Math.ceil(tj * GT / STEP); j * STEP < (tj + 1) * GT; j++) for (let i = Math.ceil(ti * GT / STEP); i * STEP < (ti + 1) * GT; i++) {
      if (hash(i, j, 1) > Q.grass * 0.9) continue;
      const x = (i + hash(i, j, 2) - 0.5) * STEP, z = (j + hash(i, j, 3) - 0.5) * STEP;
      if (!lawn(x, z)) continue;
      const s = 0.13 + hash(i, j, 4) * 0.15;
      dummy.position.set(x, hAt(x, z) - 0.02, z); dummy.quaternion.setFromAxisAngle(up, hash(i, j, 5) * 6.283);
      dummy.scale.set(s * 1.7, s * (0.55 + hash(i, j, 6) * 0.5), s * 1.7); dummy.updateMatrix();
      m.push(...dummy.matrix.elements);
      gc.copy(grassBase).multiplyScalar(0.85 + hash(i, j, 7) * 0.4);
      if (hash(i, j, 8) < 0.12) gc.lerp(dry, 0.6);
      c.push(gc.r, gc.g, gc.b);
    }
    return { m: new Float32Array(m), c: new Float32Array(c) };
  };
  // the leaf patches under one tree
  const litterSet = o => {
    const m = [], c = [], key = Math.round(o.x * 10), kz = Math.round(o.z * 10);
    for (let p = 0; p < 5; p++) {
      const a = hash(key, kz, p) * 6.283, d = (0.15 + hash(key, kz, p + 7) * 0.9) * o.r;
      const x = o.x + Math.cos(a) * d, z = o.z + Math.sin(a) * d;
      if (distBuilding(x, z, 1.2) < 1.2 || areaHit(x, z)) continue;
      const s = 1.8 + hash(key, kz, p + 13) * 2.4;
      const gx = hAt(x + 0.7, z) - hAt(x - 0.7, z), gz = hAt(x, z + 0.7) - hAt(x, z - 0.7);
      nrm.set(-gx / 1.4, 1, -gz / 1.4).normalize();
      dummy.quaternion.setFromUnitVectors(up, nrm).multiply(qy.setFromAxisAngle(up, hash(key, kz, p + 21) * 6.283));
      dummy.position.set(x, hAt(x, z) + 0.035 + p * 0.003, z); dummy.scale.set(s, 1, s); dummy.updateMatrix();
      m.push(...dummy.matrix.elements);
      gc.setRGB(1, 1, 1).lerp(col.set(o.hex), 0.3); c.push(gc.r, gc.g, gc.b);
    }
    return { m: new Float32Array(m), c: new Float32Array(c) };
  };
  const PRE = 10;   // metres built beyond what is visible, so tiles are ready before they fade in
  const lastG = new THREE.Vector2(1e9, 1e9), want = [];
  let dirty = false;
  const scan = () => {
    const cx = cam.position.x, cz = cam.position.z;
    // look ahead of the motion (driving): what is about to fade in is built first
    let ax = cx - lastG.x, az = cz - lastG.y; const step = Math.hypot(ax, az);
    if (step > 0 && step < 30) { ax *= 14 / step; az *= 14 / step; } else ax = az = 0;
    lastG.set(cx, cz); want.length = 0;
    if (grassTiles.size > 1500) grassTiles.clear();
    if (litterSets.size > 3000) litterSets.clear();
    if (GR) {
      const reach = GR + PRE, R = Math.ceil(reach / GT), ci = Math.floor(cx / GT), cj = Math.floor(cz / GT);
      for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) {
        const d = Math.hypot((i + 0.5) * GT - cx - ax, (j + 0.5) * GT - cz - az), k = ck(i, j);
        if (d < reach + GT && !grassTiles.has(k)) want.push({ d, grass: 1, run: () => grassTiles.set(k, grassTile(i, j)) });
      }
    }
    if (!LOW) tGrid.each(cx, cz, LR + PRE, o => {
      const d = Math.hypot(o.x - cx, o.z - cz);
      if (d < LR + PRE && !litterSets.has(o)) want.push({ d, run: () => litterSets.set(o, litterSet(o)) });
      return false;
    });
    want.sort((a, b) => b.d - a.d);   // pop() takes the nearest
    dirty = true;
  };
  const put = (im, set, n) => {
    if (!set || n + set.c.length / 3 > im.instanceMatrix.count) return n;
    im.instanceMatrix.array.set(set.m, n * 16); im.instanceColor.array.set(set.c, n * 3);
    return n + set.c.length / 3;
  };
  const compose = () => {
    const cx = cam.position.x, cz = cam.position.z;
    let k = 0, m = 0;
    if (GR) {
      const R = Math.ceil(GR / GT) + 1, ci = Math.floor(cx / GT), cj = Math.floor(cz / GT);
      for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++)
        if (Math.hypot((i + 0.5) * GT - cx, (j + 0.5) * GT - cz) < GR + GT * 0.71) k = put(grassIM, grassTiles.get(ck(i, j)), k);
    }
    if (!LOW) tGrid.each(cx, cz, LR, o => { if ((o.x - cx) ** 2 + (o.z - cz) ** 2 < LR * LR) m = put(litterIM, litterSets.get(o), m); return false; });
    grassIM.count = k; litterIM.count = m;
    for (const im of [grassIM, litterIM]) {
      im.visible = im.count > 0;
      for (const a of [im.instanceMatrix, im.instanceColor]) { a.clearUpdateRanges(); a.addUpdateRange(0, im.count * a.itemSize); a.needsUpdate = true; }
    }
    live.grass = k; live.litter = m; live.pending = want.length; dirty = false;
  };
  const gs = live.ground = { scan: 0, task: 0, compose: 0, slow: 0 };   // worst ms of each step (for profiling)
  const work = budget => {
    let now = performance.now(); const t0 = now;
    while (want.length && now - t0 < budget) {
      const w = want.pop(); w.run();
      const t = performance.now(); if (t - now > gs.task) { gs.task = t - now; gs.slow = w.grass ? 'grass' : 'litter'; } now = t;
    }
  };
  groundR.value = GR || LR;
  // litter reaches further than grass: give it its own fade radius
  litterIM.material.onBeforeCompile = (base => sh => { base(sh); sh.uniforms.uR = { value: LR }; })(litterIM.material.onBeforeCompile);
  let frame = 0;
  ctx.onUpdate(() => {
    frame++;
    let t = performance.now();
    if ((cam.position.x - lastG.x) ** 2 + (cam.position.z - lastG.y) ** 2 > 16) { scan(); gs.scan = Math.max(gs.scan, performance.now() - t); }   // queue what is new
    else if (want.length) { work(1.0); dirty = true; }                                    // build a little of it
    if (dirty && (!want.length || frame % 3 === 0)) { t = performance.now(); compose(); gs.compose = Math.max(gs.compose, performance.now() - t); }
  });
  scan(); work(120); compose();
  mark('done'); stats.ms = live.ms = ms;
  console.info('[trees]', JSON.stringify(stats));

  // ---- falling leaves near camera ---------------------------------------
  const N = Q.level === 'low' ? 30 : 140, R = 28, H = 14;
  const fgeo = groundGeo([[[[-.1, -.1, 0], 0, 1], [[.1, -.1, 0], 1, 1], [[.1, .1, 0], 1, 0], [[-.1, .1, 0], 0, 0]]], C_LEAF);
  const fl = new THREE.InstancedMesh(fgeo, new THREE.MeshBasicMaterial({ map: atlas, alphaTest: 0.5, side: THREE.DoubleSide }), N);
  const st = [];
  for (let i = 0; i < N; i++) {
    st.push({ x: (rand() - .5) * 2 * R, y: rand() * H, z: (rand() - .5) * 2 * R, ph: rand() * 6.28, sp: 0.5 + rand() * 0.6, rot: rand() * 6.28 });
    fl.setColorAt(i, hex(pick(['#e88f1f', '#d84a1d', '#e8bb1e', '#c32b20', '#cdbc36'])).multiplyScalar(1.3));
  }
  fl.frustumCulled = false; fl.name = 'falling-leaves'; scene.add(fl);

  ctx.onUpdate((dt, t) => {
    const cx = cam.position.x, cz = cam.position.z, aboard = !!(ctx.transit?.riding || ctx.transit?.driving); // no leaves inside a bus or train
    for (let i = 0; i < N; i++) {
      const s = st[i];
      s.y -= s.sp * dt; s.x += Math.sin(t * 0.8 + s.ph) * 0.6 * dt + 0.3 * dt; s.z += Math.cos(t * 0.6 + s.ph) * 0.5 * dt;
      s.rot += dt * 2;
      if (s.y < 0) { s.y += H; }
      // wrap around camera
      const dx = s.x - cx, dz = s.z - cz;
      if (Math.abs(dx) > R) s.x -= Math.round(dx / (2 * R)) * 2 * R;
      if (Math.abs(dz) > R) s.z -= Math.round(dz / (2 * R)) * 2 * R;
      dummy.position.set(s.x, hAt(s.x, s.z) + s.y, s.z);
      dummy.rotation.set(s.rot, s.ph, s.rot * 0.7); dummy.scale.setScalar(aboard && Math.hypot(s.x - cx, s.z - cz) < 9 ? 0 : 1); dummy.updateMatrix();
      fl.setMatrixAt(i, dummy.matrix);
    }
    fl.instanceMatrix.needsUpdate = true;
  });
  // initialise positions relative to camera on first frame
  for (const s of st) { s.x += cam.position.x; s.z += cam.position.z; }
}
