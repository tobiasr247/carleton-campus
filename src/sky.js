// A5: lighting + atmosphere. Warm autumn afternoon: sun + sky fill, cumulus sky dome, environment map, post (high only).
// Shared with other modules: scene.environment (when quality.reflections), ctx.envMap (same texture; set it as
// material.envMap to give one material, e.g. glass, its own envMapIntensity), ctx.sunDir (unit vector towards the sun).
export const claims = [];

// Display colours (sRGB, what you see on screen). Converted to scene-linear so they survive ACES tone mapping.
const EXPOSURE = 1.0;
const COL = {
  zenith: 0x3d78c4, horizon: 0xbcd3e8, cloudLit: 0xf8f4ec, cloudShade: 0x9fb0c8,
  hills: 0x93a9b6, downtown: 0xa9bdcf,
};

export async function build(ctx) {
  const { THREE, scene, camera, renderer } = ctx;
  const q = ctx.quality;
  const low = q.level === 'low';
  const sunDir = new THREE.Vector3(-0.62, 0.52, 0.58).normalize(); // from SW, ~31 deg up
  ctx.sunDir = sunDir;

  renderer.toneMappingExposure = EXPOSURE;
  const col = {};
  for (const [k, hex] of Object.entries(COL)) col[k] = sceneColor(THREE, hex);
  scene.background = col.horizon.clone();
  scene.fog = new THREE.Fog(col.horizon.clone(), 450, 3200);

  // ---- lights ----
  // Sky fill comes from the hemisphere light (all materials) plus the environment map (standard materials only).
  const env = !!q.reflections;
  scene.add(new THREE.HemisphereLight(0xc3d9f7, 0xa8946c, env ? 2.0 : 2.5));
  scene.add(new THREE.AmbientLight(0xfff0dc, env ? 0.25 : 0.4));

  const sun = new THREE.DirectionalLight(0xffd9a8, 2.8);
  const R = q.shadowRange, size = Math.min(q.shadowSize, renderer.capabilities.maxTextureSize);
  const texel = (2 * R) / size;
  sun.castShadow = true;
  sun.shadow.mapSize.set(size, size);
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 800 });
  sun.shadow.radius = 3;
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = Math.min(0.5, texel * 2.5);
  scene.add(sun, sun.target);

  // ---- sky dome ----
  const noise = makeCloudNoise(THREE);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    defines: low ? { CHEAP: '' } : {},
    uniforms: {
      uSun: { value: sunDir.clone() }, uNoise: { value: noise }, uTime: { value: 0 }, uEnv: { value: 0 },
      uZenith: { value: col.zenith }, uHorizon: { value: col.horizon },
      uLit: { value: col.cloudLit }, uShade: { value: col.cloudShade },
    },
    vertexShader: `varying vec3 vDir;
      void main(){ vDir = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: SKY_FRAG,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(3600, 32, 20), skyMat);
  dome.renderOrder = 10; // after the opaque world, so covered sky pixels are depth-rejected
  dome.frustumCulled = false;
  scene.add(dome);

  // ---- environment map (once) ----
  if (env) {
    const pm = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const envGeo = new THREE.SphereGeometry(50, 32, 20);
    envScene.add(new THREE.Mesh(envGeo, skyMat));
    skyMat.uniforms.uEnv.value = 1; // no sun disc (the directional light does that), ground below the horizon
    ctx.envMap = pm.fromScene(envScene, 0.0).texture;
    skyMat.uniforms.uEnv.value = 0;
    envGeo.dispose(); pm.dispose();
    scene.environment = ctx.envMap;
    scene.environmentIntensity = 0.55;
  }

  // ---- horizon silhouettes ----
  const hills = makeHills(THREE, col.hills);
  const downtown = makeDowntown(THREE, col.downtown);
  scene.add(hills, downtown);

  // ---- per frame: dome follows, shadow box follows (ahead of the camera, snapped to texels) ----
  const _r = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3();
  ctx.onUpdate((dt, t) => {
    const p = camera.position;
    dome.position.copy(p);
    hills.position.set(p.x, 0, p.z);
    skyMat.uniforms.uTime.value = t;
    camera.getWorldDirection(_f);
    _f.y = 0;
    if (_f.lengthSq() > 1e-6) _f.normalize();
    sun.target.position.set(p.x, Math.min(p.y, 40), p.z).addScaledVector(_f, R * 0.45);
    sun.position.copy(sun.target.position).addScaledVector(sunDir, 350);
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
    sun.shadow.camera.position.copy(sun.position);
    sun.shadow.camera.lookAt(sun.target.position);
    sun.shadow.camera.updateMatrixWorld();
    _r.setFromMatrixColumn(sun.shadow.camera.matrixWorld, 0);
    _u.setFromMatrixColumn(sun.shadow.camera.matrixWorld, 1);
    const a = sun.target.position.dot(_r), b = sun.target.position.dot(_u);
    sun.target.position.addScaledVector(_r, Math.round(a / texel) * texel - a).addScaledVector(_u, Math.round(b / texel) * texel - b);
    sun.position.copy(sun.target.position).addScaledVector(sunDir, 350);
    sun.target.updateMatrixWorld();
  });

  if (q.post) {
    try { await setupPost(ctx); }
    catch (e) { console.warn('sky.js: post-processing unavailable', e); ctx.render = null; renderer.info.autoReset = true; }
  }
}

// High quality only: MSAA scene -> mild bloom (sun, glints) -> tone map. MSAA does the anti-aliasing.
async function setupPost(ctx) {
  const { THREE, scene, camera, renderer } = ctx;
  const load = (n) => import(`three/addons/postprocessing/${n}.js`);
  const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] =
    await Promise.all(['EffectComposer', 'RenderPass', 'UnrealBloomPass', 'OutputPass'].map(load));
  let pr = renderer.getPixelRatio(), w = innerWidth, h = innerHeight;
  const target = new THREE.WebGLRenderTarget(w * pr, h * pr, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.22, 0.45, 2.2));
  composer.addPass(new OutputPass());
  composer.setPixelRatio(pr); composer.setSize(w, h);
  renderer.info.autoReset = false; // so ?stats counts the whole frame, not just the last pass
  ctx.render = (dt) => {
    const now = renderer.getPixelRatio();
    if (now !== pr) composer.setPixelRatio(pr = now);
    if (innerWidth !== w || innerHeight !== h) composer.setSize(w = innerWidth, h = innerHeight);
    renderer.info.reset();
    composer.render(dt);
  };
}

const SKY_FRAG = `
  varying vec3 vDir;
  uniform vec3 uSun, uZenith, uHorizon, uLit, uShade;
  uniform sampler2D uNoise;
  uniform float uTime, uEnv;

  // r = smooth fbm, g = billowy (cellular) fbm
  float cloud(vec2 uv){
    float base = texture2D(uNoise, uv).r;
    float puff = texture2D(uNoise, uv * 2.6 + 0.37).g;
    float fine = texture2D(uNoise, uv * 7.3 + 0.71).g;
    float d = base * 0.68 + puff * 0.32 + (fine - 0.5) * 0.16;
    return smoothstep(0.53, 0.72, d);
  }

  void main(){
    vec3 d = normalize(vDir);
    float e = max(d.y, 0.0);
    float s = max(dot(d, uSun), 0.0);
    vec3 col = mix(uHorizon, uZenith, 1.0 - pow(1.0 - e, 2.6));
    col += vec3(1.0, 0.72, 0.42) * (pow(s, 8.0) * 0.16 + pow(s, 90.0) * 0.35);
    float disc = smoothstep(0.99985, 0.99993, s) * (1.0 - uEnv);
    col += vec3(1.0, 0.86, 0.6) * disc * 14.0;

    if (d.y > 0.0) {
      vec2 uv = d.xz / (d.y + 0.17) * 0.2 + vec2(uTime * 0.0012, uTime * 0.0004);
      float c = cloud(uv);
      float fade = smoothstep(0.0, 0.11, d.y);
      // thin high streaks
      float cirrus = smoothstep(0.55, 0.85, texture2D(uNoise, uv * vec2(0.45, 1.9) + 0.13).r);
      col = mix(col, uLit, cirrus * 0.22 * fade);
      #ifdef CHEAP
        float thick = c;
      #else
        // density a step towards the sun = how much this spot is self shadowed
        float thick = cloud(uv + normalize(uSun.xz) * 0.022);
      #endif
      vec3 cc = mix(uLit, uShade, smoothstep(0.15, 1.0, thick) * c * 0.85);
      cc += vec3(1.0, 0.8, 0.55) * pow(s, 12.0) * (1.0 - c) * 0.6; // silver lining
      cc = mix(uHorizon, cc, smoothstep(0.02, 0.3, d.y));
      col = mix(col, cc, c * fade * 0.94);
    } else {
      col = uHorizon;
      // environment map only: autumn ground bounce below the horizon
      col = mix(col, vec3(0.17, 0.14, 0.085), uEnv * smoothstep(0.0, -0.12, d.y));
    }
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// Scene-linear colour that ACES filmic (three r170, at EXPOSURE) shows as the given sRGB hex.
function sceneColor(THREE, hex) {
  const want = new THREE.Color(hex); // linear display values
  const t = [want.r, want.g, want.b];
  const aces = (c) => {
    const [r, g, b] = c.map(v => v * EXPOSURE / 0.6);
    const i = [0.59719 * r + 0.35458 * g + 0.04823 * b, 0.07600 * r + 0.90834 * g + 0.01566 * b, 0.02840 * r + 0.13383 * g + 0.83777 * b];
    const [x, y, z] = i.map(v => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081));
    return [1.60475 * x - 0.53108 * y - 0.07367 * z, -0.10208 * x + 1.10813 * y - 0.00605 * z, -0.00327 * x - 0.07276 * y + 1.07602 * z];
  };
  const c = t.slice();
  for (let n = 0; n < 200; n++) {
    const got = aces(c);
    for (let k = 0; k < 3; k++) c[k] = Math.min(4, Math.max(0, c[k] + (t[k] - got[k]) * 0.5));
  }
  return new THREE.Color(c[0], c[1], c[2]);
}

