import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const { Vector2, Vector3, Quaternion, MathUtils } = THREE;
const PI = Math.PI;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const easeInOut = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOut = t => 1 - Math.pow(1 - t, 3);
const Z = new Vector3(0, 0, 1);
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export function createFridgeScene({ canvas, onSelect, onInspect, onChange, onError }) {
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
const MAX_ANISO = renderer.capabilities.getMaxAnisotropy();
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(27, 1, .1, 150);
const pmrem = new THREE.PMREMGenerator(renderer);
const room = new RoomEnvironment();
const environment = pmrem.fromScene(room, .04);
scene.environment = environment.texture;
scene.environmentIntensity = .55;
room.dispose();
pmrem.dispose();
scene.add(new THREE.HemisphereLight(0xffffff, 0xc9c5bb, .7));
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(-3, 6, 9);
scene.add(sun);
let visible = true, interactive = true, disposed = false, selected = null;
const eventController = new AbortController();
const listen = (target, type, handler) => target.addEventListener(type, handler, { signal: eventController.signal });
const SW = 3.1, SH = 6.2;
const LW = 2.85, LH = 4.15;
const sheet = new THREE.Group();
sheet.position.set(-2.6, .15, .4);
sheet.rotation.set(0, .08, -.065);
scene.add(sheet);
const fridge = new THREE.Group();
fridge.position.set(1.7, .05, -.6);
fridge.rotation.y = -.24;
scene.add(fridge);
const lidSurface = new THREE.Object3D();
lidSurface.position.set(-.16, -.99, .405);
fridge.add(lidSurface);
const filmIndex = { glossy: 0, holo: 1, sparkle: 2, matte: 3 };

function canvasTex(cv) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAX_ANISO;
  return t;
}
function mk(w, h) { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; }
function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
// blurred silhouette using the canvas shadow trick (works everywhere, unlike ctx.filter)
function blurred(w, h, pad, blur, drawPath, color = '#000') {
  const cv = mk(w + pad * 2, h + pad * 2), c = cv.getContext('2d');
  const OFF = 20000;
  c.translate(pad - OFF, pad);
  c.shadowColor = color; c.shadowBlur = blur; c.shadowOffsetX = OFF;
  drawPath(c, w, h); c.fillStyle = '#000'; c.fill();
  return cv;
}

