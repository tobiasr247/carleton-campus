// A7: east/south landmarks - Nicol, Richcraft, Canal, Nideyinan (unicentre), Mackenzie, Minto CASE.
// Built on the real OSM footprints. Facades = per-edge quads with shared canvas textures (1 tile = 1 bay x 1 floor).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const claims = ['nicol', 'richcraft', 'canal', 'unicentre', 'mackenzie', 'minto'];

// ---------- textures (cached, shared) ----------
const texCache = new Map();
function tile(o) {
  const key = JSON.stringify(o);
  if (texCache.has(key)) return texCache.get(key);
  const S = 128, W = o.w || S, H = o.h || S;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = o.wall; g.fillRect(0, 0, W, H);
  if (o.brick) { // mortar courses
    g.strokeStyle = o.mortar || 'rgba(0,0,0,0.13)'; g.lineWidth = 1;
    for (let y = 0; y < H; y += 5) { g.beginPath(); g.moveTo(0, y + .5); g.lineTo(W, y + .5); g.stroke(); }
    for (let y = 0, r = 0; y < H; y += 5, r++) for (let x = (r % 2) * 8; x < W; x += 16) { g.beginPath(); g.moveTo(x + .5, y); g.lineTo(x + .5, y + 5); g.stroke(); }
  }
  if (o.louver) { g.strokeStyle = o.louver; g.lineWidth = 1.5; for (let y = 4; y < H; y += 7) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); } }
  // window rect in fractions (x0,y0,x1,y1)
  const [x0, y0, x1, y1] = o.win.map((v, i) => v * (i % 2 ? H : W));
  if (o.frame) { g.fillStyle = o.frame; g.fillRect(x0 - 2, y0 - 2, x1 - x0 + 4, y1 - y0 + 4); }
  const gr = g.createLinearGradient(0, y0, 0, y1);
  gr.addColorStop(0, o.glass); gr.addColorStop(1, o.glass2 || o.glass);
  g.fillStyle = gr; g.fillRect(x0, y0, x1 - x0, y1 - y0);
  g.fillStyle = 'rgba(255,255,255,0.14)'; // sky reflection streak
  g.beginPath(); g.moveTo(x0, y1); g.lineTo(x0 + (x1 - x0) * .45, y0); g.lineTo(x0 + (x1 - x0) * .65, y0); g.lineTo(x0 + (x1 - x0) * .2, y1); g.fill();
  if (o.mull) { // vertical mullions (n sub-panes) + transom
    g.fillStyle = o.frame || '#3b4650';
    const n = o.mull;
    for (let i = 1; i < n; i++) g.fillRect(x0 + (x1 - x0) * i / n - 1, y0, 2, y1 - y0);
    if (o.transom) g.fillRect(x0, y0 + (y1 - y0) * o.transom - 1, x1 - x0, 2);
    g.fillRect(x0 - 1, y0, 2, y1 - y0); g.fillRect(x1 - 1, y0, 2, y1 - y0);
  }
  if (o.sill) { g.fillStyle = o.sill; g.fillRect(x0 - 3, y1, x1 - x0 + 6, 3); }
  if (o.pier) { g.fillStyle = o.pier; g.fillRect(0, 0, o.pierW || 10, H); g.fillRect(W - (o.pierW || 10), 0, o.pierW || 10, H); }
  if (o.band) { g.fillStyle = o.band; g.fillRect(0, H - (o.bandH || 5), W, o.bandH || 5); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  texCache.set(key, t); return t;
}
const matCache = new Map();
function mat(o, rough = 0.85, metal = 0) {
  const key = JSON.stringify(o) + rough;
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ map: tile(o), roughness: rough, metalness: metal, emissive: 0xffffff, emissiveMap: tile(o), emissiveIntensity: 0.14 }));
  return matCache.get(key);
}
const plain = (hex, rough = 0.9, metal = 0) => {
  const key = 'p' + hex + rough + metal;
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal }));
  return matCache.get(key);
};

const dbl = (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
// facade types: bay width (m) and material
const F = {
  // glass curtain wall: full-width panes, dark spandrel at floor bottom
  glass: { bay: 1.5, m: () => mat({ wall: '#5d6b75', win: [0.03, 0.04, 0.97, 0.74], glass: '#a9cad6', glass2: '#7fa3b0', mull: 1, frame: '#4a5560', band: '#4a5560' }, 0.25, 0.15) },
  glassWarm: { bay: 1.5, m: () => mat({ wall: '#59606a', win: [0.03, 0.04, 0.97, 0.78], glass: '#a9cad6', glass2: '#7fa3b0', mull: 1, frame: '#5b6670', band: '#5b6670' }, 0.3, 0.1) },
  // storefront / ground-floor glazing (full height)
  shop: { bay: 3, m: () => mat({ wall: '#6c7a84', win: [0.04, 0.08, 0.96, 0.96], glass: '#a9cad6', glass2: '#7fa3b0', mull: 2, transom: 0.3, frame: '#4a5560' }, 0.3, 0.15) },
  shopBrick: { bay: 4, m: () => mat({ wall: '#8a4b3a', brick: 1, win: [0.14, 0.08, 0.86, 0.96], glass: '#a9cad6', glass2: '#7fa3b0', mull: 2, transom: 0.3, frame: '#4a5560', pier: '#b4b0a6', pierW: 10 }, 0.4, 0.05) },
  // brick with punched windows
  brick: { bay: 3.2, m: () => mat({ wall: '#8a4b3a', brick: 1, win: [0.22, 0.22, 0.78, 0.80], glass: '#8fb2c0', glass2: '#6f94a2', frame: '#cfc8b8', mull: 2, sill: '#b4b0a6' }) },
  brickRed: { bay: 3.2, m: () => mat({ wall: '#9a5a45', brick: 1, win: [0.2, 0.2, 0.8, 0.82], glass: '#8fb2c0', glass2: '#6f94a2', frame: '#6c7278', mull: 2, sill: '#c2b8a3' }) },
  // brick with horizontal ribbon windows and stone bands
  ribbonBrick: { bay: 3.4, m: () => mat({ wall: '#8a4b3a', brick: 1, win: [0.0, 0.3, 1.0, 0.75], glass: '#8fb2c0', glass2: '#6f94a2', frame: '#6c7278', mull: 3, band: '#c2b8a3' }) },
  // 1960s concrete frame: piers + brick infill + recessed window
  concrete: { bay: 3.6, m: () => mat({ wall: '#b4b0a6', win: [0.17, 0.25, 0.83, 0.74], glass: '#8fb2c0', glass2: '#6f94a2', frame: '#8f8c84', mull: 2, pier: '#a6a299', pierW: 9, band: '#9d998f' }, 0.95) },
  concreteBrick: { bay: 3.6, m: () => mat({ wall: '#7a4535', brick: 1, mortar: 'rgba(0,0,0,0.18)', win: [0.2, 0.28, 0.8, 0.74], glass: '#8fb2c0', glass2: '#6f94a2', frame: '#b4b0a6', mull: 2, pier: '#b4b0a6', pierW: 11, band: '#b4b0a6' }) },
  metal: { bay: 2.4, m: () => mat({ wall: '#6c7278', win: [0.08, 0.2, 0.92, 0.78], glass: '#a9cad6', glass2: '#7fa3b0', frame: '#4a5560', mull: 2, band: '#8a9096' }, 0.4, 0.3) },
  // Nicol: glass panes between vertical warm bronze/timber-toned fins (photo: nicol-building-800x600-1)
  fin: { bay: 1.6, m: () => mat({ wall: '#a98f78', win: [0.2, 0.0, 0.8, 1.0], glass: '#c3d6df', glass2: '#8fb0c0', frame: '#a98f78', mull: 1 }, 0.3, 0.1) },
  // Nicol ground floor: clear glazing, fins thinner
  finGf: { bay: 2.4, m: () => mat({ wall: '#a98f78', win: [0.06, 0.04, 0.94, 0.96], glass: '#d0dfe5', glass2: '#6f8f9d', frame: '#a98f78', mull: 2, transom: 0.2 }, 0.25, 0.1) },
  // Richcraft: blue-green curtain wall with fine light mullions; dark grey-purple brick wings; dark louvred top storey
  rcGlass: { bay: 2.4, m: () => mat({ wall: '#8fb0c8', win: [0.02, 0.03, 0.98, 0.97], glass: '#a4c4da', glass2: '#7fa3be', mull: 4, frame: '#ffffff', band: '#b9c6cf', bandH: 6 }, 0.22, 0.2) },
  rcBrick: { bay: 5, m: () => mat({ wall: '#5d5864', brick: 1, mortar: 'rgba(0,0,0,0.12)', win: [0.1, 0.32, 0.9, 0.7], glass: '#a4c4da', glass2: '#7fa3be', frame: '#dfe3e5', mull: 4 }, 0.85) },
  darkLouver: { bay: 3, m: () => mat({ wall: '#625d69', louver: 'rgba(255,255,255,0.1)', win: [0.45, 0.4, 0.55, 0.45], glass: '#625d69', frame: null }, 0.7, 0.2) },
  // Canal: pale grey-blue glass/metal base, purple-brown brick ribbon windows above, grey metal-panel top
  glassLight: { bay: 1.8, m: () => mat({ wall: '#9aa6ae', win: [0.03, 0.1, 0.97, 0.9], glass: '#bcd6dc', glass2: '#8fb3bf', mull: 2, frame: '#8a949b', band: '#8a949b' }, 0.25, 0.2) },
  canalBrick: { bay: 4.2, m: () => mat({ wall: '#6f6a78', brick: 1, mortar: 'rgba(0,0,0,0.14)', win: [0.08, 0.3, 0.92, 0.72], glass: '#b4cad8', glass2: '#86a4b8', frame: '#e8ecee', mull: 3 }, 0.85) },
  metalTop: { bay: 3, m: () => mat({ wall: '#aeb4b8', louver: 'rgba(60,70,80,0.35)', win: [0.45, 0.4, 0.55, 0.45], glass: '#aeb4b8', frame: null }, 0.45, 0.3) },
  // Minto CASE: dark tinted glass grid + dark brown-grey brick with narrow ribbon windows
  darkGlass: { bay: 1.8, m: () => mat({ wall: '#2f353b', win: [0.03, 0.04, 0.97, 0.96], glass: '#5f6d78', glass2: '#38434c', mull: 1, frame: '#1f2327', band: '#1f2327', bandH: 4 }, 0.2, 0.3) },
  mintoBrick: { bay: 4, m: () => mat({ wall: '#5b4e4d', brick: 1, mortar: 'rgba(0,0,0,0.22)', win: [0.12, 0.36, 0.88, 0.58], glass: '#4a545c', glass2: '#2f383f', frame: '#1f2327', mull: 2 }, 0.9) },
  // Mackenzie: iron-spot brick, wide concrete slab edges, narrow inset vertical windows
  mackBrick: { bay: 2.6, m: () => mat({ wall: '#8c4a3c', brick: 1, mortar: 'rgba(0,0,0,0.18)', win: [0.4, 0.1, 0.6, 0.8], glass: '#8fb2c0', glass2: '#6f94a2', frame: '#3c3a3a', band: '#e4e0d6', bandH: 18 }, 0.9) },
  // Nideyinan: brown brick with board-formed concrete columns
  // dark iron-spot brick, deep ribbon windows under concrete spandrels, board-formed concrete piers (photos: UniversityCentre_Carleton_2019, nideyinan-800x600-1)
  uniBrick: { bay: 3.6, m: () => mat({ wall: '#5e4a45', brick: 1, mortar: 'rgba(0,0,0,0.2)', win: [0.0, 0.3, 1.0, 0.62], glass: '#46525a', glass2: '#2f3a41', frame: '#2a2a2a', mull: 4, pier: '#9d998f', pierW: 8, band: '#a8a499', bandH: 7 }, 0.9) },
  // 2000s additions: pale grey block with tall glazed stair bays
  uniBlock: { bay: 3.0, m: () => mat({ wall: '#9ea2a2', brick: 1, mortar: 'rgba(0,0,0,0.1)', win: [0.35, 0.3, 0.65, 0.7], glass: '#6f8794', glass2: '#4f6674', frame: '#d7dadb' }, 0.85) },
  uniGlass: { bay: 2.0, m: () => mat({ wall: '#7f939e', win: [0.03, 0.02, 0.97, 0.98], glass: '#9dbccb', glass2: '#6f93a6', mull: 1, frame: '#c8d0d4' }, 0.25, 0.2) },
  plainBrick: { bay: 4, m: () => mat({ wall: '#8a4b3a', brick: 1, win: [0.46, 0.4, 0.54, 0.46], glass: '#8a4b3a', frame: null }) },
};

// ---------- helpers ----------
const signedArea = (r) => { let a = 0; for (let i = 0; i < r.length; i++) { const [x0, z0] = r[i], [x1, z1] = r[(i + 1) % r.length]; a += x0 * z1 - x1 * z0; } return a / 2; };
function pointIn(r, x, z) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; }
function wallQuad(p0, p1, y0, y1, uLen, v0, v1, outwardFlip) {
  const g = new THREE.BufferGeometry();
  const pos = [p0[0], y0, p0[1], p1[0], y0, p1[1], p1[0], y1, p1[1], p0[0], y1, p0[1]];
  const uv = [0, v0, uLen, v0, uLen, v1, 0, v1];
  const idx = outwardFlip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}
