// A5: lighting + atmosphere. Fall afternoon, clean stylized. Exports build(ctx) only.
export const claims = [];

export function build(ctx) {
  const { THREE, scene, camera, renderer } = ctx;
  const HORIZON = new THREE.Color(0xc4d8e6);
  const sunDir = new THREE.Vector3(-0.62, 0.52, 0.58).normalize(); // from SW, ~31 deg up

  renderer.toneMappingExposure = 1.2;
  scene.background = new THREE.Color(0xb9ccd3);
  scene.fog = new THREE.Fog(0xb9ccd3, 500, 3300);

  // ---- lights ----
  scene.add(new THREE.HemisphereLight(0xa9cdf2, 0xa89870, 1.75));
  scene.add(new THREE.AmbientLight(0xfff1e0, 0.4));

  const sun = new THREE.DirectionalLight(0xffe2b8, 2.3);
  sun.castShadow = true;
  const R = 120;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 700 });
  sun.shadow.radius = 4;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);
  const texel = (2 * R) / 2048;
  const _r = new THREE.Vector3(), _u = new THREE.Vector3();

  // ---- sky dome ----
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(3600, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        uSun: { value: sunDir.clone() },
        uHorizon: { value: HORIZON.clone() },
        uZenith: { value: new THREE.Color(0x5f97d4) },
      },
      vertexShader: `varying vec3 vDir;
        void main(){ vDir = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vDir; uniform vec3 uSun,uHorizon,uZenith;
        float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        void main(){
          vec3 d = normalize(vDir);
          float e = max(d.y, 0.0);
          vec3 col = mix(uHorizon, uZenith, pow(e, 0.55));
          float s = max(dot(d, normalize(uSun)), 0.0);
          col += vec3(1.0,0.8,0.5) * (pow(s, 6.0)*0.25 + pow(s, 80.0)*0.5);
          col = mix(col, vec3(1.0,0.97,0.9), smoothstep(0.9992, 0.9996, s));
          // stylized flat clouds projected on a plane
          if (d.y > 0.02) {
            vec2 p = d.xz / (d.y + 0.25) * 4.0;
            float c = n(p*1.1) * 0.65 + n(p*2.7+7.0) * 0.35;
            float m = smoothstep(0.55, 0.75, c) * smoothstep(0.02, 0.25, d.y);
            float shade = smoothstep(0.64, 0.85, c);
            vec3 cc = mix(vec3(1.0,0.99,0.96), vec3(0.82,0.88,0.95), shade*0.8);
            col = mix(col, cc, m*0.7);
          }
          // below horizon: fade to horizon colour
          col = mix(col, uHorizon, smoothstep(0.0, -0.05, d.y));
          gl_FragColor = vec4(col, 1.0);
        }`,
    })
  );
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  scene.add(dome);

  // ---- horizon silhouettes ----
  const hills = makeHills(THREE);
  scene.add(hills);
  const downtown = makeDowntown(THREE);
  scene.add(downtown);

  ctx.onUpdate(() => {
    const p = camera.position;
    dome.position.copy(p);
    hills.position.set(p.x, 0, p.z);
    // shadow follow, snapped to texel grid in light space
    sun.target.position.set(p.x, 0, p.z);
    sun.target.updateMatrixWorld();
    sun.position.copy(sun.target.position).addScaledVector(sunDir, 350);
    sun.updateMatrixWorld();
    _r.setFromMatrixColumn(sun.matrixWorld, 0);
    _u.setFromMatrixColumn(sun.matrixWorld, 1);
    const sr = Math.round(sun.target.position.dot(_r) / texel) * texel - sun.target.position.dot(_r);
    const su = Math.round(sun.target.position.dot(_u) / texel) * texel - sun.target.position.dot(_u);
    sun.target.position.addScaledVector(_r, sr).addScaledVector(_u, su);
    sun.position.copy(sun.target.position).addScaledVector(sunDir, 350);
  });
}

function makeHills(THREE) {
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
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xa6bcc4, fog: false, side: THREE.DoubleSide }));
  m.frustumCulled = false;
  return m;
}

function makeDowntown(THREE) {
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
  const m = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ color: 0xb2c6d2, fog: false }));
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