const bgCanvas = mk(2, 2);
const bgTex = canvasTex(bgCanvas);
scene.background = bgTex;
function drawBackground(w, h) {
  bgCanvas.width = w; bgCanvas.height = h;
  const c = bgCanvas.getContext('2d');
  c.fillStyle = '#3d87dc'; c.fillRect(0, 0, w, h);
  const random = rng(7);
  c.beginPath(); c.moveTo(0, h);
  for (let x = 0; x <= w + 18; x += 15) c.lineTo(x, h * .63 + (random() - .5) * 13);
  c.lineTo(w, h); c.closePath();
  c.fillStyle = '#eeeae2'; c.fill();
  bgTex.needsUpdate = true;
}
function homeFor(index) {
  return { x: (index % 2 ? 1 : -1) * .7, y: 1.87 - Math.floor(index / 2) * 1.39, r: index % 2 ? -.025 : .02 };
}
{
  const cv = mk(620, 1240), c = cv.getContext('2d');
  rr(c, 0, 0, 620, 1240, 20);
  c.save(); c.clip();
  c.fillStyle = '#b5d6ef'; c.fillRect(0, 0, 620, 1240);
  c.fillStyle = '#173855';
  c.font = '600 24px Inter, sans-serif'; c.fillText('YOUR LITTLE COLLECTION', 35, 61);
  c.font = '16px Inter, sans-serif'; c.fillText('PEEL. STICK. KEEP.', 35, 94);
  for (let i = 0; i < 8; i++) {
    const home = homeFor(i);
    const x = (home.x + SW / 2) * 200 - 115;
    const y = (SH / 2 - home.y) * 200 - 135;
    rr(c, x, y, 230, 270, 5);
    c.fillStyle = '#d5e2e8'; c.fill();
    c.strokeStyle = '#9ebace'; c.lineWidth = 1.5; c.stroke();
    c.fillStyle = '#57748c'; c.font = '18px Inter, sans-serif';
    c.fillText(String(i + 1).padStart(2, '0'), x + 16, y + 248);
  }
  c.restore();
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), new THREE.MeshStandardMaterial({ map: canvasTex(cv), roughness: .92, alphaTest: .5 }));
  sheet.add(paper);
  const shadow = blurred(200, 400, 60, 28, (c, w, h) => rr(c, 0, 0, w, h, 10));
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 7.5), new THREE.MeshBasicMaterial({ map: canvasTex(shadow), transparent: true, opacity: .22, depthWrite: false }));
  shade.position.set(.15, -.15, -.025); sheet.add(shade);
}
function box(w, h, d, radius, material, x, y, z) {
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 4, radius), material);
  mesh.position.set(x, y, z); fridge.add(mesh); return mesh;
}
{
  const enamel = new THREE.MeshStandardMaterial({ color: 0xe5e2d9, roughness: .27, metalness: .12 });
  const side = new THREE.MeshStandardMaterial({ color: 0xc3c0b7, roughness: .4, metalness: .18 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xbac0c1, roughness: .21, metalness: .85 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x33383a, roughness: .7 });
  box(3.64, 6.9, 1.45, .18, side, 0, 0, -.6);
  box(3.58, 1.92, .24, .14, enamel, 0, 2.35, .23);
  box(3.58, 4.72, .24, .14, enamel, 0, -1.02, .23);
  box(3.44, .055, .04, .02, dark, 0, 1.365, .22);
  box(.13, 1.3, .17, .055, chrome, 1.43, -.02, .52);
  box(.13, .62, .17, .055, chrome, 1.43, 2.16, .52);
  for (const x of [-1.3, 1.3]) {
    box(.32, .19, .58, .05, dark, x, -3.48, -.48);
  }
  const brand = mk(640, 170), c = brand.getContext('2d');
  c.fillStyle = '#657078'; c.font = 'italic 62px Georgia, serif'; c.textAlign = 'center'; c.fillText('little things.', 320, 84);
  c.font = '14px Inter, sans-serif'; c.fillText('KEEP YOUR EVERYDAY.', 320, 130);
  const logo = new THREE.Mesh(new THREE.PlaneGeometry(1.5, .4), new THREE.MeshBasicMaterial({ map: canvasTex(brand), transparent: true, depthWrite: false }));
  logo.position.set(-.38, 2.64, .36); fridge.add(logo);
  const scv = blurred(300, 120, 70, 30, (c, w, h) => { c.beginPath(); c.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, 2 * PI); });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 2.8), new THREE.MeshBasicMaterial({ map: canvasTex(scv), transparent: true, opacity: .3, depthWrite: false }));
  shadow.rotation.x = -PI / 2; shadow.position.set(.15, -3.58, -.25); fridge.add(shadow);
}

