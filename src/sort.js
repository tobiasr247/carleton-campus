// Orchestrator-owned. Draw order for solid objects: nearest first, then alpha-tested leaves, then the ground last, so
// hidden pixels are rejected by the depth test before they are shaded (30 -> 22 ms per frame at the quad on a UHD 630).
// three.js's default sorts by material, and our merged meshes all sit at the origin, so it had no useful order.
import * as THREE from 'three';
export function frontToBack(renderer, camera) {
  const v = new THREE.Vector3(), keys = new Map(); let frame = -1;
  const key = it => {
    const f = renderer.info.render.frame; if (f !== frame) { keys.clear(); frame = f; }
    const o = it.object; let k = keys.get(o); if (k !== undefined) return k;
    const s = o.isInstancedMesh ? o.boundingSphere : it.geometry?.boundingSphere;
    k = s ? v.copy(s.center).applyMatrix4(o.matrixWorld).distanceTo(camera.position) - s.radius : 0;
    if (o.name.startsWith('ground')) k += 2e5; else if (it.material.alphaTest > 0) k += 1e5;
    keys.set(o, k); return k;
  };
  renderer.setOpaqueSort((a, b) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || key(a) - key(b) || a.id - b.id);
}
