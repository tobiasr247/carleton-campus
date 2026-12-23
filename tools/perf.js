// Paste-in / import('/tools/perf.js').then(m => m.run()) : GPU-synced frame cost by module, hidden one mesh group at a time.
export async function run(w = 1280, h = 720) {
  const c = window.__campus, r = c.renderer, gl = r.getContext(), px = new Uint8Array(4);
  const pr = r.getPixelRatio(); r.setPixelRatio(1); r.setSize(w, h, false); c.camera.aspect = w / h; c.camera.updateProjectionMatrix();
  const draw = () => { (c.render || (() => r.render(c.scene, c.camera)))(0.016); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
  const time = (n = 6) => { draw(); draw(); const t = performance.now(); for (let i = 0; i < n; i++) draw(); return +((performance.now() - t) / n).toFixed(1); };
  const out = { level: c.quality.level }; time(8); out.frame = time(10); const i = r.info.render; out.calls = i.calls; out.tris = i.triangles;
  let t = performance.now(); for (let k = 0; k < 6; k++) (c.render || (() => r.render(c.scene, c.camera)))(0.016); out.cpuSubmit = +((performance.now() - t) / 6).toFixed(1);
  out.updates = c._updaters.map(f => { const t = performance.now(); for (let k = 0; k < 10; k++) f(0.016, k); return [f.src, +((performance.now() - t) / 10).toFixed(2)]; }).filter(x => x[1] > 0.1);
  const sh = r.shadowMap; const au = sh.autoUpdate; sh.autoUpdate = true; out.withShadowEveryFrame = time(); sh.autoUpdate = false; sh.needsUpdate = false; out.noShadowPass = time(); sh.autoUpdate = au;
  r.setSize(w / 2, h / 2, false); out.quarterPixels = time(); r.setSize(w, h, false);
  const top = c.scene.children.filter(o => o.visible && (o.isMesh || o.isGroup || o.isPoints)); out.objects = top.length;
  const g = {}; for (const o of top) { const k = (o.name || '?' + (o.material?.type || o.type)).split(/[-_:.\d]/)[0]; (g[k] ||= []).push(o); }
  out.save = Object.entries(g).map(([k, os]) => { os.forEach(o => o.visible = false); const d = +(out.frame - time(3)).toFixed(1); os.forEach(o => o.visible = true); return [k, os.length, d]; }).sort((a, b) => b[2] - a[2]).slice(0, 14);
  r.setPixelRatio(pr); r.setSize(innerWidth, innerHeight); c.camera.aspect = innerWidth / innerHeight; c.camera.updateProjectionMatrix();
  return out;
}