// ---------- curl shader ----------
const DEFORM = /* glsl */`
uniform vec2 uDir; uniform float uCurl; uniform float uK; uniform float uMaxTh; uniform float uBend; uniform vec2 uHalf;
// Wrap everything past the fold line (dot(p,uDir) > uCurl) around a cylinder of curvature uK.
// After uMaxTh radians the sheet continues straight along the tangent (PI = folded flat back over itself).
vec3 deform(vec2 p, out vec3 n) {
  n = vec3(0., 0., 1.);
  float d = dot(p, uDir);
  vec2 perp = p - d * uDir;
  float s = d - uCurl;
  vec3 pos = vec3(p, 0.);
  if (s > 0. && uK > 1e-4) {
    float th = s * uK, a, z;
    if (th < uMaxTh) {
      a = uCurl + sin(th) / uK; z = (1. - cos(th)) / uK;
      n = vec3(-sin(th) * uDir, cos(th));
    } else {
      float m = uMaxTh, r = s - m / uK;
      a = uCurl + sin(m) / uK + r * cos(m); z = (1. - cos(m)) / uK + r * sin(m);
      n = vec3(-sin(m) * uDir, cos(m));
    }
    pos = vec3(perp + a * uDir, z);
  }
  float bx = p.x / uHalf.x;
  pos.z += uBend * bx * bx * uHalf.x;
  n = normalize(n + vec3(-2. * uBend * bx * n.z, 0., 0.));
  return pos;
}`;
const STICKER_VS = DEFORM + /* glsl */`
varying vec2 vUv; varying vec3 vN; varying float vS;
void main() {
  vec3 n; vec3 p = deform(position.xy, n);
  vUv = uv; vN = normalize(normalMatrix * n); vS = dot(position.xy, uDir) - uCurl;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
}`;
const STICKER_FS = /* glsl */`
uniform sampler2D uMap; uniform sampler2D uBackMap; uniform vec3 uLight; uniform float uPeel; uniform float uK;
uniform float uFilm; uniform float uSelected;
varying vec2 vUv; varying vec3 vN; varying float vS;
float noise(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec4 t = texture2D(uMap, vUv);
  if (t.a < 0.02) discard;
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 base = gl_FrontFacing ? t.rgb : texture2D(uBackMap, vec2(1. - vUv.x, vUv.y)).rgb;
  float diff = clamp(dot(N, uLight), 0., 1.);
  vec3 H = normalize(uLight + vec3(0., 0., 1.));
  float spec = pow(clamp(dot(N, H), 0., 1.), uFilm > 2.5 ? 8. : 48.) * (uFilm > 2.5 ? .05 : .22);
  if (gl_FrontFacing) {
    if (uFilm > .5 && uFilm < 1.5) {
      float phase = vUv.x * 1.3 + vUv.y * .8 + N.x * 2. + N.y;
      vec3 rainbow = .5 + .5 * cos(6.28318 * (phase + vec3(0., .33, .67)));
      base = mix(base, base * .75 + rainbow * .45, .3 + spec);
    } else if (uFilm > 1.5 && uFilm < 2.5) {
      vec2 cell = floor(vUv * 95.);
      float fleck = step(.97, noise(cell)) * pow(max(0., sin(noise(cell + 1.) * 20. + N.x * 24. + N.y * 18.)), 10.);
      base += fleck * .36;
    } else if (uFilm > 2.5) {
      base *= .98 + noise(floor(vUv * 600.)) * .04;
    }
    float edge = min(min(vUv.x, 1. - vUv.x), min(vUv.y, 1. - vUv.y));
    base = mix(base, vec3(.24, .53, .86), (1. - smoothstep(.004, .012, edge)) * uSelected * .7);
  }
  float shade = 0.7 + 0.3 * diff;
  // the curl casts a soft shadow onto the part of the sticker that is still stuck down
  float R = 1. / max(uK, 1e-3);
  if (vS < 0.) shade *= 1. - 0.32 * uPeel * exp(vS / (R * 1.3 + 0.02));
  gl_FragColor = vec4(base * shade + spec, t.a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const SHADOW_VS = DEFORM + /* glsl */`
