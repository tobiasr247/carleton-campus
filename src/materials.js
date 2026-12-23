// Orchestrator-owned. Seamless texture tiles from tools/textures.py (own procedural work). `SIZE` = metres covered by one tile.
// 'brick','concrete','panel','limestone' are neutral (mean ~0.85): multiply by the wall colour. The rest have natural colour.
import * as THREE from 'three';
export const SIZE = { brick: 1.6, concrete: 2.4, panel: 3, limestone: 2, asphalt: 3, sidewalk: 1.5, paver: 1.6, grass: 3, ballast: 1.5, bark: 1 };
const loader = new THREE.TextureLoader(), cache = new Map();
let aniso = 4, normals = true;
export function configure(q) { aniso = q.aniso; normals = q.normalMaps; }
function load(file, srgb) {
  if (!cache.has(file)) {
    const t = loader.load(`assets/tex/${file}.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace; cache.set(file, t);
  }
  return cache.get(file);
}
// Shared raw textures (never change .repeat on these). normal is null when the quality level has normal maps off.
export const tile = name => ({ map: load(name, true), normalMap: normals ? load(name + '_n', false) : null, size: SIZE[name] });
// MeshStandardMaterial params for geometry whose UVs are in METRES (clones share the image upload).
export function pbr(name, extra = {}) {
  const t = tile(name), k = 1 / t.size, rep = x => { if (!x) return null; const c = x.clone(); c.repeat.set(k, k); return c; };
  const out = { map: rep(t.map), roughness: 0.92, metalness: 0, ...extra };
  if (t.normalMap) { out.normalMap = rep(t.normalMap); out.normalScale ??= new THREE.Vector2(0.8, 0.8); }
  return out;
}