function box(w, h, d, x, y, z, rotY = 0) {
  const g = new THREE.BoxGeometry(w, h, d); g.rotateY(rotY); g.translate(x, y + h / 2, z); return g;
}

function addTo(bucket, key, geo) { (bucket.get(key) || bucket.set(key, []).get(key)).push(geo); }

// ---------- generic building constructor ----------
// spec: { facade(edgeIdx, edge) -> facade key | {up, gf}, floors, gf, parapet, roof, extras(ctx2) }
function buildBuilding(b, spec, gbucket, env) {
  const { terrain, floors, colliders } = env;
  const bucket = new Map(); // geometry in building-local y (0 = base); flushed to gbucket translated by base
  const ring = b.outer.slice();
  if (ring.length > 2 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]) ring.pop();
  const base = terrain.minUnder(ring); // lowest ground under the footprint: floor level
  const ccw = signedArea(ring) > 0; // x,z area sign; outward normal flips by this
  const levels = spec.levels || b.levels || Math.round(b.height / 4);
  const H = b.height, fh = H / levels;
  const edges = ring.map((p, i) => { const q = ring[(i + 1) % ring.length]; const dx = q[0] - p[0], dz = q[1] - p[1]; return { i, p, q, len: Math.hypot(dx, dz), dx, dz }; });
  const longest = [...edges].sort((a, b) => b.len - a.len);
  const ctx2 = { ring, edges, longest, H, fh, levels, ccw, terrain, base };
  // optional passage (e.g. Richcraft building_passage): corridor frame in local (u along, v across) coordinates
  const PS = spec.passage;
  let pf = null;
  if (PS) {
    // buildings.js adds a solid footprint collider for every building, claimed or not: drop it, the passage code below adds the real ones
    const ps = colliders.polys; for (let i = ps.length - 1; i >= 0; i--) if (ps[i].ring === b.outer) ps.splice(i, 1);
    const [ax, az] = PS.a, [bx, bz] = PS.b, L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
    pf = { hall: PS.hall, ax, az, L, ux, uz, nx: -uz, nz: ux, half: PS.half, yP: PS.yP ?? base, soffit: (PS.yP ?? base) - base + PS.clear };
    ctx2.pass = pf;
  }
  const uv = (pt) => [(pt[0] - pf.ax) * pf.ux + (pt[1] - pf.az) * pf.uz, (pt[0] - pf.ax) * pf.nx + (pt[1] - pf.az) * pf.nz];
  for (const e of edges) {
    if (e.len < 0.3) continue;
    // split the edge where it crosses the corridor
    let segs = [[0, 1, false]];
    if (pf) {
      const [u0, v0] = uv(e.p), [u1, v1] = uv(e.q);
      let t0 = 0, t1 = 1;
      const clip = (c0, c1, lo, hi) => { // restrict t so lo <= c0+(c1-c0)t <= hi
        const d = c1 - c0;
        if (Math.abs(d) < 1e-9) { if (c0 < lo || c0 > hi) { t0 = 1; t1 = 0; } return; }
        let ta = (lo - c0) / d, tb = (hi - c0) / d; if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      };
      clip(v0, v1, -pf.half, pf.half); clip(u0, u1, -3, pf.L + 3);
      if (t1 - t0 > 0.02 && (t1 - t0) * e.len > 0.5) segs = [[0, t0, false], [t0, t1, true], [t1, 1, false]];
    }
    for (const [ta, tb, cut] of segs) {
      const len = e.len * (tb - ta); if (len < 0.05) continue;
      const se = { i: e.i, p: [e.p[0] + e.dx * ta, e.p[1] + e.dz * ta], q: [e.p[0] + e.dx * tb, e.p[1] + e.dz * tb], dx: e.dx * (tb - ta), dz: e.dz * (tb - ta), len };
      const sel = spec.facade(e, ctx2);
      const upKey = typeof sel === 'string' ? sel : sel.up, gfKey = typeof sel === 'string' ? (spec.gf || upKey) : (sel.gf || upKey);
      const flip = !ccw ? false : true;
      if (len < 2.5 && !cut) { addTo(bucket, 'plain:' + (spec.wall || '#b4b0a6'), wallQuad(se.p, se.q, 0, H, 1, 0, 1, flip)); continue; }
      const fu = F[upKey], fg = F[gfKey];
      const nu = Math.max(1, Math.round(len / fu.bay)), ng = Math.max(1, Math.round(len / fg.bay));
      const topKey = typeof sel === 'string' ? null : sel.top;
      const lowN = Math.min(spec.lowFloors ?? 1, levels), topN = topKey && levels > lowN + 1 ? 1 : 0, midN = levels - lowN - topN;
      if (!cut) {
        // plinth/skirt: from ~1 m below base down to the lowest ground along this edge (shows on the downhill side)
        let gmin = base;
        for (let k = 0; k <= 6; k++) { const t = k / 6, px = se.p[0] + se.dx * t, pz = se.p[1] + se.dz * t; const o = outward(se, ctx2, t, 0.6); gmin = Math.min(gmin, terrain.heightAt(px, pz), terrain.heightAt(o.x, o.z)); }
        const skirtBot = Math.min(-1, gmin - base - 0.3);
        if (spec.skirtFacade && skirtBot < -1.5) addTo(bucket, 'f:' + spec.skirtFacade, wallQuad(se.p, se.q, skirtBot, 0, nu, skirtBot / fh, 0, flip)); // tall downhill face: continue the facade down
        else addTo(bucket, 'plinth', wallQuad(se.p, se.q, skirtBot, 0.0, 1, 0, 1, flip));
      }
      const y0 = cut ? pf.soffit : 0; // above the passage opening
      const lowTop = lowN * fh;
      if (y0 < lowTop - 0.05) addTo(bucket, 'f:' + gfKey, wallQuad(se.p, se.q, y0, lowTop, ng, y0 / fh, lowN, flip));
      const mid0 = Math.max(lowTop, y0);
      if (midN > 0) addTo(bucket, 'f:' + upKey, wallQuad(se.p, se.q, mid0, (lowN + midN) * fh, nu, mid0 / fh, lowN + midN, flip));
      if (topN) addTo(bucket, 'f:' + topKey, wallQuad(se.p, se.q, (levels - 1) * fh, H, Math.max(1, Math.round(len / F[topKey].bay)), 0, 1, flip));
    }
  }
  if (pf) buildPassage(pf, ring, bucket, base, terrain, colliders, H, floors);
  // roof
  const shape = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
  const rg = new THREE.ShapeGeometry(shape); rg.rotateX(-Math.PI / 2); rg.translate(0, H + 0.02, 0);
  addTo(bucket, 'roof', rg);
  // parapet + cornice
  const par = spec.parapet ?? 0.9;
  for (const e of edges) {
    if (e.len < 0.5) continue;
    const mx = (e.p[0] + e.q[0]) / 2, mz = (e.p[1] + e.q[1]) / 2, ang = -Math.atan2(e.dz, e.dx);
    addTo(bucket, 'trim', box(e.len + 0.3, par, 0.4, mx, H, mz, ang));
  }
  // mechanical boxes inside the footprint
  let cx = 0, cz = 0; ring.forEach(p => { cx += p[0]; cz += p[1]; }); cx /= ring.length; cz /= ring.length;
  const mech = spec.mech || [[0, 0, 8, 3.2, 6], [10, 6, 5, 2.4, 4]];
  mech.forEach(([ox, oz, w, h, d], k) => {
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1], [0, 0]]) {
      const x = cx + ox * (sx || 1) * (k ? 1 : 1), z = cz + oz * (sz || 1);
      const ok = [[w, d], [-w, d], [w, -d], [-w, -d]].every(([a, c]) => pointIn(ring, x + a / 2, z + c / 2));
      if (ok) { addTo(bucket, 'mech', box(w, h, d, x, H, z)); addTo(bucket, 'mechTop', box(w * 0.5, 0.8, d * 0.5, x, H + h, z)); break; }
    }
  });
  // glazed entrance bays (doors + canopy) on the longest faces
  // spec.entrances = [[edgeIndex, t], ...] (from path adjacency + photos); fallback = longest faces
  const nE = spec.entr ?? 3;
  const entr = spec.entrances ? spec.entrances.map(([i, t]) => [edges[i], t]) : longest.filter(e => e.len > 9).slice(0, nE).map(e => [e, 0.5]);
  entr.forEach(([e, t], k) => {
    const o = outward(e, ctx2, t, 0.12);
    const at = (d) => { const q = outward(e, ctx2, t, d); return terrain.heightAt(q.x, q.z); };
    const W = 4.4, RISE = 0.17, RUN = 0.32, LAND = 3.0;
    // floor level at the door: base, or the local ground if that is higher
    const doorY = Math.max(base, at(0.3)), dr = doorY - base;
    let n = 0, gEnd = at(LAND + 0.3);
    if (doorY - gEnd > 0.5) { // door stands well above the ground out front -> landing + steps
      n = Math.ceil((doorY - gEnd) / RISE); gEnd = at(LAND + n * RUN + 0.3);
      n = Math.max(1, Math.ceil((doorY - gEnd) / RISE));
      const rise = (doorY - gEnd) / n;
      const gl = (d) => outward(e, ctx2, t, d);
      const quad = (d0, d1) => { const hw = W / 2, a = gl(d0), c = gl(d1); const px = -a.nz * hw, pz = a.nx * hw; const px2 = -c.nz * hw, pz2 = c.nx * hw;
        return [[a.x + px, a.z + pz], [c.x + px2, c.z + pz2], [c.x - px2, c.z - pz2], [a.x - px, a.z - pz]]; };
      const sink = Math.max(0.3, doorY - gEnd + 0.3);
      // landing (solid down to the ground)
      const lo = gl(LAND / 2 + 0.05);
      addTo(bucket, 'step', box(W, sink + 0.0, LAND, lo.x, dr - sink, lo.z, o.ang));
      floors.push({ ring: quad(0.05, LAND + 0.05), heightAt: () => doorY, kind: 'plaza' });
      for (let i = 1; i <= n; i++) { // step i: top at doorY - i*rise
        const top = doorY - i * rise, c = gl(LAND + (i - 0.5) * RUN);
        addTo(bucket, 'step', box(W, top - (gEnd - 0.3), RUN, c.x, top - (gEnd - 0.3) > 0 ? gEnd - 0.3 - base : 0, c.z, o.ang));
      }
      const d0 = LAND + 0.05, d1 = LAND + n * RUN, s0 = gl(d0);
      const ux = gl(d1).x - s0.x, uz = gl(d1).z - s0.z, ul = Math.hypot(ux, uz) || 1;
      floors.push({ ring: quad(d0, d1), kind: 'stairs', heightAt: (x, z) => { const f = Math.min(1, Math.max(0, ((x - s0.x) * ux + (z - s0.z) * uz) / (ul * ul))); return doorY + (gEnd + rise * 0.0 - doorY) * f; } });
      for (const sgn of [-1, 1]) { // low side walls
        const w0 = gl(0.05), w1 = gl(LAND + n * RUN), px = -o.nz * (W / 2 + 0.1) * sgn, pz = o.nx * (W / 2 + 0.1) * sgn;
        const mx = (w0.x + w1.x) / 2 + px, mz = (w0.z + w1.z) / 2 + pz, L = LAND + n * RUN;
        addTo(bucket, 'step', box(L, 0.5 + sink, 0.2, mx, dr - sink, mz, o.ang));
      }
    }
    addTo(bucket, 'door', box(3.6, 3.0, 0.2, o.x, dr, o.z, o.ang));
    addTo(bucket, 'doorFrame', box(4.0, 0.5, 0.35, o.x, dr + 3.0, o.z, o.ang));
    if (k > 0 || spec.entrances) canopy(e, ctx2, bucket, t, 6, 2.8, 3.6, dr, n ? 0 : Math.min(0, at(2.2) - doorY));
    ctx2.doors = (ctx2.doors || []).concat([{ x: o.x, z: o.z, doorY, ground: at(LAND + 1), steps: n }]);
  });
  if (spec.extras) spec.extras(ctx2, bucket);
  for (const [key, geos] of bucket) for (const g of geos) { g.translate(0, base, 0); addTo(gbucket, key, g); }
  if (!ring.passageDone) colliders.addPolygon(ring, base - 1.2, base + H + 1);
  ctx2.base = base;
  return ctx2;
}