// Tileable 256^2 noise: R = value fbm, G = cellular (billow) fbm. Deterministic.
function makeCloudNoise(THREE) {
  const N = 256;
  const hash = (x, y, s) => {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const value = (u, v, p, s) => {
    const x = u * p, y = v * p, ix = Math.floor(x), iy = Math.floor(y);
    let fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = hash(ix % p, iy % p, s), b = hash((ix + 1) % p, iy % p, s);
    const c = hash(ix % p, (iy + 1) % p, s), d = hash((ix + 1) % p, (iy + 1) % p, s);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  const cell = (u, v, p, s) => {
    const x = u * p, y = v * p, ix = Math.floor(x), iy = Math.floor(y);
    let best = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = ix + i, cy = iy + j, wx = (cx + p) % p, wy = (cy + p) % p;
      const dx = cx + hash(wx, wy, s) - x, dy = cy + hash(wx, wy, s + 1) - y;
      best = Math.min(best, dx * dx + dy * dy);
    }
    return Math.max(0, 1 - Math.sqrt(best));
  };
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    let r = 0, a = 0.5;
    for (let o = 0, p = 4; o < 5; o++, p *= 2, a *= 0.55) r += value(u, v, p, o + 1) * a;
    r = Math.min(1, Math.max(0, (r / 1.06 - 0.5) * 1.5 + 0.5));
    const g = cell(u, v, 8, 11) * 0.6 + cell(u, v, 16, 21) * 0.28 + value(u, v, 64, 31) * 0.12;
    const i = (y * N + x) * 4;
    data[i] = r * 255; data[i + 1] = Math.min(1, g * 1.25) * 255; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

function makeHills(THREE, color) {
  // ring of low tree-line hills, radius ~2700
  const seg = 160, Rr = 2700;
  const pos = [], idx = [];
  const rnd = (i) => { const s = Math.sin(i * 12.9898) * 43758.5453; return s - Math.floor(s); };
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const k = i % seg;
    const hgt = 45 + 40 * Math.sin(a * 3 + 1) * Math.sin(a * 5) + 25 * rnd(k) + 18 * Math.sin(a * 17 + k);
    const x = Math.cos(a) * Rr, z = Math.sin(a) * Rr;
    pos.push(x, -20, z, x, Math.max(hgt, 15), z);
    if (i < seg) { const b = i * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, fog: false, side: THREE.DoubleSide }));
  m.frustumCulled = false;
  return m;
}

