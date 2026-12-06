// A2: palette, style resolution and facade material (procedural windows). UVs on walls are in metres:
// u = distance along perimeter, v = absolute height (y).
import * as THREE from 'three';

export const PALETTE = {
  default: 0xbfb6a8,
  brick: 0x8a4b3a, brickDark: 0x6f3a2d, brickLight: 0xa5604a,
  concrete: 0xb4b0a6, concreteDark: 0x8f8c84,
  glassWall: 0x9fb4b8, concreteBig: 0xa8a59d, metal: 0xa8a8a4,
  glass: 0x7d93a5, glassLight: 0xb8d0e0,
  roofCampus: 0x8a8984, roofHouse: 0x4a423c, roofHouseAlt: 0x5b4a3e,
  trim: 0xc9c4b8,
  siding: [0xc9b8a0, 0xb9a98f, 0xd1c4a8, 0xa89880, 0x9fa89a, 0xb8a090, 0xc2b09a, 0x93a0a6, 0xb5a58a, 0xa6927a, 0xcdbfae, 0x8f9a8c],
  houseRoofs: [0x3f3a36, 0x4a423c, 0x5b4a3e, 0x4d4f52, 0x57453a],
};

const MATERIAL_WALL = {
  brick: PALETTE.brick, concrete: PALETTE.concrete, glass: PALETTE.glassWall, metal: PALETTE.metal,
  stone: 0xa9a294, wood: 0x9a7b58, plaster: 0xcfc6b4, stucco: 0xcfc6b4,
};
const MATERIAL_WIN = { brick: 'punched', concrete: 'ribbon', glass: 'curtain', metal: 'ribbon', stone: 'punched', wood: 'punched' };

function hash(n) { n = (n ^ 61) ^ (n >>> 16); n = Math.imul(n + (n << 3), 0x27d4eb2d); n ^= n >>> 15; return (n >>> 0) / 4294967295; }
function idNum(b) { const s = String(b.id); let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return h; }
function parseCol(c) { try { return c ? new THREE.Color(c).getHex() : null; } catch { return null; } }

export function isHouse(b) {
  return !b.campus && ['detached', 'house', 'terrace', 'semidetached_house', 'garage', 'shed', 'hut', 'residential'].includes(b.kind);
}

export function getStyle(b) {
  const n = idNum(b);
  const house = isHouse(b);
  const levels = Math.max(1, b.levels || Math.round((b.height - (b.minHeight || 0)) / 3.5) || 1);
  const h = Math.max(2, b.height - (b.minHeight || 0));
  const mat = (b.material || '').toLowerCase();
  let wall, roof, trim = PALETTE.trim, win;
  if (house) {
    wall = parseCol(b.colour) ?? PALETTE.siding[Math.floor(hash(n) * PALETTE.siding.length)];
    roof = parseCol(b.roofColour) ?? PALETTE.houseRoofs[Math.floor(hash(n + 7) * PALETTE.houseRoofs.length)];
    const floorH = Math.min(3.2, Math.max(2.5, h / levels));
    win = { type: 'punched', floorH, winW: 1.1, spacing: 3.6 + hash(n + 3) * 1.2, sill: 0.3 };
    return { wall, trim: wall, roof, windows: win, parapet: false, house: true };
  }
  const floorH = Math.min(4.8, Math.max(3.0, h / levels));
  let type = MATERIAL_WIN[mat];
  wall = parseCol(b.colour) ?? MATERIAL_WALL[mat];
  const dorm = b.kind === 'dormitory';
  if (wall == null) {
    if (dorm || b.kind === 'university' || b.campus) wall = hash(n) < 0.62 ? PALETTE.brick : PALETTE.concrete;
    else wall = PALETTE.concreteDark;
  }
  if (!type) type = dorm ? 'punched' : (wall === PALETTE.brick || (b.colour && isReddish(wall))) ? 'punched' : (h > 28 ? 'ribbon' : 'ribbon');
  const big = ['garage', 'service', 'roof', 'shed'].includes(b.kind) || /park|garage|athlet|tennis|field house|maintenance|service/i.test(b.name || '');
  const deck = /park|garage/i.test(b.name || '') || b.kind === 'garage';
  if (big) { type = deck ? 'deck' : 'piers'; if (!b.colour && !mat) wall = PALETTE.concreteBig; }
  if (b.windows && b.windows in TYPE_ID) type = b.windows; // overrides.json "windows": none|ribbon|punched|curtain|deck
  const corridor = (b.minHeight || 0) >= 2.5 && h < 6 && h >= 2.5;
  if (corridor) { type = 'glassband'; wall = 0xb9b5aa; }
  roof = parseCol(b.roofColour) ?? shade(PALETTE.roofCampus, 0.88 + hash(n + 11) * 0.24);
  const fH = type === 'deck' ? 3.2 : floorH;
  win = { type, floorH: fH, winW: dorm ? 1.3 : 1.6, spacing: dorm ? 3.8 : 4.2, sill: 0.9 };
  return { wall, trim, roof, windows: win, parapet: !!b.campus, house: false };
}
function shade(hex, k) { return new THREE.Color(hex).multiplyScalar(k).getHex(); }
function isReddish(hex) { const c = new THREE.Color(hex); return c.r > c.g * 1.3 && c.r > c.b * 1.3; }