// passage through a building: walls, soffit with lights, road + sidewalks, colliders (absolute y) + the P16 garage hall
const clipBy = (poly, f) => { // keep the part of poly where f(p) >= 0 (f linear)
  const res = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], fa = f(a), fb = f(b);
    if (fa >= 0) res.push(a);
    if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); res.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return res;
};
function stripeTex() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 24; const g = c.getContext('2d');
  g.fillStyle = '#e2b814'; g.fillRect(0, 0, 1024, 24); g.fillStyle = '#1b1b1b';
  for (let x = -24; x < 1024; x += 64) { g.beginPath(); g.moveTo(x, 24); g.lineTo(x + 24, 24); g.lineTo(x + 48, 0); g.lineTo(x + 24, 0); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function buildPassage(pf, ring, bucket, base, terrain, colliders, H, floors) {
  const { ax, az, ux, uz, nx, nz, half, yP, soffit, L, hall } = pf;
  const P = (u, v) => [ax + ux * u + nx * v, az + uz * u + nz * v];
  const uOf = (p) => (p[0] - ax) * ux + (p[1] - az) * uz, vOf = (p) => (p[0] - ax) * nx + (p[1] - az) * nz;
  // interior extent along u: where the corridor centreline / sides are inside the footprint
  let u0 = null, u1 = null;
  for (let u = -3; u <= L + 3; u += 0.25) if (pointIn(ring, ...P(u, 0))) { if (u0 === null) u0 = u; u1 = u; }
  if (u0 === null) return;
  u0 -= 1.2; u1 += 1.2;
  const rel = yP - base, rot = -Math.atan2(uz, ux);
  const bx = (w, h, d, u, v, y) => { const [x, z] = P(u, v); return box(w, h, d, x, y, z, rot); };
  const quad = (pts, y, up) => { const g = new THREE.BufferGeometry(); const pos = []; pts.forEach(([x, z]) => pos.push(x, y, z));
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(up ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]); g.computeVertexNormals(); return g; };
  const rect = (a0, a1, b0, b1, y, key, up = true) => addTo(bucket, key, quad([P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1)], y, up));
  const strip = (v0, v1, y, key, up) => addTo(bucket, key, quad([P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)], y, up));
  // road + sidewalks + kerbs
  strip(-4.2, 4.2, rel + 0.14, 'asphalt', true);
  strip(-half, -4.2, rel + 0.2, 'walk', true); strip(4.2, half, rel + 0.2, 'walk', true);
  const kerb = (v) => addTo(bucket, 'walk', bx(u1 - u0, 0.14, 0.15, (u0 + u1) / 2, v, rel + 0.1));
  kerb(-4.3); kerb(4.3);
  // side walls (dark concrete) and soffit; the +v wall is open where the garage hall begins
  for (const sgn of [-1, 1]) {
    if (sgn > 0 && hall) {
      for (const [a, b, y0, y1] of [[u0, hall.o0, rel, soffit], [hall.o1, u1, rel, soffit], [hall.o0, hall.o1, rel + hall.oh, soffit]])
        addTo(bucket, 'passWall', wallQuad(P(a, half), P(b, half), y0, y1, 1, 0, 1, true));
    } else addTo(bucket, 'passWall', wallQuad(P(u0, sgn * half), P(u1, sgn * half), rel, soffit, 1, 0, 1, sgn > 0));
  }
  addTo(bucket, 'soffit', quad([P(u0, -half), P(u1, -half), P(u1, half), P(u0, half)], soffit - 0.02, false));
  // light strips on the soffit + column-like piers along the walls
  for (let u = u0 + 2; u < u1 - 1; u += 4) for (const v of [-2.6, 2.6]) addTo(bucket, 'lamp', bx(2.0, 0.08, 0.5, u, v, soffit - 0.12));
  for (let u = u0 + 3; u < u1 - 1; u += 8) for (const sgn of [-1, 1]) {
    if (sgn > 0 && hall && u > hall.o0 - 1 && u < hall.o1 + 1) continue;
    addTo(bucket, 'passWall', bx(0.7, soffit - rel, 0.5, u, sgn * (half - 0.25), rel));
  }
  // colliders: two solid side blocks (outside the corridor, floor to soffit) + the mass above the opening
  const clipHalf = (sgn) => clipBy(ring, (p) => sgn * vOf(p) - half);
  const yTop = yP + (soffit - rel) + 0.5;
  const addRing = (r, lo, hi) => { if (r.length > 2) colliders.addPolygon(r, lo, hi); };
  addRing(clipHalf(-1), base - 1.2, yTop);
  if (!hall) addRing(clipHalf(1), base - 1.2, yTop);
  else {
    const sideB = clipHalf(1);
    addRing(clipBy(clipBy(sideB, (p) => hall.u0 - uOf(p)), () => 1), base - 1.2, yTop);
    addRing(clipBy(sideB, (p) => uOf(p) - hall.u1), base - 1.2, yTop);
    addRing(clipBy(clipBy(clipBy(sideB, (p) => vOf(p) - hall.v1), (p) => uOf(p) - hall.u0), (p) => hall.u1 - uOf(p)), base - 1.2, yTop);
    for (const [a, b] of [[hall.u0, hall.o0], [hall.o1, hall.u1]]) addRing([P(a, half - 0.15), P(b, half - 0.15), P(b, half + 0.5), P(a, half + 0.5)], base - 1.2, yTop);
  }
  colliders.addPolygon(ring, yP + (soffit - rel) - 0.1, base + H + 1);
  ring.passageDone = true;
  if (hall) buildHall(pf, { P, bx, quad, rect, rel, yP, colliders, floors, bucket });
}

