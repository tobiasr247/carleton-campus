// A1 — colliders + first-person controller.
const RAD = 0.35, EYE = 1.7, CELL = 20, STEP = 0.45, MAX_SLOPE = 1.0; // MAX_SLOPE = rise/run (45 deg)
const WALK = 4.5, SPRINT = 9, G = 22, JUMP = 7.2;

export function createColliders() {
  const polys = [], circles = [], dynamic = [];
  return {
    polys, circles, dynamic, // dynamic: moving circles {x,z,r,minY,maxY,owner}, mutate in place each frame (vehicles, bus, train)
    // minY/maxY are ABSOLUTE world y (missing = infinite).
    addPolygon(ring, minY = -1e9, maxY = 1e9) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const p of ring) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < z0) z0 = p[1]; if (p[1] > z1) z1 = p[1]; }
      polys.push({ ring, minY, maxY, x0, x1, z0, z1 });
    },
    addCircle(x, z, r, minY = -1e9, maxY = 1e9) { circles.push({ x, z, r, minY, maxY }); },
  };
}

function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// Ground model: terrain + registered floors. groundAt(x,z,feet) = highest surface at or below feet + STEP.
export function createGround(terrain, floors) {
  const th = terrain ? (x, z) => terrain.heightAt(x, z) : () => 0;
  function prep(f) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const p of f.ring) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < z0) z0 = p[1]; if (p[1] > z1) z1 = p[1]; }
    f._b = [x0, x1, z0, z1];
  }
  function groundAt(x, z, feet = 1e9) {
    let g = th(x, z);
    if (floors) for (const f of floors) {
      if (!f._b) prep(f);
      const b = f._b;
      if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) continue;
      if (!pointInRing(x, z, f.ring)) continue;
      const h = f.heightAt(x, z);
      if (h > g && h <= feet + STEP) g = h;
    }
    return g;
  }
  return { groundAt, terrainAt: th };
}

// Collision world: lazily built uniform grid over polys + circles.
export function createWorld(colliders) {
  let grid = null, stamp = 0;
  const key = (cx, cz) => cx * 73856093 ^ cz * 19349663;
  function add(cx, cz, kind, o) {
    const k = key(cx, cz);
    let c = grid.get(k); if (!c) grid.set(k, c = []);
    c.push(kind, o);
  }
  function ensure() {
    if (grid) return;
    grid = new Map();
    for (const p of colliders.polys) {
      if (p.x0 === undefined) { // added directly via polys.push
        p.x0 = p.z0 = 1e9; p.x1 = p.z1 = -1e9;
        for (const q of p.ring) { p.x0 = Math.min(p.x0, q[0]); p.x1 = Math.max(p.x1, q[0]); p.z0 = Math.min(p.z0, q[1]); p.z1 = Math.max(p.z1, q[1]); }
      }
      for (let cx = Math.floor(p.x0 / CELL); cx <= Math.floor(p.x1 / CELL); cx++)
        for (let cz = Math.floor(p.z0 / CELL); cz <= Math.floor(p.z1 / CELL); cz++) add(cx, cz, 0, p);
    }
    for (const c of colliders.circles) add(Math.floor(c.x / CELL), Math.floor(c.z / CELL), 1, c);
  }
  // Push (pos) out of everything overlapping at feet height y. Returns true if anything moved it.
  // r/height: body size (default = player). ignore: owner whose dynamic circles are skipped (a vehicle's own).
  function resolve(pos, feetY, R = RAD, height = EYE, ignore = null) {
    ensure();
    let moved = false;
    for (let iter = 0; iter < 4; iter++) {
      let any = false;
      stamp++;
      const cx0 = Math.floor((pos.x - R) / CELL), cx1 = Math.floor((pos.x + R) / CELL);
      const cz0 = Math.floor((pos.z - R) / CELL), cz1 = Math.floor((pos.z + R) / CELL);
      for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) {
        const c = grid.get(key(cx, cz)); if (!c) continue;
        for (let i = 0; i < c.length; i += 2) {
          const o = c[i + 1];
          if (o._s === stamp) continue; o._s = stamp;
          if (o.minY > feetY + height || o.maxY < feetY + 0.05) continue; // no vertical overlap with [feet, head]
          if (c[i] === 1) {
            const dx = pos.x - o.x, dz = pos.z - o.z, rr = o.r + R, d2 = dx * dx + dz * dz;
            if (d2 < rr * rr) {
              const d = Math.sqrt(d2) || 1e-4;
              pos.x = o.x + (dx / d || 1) * rr; pos.z = o.z + (dz / d) * rr; any = true;
            }
          } else {
            if (pos.x < o.x0 - R || pos.x > o.x1 + R || pos.z < o.z0 - R || pos.z > o.z1 + R) continue;
            if (pushOutOfPoly(pos, o.ring, R)) any = true;
          }
        }
      }
      for (const o of colliders.dynamic) {
        if (o.owner === ignore && ignore || o.minY > feetY + height || o.maxY < feetY + 0.05) continue;
        const dx = pos.x - o.x, dz = pos.z - o.z, rr = o.r + R, d = Math.hypot(dx, dz) || 1e-4;
        if (d < rr) { pos.x = o.x + dx / d * rr; pos.z = o.z + dz / d * rr; any = true; }
      }
      if (!any) break;
      moved = true;
    }
    return moved;
  }
  // true if circle at (x,z) overlaps any wall at feetY (no mutation)
  function blocked(x, z, feetY) {
    const p = { x, z };
    ensure();
    const sx = x, sz = z;
    resolve(p, feetY);
    return Math.abs(p.x - sx) > 1e-6 || Math.abs(p.z - sz) > 1e-6;
  }
  return { resolve, blocked, ensure };
}

