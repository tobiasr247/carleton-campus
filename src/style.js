// A2: palette, style resolution (with per-building photo looks) and the facade material (textured walls, recessed
// windows with frames, blinds, reflections). Walls need uv in metres: u = distance along perimeter, v = height above base.
import * as THREE from 'three';
import { pbr } from './materials.js';

export const PALETTE = {
  default: 0xbfb6a8,
  brick: 0x846058, brickDark: 0x6e5450, brickLight: 0x967064,
  concrete: 0xb4b0a6, concreteDark: 0x8f8c84,
  glassWall: 0x9fb4b8, concreteBig: 0xa8a59d, metal: 0xa8a8a4,
  glass: 0x7d93a5, glassLight: 0xb8d0e0,
  roofCampus: 0x8a8984, roofHouse: 0x4a423c, roofHouseAlt: 0x5b4a3e,
  trim: 0xc9c4b8,
  siding: [0xc9b8a0, 0xb9a98f, 0xd1c4a8, 0xa89880, 0x9fa89a, 0xb8a090, 0xc2b09a, 0x93a0a6, 0xb5a58a, 0x8a6a62, 0xcdbfae, 0x80665e],
  houseRoofs: [0x3f3a36, 0x4a423c, 0x5b4a3e, 0x4d4f52, 0x57453a],
};

const MATERIAL_WALL = {
  brick: PALETTE.brick, concrete: PALETTE.concrete, glass: PALETTE.glassWall, metal: PALETTE.metal,
  stone: 0xa9a294, wood: 0x9a7b58, plaster: 0xcfc6b4, stucco: 0xcfc6b4,
};
const MATERIAL_WIN = { brick: 'punched', concrete: 'ribbon', glass: 'curtain', metal: 'ribbon', stone: 'punched', wood: 'punched' };

const TYPE_ID = { none: 0, ribbon: 1, punched: 2, curtain: 3, deck: 4, glassband: 5, piers: 6, fins: 7,
  slots: 8, bays: 9, strips: 10, panels: 11, ribbed: 12, door: 13, tall: 14 };
export const winTypeId = (t) => TYPE_ID[t] ?? 0;

// shader flag bits (packed into one float); wallPier: piers and floor bands keep the wall texture
export const FLAG = { whiteFrame: 1, hood: 2, joints: 4, stripe: 8, clap: 16, lobby: 32, wallPier: 64, crown: 128, green: 256, bronze: 512, mirror: 1024 };
const F = FLAG;

