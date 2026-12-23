// Orchestrator-owned. After all builds: split campus-sized static meshes into spatial tiles that share the original vertex
// buffers (only the index differs), so frustum culling skips what is off screen or outside the shadow box.
// The original mesh object stays (tile 0); other tiles are its children, so .visible etc. keep working.
// Skipped: instanced/multi-material meshes, frustumCulled=false, userData.noChunk, anything small.
import * as THREE from 'three';
const MIN_TRIS = 5000, MIN_SPAN = 220, TARGET = 9000, MIN_CELL = 90;
export function chunkScene(scene) {
  const todo = [], st = { meshes: 0, tiles: 0 };
  scene.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || !o.frustumCulled || o.userData.noChunk) return;
    const g = o.geometry, p = g.attributes.position; if (!p || g.drawRange.count !== Infinity) return;
    if ((g.index ? g.index.count : p.count) / 3 < MIN_TRIS) return;
    g.computeBoundingBox(); const b = g.boundingBox;
    if (Math.max(b.max.x - b.min.x, b.max.z - b.min.z) >= MIN_SPAN) todo.push(o);
  });
  for (const m of todo) {
    const g = m.geometry, p = g.attributes.position, idx = g.index?.array, n = Math.floor((idx ? idx.length : p.count) / 3);
    const cx = new Float32Array(n), cz = new Float32Array(n), at = i => idx ? idx[i] : i;
    for (let t = 0; t < n; t++) { const a = at(3 * t), b = at(3 * t + 1), c = at(3 * t + 2); cx[t] = (p.getX(a) + p.getX(b) + p.getX(c)) / 3; cz[t] = (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3; }
    const leaves = [];
    (function split(list) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const t of list) { if (cx[t] < x0) x0 = cx[t]; if (cx[t] > x1) x1 = cx[t]; if (cz[t] < z0) z0 = cz[t]; if (cz[t] > z1) z1 = cz[t]; }
      const w = x1 - x0, d = z1 - z0;
      if (list.length <= TARGET || Math.max(w, d) < MIN_CELL * 2) { leaves.push(list); return; }
      const ax = w > d ? cx : cz; let mid = 0; for (const t of list) mid += ax[t]; mid /= list.length; // mean split: no sort
      const A = [], B = []; for (const t of list) (ax[t] < mid ? A : B).push(t);
      if (!A.length || !B.length) { leaves.push(list); return; }
      split(A); split(B);
    })(Array.from({ length: n }, (_, i) => i));
    if (leaves.length < 2) continue;
    const Arr = p.count > 65535 ? Uint32Array : Uint16Array, geos = leaves.map(list => {
      const ix = new Arr(list.length * 3), box = new THREE.Box3(), v = new THREE.Vector3(); let k = 0;
      for (const t of list) for (let j = 0; j < 3; j++) { const i = at(3 * t + j); ix[k++] = i; box.expandByPoint(v.fromBufferAttribute(p, i)); }
      const q = new THREE.BufferGeometry(); for (const a in g.attributes) q.setAttribute(a, g.attributes[a]);
      q.setIndex(new THREE.BufferAttribute(ix, 1)); q.boundingBox = box; q.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); return q;
    });
    m.geometry = geos[0];
    for (let i = 1; i < geos.length; i++) {
      const c = new THREE.Mesh(geos[i], m.material); c.name = m.name; c.castShadow = m.castShadow; c.receiveShadow = m.receiveShadow; c.renderOrder = m.renderOrder;
      c.customDepthMaterial = m.customDepthMaterial; c.onBeforeRender = m.onBeforeRender; c.raycast = m.raycast; c.layers.mask = m.layers.mask; m.add(c); c.updateMatrixWorld(true);
    }
    st.meshes++; st.tiles += geos.length;
  }
  return st;
}