function pushOutOfPoly(pos, ring, R = RAD) {
  let best = 1e18, bx = 0, bz = 0;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = ring[j][0], az = ring[j][1], ex = ring[i][0] - ax, ez = ring[i][1] - az;
    const l2 = ex * ex + ez * ez;
    let t = l2 > 0 ? ((pos.x - ax) * ex + (pos.z - az) * ez) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = ax + ex * t, pz = az + ez * t, d2 = (pos.x - px) ** 2 + (pos.z - pz) ** 2;
    if (d2 < best) { best = d2; bx = px; bz = pz; }
  }
  const inside = pointInRing(pos.x, pos.z, ring), d = Math.sqrt(best);
  if (!inside && d >= R) return false;
  let nx = pos.x - bx, nz = pos.z - bz;
  const l = Math.hypot(nx, nz);
  if (l < 1e-6) { // exactly on edge: no direction; push arbitrarily
    nx = 1; nz = 0;
  } else { nx /= l; nz /= l; }
  if (inside) { nx = -nx; nz = -nz; }
  const push = inside ? d + R : R - d;
  pos.x += nx * push; pos.z += nz * push;
  return true;
}

// Find nearest free spot to (x,z) by spiral search.
// gfn(x,z) -> feet y at a candidate spot (default 0; pass terrain/ground height on real terrain).
export function findFree(world, x, z, gfn = 0) {
  const fy = (a, b) => typeof gfn === 'function' ? gfn(a, b) : gfn;
  const p = { x, z };
  world.resolve(p, fy(x, z));
  if (!world.blocked(p.x, p.z, fy(p.x, p.z))) return p;
  for (let r = 1; r < 80; r += 1)
    for (let a = 0; a < 16; a++) {
      const q = { x: x + Math.cos(a / 16 * 6.2832) * r, z: z + Math.sin(a / 16 * 6.2832) * r };
      if (!world.blocked(q.x, q.z, fy(q.x, q.z))) return q;
    }
  return { x, z };
}

