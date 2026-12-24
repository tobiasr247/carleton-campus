// A14 — drivable vehicles: arcade physics, cameras, enter/exit, engine sound. Models come from vehicle-models.js (A15).
import { createWorld, createGround } from './player.js';
import { inside } from './terrain.js';

const H = 1 / 120;                 // fixed physics step
const G = 9.8;
const CLIMB = 0.55;                // max rise/run a wheel may drive up
// [x, z, yaw] per vehicle, in SPECS order. yaw 0 = facing north (-z). Checked free of colliders again in build().
const SPOTS = [
  [-219.5, 403.2, 1.07], // e-scooter: a few steps from the default spawn on the quad
  [-219, 215, 3.14],   // moped: Library Road roadside
  [-60, 245, 0],       // golf cart: lot west of Campus Avenue
  [49, 70, 0],         // hatchback: P4
  [168, 111, 0],       // sedan: P11
  [212, -135, 0],      // pickup: P5
  [-213, -375, 0],     // campus van: P6
  [-354, 576, 0],      // wagon: P1
  [270, 117, 0],       // sports coupe: P3
  [45.4, 407.8, -1.7], // hypercar: kerbside on University Drive by Richcraft
  [-70.7, 256.7, 0.6], // FED truck: bay in the lot by the engineering buildings (Mackenzie)
];

const KERBSIDE = new Set([0, 1, 9]); // not in a marked lot

const FALLBACK = [ // id, name, length, width, height, wheelBase, track, wheelRadius, topSpeed, accel, steerMax, sound, two
  ['scooter', 'E-scooter', 1.15, 0.6, 1.2, 0.85, 0.3, 0.13, 9, 3, 0.6, 'ev', true],
  ['moped', 'Retro moped', 1.75, 0.7, 1.15, 1.25, 0.3, 0.26, 17, 3.5, 0.55, 'small', true],
  ['golfcart', 'Golf cart', 2.4, 1.2, 1.85, 1.65, 1.0, 0.22, 11, 3, 0.6, 'ev'],
  ['hatchback', 'Hatchback', 3.9, 1.75, 1.5, 2.55, 1.5, 0.31, 45, 5, 0.6, 'small'],
  ['sedan', 'Family sedan', 4.8, 1.85, 1.45, 2.8, 1.58, 0.33, 52, 5.5, 0.57, 'v6'],
  ['pickup', 'Pickup', 5.5, 2.0, 1.95, 3.5, 1.7, 0.41, 47, 4.8, 0.55, 'v6'],
  ['van', 'Campus van', 5.1, 2.0, 2.2, 3.2, 1.7, 0.34, 40, 3.8, 0.55, 'diesel'],
  ['wagon', "'80s wagon", 4.7, 1.75, 1.5, 2.7, 1.45, 0.32, 43, 4, 0.57, 'small'],
  ['coupe', 'Sports coupe', 4.4, 1.85, 1.3, 2.6, 1.6, 0.34, 70, 8, 0.57, 'v6'],
  ['hypercar', 'Vireo H9', 4.6, 2.0, 1.17, 2.8, 1.7, 0.35, 90, 12, 0.55, 'v12'],
].map(([id, name, length, width, height, wheelBase, track, wheelRadius, topSpeed, accel, steerMax, sound, two]) => ({
  id, name, length, width, height, wheelBase, track, wheelRadius, topSpeed, accel, brake: 11, steerMax, grip: 1, sound, twoWheel: !!two,
  seat: two ? [0, 1.55, 0.05] : [-width * 0.2, height * 0.82, 0.1], hood: [0, height * 0.75 + 0.15, -length * 0.22],
  chase: { dist: length + (two ? 2.2 : 2.6), height: Math.max(1.9, height + 0.75) },
}));

export function prepare(ctx) { // props.js (built before us) keeps parked scenery 8 m away from these
  ctx.vehicleSpots = SPOTS.map(s => s.slice());
}

