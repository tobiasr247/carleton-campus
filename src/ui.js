// HUD: minimap, full map (M), location label, compass, crosshair, toasts, help (H). Owner: A8.
export const claims = [];

const RED = '#C8102E';
const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Barlow:wght@500;600;700&display=swap');
#ui{position:fixed;inset:0;pointer-events:none;z-index:20;font-family:Barlow,system-ui,sans-serif;color:#fff}
#ui *{box-sizing:border-box}
.hud-cross{position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px;border-radius:50%;background:#fff;box-shadow:0 0 0 1.5px rgba(0,0,0,.6)}
.hud-compass{position:absolute;left:50%;top:10px;transform:translateX(-50%);width:min(440px,60vw);height:30px;border-radius:15px;background:rgba(0,0,0,.55);border-bottom:2px solid ${RED}}
.hud-compass canvas{width:100%;height:100%;display:block}
.hud-loc{position:absolute;left:50%;top:54px;transform:translateX(-50%);padding:7px 20px;background:rgba(0,0,0,.72);border-left:4px solid ${RED};font-weight:600;font-size:20px;letter-spacing:.3px;opacity:0;transition:opacity .6s;white-space:nowrap}
.hud-loc.on{opacity:1}
.hud-mini{position:absolute;right:16px;bottom:16px;width:200px;height:200px;border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 3px ${RED},0 4px 14px rgba(0,0,0,.5);overflow:hidden;background:#2b3a2b}
.hud-mini canvas{width:100%;height:100%;display:block}
.hud-n{position:absolute;right:108px;bottom:105px;width:22px;height:22px;line-height:22px;text-align:center;border-radius:50%;background:${RED};font-weight:700;font-size:14px}
.hud-hint{position:absolute;left:16px;bottom:14px;font-size:14px;font-weight:500;padding:4px 10px;background:rgba(0,0,0,.55);border-radius:4px}
.hud-hint b{color:#fff;background:${RED};padding:0 6px;border-radius:3px;margin-right:4px}
.hud-toasts{position:absolute;left:50%;bottom:90px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:6px}
.hud-toast{background:rgba(0,0,0,.8);border-left:4px solid ${RED};padding:7px 16px;font-size:16px;font-weight:500;animation:hudt 3s forwards}
@keyframes hudt{0%{opacity:0;transform:translateY(8px)}10%,85%{opacity:1;transform:none}100%{opacity:0}}
.hud-help,.hud-map{position:absolute;display:none;pointer-events:auto}
.hud-help.on{display:block;left:50%;top:50%;transform:translate(-50%,-50%);background:rgba(0,0,0,.88);border-top:4px solid ${RED};padding:20px 28px;min-width:320px}
.hud-help h2{margin:0 0 10px;font-size:22px}
.hud-help td{padding:3px 0;font-size:16px}.hud-help td:first-child{padding-right:24px;font-weight:700;color:#ff6b84}
.hud-map.on{display:flex;inset:0;background:rgba(10,10,12,.92)}
.hud-side{width:300px;padding:18px;display:flex;flex-direction:column;gap:10px;border-right:3px solid ${RED};background:#000}
.hud-side h2{margin:0;font-size:24px}.hud-side h2 span{color:${RED}}
.hud-side input{font:inherit;font-size:16px;padding:8px 10px;border:2px solid #444;background:#111;color:#fff;border-radius:4px;outline:none}
.hud-side input:focus{border-color:${RED}}
.hud-list{overflow:auto;flex:1}
.hud-list div{padding:6px 8px;cursor:pointer;font-size:15px;border-bottom:1px solid #222}
.hud-list div:hover{background:${RED}}
.hud-side small{opacity:.7}
.hud-mapc{flex:1;position:relative}
.hud-mapc canvas{position:absolute;inset:0;width:100%;height:100%;cursor:crosshair}
`;

const DISPLAY = [[/^Nideyin/, 'Nideyinàn Centre (University Centre)'], [/^Pigiarvik/, 'Pigiarvik (Robertson Hall)']];
const disp = n => { for (const [re, s] of DISPLAY) if (re.test(n)) return s; return n; };
const inPoly = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const edgeDist = (x, z, r) => { let m = 1e9; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [ax, az] = r[j], [bx, bz] = r[i], dx = bx - ax, dz = bz - az; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); m = Math.min(m, Math.hypot(x - ax - t * dx, z - az - t * dz)); } return m; };

export function build(ctx) {
  const root = document.getElementById('ui');
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  root.innerHTML = `<div class="hud-cross"></div><div class="hud-compass"><canvas width="880" height="60"></canvas></div>
<div class="hud-loc"></div><div class="hud-mini"><canvas width="400" height="400"></canvas></div><div class="hud-n">N</div>
<div class="hud-hint"><b>H</b>controls &nbsp; <b>M</b>map</div><div class="hud-toasts"></div>
<div class="hud-help"><h2>Controls</h2><table>
<tr><td>W A S D</td><td>Move</td></tr><tr><td>Mouse</td><td>Look (click to capture)</td></tr><tr><td>Shift</td><td>Sprint</td></tr>
<tr><td>Space</td><td>Jump</td></tr><tr><td>M</td><td>Campus map and teleport</td></tr><tr><td>H</td><td>Show or hide this panel</td></tr><tr><td>Esc</td><td>Release mouse / close</td></tr></table></div>
<div class="hud-map"><div class="hud-side"><h2>Carleton <span>Map</span></h2><input placeholder="Search buildings" autocomplete="off"><div class="hud-list"></div><small>Click a building or result to teleport. Esc or M to close.</small></div><div class="hud-mapc"><canvas></canvas></div></div>`;
  const $ = s => root.querySelector(s);
  const compass = $('.hud-compass canvas'), cctx = compass.getContext('2d');
  const mini = $('.hud-mini canvas'), mctx = mini.getContext('2d');
  const locEl = $('.hud-loc'), helpEl = $('.hud-help'), mapEl = $('.hud-map'), mapc = $('.hud-mapc canvas'), input = $('.hud-side input'), list = $('.hud-list');

  // --- buildings ---
  const bs = ctx.data.buildings.filter(b => b.outer && b.outer.length > 2).map(b => {
    const c = b.outer.reduce((a, p) => [a[0] + p[0] / b.outer.length, a[1] + p[1] / b.outer.length], [0, 0]);
    return { b, c, name: b.name ? disp(b.name) : '' };
  });
  const named = bs.filter(o => o.name).sort((a, b) => a.name.localeCompare(b.name));

  // --- prerender campus once ---
  const bd = ctx.data.bounds, S = 1.5, PAD = 20;
  const W = Math.ceil((bd.maxX - bd.minX + 2 * PAD) * S), H = Math.ceil((bd.maxZ - bd.minZ + 2 * PAD) * S);
  const base = document.createElement('canvas'); base.width = W; base.height = H;
  const g = base.getContext('2d');
  const px = x => (x - bd.minX + PAD) * S, pz = z => (z - bd.minZ + PAD) * S;
  const ring = (r) => { r.forEach(([x, z], i) => i ? g.lineTo(px(x), pz(z)) : g.moveTo(px(x), pz(z))); g.closePath(); };
  g.fillStyle = '#d9d6cc'; g.fillRect(0, 0, W, H);
  const AREA = { grass: '#b5cf9a', wood: '#93b87a', water: '#7fb3e0', pool: '#7fb3e0', wetland: '#a6c9b8', parking: '#bdbdbd', pitch: '#a3d18a' };
  for (const a of ctx.data.areas) { if (!AREA[a.kind]) continue; g.fillStyle = AREA[a.kind]; g.beginPath(); ring(a.outer); (a.holes || []).forEach(ring); g.fill('evenodd'); }
  const T = ctx.terrain;
  if (T && T.heightAt) { // hillshade, rendered once (2 m cells, light from NW)
    const cs = 2, gw = Math.ceil(W / S / cs), gh = Math.ceil(H / S / cs), hs = document.createElement('canvas'); hs.width = gw; hs.height = gh;
    const hx = hs.getContext('2d'), im = hx.createImageData(gw, gh), hgt = (i, j) => T.heightAt(bd.minX - PAD + i * cs, bd.minZ - PAD + j * cs);
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      const dx = (hgt(i + 1, j) - hgt(i - 1, j)) / (2 * cs), dz = (hgt(i, j + 1) - hgt(i, j - 1)) / (2 * cs);
      const sh = Math.max(-1, Math.min(1, (dx + dz) * 1.6)); // + = facing away from NW light -> dark
      const o = (j * gw + i) * 4, v = sh > 0 ? 40 : 255; im.data[o] = im.data[o + 1] = im.data[o + 2] = v; im.data[o + 3] = Math.abs(sh) * (sh > 0 ? 150 : 70);
    }
    hx.putImageData(im, 0, 0); g.imageSmoothingEnabled = true; g.drawImage(hs, 0, 0, W, H);
  }
  const lines = r => { g.beginPath(); r.pts.forEach(([x, z], i) => i ? g.lineTo(px(x), pz(z)) : g.moveTo(px(x), pz(z))); };
  const road = (kinds, w, col, cap) => { g.strokeStyle = col; g.lineWidth = w * S; g.lineCap = g.lineJoin = 'round'; for (const r of ctx.data.roads) { if (!kinds.includes(r.kind) || r.campusTunnel) continue; g.beginPath(); r.pts.forEach(([x, z], i) => i ? g.lineTo(px(x), pz(z)) : g.moveTo(px(x), pz(z))); g.stroke(); } };
  road(['waterway_river', 'waterway_canal', 'waterway_stream'], 8, '#7fb3e0');
  road(['footway', 'path', 'cycleway'], 2, '#f4efe4');
  // stairs: short hatch ticks across the way
  g.strokeStyle = '#6b5f52'; g.lineWidth = 1; g.lineCap = 'butt';
  for (const r of ctx.data.roads) { if (r.kind !== 'steps' || r.campusTunnel) continue; g.fillStyle = '#f4efe4';
    for (let i = 1; i < r.pts.length; i++) { const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], L = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / L, uz = (bz - az) / L, hw = 1.6 * S;
      g.beginPath(); for (let d = 0; d <= L; d += 0.9) { const X = px(ax + ux * d), Z = pz(az + uz * d); g.moveTo(X - uz * hw, Z + ux * hw); g.lineTo(X + uz * hw, Z - ux * hw); } g.stroke(); } }
  road(['service', 'residential', 'unclassified'], 5, '#fff');
  road(['tertiary', 'secondary', 'secondary_link', 'primary', 'primary_link', 'trunk', 'trunk_link'], 9, '#f2c36b');
  // bridges: dark casing + light deck, drawn over the ways beneath
  for (const r of ctx.data.roads) { if (!r.bridge || r.campusTunnel || r.kind === 'steps' || r.kind.startsWith('waterway')) continue; const w = Math.max(2.5, r.width || 3);
    g.lineCap = 'butt'; g.lineJoin = 'round'; g.strokeStyle = '#4a4540'; g.lineWidth = (w + 1.6) * S; lines(r); g.stroke(); g.strokeStyle = '#efe8d8'; g.lineWidth = w * S; lines(r); g.stroke(); }
  for (const o of bs) { g.fillStyle = o.b.campus ? '#5b5b63' : '#c3b9ad'; g.beginPath(); ring(o.b.outer); g.fill(); if (o.b.campus) { g.strokeStyle = '#2a2a30'; g.lineWidth = 1; g.stroke(); } }
  g.fillStyle = '#c8c8d0'; g.beginPath(); for (const o of bs) if (o.name === 'Dunton Tower') ring(o.b.outer); g.fill();

  // --- state ---
  const cam = ctx.camera, dir = new ctx.THREE.Vector3();
  const pose = () => { const p = ctx.player && ctx.player.position || cam.position; cam.getWorldDirection(dir); return { x: p.x, z: p.z, yaw: Math.atan2(-dir.x, -dir.z) }; };
  let mapOpen = false, helpOpen = false, locName = '', locT = 0, elTxt = '';

  function drawMini(p) {
    const R = 200, k = 0.8; // canvas px per metre (400 px canvas)
    mctx.setTransform(1, 0, 0, 1, 0, 0); mctx.clearRect(0, 0, R * 2, R * 2); mctx.fillStyle = '#2b3a2b'; mctx.fillRect(0, 0, R * 2, R * 2);
    mctx.translate(R, R); mctx.rotate(p.yaw); mctx.scale(k / S, k / S); mctx.translate(-px(p.x), -pz(p.z));
    mctx.drawImage(base, 0, 0);
    mctx.setTransform(1, 0, 0, 1, 0, 0); mctx.translate(R, R);
    mctx.fillStyle = RED; mctx.strokeStyle = '#fff'; mctx.lineWidth = 3; mctx.beginPath(); mctx.moveTo(0, -17); mctx.lineTo(11, 12); mctx.lineTo(0, 6); mctx.lineTo(-11, 12); mctx.closePath(); mctx.fill(); mctx.stroke();
  }
  function drawCompass(yaw) {
    const w = compass.width, h = compass.height, ppd = w / 150, hd = -yaw * 180 / Math.PI; // heading, deg clockwise from north
    cctx.clearRect(0, 0, w, h); cctx.textAlign = 'center'; cctx.textBaseline = 'middle';
    for (let d = 0; d < 360; d += 15) {
      let off = ((d - hd + 540) % 360) - 180; const x = w / 2 + off * ppd; if (x < 10 || x > w - 10) continue;
      const lab = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[d];
      if (lab) { cctx.fillStyle = d === 0 ? '#ff4d6a' : '#fff'; cctx.font = `700 ${lab.length > 1 ? 24 : 32}px Barlow,system-ui,sans-serif`; cctx.fillText(lab, x, h / 2 + 1); }
      else { cctx.fillStyle = 'rgba(255,255,255,.5)'; cctx.fillRect(x - 1, h / 2 - 6, 2, 12); }
    }
    cctx.fillStyle = RED; cctx.beginPath(); cctx.moveTo(w / 2 - 7, 0); cctx.lineTo(w / 2 + 7, 0); cctx.lineTo(w / 2, 10); cctx.fill();
  }
  function nearest(p) {
    let best = null, bd2 = 30;
    for (const o of named) { if (Math.abs(o.c[0] - p.x) > 200 || Math.abs(o.c[1] - p.z) > 200) continue; const d = inPoly(p.x, p.z, o.b.outer) ? 0 : edgeDist(p.x, p.z, o.b.outer); if (d < bd2) { bd2 = d; best = o; } }
    return best ? best.name : '';
  }

  // --- teleport ---
  function teleportTo(o) {
    const [cx, cz] = o.c; let z = cz; while (inPoly(cx, z, o.b.outer) && z < cz + 400) z += 2; // exit south side
    if (ctx.player && ctx.player.teleport) ctx.player.teleport(cx, z + 5, 0); else cam.position.set(cx, cam.position.y, z + 5);
    toast('Teleported to ' + o.name); setMap(false);
  }

  // --- full map ---
  let view = { s: 1, ox: 0, oy: 0 };
  function drawMap() {
    const c = mapc, r = c.parentElement.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    c.width = r.width * dpr; c.height = r.height * dpr;
    const x = c.getContext('2d'); x.scale(dpr, dpr); x.fillStyle = '#d9d6cc'; x.fillRect(0, 0, r.width, r.height);
    const s = Math.min(r.width / W, r.height / H) * S; // px per metre -> scale of base image
    view = { s, ox: (r.width - W * s / S) / 2, oy: (r.height - H * s / S) / 2, w: r.width, h: r.height };
    x.drawImage(base, view.ox, view.oy, W * s / S, H * s / S);
    const q = input.value.trim().toLowerCase();
    x.font = '600 12px Barlow,system-ui,sans-serif'; x.textAlign = 'center'; x.lineJoin = 'round';
    for (const o of named) {
      if (!o.b.campus) continue; const hit = q && o.name.toLowerCase().includes(q);
      if (q && !hit) continue; const X = view.ox + (o.c[0] - bd.minX + PAD) * s, Y = view.oy + (o.c[1] - bd.minZ + PAD) * s;
      x.lineWidth = 3; x.strokeStyle = 'rgba(255,255,255,.9)'; x.fillStyle = hit ? RED : '#111'; const t = o.name.replace(/ \(.*/, ''); x.strokeText(t, X, Y); x.fillText(t, X, Y);
    }
    const p = pose(), X = view.ox + (p.x - bd.minX + PAD) * s, Y = view.oy + (p.z - bd.minZ + PAD) * s;
    x.translate(X, Y); x.rotate(p.yaw); x.fillStyle = RED; x.strokeStyle = '#fff'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, -10); x.lineTo(7, 8); x.lineTo(0, 4); x.lineTo(-7, 8); x.closePath(); x.fill(); x.stroke();
  }
  function fillList() {
    const q = input.value.trim().toLowerCase();
    list.innerHTML = ''; for (const o of named.filter(o => !q || o.name.toLowerCase().includes(q)).slice(0, 80)) { const d = document.createElement('div'); d.textContent = o.name; d.onclick = () => teleportTo(o); list.appendChild(d); }
    if (mapOpen) drawMap();
  }
  input.addEventListener('input', fillList);
  mapc.addEventListener('click', e => {
    const r = mapc.getBoundingClientRect(), wx = (e.clientX - r.left - view.ox) / view.s + bd.minX - PAD, wz = (e.clientY - r.top - view.oy) / view.s + bd.minZ - PAD;
    let best = null, bdist = 25; for (const o of named) { const d = inPoly(wx, wz, o.b.outer) ? 0 : edgeDist(wx, wz, o.b.outer); if (d < bdist) { bdist = d; best = o; } }
    if (best) teleportTo(best);
  });
  function setMap(on) {
    mapOpen = on; mapEl.classList.toggle('on', on);
    if (on) { document.exitPointerLock && document.exitPointerLock(); input.value = ''; fillList(); drawMap(); input.focus(); }
  }
  addEventListener('resize', () => mapOpen && drawMap());
  addEventListener('keydown', e => {
    if (e.code === 'Escape' && mapOpen) { setMap(false); e.preventDefault(); return; }
    if (e.code === 'Escape' && helpOpen) { helpEl.classList.remove('on'); helpOpen = false; return; }
    if (e.target === input) return;
    if (e.code === 'KeyM') setMap(!mapOpen);
    else if (e.code === 'KeyH') { helpOpen = !helpOpen; helpEl.classList.toggle('on', helpOpen); }
  });

  // --- toasts ---
  const tbox = $('.hud-toasts');
  function toast(msg) { const t = document.createElement('div'); t.className = 'hud-toast'; t.textContent = msg; tbox.appendChild(t); setTimeout(() => t.remove(), 3000); }
  ctx.ui = Object.assign(ctx.ui || {}, { toast });

  const nEl = $('.hud-n');
  let acc = 0;
  ctx.onUpdate((dt) => {
    const p = pose(); drawMini(p); drawCompass(p.yaw);
    nEl.style.transform = `translate(${Math.sin(p.yaw) * 103}px,${-Math.cos(p.yaw) * 103}px)`;
    acc += dt; if (acc > 0.25) {
      acc = 0; const n = nearest(p);
      const pp = ctx.player && ctx.player.position, T2 = ctx.terrain, el = pp && T2 ? Math.round(pp.y - 1.7 + T2.datum) : null;
      if (n !== locName) { locName = n; if (n) { elTxt = ''; locEl.classList.add('on'); locT = 5; } else locEl.classList.remove('on'); }
      if (n && el !== null && el + '' !== elTxt) { elTxt = el + ''; locEl.innerHTML = ''; locEl.append(n); const e = document.createElement('small'); e.style.cssText = 'display:block;font-size:11px;opacity:.7;font-weight:500'; e.textContent = el + ' m elev.'; locEl.appendChild(e); }
      else if (n && el === null && !elTxt) { elTxt = '-'; locEl.textContent = n; }
      if (mapOpen) drawMap();
    }
    if (locT > 0 && (locT -= dt) <= 0) locEl.classList.remove('on');
  });
  if (!new URLSearchParams(location.search).has('shot')) setTimeout(() => toast('Press H for controls, M for the map'), 1500);
}