// Per-building looks, checked against ref/carleton and ref/commons (table in docs/BUILDINGS8.md). Wins over overrides.json.
// tex: brick | concrete | panel. accent: pier/band/panel colour. pierW/bandH in metres. sp = bay spacing, ww = window/pane width.
const CONC = 0xb9b3a6, WHITE = 0xd9d6ce;
const res = (wall, o = {}) => ({ tex: 'brick', wall, type: 'punched', sp: 3.2, ww: 1.4, flags: F.whiteFrame, ...o });
const LOOKS = {
  'Glengarry House': res(0x83615e, { accent: 0xc0bbb0, sp: 3.0, ww: 1.5 }),
  'Lennox and Addington House': res(0x6a5656, { sp: 3.1, ww: 1.3, accent: CONC }),
  'Frontenac House': res(0xa66b66, { sp: 2.9, ww: 1.5, flags: F.whiteFrame | F.lobby }),
  'Leeds House': res(0x896b5f, { accent: 0xb6b4ae, flags: F.whiteFrame | F.crown, sp: 3.3, ww: 1.4 }),
  'Prescott House': res(0xa88375, { sp: 4.0, ww: 2.4 }),
  'Grenville House': res(0x8c645d, { accent: WHITE, flags: F.whiteFrame, sp: 3.3, ww: 1.3 }),
  'Lanark House': res(0xb59781, { type: 'ribbon', flags: 0, accent: 0x4a3c30, bandH: 0.2, ww: 1.2 }),
  'Renfrew House': res(0xb59781, { type: 'ribbon', flags: 0, accent: 0x4a3c30, bandH: 0.3, ww: 1.2 }),
  'Stormont House': res(0x8c766b, { sp: 3.4, ww: 2.1 }),
  'Dundas House': res(0x8c766b, { sp: 3.4, ww: 2.1 }),
  'Russell House': res(0x846961, { sp: 3.4, ww: 1.8 }),
  'Rideau House': { tex: 'panel', wall: 0xeceae6, accent: 0xb5202a, type: 'strips', sp: 1.7, ww: 0.62, flags: F.lobby },
  'Southam Hall': { tex: 'brick', wall: 0x7a6a6d, accent: CONC, type: 'slots', sp: 3.0, ww: 0.75, pierW: 0.34, bandH: 0.3 },
  'Herzberg Laboratories': { tex: 'brick', wall: 0x6c636a, accent: 0xb3ac9c, type: 'slots', sp: 2.3, ww: 1.05, pierW: 0.55, bandH: 0.36 },
  'Steacie Building': { tex: 'brick', wall: 0x666571, accent: 0xaca597, type: 'slots', sp: 3.6, ww: 0.6, pierW: 0.5, bandH: 0.5 },
  'Social Sciences Research Building': { tex: 'brick', wall: 0x8b7677, accent: CONC, type: 'slots', sp: 2.0, ww: 0.6 },
  "St. Patrick's Building": { tex: 'brick', wall: 0x725858, accent: CONC, type: 'slots', sp: 3.6, ww: 0.85 },
  'Loeb Building': { tex: 'brick', wall: 0x826a6c, accent: 0x7a4034, type: 'ribbon', ww: 0.8, bandH: 1.85, flags: F.wallPier },
  'Paterson Hall': { tex: 'panel', wall: 0xdcd9d2, accent: 0xb3925e, type: 'tall', sp: 3.0, ww: 1.05 },
  'Human Computer Interaction Building': { tex: 'brick', wall: 0x6c6b74, accent: 0x9db2bd, type: 'curtain', ww: 1.5, sp: 17, pierW: 3.4, flags: F.whiteFrame | F.wallPier },
  'Visualization & Simulation Building': { tex: 'brick', wall: 0x6e6e7c, accent: 0x9db2bd, type: 'curtain', ww: 1.4, sp: 11, pierW: 3.6, flags: F.whiteFrame | F.wallPier },
  'Advanced Research and Innovation in Smart Environments (ARISE) Building': { tex: 'panel', wall: 0x8c6e4a, accent: 0x765a3c, type: 'panels', sp: 1.15, ww: 1, flags: F.bronze },
  'Architecture Building': { tex: 'brick', wall: 0x786a67, accent: 0xaaa396, type: 'ribbon', ww: 1.1, sp: 4.6, pierW: 0.45, bandH: 0.8 },
  'Azrieli Pavilion': { tex: 'brick', wall: 0x826d6e, accent: 0xb9ab94, type: 'ribbon', ww: 1.2, eave: true, base: 0xbcae96 },
  'Azrieli Theatre': { tex: 'brick', wall: 0x7a6767, accent: 0xb9ab94, type: 'ribbon', ww: 1.2, eave: true, base: 0xbcae96 },
  'Tory Building': { tex: 'brick', wall: 0x7a5e5a, accent: CONC, type: 'ribbon', ww: 1.3, bandH: 0.25, flags: F.whiteFrame },
  'Nesbitt Building': { tex: 'brick', wall: 0x6f7184, accent: CONC, type: 'ribbon', ww: 1.3, flags: F.whiteFrame },
  'Pigiarvik': { tex: 'brick', wall: 0x776768, accent: 0xb4ac9e, type: 'bays', sp: 4.2, pierW: 1.15, ww: 1 },
  'Carleton Technology & Training Centre': { tex: 'panel', wall: 0xcfd6d2, type: 'ribbon', ww: 1.4, flags: F.whiteFrame | F.green },
  'Teraanga Commons': { tex: 'panel', wall: 0x9aa0a4, accent: 0x8d959b, type: 'curtain', ww: 1.3, flags: F.whiteFrame },
  'Athletics Building': { tex: 'concrete', wall: 0xd3c8b2, type: 'slots', sp: 4.4, ww: 1.3, flags: F.joints | F.whiteFrame },
  'Carleton Ice House': { tex: 'concrete', wall: 0xd1c6af, type: 'ribbon', ww: 1.3, flags: F.joints | F.whiteFrame },
  'Fieldhouse': { tex: 'concrete', wall: 0xdadcdd, accent: 0xb02029, type: 'ribbed', sp: 14, ww: 1.4, flags: F.stripe },
  'Maintenance Building': { tex: 'brick', wall: 0x736568, accent: CONC, type: 'ribbon', ww: 1.0, sp: 3.4, pierW: 0.3, bandH: 0.35 },
};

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
    win = { type: 'punched', floorH, winW: 1.1, spacing: 3.6 + hash(n + 3) * 1.2 };
    return { wall, trim: wall, roof, windows: win, parapet: false, house: true, tex: 'plain', accent: wall, pierW: 0, bandH: 0, flags: F.clap | F.whiteFrame };
  }
  const floorH = Math.min(4.8, Math.max(3.0, h / levels));
  let type = MATERIAL_WIN[mat];
  wall = parseCol(b.colour) ?? MATERIAL_WALL[mat];
  const dorm = b.kind === 'dormitory';
  if (wall == null) {
    if (dorm || b.kind === 'university' || b.campus) wall = hash(n) < 0.62 ? PALETTE.brick : PALETTE.concrete;
    else wall = PALETTE.concreteDark;
  }
  if (!type) type = dorm || isReddish(wall) ? 'punched' : 'ribbon';
  const big = ['garage', 'service', 'roof', 'shed'].includes(b.kind) || /park|garage|athlet|tennis|field house|maintenance|service|pool|arena|gym|alumni/i.test(b.name || '');
  const deck = /park|garage/i.test(b.name || '') || b.kind === 'garage';
  if (big) { type = deck ? 'deck' : mat === 'metal' ? 'ribbed' : 'piers'; if (!b.colour && !mat) wall = PALETTE.concreteBig; }
  if (b.windows && b.windows in TYPE_ID) type = b.windows; // overrides.json "windows": none|ribbon|punched|curtain|deck
  const corridor = (b.minHeight || 0) >= 2.5 && h < 6 && h >= 2.5;
  if (corridor) { type = 'glassband'; wall = 0xb9b5aa; }
  roof = parseCol(b.roofColour) ?? shade(PALETTE.roofCampus, 0.88 + hash(n + 11) * 0.24);
  let tex = mat === 'metal' || mat === 'glass' ? 'panel' : mat === 'brick' || isReddish(wall) ? 'brick' : 'concrete';
  let winW = dorm ? 1.3 : 1.6, spacing = dorm ? 3.8 : 4.2, accent = CONC, pierW = 0, bandH = 0, flags = dorm ? F.whiteFrame : 0;
  if (type === 'ribbon' || type === 'curtain') winW = 1.35;
  if (type === 'ribbed') spacing = 16;
  if (tex === 'brick') { const c = new THREE.Color(wall), hsl = {}; c.getHSL(hsl, THREE.SRGBColorSpace); wall = c.setHSL(hsl.h, hsl.s * 0.55, hsl.l, THREE.SRGBColorSpace).getHex(); }
  const L = !corridor && LOOKS[b.name];
  let eave = false, base = null;
  if (L) {
    wall = L.wall; tex = L.tex; type = L.type; winW = L.ww ?? winW; spacing = L.sp ?? spacing; accent = L.accent ?? CONC;
    pierW = L.pierW || 0; bandH = L.bandH || 0; flags = L.flags || 0; eave = !!L.eave; base = L.base ?? null;
  }
  const fH = type === 'deck' ? 3.2 : floorH;
  win = { type, floorH: fH, winW, spacing };
  return { wall, trim, roof, windows: win, parapet: !!b.campus, house: false, tex, accent, pierW, bandH, flags, eave, base };
}
function shade(hex, k) { return new THREE.Color(hex).multiplyScalar(k).getHex(); }
function isReddish(hex) { const c = new THREE.Color(hex); return c.r > c.g * 1.3 && c.r > c.b * 1.3; }