function makeDowntown(THREE, color) {
  // stylized hazy tower cluster at z ~ -1800 (Ottawa skyline, north)
  const geos = [];
  const towers = [[-260, 70, 36], [-210, 110, 30], [-150, 85, 44], [-90, 140, 28], [-40, 95, 40],
    [10, 170, 34], [60, 120, 30], [110, 80, 46], [170, 105, 32], [230, 65, 40], [280, 90, 30],
    [-320, 50, 40], [330, 55, 36]];
  for (const [x, h, w] of towers) {
    const g = new THREE.BoxGeometry(w, h, w * 0.8);
    g.translate(x, h / 2 - 5, -1800 + (x % 3) * 12);
    geos.push(g);
  }
  // Peace Tower-ish spire
  const sp = new THREE.ConeGeometry(9, 50, 4); sp.translate(-30, 205, -1790); geos.push(sp);
  const tw = new THREE.BoxGeometry(14, 120, 14); tw.translate(-30, 55, -1790); geos.push(tw);
  const merged = mergeBoxes(THREE, geos);
  const m = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ color, fog: false }));
  m.frustumCulled = false;
  return m;
}

function mergeBoxes(THREE, geos) {
  let n = 0, ni = 0;
  for (const g of geos) { n += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(n * 3), idx = new Uint32Array(ni);
  let o = 0, io = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, o * 3);
    for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.array[i] + o;
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
