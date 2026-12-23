// A13: Carleton O-train-line station (plain names, no logos). Two side platforms (ground.js draws the slabs, we top and
// dress them), 8 walk-in glazed shelters, V lamp posts, departure boards, fences, red ring sculpture, two glazed entrance
// buildings with open fare gates, door ramps + a side ramp at each platform's north end. All geometry merged by material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pbr } from './materials.js';

const SHELTERS = [1283634650, 1283634651, 1283634652, 1283634653, 1283634654, 1283634655, 1283634656, 1283634657];
const HOUSES = [574515790, 574515791]; // entrance buildings (east, west)
export const claimIds = [...SHELTERS, 1232301319, ...HOUSES];

const PLAT = { W: 416631398, E: 416631399 };
// Platform edges as z-sorted [x,z] polylines (from the OSM rings): t = track edge, b = back edge.
const EDGE = {
  W: { t: [[4.93, -13.29], [1.14, 62.53]], b: [[-1.91, -13.62], [-4.28, 34], [-5.41, 56.8], [-5.68, 62.19]], out: -1 },
  E: { t: [[13.59, -12.89], [9.92, 62.97]], b: [[19.2, -12.63], [18.4, 2.4], [16.84, 36.51], [15.83, 57.48], [15.56, 63.24]], out: 1 },
};
const xAt = (line, z) => {
  let i = 0; while (i < line.length - 2 && z > line[i + 1][1]) i++;
  const [ax, az] = line[i], [bx, bz] = line[i + 1];
  return ax + (bx - ax) * (z - az) / (bz - az);
};

const GAP = { W: [1.1, 4.8], E: [3.0, 6.8] }; // side-ramp openings in the back fences (clear of the end shelters)
let level = 0; // rail bed height through the station (set in prepare)

export function prepare(ctx) {
  const H = ctx.terrain.heightAt;
  let s = 0, n = 0; for (let z = -12; z <= 62; z += 2) { s += H(7.5 - z * 0.05, z); n++; }
  level = s / n + 0.05;
  // the lidar rail grade drops ~1 m along the platforms, which left them 1.5 m above the track at one end: level the bed
  ctx.terrain.carveLine([[9, -15], [6, 62]], 20, level, level, 8);
  // other modules can skip their own lamps / gates / doors / trees here (OSM points that this module builds itself)
  ctx.stationZone = [[[-13, -22], [24, -22], [25, 66], [-13, 66]]];
}