uniform float uLift; uniform vec2 uLightOff;
varying vec2 vUv; varying float vH;
void main() {
  vec3 n; vec3 p = deform(position.xy, n);
  vH = p.z;
  vec2 xy = p.xy * (1. + uLift * 0.06) + uLightOff * (p.z * 1.2 + uLift * 1.5);
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(xy, -0.012, 1.);
}`;
const SHADOW_FS = /* glsl */`
uniform sampler2D uTight; uniform sampler2D uSoft; uniform float uLift; uniform float uOpacity;
varying vec2 vUv; varying float vH;
void main() {
  float soft = clamp(uLift + vH * 2.5, 0., 1.);
  float a = mix(texture2D(uTight, vUv).a, texture2D(uSoft, vUv).a, soft);
  gl_FragColor = vec4(0.04, 0.07, 0.16, a * uOpacity * mix(0.55, 0.45, soft));
  #include <colorspace_fragment>
}`;

const PPU = 440, SHADOW_PAD = 0.18;
const LIGHT_VIEW = new Vector3(-0.35, 0.55, 0.76).normalize();
const LIGHT_OFF = new Vector2(0.14, -0.24);
const HOVER_CURL_STRENGTH = 1.15;
const ZL = 1.8; // The held photo floats in front of both receiving surfaces.
const dragPlane = new THREE.Plane(new Vector3(0, 0, 1), -ZL);
function rayOnObject(obj, ray) {
  obj.updateWorldMatrix(true, false);
  const n = new Vector3(0, 0, 1).transformDirection(obj.matrixWorld);
  const o = new Vector3().setFromMatrixPosition(obj.matrixWorld);
  const v = new Vector3();
  if (!ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n, o), v)) return null;
  return obj.worldToLocal(v);
}
function rollIn(obj, worldQuat) {
  const q = obj.getWorldQuaternion(new Quaternion()).invert().multiply(worldQuat);
  const x = new Vector3(1, 0, 0).applyQuaternion(q);
  return Math.atan2(x.y, x.x);
}

// ---------- tweens ----------
let tweens = [];
function tween(dur, fn, done, delay = 0) { const tw = { t: -delay, dur: reducedMotion.matches ? .02 : dur, fn, done, dead: false }; tweens.push(tw); return tw; }
function stepTweens(dt) {
  for (const tw of tweens.slice()) {
    if (tw.dead) continue;
    tw.t += dt; if (tw.t < 0) continue;
    const k = Math.min(tw.t / tw.dur, 1); tw.fn(k);
    if (k >= 1) { tw.dead = true; tw.done && tw.done(); }
  }
  tweens = tweens.filter(t => !t.dead);
}

// ---------- sticker ----------
class Sticker {
  constructor(def, i) {
    this.def = def; this.id = def.photo.id; this.w = def.w; this.h = def.h; this.half = new Vector2(def.w / 2, def.h / 2);
    const W = Math.round(def.w * PPU), H = Math.round(def.h * PPU);
    const cv = mk(W, H), c = cv.getContext('2d');
    def.shape(c, W, H); c.save(); c.clip(); def.draw(c, W, H);
    c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 4; def.shape(c, W, H); c.stroke(); c.restore();
    this.mask = c.getImageData(0, 0, W, H).data; this.mw = W; this.mh = H;
    const S = 0.5, pad = SHADOW_PAD * PPU * S;
    const tight = blurred(W * S, H * S, pad, 5, (cc, w, h) => def.shape(cc, w, h));
    const soft = blurred(W * S, H * S, pad, 34, (cc, w, h) => def.shape(cc, w, h));
    const back = mk(W, H), bc = back.getContext('2d');
    bc.fillStyle = '#eeeae2'; bc.fillRect(0, 0, W, H);
    bc.fillStyle = '#7d776d'; bc.font = `italic ${W * .1}px Georgia, serif`;
    bc.fillText('little things.', W * .12, H * .2);
    bc.font = `${W * .035}px Inter, sans-serif`;
    bc.fillText('ONE LITTLE MOMENT.', W * .12, H * .78);
    bc.fillText('ALL YOURS.', W * .12, H * .84);

    this.u = {
      uDir: { value: new Vector2(1, 0) }, uCurl: { value: 5 }, uK: { value: 20 }, uMaxTh: { value: PI },
      uBend: { value: 0 }, uHalf: { value: this.half }, uMap: { value: canvasTex(cv) },
      uBackMap: { value: canvasTex(back) }, uLight: { value: LIGHT_VIEW }, uPeel: { value: 0 },
      uFilm: { value: filmIndex[def.photo.film] }, uSelected: { value: 0 },
    };
    const segX = Math.ceil(def.w * 30), segY = Math.ceil(def.h * 30);
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(def.w, def.h, segX, segY),
      new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: STICKER_VS, fragmentShader: STICKER_FS, side: THREE.DoubleSide, alphaToCoverage: true }));
    this.mesh.frustumCulled = false; this.mesh.userData.s = this;
    this.su = {
      uDir: this.u.uDir, uCurl: this.u.uCurl, uK: this.u.uK, uMaxTh: this.u.uMaxTh, uBend: this.u.uBend, uHalf: this.u.uHalf,
      uTight: { value: canvasTex(tight) }, uSoft: { value: canvasTex(soft) }, uLift: { value: 0 }, uOpacity: { value: 0.75 }, uLightOff: { value: LIGHT_OFF },
    };
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(def.w + SHADOW_PAD * 2, def.h + SHADOW_PAD * 2, segX + 8, segY + 8),
      new THREE.ShaderMaterial({ uniforms: this.su, vertexShader: SHADOW_VS, fragmentShader: SHADOW_FS, transparent: true, depthWrite: false }));
    this.shadow.frustumCulled = false;
    this.holder = new THREE.Group(); this.holder.add(this.shadow, this.mesh);

    const idle = () => ({ dir: new Vector2(1, 0), curl: this.half.x + .05, k: 20, maxTh: PI, bend: 0, lift: 0 });
    this.cur = idle(); this.tgt = idle();
    this.state = 'stuck'; this.hover = null; this.grab = new Vector2(); this.direct = false;
    this.surface = sheet;
    sheet.add(this.holder);
    this.holder.position.set(def.home.x, def.home.y, 0.02 + i * 0.002);
    this.holder.rotation.set(0, 0, def.home.r);
  }
  maxD(dir) { return Math.abs(dir.x) * this.half.x + Math.abs(dir.y) * this.half.y; }
  alphaAt(uv) { const x = Math.floor(clamp(uv.x, 0, 1) * (this.mw - 1)), y = Math.floor((1 - clamp(uv.y, 0, 1)) * (this.mh - 1)); return this.mask[(y * this.mw + x) * 4 + 3] / 255; }
  grabDir(g) { const d = new Vector2(g.x / this.half.x, g.y / this.half.y); if (d.lengthSq() < 1e-3) d.set(1, 0); return d.normalize(); }
  get Rmax() { return Math.min(this.w, this.h) * 0.2 + 0.07; }

  beginPeel(g) {
    this.origin = { surface: this.surface, position: this.holder.position.clone(), roll: this.holder.rotation.z };
    this.state = 'peel'; this.grab.copy(g); this.hover = null;
    onChange();
  }

  cancel() {
    if (this.state === 'peel') { this.state = 'stuck'; onChange(); }
    else if (this.state === 'drag' && this.origin) {
      this.flyTo(this.origin.surface, new Vector2(this.origin.position.x, this.origin.position.y), this.origin.roll, { dur: .25 });
    }
  }

  updatePeel() {
    const L = rayOnObject(this.mesh, raycaster.ray); if (!L) return;
    const g = this.grab, d = new Vector2(L.x - g.x, L.y - g.y), P = d.length();
    const dirG = this.grabDir(g); const dir = dirG.clone(); let maxTh = PI;
    if (P > 1e-3) {
      const dN = d.clone().divideScalar(P), ramp = Math.min(P / 0.3, 1);
      const inward = Math.max(0, -dN.dot(dirG)) * ramp;   // pulling back over the sticker: classic page curl
      const outward = Math.max(0, dN.dot(dirG)) * ramp;   // pulling away: the edge lifts up toward you
      dir.lerp(dN.clone().negate(), inward).normalize();
      maxTh = lerp(PI, 1.3, outward);
    }
    const maxD = this.maxD(dir), a = g.dot(dir);
    const R = lerp(0.045, this.Rmax, smooth(0, 0.7, P));
    const curl = lerp(maxD, a, Math.min(P / 0.25, 1)) - (P + PI * R) / 2;
    Object.assign(this.tgt, { curl, k: 1 / R, maxTh, bend: 0 }); this.tgt.dir.copy(dir);
    const f = (maxD - curl) / (2 * maxD);
    if (f > 0.45 || P > Math.min(1.0, Math.max(this.w, this.h) * 0.6 + 0.2)) this.detach();
  }

  detach() {
    this.state = 'drag';
    const wq = this.holder.getWorldQuaternion(new Quaternion());
    const x = new Vector3(1, 0, 0).applyQuaternion(wq); this.roll = Math.atan2(x.y, x.x);
    scene.attach(this.holder);
    this.vel = new Vector3(); this.prevHit = null;
    this.tgt.lift = 1; this.tgt.curl = this.maxD(this.cur.dir) + 0.05;
    onChange();
  }

  updateDrag(dt) {
    const hit = new Vector3(); if (!raycaster.ray.intersectPlane(dragPlane, hit)) return;
    if (!this.prevHit) this.prevHit = hit.clone();
    const v = hit.clone().sub(this.prevHit).divideScalar(Math.max(dt, 1e-3)); this.prevHit.copy(hit);
    this.vel.lerp(v, 1 - Math.exp(-dt * 9));
    const vx = reducedMotion.matches ? 0 : clamp(this.vel.x, -30, 30), vy = reducedMotion.matches ? 0 : clamp(this.vel.y, -30, 30);
    const qRoll = new Quaternion().setFromAxisAngle(Z, this.roll + clamp(-vx * 0.012, -0.3, 0.3));
    const qTilt = new Quaternion().setFromEuler(new THREE.Euler(clamp(-vy * 0.02, -0.4, 0.4), clamp(vx * 0.02, -0.4, 0.4), 0));
    const h = this.holder;
    h.quaternion.slerp(qTilt.multiply(qRoll), 1 - Math.exp(-dt * 12));
    const sc = lerp(h.scale.x, 1.06, 1 - Math.exp(-dt * 12)); h.scale.setScalar(sc);
    const off = new Vector3(this.grab.x, this.grab.y, 0).multiplyScalar(sc).applyQuaternion(h.quaternion);
    h.position.lerp(hit.sub(off), 1 - Math.exp(-dt * 26));
    this.tgt.bend = clamp(vx * 0.006, -0.12, 0.12) + 0.025; // a held sticker is never perfectly flat
  }

  release() {
    if (this.state === 'peel') { this.state = 'stuck'; onChange(); return; }
    if (this.state !== 'drag') return;
    const wq = this.holder.getWorldQuaternion(new Quaternion());
    const hitL = rayOnObject(lidSurface, raycaster.ray);
    if (hitL && Math.abs(hitL.x) < LW / 2 && Math.abs(hitL.y) < LH / 2) {
      const roll = rollIn(lidSurface, wq);
      const g = this.grab.clone().rotateAround(new Vector2(), roll);
      const ex = Math.max(0, LW / 2 - 0.1 - (Math.abs(Math.cos(roll)) * this.half.x + Math.abs(Math.sin(roll)) * this.half.y));
      const ey = Math.max(0, LH / 2 - 0.1 - (Math.abs(Math.sin(roll)) * this.half.x + Math.abs(Math.cos(roll)) * this.half.y));
      const cpos = new Vector2(clamp(hitL.x - g.x, -ex, ex), clamp(hitL.y - g.y, -ey, ey));
      this.flyTo(lidSurface, cpos, roll, { dur: 0.26 });
    } else {
      this.goHome(0.55);
    }
  }

  goHome(dur = 0.75) {
    const h = this.def.home;
    this.flyTo(sheet, new Vector2(h.x, h.y), h.r, { dur, arc: 1.0 });
  }

  moveByButton() {
    if (this.state !== 'stuck') return;
    setHover(null);
    this.grab.set(this.half.x, -this.half.y);
    this.beginPeel(this.grab);
    this.state = 'auto-peel';
    this.direct = true;
    const dir = this.grabDir(this.grab), maxD = this.maxD(dir);
    this.cur.dir.copy(dir);
    tween(.32, t => {
      this.cur.curl = lerp(maxD, -maxD * .35, easeOut(t));
      this.cur.k = 1 / .15;
      this.cur.maxTh = PI * .85;
    }, () => {
      this.direct = false;
      if (this.surface === lidSurface) this.goHome(.55);
      else {
        const i = this.id - 1;
        const position = new Vector2(i % 2 ? .62 : -.62, 1.35 - Math.floor(i / 2) * .84);
        this.flyTo(lidSurface, position, i % 2 ? -.045 : .045, { dur: .55, arc: .8 });
      }
    });
  }

  flyTo(surface, pos, roll, { dur, arc = 0 }) {
    this.state = 'fly'; this.hover = null;
    const h = this.holder; scene.attach(h);
    const p0 = h.position.clone(), q0 = h.quaternion.clone(), s0 = h.scale.x, l0 = this.cur.lift, b0 = this.tgt.bend;
    // Keep only eight shallow layers; repeated moves must not drift off the door.
    const underneath = stickers.filter(s => s !== this && s.surface === surface && s.state === 'stuck')
      .sort((a, b) => a.holder.position.z - b.holder.position.z);
    underneath.forEach((s, i) => { s.holder.position.z = .025 + i * .003; });
    const z = .025 + underneath.length * .003;
    surface.updateWorldMatrix(true, false);
    const p1 = surface.localToWorld(new Vector3(pos.x, pos.y, z));
    const q1 = surface.getWorldQuaternion(new Quaternion()).multiply(new Quaternion().setFromAxisAngle(Z, roll));
    onChange();
    tween(dur, t => {
      const e = easeInOut(t);
      h.position.lerpVectors(p0, p1, e); h.position.z += Math.sin(PI * t) * arc;
      h.quaternion.slerpQuaternions(q0, q1, e);
      h.scale.setScalar(lerp(s0, 1, e));
      this.tgt.lift = lerp(l0, 0, e) + Math.sin(PI * t) * arc * 0.5;
      this.tgt.bend = lerp(b0, 0, e);
    }, () => {
      surface.attach(h);
      h.position.set(pos.x, pos.y, z); h.quaternion.setFromAxisAngle(Z, roll); h.scale.setScalar(1);
      this.surface = surface; this.tgt.lift = 0; this.cur.lift = 0;
      this.press();
    });
  }

  // landing: the sticker arches and is smoothed down from the far end toward the end you were holding
  press() {
    this.state = 'press'; this.direct = true;
    const dir = this.grabDir(this.grab), maxD = this.maxD(dir);
    const kP = 2 * 0.16 / Math.pow(2 * maxD, 2);
    tween(0.42, t => {
      const c = this.cur; c.dir.copy(dir); c.maxTh = PI / 2; c.bend = 0;
      c.curl = lerp(-maxD, maxD + 0.01, easeOut(t));
      c.k = kP * smooth(0, 0.15, t) + 1e-5;
    }, () => {
      Object.assign(this.cur, { curl: maxD + 0.05, k: 20, maxTh: PI });
      Object.assign(this.tgt, { curl: maxD + 0.05, k: 20, maxTh: PI, bend: 0 }); this.tgt.dir.copy(dir);
      this.direct = false; this.state = 'stuck';
      onChange();
    });
  }

  update(dt) {
    const T = this.tgt, C = this.cur;
    if (this.state === 'peel') this.updatePeel();
    else if (this.state === 'drag') this.updateDrag(dt);
    if (this.state === 'stuck' && this.hover && !reducedMotion.matches) {
      const dir = this.grabDir(this.hover); T.dir.copy(dir);
      // Increase cylindrical curvature by 15%, leaving fold depth and drag thresholds unchanged.
      Object.assign(T, { curl: this.maxD(dir) - 0.09, k: HOVER_CURL_STRENGTH / 0.07, maxTh: PI });
    } else if (this.state !== 'peel' && this.state !== 'press') {
      T.curl = this.maxD(C.dir) + 0.05; // unroll, keeping the current radius
      if (this.state === 'stuck') T.bend = 0;
    }
    if (!this.direct) {
      const a = 1 - Math.exp(-dt * (this.state === 'peel' ? 30 : 14));
      C.dir.lerp(T.dir, a).normalize();
      C.curl = lerp(C.curl, T.curl, a); C.k = lerp(C.k, T.k, a); C.maxTh = lerp(C.maxTh, T.maxTh, a); C.bend = lerp(C.bend, T.bend, a);
    }
    C.lift = lerp(C.lift, T.lift, 1 - Math.exp(-dt * 12));
    const u = this.u;
    u.uDir.value.copy(C.dir); u.uCurl.value = C.curl; u.uK.value = C.k; u.uMaxTh.value = C.maxTh; u.uBend.value = C.bend;
    u.uPeel.value = clamp((this.maxD(C.dir) - C.curl) / 0.4, 0, 1);
    this.su.uLift.value = C.lift;
  }
}

const stickers = [];

// ---------- input ----------
const raycaster = new THREE.Raycaster(); const ndc = new Vector2();
function setRay(e) {
  const r = canvas.getBoundingClientRect();
  scene.updateMatrixWorld(true);
  ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
}
function pick() {
  const hits = raycaster.intersectObjects(stickers.filter(s => s.state === 'stuck').map(s => s.mesh), false);
  for (const h of hits) { const s = h.object.userData.s; if (s.alphaAt(h.uv) > 0.4) { const l = s.mesh.worldToLocal(h.point.clone()); return { s, g: new Vector2(l.x, l.y) }; } }
  return null;
}
let active = null, hovered = null, pressed = null;
function setHover(p) {
  if (hovered && (!p || hovered !== p.s)) hovered.hover = null;
  hovered = p ? p.s : null; if (p) p.s.hover = p.g;
  canvas.style.cursor = p ? 'grab' : 'default';
}
listen(canvas, 'pointerdown', e => {
  if (!visible || !interactive || pressed || !e.isPrimary || e.button !== 0) return;
  setRay(e); const p = pick(); if (!p) return;
  canvas.setPointerCapture(e.pointerId);
  setHover(null);
  pressed = { id: e.pointerId, x: e.clientX, y: e.clientY, s: p.s, g: p.g, moved: false };
  onSelect(p.s.id);
  canvas.style.cursor = 'grabbing';
});
listen(canvas, 'pointermove', e => {
  if (!visible || !interactive || (pressed && pressed.id !== e.pointerId)) return;
  setRay(e);
  if (pressed) {
    if (!pressed.moved && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) >= 6) {
      pressed.moved = true;
      active = pressed.s;
      active.beginPeel(pressed.g);
    }
  } else if (e.pointerType === 'mouse') setHover(pick());
});
function releasePointer(e, cancel = false) {
  if (!pressed || (e && pressed.id !== e.pointerId)) return;
  const pointer = pressed;
  pressed = null;
  if (e) setRay(e);
  if (active) {
    if (cancel) active.cancel();
    else {
      if (active.state === 'peel') active.updatePeel();
      active.release();
    }
    active = null;
  }
  if (canvas.hasPointerCapture(pointer.id)) canvas.releasePointerCapture(pointer.id);
  setHover(null);
  if (!cancel && !pointer.moved) onInspect(pointer.s.id);
}
listen(canvas, 'pointerup', e => releasePointer(e));
listen(canvas, 'pointercancel', e => releasePointer(e, true));
listen(canvas, 'lostpointercapture', e => releasePointer(e, true));
listen(canvas, 'pointerleave', () => { if (!pressed) setHover(null); });
listen(window, 'blur', () => releasePointer(null, true));
listen(canvas, 'webglcontextlost', e => {
  e.preventDefault();
  releasePointer(null, true);
  onError('图形上下文暂时中断，请稍候恢复。照片仍保留在当前页面。');
});

// ---------- layout ----------
function resize() {
  const { width, height } = canvas.parentElement.getBoundingClientRect();
  if (!width || !height) return;
  releasePointer(null, true);
  const w = Math.round(width), h = Math.round(height);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const t = Math.tan(MathUtils.degToRad(camera.fov / 2));
  const d = Math.max(4.05 / t, 4.7 / (t * camera.aspect));
  camera.position.set(-.1, .05 + d * .035, d); camera.lookAt(-.1, -.1, 0);
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  const dpr = renderer.getPixelRatio();
  drawBackground(Math.round(w * dpr), Math.round(h * dpr));
}
const observer = new ResizeObserver(resize);
observer.observe(canvas.parentElement);
resize();

// ---------- loop ----------
let last = null;
function frame(now) {
  if (disposed) return;
  const dt = last === null ? 1 / 60 : clamp((now - last) / 1000, 0, .05);
  last = now;
  stepTweens(dt);
  for (const s of stickers) s.update(dt);
  renderer.render(scene, camera);
}
renderer.setAnimationLoop(frame);
canvas.dataset.ready = 'true';
const byId = id => stickers.find(s => s.id === id);
const api = {
  addPhoto(photo) {
    if (byId(photo.id)) return;
    const def = {
      photo, w: 1.12, h: 1.344, home: homeFor(stickers.length),
      shape: (c, w, h) => rr(c, 0, 0, w, h, w * .012),
      draw: (c, w, h) => c.drawImage(photo.canvas, 0, 0, w, h),
    };
    stickers.push(new Sticker(def, stickers.length));
    scene.updateMatrixWorld(true);
  },
  select(id) {
    selected = id;
    stickers.forEach(s => { s.u.uSelected.value = s.id === id ? 1 : 0; });
  },
  setFilm(id, film) { const s = byId(id); if (s && film in filmIndex) s.u.uFilm.value = filmIndex[film]; },
  isOnFridge(id) { return byId(id)?.surface === lidSurface; },
  isBusy(id) { return byId(id)?.state !== 'stuck'; },
  togglePlacement(id) { byId(id)?.moveByButton(); },
  returnAll() { stickers.filter(s => s.surface === lidSurface && s.state === 'stuck').forEach(s => s.moveByButton()); },
  nudge(id, key, fast) {
    const s = byId(id);
    if (!s || s.state !== 'stuck' || s.surface !== lidSurface) return;
    const step = fast ? .2 : .06, roll = s.holder.rotation.z;
    const ex = LW / 2 - .1 - (Math.abs(Math.cos(roll)) * s.half.x + Math.abs(Math.sin(roll)) * s.half.y);
    const ey = LH / 2 - .1 - (Math.abs(Math.sin(roll)) * s.half.x + Math.abs(Math.cos(roll)) * s.half.y);
    const p = s.holder.position;
    p.x = clamp(p.x + (key === 'ArrowRight' ? step : key === 'ArrowLeft' ? -step : 0), -ex, ex);
    p.y = clamp(p.y + (key === 'ArrowUp' ? step : key === 'ArrowDown' ? -step : 0), -ey, ey);
  },
  setInteractive(value) {
    interactive = value;
    if (!value) { releasePointer(null, true); setHover(null); }
  },
  setVisible(value) {
    if (disposed) return;
    visible = value;
    if (!value) { releasePointer(null, true); setHover(null); }
    last = null;
    renderer.setAnimationLoop(value ? frame : null);
    if (value) resize();
  },
  dispose() {
    disposed = true;
    renderer.setAnimationLoop(null);
    observer.disconnect();
    eventController.abort();
    const textures = new Set();
    scene.traverse(object => {
      object.geometry?.dispose();
      const materials = object.material ? (Array.isArray(object.material) ? object.material : [object.material]) : [];
      for (const material of materials) {
        if (material.map) textures.add(material.map);
        Object.values(material.uniforms || {}).forEach(uniform => { if (uniform.value?.isTexture) textures.add(uniform.value); });
        material.dispose();
      }
    });
    textures.forEach(texture => texture.dispose());
    bgTex.dispose(); environment.dispose(); renderer.dispose();
    tweens = [];
    if (window.__dbg?.camera === camera) delete window.__dbg;
  },
};
// Retain the original prototype's inspection hook for geometry and gesture checks.
window.__dbg = { stickers, camera, raycaster, lidSurface, sheet, fridge, get selected() { return selected; } };
return api;
}
