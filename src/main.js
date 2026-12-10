// Orchestrator-owned. Boots renderer, loads data, builds each world module, runs the loop.
import * as THREE from 'three';
import * as player from './player.js';
import { loadTerrain, inside } from './terrain.js';

const params = new URLSearchParams(location.search);
const loadmsg = document.getElementById('loadmsg');
const errBox = document.getElementById('errors');
function reportError(where, e) {
  console.error(where, e);
  errBox.style.display = 'block';
  errBox.textContent += `${where}: ${e && e.message || e}\n`;
}

// Named camera positions for screenshots / QA: ?shot=name  (pos [x,y,z], look [x,y,z])
export const SHOTS = {
  // Campus core is around (-150, 300): Library (-299,457), Dunton (-259,367), Nideyinàn (-147,292),
  // Richcraft (-13,400), Canal (-194,201), Nicol (-63,191), Mackenzie (-142,139), Minto (-85,79).
  overview:  { pos: [-650, 320, 900], look: [-150, 0, 300] },
  quad:      { pos: [-340, 1.7, 400], look: [-180, 15, 380] },
  dunton:    { pos: [-430, 70, 230], look: [-259, 40, 367] },
  library:   { pos: [-380, 14, 540], look: [-299, 8, 457] },
  east:      { pos: [150, 90, 40], look: [-90, 10, 220] },
  unicentre: { pos: [-60, 25, 330], look: [-147, 8, 292] },
  richcraft: { pos: [60, 20, 470], look: [-13, 10, 400] },
  north:     { pos: [-150, 180, -500], look: [-150, 0, 300] },
};

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: params.has('shot') });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 4000);
camera.position.set(0, 1.7, 40);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const updaters = [];
const ctx = {
  THREE, scene, camera, renderer, params,
  data: null,
  colliders: player.createColliders(),
  onUpdate: (fn) => updaters.push(fn),
  ui: { toast: () => {} },   // ui.js replaces/extends this
  terrain: null,             // set in boot(): { heightAt(x,z), minUnder(ring), maxUnder(ring), flatten, carveLine }
  floors: [],                // walkable non-terrain surfaces: { ring:[[x,z]..], heightAt(x,z), kind } (bridges, stairs, decks)
};
window.__campus = ctx; // debug handle

// Order matters a little: sky first (lights), player last (needs colliders filled).
const MODULES = ['./sky.js', './ground.js', './locks.js', './buildings.js', './landmarks/core.js',
  './landmarks/east.js', './structures.js', './props.js', './trees.js', './ui.js'];

// Dynamic imports occasionally fail on a busy/flaky server; retry with a cache-busting query.
async function importRetry(path, tries = 3) {
  for (let i = 0; ; i++) {
    try { return await import(i ? `${path}?r=${i}` : path); }
    catch (e) { if (i >= tries - 1) throw e; await new Promise(r => setTimeout(r, 400 * (i + 1))); }
  }
}

