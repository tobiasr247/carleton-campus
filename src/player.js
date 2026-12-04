// A1 — colliders + first-person controller.
const R = 0.35, EYE = 1.7, CELL = 20, MIN_WALL = 0.5;
const WALK = 4.5, SPRINT = 9, FLY = 30, G = 22, JUMP = 7.2;

export function createColliders() {
  const polys = [], circles = [];
  return {
    polys, circles,
    addPolygon(ring, minY = 0, maxY = 1e9) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const p of ring) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < z0) z0 = p[1]; if (p[1] > z1) z1 = p[1]; }
      polys.push({ ring, minY, maxY, x0, x1, z0, z1 });
    },
    addCircle(x, z, r) { circles.push({ x, z, r }); },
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
      if (p.maxY < MIN_WALL) continue;
      for (let cx = Math.floor(p.x0 / CELL); cx <= Math.floor(p.x1 / CELL); cx++)
        for (let cz = Math.floor(p.z0 / CELL); cz <= Math.floor(p.z1 / CELL); cz++) add(cx, cz, 0, p);
    }
    for (const c of colliders.circles) add(Math.floor(c.x / CELL), Math.floor(c.z / CELL), 1, c);
  }
  // Push (pos) out of everything overlapping at feet height y. Returns true if anything moved it.
  function resolve(pos, feetY) {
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
          if (c[i] === 1) {
            const dx = pos.x - o.x, dz = pos.z - o.z, rr = o.r + R, d2 = dx * dx + dz * dz;
            if (d2 < rr * rr) {
              const d = Math.sqrt(d2) || 1e-4;
              pos.x = o.x + (dx / d || 1) * rr; pos.z = o.z + (dz / d) * rr; any = true;
            }
          } else {
            if (o.minY > feetY + EYE || o.maxY < feetY + 0.05) continue;
            if (pos.x < o.x0 - R || pos.x > o.x1 + R || pos.z < o.z0 - R || pos.z > o.z1 + R) continue;
            if (pushOutOfPoly(pos, o.ring)) any = true;
          }
        }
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