// P16: low garage hall off the passage: columns, pale soffit, ceiling lights, height bar, sign, painted bays, parked cars
function buildHall(pf, k) {
  const { P, bx, quad, rect, rel, yP, colliders, floors, bucket } = k, hall = pf.hall, half = pf.half;
  const { u0, u1, v1, o0, o1, h, bay0, bayW, bayV } = hall, v0 = half, fy = rel + 0.2, aloAbs = yP - 0.4, ahiAbs = yP + 1.7;
  rect(u0, u1, v0, v1, fy, 'hallFloor');
  rect(u0, u1, v0, v1, rel + h, 'soffit', false);
  for (const [a, b] of [[P(u0, v0), P(u0, v1)], [P(u0, v1), P(u1, v1)], [P(u1, v1), P(u1, v0)]]) addTo(bucket, 'hallWall', wallQuad(a, b, rel, rel + h, 1, 0, 1, false));
  // columns on the bay line + a beam; piers at the opening
  const nb = Math.floor((u1 - bay0) / bayW);
  const colU = []; for (let i = 0; i <= nb; i += 3) colU.push(bay0 + i * bayW);
  for (const u of colU) { addTo(bucket, 'col', bx(0.55, h, 0.55, u, bayV - 0.35, rel)); const [x, z] = P(u, bayV - 0.35); colliders.addCircle(x, z, 0.42); }
  addTo(bucket, 'col', bx(u1 - u0, 0.4, 0.5, (u0 + u1) / 2, bayV - 0.35, rel + h - 0.4));
  for (const u of [o0, o1]) { addTo(bucket, 'col', bx(0.7, hall.oh, 0.7, u, v0 + 0.35, rel)); }
  // ceiling lights (emissive strips)
  for (let u = u0 + 2.5; u < u1 - 1; u += 4.5) for (const v of [v0 + 3.2, bayV + 2.6]) addTo(bucket, 'lamp', bx(2.2, 0.08, 0.4, u, v, rel + h - 0.12));
  // painted bays
  for (let i = 0; i <= nb; i++) rect(bay0 + i * bayW - 0.06, bay0 + i * bayW + 0.06, bayV, v1 - 0.1, fy + 0.012, 'bay');
  rect(bay0 - 0.06, bay0 + nb * bayW + 0.06, bayV - 0.06, bayV + 0.06, fy + 0.012, 'bay');
  for (const u of [(o0 + o1) / 2 - 2, (o0 + o1) / 2 + 2]) rect(u - 0.1, u + 0.1, v0 + 1.2, v0 + 4.2, fy + 0.012, 'bayY'); // aisle arrows' stems
  // parked cars (nose to the back wall), colliders as boxes
  const cars = [[0, 'carA'], [1, 'carB'], [3, 'carC'], [4, 'carA'], [6, 'carD'], [8, 'carB']];
  for (const [i, key] of cars) {
    if (i >= nb) continue;
    const u = bay0 + (i + 0.5) * bayW, v = bayV + 2.75 + (i % 2 ? 0.1 : -0.05);
    addTo(bucket, 'carDark', bx(1.7, 0.3, 4.0, u, v, fy + 0.02));
    addTo(bucket, key, bx(1.8, 0.62, 4.3, u, v, fy + 0.28));
    addTo(bucket, 'carGlass', bx(1.62, 0.56, 2.2, u, v - 0.2, fy + 0.9));
    addTo(bucket, key, bx(1.66, 0.06, 2.0, u, v - 0.2, fy + 1.46));
    colliders.addPolygon([P(u - 0.95, v - 2.2), P(u + 0.95, v - 2.2), P(u + 0.95, v + 2.2), P(u - 0.95, v + 2.2)], aloAbs, ahiAbs);
  }
  // height bar across the entry + its warning plate
  const [bar0] = [(o0 + o1) / 2];
  addTo(bucket, 'barPost', bx(0.22, 2.5, 0.22, o0 + 0.3, v0 + 1.0, rel)); addTo(bucket, 'barPost', bx(0.22, 2.5, 0.22, o1 - 0.3, v0 + 1.0, rel));
  addTo(bucket, 'barStripe', bx(o1 - o0 - 0.6, 0.2, 0.12, bar0, v0 + 1.0, rel + 2.15));
  for (const u of [o0 + 0.3, o1 - 0.3]) { const [x, z] = P(u, v0 + 1.0); colliders.addCircle(x, z, 0.16); }
  // signs (plain sans): P16 over the opening facing the road, a plate on the bar, an interior bay sign
  const nf = [-pf.nx, -pf.nz];
  const sp = P(bar0, half - 0.06);
  SIGNS.push({ x: sp[0], z: sp[1], y: yP, lift: rel + 3.55 - rel, w: 5.4, h: 0.95, ang: Math.atan2(nf[0], nf[1]), text: 'P16 Parking', bg: '#0c4a8a', fg: '#ffffff', size: 78, mount: true });
  const bp = P(o0 + 2.2, v0 + 0.95);
  SIGNS.push({ x: bp[0], z: bp[1], y: yP, lift: 1.55, w: 1.5, h: 0.4, ang: Math.atan2(nf[0], nf[1]), text: 'MAX HEIGHT 2.1 m', bg: '#e2b814', fg: '#161616', size: 44, mount: true });
  const ip = P(u0 + 0.06, 12.5);
  SIGNS.push({ x: ip[0], z: ip[1], y: yP, lift: 2.2, w: 2.6, h: 0.7, ang: Math.atan2(pf.ux, pf.uz), text: 'P16', bg: '#0c4a8a', fg: '#ffffff', size: 96, mount: true });
  // walkable hall floor
  floors.push({ ring: [P(u0, v0 - 0.3), P(u1, v0 - 0.3), P(u1, v1), P(u0, v1)], heightAt: () => yP + 0.2, kind: 'plaza' });
}