const TYPE_ID = { none: 0, ribbon: 1, punched: 2, curtain: 3, deck: 4, glassband: 5, piers: 6, fins: 7 };
export const winTypeId = (t) => TYPE_ID[t] ?? 0;

/**
 * Facade material. makeFacadeMaterial(style) -> uniform-driven (wall colour + windows from style, walls need uv in metres).
 * makeFacadeMaterial(style, { perVertex: true }) -> reads vertex `color` (wall) and `aWin` vec4 (floorH, typeId, winW, spacing).
 */
const NODETAIL = typeof location !== 'undefined' && /[?&]nodetail/.test(location.search); // debug: switch the r6 detail off for before shots
export function makeFacadeMaterial(style = {}, opts = {}) {
  const w = style.windows || {};
  const perVertex = !!opts.perVertex;
  const mat = new THREE.MeshLambertMaterial({ color: perVertex ? 0xffffff : (style.wall ?? PALETTE.default), vertexColors: perVertex });
  const u = {
    uWin: { value: new THREE.Vector4(w.floorH || 3.5, winTypeId(w.type || 'ribbon'), w.winW || 1.6, w.spacing || 4.2) },
    uGlass: { value: new THREE.Color(opts.glass ?? PALETTE.glass) },
    uGlassLight: { value: new THREE.Color(PALETTE.glassLight) },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        ${perVertex ? 'attribute vec4 aWin; attribute float aTop;' : 'uniform vec4 uWin;'}
        varying vec4 vWin; varying vec2 vUvM; varying float vTop;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWin = ${perVertex ? 'aWin' : 'uWin'}; vUvM = uv; vTop = ${perVertex ? 'aTop' : '-1.0'};`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vWin; varying vec2 vUvM; varying float vTop; uniform vec3 uGlass; uniform vec3 uGlassLight;
        float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float fh = max(vWin.x, 1.0); float ty = vWin.y; float ww = vWin.z; float sp = max(vWin.w, 1.0);
          float fl = floor(vUvM.y / fh); float fy = (vUvM.y - fl * fh) / fh; float yy = fy * fh;
          float cell = floor(vUvM.x / sp); float cu = (vUvM.x - cell * sp) / sp;
          float m = 0.0;
          float e = 9.0, dyt = 9.0, sillM = 0.0, lintM = 0.0;   // reveal depth (m inside the opening), shadow band, sill/lintel masks
          float fw = fwidth(vUvM.y) + fwidth(vUvM.x);
          float detail = ${NODETAIL ? '0.0' : '1.0 - smoothstep(0.06, 0.25, fw)'};       // fades every fine effect with distance (no shimmer)
          bool finsT = ty > 6.5;
          if (finsT) {
            float fu = fract(vUvM.x / 1.5);
            if (vUvM.y < 5.2) { m = step(0.12, fy) * step(vUvM.y, 4.9) * step(0.04, fract(vUvM.x / 3.0)); m *= step(0.5, vUvM.y); }   // double-height glazed base with mullions
            else {
              m = step(0.37, fu) * step(fy * fh, fh - 0.15) * step(0.15, fy * fh) * step(0.0, 1.0);   // tall slot between 0.55 m fins; thin 0.15 m spandrel
              m *= step(vUvM.y, 1.0e4);
              diffuseColor.rgb *= 1.0 - 0.1 * step(0.3, fu) * step(fu, 0.37);   // fin edge relief
            }
          }
          else if (ty > 5.5) { m = 0.0; diffuseColor.rgb *= 1.0 - 0.15 * step(cu, 0.09) - 0.06 * step(0.9, fy); }
          else if (ty > 4.5) { m = step(0.03, fy) * step(fy, 0.97); }
          else if (ty > 3.5) { m = step(0.16, fy) * step(fy, 0.64) * step(cu, 0.94); }
          else if (ty > 2.5) { m = step(0.1, fy) * step(fy, 0.9) * step(0.06, cu) * step(cu, 0.97);
            e = min(min(fy - 0.1, 0.9 - fy) * fh, min(cu - 0.06, 0.97 - cu) * sp); }
          else if (ty > 1.5) { float hw = ww / sp * 0.5; float ax = abs(cu - 0.5) * sp; m = step(abs(cu - 0.5), hw) * step(0.3, fy) * step(fy, 0.8);
            float dyb = yy - 0.3 * fh; dyt = 0.8 * fh - yy; e = min(ww * 0.5 - ax, min(dyb, dyt));
            float xin = step(ax, ww * 0.5 + 0.12);
            sillM = xin * step(yy, 0.3 * fh) * step(0.3 * fh - 0.1, yy);              // projecting sill ledge
            lintM = xin * step(0.8 * fh, yy) * step(yy, 0.8 * fh + 0.14); }           // shadow band under the lintel course
          else if (ty > 0.5) { m = step(0.24, fy) * step(fy, 0.76) * step(cu, 0.93);
            dyt = 0.76 * fh - yy; e = min(min(yy - 0.24 * fh, dyt), min(cu, 0.93 - cu) * sp);
            sillM = step(yy, 0.24 * fh) * step(0.24 * fh - 0.09, yy) * step(cu, 0.93);
            lintM = step(0.76 * fh, yy) * step(yy, 0.76 * fh + 0.14) * step(cu, 0.93); }
          if (fl < 0.5 && ty > 1.5 && ty < 2.5) {
            m = 0.0; sillM = 0.0; lintM = 0.0; e = 9.0; dyt = 9.0;   // ground floor of punched: solid brick base...
            if (ty > 2.1) {                                           // ...or (ty 2.25) lobby glazing: wide openings between brick piers
              float hwG = 0.5 - 0.7 / sp; float axG = abs(cu - 0.5) * sp;
              m = step(abs(cu - 0.5), hwG) * step(0.12, fy) * step(fy, 0.78);
              dyt = 0.78 * fh - yy; e = min(hwG * sp - axG, min(yy - 0.12 * fh, dyt));
              sillM = step(abs(cu - 0.5), hwG + 0.12 / sp) * step(yy, 0.12 * fh) * step(0.12 * fh - 0.1, yy);
            }
          }
          // brick / concrete grain on the opaque wall (only when close enough to resolve)
          {
            vec3 wc = diffuseColor.rgb; bool brickW = wc.r > wc.g * 1.3 && wc.r > wc.b * 1.3;
            float grain;
            if (brickW) {
              float course = floor(vUvM.y / 0.075); float bu = floor(vUvM.x / 0.23 + 0.5 * mod(course, 2.0));
              float bh = h21(vec2(bu, course));
              float mortar = step(fract(vUvM.y / 0.075), 0.12) + step(fract(vUvM.x / 0.23 + 0.5 * mod(course, 2.0)), 0.04);
              grain = (bh - 0.5) * 0.16 - 0.10 * min(mortar, 1.0);
            } else {
              grain = (h21(floor(vUvM * 6.0)) - 0.5) * 0.05 + (h21(floor(vUvM * vec2(0.7, 0.33))) - 0.5) * 0.04;   // fine speckle + large panel tone
            }
            diffuseColor.rgb *= 1.0 + grain * detail * (1.0 - m);
          }
          float r = h21(vec2(cell, fl));
          vec3 g = mix(uGlass, uGlassLight, clamp(0.25 + r * 0.25 + fy * 0.5, 0.0, 1.0));
          if (finsT) g = mix(vec3(0.07, 0.11, 0.20), vec3(0.20, 0.29, 0.42), clamp(fy * 0.6 + r * 0.15, 0.0, 1.0));
          if (ty > 3.5 && ty < 4.5) g = vec3(0.16, 0.16, 0.15) * (0.7 + 0.6 * fy);
          if (ty > 4.5 && ty < 5.5) g = mix(vec3(0.50, 0.66, 0.74), vec3(0.70, 0.82, 0.88), fy);
          if (fl < 0.5 && ty > 2.1 && ty < 2.5) g = mix(g, vec3(0.10, 0.14, 0.18), 0.55);   // lobby glass reads darker
          // window reveal: dark frame band + shadow under the head, and sill / lintel on the wall (fade with distance)
          g *= 1.0 - detail * (0.55 * (1.0 - smoothstep(0.0, 0.13, e)) + 0.25 * (1.0 - smoothstep(0.0, 0.4, dyt)));
          diffuseColor.rgb *= 1.0 - detail * 0.22 * lintM;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.78, 0.72), detail * 0.75 * sillM);
          diffuseColor.rgb = mix(diffuseColor.rgb, g, m);
          // slab line between floors: shadowed lip + lit edge
          diffuseColor.rgb *= 1.0 - (finsT ? 0.0 : 0.10) * step(fy, 0.04) * (1.0 - m);
          diffuseColor.rgb *= 1.0 + (finsT ? 0.0 : 0.05) * step(0.04, fy) * step(fy, 0.04 + 0.09 / fh) * (1.0 - m) * detail * step(0.5, fl);
          // fake ambient occlusion: dark where the wall meets the ground and just under the parapet
          if (vTop > 0.0 && ${NODETAIL ? 'false' : 'true'}) {
            float aoB = mix(0.70, 1.0, smoothstep(0.0, 2.4, vUvM.y));
            float aoT = mix(0.80, 1.0, smoothstep(0.0, 1.2, vTop - vUvM.y));
            diffuseColor.rgb *= aoB * aoT;
          }
        }`);
  };
  mat.customProgramCacheKey = () => 'facade' + (perVertex ? 'V' : 'U');
  mat.userData.uniforms = u;
  return mat;
}

/** Plain vertex-colour material for roofs/trim. */
export function makePlainMaterial(opts = {}) {
  return new THREE.MeshLambertMaterial({ vertexColors: true, side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide });
}