function boxModel(spec, THREE) {
  const group = new THREE.Group(), { width: w, length: l, height: h, wheelRadius: r } = spec;
  const colours = [0x20b2aa, 0xe8c170, 0xf2f2f2, 0x2f6db5, 0x7d8590, 0x8a2b20, 0xe6e8ea, 0x9a7b4f, 0xc8102e, 0x1b1d22];
  const paint = new THREE.MeshStandardMaterial({ color: colours[FALLBACK.findIndex(s => s.id === spec.id)] ?? 0x888888, roughness: 0.35, metalness: 0.3 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.8 });
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; group.add(m); return m; };
  if (spec.twoWheel) {
    add(new THREE.BoxGeometry(w * 0.4, 0.14, l * 0.7), paint, 0, r + 0.08, 0.05);
    add(new THREE.BoxGeometry(0.08, h - r, 0.08), dark, 0, (h + r) / 2, -l * 0.35);
    add(new THREE.BoxGeometry(w, 0.05, 0.05), dark, 0, h, -l * 0.35);
  } else {
    add(new THREE.BoxGeometry(w, h * 0.4, l), paint, 0, r + h * 0.18, 0);
    add(new THREE.BoxGeometry(w * 0.86, h * 0.36, l * 0.5), dark, 0, r + h * 0.55, l * 0.08);
    add(new THREE.BoxGeometry(w * 0.88, 0.07, l * 0.4), paint, 0, r + h * 0.75, l * 0.1);
  }
  const wheels = [], wg = new THREE.CylinderGeometry(r, r, spec.twoWheel ? 0.08 : 0.22, 14).rotateZ(Math.PI / 2);
  for (const front of [true, false]) for (const left of spec.twoWheel ? [true] : [true, false]) {
    const node = add(wg, dark, spec.twoWheel ? 0 : (left ? -1 : 1) * spec.track / 2, r, (front ? -1 : 1) * spec.wheelBase / 2);
    wheels.push({ node, steer: front, front, left });
  }
  const lamp = new THREE.MeshBasicMaterial({ color: 0x551010 });
  add(new THREE.BoxGeometry(w * 0.7, 0.08, 0.04), lamp, 0, r + h * 0.28, l / 2 + (spec.twoWheel ? -0.15 : 0.01));
  return { group, wheels, setBrake: on => lamp.color.setHex(on ? 0xff2020 : 0x551010), setLights() { }, setLOD() { } };
}

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

