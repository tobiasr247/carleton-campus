// Orchestrator-owned. Graphics level: ?q=low|medium|high > saved choice > automatic from the GPU name. Modules read ctx.quality.
const LEVELS = {
  low:    { antialias: false, shadowEvery: 3, pixelRatio: 1,   shadowSize: 1024, shadowRange: 70,  treeNear: 25, treeMid: 80,  grass: 0,   grassR: 0,  normalMaps: false, reflections: false, post: false, aniso: 2 },
  medium: { antialias: true, shadowEvery: 2, pixelRatio: 1, shadowSize: 2048, shadowRange: 110, treeNear: 45, treeMid: 150, grass: 0.5, grassR: 28, normalMaps: true,  reflections: true,  post: false, aniso: 4 },
  high:   { antialias: true, shadowEvery: 1, pixelRatio: 2,   shadowSize: 4096, shadowRange: 150, treeNear: 80, treeMid: 260, grass: 1,   grassR: 45, normalMaps: true,  reflections: true,  post: true,  aniso: 8 },
};
const KEY = 'campus.quality';
export function createQuality(params) { // before the renderer: antialias is fixed at context creation
  const gl = document.createElement('canvas').getContext('webgl2'), ext = gl?.getExtension('WEBGL_debug_renderer_info');
  const gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  let saved = null; try { saved = localStorage.getItem(KEY); } catch { /* private mode */ }
  const auto = /swiftshader|llvmpipe|basic render|mali|adreno|powervr/i.test(gpu) ? 'low'
    : /RTX|GTX 1[06-9]|RX [5-9]\d|Radeon Pro|Arc.*A[57]\d|Apple M\d/i.test(gpu) ? 'high' : 'medium';
  const pick = [params.get('q'), saved].find(l => LEVELS[l]) || auto;
  return { ...LEVELS[pick], level: pick, auto: !LEVELS[params.get('q')] && !LEVELS[saved], gpu, levels: Object.keys(LEVELS),
    // null/'auto' = automatic. Reloads: most of these settings are baked in at build time.
    set(l) { try { LEVELS[l] ? localStorage.setItem(KEY, l) : localStorage.removeItem(KEY); } catch { } const u = new URL(location.href); u.searchParams.delete('q'); location.replace(u); } };
}
// Resolution scale. Resizing the canvas freezes the picture for 1-2 s on an Intel iGPU, so it is chosen behind the loading
// screen by timing a few GPU-synced frames (fit), and only steps down in play if the game is really struggling (< 22 fps).
export function createScaler(renderer, q) {
  const max = Math.min(devicePixelRatio, q.pixelRatio), min = Math.min(max, 0.65); let pr = max, acc = 0, n = 0, slow = 0, rest = 5;
  const step = dt => {
    if (dt > 0.12) return; // a hitch or a hidden tab says nothing about the steady rate
    if (rest > 0) { rest -= dt; return; }
    acc += dt; if (++n < 40) return;
    const ms = acc / n * 1000; acc = n = 0;
    slow = ms > 45 ? slow + 1 : 0;
    if (slow < 4 || pr <= min) return;
    slow = 0; rest = 30; renderer.setPixelRatio(pr = Math.max(min, pr * 0.75));
  };
  step.fit = draw => { // draw() renders one typical frame
    const gl = renderer.getContext(), px = new Uint8Array(4), one = () => { const t = performance.now(); draw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t; };
    one(); one(); const a = Array.from({ length: 7 }, one).sort((x, y) => x - y), ms = a[2];
    if (ms > 27) renderer.setPixelRatio(pr = Math.max(min, pr * Math.sqrt(27 / ms)));
    return { ms: +ms.toFixed(1), pr: +pr.toFixed(2) };
  };
  renderer.setPixelRatio(pr);
  return step;
}