// outward-facing helper for canopies etc.: point at fraction t along edge, pushed outward by d
function outward(e, ctx2, t = 0.5, d = 0) {
  const nx = e.dz / e.len, nz = -e.dx / e.len; // right-hand normal in x,z
  const s = ctx2.ccw ? 1 : -1; // empirically fixed by caller via check
  let ox = nx * s, oz = nz * s;
  const px = e.p[0] + e.dx * t, pz = e.p[1] + e.dz * t;
  // verify outside; flip if inside
  if (pointIn(ctx2.ring, px + ox * 1.0, pz + oz * 1.0)) { ox = -ox; oz = -oz; }
  return { x: px + ox * d, z: pz + oz * d, nx: ox, nz: oz, ang: -Math.atan2(e.dz, e.dx) };
}
function canopy(e, ctx2, bucket, t, w, depth, y, yb = 0, postDrop = 0) {
  const o = outward(e, ctx2, t, depth / 2 - 0.2);
  addTo(bucket, 'canopy', box(w, 0.35, depth, o.x, yb + y, o.z, o.ang));
  for (const k of [-1, 1]) {
    const px = o.x + Math.cos(o.ang) * k * (w / 2 - 0.4) + o.nx * (depth / 2 - 0.5);
    const pz = o.z - Math.sin(o.ang) * k * (w / 2 - 0.4) + o.nz * (depth / 2 - 0.5);
    addTo(bucket, 'canopy', box(0.3, y - postDrop, 0.3, px, yb + postDrop, pz));
  }
}

const SIGNS = [];
// P16 parkade hall beside the University Dr passage (u along passage from (-34,425), v across, +v = SE side)
const HALL = { u0: 14, u1: 40, v1: 19.5, o0: 20, o1: 30, oh: 2.9, h: 3.3, bay0: 15.6, bayW: 2.7, bayV: 14.3 };
// ---------- building specs ----------
const SPECS = {
  nicol: { // Hariri Pontarini 2021: glass between vertical bronze-toned fins; skylit central atrium (photo: nicol-building-800x600-1)
    facade: () => ({ up: 'fin', gf: 'finGf' }),
    lowFloors: 2, // glazed two-storey base
    entrances: [[0, 0.5]], // SE end, on the campus walk
    mech: [[0, 0, 10, 3.5, 7]],
    extras: (c, bk) => {
      let cx = 0, cz = 0; c.ring.forEach(p => { cx += p[0]; cz += p[1]; }); cx /= c.ring.length; cz /= c.ring.length;
      for (const [dx, dz] of [[0, 0], [-6, 6], [6, -6], [-8, 0], [8, 0]]) if (pointIn(c.ring, cx + dx - 6, cz + dz - 12) && pointIn(c.ring, cx + dx + 6, cz + dz + 12)) { addTo(bk, 'skylight', box(10, 0.6, 22, cx + dx, c.H, cz + dz)); break; }
    },
  },
  richcraft: { // photos: RichcraftHall_Carleton_2019, Carleton_University_s_Richcraft_Hall, richcraft-hall-800x600-1
    // blue-green curtain wall on the river-facing (SW) faces, dark grey brick wings, louvred top storey under a cantilevered slab
    levels: 7, // 6 occupied + penthouse; LiDAR 33.5 m
    facade: (e) => [2, 4, 29].includes(e.i) ? { up: 'rcGlass', gf: 'shop', top: 'darkLouver' } : { up: 'rcBrick', gf: 'rcBrick', top: 'darkLouver' },
    passage: { a: [-34, 425], b: [2, 399], half: 6.5, clear: 4.2, get yP() { return PASS.yP; }, hall: HALL }, // OSM building_passage (University Dr to P16 parkade) + 2 footways
    entrances: [[2, 0.14]], // under the cantilever where glass meets the brick wing
    mech: [[0, 0, 9, 3.2, 6], [-12, 6, 6, 2.6, 5]],
    extras: (c, bk) => { // projecting roof slab
      for (const e of c.edges) {
        if (e.len < 3) continue;
        const o = outward(e, c, 0.5, 0.7);
        addTo(bk, 'slab', box(e.len + 0.6, 1.1, 1.8, o.x, c.H - 0.5, o.z, o.ang));
      }
    },
  },
  canal: { // photos: canal-building-800x600-1, Canal-Carleton-may: grey-blue glass base, purple-brown brick ribbon windows, grey metal-panel top
    levels: 7,
    lowFloors: 2,
    facade: (e) => e.i === 3 ? { up: 'glassLight', gf: 'glassLight', top: 'metalTop' } : { up: 'canalBrick', gf: 'glassLight', top: 'metalTop' }, // edge 3 = mullioned glass bay at the corner
    entrances: [[3, 0.7]],
    mech: [[0, 0, 10, 3.5, 8]],
  },
  unicentre: { // 1970 brown-grey brick + board-formed concrete; glass storefront ground floor (photo: nideyinan-800x600-1)
    levels: 4, parapet: 0.35, skirtFacade: 'uniBrick', lowFloors: 1,
    // north/east older wings = dark brick; west additions (edges 30-35) grey block; glass storefront on the long south faces
    facade: (e, c) => ({ up: (e.i >= 30 || e.i <= 2 || e.i === 8) ? 'uniBlock' : (e.i === 35 ? 'uniGlass' : 'uniBrick'), gf: (e === c.longest[0] || e.i === 34 || e.i === 35) ? 'shop' : ((e.i >= 30 || e.i <= 2 || e.i === 8) ? 'uniBlock' : 'uniBrick') }),
    entrances: [[8, 0.5], [34, 0.5], [35, 0.5]],
    mech: [[0, 0, 8, 2.8, 6]],
    extras: (c, bk) => {
      let cx = 0, cz = 0; c.ring.forEach(p => { cx += p[0]; cz += p[1]; }); cx /= c.ring.length; cz /= c.ring.length;
      if (pointIn(c.ring, cx, cz)) addTo(bk, 'skylight', box(5, 0.6, 18, cx + 8, c.H, cz - 3));
      // 2000s addition on edge 8 (photo nideyinan-800x600-1): tall glazed stair bay beside a dark brick pier, grey block, roof antenna
      const e = c.edges[8], o = outward(e, c, 0.5, 0.3), ex = (e.dx / e.len), ez = (e.dz / e.len);
      addTo(bk, 'uniGlassBox', box(5.5, c.H + 1.0, 0.6, o.x, 0, o.z, o.ang));
      addTo(bk, 'uniPier', box(1.4, c.H + 1.6, 0.9, o.x + ex * 3.7, 0, o.z + ez * 3.7, o.ang));
      addTo(bk, 'mechTop', box(0.12, 4.5, 0.12, o.x - ex * 3, c.H, o.z - ez * 3));
      // sign: dark panel on two posts beside the entrance (plain sans-serif text, no logo)
      const sx = o.x + o.nx * 5.5 - ex * 3.5, sz = o.z + o.nz * 5.5 - ez * 3.5;
      const gy = c.terrain.heightAt(sx, sz);
      SIGNS.push({ x: sx, z: sz, y: gy, ang: o.ang, text: 'Nideyinàn' });
    },
  },
  mackenzie: { // 1964: red-brown brick, wide white concrete slab edges, narrow vertical windows (photo: mackenzie-800x600-1)
    facade: () => ({ up: 'mackBrick', gf: 'mackBrick' }),
    entrances: [[48, 0.5], [41, 0.5]],
    mech: [[0, 0, 12, 4, 8], [20, 8, 7, 3, 5]],
  },
  minto: { // photos: MintoCASE_Carleton_2019, minto-thumb: dark tinted glass grid + dark brown-grey brick, ribbon windows
    facade: (e) => e.i === 27 || e.i === 24 ? { up: 'darkGlass', gf: 'darkGlass' } : { up: 'mintoBrick', gf: 'mintoBrick' },
    entrances: [[27, 0.5]],
    mech: [[0, 0, 9, 3.2, 6]],
  },
};