function pushOutOfPoly(pos, ring) {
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
export function findFree(world, x, z, feetY = 0) {
  const p = { x, z };
  world.resolve(p, feetY);
  if (!world.blocked(p.x, p.z, feetY)) return p;
  for (let r = 1; r < 80; r += 1)
    for (let a = 0; a < 16; a++) {
      const q = { x: x + Math.cos(a / 16 * 6.2832) * r, z: z + Math.sin(a / 16 * 6.2832) * r };
      if (!world.blocked(q.x, q.z, feetY)) return q;
    }
  return { x, z };
}

// Default spawn: open ground in front of MacOdrum Library, facing Dunton Tower.
export function defaultSpawn(data, world) {
  const find = re => data.buildings.find(b => re.test(b.name || ''));
  const cen = b => { let x = 0, z = 0; for (const p of b.outer) { x += p[0]; z += p[1]; } return [x / b.outer.length, z / b.outer.length]; };
  const lib = find(/macodrum/i), dun = find(/dunton/i);
  if (!lib) return { x: 0, z: 0, yaw: 0 };
  const [lx, lz] = cen(lib);
  const [dx, dz] = dun ? cen(dun) : [lx, lz - 100];
  const base = Math.atan2(dz - lz, dx - lx);
  const clear = (x, z) => {
    if (world.blocked(x, z, 0)) return false;
    for (const b of data.buildings) { // also keep 1.5 m off any footprint
      if (pointInRing(x, z, b.outer)) return false;
    }
    for (const [ox, oz] of [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]])
      if (world.blocked(x + ox, z + oz, 0)) return false;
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
  const f = findFree(world, lx, lz);
  return { x: f.x, z: f.z, yaw: 0 };
}

export function build(ctx) {
  const { THREE, camera, params, onUpdate, renderer, colliders, data } = ctx;
  if (params.has('shot')) return;

  const world = createWorld(colliders);
  const fly = params.has('fly');
  const pos = camera.position;
  let yaw = 0, pitch = 0, vy = 0, onGround = true, bob = 0, eyeY = EYE;
  const vel = { x: 0, z: 0 };
  const keys = {};

  // spawn (colliders are filled by other modules before player.build runs; re-checked on first update)
  let spawn;
  const at = params.get('at');
  if (at) {
    const [sx, sz] = at.split(',').map(Number);
    if (Number.isFinite(sx) && Number.isFinite(sz)) { const f = findFree(world, sx, sz); spawn = { x: f.x, z: f.z, yaw: 0 }; }
  }
  if (!spawn) spawn = defaultSpawn(data, world);
  pos.set(spawn.x, EYE, spawn.z); yaw = spawn.yaw;

  ctx.player = {
    position: pos,
    get yaw() { return yaw; },
    teleport(x, z, y = yaw) {
      const f = findFree(world, x, z, 0);
      pos.x = f.x; pos.z = f.z; pos.y = eyeY = EYE; vy = 0; onGround = true; vel.x = vel.z = 0; yaw = y;
    },
  };

  // --- overlay ---
  const ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:rgba(10,10,14,.55);color:#fff;font:15px system-ui,sans-serif;cursor:pointer;z-index:50;user-select:none';
  ov.innerHTML = '<div style="padding:14px 30px;background:#C8102E;border-radius:6px;font-size:22px;font-weight:600;letter-spacing:.3px">Click to explore Carleton</div>' +
    '<div style="opacity:.85;font-size:13px;letter-spacing:.5px">WASD · Shift sprint · Space jump · M map</div>';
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

  const CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space', 'KeyC']);
  const inField = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;
  addEventListener('keydown', e => {
    if (inField(e)) return;
    if (e.code === 'Escape' && !locked()) { if (playing) setPlaying(false); return; }
    if (playing && CODES.has(e.code)) { keys[e.code] = true; e.preventDefault(); }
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

  let first = true;
  onUpdate(dt => {
    dt = Math.min(dt, 0.05);
    if (first) { // colliders were filled after our build: make sure the spawn is still free
      first = false;
      if (!at) { const s = defaultSpawn(data, world); pos.set(s.x, EYE, s.z); yaw = s.yaw; }
      else { const f = findFree(world, pos.x, pos.z); pos.x = f.x; pos.z = f.z; }
    }
    const f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    const s = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    yaw -= ((keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0)) * 1.8 * dt;
    const sprint = keys.ShiftLeft || keys.ShiftRight;
    const speed = fly ? FLY : sprint ? SPRINT : WALK;
    let wx = -Math.sin(yaw) * f + Math.cos(yaw) * s, wz = -Math.cos(yaw) * f - Math.sin(yaw) * s;
    const wl = Math.hypot(wx, wz); if (wl > 1) { wx /= wl; wz /= wl; }
    const tx = wx * speed, tz = wz * speed;
    const k = 1 - Math.exp(-(wl > 0 ? 10 : 12) * dt); // smooth accel/decel
    vel.x += (tx - vel.x) * k; vel.z += (tz - vel.z) * k;

    pos.y = eyeY;
    pos.x += vel.x * dt; pos.z += vel.z * dt;
    const hs = Math.hypot(vel.x, vel.z);

    if (fly) {
      pos.y += ((keys.Space ? 1 : 0) - (keys.KeyC ? 1 : 0)) * FLY * dt;
      if (pos.y < 0.5) pos.y = 0.5;
      bob = 0;
    } else {
      if (keys.Space && onGround) { vy = JUMP; onGround = false; }
      vy -= G * dt;
      let feet = pos.y - EYE + vy * dt;
      if (feet <= 0) { feet = 0; vy = 0; onGround = true; } else onGround = false;
      if (onGround) bob += hs * dt * 1.6;
      pos.y = feet + EYE;
      world.resolve(pos, feet);
    }
    const bobY = !fly && onGround ? Math.sin(bob * 2.2) * 0.035 * Math.min(1, hs / WALK) : 0;
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    eyeY = pos.y;
    pos.y = eyeY + bobY;
  });
}