export async function build(ctx) {
  const { THREE, scene, camera, data, colliders, terrain } = ctx;
  let models = null;
  try { models = await import('./vehicle-models.js'); } catch (e) { console.warn('vehicles: models unavailable, using boxes', e.message); }
  const specs = models?.SPECS?.length ? models.SPECS : FALLBACK;
  const ground = createGround(terrain, ctx.floors);
  const bootWorld = createWorld(colliders); // snapshot of what is solid now; at run time we use the player's world

  const VEHICLE_ROADS = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service|living_street)(_link)?$/;
  const roads = data.roads.filter(r => VEHICLE_ROADS.test(r.kind) && !r.tunnel && !r.tunnelKind);
  const water = data.areas.filter(a => a.kind === 'water' || a.kind === 'pool').map(a => {
    const xs = a.outer.map(p => p[0]), zs = a.outer.map(p => p[1]);
    return { ...a, box: [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)] };
  });
  const inWater = (x, z) => water.some(a => x > a.box[0] && x < a.box[1] && z > a.box[2] && z < a.box[3] && inside(x, z, a.outer) && !(a.holes || []).some(h => inside(x, z, h)));
  let stairs = null;
  const onStairs = (x, z, y) => {
    stairs ||= ctx.floors.filter(f => f.kind === 'stairs').map(f => {
      const xs = f.ring.map(p => p[0]), zs = f.ring.map(p => p[1]);
      return { f, b: [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)] };
    });
    return stairs.some(({ f, b }) => x > b[0] && x < b[1] && z > b[2] && z < b[3] && inside(x, z, f.ring) && Math.abs(f.heightAt(x, z) - y) < 1);
  };

  // ---------- spawn ----------
  function circlesFor(s) {
    const r = Math.max(0.3, s.width / 2), span = Math.max(0, s.length / 2 - r);
    const n = Math.max(2, Math.ceil(2 * span / (r * 0.9)) + 1);
    return { r, offs: Array.from({ length: n }, (_, i) => -span + 2 * span * i / (n - 1)) };
  }
  function freePose(world, x, z, yaw, c, spec, pad = 0.25) {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), y = ground.groundAt(x, z, terrain.heightAt(x, z) + 0.45);
    for (const o of c.offs) {
      const p = { x: x + fx * o, z: z + fz * o };
      if (world.resolve(p, y + 0.25, c.r + pad, spec.height)) return false;
      if (inWater(p.x, p.z) || Math.abs(ground.groundAt(p.x, p.z, y) - y) > 0.45) return false;
    }
    return !data.buildings.some(b => !ctx.skipBuildings?.has(b.id) && !(b.minHeight > 2) && inside(x, z, b.outer));
  }

  const vehicles = specs.slice(0, SPOTS.length).map((spec, i) => {
    let model;
    try { model = models?.makeVehicle ? models.makeVehicle(spec.id, THREE, ctx) : null; } catch (e) { console.warn('vehicles: model failed', spec.id, e.message); }
    model ||= boxModel(FALLBACK.find(f => f.id === spec.id) || { ...FALLBACK[i], ...spec }, THREE);
    const circ = circlesFor(spec);
    let [x, z, yaw] = SPOTS[i];
    // lot spots park in the nearest painted bay (ground.js)
    const bay = !KERBSIDE.has(i) && (ctx.parkingStalls || [])
      .filter(p => Math.hypot(p.x - x, p.z - z) < 7)
      .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))
      .find(p => freePose(bootWorld, p.x, p.z, p.yaw, circ, spec, 0.05));
    if (bay) ({ x, z, yaw } = bay);
    else if (!freePose(bootWorld, x, z, yaw, circ, spec)) {
      search: for (let r = 1; r <= 30; r += 1) for (let a = 0; a < 16; a++) {
        const qx = x + Math.cos(a / 16 * 6.2832) * r, qz = z + Math.sin(a / 16 * 6.2832) * r;
        if (freePose(bootWorld, qx, qz, yaw, circ, spec)) { x = qx; z = qz; break search; }
      }
    }
    const v = {
      spec, model, circ, name: spec.name, x, z, yaw, y: 0, vx: 0, vz: 0, vy: 0, vf: 0, steer: 0, pitch: 0, roll: 0, lean: 0,
      spin: 0, impact: 0, lod: '', brake: false, active: false, safe: [], prev: { x, y: 0, z, yaw },
      get speed() { return Math.abs(this.vf); },
      dyn: circ.offs.map(() => ({ x: 0, z: 0, r: circ.r, minY: 0, maxY: 0, owner: null })),
    };
    for (const d of v.dyn) d.owner = v;
    v.y = v.prev.y = ground.groundAt(x, z, terrain.heightAt(x, z) + 0.45);
    colliders.dynamic.push(...v.dyn);
    model.group.rotation.order = 'YXZ';
    scene.add(model.group);
    for (const w of model.wheels || []) w.node.rotation.order = 'YXZ';
    attitude(v); v.pitch = v.tPitch; v.roll = v.tRoll;
    pose(v, 1); syncDyn(v);
    ctx.vehicleSpots[i] = [x, z, yaw];
    ctx.interact.register({
      pos: () => ({ x: v.x, y: v.y + 1.2, z: v.z }), r: Math.max(2.8, spec.length / 2 + 1.7),
      label: () => `${spec.twoWheel ? 'Ride' : 'Drive'} ${spec.name}`, action: () => enter(v),
    });
    return v;
  });

  let current = null, acc = 0, scanT = 0;
  ctx.vehicles = {
    list: vehicles,
    get current() { return current; },
    enter: i => enter(vehicles[i]), exit: () => exit(),
    teleport: (i, x, z, yaw) => place(vehicles[i], x, z, yaw ?? vehicles[i].yaw),
  };

  // ---------- physics ----------
  function syncDyn(v) {
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    v.circ.offs.forEach((o, i) => { const d = v.dyn[i]; d.x = v.x + fx * o; d.z = v.z + fz * o; d.minY = v.y; d.maxY = v.y + v.spec.height; });
  }

  // Parked cars sleep: their matrices are computed once and three.js skips the whole subtree until woken.
  const asleep = () => { };
  function sleep(v) { const g = v.model.group; delete g.updateMatrixWorld; g.updateMatrixWorld(true); g.updateMatrixWorld = asleep; }
  const wake = v => { delete v.model.group.updateMatrixWorld; };

  // height under the four wheels -> target y, pitch, roll
  function attitude(v) {
    const s = v.spec, fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = -fz, rz = fx;
    const hb = s.wheelBase / 2, ht = (s.twoWheel ? 0.3 : s.track) / 2;
    const at = (a, b) => ground.groundAt(v.x + fx * a + rx * b, v.z + fz * a + rz * b, v.y);
    const fl = at(hb, -ht), fr = at(hb, ht), bl = at(-hb, -ht), br = at(-hb, ht);
    v.tY = (fl + fr + bl + br) / 4;
    v.tPitch = clamp(Math.atan2((fl + fr - bl - br) / 2, s.wheelBase), -0.6, 0.6);
    v.tRoll = s.twoWheel ? 0 : clamp(Math.atan2((fr + br - fl - bl) / 2, s.track), -0.4, 0.4);
  }

  // true if moving the car by (dx,dz) would drive a leading wheel into a ledge, bank or stair
  function ledge(v, dx, dz) {
    const s = v.spec, d = Math.hypot(dx, dz);
    if (d < 1e-6) return false;
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = -fz, rz = fx;
    const dir = dx * fx + dz * fz >= 0 ? 1 : -1, ux = dx / d, uz = dz / d;
    const ht = s.twoWheel ? 0 : s.track / 2;
    for (const side of [-ht, 0, ht]) {
      const wx = v.x + fx * dir * s.wheelBase / 2 + rx * side, wz = v.z + fz * dir * s.wheelBase / 2 + rz * side;
      const h0 = ground.groundAt(wx, wz, v.y), h1 = ground.groundAt(wx + ux * 0.4, wz + uz * 0.4, Math.max(h0, v.y));
      // kerbs and deck joints (<= 0.35 m) pass; taller ledges, and banks steeper than CLIMB, are walls
      if (h1 - h0 > 0.35) return true;
      if (h1 - h0 > 0.4 * CLIMB && ground.groundAt(wx + ux * 1.6, wz + uz * 1.6, h1 + 0.45) - h0 > 1.6 * CLIMB) return true;
      if (!s.twoWheel && h1 - h0 > 0.08 && onStairs(wx + ux * 0.4, wz + uz * 0.4, h1)) return true;
    }
    return false;
  }

  function collide(v, world) {
    let px = 0, nx = 0, pz = 0, nz = 0, turn = 0, hit = false;
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = -fz, rz = fx;
    const span = v.circ.offs[v.circ.offs.length - 1];
    for (const o of v.circ.offs) {
      const cx = v.x + fx * o, cz = v.z + fz * o, p = { x: cx, z: cz };
      if (!world.resolve(p, v.y + 0.25, v.circ.r, v.spec.height - 0.25, v)) continue;
      const dx = p.x - cx, dz = p.z - cz;
      hit = true;
      px = Math.max(px, dx); nx = Math.min(nx, dx); pz = Math.max(pz, dz); nz = Math.min(nz, dz);
      turn -= o * (dx * rx + dz * rz) / (span * span + v.circ.r * v.circ.r) * 0.35;
    }
    if (!hit) return;
    const dx = px + nx, dz = pz + nz, d = Math.hypot(dx, dz);
    v.x += dx; v.z += dz;
    v.yaw += clamp(turn, -0.05, 0.05);
    if (d < 1e-5) return;
    const ux = dx / d, uz = dz / d, vn = v.vx * ux + v.vz * uz;
    if (vn < 0) {
      v.vx -= ux * vn * 1.15; v.vz -= uz * vn * 1.15;
      const scrape = 1 - Math.min(0.3, -vn * 0.02);
      v.vx *= scrape; v.vz *= scrape;
      v.impact = Math.max(v.impact, -vn);
    }
  }

  function step(v, inp, world) {
    const s = v.spec, gripA = (s.grip > 4 ? s.grip : (s.grip || 1) * 11), brakeA = s.brake > 3 ? s.brake : (s.brake || 1) * 11;
    let fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = -fz, rz = fx;
    let vf = v.vx * fx + v.vz * fz, vr = v.vx * rx + v.vz * rz;
    const air = v.y > v.tY + 0.15;
    // steering: full lock when slow, limited by grip when fast (so the car never spins from the arrow keys alone)
    const lockByGrip = Math.atan(s.wheelBase * gripA * (inp.hand ? 1.5 : 0.95) / Math.max(1, vf * vf));
    const lock = Math.min(s.steerMax, lockByGrip);
    const target = inp.steer * lock, rate = (inp.steer && Math.abs(target) > Math.abs(v.steer) ? 2.6 : 5) * s.steerMax;
    v.steer += clamp(target - v.steer, -rate * H, rate * H);
    v.steer = clamp(v.steer, -lock, lock);
    // drive / brake / reverse
    let a = 0, braking = 0;
    const vrev = Math.min(9, s.topSpeed * 0.3);
    if (inp.fwd) { if (vf < -0.5) braking = brakeA; else a += s.accel * Math.max(0, 1 - Math.pow(Math.max(0, vf) / s.topSpeed, 3)); }
    if (inp.back) { if (vf > 0.5) braking = brakeA; else a -= s.accel * 0.6 * Math.max(0, 1 - Math.pow(Math.max(0, -vf) / vrev, 3)); }
    if (inp.stop) braking = brakeA;
    v.brake = braking > 0 || !!inp.hand;
    if (!air) {
      vf += (a - G * Math.sin(v.pitch) * 0.45) * H;
      let drag = (inp.fwd || inp.back ? 0.1 : 0.9 + 0.012 * Math.abs(vf)) + braking + (inp.hand ? brakeA * 0.35 : 0);
      vf -= Math.sign(vf) * Math.min(Math.abs(vf), drag * H);
      if (!inp.fwd && !inp.back && Math.abs(vf) < 0.35) vf = 0; // parked: hold on slopes
      // yaw from the front wheels (handbrake lets the tail swing), then re-express the unchanged velocity
      const wx = fx * vf + rx * vr, wz = fz * vf + rz * vr;
      v.yaw -= vf * Math.tan(v.steer) / s.wheelBase * (inp.hand && Math.abs(vf) > 5 ? 1.45 : 1) * H;
      fx = -Math.sin(v.yaw); fz = -Math.cos(v.yaw); rx = -fz; rz = fx;
      vf = wx * fx + wz * fz; vr = wx * rx + wz * rz;
      // grip: pull the velocity back onto the new heading
      const g = inp.hand ? gripA * 0.28 : gripA * 1.6;
      const cut = Math.min(Math.abs(vr), (g + Math.abs(vr) * (inp.hand ? 0.3 : 4)) * H);
      const total = Math.hypot(vf, vr);
      vr -= Math.sign(vr) * cut;
      if (!inp.hand && Math.abs(vf) > 1) vf = Math.sign(vf) * Math.min(total, Math.hypot(vf, Math.sqrt(Math.max(0, total * total - vf * vf - vr * vr)) * 0.9));
    }
    v.vx = fx * vf + rx * vr; v.vz = fz * vf + rz * vr;
    // move in slices of at most 0.2 m so nothing thin is skipped
    const speed = Math.hypot(v.vx, v.vz), n = Math.max(1, Math.ceil(speed * H / Math.min(0.2, v.circ.r * 0.5)));
    for (let i = 0; i < n; i++) {
      const dx = v.vx * H / n, dz = v.vz * H / n;
      if (!air && ledge(v, dx, dz)) { v.impact = Math.max(v.impact, speed); v.vx *= -0.15; v.vz *= -0.15; break; }
      v.x += dx; v.z += dz;
      collide(v, world);
    }
    const b = terrain.bounds;
    if (b) { v.x = clamp(v.x, b.x0 + 4, b.x1 - 4); v.z = clamp(v.z, b.z0 + 4, b.z1 - 4); }
    v.vf = v.vx * -Math.sin(v.yaw) + v.vz * -Math.cos(v.yaw);
    // vertical
    attitude(v);
    if (v.tY < v.y - Math.max(0.25, speed * H * 0.7)) { v.vy -= G * H; v.y = Math.max(v.tY, v.y + v.vy * H); if (v.y === v.tY) v.vy = 0; }
    else { v.y = v.tY; v.vy = 0; }
    const k = 1 - Math.exp(-18 * H);
    v.pitch += (v.tPitch - v.pitch) * k; v.roll += (v.tRoll - v.roll) * k;
    const latA = vf * vf * Math.tan(v.steer) / s.wheelBase;
    v.lean += ((s.twoWheel ? -clamp(Math.atan(latA / G), -0.6, 0.6) : -clamp(latA * 0.004, -0.04, 0.04)) - v.lean) * (1 - Math.exp(-8 * H));
    v.spin -= vf * H / s.wheelRadius;
  }

  function nearestRoad(x, z) {
    let best = null, bd = 1e9;
    for (const r of roads) for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1), px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
      if (d < bd) { bd = d; best = { x: px, z: pz, dx, dz, road: r }; }
    }
    return best;
  }

  function place(v, x, z, yaw, yRef) {
    v.x = x; v.z = z; v.yaw = yaw; v.vx = v.vz = v.vy = v.vf = v.steer = v.lean = 0;
    v.y = ground.groundAt(x, z, yRef ?? terrain.heightAt(x, z) + 0.45);
    attitude(v); v.y = v.tY; v.pitch = v.tPitch; v.roll = v.tRoll;
    Object.assign(v.prev, { x, y: v.y, z, yaw });
    syncDyn(v);
    pose(v, 1);
    if (v !== current) sleep(v);
    scanT = 0;
  }

  function resetToRoad(v) {
    const n = nearestRoad(v.x, v.z); if (!n) return;
    let yaw = Math.atan2(-n.dx, -n.dz);
    if (Math.abs(wrap(yaw - v.yaw)) > Math.PI / 2) yaw = wrap(yaw + Math.PI);
    // keep to the right-hand lane
    const off = Math.min(2, (n.road.width || 6) / 4), x = n.x + Math.cos(yaw) * off, z = n.z - Math.sin(yaw) * off;
    place(v, x, z, yaw, n.road.bridge ? 1e9 : undefined);
  }

  function pose(v, alpha) {
    const g = v.model.group, p = v.prev;
    g.position.set(p.x + (v.x - p.x) * alpha, p.y + (v.y - p.y) * alpha, p.z + (v.z - p.z) * alpha);
    g.rotation.set(v.pitch, p.yaw + wrap(v.yaw - p.yaw) * alpha, v.roll + v.lean);
    for (const w of v.model.wheels || []) {
      w.node.rotation.x = v.spin;
      if (w.steer) w.node.rotation.y = -v.steer;
    }
  }

  // ---------- enter / exit ----------
  let camMode = 0, camYaw = 0, camOff = 0, pitchOff = 0, lastYaw = 0, lastPitch = 0, idleLook = 9, camDist = 0, fov0 = camera.fov, safeT = 0;
  function enter(v) {
    if (current || !ctx.player || ctx.player.riding) return;
    current = v; v.active = true; fov0 = camera.fov; wake(v); acc = 0; scanT = 0;
    ctx.player.setRide(v);
    ctx.player.face(v.yaw); camYaw = v.yaw; camOff = 0; lastYaw = v.yaw; lastPitch = ctx.player.pitch; pitchOff = 0; camDist = v.spec.chase.dist;
    const bar = v.model.beacon ? ' · L light bar' : '';
    ctx.interact.exclusive = { label: () => (v.speed > 5 ? 'Slow down to get out' : 'Get out') + bar, action: () => exit() };
    v.model.setLights?.(true);
    if (audio.ac) audio.ac.resume();
    ctx.ui?.toast?.('WASD drive · Space handbrake · C camera · R reset · N sound · E get out');
    if (bar) ctx.ui?.toast?.('Press L to flash the light bar');
  }

  function exitSpot(v) {
    const world = ctx.player.world, s = v.spec;
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = -fz, rz = fx;
    const side = s.width / 2 + 0.75, end = s.length / 2 + 0.8;
    const tries = [[0, -side], [0, side], [-s.wheelBase / 2, -side], [-s.wheelBase / 2, side], [s.wheelBase / 2, -side], [s.wheelBase / 2, side], [-end, 0], [end, 0]];
    const clear = (x, z, y) => !world.resolve({ x, z }, y + 0.1, 0.36, 1.7, v);
    for (const [a, b] of tries) {
      const x = v.x + fx * a + rx * b, z = v.z + fz * a + rz * b, y = ground.groundAt(x, z, v.y);
      if (Math.abs(y - v.y) > 0.9 || inWater(x, z)) continue;
      let ok = true;
      for (let k = 1; k <= 6 && ok; k++) ok = clear(v.x + (x - v.x) * k / 6, v.z + (z - v.z) * k / 6, v.y); // no wall in between
      // also not inside another vehicle
      if (ok && !colliders.dynamic.some(d => Math.hypot(d.x - x, d.z - z) < d.r + 0.34)) return { x, z, y };
    }
    return null;
  }

  function exit() {
    const v = current; if (!v) return;
    if (v.speed > 5) { ctx.ui?.toast?.('Slow down first'); return; }
    const spot = exitSpot(v);
    if (!spot) { ctx.ui?.toast?.('No room to get out here'); return; }
    current = null; v.active = false; v.brake = false; v.model.setBrake?.(false); v.model.setLights?.(false);
    v.vx = v.vz = v.vf = v.steer = v.lean = 0; Object.assign(v.prev, { x: v.x, y: v.y, z: v.z, yaw: v.yaw }); pose(v, 1); syncDyn(v); sleep(v); scanT = 0;
    ctx.interact.exclusive = null;
    camera.fov = fov0; camera.updateProjectionMatrix();
    ctx.player.setRide(null, { x: spot.x, z: spot.z, y: spot.y + 0.1, yaw: v.yaw });
    audio.update(null);
  }

  // ---------- camera ----------
  const tmp = new THREE.Vector3(), eul = new THREE.Euler(0, 0, 0, 'YXZ'), look = new THREE.Vector3();
  function drivingCamera(v, dt) {
    const s = v.spec, g = v.model.group, pl = ctx.player;
    const dy = wrap(pl.yaw - lastYaw), dp = pl.pitch - lastPitch;
    lastYaw = pl.yaw; lastPitch = pl.pitch;
    if (dy || dp) idleLook = 0; else idleLook += dt;
    camOff = wrap(camOff + dy); pitchOff = clamp(pitchOff + dp, -0.8, 0.8);
    if (idleLook > 1.5 && v.speed > 2) { const k = Math.exp(-3 * dt); camOff *= k; pitchOff *= k; }
    const fov = fov0 + 12 * clamp((v.speed - 12) / 50, 0, 1);
    if (Math.abs(camera.fov - fov) > 0.1) { camera.fov += (fov - camera.fov) * (1 - Math.exp(-4 * dt)); camera.updateProjectionMatrix(); }
    const shake = v.shake > 0.01 ? v.shake * 0.12 * Math.sin(performance.now() * 0.07) : 0;
    if (camMode) {
      const p = camMode === 1 ? s.hood : s.seat;
      g.updateMatrixWorld();
      camera.position.set(p[0], p[1] + shake * 0.3, p[2]).applyMatrix4(g.matrixWorld);
      eul.set(pitchOff, camOff, 0);
      camera.quaternion.setFromEuler(eul).premultiply(g.quaternion);
      return;
    }
    camYaw += wrap(v.yaw - camYaw) * (1 - Math.exp(-(3 + Math.min(5, v.speed * 0.2)) * dt));
    const yaw = camYaw + camOff, bx = Math.sin(yaw), bz = Math.cos(yaw); // unit vector pointing behind
    const dist = s.chase.dist + Math.min(2, v.speed * 0.04), p = g.position;
    const top = p.y + Math.max(1.1, s.height * 0.95);
    const camY = p.y + s.chase.height - pitchOff * dist * 0.7;
    // march out from the car; stop before anything solid
    const world = pl.world;
    let clearD = dist;
    for (let d = 0.4; d <= dist + 0.001; d += 0.35) {
      const x = p.x + bx * d, z = p.z + bz * d, y = top + (camY - top) * d / dist;
      if (world.resolve({ x, z }, y - 0.2, 0.3, 0.4, v)) { clearD = Math.max(0.3, d - 0.4); break; }
    }
    camDist = clearD < camDist ? clearD : camDist + (clearD - camDist) * (1 - Math.exp(-3 * dt));
    const cx = p.x + bx * camDist, cz = p.z + bz * camDist;
    let cy = top + (camY - top) * camDist / dist + (1 - camDist / dist) * 0.6;
    const gh = ground.groundAt(cx, cz, p.y + s.height);
    if (cy < gh + 0.35) cy = gh + 0.35;
    camera.position.set(cx, cy + shake, cz);
    look.set(p.x - bx * 2.5, p.y + s.height * 0.7 + pitchOff * 1.5, p.z - bz * 2.5);
    camera.lookAt(look);
  }

  // ---------- sound ----------
  const audio = {
    ac: null, muted: false, nodes: null,
    start() {
      if (this.ac) return;
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      try {
        const ac = this.ac = new AC(), out = ac.createGain(), lp = ac.createBiquadFilter();
        out.gain.value = 0; lp.type = 'lowpass'; lp.frequency.value = 600; lp.connect(out); out.connect(ac.destination);
        const o1 = ac.createOscillator(), o2 = ac.createOscillator(); o1.type = 'sawtooth'; o2.type = 'square';
        o1.connect(lp); o2.connect(lp); o1.start(); o2.start();
        const noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate), ch = noise.getChannelData(0);
        for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
        const src = ac.createBufferSource(); src.buffer = noise; src.loop = true;
        const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 2;
        const skid = ac.createGain(); skid.gain.value = 0; src.connect(bp); bp.connect(skid); skid.connect(ac.destination); src.start();
        this.nodes = { out, lp, o1, o2, skid };
      } catch (e) { console.warn('vehicles: no audio', e.message); }
    },
    update(v, inp) {
      if (!this.nodes) return;
      const { out, lp, o1, o2, skid } = this.nodes, t = this.ac.currentTime;
      const set = (p, val) => p.setTargetAtTime(val, t, 0.06);
      if (!v || this.muted || !ctx.input?.playing) { set(out.gain, 0); set(skid.gain, 0); return; }
      const s = v.spec, kind = s.sound || 'small', frac = clamp(v.speed / s.topSpeed, 0, 1), load = inp.fwd || inp.back ? 1 : 0;
      const ev = kind === 'ev';
      const rpm = ev ? 0.3 + frac * 3 : 0.55 + (v.speed < 0.5 ? 0 : (frac < 0.03 ? frac * 15 : (Math.sqrt(frac) * 5 % 1) * 0.8 + frac)) + load * 0.15;
      const base = { ev: 180, small: 68, v6: 56, v12: 100, diesel: 40 }[kind] || 60;
      const type = ev ? 'sine' : 'sawtooth';
      if (o1.type !== type) { o1.type = type; o2.type = ev ? 'sine' : 'square'; }
      set(o1.frequency, base * rpm); set(o2.frequency, base * rpm * (ev ? 2.01 : kind === 'v12' ? 1.5 : 0.5));
      set(lp.frequency, ev ? 2000 : 350 + rpm * (kind === 'v12' ? 1100 : 500) + load * 250);
      set(out.gain, ev ? 0.012 + frac * 0.02 : 0.03 + load * 0.025);
      const slide = Math.abs(v.vx * Math.cos(v.yaw) - v.vz * Math.sin(v.yaw));
      set(skid.gain, slide > 2 ? Math.min(0.08, slide * 0.008) : 0);
    },
  };
  const gesture = () => { audio.start(); audio.ac?.state === 'suspended' && audio.ac.resume(); };
  addEventListener('pointerdown', gesture);
  addEventListener('keydown', e => {
    if (!ctx.input?.playing) return;
    gesture();
    if (e.repeat) return;
    if (e.code === 'KeyN') { audio.muted = !audio.muted; ctx.ui?.toast?.(audio.muted ? 'Sound off' : 'Sound on'); }
    if (!current) return;
    if (e.code === 'KeyC') { camMode = (camMode + 1) % 3; camOff = pitchOff = 0; ctx.ui?.toast?.(['Chase camera', 'Hood camera', 'Driver camera'][camMode]); }
    if (e.code === 'KeyR') resetToRoad(current);
    if (e.code === 'KeyL' && current.model.beacon) ctx.ui?.toast?.(current.model.beacon() ? 'Light bar on' : 'Light bar off');
  });

  // ---------- loop ----------
  const nearR = ctx.quality?.level === 'low' ? 22 : 40;
  let lx = 1e9, lz = 1e9;
  const far = ctx.quality?.level === 'low' ? 220 : 450;
  ctx.onUpdate(dt => {
    const v = current;
    if (v && ctx.input) {
      const k = ctx.input.keys, on = ctx.input.playing;
      const inp = {
        fwd: on && !!(k.KeyW || k.ArrowUp), back: on && !!(k.KeyS || k.ArrowDown), hand: on && !!k.Space, stop: !on,
        steer: on ? (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0) : 0,
      };
      const world = ctx.player.world;
      v.impact = 0;
      acc = Math.min(acc + dt, 0.1);
      while (acc >= H) {
        acc -= H;
        Object.assign(v.prev, { x: v.x, y: v.y, z: v.z, yaw: v.yaw });
        step(v, inp, world);
      }
      v.shake = Math.max((v.shake || 0) * Math.exp(-6 * dt), Math.min(1, Math.max(0, v.impact - 2) / 15));
      safeT += dt;
      const wet = inWater(v.x, v.z) && v.y < terrain.heightAt(v.x, v.z) + 0.6;
      if (wet) {
        const s = v.safe[0];
        if (s) place(v, s.x, s.z, s.yaw, s.y + 0.2); else resetToRoad(v);
        ctx.ui?.toast?.('Splash! Back to dry land');
      } else if (safeT > 1) {
        safeT = 0; v.safe.push({ x: v.x, z: v.z, y: v.y, yaw: v.yaw }); if (v.safe.length > 3) v.safe.shift();
      }
      syncDyn(v);
      pose(v, acc / H);
      v.model.setBrake?.(v.brake);
      if (v.model.steeringWheel) v.model.steeringWheel.rotation.z = -v.steer * 5;
      drivingCamera(v, dt);
      audio.update(v, inp);
    }
    // visibility / LOD: only a few times a second, or when the camera has moved
    scanT -= dt;
    const cx = camera.position.x, cz = camera.position.z;
    if (scanT > 0 && Math.abs(cx - lx) + Math.abs(cz - lz) < 3) return;
    scanT = 0.3; lx = cx; lz = cz;
    for (const o of vehicles) {
      const d = Math.hypot(o.x - cx, o.z - cz), seen = d < far, lod = o === current || d < nearR ? 'near' : 'far';
      o.model.group.visible = seen;
      if (seen && lod !== o.lod) { o.lod = lod; o.model.setLOD?.(lod); if (o !== current) sleep(o); }
    }
  });
}