// ---------- prepare: level the floor of the Richcraft passage ----------
const PASS = { yP: undefined };
// stair from the Herzberg high ground (~12 m) down to the Steacie/Richcraft plateau (~8 m): centreline S0 (top) -> S1 (bottom)
const STAIR = { a: [-81.2, 404.5], b: [-73.2, 400.6], w: 3.6, yTop: 0, yBot: 0 };
export function prepare(ctx) {
  const { terrain } = ctx;
  const a = [-34, 425], b = [2, 399], half = 6.5, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, nx = -uz, nz = ux;
  const P = (u, v) => [a[0] + ux * u + nx * v, a[1] + uz * u + nz * v];
  let sum = 0; for (let k = 0; k <= 8; k++) { const [x, z] = P(L * k / 8, 0); sum += terrain.heightAt(x, z); }
  PASS.yP = sum / 9;
  terrain.flatten([P(-1, -half - 1), P(L + 1, -half - 1), P(L + 1, half + 1), P(-1, half + 1)], PASS.yP);
  STAIR.yTop = terrain.heightAt(...STAIR.a); STAIR.yBot = terrain.heightAt(...STAIR.b);
  terrain.lowerBelow(STAIR.a[0], STAIR.a[1], STAIR.b[0], STAIR.b[1], STAIR.w + 0.8, STAIR.yTop - 0.5, STAIR.yBot - 0.5, 2.0, 'sides');
  const hl = HALL; terrain.flatten([P(hl.u0 - 1, half - 1), P(hl.u1 + 1, half - 1), P(hl.u1 + 1, hl.v1 + 1), P(hl.u0 - 1, hl.v1 + 1)], PASS.yP); // garage floor
}