// ------------------------------------------------------------------ texture atlas (all lettering drawn here, plain sans)
const AW = 1024, AH = 1024;
const CELL = {
  name: [0, 0, 512, 100], tactile: [512, 0, 256, 256], groove: [768, 0, 256, 256], pad: [0, 256, 256, 256],
  perf: [256, 256, 256, 256], map: [512, 256, 256, 384], sticker: [776, 260, 80, 160], nosmoke: [864, 260, 64, 64],
  prio: [936, 260, 80, 80], speed: [776, 432, 128, 128], trespass: [912, 432, 80, 112],
  south: [0, 520, 500, 120], north: [0, 648, 500, 120], small: [0, 776, 240, 56], grey: [0, 848, 64, 64],
  meshG: [256, 776, 240, 240], meshK: [512, 776, 240, 240],
};
const FONT = '"Helvetica Neue", Arial, sans-serif';
function atlasTexture() {
  const cv = document.createElement('canvas'); cv.width = AW; cv.height = AH;
  const g = cv.getContext('2d');
  const cell = (k, fn) => { const [x, y, w, h] = CELL[k]; g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, w, h); g.clip(); fn(w, h); g.restore(); };
  const fill = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const text = (s, x, y, size, c = '#fff', align = 'center', weight = 600) => { g.fillStyle = c; g.font = `${weight} ${size}px ${FONT}`; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(s, x, y); };
  const dot = (x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  cell('name', (w, h) => { fill('#141618', 0, 0, w, h); fill('#6cbf3c', w * 0.18, 8, w * 0.6, 7); text('Carleton', w / 2, h * 0.6, 66, '#fff', 'center', 500); });
  cell('tactile', (w, h) => {
    fill('#d9a81e', 0, 0, w, h);
    for (let i = 0; i < 900; i++) fill(`rgba(${i % 2 ? '255,240,180' : '90,60,0'},.14)`, (i * 97) % w, (i * 53) % h, 3, 3);
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) { const x = 16 + c * 32, y = 16 + r * 32; dot(x + 2, y + 3, 10, '#8a6608'); dot(x, y, 10, '#eec23a'); dot(x - 3, y - 3, 4, '#ffe38a'); }
    g.strokeStyle = 'rgba(80,55,0,.45)'; g.lineWidth = 3; g.strokeRect(0, 0, w, h);
  });
  cell('groove', (w, h) => { fill('#77797a', 0, 0, w, h); for (let i = 0; i < 4; i++) { fill('#4c4e50', 24 + i * 62, 6, 26, h - 12); fill('#9a9c9d', 24 + i * 62, 6, 9, h - 12); } });
  cell('pad', (w, h) => { fill('#77797a', 0, 0, w, h); for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) { dot(20 + c * 36 + 2, 20 + r * 36 + 2, 11, '#4a4c4e'); dot(20 + c * 36, 20 + r * 36, 10, '#a2a4a5'); } });
  cell('perf', (w, h) => { fill('#aeb4b9', 0, 0, w, h); for (let r = 0; r < 14; r++) for (let c = 0; c < 8; c++) { fill('#62696f', 8 + c * 31 + (r % 2) * 6, 10 + r * 18, 18, 6); fill('#d4d8db', 8 + c * 31 + (r % 2) * 6, 16 + r * 18, 18, 2); } });
  cell('map', (w, h) => {
    fill('#f3f3ee', 0, 0, w, h); fill('#1d2226', 0, 0, w, 40); text('Rail map  /  Carte', w / 2, 21, 22);
    g.lineWidth = 8; g.lineCap = 'round';
    for (const [c, p] of [['#c8102e', [[14, 90], [90, 130], [170, 130], [242, 96]]], ['#3a9b45', [[120, 60], [120, 150], [100, 230], [150, 330]]], ['#1668b0', [[20, 210], [100, 230], [240, 215]]]]) {
      g.strokeStyle = c; g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke();
      for (const [x, y] of p) { dot(x, y, 8, '#222'); dot(x, y, 4, '#fff'); }
    }
    dot(100, 230, 13, '#f2c230'); text('Carleton', 116, 252, 20, '#111', 'left');
    for (let i = 0; i < 9; i++) fill('#8a8f93', 18, 296 + i * 9, 70 + (i * 37) % 50, 4);
    fill('#1668b0', 0, h - 18, w, 18);
  });
  cell('sticker', (w, h) => { fill('rgba(0,0,0,0)', 0, 0, w, h); dot(40, 40, 36, '#f4cf1b'); text('ATTENTION', 40, 30, 11, '#111'); text('Doors / Portes', 40, 50, 9, '#111'); dot(40, 118, 34, '#1466c0'); text('\u267F', 40, 121, 46); });
  cell('nosmoke', (w) => { dot(32, 32, 30, '#fff'); g.strokeStyle = '#c8102e'; g.lineWidth = 7; g.beginPath(); g.arc(32, 32, 26, 0, 7); g.moveTo(14, 14); g.lineTo(50, 50); g.stroke(); fill('#222', 14, 34, 34, 7); });
  cell('prio', (w, h) => { fill('#f7ce17', 0, 0, w, h); dot(34, 18, 9, '#111'); g.strokeStyle = '#111'; g.lineWidth = 10; g.lineCap = 'round'; g.beginPath(); g.moveTo(34, 32); g.lineTo(34, 52); g.lineTo(56, 52); g.lineTo(62, 68); g.stroke(); });
  cell('speed', () => { g.translate(64, 64); g.rotate(Math.PI / 4); fill('#f7ce17', -44, -44, 88, 88); g.rotate(-Math.PI / 4); text('35', 0, 2, 46, '#111'); });
  cell('trespass', (w, h) => { fill('#b31b22', 0, 0, w, h); dot(40, 40, 26, '#fff'); fill('#111', 33, 28, 14, 26); g.strokeStyle = '#b31b22'; g.lineWidth = 6; g.beginPath(); g.moveTo(22, 22); g.lineTo(58, 58); g.stroke(); text('NO ENTRY', 40, 82, 14); text('D\u00c9FENSE', 40, 99, 14); });
  for (const [k, a, b] of [['south', 'South to Limebank', 'Sud vers Limebank'], ['north', 'North to Bayview', 'Nord vers Bayview']]) cell(k, (w, h) => {
    fill('#15181a', 0, 0, w, h); fill('#6cbf3c', 0, 0, w, 9); dot(52, 65, 34, '#3a9b45'); text('2', 52, 68, 46); text(a, 104, 46, 36, '#fff', 'left'); text(b, 104, 91, 33, '#c9d0d4', 'left', 400);
  });
  cell('small', (w, h) => { fill('#f4f4f2', 0, 0, w, h); text('CARLETON', w / 2, h / 2 + 2, 36, '#16191c'); });
  cell('grey', (w, h) => fill('#34393e', 0, 0, w, h));
  // fence panels: transparent cells (alpha kept)
  cell('meshG', (w, h) => {
    fill('rgba(176,182,188,.30)', 0, 0, w, h); g.strokeStyle = 'rgba(190,196,202,.95)'; g.lineWidth = 2;
    for (let x = 4; x < w; x += 12) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 4; y < h; y += 12) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    fill('#a3a9ae', 0, 0, w, 8); fill('#a3a9ae', 0, h - 8, w, 8);
  });
  cell('meshK', (w, h) => {
    g.strokeStyle = '#101214'; g.lineWidth = 3; for (let x = 6; x < w; x += 15) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    g.lineWidth = 4; for (const y of [8, 30, 120, 142, 218, 236]) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------------ build
const C = {
  char: 0x25292e, dark: 0x111316, silver: 0xaab1b7, pale: 0xc4c9cd, white: 0xe8eaea, yellow: 0xf2bd0d, red: 0xc62a30,
  grey: 0x7d858c, conc: 0x8f928f, steel: 0x8b9299, green: 0x35c060, under: 0x6b7177, black: 0x17191b,
};

export function build(ctx) {
  const { scene, data, colliders, quality, terrain } = ctx, H = terrain.heightAt;
  const seg = quality.level === 'low' ? 5 : 8;
  const G = { solid: [], atlas: [], glass: [], fence: [], glow: [], conc: [] };
  const col = new THREE.Color(), V = (x, y, z) => new THREE.Vector3(x, y, z);

  // ---- primitives
  function add(bucket, geo, color) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (color !== undefined) {
      col.set(color); const n = g.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv');
    }
    G[bucket].push(g);
  }
  // box of size (w along dir, h, d) centred at x,z with its base at y
  const ryOf = (dx, dz) => Math.atan2(-dz, dx);
  function box(w, h, d, x, y, z, color, ry = 0, bucket = 'solid') {
    const g = new THREE.BoxGeometry(w, h, d); if (ry) g.rotateY(ry); g.translate(x, y + h / 2, z); add(bucket, g, color);
  }
  function cyl(r, h, x, y, z, color, n = seg, bucket = 'solid', r2 = r) {
    const g = new THREE.CylinderGeometry(r, r2, h, n); g.translate(x, y + h / 2, z); add(bucket, g, color);
  }
  // bar between two 3D points
  function bar(a, b, t, color, bucket = 'solid') {
    const d = b.clone().sub(a), L = d.length(); if (L < 1e-3) return;
    const g = new THREE.BoxGeometry(t, t, L); g.lookAt(d); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); add(bucket, g, color);
  }
  // textured quad: corners bottom-left, bottom-right, top-right, top-left as seen from the front
  function quad(bucket, key, a, b, c, d, two = false) {
    const [x, y, w, h] = CELL[key], u0 = (x + 1) / AW, u1 = (x + w - 1) / AW, v0 = 1 - (y + h - 1) / AH, v1 = 1 - (y + 1) / AH;
    const push = (p, uv) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3].flatMap(i => [p[i].x, p[i].y, p[i].z]), 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3].flatMap(i => uv[i]), 2));
      g.computeVertexNormals(); G[bucket].push(g);
    };
    const uv = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    push([a, b, c, d], uv);
    if (two) push([b, a, d, c], uv);
  }
  // upright textured panel centred (x,z), facing normal (nx,nz)
  function sign(key, x, y, z, nx, nz, w, h, bucket = 'atlas', two = false) {
    const rx = nz, rz = -nx; // viewer's right
    const L = V(x - rx * w / 2, y, z - rz * w / 2), R = V(x + rx * w / 2, y, z + rz * w / 2);
    quad(bucket, key, L, R, R.clone().setY(y + h), L.clone().setY(y + h), two);
  }
  function glassPane(a, b, y0, y1) { // a,b = [x,z]
    const g = new THREE.PlaneGeometry(Math.hypot(b[0] - a[0], b[1] - a[1]), y1 - y0);
    g.rotateY(ryOf(b[0] - a[0], b[1] - a[1])); g.translate((a[0] + b[0]) / 2, (y0 + y1) / 2, (a[1] + b[1]) / 2);
    g.deleteAttribute('uv'); G.glass.push(g.toNonIndexed());
  }
  function wallCollider(a, b, y0, y1, t = 0.1) {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L * t / 2, nz = dx / L * t / 2;
    colliders.addPolygon([[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]], y0, y1);
  }
  const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

  // ---- platform heights (same formula as ground.js)
  const area = id => data.areas.find(a => a.id === id);
  const top = {}; for (const k of ['W', 'E']) { const o = area(PLAT[k]).outer; top[k] = (terrain.minUnder(o) + terrain.maxUnder(o)) / 2 + 0.9; }

  // ================= platform surfaces
  for (const k of ['W', 'E']) {
    const e = EDGE[k], P = top[k], o = e.out;
    const ring = area(PLAT[k]).outer;
    const sh = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ShapeGeometry(sh); g.rotateX(-Math.PI / 2); g.translate(0, P + 0.012, 0); G.conc.push(g.toNonIndexed());
    // concrete coping around the slab edge
    for (let i = 0; i < ring.length - 1; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.2) continue;
      box(L, 0.2, 0.1, (ax + bx) / 2, P - 0.19, (az + bz) / 2, 0xb4b5b0, ryOf(bx - ax, bz - az));
    }
    const [z0, z1] = [e.t[0][1], e.t[1][1]];
    const flat = (key, xa, xb, za, zb, wa, wb, y) => quad('atlas', key, V(xa - wa / 2, y, za), V(xa + wa / 2, y, za), V(xb + wb / 2, y, zb), V(xb - wb / 2, y, zb));
    // yellow tactile edge (0.6 m) + dark nosing
    for (let z = z0; z < z1 - 0.01; z += 0.6) {
      const zz = Math.min(z + 0.6, z1), xa = xAt(e.t, z) + o * 0.34, xb = xAt(e.t, zz) + o * 0.34;
      flat('tactile', xb, xa, zz, z, 0.6, 0.6, P + 0.024);
    }
    bar(V(xAt(e.t, z0) + o * 0.03, P + 0.01, z0), V(xAt(e.t, z1) + o * 0.03, P + 0.01, z1), 0.07, C.char);
    // guide line along the platform + warning pads
    for (let z = -9; z < 57; z += 0.6) {
      const xa = xAt(e.t, z) + o * 1.25, xb = xAt(e.t, z + 0.6) + o * 1.25;
      flat('groove', xb, xa, z + 0.6, z, 0.3, 0.3, P + 0.02);
    }
    for (const z of [-9, 12, 36, 57]) { const x = xAt(e.t, z) + o * 1.25; flat('pad', x, x, z + 0.45, z - 0.45, 0.9, 0.9, P + 0.022); }
    // slab joints
    for (let z = z0 + 3; z < z1; z += 3) {
      const a = xAt(e.t, z) + o * 0.66, b = xAt(e.b, z);
      box(Math.abs(b - a), 0.004, 0.025, (a + b) / 2, P + 0.012, z, 0x55585a);
    }
    // keep people off the track (the collider sits just past the edge, so you can still stand on the tactile strip)
    wallCollider([e.t[0][0] - o * 0.4, z0], [e.t[1][0] - o * 0.4, z1], P - 0.05, P + 1.3);
    // end guard rails
    for (const z of [z0 + 0.12, z1 - 0.12]) {
      const a = [xAt(e.t, z) + o * 0.05, z], b = [xAt(e.b, z), z];
      for (let i = 0; i <= 5; i++) { const p = lerp2(a, b, i / 5); cyl(0.035, 1.1, p[0], P, p[1], C.yellow, 6); }
      for (const h of [0.6, 1.08]) bar(V(a[0], P + h, z), V(b[0], P + h, z), 0.06, C.yellow);
      wallCollider(a, b, P - 0.3, P + 1.2);
    }
  }

  // ---- black welded-mesh back fence
  function meshFence(a, b, y, h = 1.75) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 2.4));
    for (let i = 0; i < n; i++) {
      const p = lerp2(a, b, i / n), q = lerp2(a, b, (i + 1) / n);
      quad('fence', 'meshK', V(p[0], y + 0.08, p[1]), V(q[0], y + 0.08, q[1]), V(q[0], y + h, q[1]), V(p[0], y + h, p[1]));
      box(0.09, h + 0.1, 0.09, p[0], y - 0.05, p[1], C.black);
    }
    box(0.09, h + 0.1, 0.09, b[0], y - 0.05, b[1], C.black);
    wallCollider(a, b, y - 0.5, y + h);
  }
  const backRun = (k, za, zb) => {
    const e = EDGE[k], zs = [za, ...e.b.map(p => p[1]).filter(z => z > za && z < zb), zb];
    for (let i = 0; i < zs.length - 1; i++) meshFence([xAt(e.b, zs[i]) - e.out * 0.08, zs[i]], [xAt(e.b, zs[i + 1]) - e.out * 0.08, zs[i + 1]], top[k]);
  };
  backRun('W', -13.5, GAP.W[0]); backRun('W', GAP.W[1], 34); backRun('W', 57.2, 62);
  backRun('E', -12.7, GAP.E[0]); backRun('E', GAP.E[1], 36.8); backRun('E', 58, 63);

  // ================= ramps (walkable floors + side rails)
  // from a (height ya) to b (height yb), width w. railSides: which sides (+1 right of travel, -1 left) get a rail
  function ramp(a, b, ya, yb, w, sides = [1, -1]) {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, nx = -uz, nz = ux;
    const at = (t, s) => [a[0] + dx * t + nx * s * w / 2, a[1] + dz * t + nz * s * w / 2];
    ctx.floors.push({ kind: 'platform', ring: [at(0, 1), at(1, 1), at(1, -1), at(0, -1)], heightAt: (x, z) => ya + (yb - ya) * Math.max(0, Math.min(1, ((x - a[0]) * ux + (z - a[1]) * uz) / L)) });
    const P = (t, s, y) => { const p = at(t, s); return V(p[0], y, p[1]); };
    const tri = (bucket, pts) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flatMap(p => [p.x, p.y, p.z]), 3));
      g.computeVertexNormals();
      if (bucket === 'conc') { g.setAttribute('uv', new THREE.Float32BufferAttribute(pts.flatMap(p => [p.x, -p.z]), 2)); G.conc.push(g); } else add(bucket, g, 0x9a9c98);
    };
    const A = P(0, -1, ya + 0.008), B = P(0, 1, ya + 0.008), C1 = P(1, 1, yb + 0.008), D = P(1, -1, yb + 0.008);
    tri('conc', [A, B, C1, A, C1, D]);
    for (const s of [1, -1]) {
      const t0 = P(0, s, ya + 0.008), t1 = P(1, s, yb + 0.008), g0 = P(0, s, H(...at(0, s)) - 0.3), g1 = P(1, s, H(...at(1, s)) - 0.3);
      tri('solid', s > 0 ? [g0, g1, t1, g0, t1, t0] : [g1, g0, t0, g1, t0, t1]);
    }
    for (const s of sides) {
      const n = Math.max(2, Math.round(L / 1.5));
      for (let i = 0; i <= n; i++) { const t = i / n, y = ya + (yb - ya) * t, p = at(t, s * 0.96); cyl(0.028, 1.0, p[0], y, p[1], C.silver, 6); }
      bar(P(0, s * 0.96, ya + 1.0), P(1, s * 0.96, yb + 1.0), 0.06, C.silver);
      bar(P(0, s * 0.96, ya + 0.55), P(1, s * 0.96, yb + 0.55), 0.035, C.silver);
      for (let i = 0; i < 4; i++) wallCollider(at(i / 4, s * 1.02), at((i + 1) / 4, s * 1.02), Math.min(ya, yb) - 0.8, ya + (yb - ya) * (i + 0.5) / 4 + 1.0, 0.06);
    }
  }
  // side ramp + landing outside each platform's north end
  for (const k of ['W', 'E']) {
    const e = EDGE[k], o = e.out, P = top[k], cx = z => xAt(e.b, z) + o * 1.05;
    const z0 = -13.8, z1 = -4.6;
    const yEnd = Math.min(P, H(cx(z0 - 0.4), z0 - 0.4) + 0.05);
    ramp([cx(z0), z0], [cx(z1), z1], yEnd, P, 2.2, [-o]); // o>0 (east): rail on outer side
    const zL = GAP[k][1] + 0.1; // landing runs past the end shelter to the gap in the back fence
    ramp([cx(z1), z1], [cx(zL), zL], P, P, 2.2, [-o]);
    const a = [xAt(e.b, zL), zL], b = [cx(zL) + o * 1.1, zL];
    for (const h of [0.55, 1.0]) bar(V(a[0], P + h, a[1]), V(b[0], P + h, b[1]), 0.05, C.silver);
    cyl(0.03, 1.0, b[0], P, b[1], C.silver, 6);
    wallCollider([a[0], zL + 0.06], [b[0], zL + 0.06], P - 1.5, P + 1.1, 0.08);
  }

  // ================= shelters
  function shelter(b) {
    const p = b.outer.slice(0, 4), c = [0, 1].map(i => p.reduce((s, q) => s + q[i], 0) / 4);
    const k = c[0] < 7 ? 'W' : 'E', y = top[k];
    let e0 = [p[1][0] - p[0][0], p[1][1] - p[0][1]], e1 = [p[2][0] - p[1][0], p[2][1] - p[1][1]];
    if (Math.hypot(...e1) > Math.hypot(...e0)) [e0, e1] = [e1, e0];
    const L = Math.hypot(...e0), W = Math.hypot(...e1) - 0.06;
    let u = [e0[0] / L, e0[1] / L]; if (u[1] < 0) u = [-u[0], -u[1]];
    let v = [-u[1], u[0]]; if ((k === 'W') !== (v[0] > 0)) v = [-v[0], -v[1]]; // v points to the track
    const at = (a, bb) => [c[0] + u[0] * a + v[0] * bb, c[1] + u[1] * a + v[1] * bb];
    const P3 = (a, bb, h) => { const q = at(a, bb); return V(q[0], y + h, q[1]); };
    const ry = ryOf(u[0], u[1]);
    const lbox = (a, bb, h0, la, h, lb, color, bucket) => { const q = at(a, bb); box(la, h, lb, q[0], y + h0, q[1], color, ry, bucket); };
    const hl = L / 2, hw = W / 2;
    // one framed glazed wall from (a0,b0) to (a1,b1), outward normal n
    const panel = (A, B, n) => {
      glassPane(A, B, y + 0.12, y + 2.16);
      const mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], len = Math.hypot(B[0] - A[0], B[1] - A[1]), r = ryOf(B[0] - A[0], B[1] - A[1]);
      box(len, 0.12, 0.08, mid[0], y, mid[1], C.char, r);
      box(len, 0.07, 0.07, mid[0], y + 2.13, mid[1], C.char, r);
      for (const [t, w] of [[0.24, 0.42], [0.76, 0.42]]) { const q = lerp2(A, B, t); box(len * w, 0.075, 0.016, q[0], y + 1.38, q[1], C.red, r); }
      sign('nosmoke', mid[0] + n[0] * 0.012, y + 1.34, mid[1] + n[1] * 0.012, n[0], n[1], 0.15, 0.15, 'atlas', true);
      wallCollider(A, B, y - 0.1, y + 2.5);
    };
    const post = (a, bb, t = 0.09) => lbox(a, bb, 0, t, 2.6, t, C.char);
    // back wall
    const nb = Math.max(4, Math.round(L / 1.25)), bay = L / nb, doors = new Set([1, nb - 2]);
    for (let i = 0; i < nb; i++) {
      const a0 = -hl + i * bay, a1 = a0 + bay;
      panel(at(a0, -hw), at(a1, -hw), [-v[0], -v[1]]);
      if (!doors.has(i)) panel(at(a0, hw), at(a1, hw), v);
      else { // open doorway: frame, held-open leaf, threshold
        lbox((a0 + a1) / 2, hw, 2.13, bay, 0.07, 0.09, C.silver); lbox((a0 + a1) / 2, hw, 0.012, bay, 0.012, 0.14, C.silver);
        const s = i === 1 ? -1 : 1, edge = s < 0 ? a0 : a1, f0 = edge, f1 = edge + s * bay * 0.92;
        glassPane(at(f0, hw + 0.09), at(f1, hw + 0.09), y + 0.18, y + 2.08);
        for (const a of [f0, f1]) lbox(a, hw + 0.09, 0.05, 0.07, 2.06, 0.05, C.silver);
        for (const h of [0.05, 0.85, 2.05]) lbox((f0 + f1) / 2, hw + 0.09, h, Math.abs(f1 - f0), 0.12, 0.05, C.silver);
        const q = at((f0 + f1) / 2, hw + 0.125); sign('sticker', q[0], y + 1.0, q[1], v[0], v[1], 0.2, 0.4);
        bar(P3(edge - s * 0.0, hw + 0.14, 0.75), P3(edge - s * 0.0, hw + 0.14, 1.55), 0.04, C.pale);
        const m = at((a0 + a1) / 2, hw + 0.9); quad('atlas', 'pad', ...[[-0.45, 0.3], [0.45, 0.3], [0.45, -0.3], [-0.45, -0.3]].map(([a, bb]) => V(m[0] + u[0] * a + v[0] * bb, y + 0.02, m[1] + u[1] * a + v[1] * bb)), true);
      }
      post(a0, -hw); post(a0, hw);
    }
    post(hl, -hw, 0.13); post(hl, hw, 0.13); post(-hl, -hw, 0.13); post(-hl, hw, 0.13);
    // ends
    for (const s of [-1, 1]) {
      const n = [u[0] * s, u[1] * s];
      panel(at(s * hl, -hw), at(s * hl, 0), n); panel(at(s * hl, 0), at(s * hl, hw), n); post(s * hl, 0, 0.05);
      // fascia with name (outside) over a charcoal backing
      lbox(s * hl, 0, 2.18, 0.09, 0.42, W, C.dark);
      const q = at(s * (hl + 0.052), 0); sign('name', q[0], y + 2.19, q[1], n[0], n[1], Math.min(W - 0.2, 2.3), 0.4);
    }
    // long-side fascias: names at both ends, dark panels between
    for (const s of [-1, 1]) {
      lbox(0, s * hw, 2.18, L, 0.36, 0.07, C.dark);
      const n = [v[0] * s, v[1] * s];
      for (const a of [-hl + 0.8, hl - 0.8]) { const q = at(a, s * (hw + 0.042)); sign('name', q[0], y + 2.2, q[1], n[0], n[1], 1.4, 0.3); }
      for (let a = -hl + bay; a < hl - 0.1; a += bay) lbox(a, s * (hw + 0.035), 2.2, 0.05, 0.32, 0.02, C.silver);
    }
    // curved roof (high on the track side) with perforated gables
    const N = quality.level === 'low' ? 5 : 9, over = 0.3, oa = 0.22;
    const prof = t => 2.66 + 0.52 * Math.sin(t * 1.9), bAt = t => -hw - over + t * (W + over * 2);
    const tri = (pts, color) => {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flatMap(q => [q.x, q.y, q.z]), 3));
      g.computeVertexNormals(); add('solid', g, color);
    };
    const flip = u[0] * v[1] - u[1] * v[0] > 0; // winding so the top faces up
    for (let i = 0; i < N; i++) {
      const t0 = i / N, t1 = (i + 1) / N, a = P3(-hl - oa, bAt(t0), prof(t0) + 0.05), b2 = P3(hl + oa, bAt(t0), prof(t0) + 0.05), cc = P3(hl + oa, bAt(t1), prof(t1) + 0.05), d = P3(-hl - oa, bAt(t1), prof(t1) + 0.05);
      const up = flip ? [a, cc, b2, a, d, cc] : [a, b2, cc, a, cc, d];
      tri(up, C.pale);
      tri([...up].reverse().map(q => q.clone().setY(q.y - 0.06)), C.under);
      for (const s of [-1, 1]) {
        bar(P3(s * (hl + oa), bAt(t0), prof(t0) + 0.02), P3(s * (hl + oa), bAt(t1), prof(t1) + 0.02), 0.09, C.steel);
        const g0 = Math.max(-hw, Math.min(hw, bAt(t0))), g1 = Math.max(-hw, Math.min(hw, bAt(t1)));
        const h0 = prof((g0 + hw + over) / (W + 2 * over)), h1 = prof((g1 + hw + over) / (W + 2 * over));
        if (g1 > g0) quad('atlas', 'perf', P3(s * hl, g0, 2.58), P3(s * hl, g1, 2.58), P3(s * hl, g1, h1), P3(s * hl, g0, h0), true);
      }
    }
    for (const t of [0, 1]) bar(P3(-hl - oa, bAt(t), prof(t) + 0.02), P3(hl + oa, bAt(t), prof(t) + 0.02), 0.11, C.steel);
    for (const s of [-1, 1]) { bar(P3(-hl, s * hw, 2.57), P3(hl, s * hw, 2.57), 0.09, C.char); bar(P3(s * hl, -hw, 2.57), P3(s * hl, hw, 2.57), 0.09, C.char); }
    // ceiling light
    lbox(0, 0, 2.55, L * 0.6, 0.03, 0.16, 0xfff1d0, 'glow');
    // bench (slatted steel, armrests) against the back wall
    const bz = -hw + 0.55, bl = 1.8;
    for (const bb of [-0.14, 0, 0.14]) lbox(0, bz + bb, 0.45, bl, 0.035, 0.11, C.silver);
    for (const h of [0.62, 0.75, 0.88]) lbox(0, bz - 0.27, h, bl, 0.1, 0.025, C.silver);
    for (const a of [-0.75, 0.75]) { lbox(a, bz, 0, 0.08, 0.45, 0.08, C.steel); lbox(a, bz - 0.26, 0.4, 0.05, 0.62, 0.05, C.steel); }
    for (const a of [-bl / 2, 0, bl / 2]) { bar(P3(a, bz - 0.24, 0.68), P3(a, bz + 0.2, 0.68), 0.035, C.pale); bar(P3(a, bz + 0.2, 0.68), P3(a, bz + 0.2, 0.46), 0.035, C.pale); }
    wallCollider(at(-bl / 2, bz - 0.05), at(bl / 2, bz - 0.05), y, y + 1.0, 0.4);
    // map panel on the back wall, inside and readable through the glass
    { const a = -hl + 1.0, q = at(a, -hw + 0.09); lbox(a, -hw + 0.06, 0.82, 0.86, 1.24, 0.04, C.silver); sign('map', q[0], y + 0.86, q[1], v[0], v[1], 0.76, 1.14); }
  }
  for (const id of SHELTERS) { const b = data.buildings.find(q => q.id === id); if (b) shelter(b); }

  // ================= entrance buildings (glazed, white roof edge, open fare gates)
  function house(id, k, cfg) {
    const b = data.buildings.find(q => q.id === id); if (!b) return;
    const ring = b.outer.slice(); if (ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]) ring.pop();
    const y = top[k], n = ring.length, o = EDGE[k].out;
    const c = [0, 1].map(i => ring.reduce((s, q) => s + q[i], 0) / n);
    // floor (slightly into the platform so there is no seam) + plinth
    const fr = ring.map(([x, z]) => ((x - c[0]) * o < 0 ? [x - o * 0.5, z] : [x, z]));
    ctx.floors.push({ kind: 'platform', ring: fr, heightAt: () => y });
    const shape = new THREE.Shape(fr.map(([x, z]) => new THREE.Vector2(x, -z)));
    const fg = new THREE.ShapeGeometry(shape); fg.rotateX(-Math.PI / 2); fg.translate(0, y + 0.016, 0); G.conc.push(fg.toNonIndexed());
    const outN = (i) => {
      const a = ring[i], bb = ring[(i + 1) % n], L = Math.hypot(bb[0] - a[0], bb[1] - a[1]);
      let nx = (bb[1] - a[1]) / L, nz = -(bb[0] - a[0]) / L;
      if (nx * ((a[0] + bb[0]) / 2 - c[0]) + nz * ((a[1] + bb[1]) / 2 - c[1]) < 0) { nx = -nx; nz = -nz; }
      return [nx, nz, L];
    };
    for (let i = 0; i < n; i++) {
      const a = ring[i], bb = ring[(i + 1) % n], [nx, nz, L] = outN(i), r = ryOf(bb[0] - a[0], bb[1] - a[1]);
      const mid = lerp2(a, bb, 0.5);
      const gr = Math.min(H(...a), H(...bb)) - 0.5;
      box(L, y - gr, 0.12, mid[0] - nx * 0.04, gr, mid[1] - nz * 0.04, C.conc, r); // plinth face
      const holes = cfg.doors.filter(d => d.e === i).map(d => [d.t * L - d.w / 2, d.t * L + d.w / 2, d]);
      // glazing bays between mullions, skipping door ranges
      const cuts = [0, L]; for (const [p, q] of holes) cuts.push(p, q); cuts.sort((p, q) => p - q);
      for (let j = 0; j < cuts.length - 1; j++) {
        const s0 = cuts[j], s1 = cuts[j + 1]; if (s1 - s0 < 0.05) continue;
        const hole = holes.find(([p, q]) => (s0 + s1) / 2 > p && (s0 + s1) / 2 < q);
        const m = Math.max(1, Math.round((s1 - s0) / 1.5));
        const A = lerp2(a, bb, s0 / L), B = lerp2(a, bb, s1 / L), M = lerp2(A, B, 0.5);
        if (hole) { // door head + glass above, jambs
          box(s1 - s0, 0.12, 0.14, M[0], y + 2.4, M[1], C.silver, r); glassPane(A, B, y + 2.52, y + 3.35);
          for (const q of [A, B]) box(0.1, 3.4, 0.14, q[0], y, q[1], C.silver, r);
          continue;
        }
        glassPane(A, B, y + 0.14, y + 3.35);
        box(s1 - s0, 0.16, 0.1, M[0], y, M[1], C.silver, r); box(s1 - s0, 0.06, 0.08, M[0], y + 2.4, M[1], C.silver, r);
        box(s1 - s0, 0.075, 0.018, M[0] + nx * 0.02, y + 1.38, M[1] + nz * 0.02, C.red, r);
        for (let q = 0; q <= m; q++) { const p = lerp2(A, B, q / m); box(0.08, 3.4, 0.12, p[0], y, p[1], C.pale, r); }
        wallCollider(A, B, gr, y + 3.6, 0.14);
      }
    }
    // structural columns + thick white roof with overhang + dark soffit line
    for (const q of ring) box(0.24, 3.45, 0.24, q[0], y, q[1], C.pale);
    const big = ring.map(([x, z]) => [x + Math.sign(x - c[0]) * ((x - c[0]) * o < 0 ? 0.35 : 0.7), z + Math.sign(z - c[1]) * 0.7]);
    const rs = new THREE.Shape(big.map(([x, z]) => new THREE.Vector2(x, -z)));
    const slab = (y0, h, color) => { const g = new THREE.ExtrudeGeometry(rs, { depth: h, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, y0, 0); add('solid', g, color); };
    slab(y + 3.38, 0.14, 0x8a6a4a); slab(y + 3.52, 0.48, C.white); slab(y + 4.0, 0.06, C.grey);
    for (let i = 0; i < big.length; i++) { // fascia joints
      const a = big[i], bb = big[(i + 1) % big.length], L = Math.hypot(bb[0] - a[0], bb[1] - a[1]);
      for (let s = 1.5; s < L; s += 1.5) { const p = lerp2(a, bb, s / L); box(0.025, 0.46, 0.025, p[0], y + 3.53, p[1], C.grey); }
    }
    for (let z = c[1] - 8; z <= c[1] + 8; z += 4) box(1.6, 0.03, 0.14, c[0], y + 3.34, z, 0xfff1d0, 0, 'glow');
    // exterior door ramps
    for (const d of cfg.doors) {
      if (d.gates) continue;
      const a = ring[d.e], bb = ring[(d.e + 1) % n], [nx, nz] = outN(d.e), m = lerp2(a, bb, d.t);
      let len = 4; for (let it = 0; it < 3; it++) len = Math.max(2, Math.min(11, (y - H(m[0] + nx * len, m[1] + nz * len)) * 9));
      const far = [m[0] + nx * len, m[1] + nz * len];
      ramp(far, [m[0] - nx * 0.3, m[1] - nz * 0.3], Math.min(y, H(...far) + 0.04), y, d.w + 0.1);
      sign('name', m[0] + nx * 0.16, y + 2.62, m[1] + nz * 0.16, nx, nz, 2.0, 0.4);
    }
    // fare gates (always open) just inside the platform doorway
    for (const d of cfg.doors.filter(q => q.gates)) {
      const a = ring[d.e], bb = ring[(d.e + 1) % n], [nx, nz, L] = outN(d.e), r = ryOf(bb[0] - a[0], bb[1] - a[1]);
      const ux = (bb[0] - a[0]) / L, uz = (bb[1] - a[1]) / L;
      const count = Math.floor(d.w / 1.35);
      for (let i = 0; i <= count; i++) {
        const s = d.t * L - count * 1.35 / 2 + i * 1.35, x = a[0] + ux * s - nx * 0.9, z = a[1] + uz * s - nz * 0.9;
        const rn = ryOf(nx, nz);
        box(1.1, 1.0, 0.24, x, y, z, C.silver, rn); box(1.16, 0.07, 0.28, x, y + 1.0, z, C.char, rn);
        box(0.12, 0.012, 0.12, x + nx * 0.4, y + 1.07, z + nz * 0.4, C.green, rn, 'glow');
        for (const side of [-1, 1]) if ((side < 0 && i > 0) || (side > 0 && i < count)) box(0.42, 0.55, 0.03, x + ux * side * 0.15 + nx * 0.18, y + 0.35, z + uz * side * 0.15 + nz * 0.18, 0x9fd4e0, rn);
        wallCollider([x - nx * 0.55, z - nz * 0.55], [x + nx * 0.55, z + nz * 0.55], y - 0.2, y + 1.1, 0.24);
      }
    }
    // benches, map and a ticket machine inside
    for (const [dx, dz] of cfg.props) {
      box(0.8, 1.75, 0.5, dx, y, dz, C.char, Math.PI / 2); sign('map', dx - o * 0.26, y + 0.6, dz, -o, 0, 0.6, 0.95);
      wallCollider([dx, dz - 0.4], [dx, dz + 0.4], y, y + 1.8, 0.5);
    }
  }
  // W: ring = (-10,34) (-10,44) (-11,57) (-5,57) (-4,34); edge 3 faces the platform
  house(574515791, 'W', { doors: [{ e: 0, t: 0.8, w: 2.4 }, { e: 2, t: 0.5, w: 2.4 }, { e: 4, t: 0.5, w: 2.4 }, { e: 3, t: 0.2, w: 6.5, gates: true }, { e: 3, t: 0.85, w: 5.4, gates: true }], props: [[-9.6, 50]] });
  // E: ring = (17,37) (16,57) (21,58) (22,47) (23,37); edge 0 faces the platform
  house(574515790, 'E', { doors: [{ e: 3, t: 0.14, w: 2.4 }, { e: 1, t: 0.55, w: 2.4 }, { e: 4, t: 0.5, w: 2.4 }, { e: 0, t: 0.15, w: 5.4, gates: true }, { e: 0, t: 0.8, w: 6, gates: true }], props: [[21.0, 53]] });

  // ================= lamp posts (at the OSM platform lamp points), cameras, departure boards
  const board = document.createElement('canvas'); board.width = 512; board.height = 320;
  const btx = new THREE.CanvasTexture(board); btx.colorSpace = THREE.SRGBColorSpace; btx.anisotropy = 8;
  const boardGeos = [];
  function departureBoard(k, x, y, z) {
    const w = 1.7, h = 0.56, v0 = k === 'W' ? 0.5 : 0, v1 = v0 + 0.5;
    box(w + 0.08, h + 0.08, 0.14, x, y - 0.04, z, C.dark);
    for (const s of [1, -1]) {
      const g = new THREE.PlaneGeometry(w, h); if (s < 0) g.rotateY(Math.PI);
      const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) > 0.5 ? v1 : v0);
      g.translate(x, y + h / 2, z + s * 0.076); boardGeos.push(g);
    }
  }
  for (const k of ['W', 'E']) {
    const e = EDGE[k], o = e.out, y = top[k];
    const zs = k === 'W' ? [-8.05, 3.16, 14.52, 27.12, 39.44, 50.67, 59.33] : [-6.81, 4.54, 16.03, 27.88, 40.68, 52.04, 60.64];
    const px = k === 'W' ? [1.52, 1.03, 0.34, -0.7, -1.32, -2.08, -2.63] : [17.11, 16.42, 15.79, 15.03, 14.2, 13.51, 12.88];
    zs.forEach((z, i) => {
      const x = px[i];
      box(0.4, 0.08, 0.4, x, y, z, C.pale); box(0.3, 0.14, 0.3, x, y + 0.08, z, C.silver);
      box(0.16, 5.5, 0.16, x, y, z, C.silver);
      for (const s of [-1, 1]) { // V arms with LED strip underneath
        const a = V(x, y + 5.35, z), b = V(x + s * 1.3, y + 5.75, z);
        bar(a, b, 0.11, C.pale);
        bar(a.clone().lerp(b, 0.2).setY(a.y + 0.4 * 0.2 - 0.07), a.clone().lerp(b, 0.98).setY(a.y + 0.4 * 0.98 - 0.07), 0.055, 0xfff6dd, 'glow');
      }
      box(0.22, 0.12, 0.22, x, y + 5.45, z, C.pale);
      colliders.addCircle(x, z, 0.2, y - 0.5, y + 5.5);
      if (i % 2 === 0) { // dome camera + PA horn
        bar(V(x, y + 3.9, z), V(x - o * 0.45, y + 3.9, z), 0.06, C.white);
        cyl(0.11, 0.09, x - o * 0.45, y + 3.8, z, C.white, 10);
        const g = new THREE.SphereGeometry(0.085, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2); g.translate(x - o * 0.45, y + 3.8, z); add('solid', g, C.dark);
        box(0.14, 0.14, 0.3, x, y + 3.3, z + 0.2, C.char);
      }
      if (i === 1 || i === 4) { // departure board hanging from an arm over the platform, toward the track
        const bx = x - o * 1.25;
        bar(V(x, y + 3.62, z), V(bx - o * 1.0, y + 3.62, z), 0.09, C.silver);
        bar(V(x, y + 4.7, z), V(bx - o * 0.9, y + 3.66, z), 0.025, C.steel);
        for (const s of [-0.6, 0.6]) bar(V(bx + s, y + 3.62, z), V(bx + s, y + 3.45, z), 0.035, C.steel);
        departureBoard(k, bx, y + 2.89, z);
      }
      if (i === 2 || i === 5) { sign('prio', x, y + 2.75, z + 0.09, 0, 1, 0.38, 0.38, 'atlas'); sign('prio', x, y + 2.75, z - 0.09, 0, -1, 0.38, 0.38); }
    });
  }

  // ================= between-track fence, station signs
  {
    const mid = z => { // midway between the two tracks
      const t = (pts) => xAt(pts, z);
      return (t([[10.0, -30], [7.9, -25], [6.4, -0.6], [4.6, 25.1], [3.4, 44.3], [1.9, 70.9]]) + t([[13.3, -25], [11.6, 2.9], [10.4, 21.9], [8.8, 44.6], [7.3, 70.7]])) / 2;
    };
    const z0 = -13, z1 = 63, n = Math.round((z1 - z0) / 2);
    const yt = level + 2.05;
    for (let i = 0; i <= n; i++) {
      const z = z0 + (z1 - z0) * i / n, x = mid(z), g = H(x, z);
      box(0.08, yt - g + 0.1, 0.08, x, g - 0.05, z, C.silver); box(0.26, 0.09, 0.26, x, g, z, C.conc);
      if (i < n) {
        const zb = z0 + (z1 - z0) * (i + 1) / n, xb = mid(zb), yb = H(xb, zb);
        quad('fence', 'meshG', V(x, g + 0.28, z), V(xb, yb + 0.28, zb), V(xb, yt, zb), V(x, yt, z));
        bar(V(x, yt, z), V(xb, yt, zb), 0.05, C.silver);
      }
    }
    wallCollider([mid(z0), z0], [mid(z1), z1], level - 1.5, level + 2.2, 0.12);
    for (const [k, key] of [['W', 'south'], ['E', 'north']]) {
      const o = EDGE[k].out;
      for (const z of k === 'W' ? [19, 45] : [9, 33]) {
        const x = mid(z) + o * 0.09;
        sign(key, x, top[k] + 1.0, z, o, -o * 0.07, 1.9, 0.46);
        sign('small', x, top[k] + 0.6, z + 3, o, -o * 0.07, 0.75, 0.18);
        sign('trespass', x, top[k] + 0.55, z - 7, o, -o * 0.07, 0.3, 0.42);
      }
    }
  }

  // ================= yellow gap posts, salt bins, grey equipment cabinets, signals
  for (const [k, za, zb] of [['W', 27, 34.5], ['E', 20, 27.5]]) {
    const e = EDGE[k], o = e.out, y = top[k], at = z => [xAt(e.t, z) + o * 0.12, z];
    for (let z = za; z <= zb + 0.01; z += 0.36) {
      const [x] = at(z);
      cyl(0.045, 1.08, x, y, z, C.yellow, 6); box(0.14, 0.05, 0.14, x, y, z, C.yellow);
      box(0.012, 0.1, 0.06, x + o * 0.046, y + 0.78, z, C.red);
    }
    bar(V(at(za)[0], y + 0.1, za), V(at(zb)[0], y + 0.1, zb), 0.05, C.yellow);
    wallCollider(at(za), at(zb), y - 0.1, y + 1.1, 0.14);
  }
  const bin = (k, z) => {
    const y = top[k], x = xAt(EDGE[k].b, z) - EDGE[k].out * 0.55;
    box(0.62, 0.62, 0.8, x, y, z, C.yellow); box(0.7, 0.14, 0.88, x, y + 0.62, z, 0xf7cc2a); box(0.5, 0.1, 0.7, x, y + 0.76, z, 0xf7cc2a);
    colliders.addCircle(x, z, 0.45, y - 0.2, y + 1);
  };
  bin('W', 13); bin('W', 33); bin('E', -7); bin('E', 33);
  const cabinet = (k, z, off) => {
    const y = top[k], o = EDGE[k].out, x = xAt(EDGE[k].b, z) - o * off;
    box(0.55, 2.0, 0.85, x, y, z, C.silver); box(0.6, 0.1, 0.9, x, y + 2.0, z, C.pale);
    box(0.02, 0.6, 0.3, x - o * 0.28, y + 1.05, z, C.dark); box(0.02, 0.1, 0.1, x - o * 0.29, y + 1.45, z, 0xff3020, 0, 'glow');
    wallCollider([x, z - 0.42], [x, z + 0.42], y - 0.2, y + 2.1, 0.55);
  };
  cabinet('W', 29, 0.5); cabinet('W', -11.6, 0.55); cabinet('E', 30, 0.5); cabinet('E', -11.2, 0.55);
  const signal = (x, z, face) => {
    const g = H(x, z);
    cyl(0.07, 3.4, x, g, z, C.silver); box(0.36, 0.9, 0.24, x, g + 3.2, z, C.dark);
    box(0.17, 0.17, 0.03, x, g + 3.75, z + face * 0.13, 0xff2418, 0, 'glow'); box(0.17, 0.17, 0.03, x, g + 3.4, z + face * 0.13, 0x203020);
    sign('speed', x, g + 1.9, z + face * 0.1, 0, face, 0.6, 0.6, 'atlas', true);
    colliders.addCircle(x, z, 0.15, g - 0.5, g + 4);
  };
  signal(5.0, -18, 1); signal(13.2, 68, -1); signal(15.5, -20, 1); signal(-1.2, 68, -1);

  // ================= art piece behind the east platform (ref: Carleton_station_platform, _1904): a row of full grey rings
  // on tall poles, all threaded on one level beam, with solid red crescents / segments filling parts of each ring.
  {
    const e = EDGE.E, y = top.E, N = 10, zA = 14.5, zB = 42, R = 1.3;
    const beamY = y + 4.7, // the south end steps in toward the platform to stay clear of the entrance canopy
    pos = z => [xAt(e.b, z) - 0.3 - 0.65 * Math.max(0, Math.min(1, (z - 31) / 5)), z], step = (zB - zA) / (N - 1);
    const ALU = 0x99a1a9, D = Math.PI / 180;
    // flat red plate in the ring plane (y-z, facing +-x). u runs north -> south, v up, both in ring radii.
    const plate = (shape, x, z) => {
      const g = new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false, curveSegments: seg * 2 });
      g.translate(0, 0, -0.025); g.rotateY(-Math.PI / 2); g.translate(x, beamY, z); add('solid', g, C.red);
    };
    const r = R - 0.06;
    const crescent = side => { // solid C: outer edge hugs the ring, inner edge is a smaller bite
      const sh = new THREE.Shape(), a0 = side > 0 ? -90 * D : 90 * D;
      sh.absarc(0, 0, r, a0, a0 + 180 * D, false);
      sh.absellipse(0, 0, r * 0.42, r, a0 + 180 * D, a0, true);
      return sh;
    };
    const segment = (a0, a1) => { // quarter band
      const sh = new THREE.Shape();
      sh.absarc(0, 0, r, a0 * D, a1 * D, false); sh.absarc(0, 0, r * 0.45, a1 * D, a0 * D, true);
      return sh;
    };
    for (let i = 0; i < N; i++) {
      const z = zA + step * i, [x] = pos(z), up = beamY + R + 1.25 + (i % 2) * 0.25;
      // pole, stepping down to a slimmer stub above the ring
      cyl(0.095, up - y - 0.45, x + 0.12, y, z, C.pale, seg);
      cyl(0.05, 0.45, x + 0.12, up - 0.45, z, C.pale, 6);
      box(0.34, 0.06, 0.34, x + 0.12, y, z, C.silver);
      colliders.addCircle(x + 0.12, z, 0.16, y - 0.5, y + 6);
      // full ring, centred beside its pole so the pole crosses it
      const rz = z + (i % 2 ? -0.45 : 0.45);
      const ring = new THREE.TorusGeometry(R, 0.085, 6, seg * 5); ring.rotateY(Math.PI / 2); ring.translate(x, beamY, rz); add('solid', ring, ALU);
      if (i === N - 1) { plate(segment(5, 90), x, rz); plate(segment(185, 270), x, rz); }
      else plate(crescent(i % 3 === 2 ? -1 : 1), x, rz);
    }
    const run = [zA - 1.3, 31, 36, zB + 1.3];
    for (let i = 0; i < run.length - 1; i++) bar(V(pos(run[i])[0], beamY, run[i]), V(pos(run[i + 1])[0], beamY, run[i + 1]), 0.13, ALU);
  }

  // ================= merge + materials
  const atlas = atlasTexture();
  const mats = {
    solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25 }),
    atlas: new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.75, metalness: 0, alphaTest: 0.5 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xa9c6c8, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6 }),
    fence: new THREE.MeshStandardMaterial({ map: atlas, color: 0xb4bac0, roughness: 0.6, metalness: 0.3, transparent: true, alphaTest: 0.04, depthWrite: false, side: THREE.DoubleSide }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    conc: new THREE.MeshStandardMaterial(pbr('concrete', { color: 0xa9aca9, roughness: 0.85 })),
  };
  const group = new THREE.Group(); group.name = 'station';
  let tris = 0;
  const mesh = (geo, mat, name) => {
    const m = new THREE.Mesh(geo, mat); m.name = 'station-' + name; m.matrixAutoUpdate = false; group.add(m);
    tris += geo.attributes.position.count / 3; return m;
  };
  for (const [k, list] of Object.entries(G)) {
    if (!list.length) continue;
    const geo = mergeGeometries(list, false); if (!geo) { console.error('station: merge failed', k); continue; }
    const m = mesh(geo, mats[k], k);
    m.castShadow = k === 'solid'; m.receiveShadow = k === 'solid' || k === 'conc' || k === 'atlas';
    list.forEach(g => g.dispose());
  }
  const bg = mergeGeometries(boardGeos, false);
  const boardMesh = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ map: btx, toneMapped: false })); boardMesh.name = 'station-boards'; group.add(boardMesh); tris += bg.index.count / 3;
  scene.add(group);

  // departure boards. A16 may set ctx.station.eta = { W: seconds, E: seconds }; otherwise a simple timetable runs.
  const g2 = board.getContext('2d');
  let last = -1;
  const draw = t => {
    const eta = ctx.station.eta, now = new Date();
    const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    for (const [k, row, dest, off] of [['W', 0, 'Limebank', 95], ['E', 1, 'Bayview', 275]]) {
      const first = eta[k] ?? (360 - ((t + off) % 360)), y0 = row * 160;
      g2.fillStyle = '#07090a'; g2.fillRect(0, y0, 512, 160);
      g2.textBaseline = 'middle'; g2.font = `600 40px ${FONT}`;
      [first, first + 360].forEach((s, i) => {
        g2.fillStyle = '#ffd9a0'; g2.textAlign = 'left'; g2.fillText(`2  ${dest}`, 18, y0 + 34 + i * 48);
        g2.textAlign = 'right'; g2.fillText(s < 30 ? 'DUE' : `${Math.ceil(s / 60)} min`, 494, y0 + 34 + i * 48);
      });
      g2.textAlign = 'center'; g2.font = `500 30px ${FONT}`; g2.fillStyle = '#e8ecef'; g2.fillText(`Carleton  ${clock}`, 256, y0 + 132);
    }
    btx.needsUpdate = true;
  };
  ctx.station = { eta: {}, platforms: top, level, group, triangles: Math.round(tris), meshes: group.children.length };
  draw(0);
  ctx.onUpdate((dt, t) => {
    const s = Math.floor(t / 2);
    if (s === last) return; last = s;
    const p = ctx.camera.position;
    group.visible = Math.hypot(p.x - 6, p.z - 24) < 750;
    if (group.visible) draw(t);
  });
}
