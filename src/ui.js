// HUD and menus: start screen, pause menu, minimap, full map (M), location label, compass, speedometer, ride strip,
// toasts, help (H). Owner: A8. Reads ctx.vehicles / ctx.transit / ctx.input / ctx.player (all optional at build time).
export const claims = [];

const RED = '#C8102E';
const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Barlow:wght@500;600;700;800&display=swap');
#play-overlay{display:none!important}
#ui{position:fixed;inset:0;pointer-events:none;z-index:20;font-family:Barlow,system-ui,sans-serif;color:#fff;--mini:clamp(150px,21vmin,230px);--credit:40px}
#ui *{box-sizing:border-box}
#ui button{font:inherit;color:inherit;cursor:pointer}
#ui button:focus-visible,#ui a:focus-visible{outline:3px solid #fff;outline-offset:2px}
#ui [hidden]{display:none!important}
#ui.st-start .hud,#ui.st-pause .hud,#ui.st-map .hud{display:none}
.hud-cross{position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px;border-radius:50%;background:#fff;box-shadow:0 0 0 1.5px rgba(0,0,0,.6)}
.hud-compass{position:absolute;left:50%;top:10px;transform:translateX(-50%);width:min(440px,60vw);height:30px;border-radius:15px;background:rgba(0,0,0,.55);border-bottom:2px solid ${RED}}
.hud-compass canvas{width:100%;height:100%;display:block}
.hud-loc{position:absolute;left:50%;top:48px;transform:translateX(-50%);padding:6px 20px;background:rgba(0,0,0,.72);border-left:4px solid ${RED};font-weight:600;font-size:19px;letter-spacing:.3px;opacity:0;transition:opacity .6s;white-space:nowrap}
.hud-loc.on{opacity:1}
.hud-loc small{display:block;font-size:11px;opacity:.7;font-weight:500}
.hud-mini{position:absolute;right:16px;bottom:16px;width:var(--mini);height:var(--mini)}
.hud-mini canvas{width:100%;height:100%;display:block;border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 3px ${RED},0 4px 14px rgba(0,0,0,.5);background:#2b3a2b}
.hud-n{position:absolute;left:50%;top:50%;width:22px;height:22px;margin:-11px;line-height:22px;text-align:center;border-radius:50%;background:${RED};font-weight:700;font-size:14px}
.hud-hint{position:absolute;left:16px;bottom:14px;font-size:14px;font-weight:500;padding:5px 10px;background:rgba(0,0,0,.55);border-radius:6px}
#ui kbd{display:inline-block;font:700 13px/19px Barlow,system-ui,sans-serif;min-width:21px;text-align:center;background:${RED};color:#fff;padding:0 6px;border-radius:4px;margin-right:5px}
.hud-speedo{position:absolute;left:16px;bottom:16px;width:190px;padding:10px 16px 12px;background:rgba(10,11,14,.8);border-radius:12px;border-bottom:4px solid ${RED}}
.hud-speedo .nm{font-weight:600;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:.9}
.hud-speedo .row{display:flex;align-items:baseline;gap:6px}
.hud-speedo .v{font-size:54px;font-weight:800;line-height:1.05;font-variant-numeric:tabular-nums;min-width:86px;text-align:right}
.hud-speedo .u{font-size:14px;opacity:.75}
.hud-speedo .g{margin-left:auto;font-size:22px;font-weight:700;color:#ff6b84}
.hud-speedo .bar{height:6px;border-radius:3px;background:rgba(255,255,255,.18);overflow:hidden;margin-top:4px}
.hud-speedo .bar i{display:block;height:100%;width:100%;background:linear-gradient(90deg,#fff,#ff4d6a);transform-origin:left;transform:scaleX(0)}
.hud-strip{position:absolute;left:50%;bottom:calc(var(--credit) + 10px);transform:translateX(-50%);display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:4px 14px;width:max-content;max-width:calc(100vw - 2 * (var(--mini) + 40px));padding:7px 14px;background:rgba(10,11,14,.78);border-radius:10px;font-size:14px;font-weight:500}
.hud-strip span{white-space:nowrap}
.hud-strip .stop{font-size:18px;font-weight:700;border-left:4px solid ${RED};padding-left:10px}
.hud-strip .stop small{display:block;font-size:11px;font-weight:600;opacity:.65;text-transform:uppercase;letter-spacing:.8px}
.hud-strip .off{background:#fff;color:#111;border-radius:6px;padding:3px 9px;font-weight:700}
.hud-capture{position:absolute;left:50%;top:calc(50% + 24px);transform:translateX(-50%);font-size:13px;background:rgba(0,0,0,.6);padding:4px 10px;border-radius:5px;white-space:nowrap}
.hud-toasts{position:absolute;left:50%;top:106px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:6px;width:max-content;max-width:min(560px,90vw);text-align:center}
.hud-toast{background:rgba(0,0,0,.8);border-left:4px solid ${RED};padding:7px 16px;font-size:15px;font-weight:500;animation:hudt 3.5s forwards}
@keyframes hudt{0%{opacity:0;transform:translateY(-8px)}8%,88%{opacity:1;transform:none}100%{opacity:0}}
.hud-menu{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:16px 16px calc(var(--credit) + 12px);pointer-events:auto;background:rgba(8,9,12,.62)}
#ui.st-start .hud-menu{justify-content:flex-start;padding-left:clamp(16px,7vw,150px);background:linear-gradient(90deg,rgba(8,9,12,.9) 0,rgba(8,9,12,.7) 38%,rgba(8,9,12,.08) 75%)}
.hud-card{width:400px;max-width:100%;max-height:100%;overflow:auto;background:rgba(14,15,19,.94);border-top:5px solid ${RED};border-radius:12px;padding:22px 26px;box-shadow:0 20px 60px rgba(0,0,0,.5)}
.hud-card.wide{width:640px}
.hud-card h1{margin:0;font-size:46px;line-height:1;font-weight:800;letter-spacing:-.5px}
.hud-card h1 span{color:#ff4560}
.hud-card h2{margin:0 0 10px;font-size:26px}
.hud-card .sub{margin:6px 0 18px;font-size:16px;opacity:.8}
#ui .hud-go{display:block;width:100%;padding:12px;border:0;border-radius:8px;background:${RED};font-size:24px;font-weight:700;letter-spacing:.5px}
#ui .hud-go:hover{background:#e0183a}
#ui .hud-btn{padding:9px 12px;border:1px solid #454852;border-radius:8px;background:#1d1f26;font-size:15px;font-weight:600}
#ui .hud-btn:hover:not(:disabled){border-color:#fff;background:#2a2d36}
#ui .hud-btn:disabled{opacity:.4;cursor:default}
.hud-row{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}
.hud-label{margin:16px 0 6px;font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;opacity:.65}
.hud-seg{display:grid;grid-template-columns:repeat(4,1fr);border:1px solid #454852;border-radius:8px;overflow:hidden}
#ui .hud-seg button{padding:7px 0;border:0;border-right:1px solid #454852;background:#1d1f26;font-size:15px;font-weight:600}
#ui .hud-seg button:last-child{border:0}
#ui .hud-seg button[aria-pressed=true]{background:#fff;color:#111}
.hud-note{margin:6px 0 0;font-size:12px;opacity:.6}
.hud-keys{display:grid;grid-template-columns:1fr 1fr;gap:6px 28px}
.hud-keys h3{margin:8px 0 4px;font-size:13px;letter-spacing:1px;text-transform:uppercase;color:#ff6b84}
.hud-keys div{display:flex;justify-content:space-between;gap:12px;font-size:15px;padding:3px 0;border-bottom:1px solid #262830}
.hud-keys b{white-space:nowrap}
.hud-credits{font-size:14px;line-height:1.5}
.hud-credits p{margin:0 0 9px}
.hud-credits a{color:#ff8fa1}
.hud-help{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(640px,94vw);max-height:84vh;overflow:auto;background:rgba(10,11,14,.92);border-top:4px solid ${RED};border-radius:10px;padding:18px 24px}
.hud-help h2{margin:0 0 6px;font-size:22px}
#ui.helping~#prompt,#ui.helping .hud-capture{display:none!important}
.hud-map{position:absolute;inset:0;display:flex;pointer-events:auto;background:rgba(10,10,12,.94);padding-bottom:var(--credit)}
.hud-side{width:clamp(230px,26vw,320px);padding:14px;display:flex;flex-direction:column;gap:8px;border-right:3px solid ${RED};background:#000;min-height:0}
.hud-side h2{margin:0;font-size:22px;display:flex;justify-content:space-between;align-items:center}
.hud-side h2 button{font-size:14px!important}
.hud-side input{font:inherit;font-size:16px;padding:8px 10px;border:2px solid #444;background:#111;color:#fff;border-radius:6px;outline:none;width:100%}
.hud-side input:focus{border-color:${RED}}
.hud-list{overflow:auto;flex:1;min-height:0}
.hud-list h3{position:sticky;top:0;margin:0;padding:8px 8px 4px;background:#000;font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#ff6b84}
#ui .hud-list button{display:block;width:100%;text-align:left;padding:6px 8px;border:0;border-bottom:1px solid #222;background:none;font-size:15px}
#ui .hud-list button:hover{background:${RED}}
.hud-side small{opacity:.65;font-size:12px}
.hud-mapc{flex:1;position:relative;min-width:0;overflow:hidden}
.hud-mapc canvas{position:absolute;inset:0;width:100%;height:100%;cursor:crosshair}
@media (max-height:640px){.hud-card{padding:16px 22px}.hud-card h1{font-size:38px}.hud-card .sub{margin-bottom:12px}.hud-label{margin-top:10px}.hud-keys div{font-size:14px;padding:2px 0}}
`;

const key = k => `<kbd>${k}</kbd>`;
const table = rows => rows.map(([k, v]) => `<div><span>${v}</span><b>${k.split(' ').map(key).join('')}</b></div>`).join('');
const CONTROLS = `<div class="hud-keys"><section><h3>On foot</h3>${table([['WASD', 'Walk (or arrow keys)'], ['Mouse', 'Look around'], ['Shift', 'Sprint'], ['Space', 'Jump'], ['E', 'Drive or board']])}
<h3>Bus and train</h3>${table([['Walk in', 'Board at an open door'], ['E', 'Sit down, or call a bus at a stop'], ['F', 'Drive the bus'], ['Mouse', 'Look out the window'], ['E', 'Get off (bus: anywhere)']])}</section>
<section><h3>Driving</h3>${table([['W S', 'Accelerate, brake, reverse'], ['A D', 'Steer'], ['Space', 'Handbrake'], ['C', 'Change camera'], ['R', 'Reset onto the road'], ['L', 'Light bar (FED truck)'], ['E', 'Get out (slow down first)']])}
<h3>Anywhere</h3>${table([['M', 'Map and teleport'], ['H', 'Controls'], ['N', 'Sound on or off'], ['Esc', 'Pause menu']])}</section></div>`;

const link = (href, t) => `<a href="${href}" target="_blank" rel="noopener">${t}</a>`;
const CREDITS = `<div class="hud-credits">
<p>Map data © ${link('https://www.openstreetmap.org/copyright', 'OpenStreetMap contributors')} (ODbL).</p>
<p>Contains information licensed under the ${link('https://ottawa.ca/en/city-hall/open-transparent-and-accountable-government/open-data/open-data-licence-version-20', 'Open Government Licence – City of Ottawa')}: 3D buildings, street trees, street lights and elevation.</p>
<p>Contains information licensed under the ${link('https://open.canada.ca/en/open-government-licence-canada', 'Open Government Licence – Canada')}: NRCan lidar terrain and surface heights.</p>
<p>Rendering with ${link('https://threejs.org', 'three.js')} (MIT licence). Lettering in Barlow (SIL Open Font License) when online.</p>
<p>Models and textures are made in code for this game. Vehicles are original designs.</p>
<p>A fan project. Not affiliated with or endorsed by Carleton University.</p></div>`;

const DISPLAY = [[/^Nideyin/, 'Nideyinàn Centre (University Centre)'], [/^Pigiarvik/, 'Pigiarvik (Robertson Hall)']];
const disp = n => { for (const [re, s] of DISPLAY) if (re.test(n)) return s; return n; };
const inPoly = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const edgeDist = (x, z, r) => { let m = 1e9; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [ax, az] = r[j], [bx, bz] = r[i], dx = bx - ax, dz = bz - az; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); m = Math.min(m, Math.hypot(x - ax - t * dx, z - az - t * dz)); } return m; };

export function build(ctx) {
  const root = document.getElementById('ui');
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const menus = !ctx.params.has('shot') && !ctx.params.has('tick'); // ?shot / ?tick: no start screen
  root.innerHTML = `<div class="hud hud-cross"></div><div class="hud hud-compass"><canvas width="880" height="60"></canvas></div>
<div class="hud hud-loc"></div><div class="hud hud-mini"><canvas width="400" height="400"></canvas><div class="hud-n">N</div></div>
<div class="hud hud-hint">${key('H')}controls &nbsp; ${key('M')}map &nbsp; ${key('Esc')}menu</div>
<div class="hud hud-speedo" hidden><div class="nm"></div><div class="row"><span class="v">0</span><span class="u">km/h</span><span class="g">D</span></div><div class="bar"><i></i></div></div>
<div class="hud hud-strip" hidden></div><div class="hud hud-capture" hidden>Click to capture the mouse, or drag to look</div>
<div class="hud hud-toasts"></div>
<div class="hud hud-help" hidden><h2>Controls</h2>${CONTROLS}</div>
<div class="hud-menu" hidden role="dialog" aria-label="Game menu"><div class="hud-card">
<div data-view="main"><h1></h1><p class="sub"></p><button class="hud-go" data-act="play"></button>
<div class="hud-row"><button class="hud-btn" data-act="map">Map and teleport</button><button class="hud-btn" data-act="controls">Controls</button>
<button class="hud-btn" data-act="credits">Credits</button><button class="hud-btn" data-act="full">Fullscreen</button></div>
<div class="hud-label">Graphics quality</div><div class="hud-seg">${['auto', 'low', 'medium', 'high'].map(q => `<button data-q="${q}">${q[0].toUpperCase() + q.slice(1)}</button>`).join('')}</div>
<p class="hud-note"></p></div>
<div data-view="controls" hidden><h2>Controls</h2>${CONTROLS}<div class="hud-row"><button class="hud-btn" data-act="back">Back</button></div></div>
<div data-view="credits" hidden><h2>Credits</h2>${CREDITS}<div class="hud-row"><button class="hud-btn" data-act="back">Back</button></div></div>
</div></div>
<div class="hud-map" hidden><div class="hud-side"><h2>Campus map<button class="hud-btn" data-act="closemap">Close (M)</button></h2><input placeholder="Search" aria-label="Search the map" autocomplete="off"><div class="hud-list"></div><small>Click a name, a building or a vehicle to teleport there.</small></div><div class="hud-mapc"><canvas></canvas></div></div>`;
  const $ = s => root.querySelector(s);
  const compass = $('.hud-compass canvas'), cctx = compass.getContext('2d');
  const mini = $('.hud-mini canvas'), mctx = mini.getContext('2d');
  const locEl = $('.hud-loc'), helpEl = $('.hud-help'), mapEl = $('.hud-map'), mapc = $('.hud-mapc canvas'), input = $('.hud-side input'), list = $('.hud-list');
  const menuEl = $('.hud-menu'), card = $('.hud-card'), goBtn = $('.hud-go'), mapBtn = $('[data-act=map]'), fullBtn = $('[data-act=full]');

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
  const vehicle = () => ctx.vehicles?.current || ctx.transit?.driving || null; // a car, or the bus the player drives
  const pose = () => {
    const v = vehicle(), p = v || ctx.player?.position || cam.position; // in a car, mark the car, not the chase camera
    cam.getWorldDirection(dir); return { x: p.x, z: p.z, yaw: Math.atan2(-dir.x, -dir.z) };
  };
  let locName = '', locT = 0, elTxt = '';

  // state: idle (?shot / ?tick before play) | start | play | pause | map
  let state = '', mapFrom = 'pause', helped = false;
  const canvas = ctx.renderer.domElement;
  const locked = () => document.pointerLockElement === canvas;
  const lock = () => { try { canvas.requestPointerLock()?.catch?.(() => {}); } catch { /* drag to look */ } };
  const view = name => { for (const d of card.querySelectorAll('[data-view]')) d.hidden = d.dataset.view !== name; card.classList.toggle('wide', name === 'controls'); card.scrollTop = 0; };
  function setState(s) {
    if (s === state) return;
    state = s; root.className = 'st-' + s; needleR = 0;
    const menu = s === 'start' || s === 'pause';
    menuEl.hidden = !menu; mapEl.hidden = s !== 'map';
    if (s !== 'play') helpEl.hidden = true;
    if (menu) {
      const start = s === 'start';
      view('main');
      $('.hud-card h1').innerHTML = start ? 'CU <span>Simulator</span>' : 'Paused';
      $('.hud-card .sub').textContent = start ? 'A fan-made Carleton campus. Walk it, drive it, ride the bus and the train.' : 'The buses and trains keep running.';
      goBtn.textContent = start ? 'Play' : 'Resume';
      mapBtn.hidden = start; $('[data-act=controls]').style.gridColumn = start ? 'span 2' : '';
      goBtn.focus({ preventScroll: true });
    }
    if (s === 'play' && !helped) { helped = true; setTimeout(() => toast('Press H for controls, M for the map'), 800); }
  }
  // follow the player module: it decides whether input is live (pointer lock lost, Esc, test play())
  function sync() {
    const on = !!ctx.input?.playing;
    if (on && (state === 'start' || state === 'pause' || state === 'idle')) setState('play');
    else if (!on && state === 'play') setState('pause');
  }
  function play() {
    if (!ctx.input) return;
    document.activeElement?.blur?.(); window.focus();
    setState('play'); ctx.input.play(); if (!locked()) lock();
  }
  document.addEventListener('pointerlockchange', () => setTimeout(sync));
  canvas.addEventListener('click', () => { if (state === 'play' && !locked()) lock(); });

  // --- fullscreen ---
  const fullLabel = () => { fullBtn.textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen'; };
  if (!document.fullscreenEnabled) { fullBtn.disabled = true; fullBtn.title = 'Fullscreen is not available in this frame'; }
  document.addEventListener('fullscreenchange', fullLabel);
  const toggleFull = () => { const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); p?.catch?.(() => toast('Fullscreen was blocked by the browser')); };

  // --- graphics quality (reloads: most settings are baked in at build time) ---
  const q = ctx.quality;
  if (q) {
    const chosen = q.auto ? 'auto' : q.level, cap = q.level[0].toUpperCase() + q.level.slice(1);
    for (const b of card.querySelectorAll('[data-q]')) {
      b.setAttribute('aria-pressed', b.dataset.q === chosen);
      b.onclick = () => {
        const l = b.dataset.q; if (l === chosen) return;
        let store = true; try { localStorage.setItem('campus.test', '1'); localStorage.removeItem('campus.test'); } catch { store = false; }
        if (store) return q.set(l === 'auto' ? null : l);
        const u = new URL(location.href); l === 'auto' ? u.searchParams.delete('q') : u.searchParams.set('q', l); location.replace(u);
      };
    }
    $('.hud-note').textContent = `${q.auto ? `Auto picked ${cap} for this computer. ` : ''}Changing quality reloads the game.`;
  }

  root.addEventListener('click', e => {
    const act = e.target.closest?.('[data-act]')?.dataset.act;
    if (act === 'play') play();
    else if (act === 'map') openMap();
    else if (act === 'closemap') play();
    else if (act === 'full') toggleFull();
    else if (act === 'controls' || act === 'credits') view(act);
    else if (act === 'back') view('main');
  });

  // --- markers for vehicles, buses, trains (context already in world metres; k = canvas px per metre) ---
  function markers(c, k, size) {
    const box = (o, w, h, fill, edge) => { c.save(); c.translate(o.x, o.z); c.rotate(-o.yaw); c.fillStyle = fill; c.strokeStyle = edge; c.lineWidth = 2 * size / k; c.beginPath(); c.rect(-w / 2, -h / 2, w, h); c.stroke(); c.fill(); c.restore(); };
    for (const t of ctx.transit?.list || []) {
      if (t.kind === 'train') box(t, 7 * size / k, Math.max(72, 26 * size / k), '#fff', RED);
      else box(t, 9 * size / k, Math.max(12, 18 * size / k), RED, '#fff');
    }
    for (const v of ctx.vehicles?.list || []) {
      if (v === vehicle()) continue;
      c.beginPath(); c.arc(v.x, v.z, 5.5 * size / k, 0, 7); c.fillStyle = '#ffb300'; c.fill(); c.lineWidth = 2 * size / k; c.strokeStyle = '#1b1b1b'; c.stroke();
    }
  }
  const arrow = (c, a) => { c.fillStyle = RED; c.strokeStyle = '#fff'; c.lineWidth = 3 * a; c.beginPath(); c.moveTo(0, -17 * a); c.lineTo(11 * a, 12 * a); c.lineTo(0, 6 * a); c.lineTo(-11 * a, 12 * a); c.closePath(); c.fill(); c.stroke(); };

  function drawMini(p) {
    const R = 200, k = 0.8; // canvas px per metre (400 px canvas)
    mctx.setTransform(1, 0, 0, 1, 0, 0); mctx.fillStyle = '#2b3a2b'; mctx.fillRect(0, 0, R * 2, R * 2);
    mctx.translate(R, R); mctx.rotate(p.yaw); mctx.scale(k, k); mctx.translate(-p.x, -p.z);
    mctx.drawImage(base, bd.minX - PAD, bd.minZ - PAD, W / S, H / S);
    markers(mctx, k, 2);
    mctx.setTransform(1, 0, 0, 1, R, R); arrow(mctx, 1);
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

  // --- places and teleport ---
  function leaveRide() {
    if (ctx.transit?.driving) ctx.transit.stopDriving(true);
    if (vehicle()) { ctx.vehicles.exit(); if (vehicle()) { toast('Stop the vehicle before teleporting'); return false; } }
    if (ctx.transit?.riding) ctx.transit.debug?.leave(ctx.transit.riding); // transit restores its own glass, prompt and player
    if (ctx.player?.riding) ctx.player.setRide(null, { x: ctx.player.position.x, z: ctx.player.position.z });
    return true;
  }
  function go(name, x, z, yaw, feetY = null) {
    if (!ctx.player?.teleport || !leaveRide()) return;
    ctx.player.teleport(x, z, yaw, feetY); toast('Teleported to ' + name);
    if (state === 'map') play();
  }
  function teleportTo(o) {
    const [cx, cz] = o.c; let z = cz; while (inPoly(cx, z, o.b.outer) && z < cz + 400) z += 2; // exit south side
    go(o.name, cx, z + 5, 0);
  }
  function teleportVehicle(v) { // stand beside the driver's door, facing it
    if (v === vehicle()) return play();
    const d = (v.spec?.width || 2) / 2 + 1.7;
    go(v.name, v.x - Math.cos(v.yaw) * d, v.z + Math.sin(v.yaw) * d, v.yaw - Math.PI / 2, (v.y ?? 0) + 0.5);
  }
  function places() {
    const out = [];
    for (const [id, side] of [[416631398, 'southbound'], [416631399, 'northbound']]) {
      const a = ctx.station && ctx.data.areas.find(a => a.id === id); if (!a) continue;
      const x = a.outer.reduce((s, p) => s + p[0], 0) / a.outer.length, z = a.outer.reduce((s, p) => s + p[1], 0) / a.outer.length;
      out.push({ name: `Train platform, ${side}`, run: () => go(`the ${side} platform`, x, z, 0, ctx.station.level + 1.2) });
    }
    const seen = new Set();
    for (const s of ctx.transit?.debug?.stops || []) {
      if (seen.has(s.name)) continue; seen.add(s.name);
      out.push({ name: `Bus stop: ${s.name}`, run: () => { // on the curb where the front door stops, facing the road
        const p = ctx.transit.debug.bus.at(s.s, {}), q = ctx.transit.debug.bus.at(s.s + 2, {}), l = Math.hypot(q.x - p.x, q.z - p.z) || 1;
        const ux = (q.x - p.x) / l, uz = (q.z - p.z) / l, rx = -uz, rz = ux;
        go(`the ${s.name} bus stop`, p.x + ux * 4.55 + rx * 2.6, p.z + uz * 4.55 + rz * 2.6, Math.atan2(rx, rz), p.y + 0.5);
      } });
    }
    return out;
  }

  // --- full map ---
  let mv = { s: 1, ox: 0, oy: 0 };
  const campus = named.filter(o => o.b.campus).sort((a, b) => extent(b) - extent(a)); // big buildings get labels first
  function extent(o) { const xs = o.b.outer.map(p => p[0]), zs = o.b.outer.map(p => p[1]); return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...zs) - Math.min(...zs)); }
  const fit = campus.flatMap(o => o.b.outer).reduce((a, [x, z]) => [Math.min(a[0], x), Math.max(a[1], x), Math.min(a[2], z), Math.max(a[3], z)], [1e9, -1e9, 1e9, -1e9]);
  if (!campus.length) fit.splice(0, 4, bd.minX, bd.maxX, bd.minZ, bd.maxZ);
  function drawMap() {
    const c = mapc, r = c.parentElement.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    const cw = Math.round(r.width * dpr), ch = Math.round(r.height * dpr);
    if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.fillStyle = '#d9d6cc'; x.fillRect(0, 0, r.width, r.height);
    const s = Math.min(r.width / (fit[1] - fit[0] + 120), r.height / (fit[3] - fit[2] + 120)); // screen px per metre
    mv = { s, ox: r.width / 2 - ((fit[0] + fit[1]) / 2 - bd.minX + PAD) * s, oy: r.height / 2 - ((fit[2] + fit[3]) / 2 - bd.minZ + PAD) * s };
    const sx = wx => mv.ox + (wx - bd.minX + PAD) * s, sz = wz => mv.oy + (wz - bd.minZ + PAD) * s;
    x.drawImage(base, mv.ox, mv.oy, W * s / S, H * s / S);
    x.save(); x.translate(sx(0), sz(0)); x.scale(s, s); markers(x, s, 1.2); x.restore();
    const query = input.value.trim().toLowerCase(), used = [];
    x.font = '600 12px Barlow,system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    for (const o of campus) {
      const hit = query && o.name.toLowerCase().includes(query);
      if (query && !hit) continue;
      const X = sx(o.c[0]), Y = sz(o.c[1]), t = o.name.replace(/ \(.*/, ''), w = x.measureText(t).width / 2 + 3;
      if (!hit && used.some(u => Math.abs(u[0] - X) < u[2] + w && Math.abs(u[1] - Y) < 14)) continue;
      used.push([X, Y, w]);
      x.lineWidth = 3; x.strokeStyle = 'rgba(255,255,255,.9)'; x.fillStyle = hit ? RED : '#111'; x.strokeText(t, X, Y); x.fillText(t, X, Y);
    }
    const p = pose(); x.save(); x.translate(sx(p.x), sz(p.z)); x.rotate(-p.yaw); arrow(x, 0.65); x.restore();
  }
  function fillList() {
    const query = input.value.trim().toLowerCase();
    list.innerHTML = '';
    const group = (title, items) => {
      const hits = items.filter(i => !query || i.name.toLowerCase().includes(query)); if (!hits.length) return;
      const h = document.createElement('h3'); h.textContent = title; list.appendChild(h);
      for (const i of hits) { const d = document.createElement('button'); d.textContent = i.name; d.onclick = i.run; list.appendChild(d); }
    };
    group('Vehicles', (ctx.vehicles?.list || []).map(v => ({ name: v.name, run: () => teleportVehicle(v) })));
    group('Stations and stops', places());
    group('Buildings', named.map(o => ({ name: o.name, run: () => teleportTo(o) })));
  }
  input.addEventListener('input', () => { fillList(); drawMap(); });
  input.addEventListener('keydown', e => { // typing here must not drive, mute or interact
    e.stopPropagation();
    if (e.code === 'Escape') { e.preventDefault(); closeMapToMenu(); }
    else if (e.code === 'Enter') list.querySelector('button')?.click();
  });
  mapc.addEventListener('click', e => {
    const r = mapc.getBoundingClientRect(), wx = (e.clientX - r.left - mv.ox) / mv.s + bd.minX - PAD, wz = (e.clientY - r.top - mv.oy) / mv.s + bd.minZ - PAD;
    let car = null, cd = 12 / mv.s; for (const v of ctx.vehicles?.list || []) { const d = Math.hypot(v.x - wx, v.z - wz); if (d < cd) { cd = d; car = v; } }
    if (car) return teleportVehicle(car);
    let best = null, bdist = 25; for (const o of named) { const d = inPoly(wx, wz, o.b.outer) ? 0 : edgeDist(wx, wz, o.b.outer); if (d < bdist) { bdist = d; best = o; } }
    if (best) teleportTo(best);
  });
  function openMap() {
    if (state === 'start' || state === 'map') return;
    mapFrom = state; setState('map'); if (locked()) document.exitPointerLock();
    input.value = ''; fillList(); drawMap(); list.scrollTop = 0; input.blur();
  }
  const closeMapToMenu = () => setState(mapFrom === 'idle' ? 'idle' : 'pause'); // Esc is not a gesture that may lock the mouse
  addEventListener('resize', () => { measure(); if (state === 'map') drawMap(); });

  addEventListener('keydown', e => {
    if (e.target === input || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Escape') {
      if (state === 'map') { e.preventDefault(); closeMapToMenu(); }
      else if (state === 'start' || state === 'pause') view('main');
      else showHelp(false);
      setTimeout(sync); return;
    }
    if (e.repeat || state === 'start') return;
    if (e.code === 'KeyM') { e.preventDefault(); if (state === 'map') play(); else openMap(); }
    else if (e.code === 'KeyH' && (state === 'play' || state === 'idle')) showHelp(helpEl.hidden);
    else if (e.code === 'KeyH' && state === 'pause') view('controls');
  });

  function showHelp(on) { helpEl.hidden = !on; root.classList.toggle('helping', on); }

  // --- toasts ---
  const tbox = $('.hud-toasts');
  function toast(msg) {
    if (/^WASD drive/.test(msg)) return; // vehicles.js' key list: the driving strip already shows it
    const t = document.createElement('div'); t.className = 'hud-toast'; t.textContent = msg; tbox.appendChild(t);
    while (tbox.children.length > 3) tbox.firstChild.remove();
    setTimeout(() => t.remove(), 3500);
  }
  ctx.ui = Object.assign(ctx.ui || {}, { toast });

  // --- speedometer, ride strip ---
  const speedo = $('.hud-speedo'), spName = $('.hud-speedo .nm'), spV = $('.hud-speedo .v'), spG = $('.hud-speedo .g'), spBar = $('.hud-speedo i');
  const strip = $('.hud-strip'), hint = $('.hud-hint'), cross = $('.hud-cross'), capture = $('.hud-capture');
  let stripHtml = '', spTxt = '';
  function drawRide() {
    const v = vehicle(), t = ctx.transit?.riding;
    cross.hidden = !!ctx.player?.riding; hint.hidden = !!v; speedo.hidden = !v;
    capture.hidden = !(state === 'play' && !locked());
    let html = '';
    if (v) {
      const kmh = Math.round(v.speed * 3.6), gear = v.vf < -0.3 ? 'R' : 'D', txt = v.name + kmh + gear;
      if (txt !== spTxt) { spTxt = txt; spName.textContent = v.name; spV.textContent = kmh; spG.textContent = gear; spBar.style.transform = `scaleX(${Math.min(1, v.speed / (v.spec?.topSpeed || 50))})`; }
      html = [['WASD', 'drive'], ['Space', 'handbrake'], ...(v.kind === 'bus' ? [['F', 'doors']] : []), ['C', 'camera'], ['R', 'reset'], ...(v.model?.beacon ? [['L', 'light bar']] : []), ['N', 'sound'], ['E', 'get out']].map(([k, l]) => `<span>${key(k)}${l}</span>`).join('');
    } else if (t) {
      const here = t.door > 0.5, off = ctx.interact?.exclusive?.label?.();
      html = `<span class="stop"><small>${here ? 'Now stopped at' : 'Next stop'}</small>${t.nextStop || ''}</span><span>${t.name}</span><span>${key('Mouse')}look</span>`
        + (t.kind === 'bus' ? `<span class="off">${key('E')}${ctx.transit.debug.ride.off ? 'Stopping, press again to stay' : 'Get off'}</span><span>${key('F')}drive the bus</span>` : off ? `<span class="off">${key('E')}Get off</span>` : `<span>${key('E')}get off at Carleton</span>`);
    }
    if (html !== stripHtml) { stripHtml = html; strip.innerHTML = html; strip.hidden = !html; }
  }

  // keep clear of the map credit, whose height depends on the window width
  let needleR = 89; // minimap "N" orbit, px (read on resize / state change only: reading layout every frame costs)
  function measure() { const c = document.getElementById('credit'); root.style.setProperty('--credit', (c ? c.offsetHeight + 4 : 0) + 'px'); needleR = 0; }
  measure();

  const nEl = $('.hud-n'), miniBox = $('.hud-mini');
  let acc = 0, hud = 1;
  setState(menus ? 'start' : 'idle');
  ctx.onUpdate((dt) => {
    sync();
    if (state === 'start' || state === 'pause') return;
    acc += dt;
    if (state === 'map') { if (acc > 0.25) { acc = 0; drawMap(); } return; }
    if (locT > 0 && (locT -= dt) <= 0) locEl.classList.remove('on');
    if ((hud += dt) < 0.048) return; // HUD redraws at ~20 Hz
    hud = 0;
    const p = pose();
    drawMini(p); drawCompass(p.yaw); drawRide();
    if (!needleR) needleR = Math.max(0, miniBox.clientWidth / 2 - 11);
    nEl.style.transform = `translate(${Math.sin(p.yaw) * needleR}px,${-Math.cos(p.yaw) * needleR}px)`;
    if (acc > 0.25) {
      acc = 0; const n = nearest(p);
      const pp = ctx.player?.position, T2 = ctx.terrain, el = pp && T2 && !ctx.player.riding ? Math.round(pp.y - 1.7 + T2.datum) : null;
      if (n !== locName) { locName = n; elTxt = ''; if (n) { locEl.textContent = n; locEl.classList.add('on'); locT = 5; } else locEl.classList.remove('on'); }
      if (n && el !== null && el + '' !== elTxt) { elTxt = el + ''; locEl.textContent = n; const e = document.createElement('small'); e.textContent = el + ' m elev.'; locEl.appendChild(e); }
    }
  });
}