// mean linear brightness of the neutral tiles (tools/textures.py), divided out so wall colours stay true
const TILE_GAIN = { brick: 1.5, concrete: 1.37, panel: 1.32 };

/**
 * Facade material. makeFacadeMaterial(style) -> uniform-driven from style. makeFacadeMaterial(style, { perVertex: true }) reads
 * vertex `color` (wall), `aWin` (floorH, typeId, winW, spacing), `aAcc` (accent rgb) and `aDet` (bandH, pierW, flags, wall top).
 * opts.tex: 'brick'|'concrete'|'panel'|'plain'. opts.quality: ctx.quality (low = no texture, parallax or reflection detail).
 */
export function makeFacadeMaterial(style = {}, opts = {}) {
  const w = style.windows || {};
  const perVertex = !!opts.perVertex;
  const q = opts.quality || { level: 'medium' };
  const low = q.level === 'low';
  const tex = opts.tex || style.tex || 'plain';
  const mat = new THREE.MeshLambertMaterial({ color: perVertex ? 0xffffff : (style.wall ?? PALETTE.default), vertexColors: perVertex });
  if (!low && TILE_GAIN[tex]) {
    const p = pbr(tex);
    mat.map = p.map;
    if (q.level === 'high' && p.normalMap) { mat.normalMap = p.normalMap; mat.normalScale = p.normalScale; }
  }
  const u = {
    uWin: { value: new THREE.Vector4(w.floorH || 3.5, winTypeId(w.type || 'ribbon'), w.winW || 1.6, w.spacing || 4.2) },
    uAcc: { value: new THREE.Color(style.accent ?? CONC) },
    uDet: { value: new THREE.Vector4(style.bandH || 0, style.pierW || 0, style.flags || 0, -1) },
    uGain: { value: mat.map ? TILE_GAIN[tex] : 1 },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        ${perVertex ? 'attribute vec4 aWin; attribute vec3 aAcc; attribute vec4 aDet;' : 'uniform vec4 uWin; uniform vec3 uAcc; uniform vec4 uDet;'}
        varying vec4 vWin; varying vec2 vUvM; varying vec3 vAcc; varying vec4 vDet; varying vec3 vWp; varying vec3 vWn;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWin = ${perVertex ? 'aWin' : 'uWin'}; vAcc = ${perVertex ? 'aAcc' : 'uAcc'}; vDet = ${perVertex ? 'aDet' : 'uDet'}; vUvM = uv;
        vWp = (modelMatrix * vec4(position, 1.0)).xyz; vWn = mat3(modelMatrix) * normal;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        ${low ? '#define A2_LOW' : ''}
        varying vec4 vWin; varying vec2 vUvM; varying vec3 vAcc; varying vec4 vDet; varying vec3 vWp; varying vec3 vWn; uniform float uGain;
        float h21(vec2 p){ vec3 p3 = fract(p.xyx * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        bool a2Flag(float f, float b){ return mod(floor(f / b + 0.001), 2.0) > 0.5; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 a2Em = vec3(0.0);
        ${FACADE_GLSL}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += a2Em;`);
  };
  mat.customProgramCacheKey = () => 'facade8' + (perVertex ? 'V' : 'U') + (low ? 'L' : '');
  mat.userData.uniforms = u;
  return mat;
}

const FACADE_GLSL = `
{
  float fh = max(vWin.x, 1.0), ty = floor(vWin.y + 0.5), ww = max(vWin.z, 0.3), sp = max(vWin.w, 0.5);
  float u = vUvM.x, v = vUvM.y;
  float bandH = vDet.x, pierW = vDet.y, flags = vDet.z, top = vDet.w;
  if (ty == 7.0) sp = 1.5;
  float fl = floor(v / fh), yy = v - fl * fh, cell = floor(u / sp), xc = u - cell * sp;
  float aa = max(fwidth(u), fwidth(v)) + 0.0001;
  float detail = 1.0 - smoothstep(0.04, 0.22, aa);   // fine lines fade with distance (no shimmer)
  vec3 wall = diffuseColor.rgb * uGain;
  bool pier = pierW > 0.0 && ty != 9.0 && xc < pierW;
  bool band = bandH > 0.0 && yy < bandH;
  // ---- the opening in this bay: x0..x1 (metres in the bay), y0..y1 (metres in the storey) ----
  float x0 = 1e4, x1 = -1e4, y0 = 1e4, y1 = -1e4, pane = 0.0, depth = 0.15, spandrel = 0.0, opaquePane = 0.0;
  float mid = (pierW + sp) * 0.5;
  if (ty == 1.0) { x0 = -90.0; x1 = 1e4; y0 = 0.27 * fh; y1 = 0.79 * fh; pane = ww; }
  else if (ty == 2.0 || ty == 8.0) {
    x0 = mid - ww * 0.5; x1 = mid + ww * 0.5; pane = ww * 0.5;
    y0 = (ty == 8.0 ? 0.16 : 0.28) * fh; y1 = (ty == 8.0 ? 0.9 : 0.8) * fh;
    if (a2Flag(flags, 32.0) && fl < 0.5) { x0 = 0.5; x1 = sp - 0.5; y0 = 0.1; y1 = 0.82 * fh; pane = 1.2; }
  }
  else if (ty == 3.0) { x0 = -90.0; x1 = 1e4; y0 = 0.22 * fh; y1 = fh - 0.04; pane = ww; depth = 0.04; if (yy < y0) spandrel = 1.0; }
  else if (ty == 4.0) { x0 = 0.0; x1 = sp - 0.3; y0 = 0.34 * fh; y1 = 0.78 * fh; depth = 0.0; }
  else if (ty == 5.0) { x0 = -90.0; x1 = 1e4; y0 = 0.03 * fh; y1 = 0.97 * fh; pane = 1.4; depth = 0.04; }
  else if (ty == 7.0) {
    if (v < 5.2) { x0 = -90.0; x1 = 1e4; y0 = 0.5 - fl * fh; y1 = 4.9 - fl * fh; pane = 2.4; }
    else { x0 = 0.55; x1 = 1.5; y0 = 0.12; y1 = fh - 0.12; }
  }
  else if (ty == 9.0) {
    x0 = pierW; x1 = sp; y0 = 0.16 * fh; y1 = fh; pane = (sp - pierW) / 3.0; depth = 0.3; if (yy < y0 && xc > x0) spandrel = 1.0;
    if (fl < 0.5) { y0 = 0.05; y1 = 0.85 * fh; spandrel = 0.0; }
  }
  else if (ty == 10.0) {
    float off = h21(vec2(cell, 3.0)) * 0.5;
    x0 = 0.25 + off; x1 = x0 + ww; y0 = 0.12; y1 = fh; depth = 0.1;
    if (h21(vec2(cell, floor(fl * 0.5) + 9.0)) < 0.12) { x0 = 1e4; x1 = -1e4; }
    if (a2Flag(flags, 32.0) && fl < 0.5) { x0 = -90.0; x1 = 1e4; y0 = 0.05; y1 = 0.85 * fh; pane = 1.5; }
  }
  else if (ty == 11.0) {
    x0 = 0.05; x1 = sp - 0.05; y0 = 0.08; y1 = fh - 0.12; depth = 0.08;
    if (h21(vec2(cell, fl + 31.0)) < 0.36) opaquePane = 1.0;
  }
  else if (ty == 12.0) { x0 = sp * 0.5 - ww * 0.5; x1 = x0 + ww; y0 = 0.9 - fl * fh; y1 = top - 1.3 - fl * fh; if (top < 5.0) { x0 = 1e4; x1 = -1e4; } }
  else if (ty == 13.0) { xc = u; x0 = 0.05; x1 = ww - 0.05; y0 = 0.04; y1 = 2.45; yy = v; pane = ww * 0.5; depth = 0.0; pier = false; band = false; }
  else if (ty == 14.0) { x0 = mid - ww * 0.5; x1 = mid + ww * 0.5; y0 = 0.36 * fh; y1 = 0.96 * fh; depth = 0.08; pane = ww; }

  // ---- wall surface ----
  if (top > 0.0 && a2Flag(flags, 128.0) && v > top - fh) wall = vAcc * (0.95 + 0.1 * h21(floor(vec2(u * 0.8, v * 1.6))));
  if (ty == 12.0) wall *= 1.0 + 0.24 * (1.0 - smoothstep(0.08, 0.3, aa)) * (abs(fract(u / 0.6) - 0.5) * 4.0 - 1.0);
  if (a2Flag(flags, 4.0)) wall *= 1.0 - 0.22 * detail * max(step(fract(v / 0.6), 0.04), step(fract(u / 1.2 + 0.5 * mod(floor(v / 0.6), 2.0)), 0.015));
  if (a2Flag(flags, 16.0)) wall *= 1.0 - detail * 0.22 * (1.0 - smoothstep(0.0, 0.35, fract(v / 0.19)));
  if (a2Flag(flags, 8.0) && v > top * 0.55 && v < top * 0.55 + 1.0) wall = vAcc;
  #ifndef A2_LOW
    wall *= 1.0 + 0.06 * sin(u * 0.37 + v * 0.19) * sin(v * 0.71 - u * 0.11);   // large-scale weathering, hides the tile repeat
  #endif
  if (ty == 14.0 && yy < y0 && xc > x0 && xc < x1) wall = vAcc;
  if (spandrel > 0.5) wall = vAcc * (0.9 + 0.2 * h21(vec2(floor(u / max(pane, 0.5)), fl)));
  if (ty == 10.0 && !(fl < 0.5) && xc > x1 && xc < x1 + 0.32 && h21(vec2(cell, floor(fl * 0.5))) > 0.45) wall = vAcc;
  if (opaquePane > 0.5 && xc > x0 && xc < x1 && yy > y0 && yy < y1) wall = vAcc * (0.8 + 0.4 * h21(vec2(cell, fl)));
  // sill ledge, lintel shadow and hoods around punched openings
  if (depth > 0.1 && xc > x0 - 0.1 && xc < x1 + 0.1) {
    if (yy < y0 && yy > y0 - 0.11) wall = mix(wall, ty == 1.0 ? wall * 1.25 : vec3(0.55, 0.53, 0.47), detail * 0.85);
    else if (yy < y0 - 0.11 && yy > y0 - 0.26) wall *= 1.0 - 0.3 * detail;
    else if (yy > y1 && yy < y1 + 0.16) wall = mix(wall, ty == 1.0 ? wall * 0.7 : vec3(0.42, 0.40, 0.36), detail * 0.55);
  }
  bool hooded = a2Flag(flags, 2.0) && xc > x0 - 0.22 && xc < x1 + 0.22;
  if (hooded && yy > y1 && yy < y1 + 0.28) wall = vAcc;
  if (ty == 9.0 && top > 0.0 && top - v < 3.0) { wall = vAcc; if (top - v > 0.5 && top - v < 2.6 && fract(u / 0.95) < 0.32) wall *= 0.25; x0 = 1e4; x1 = -1e4; pier = false; }
  if (band && !a2Flag(flags, 64.0)) wall = vAcc;
  if (pier) { wall = a2Flag(flags, 64.0) ? wall : vAcc * (xc > pierW * 0.7 ? 0.82 : 1.0); }
  else if (pierW > 0.0 && ty != 9.0) wall *= 1.0 - 0.25 * detail * (1.0 - smoothstep(0.0, 0.14, xc - pierW));
  // ambient occlusion at the ground and under the parapet
  float ao = 1.0;
  if (top > 0.0) ao = mix(0.72, 1.0, smoothstep(0.0, 2.2, v)) * mix(0.82, 1.0, smoothstep(0.0, 1.2, top - v));
  diffuseColor.rgb = wall;

  float e = min(min(xc - x0, x1 - xc), min(yy - y0, y1 - yy));
  float cover = clamp(e / aa + 0.5, 0.0, 1.0);
  if (pier || band || opaquePane > 0.5 || x1 < x0) cover = 0.0;
  if (cover > 0.0) {
    vec3 N = normalize(vWn), Vn = normalize(cameraPosition - vWp), T = vec3(N.z, 0.0, -N.x);
    float ndv = clamp(dot(N, Vn), 0.0, 1.0);
    float gx = xc, gy = yy;
    #ifndef A2_LOW
      // parallax: the glass sits 'depth' metres behind the wall face, so you see into the reveal
      float k = depth * detail / max(ndv, 0.25);
      gx -= dot(Vn, T) * k; gy -= Vn.y * k;
    #endif
    float ge = min(min(gx - x0, x1 - gx), min(gy - y0, y1 - gy));
    vec3 inCol;
    if (ge < 0.0) inCol = gy < y0 ? vec3(0.42, 0.40, 0.36) : wall * (gy > y1 ? 0.3 : 0.55);
    else {
      float pw = pane > 0.0 ? pane : sp;
      float px = pane > 0.0 ? gx - max(x0, 0.0) : gx - x0;
      vec2 id = vec2(cell * 13.0 + floor(px / pw + 0.001), fl);
      float h = h21(id), h2 = h21(id + 17.3);
      float fr = 1.0 - step(0.075, ge);
      if (pane > 0.0 && abs(px - pw * floor(px / pw + 0.5)) < 0.032 && px > 0.1) fr = 1.0;
      if ((ty == 12.0 || (ty == 7.0 && v > 5.2)) && fract(v / 1.2) < 0.04) fr = 1.0;
      if ((ty == 2.0 || ty == 9.0) && abs((gy - y0) / (y1 - y0) - 0.3) < 0.018) fr = 1.0;   // transom
      if (ty == 4.0) { inCol = vec3(0.025, 0.024, 0.022) * (0.5 + 1.5 * clamp((gy - y0) / (y1 - y0), 0.0, 1.0)); if (yy - y0 < 0.3) inCol = vec3(0.2); }
      else {
        // interior: dark rooms, some lit, blinds pulled to varied heights
        vec3 room = vec3(0.022, 0.028, 0.036) + 0.025 * h2;
        float winT = (gy - y0) / max(y1 - y0, 0.1);
        float blind = h2 > 0.48 ? fract(h * 7.7) * 0.8 : 0.0;
        if (ty == 13.0 || (fl < 0.5 && y0 < 0.3)) blind = 0.0;
        if (winT > 1.0 - blind) room = vec3(0.34, 0.32, 0.27) * (ty == 1.0 ? 0.4 : 1.0) * (0.65 + 0.5 * h) * (1.0 - 0.14 * detail * step(0.6, fract(gy * 11.0)));
        else if (h > 0.91) { room = vec3(0.10, 0.07, 0.035); a2Em += vec3(0.07, 0.05, 0.02) * step(0.82, winT) * cover; }
        vec3 R = reflect(-Vn, N);
        float fres = 0.3 + 0.7 * pow(1.0 - ndv, 3.0);
        if (a2Flag(flags, 1024.0)) fres = max(fres, 0.72);   // coated curtain glass reads as a mirror
        vec3 refl;
        #ifdef A2_LOW
          refl = mix(vec3(0.06, 0.07, 0.06), vec3(0.20, 0.34, 0.55), clamp(R.y * 3.0 + 0.3, 0.0, 1.0));
        #else
          R.xy += (vec2(h, h2) - 0.5) * 0.05;   // every pane sits a little differently
          vec3 sky = mix(vec3(0.50, 0.64, 0.80), vec3(0.16, 0.32, 0.60), clamp(R.y * 1.5, 0.0, 1.0));
          float cl = smoothstep(-0.2, 1.1, sin(R.x * 5.0 + R.y * 7.0 + vWp.x * 0.03) * sin(R.z * 4.0 - R.y * 9.0 + vWp.z * 0.03) + 0.2 * sin(R.x * 11.0 + R.z * 9.0 + v * 0.2));
          sky = mix(sky, vec3(0.74, 0.77, 0.82), cl * 0.45);
          float soft = sin(R.x * 7.0 + vWp.x * 0.11) * sin(R.z * 6.0 + vWp.z * 0.09);
          vec3 land = vec3(0.20, 0.22, 0.20) + soft * vec3(0.04, 0.025, 0.0);
          refl = mix(land, sky, smoothstep(-0.04, 0.2, R.y + soft * 0.035));
          refl = mix(vec3(0.15, 0.14, 0.13), refl, smoothstep(-0.3, -0.04, R.y));
        #endif
        if (a2Flag(flags, 256.0)) { refl *= vec3(0.6, 1.0, 0.85); room += vec3(0.0, 0.025, 0.018); }
        if (a2Flag(flags, 512.0)) refl *= vec3(1.0, 0.82, 0.62);
        // shadow of the lintel / jamb on the glass
        float sh = 1.0 - detail * step(0.05, depth) * 0.4 * (1.0 - smoothstep(0.0, 0.3, y1 - gy));
        inCol = room * (1.0 - fres) * sh;
        a2Em += refl * fres * sh * cover;
      }
      vec3 frameCol = a2Flag(flags, 1.0) ? vec3(0.55, 0.56, 0.55) : vec3(0.035, 0.040, 0.046);
      float fk = fr * (0.35 + 0.65 * detail) * (ty == 4.0 ? 0.0 : 1.0);
      inCol = mix(inCol, frameCol, fk);
      a2Em *= 1.0 - fk;
    }
    diffuseColor.rgb = mix(wall, inCol, cover);
  }
  if (hooded && yy < y1 && yy > y1 - 0.2) diffuseColor.rgb *= 0.55;
  diffuseColor.rgb *= ao;
  a2Em *= ao;
}
`;

/** Plain vertex-colour material for roofs/trim. */
export function makePlainMaterial(opts = {}) {
  return new THREE.MeshLambertMaterial({ vertexColors: true, side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide });
}