// Default spawn: open ground in front of MacOdrum Library, facing Dunton Tower.
export function defaultSpawn(data, world, gfn = () => 0) {
  const find = re => data.buildings.find(b => re.test(b.name || ''));
  const cen = b => { let x = 0, z = 0; for (const p of b.outer) { x += p[0]; z += p[1]; } return [x / b.outer.length, z / b.outer.length]; };
  const lib = find(/macodrum/i), dun = find(/dunton/i);
  if (!lib) return { x: 0, z: 0, yaw: 0 };
  { const f = findFree(world, -216, 408, gfn); if (Math.hypot(f.x + 216, f.z - 408) < 4) return { x: f.x, z: f.z, yaw: 1.07 }; } // the quad, facing Dunton and the library
  const [lx, lz] = cen(lib);
  const [dx, dz] = dun ? cen(dun) : [lx, lz - 100];
  const base = Math.atan2(dz - lz, dx - lx);
  const clear = (x, z) => {
    if (world.blocked(x, z, gfn(x, z))) return false;
    for (const b of data.buildings) { // also keep 1.5 m off any footprint
      if (pointInRing(x, z, b.outer)) return false;
    }
    for (const [ox, oz] of [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]])
      if (world.blocked(x + ox, z + oz, gfn(x + ox, z + oz))) return false;
    return true;
  };
  for (let r = 6; r <= 60; r += 3) {
    for (let k = 0; k < 24; k++) { // angles sorted by closeness to the Dunton direction
      const off = Math.ceil(k / 2) * (Math.PI / 12) * (k % 2 ? 1 : -1);
      const a = base + off, x = lx + Math.cos(a) * r, z = lz + Math.sin(a) * r;
      if (clear(x, z)) {
        // face Dunton
        const yaw = Math.atan2(-(dx - x), -(dz - z));
        return { x, z, yaw };
      }
    }
  }
  const f = findFree(world, lx, lz, gfn);
  return { x: f.x, z: f.z, yaw: 0 };
}