async function boot() {
  loadmsg.textContent = 'Loading map data…';
  const res = await fetch('data/campus.json');
  ctx.data = await res.json();
  loadmsg.textContent = 'Loading terrain…';
  ctx.terrain = await loadTerrain('data/terrain.json');
  // Round 6 extras (optional): lidar deck heights along bridges, City of Ottawa street lights.
  const opt = async (u) => { try { const r = await fetch(u); return r.ok ? await r.json() : null; } catch { return null; } };
  [ctx.surface, ctx.streetlights, ctx.canopy] = await Promise.all([opt('data/surface.json'), opt('data/streetlights.json'), opt('data/canopy.json')]); // canopy: lidar tree crowns {trees:[[x,z,h,r]]} (tools/canopy.py)
  // Round 4: grade roads (level across, smoothed along) before modules flatten/carve. Wide ways only: the grid is 4 m.
  const GRADE = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service|living_street|pedestrian)(_link)?$/;
  for (const r of ctx.data.roads) {
    if (GRADE.test(r.kind) && !r.bridge && !r.tunnelKind && !(r.layer && r.layer !== 0)) ctx.terrain.gradeRoad(r.pts, r.width + 2);
  }
  for (const r of ctx.data.rail || []) {
    if (!r.bridge && !r.tunnel && !(r.layer && r.layer !== 0) && r.pts) ctx.terrain.gradeRoad(r.pts, 8, 6);
  }
  ctx.claimed = new Set();
  for (const p of ['./landmarks/core.js', './landmarks/east.js']) {
    try { (await import(p)).claims?.forEach(c => ctx.claimed.add(c)); } catch (e) { reportError(p, e); }
  }
  // Phase 1: prepare(ctx) — modules may reshape the terrain (flatten water/plazas, carve underpasses) before
  // anything samples heights. Phase 2: build(ctx).
  const mods = {};
  for (const path of MODULES) {
    try { mods[path] = await importRetry(path); if (mods[path].prepare) await mods[path].prepare(ctx); }
    catch (e) { reportError(path + ' prepare', e); }
  }
  for (const path of MODULES) { // afterPrepare: re-assert shapes other modules' carving may have touched (locks.js)
    try { mods[path]?.afterPrepare?.(ctx); } catch (e) { reportError(path + ' afterPrepare', e); }
  }
  ctx.terrain.finalize(0.1); // heights are final: snap flat 4 m blocks so the adaptive ground mesh matches heightAt
  for (const path of MODULES) {
    loadmsg.textContent = `Building ${path.replace('./', '').replace('.js', '')}…`;
    await new Promise(r => setTimeout(r)); // let the message paint
    try {
      const mod = mods[path] || await importRetry(path);
      if (mod.build) await mod.build(ctx);
    } catch (e) { reportError(path, e); }
  }
  try { await player.build(ctx); } catch (e) { reportError('./player.js', e); }

  // ?shot=custom&cam=x,y,z,lookX,lookY,lookZ for arbitrary viewpoints
  const cam = params.get('cam')?.split(',').map(Number);
  const shot = cam && cam.length === 6 ? { pos: cam.slice(0, 3), look: cam.slice(3) } : SHOTS[params.get('shot')];
  if (shot) { // shot/cam y values are metres above the terrain at that x,z
    const H = ctx.terrain.heightAt; H.minUnder = ctx.terrain.minUnder;
    camera.position.set(shot.pos[0], shot.pos[1] + H(shot.pos[0], shot.pos[2]), shot.pos[2]);
    camera.lookAt(shot.look[0], shot.look[1] + H(shot.look[0], shot.look[2]), shot.look[2]);
    // A camera inside a footprint sees through back-face-culled walls (parapets look like floating slabs).
    const [cx, , cz] = shot.pos, cy = camera.position.y;
    const inBldg = ctx.data.buildings.find(b => inside(cx, cz, b.outer) && cy < H.minUnder(b.outer) + b.height);
    if (inBldg) {
      const msg = `CAMERA INSIDE BUILDING: ${inBldg.name || inBldg.id} — move the camera`;
      console.warn(msg);
      const el = Object.assign(document.createElement('div'), { textContent: msg });
      el.style.cssText = 'position:fixed;top:60px;left:50%;transform:translateX(-50%);background:#c8102e;color:#fff;font:bold 16px sans-serif;padding:6px 12px;z-index:99';
      document.body.appendChild(el);
    }
  }
  document.getElementById('loading').style.display = 'none';

  const clock = new THREE.Clock();
  const loop = () => {
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    for (const fn of updaters) {
      try { fn(dt, t); } catch (e) { reportError('update', e); updaters.splice(updaters.indexOf(fn), 1); }
    }
    renderer.render(scene, camera);
  };
  // ?tick: test aid for automated walks in a background/covered tab, where requestAnimationFrame never fires
  if (params.has('tick')) setInterval(loop, 33); else renderer.setAnimationLoop(loop);
  window.__ready = true; // headless screenshot hook
  if (params.has('stats')) { // ?stats: draw calls / triangles / fps overlay (top-left)
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:8px;top:8px;z-index:70;background:#000a;color:#0f0;font:12px monospace;padding:4px 6px';
    document.body.appendChild(box);
    let frames = 0, last = performance.now();
    ctx.onUpdate(() => {
      frames++;
      const now = performance.now();
      if (now - last > 500) {
        const i = renderer.info.render;
        box.textContent = `fps ${(frames * 1000 / (now - last)).toFixed(0)} · calls ${i.calls} · tris ${(i.triangles / 1e3).toFixed(0)}k`;
        frames = 0; last = now;
      }
    });
  }
}
boot().catch(e => reportError('boot', e));