// ---------- site dressing: Herzberg-Steacie-Richcraft walk, flagstone court, planters, bollards, signs; river bank ----------
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const densify = (pts, step) => { const out = [pts[0]]; for (let i = 1; i < pts.length; i++) { const [ax, az] = pts[i - 1], [bx, bz] = pts[i]; const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step)); for (let k = 1; k <= n; k++) out.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); } return out; };
const offsetLine = (pts, d) => pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; return [p[0] - tz / l * d, p[1] + tx / l * d]; });
function ribbonGeo(H, pts, w, off, uAlong, d0 = 0, vScale = 1) {
  const c = densify(pts, 1.5), cc = d0 ? offsetLine(c, d0) : c, l = offsetLine(cc, w / 2), r = offsetLine(cc, -w / 2);
  const pos = [], uv = [], nor = [], idx = []; let s = 0;
  for (let i = 0; i < cc.length; i++) {
    if (i) s += Math.hypot(cc[i][0] - cc[i - 1][0], cc[i][1] - cc[i - 1][1]);
    for (const [q, vv] of [[l[i], 0], [r[i], vScale]]) { pos.push(q[0], H(q[0], q[1]) + off, q[1]); uv.push(s / uAlong, vv); nor.push(0, 1, 0); }
    if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
}
function patchGeo(H, poly, off, uvScale) {
  const o = densify([...poly, poly[0]], 2).slice(0, -1);
  const g = new THREE.ShapeGeometry(new THREE.Shape(o.map(([x, z]) => new THREE.Vector2(x, -z)))); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, uv = [], nor = [];
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, H(x, z) + off); uv.push(x / uvScale, z / uvScale); nor.push(0, 1, 0); }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return g;
}
function boxBrick(w, h, d, x, y, z, rot, bw = 1.6, bh = 1.9) { // box with brick-tile uvs scaled to metres
  const g = box(w, h, d, x, y, z, rot), uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0] / bw, uv.getY(i) * dims[f][1] / bh); }
  return g;
}
function canvasTex(w, h, draw, rep = true) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; }
const decal = (map, hex, rough = 0.95) => new THREE.MeshStandardMaterial({ map, color: hex, roughness: rough, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 });
function siteMats() {
  const r = rng(7);
  const concrete = canvasTex(256, 256, (g, w, h) => { // light broom-finished concrete, a saw-cut joint every tile
    g.fillStyle = '#d3d1c9'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1800; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '120,115,105' : '240,236,226'},${0.05 + r() * 0.07})`; g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); }
    g.fillStyle = 'rgba(90,86,78,0.5)'; g.fillRect(0, 0, 2, h); g.fillRect(0, 0, w, 2); });
  const flag = canvasTex(512, 512, (g, w, h) => { // irregular flagstone: jittered grid of tan-grey stones, dark joints
    g.fillStyle = '#8c8678'; g.fillRect(0, 0, w, h);
    const cols = ['#d4cbb9', '#c8bfae', '#dbd2c0', '#bfb6a4', '#cfc6b3'];
    for (let gy = 0; gy < 7; gy++) for (let gx = 0; gx < 7; gx++) {
      const cx = (gx + 0.5) * w / 7 + (r() - 0.5) * 22, cy = (gy + 0.5) * h / 7 + (r() - 0.5) * 22, n = 6 + Math.floor(r() * 3), rad = w / 7 * 0.52;
      g.fillStyle = cols[Math.floor(r() * cols.length)]; g.beginPath();
      for (let k = 0; k < n; k++) { const a = k / n * 6.283 + r() * 0.4, rr = rad * (0.78 + r() * 0.3); const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr; k ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.closePath(); g.fill();
    } });
  const band = canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#93483c'; g.fillRect(0, 0, w, h); for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '60,20,15' : '200,120,100'},0.1)`; g.fillRect(r() * w, r() * h, 2, 1); } g.fillStyle = 'rgba(60,30,25,0.45)'; g.fillRect(0, 0, 1, h); });
  const brick = tile({ wall: '#4b3d3b', brick: 1, mortar: 'rgba(20,15,15,0.45)', win: [0, 0, 0, 0], glass: '#4b3d3b' });
  return {
    wkWalk: decal(concrete, 0xffffff), wkFlag: decal(flag, 0xffffff), wkBand: decal(band, 0xffffff),
    wkBrick: new THREE.MeshStandardMaterial({ map: brick, color: 0xffffff, roughness: 0.9 }), wkCap: plain(0xd6d0c0, 0.85), wkMulch: plain(0x4a382c, 1),
    wkBollard: plain(0x1a1b1d, 0.5, 0.3), shrubA: plain(0x58763a, 0.95), shrubB: plain(0x7b8541, 0.95), shrubC: plain(0x84402f, 0.95),
    boulder: plain(0x8a857a, 1), boulderD: plain(0x6c675d, 1), rubble: plain(0xa39d8f, 1), rubbleD: plain(0x7f796c, 1), signPost: plain(0x1d1f22, 0.6), stair: plain(0xc3beb2, 0.9), stairWall: plain(0xa9a69c, 0.9),
  };
}
const SITE_NOCAST = new Set(['wkWalk', 'wkFlag', 'wkBand']);
function buildSite(ctx, bucket) {
  const { terrain, colliders, floors } = ctx, H = (x, z) => terrain.heightAt(x, z);
  const rings = ctx.data.buildings.filter(b => ['Steacie Building', 'Herzberg Laboratories', 'Richcraft Hall'].includes(b.name)).map(b => b.outer);
  const free = (x, z) => !rings.some(r => pointIn(r, x, z));
  const add = (key, g) => addTo(bucket, key, g);
  const warn = (what, x, z) => { if (!free(x, z)) console.warn('east.js site: ' + what + ' inside a building at', x.toFixed(1), z.toFixed(1)); };
  // ---- walk A: plateau corridor between Steacie's SE wall and Richcraft's SW face, up to the entrance (OSM footway 529478049 / entrance -49.3,379.7)
  const A = [[-73.2, 400.6], [-68, 396.5], [-60, 390], [-54, 384.6], [-50.4, 381]];
  const WA = 5.0;
  add('wkWalk', ribbonGeo(H, A, WA, 0.17, 5, 0));
  for (const s of [1, -1]) add('wkBand', ribbonGeo(H, A, 0.42, 0.19, 1.2, s * (WA / 2 - 0.21)));
  // ---- upper walk H: along the north face of Herzberg's east wing, on the high ground (~12 m), to the head of the slope
  const Hs = [[-100, 410.8], [-92, 408], [-86, 405.9], [-81.2, 404.5]];
  add('wkWalk', ribbonGeo(H, Hs, 4.2, 0.17, 5, 0));
  for (const s of [1, -1]) add('wkBand', ribbonGeo(H, Hs, 0.4, 0.19, 1.2, s * (2.1 - 0.2)));
  // ---- stairs: Herzberg high ground -> plateau (solid steps on a carved bank, concrete cheek walls with caps, black rails)
  { const [ax, az] = STAIR.a, [bx, bz] = STAIR.b, L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz, nz = ux, rot = -Math.atan2(uz, ux);
    const yT = STAIR.yTop, yB = STAIR.yBot, n = Math.round((yT - yB) / 0.17), rise = (yT - yB) / n, run = L / n, hw = STAIR.w / 2;
    const at = (u, v) => [ax + ux * u + nx * v, az + uz * u + nz * v], pitch = (u) => yT - (yT - yB) * u / L;
    for (let i = 0; i < n; i++) { const u = (i + 0.5) * run, top = yT - (i + 1) * rise, [x, z] = at(u, 0); add('stair', box(run + 0.02, top - (pitch(u) - 0.6) , STAIR.w, x, pitch(u) - 0.6, z, rot)); }
    for (const sg of [-1, 1]) {
      for (let u = 0; u < L - 0.01; u += 2.0) { const l = Math.min(2.0, L - u), um = u + l / 2, [x, z] = at(um, sg * (hw + 0.17)); const top = pitch(u) + 0.95;
        add('stairWall', box(l + 0.02, top - (pitch(u + l) - 1.2), 0.34, x, pitch(u + l) - 1.2, z, rot)); add('wkCap', box(l + 0.02, 0.08, 0.5, x, top, z, rot)); }
      const [x0, z0] = at(0, sg * (hw - 0.05)), [x1, z1] = at(L, sg * (hw - 0.05)), ang = Math.atan2(yT - yB, L), rl = Math.hypot(L, yT - yB);
      const r = new THREE.BoxGeometry(rl, 0.05, 0.05); r.rotateZ(ang); r.rotateY(rot); r.translate((x0 + x1) / 2, (yT + yB) / 2 + 1.0, (z0 + z1) / 2); add('wkBollard', r);
      for (const u of [0.1, L / 2, L - 0.1]) { const [px, pz] = at(u, sg * (hw - 0.05)); add('wkBollard', box(0.05, 1.0, 0.05, px, pitch(u), pz)); }
      colliders.addPolygon([at(0, sg * (hw - 0.05)), at(L, sg * (hw - 0.05)), at(L, sg * (hw + 0.4)), at(0, sg * (hw + 0.4))], yB - 2, yT + 1.6);
    }
    floors.push({ ring: [at(-0.2, -hw), at(L + 0.2, -hw), at(L + 0.2, hw), at(-0.2, hw)], kind: 'stairs', heightAt: (x, z) => yT - (yT - yB) * Math.min(1, Math.max(0, ((x - ax) * ux + (z - az) * uz) / L)) });
  }
  // ---- flagstone court in front of Richcraft's entrance (edge 2, t=.14 -> (-55,395))
  const court = [[-69, 398], [-64.5, 393.2], [-58.3, 394.6], [-55.6, 399.5], [-57, 404.4], [-62, 404.9], [-65.6, 402.4]];
  court.forEach(([x, z]) => warn('court', x, z));
  add('wkFlag', patchGeo(H, court, 0.21, 4));
  add('wkBand', ribbonGeo(H, [...court, court[0]], 0.4, 0.23, 1.2, 0));
  // ---- bollards along the walk's grass side (photo: black bollards line the walk edge)
  const bol = new THREE.CylinderGeometry(0.1, 0.1, 0.95, 8), bolCap = new THREE.SphereGeometry(0.1, 8, 4, 0, 6.283, 0, 1.571);
  for (let i = 0; i < 8; i++) {
    const sd = 3.2 + 2.0 * i, x = -73.2 + 0.79 * sd + 0.61 * 3.1, z = 400.6 - 0.61 * sd + 0.79 * 3.1, y = H(x, z);
    add('wkBollard', bol.clone().translate(x, y + 0.475, z)); add('wkBollard', bolCap.clone().translate(x, y + 0.95, z));
    colliders.addCircle(x, z, 0.16); warn('bollard', x, z);
  }
  // ---- planter beds: low dark-brick walls with limestone caps, mulch and shrubs (against Steacie's wall, Richcraft's faces)
  const rnd = rng(11);
  const planter = (p, q, nOut, depth = 1.3) => {
    const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, rot = -Math.atan2(dz, dx);
    const off = depth / 2 + 0.12, cx = (p[0] + q[0]) / 2 + nOut[0] * off, cz = (p[1] + q[1]) / 2 + nOut[1] * off;
    const y0 = Math.min(H(p[0] + nOut[0] * off, p[1] + nOut[1] * off), H(q[0] + nOut[0] * off, q[1] + nOut[1] * off)), top = Math.max(H(p[0], p[1]), H(q[0], q[1]), y0) + 0.52;
    add('wkBrick', boxBrick(L, top - y0 + 0.3, depth, cx, y0 - 0.3, cz, rot));
    add('wkMulch', box(L - 0.1, 0.04, depth - 0.2, cx, top, cz, rot));
    for (const s of [1, -1]) { const lx = cx + nOut[0] * s * (depth / 2 - 0.12), lz = cz + nOut[1] * s * (depth / 2 - 0.12); add('wkCap', box(L + 0.1, 0.1, 0.34, lx, top - 0.02, lz, rot)); }
    colliders.addPolygon([[cx - ux * L / 2 - nOut[0] * depth / 2, cz - uz * L / 2 - nOut[1] * depth / 2], [cx + ux * L / 2 - nOut[0] * depth / 2, cz + uz * L / 2 - nOut[1] * depth / 2],
      [cx + ux * L / 2 + nOut[0] * depth / 2, cz + uz * L / 2 + nOut[1] * depth / 2], [cx - ux * L / 2 + nOut[0] * depth / 2, cz - uz * L / 2 + nOut[1] * depth / 2]], y0 - 0.3, top + 0.2);
    for (let s = 0.6; s < L - 0.3; s += 0.95 + rnd() * 0.4) {
      const x = p[0] + ux * s + nOut[0] * (off + (rnd() - 0.5) * 0.3), z = p[1] + uz * s + nOut[1] * (off + (rnd() - 0.5) * 0.3), r = 0.42 + rnd() * 0.3;
      const g = new THREE.IcosahedronGeometry(r, 1); g.scale(1.15, 0.8, 1.15); g.translate(x, top + r * 0.55, z);
      add(['shrubA', 'shrubB', 'shrubA', 'shrubC'][Math.floor(rnd() * 4)], g);
    }
  };
  planter([-66.2, 387.4], [-53.4, 378.6], [0.57, 0.82]);  // Steacie SE wall
  planter([-57.2, 390.4], [-50.3, 385.8], [-0.555, -0.832]); // Richcraft SW face (edge 1), stops short of the door
  planter([-57.6, 392.6], [-56.3, 394.4], [-0.82, 0.574], 1.2); // flank the main door (edge 2)
  planter([-52.5, 399.2], [-48.3, 405.2], [-0.82, 0.574], 1.2);
  // ---- boulders on the lawn
  const bgeo = new THREE.DodecahedronGeometry(1, 0);
  for (const [x, z, r] of [[-72.5, 391.5, 0.8], [-71.2, 392.6, 0.5], [-61.5, 408.6, 0.7], [-74.6, 394.8, 0.55]]) {
    const g = bgeo.clone(); g.scale(r * 1.2, r * 0.75, r); g.rotateY(x); g.translate(x, H(x, z) + r * 0.3, z); add(r > 0.65 ? 'boulder' : 'boulderD', g); colliders.addCircle(x, z, r * 0.9); warn('boulder', x, z);
  }
  // ---- plain red name signs on posts (no logo)
  const red = { bg: '#b3262e', fg: '#ffffff', w: 2.1, h: 0.55, size: 56, lift: 1.55, mount: false };
  const sign = (x, z, d, text) => { SIGNS.push({ ...red, x, z, y: H(x, z), ang: Math.atan2(d[0], d[1]), text, ex: 0.9 }); colliders.addCircle(x, z, 0.5); warn('sign ' + text, x, z); };
  sign(-71.2, 394.7, [-0.55, 0.83], 'Richcraft Hall');
  sign(-64.2, 389.2, [-0.45, 0.89], 'Steacie Building');
  sign(-86.2, 401.6, [-0.9, 0.44], 'Herzberg Laboratories');
  // ---- roadside P16 sign at the passage mouth (plain sans, facing the approach along University Dr)
  { const x = -33.2, z = 431.2; SIGNS.push({ x, z, y: H(x, z), ang: Math.atan2(-0.81, 0.585), text: 'P16 Parking', bg: '#0c4a8a', fg: '#ffffff', w: 2.8, h: 0.8, size: 74, lift: 2.1, mount: false }); colliders.addCircle(x, z, 0.5); warn('P16 sign', x, z); }
  // ---- river side of Richcraft: paved terrace with a limestone seat wall, rubble-stone bank wall along the water's edge
  const T = [[-7.5, 441.6], [11.5, 430.6]];
  T.forEach(([x, z]) => warn('terrace', x, z));
  add('wkWalk', ribbonGeo(H, T, 3.2, 0.17, 5, 0));
  for (const s of [1, -1]) add('wkBand', ribbonGeo(H, T, 0.36, 0.19, 1.2, s * 1.42));
  { const [p, q] = [[-7.5 + 0.5 * 2.6, 441.6 + 0.865 * 2.6], [11.5 + 0.5 * 2.6, 430.6 + 0.865 * 2.6]]; // seat wall 2.6 m out
    const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz), rot = -Math.atan2(dz, dx), n = Math.ceil(L / 4);
    for (let i = 0; i < n; i++) { if (i === Math.floor(n / 2)) continue; const a = i / n, b = (i + 1) / n - 0.04 / n, x = p[0] + dx * (a + b) / 2, z = p[1] + dz * (a + b) / 2, l = L * (b - a), y = H(x, z);
      add('wkBrick', boxBrick(l, 0.5, 0.5, x, y - 0.1, z, rot)); add('wkCap', box(l + 0.05, 0.09, 0.62, x, y + 0.4, z, rot));
      const ux = dx / L, uz = dz / L; colliders.addPolygon([[x - ux * l / 2 - 0.3 * -uz, z - uz * l / 2 - 0.3 * ux], [x + ux * l / 2 - 0.3 * -uz, z + uz * l / 2 - 0.3 * ux], [x + ux * l / 2 + 0.3 * -uz, z + uz * l / 2 + 0.3 * ux], [x - ux * l / 2 + 0.3 * -uz, z - uz * l / 2 + 0.3 * ux]], y - 0.2, y + 0.6); }
  }
  // bank edge: first x (scanning east) where the ground falls below 3.6 m, for each z along the river frontage
  const edge = []; for (let z = 438; z <= 478; z += 2) { for (let x = -60; x < 70; x += 0.5) if (H(x, z) < 3.6) { edge.push([x, z]); break; } }
  const rr = rng(23), bg = new THREE.DodecahedronGeometry(1, 0), line = densify(edge, 0.7);
  for (const [x, z] of line) for (const [off, up, sc] of [[-0.8, 0.45, 0.38], [-0.2, 0.2, 0.44], [0.45, -0.1, 0.5]]) {
    const jx = x + off + (rr() - 0.5) * 0.4, jz = z + (rr() - 0.5) * 0.5, r = sc * (0.7 + rr() * 0.6), y = H(jx, jz);
    const g = bg.clone(); g.scale(r * 1.3, r * 0.8, r); g.rotateY(rr() * 6); g.rotateX((rr() - 0.5) * 0.4); g.translate(jx, Math.max(y, 2.4) + r * 0.55 + up * 0.4, jz);
    add(rr() < 0.4 ? 'rubbleD' : 'rubble', g);
  }
  if (edge.length) { const e = edge.map(([x, z]) => [x - 0.2, z]); for (let i = 0; i + 1 < e.length; i++) { const [ax, az] = e[i], [bx2, bz] = e[i + 1], l = Math.hypot(bx2 - ax, bz - az), mx = (ax + bx2) / 2, mz = (az + bz) / 2, ang = Math.atan2(bz - az, bx2 - ax); colliders.addPolygon([[ax - 0.4, az], [bx2 - 0.4, bz], [bx2 + 0.8, bz], [ax + 0.8, az]], H(mx, mz) - 1.5, H(mx, mz) + 0.9); } }
}