// First-person body: one merged, vertex-coloured mesh (1 draw call, ~120 verts), no head, shadow caster only
// visible from above. Parts are re-posed into world space each frame. Not raycastable, never a collider.
function createAvatar(THREE, scene) {
  const RED = 0xc8102e, JEANS = 0x2b3445, SHOE = 0xf2f2f2, SOLE = 0x9a9a9a, SKIN = 0xd9a77f;
  // [w,h,d, cx,cy,cz (relative to pivot), color, pivot key]
  const HIP = [0, 0.9, 0], LEGL = [-0.1, 0.9, 0], LEGR = [0.1, 0.9, 0], ARML = [-0.25, 1.42, 0.04], ARMR = [0.25, 1.42, 0.04];
  const defs = [
    [0.36, 0.22, 0.18, 0, 0, 0.12, JEANS, HIP, 0],
    [0.38, 0.52, 0.18, 0, 0.37, 0.14, RED, HIP, 0],
    [0.15, 0.5, 0.17, 0, -0.25, 0, JEANS, LEGL, 1], [0.15, 0.34, 0.16, 0, -0.67, 0, JEANS, LEGL, 1], [0.17, 0.1, 0.28, 0, -0.85, -0.15, SHOE, LEGL, 1],
    [0.15, 0.5, 0.17, 0, -0.25, 0, JEANS, LEGR, 2], [0.15, 0.34, 0.16, 0, -0.67, 0, JEANS, LEGR, 2], [0.17, 0.1, 0.28, 0, -0.85, -0.15, SHOE, LEGR, 2],
    [0.11, 0.52, 0.12, 0, -0.26, 0, RED, ARML, 3], [0.09, 0.09, 0.09, 0, -0.57, 0, SKIN, ARML, 3],
    [0.11, 0.52, 0.12, 0, -0.26, 0, RED, ARMR, 4], [0.09, 0.09, 0.09, 0, -0.57, 0, SKIN, ARMR, 4],
  ];
  const LEAN = 0.3; // legs angled forward so the shoes sit ahead of the eye's vertical (seen when looking down)
  const parts = [], pos = [], col = [], idx = [];
  const c = new THREE.Color();
  for (const [w, h, d, cx, cy, cz, color, pv, grp] of defs) {
    const g = new THREE.BoxGeometry(w, h, d).translate(cx, cy, cz);
    const base = pos.length / 3, a = g.attributes.position;
    for (let i = 0; i < a.count; i++) { pos.push(a.getX(i), a.getY(i), a.getZ(i)); c.set(color); col.push(c.r, c.g, c.b); }
    for (const i of g.index.array) idx.push(base + i);
    parts.push({ start: base, n: a.count, pv, grp });
    g.dispose();
  }
  const rest = Float32Array.from(pos), out = new Float32Array(pos.length);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(out, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  mesh.castShadow = true; mesh.receiveShadow = false; mesh.frustumCulled = false;
  mesh.raycast = () => {}; mesh.name = 'player-body';
  scene.add(mesh);
  // angles: [hips, legL, legR, armL, armR] about x (positive swings forward)
  function pose(x, y, z, yaw, ang0) {
    const ang = ang0.slice(); ang[1] += LEAN; ang[2] += LEAN;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    for (const p of parts) {
      const ca = Math.cos(ang[p.grp]), sa = Math.sin(ang[p.grp]);
      for (let i = p.start; i < p.start + p.n; i++) {
        const px = rest[i * 3], py = rest[i * 3 + 1], pz = rest[i * 3 + 2];
        const ry = py * ca - pz * sa, rz = py * sa + pz * ca;
        const X = px + p.pv[0], Y = ry + p.pv[1], Z = rz + p.pv[2];
        out[i * 3] = x + X * cy + Z * sy; out[i * 3 + 1] = y + Y; out[i * 3 + 2] = z - X * sy + Z * cy;
      }
    }
    geo.attributes.position.needsUpdate = true;
  }
  return { mesh, pose };
}

export function build(ctx) {
  const { THREE, camera, params, onUpdate, renderer, colliders, data } = ctx;
  if (params.has('shot') && params.get('shot') !== 'none') return; // shot=none: player view (debug screenshots)

  const world = createWorld(colliders);
  const ground = createGround(ctx.terrain, ctx.floors);
  const gTerr = (x, z) => ground.terrainAt(x, z);
  const pos = camera.position;
  let jumpBase = 0, yaw = 0, pitch = 0, vy = 0, onGround = true, bob = 0, feet = 0, stepOff = 0;
  const vel = { x: 0, z: 0 };
  if (params.get('look') === 'down') pitch = -1.1;           // debug: look at own body
  if (params.has('pitch')) pitch = Math.max(-1.5, Math.min(1.5, (Number(params.get('pitch')) || 0) * Math.PI / 180));
  const avatar = createAvatar(THREE, ctx.scene);
  let phase = 0, swing = 0, tuck = 0;
  const keys = {};

  // spawn (colliders are filled by other modules before player.build runs; re-checked on first update)
  let spawn;
  const at = params.get('at');
  if (at) {
    const [sx, sz] = at.split(',').map(Number);
    if (Number.isFinite(sx) && Number.isFinite(sz)) { const f = findFree(world, sx, sz, gTerr); spawn = { x: f.x, z: f.z, yaw: 0 }; }
  }
  // where a teleport lands: terrain, or a floor above it that leaves no room (< 2 m) to stand underneath (raised paving, steps)
  const landing = (x, z) => { let g = gTerr(x, z); for (let i = 0; i < 4; i++) { const h = ground.groundAt(x, z, g + 2 - STEP); if (h <= g + 0.01) break; g = h; } return g; };
  const place = (x, z) => { pos.x = x; pos.z = z; feet = landing(x, z); pos.y = feet + EYE; vy = 0; onGround = true; stepOff = 0; };
  spawn = spawn || defaultSpawn(data, world, gTerr);
  place(spawn.x, spawn.z); yaw = spawn.yaw;

  let ride = null;
  ctx.player = {
    position: pos, world, ground, // world.resolve(pos, feetY, r, height, ignoreOwner), ground.groundAt(x, z, feet)
    get riding() { return ride; }, get pitch() { return pitch; },
    // Riding: player physics stops, the body hides, and the ride's own onUpdate must set camera.position/rotation each
    // frame. Mouse look still changes player.yaw/pitch. setRide(null, {x, z, yaw}) steps out at the nearest free spot.
    setRide(r, out) {
      ride = r; avatar.mesh.visible = !r; vel.x = vel.z = 0;
      if (!r) { ctx.camera.up.set(0, 1, 0); const o = out || pos, y = out?.y ?? gTerr(o.x, o.z) + STEP, f = findFree(world, o.x, o.z, (a, b) => ground.groundAt(a, b, y)); pos.x = f.x; pos.z = f.z; feet = ground.groundAt(f.x, f.z, y); pos.y = feet + EYE; vy = 0; onGround = true; stepOff = 0; pitch = 0; if (out?.yaw !== undefined) yaw = out.yaw; }
    },
    get yaw() { return yaw; },
    get feet() { return feet; },
    get onGround() { return onGround; },
    face(y) { yaw = y; }, // turn in place (tests, ui)
    teleport(x, z, y = yaw, feetY = null) { // feetY: land on the highest floor at or below it (platforms, decks); default = terrain level
      const g = feetY === null ? landing : (a, b) => ground.groundAt(a, b, feetY);
      const f = findFree(world, x, z, g);
      place(f.x, f.z); if (feetY !== null) { feet = g(f.x, f.z); pos.y = feet + EYE; } vel.x = vel.z = 0; yaw = y;
    },
  };

  // --- overlay ---
  const ov = document.createElement('div'); ov.id = 'play-overlay';
  ov.style.cssText = 'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:rgba(10,10,14,.55);color:#fff;font:15px system-ui,sans-serif;cursor:pointer;z-index:50;user-select:none';
  ov.innerHTML = '<div style="padding:14px 30px;background:#C8102E;border-radius:6px;font-size:22px;font-weight:600;letter-spacing:.3px">Click to explore Carleton</div>' +
    '<div style="opacity:.85;font-size:13px;letter-spacing:.5px">WASD · Shift sprint · Space jump · E drive / board · M map</div>';
  document.body.appendChild(ov);
  const el = renderer.domElement;
  const locked = () => document.pointerLockElement === el;
  let playing = false, everLocked = false, dragging = false;
  const clearKeys = () => { for (const k in keys) keys[k] = false; };
  const setPlaying = v => { playing = v; ov.style.display = v ? 'none' : 'flex'; dragging = false; if (!v) clearKeys(); };
  const tryLock = () => { try { const r = el.requestPointerLock(); r?.catch?.(() => {}); } catch (e) { } };
  ov.addEventListener('click', () => { setPlaying(true); tryLock(); });
  document.addEventListener('pointerlockchange', () => { if (locked()) everLocked = true; else if (playing) setPlaying(false); });
  document.addEventListener('pointerlockerror', () => { /* stay playing: drag-to-look fallback */ });
  setPlaying(false);

  const CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space']);
  const inField = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;
  addEventListener('keydown', e => {
    if (inField(e)) return;
    if (e.code === 'Escape' && !locked()) { if (playing) setPlaying(false); return; }
    if (playing) { keys[e.code] = true; if (CODES.has(e.code)) e.preventDefault(); }
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  addEventListener('blur', clearKeys);
  document.addEventListener('visibilitychange', clearKeys);
  el.addEventListener('mousedown', () => { if (playing && !locked()) dragging = true; });
  addEventListener('mouseup', () => { dragging = false; });
  addEventListener('mousemove', e => {
    if (!playing || !(locked() || (dragging && e.buttons))) return;
    yaw -= e.movementX * 0.0022;
    pitch = Math.max(-1.5, Math.min(1.5, pitch - e.movementY * 0.0022));
  });

  ctx.input = { keys, get playing() { return playing; }, play: () => setPlaying(true) }; // keys[code] = held
  let first = true, dbgN = 0;
  const dbg = params.has('dbg'); // ?dbg: after a few frames, teleport onto a hill and publish eye-vs-terrain in document.title
  onUpdate(dt => {
    dt = Math.min(dt, 0.05);
    if (first) { // colliders were filled after our build: make sure the spawn is still free
      first = false;
      if (!at) { const s = defaultSpawn(data, world, gTerr); place(s.x, s.z); yaw = s.yaw; }
      else { const f = findFree(world, pos.x, pos.z, gTerr); place(f.x, f.z); }
    }
    if (ride) return;
    const f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    const s = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    yaw -= ((keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0)) * 1.8 * dt;
    const sprint = keys.ShiftLeft || keys.ShiftRight;
    const speed = sprint ? SPRINT : WALK;
    let wx = -Math.sin(yaw) * f + Math.cos(yaw) * s, wz = -Math.cos(yaw) * f - Math.sin(yaw) * s;
    const wl = Math.hypot(wx, wz); if (wl > 1) { wx /= wl; wz /= wl; }
    const tx = wx * speed, tz = wz * speed;
    const k = 1 - Math.exp(-(wl > 0 ? 10 : 12) * dt); // smooth accel/decel
    vel.x += (tx - vel.x) * k; vel.z += (tz - vel.z) * k;

    const hs = Math.hypot(vel.x, vel.z);
    // floors are picked from the feet height the player left the ground at, never from a jump-raised height
    const refFeet = () => onGround ? feet : Math.min(feet, jumpBase);

    {
      // horizontal move, per axis so blocked/too-steep directions slide
      const passable = (x0, z0, x1, z1) => {
        const gN = ground.groundAt(x1, z1, refFeet());
        if (gN > feet + STEP) return false;                       // wall-like rise
        if (onGround) {                                           // terrain steeper than ~45 deg: no climbing
          const tN = gTerr(x1, z1);
          if (gN <= tN + 1e-6 && tN - gTerr(x0, z0) > Math.hypot(x1 - x0, z1 - z0) * MAX_SLOPE + 0.02) return false;
        }
        return true;
      };
      const dx = vel.x * dt, dz = vel.z * dt;
      if (dx && passable(pos.x, pos.z, pos.x + dx, pos.z)) pos.x += dx; else vel.x *= 0.5;
      if (dz && passable(pos.x, pos.z, pos.x, pos.z + dz)) pos.z += dz; else vel.z *= 0.5;
      world.resolve(pos, feet);

      // vertical
      const g = ground.groundAt(pos.x, pos.z, refFeet());
      const prev = feet, wasGround = onGround;
      if (keys.Space && onGround) { vy = JUMP; onGround = false; jumpBase = feet; }
      if (onGround) {
        if (feet - g <= 0.5 + hs * dt * 1.5) feet = g; else { onGround = false; vy = 0; jumpBase = feet; } // snap down slopes/steps; else fall
      }
      if (!onGround) {
        vy -= G * dt;
        let nf = feet + vy * dt;
        if (nf <= g) { nf = g; if (vy <= 0) { vy = 0; onGround = true; } }
        feet = nf;
      }
      if (onGround) bob += hs * dt * 1.6;
      // soften stair/kerb pops on the camera only
      const d = prev - feet;
      if (wasGround && onGround && Math.abs(d) > 0.1) stepOff = Math.max(-0.6, Math.min(0.6, stepOff + d));
      stepOff *= Math.exp(-14 * dt);
      pos.y = feet + EYE + stepOff;
      world.resolve(pos, feet);
    }
    if (avatar) {
      const amp = Math.min(1, hs / WALK) * (sprint ? 0.8 : 0.55);
      phase += hs * dt * 1.9;
      tuck += ((onGround ? 0 : 1) - tuck) * (1 - Math.exp(-12 * dt));
      swing += (amp - swing) * (1 - Math.exp(-10 * dt));
      const l = Math.sin(phase * 2.2) * swing;
      avatar.pose(pos.x, feet, pos.z, yaw, [0, l - tuck * 0.7, -l - tuck * 0.35, -l * 0.8, l * 0.8]);
    }
    if (dbg && ++dbgN === 5) { const T = ctx.terrain; const r = { at: [pos.x, pos.z], eyeMinusGround: pos.y - T.heightAt(pos.x, pos.z) }; ctx.player.teleport(-299, 457); r.tp = { x: pos.x, z: pos.z, eyeMinusGround: pos.y - T.heightAt(pos.x, pos.z), ground: T.heightAt(pos.x, pos.z) }; document.title = 'DBG ' + JSON.stringify(r); console.log(document.title); const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:8px;top:60px;z-index:99;background:#000;color:#0f0;font:16px monospace;padding:6px'; d.textContent = document.title; document.body.appendChild(d); }
    const bobY = onGround ? Math.sin(bob * 2.2) * 0.035 * Math.min(1, hs / WALK) : 0;
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    pos.y += bobY;
  });
}