// ---------- build ----------
export function build(ctx) {
  const { scene, data } = ctx;
  const env = { terrain: ctx.terrain, floors: ctx.floors, colliders: ctx.colliders };
  const bucket = new Map();
  for (const style of claims) {
    const b = data.buildings.find(x => x.style === style);
    if (!b) { console.warn('east.js: no building with style', style); continue; }
    const r = buildBuilding(b, SPECS[style], bucket, env);
    if (ctx.params?.debug || new URLSearchParams(location.search).has('dbg')) console.log('east', style, 'base', r.base.toFixed(2), r.doors);
  }
  const fixed = {
    roof: plain(0x5a5d60, 0.95), trim: plain(0xc9c6bf, 0.9), mech: plain(0x8d9094, 0.8, 0.2),
    mechTop: plain(0x5a5d60, 0.9), skylight: plain(0x9fc3cf, 0.2, 0.3), uniGlassBox: plain(0x8fb4c6, 0.15, 0.3), uniPier: plain(0x4a3a37, 0.9), door: plain(0xa9cad6, 0.15, 0.2), doorFrame: plain(0x4a5560, 0.5, 0.3), canopy: plain(0x4a5560, 0.5, 0.3), slab: plain(0xc8c8c6, 0.8, 0.05), asphalt: dbl(0x68696b), walk: dbl(0xb4b2ab), passWall: dbl(0x9a978f), soffit: dbl(0xb9b6ae), lamp: new THREE.MeshBasicMaterial({ color: 0xfff3d0 }), plinth: plain(0x9d9a93, 0.95), step: plain(0xb8b4aa, 0.95),
  };
  buildSite(ctx, bucket);
  const bucket2 = new Map();
  const sm = siteMats();
  Object.assign(fixed, sm, {
    hallFloor: dbl(0x6d6c68), hallWall: dbl(0x8f8c85), col: plain(0xb8b5ac, 0.9), bay: dbl(0xe9e6da), bayY: dbl(0xe2b814),
    carA: plain(0x2d3f5e, 0.4, 0.3), carB: plain(0xb9bdc0, 0.4, 0.3), carC: plain(0x7a2a2a, 0.4, 0.3), carD: plain(0x1c1d1f, 0.4, 0.3),
    carDark: plain(0x111214, 0.9), carGlass: plain(0x222b33, 0.2, 0.4), barPost: plain(0xd9b11a, 0.6),
    barStripe: new THREE.MeshStandardMaterial({ map: stripeTex(), roughness: 0.6 }),
  });
  const group = new THREE.Group(); group.name = 'landmarks-east';
  for (const [key, geos] of bucket) {
    let m;
    if (key.startsWith('f:')) { const f = F[key.slice(2)]; m = f.m(); }
    else if (key.startsWith('plain:')) m = plain(key.slice(6), 0.9);
    else m = fixed[key];
    // strip to common attributes
    const clean = geos.map(g => { const n = g.index ? g.toNonIndexed() : g; for (const a of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(a)) n.deleteAttribute(a); return n; });
    if (clean.some(g => !g.attributes.uv)) for (const g of clean) if (!g.attributes.uv) // merge needs matching attributes
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const merged = mergeGeometries(clean, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, m);
    mesh.castShadow = !SITE_NOCAST.has(key); mesh.receiveShadow = true; group.add(mesh);
  }
  for (const sg of SIGNS) {
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = Math.round(512 * (sg.h || 0.6) / (sg.w || 2.4));
    const g = cv.getContext('2d'); g.fillStyle = sg.bg || '#23262b'; g.fillRect(0, 0, cv.width, cv.height);
    g.fillStyle = sg.fg || '#f2f2f2'; let fs = sg.size || 64; g.font = `bold ${fs}px Arial, Helvetica, sans-serif`; while (g.measureText(sg.text).width > cv.width * 0.92 && fs > 12) { fs -= 2; g.font = `bold ${fs}px Arial, Helvetica, sans-serif`; } g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(sg.text, cv.width / 2, cv.height / 2 + 3);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const lift = sg.lift ?? 1.9, m = new THREE.Mesh(new THREE.PlaneGeometry(sg.w || 2.4, sg.h || 0.6), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide }));
    m.position.set(sg.x, sg.y + lift, sg.z); m.rotation.y = sg.ang; group.add(m);
    if (!sg.mount) for (const k of [-1, 1]) { const px = sg.x + Math.cos(sg.ang) * k * ((sg.w || 2.4) / 2 - 0.1), pz = sg.z - Math.sin(sg.ang) * k * ((sg.w || 2.4) / 2 - 0.1); addTo(bucket2, 'signPost', box(0.08, lift + 0.1, 0.08, px, sg.y, pz)); }
  }
  for (const [key, geos] of bucket2) { const merged = mergeGeometries(geos.map(g => { const n = g.index ? g.toNonIndexed() : g; return n; }), false); if (merged) { const mm = new THREE.Mesh(merged, fixed[key]); mm.castShadow = true; group.add(mm); } }
  scene.add(group);
}
