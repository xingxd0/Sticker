import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {stickerDefinitions, drawSheet, spiral, rng, roundRect} from './sticker-art.js?v=1';
import {defaultSettings, sanitizeSettings} from './sticker-lab-config.js?v=20261204-zh';

const {Vector2, Vector3, Quaternion, MathUtils} = THREE;
const PI = Math.PI, Z = new Vector3(0, 0, 1);
const clamp = MathUtils.clamp, lerp = MathUtils.lerp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const SW = 3.3, SH = 4.7, LW = 5.4, LH = 3.6, PAD = .32;
const DEFORM = /* glsl */`
uniform vec2 uDir; uniform float uCurl; uniform float uK; uniform float uMaxTh; uniform float uBend; uniform vec2 uHalf;
// The original cylinder fold, followed by its tangent beyond the maximum angle.
vec3 deform(vec2 p, out vec3 n) {
  n = vec3(0., 0., 1.);
  float d = dot(p, uDir), s = d - uCurl;
  vec2 perp = p - d * uDir;
  vec3 pos = vec3(p, 0.);
  if (s > 0. && uK > 1e-4) {
    float th = s * uK, a, z;
    if (th < uMaxTh) {
      a = uCurl + sin(th) / uK; z = (1. - cos(th)) / uK;
      n = vec3(-sin(th) * uDir, cos(th));
    } else {
      float m = uMaxTh, r = s - m / uK;
      a = uCurl + sin(m) / uK + r * cos(m);
      z = (1. - cos(m)) / uK + r * sin(m);
      n = vec3(-sin(m) * uDir, cos(m));
    }
    pos = vec3(perp + a * uDir, z);
  }
  float bx = p.x / uHalf.x;
  pos.z += uBend * bx * bx * uHalf.x;
  n = normalize(n + vec3(-2. * uBend * bx * n.z, 0., 0.));
  return pos;
}`;
const VERTEX = DEFORM + /* glsl */`
varying vec2 vUv; varying vec3 vN; varying float vS;
void main() {
  vec3 n; vec3 p = deform(position.xy, n);
  vUv = uv; vN = normalize(normalMatrix * n); vS = dot(position.xy, uDir) - uCurl;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
}`;
const FRAGMENT = /* glsl */`
uniform sampler2D uMap; uniform vec3 uBack; uniform vec3 uLight;
uniform float uPeel; uniform float uK; uniform float uLighting; uniform float uFinish; uniform float uShadow;
varying vec2 vUv; varying vec3 vN; varying float vS;
void main() {
  vec4 t = texture2D(uMap, vUv);
  if (t.a < .02) discard;
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 base = gl_FrontFacing ? t.rgb : uBack;
  float diff = clamp(dot(N, uLight), 0., 1.);
  vec3 H = normalize(uLight + vec3(0., 0., 1.));
  float spec = pow(clamp(dot(N, H), 0., 1.), uFinish == 1. ? 8. : 48.)
    * (uFinish == 1. ? .035 : .22) * uLighting * 2.;
  if (gl_FrontFacing && uFinish > 1.5) {
    float phase = vUv.x * 1.3 + vUv.y * .8 + N.x * 2. + N.y;
    vec3 rainbow = .5 + .5 * cos(6.28318 * (phase + vec3(0., .33, .67)));
    base = mix(base, base * .75 + rainbow * .45, .3 + spec);
  }
  float shade = .56 + .48 * diff * uLighting * 2.;
  float R = 1. / max(uK, 1e-3);
  if (vS < 0.) shade *= 1. - .32 * (uShadow / .6) * uPeel * exp(vS / (R * 1.3 + .02));
  gl_FragColor = vec4(base * shade + spec, t.a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const SHADOW_VERTEX = DEFORM + /* glsl */`
uniform float uLift; varying vec2 vUv; varying float vH;
void main() {
  vec3 n; vec3 p = deform(position.xy, n);
  vH = p.z; vUv = uv;
  vec2 xy = p.xy * (1. + uLift * .06) + vec2(.14, -.24) * (p.z * 1.2 + uLift * 1.5);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(xy, -.012, 1.);
}`;
const SHADOW_FRAGMENT = /* glsl */`
uniform sampler2D uTight; uniform sampler2D uSoft; uniform float uLift; uniform float uOpacity;
varying vec2 vUv; varying float vH;
void main() {
  float soft = clamp(uLift + vH * 2.5, 0., 1.);
  float a = mix(texture2D(uTight, vUv).a, texture2D(uSoft, vUv).a, soft);
  gl_FragColor = vec4(.04, .07, .16, a * uOpacity * mix(.55, .45, soft));
  #include <colorspace_fragment>
}`;

export function createStickerLab({canvas, settings, onSelect, onState, onPreview, onError}) {
  const renderer = new THREE.WebGLRenderer({canvas, antialias: true});
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(24, 1, .5, 200);
  const textures = new Set(), events = new AbortController();
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const listen = (target, type, callback, options = {}) => target.addEventListener(type, callback, {...options, signal: events.signal});
  const pmrem = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, .04);
  scene.environment = environment.texture; scene.environmentIntensity = .75;
  room.dispose(); pmrem.dispose();
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd9d3c5, .7));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(-5, 7, 9); scene.add(sun);
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; };
  function texture(cv) {
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    textures.add(t); return t;
  }
  function blurred(w, h, pad, blur, draw) {
    const cv = mk(w + pad * 2, h + pad * 2), c = cv.getContext('2d');
    c.translate(pad - 20000, pad); c.shadowColor = '#000'; c.shadowBlur = blur; c.shadowOffsetX = 20000;
    draw(c, w, h); c.fillStyle = '#000'; c.fill(); return cv;
  }
  const bg = mk(2, 2), bgTexture = texture(bg); scene.background = bgTexture;
  function background(w, h, horizon) {
    bg.width = w; bg.height = h;
    const c = bg.getContext('2d'), r = rng(7), s = h / 900;
    c.fillStyle = '#3d87dc'; c.fillRect(0, 0, w, h);
    c.beginPath(); c.moveTo(0, h);
    for (let x = 0; x <= w + 30; x += (6 + r() * 16) * s) c.lineTo(x, horizon + (r() - .5) * 26 * s + Math.sin(x / (90 * s)) * 10 * s);
    c.lineTo(w, h); c.closePath(); c.fillStyle = '#eeeae2'; c.fill();
    bgTexture.needsUpdate = true;
  }
  const sheet = new THREE.Group(); sheet.position.set(-3.15, .15, .3); sheet.rotation.set(0, .14, -.07); scene.add(sheet);
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), new THREE.MeshStandardMaterial({
    map: texture(drawSheet()), color: 0xe4e4e4, roughness: .9, alphaTest: .5
  }));
  sheet.add(paper);
  const sheetShadow = new THREE.Mesh(new THREE.PlaneGeometry(SW + 2, SH + 2), new THREE.MeshBasicMaterial({
    map: texture(blurred(SW * 60, SH * 60, 60, 40, (c, w, h) => roundRect(c, 0, 0, w, h, 10))),
    transparent: true, opacity: .32, depthWrite: false, color: 0x0b1f40
  }));
  sheetShadow.position.set(.22, -.26, -.05); sheet.add(sheetShadow);

  // Original laptop geometry and its planar attachment coordinate system.
  const laptop = new THREE.Group(); laptop.position.set(2.45, -2.05, -.9); laptop.rotation.y = .5; scene.add(laptop);
  const metal = new THREE.MeshStandardMaterial({color: 0xa9a9a5, metalness: .4, roughness: .4});
  const metalDark = new THREE.MeshStandardMaterial({color: 0xa2a29e, metalness: .35, roughness: .5});
  const pivot = new THREE.Group(); pivot.position.set(0, .12, 0); pivot.rotation.x = .16; laptop.add(pivot);
  const lid = new THREE.Mesh(new RoundedBoxGeometry(LW, LH, .13, 4, .07), metal); lid.position.y = LH / 2; pivot.add(lid);
  const lidSurface = new THREE.Object3D(); lidSurface.position.z = .065; lid.add(lidSurface);
  const base = new THREE.Mesh(new RoundedBoxGeometry(LW, .14, 3.7, 4, .06), metalDark);
  base.position.set(0, .07, -1.85); laptop.add(base);
  const brand = mk(256, 256); spiral(brand.getContext('2d'), 128, 128, 100, 2.3, 22, '#dcdcd8');
  const logo = new THREE.Mesh(new THREE.PlaneGeometry(.62, .62), new THREE.MeshStandardMaterial({
    map: texture(brand), transparent: true, metalness: .4, roughness: .25, depthWrite: false
  }));
  logo.position.set(.15, .25, .002); lidSurface.add(logo);
  const groundShadow = new THREE.Mesh(new THREE.PlaneGeometry(LW + 2.4, 5.4), new THREE.MeshBasicMaterial({
    map: texture(blurred(300, 220, 60, 50, (c, w, h) => { c.beginPath(); c.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, 2 * PI); })),
    transparent: true, opacity: .4, depthWrite: false, color: 0x1a2236
  }));
  groundShadow.rotation.x = -PI / 2; groundShadow.position.set(.3, .004, -1.5); laptop.add(groundShadow);

  const raycaster = new THREE.Raycaster(), ndc = new Vector2();
  const dragPlane = new THREE.Plane(Z, -1.6);
  let selected = null, gesture = null, hovered = null, preview = 'none', disposed = false, visible = true, contextLost = false, layer = 0;
  let tweens = [], last = performance.now(), lastStatus = '';
  function changePreview(mode) { preview = mode; onPreview?.(mode); }
  function tween(owner, duration, tick, done) { tweens.push({owner, duration, tick, done, time: 0}); }
  function stopTweens(owner) { tweens = tweens.filter(t => t.owner !== owner); }
  function notify() {
    if (!selected) return;
    const status = `${selected.def.id}:${selected.state}:${selected.surface === sheet ? 'sheet' : 'laptop'}`;
    if (status !== lastStatus) {
      lastStatus = status;
      onState?.({id: selected.def.id, state: selected.state, surface: selected.surface === sheet ? 'sheet' : 'laptop'});
    }
  }
  function rayOnObject(obj) {
    obj.updateWorldMatrix(true, false);
    const n = Z.clone().transformDirection(obj.matrixWorld), o = new Vector3().setFromMatrixPosition(obj.matrixWorld);
    const hit = raycaster.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n, o), new Vector3());
    return hit ? obj.worldToLocal(hit) : null;
  }
  const idle = () => ({dir: new Vector2(1, 0), curl: 5, k: 1 / .07, maxTh: PI, bend: 0, lift: 0});
  class Sticker {
    constructor(def, index) {
      this.def = def; this.settings = sanitizeSettings(settings?.[def.id], defaultSettings(def));
      this.half = new Vector2(def.w / 2, def.h / 2);
      const W = Math.round(def.w * 300), H = Math.round(def.h * 300), cv = mk(W, H), c = cv.getContext('2d');
      def.shape(c, W, H); c.save(); c.clip(); def.draw(c, W, H);
      c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 4; def.shape(c, W, H); c.stroke(); c.restore();
      this.mask = c.getImageData(0, 0, W, H).data; this.mw = W; this.mh = H;
      this.u = {
        uDir: {value: new Vector2(1, 0)}, uCurl: {value: 5}, uK: {value: 1 / .07}, uMaxTh: {value: PI},
        uBend: {value: 0}, uHalf: {value: this.half}, uMap: {value: texture(cv)},
        uBack: {value: new THREE.Color()}, uLight: {value: new Vector3(-.35, .55, .76).normalize()},
        uPeel: {value: 0}, uFinish: {value: 0}, uLighting: {value: .5}, uShadow: {value: .6}
      };
      // Denser than the original mesh so the minimum configurable radius stays smooth.
      const nx = Math.ceil(def.w * 60), ny = Math.ceil(def.h * 60);
      this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(def.w, def.h, nx, ny), new THREE.ShaderMaterial({
        uniforms: this.u, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, alphaToCoverage: true
      }));
      this.mesh.frustumCulled = false; this.mesh.userData.sticker = this;
      this.su = {...this.u, uLift: {value: 0}, uOpacity: {value: .75},
        uTight: {value: texture(blurred(W * .5, H * .5, PAD * 150, 5, (cc, w, h) => def.shape(cc, w, h)))},
        uSoft: {value: texture(blurred(W * .5, H * .5, PAD * 150, 34, (cc, w, h) => def.shape(cc, w, h)))}
      };
      this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(def.w + PAD * 2, def.h + PAD * 2, nx + 8, ny + 8), new THREE.ShaderMaterial({
        uniforms: this.su, vertexShader: SHADOW_VERTEX, fragmentShader: SHADOW_FRAGMENT, transparent: true, depthWrite: false
      }));
      this.shadow.frustumCulled = false;
      this.holder = new THREE.Group(); this.holder.add(this.shadow, this.mesh);
      this.cur = idle(); this.tgt = idle(); this.grab = new Vector2();
      this.state = 'stuck'; this.surface = sheet; this.hover = null; this.destination = null; this.intro = 0;
      sheet.add(this.holder); this.holder.position.set(def.home.x, def.home.y, .02 + index * .003);
      this.apply(this.settings);
    }
    get scale() { return this.settings.size / 100; }
    get radius() { return this.settings.curlRadius / 100; }
    maxD(dir) { return Math.abs(dir.x) * this.half.x + Math.abs(dir.y) * this.half.y; }
    alphaAt(uv) {
      const x = clamp(Math.floor(uv.x * (this.mw - 1)), 0, this.mw - 1);
      const y = clamp(Math.floor((1 - uv.y) * (this.mh - 1)), 0, this.mh - 1);
      return this.mask[(y * this.mw + x) * 4 + 3] / 255;
    }
    direction(g) {
      if (!this.settings.followPointer) {
        const a = MathUtils.degToRad(this.settings.direction); return new Vector2(Math.cos(a), Math.sin(a));
      }
      const d = new Vector2(g.x / this.half.x, g.y / this.half.y);
      return d.lengthSq() < .001 ? d.set(1, 0) : d.normalize();
    }
    flat() { this.cur = idle(); this.tgt = idle(); this.hover = null; this.intro = 0; }
    bounds(surface, x, y, roll) {
      const w = surface === sheet ? SW : LW, h = surface === sheet ? SH : LH;
      const ex = Math.max(0, w / 2 - .08 - this.scale * (Math.abs(Math.cos(roll)) * this.half.x + Math.abs(Math.sin(roll)) * this.half.y));
      const ey = Math.max(0, h / 2 - .08 - this.scale * (Math.abs(Math.sin(roll)) * this.half.x + Math.abs(Math.cos(roll)) * this.half.y));
      return new Vector2(clamp(x, -ex, ex), clamp(y, -ey, ey));
    }
    settle() {
      stopTweens(this);
      if (this.destination) {
        const {surface, pos, roll, z} = this.destination;
        surface.add(this.holder); this.holder.position.set(pos.x, pos.y, z);
        this.holder.quaternion.setFromAxisAngle(Z, roll); this.surface = surface;
      }
      this.destination = null; this.state = 'stuck'; this.holder.scale.setScalar(this.scale); this.flat();
    }
    apply(patch) {
      this.settle(); this.settings = sanitizeSettings({...this.settings, ...patch}, defaultSettings(this.def));
      const s = this.settings, roll = MathUtils.degToRad(s.rotate);
      this.holder.scale.setScalar(this.scale); this.holder.quaternion.setFromAxisAngle(Z, roll);
      const pos = this.bounds(this.surface, this.holder.position.x, this.holder.position.y, roll);
      this.holder.position.x = pos.x; this.holder.position.y = pos.y;
      this.u.uBack.value.set(s.backColor); this.u.uLighting.value = s.lighting; this.u.uShadow.value = s.shadow;
      this.u.uFinish.value = {gloss: 0, matte: 1, holo: 2}[s.finish];
      this.su.uOpacity.value = s.shadow * 1.25;
    }
    begin(g) {
      this.intro = 0; this.state = 'hold'; this.grab.copy(g); this.hover = null;
      this.origin = {surface: this.surface, pos: this.holder.position.clone(), rotation: this.holder.quaternion.clone()};
    }
    cancel() {
      if (this.origin) {
        this.origin.surface.add(this.holder); this.holder.position.copy(this.origin.pos);
        this.holder.quaternion.copy(this.origin.rotation); this.surface = this.origin.surface;
      }
      this.settle(); this.origin = null;
    }
    updatePeel() {
      const local = rayOnObject(this.mesh); if (!local) return;
      const d = new Vector2(local.x - this.grab.x, local.y - this.grab.y), pull = d.length();
      const dirG = this.direction(this.grab), dir = dirG.clone(); let maxTh = PI;
      if (pull > .001 && this.settings.followPointer) {
        const dN = d.clone().divideScalar(pull), ramp = Math.min(pull / .3, 1);
        dir.lerp(dN.clone().negate(), Math.max(0, -dN.dot(dirG)) * ramp).normalize();
        maxTh = lerp(PI, 1.3, Math.max(0, dN.dot(dirG)) * ramp);
      }
      const maxD = this.maxD(dir), R = lerp(this.radius, Math.min(this.def.w, this.def.h) * .2 + this.radius, smooth(0, .7, pull));
      const curl = lerp(maxD, this.grab.dot(dir), Math.min(pull / .25, 1)) - (pull + PI * R) / 2;
      Object.assign(this.tgt, {curl, k: 1 / R, maxTh, bend: 0}); this.tgt.dir.copy(dir);
      if ((maxD - curl) / (2 * maxD) > .45 || pull > 1) {
        this.state = 'drag';
        const x = new Vector3(1, 0, 0).applyQuaternion(this.holder.getWorldQuaternion(new Quaternion()));
        this.roll = Math.atan2(x.y, x.x); scene.attach(this.holder);
        this.vel = new Vector3(); this.prevHit = null; this.tgt.lift = 1;
      }
    }
    updateDrag(dt) {
      const hit = raycaster.ray.intersectPlane(dragPlane, new Vector3()); if (!hit) return;
      if (!this.prevHit) this.prevHit = hit.clone();
      const velocity = hit.clone().sub(this.prevHit).divideScalar(Math.max(dt, .001)); this.prevHit.copy(hit);
      const friction = this.settings.friction, swing = motion.matches ? 0 : this.settings.swing;
      this.vel.lerp(velocity, 1 - Math.exp(-dt * lerp(5, 18, friction)));
      const vx = clamp(this.vel.x, -30, 30), vy = clamp(this.vel.y, -30, 30);
      const qRoll = new Quaternion().setFromAxisAngle(Z, this.roll + clamp(-vx * .012 * swing, -.6, .6));
      const qTilt = new Quaternion().setFromEuler(new THREE.Euler(clamp(-vy * .02 * swing, -.65, .65), clamp(vx * .02 * swing, -.65, .65), 0));
      const h = this.holder, a = motion.matches ? 1 : 1 - Math.exp(-dt * 12);
      h.quaternion.slerp(qTilt.multiply(qRoll), a);
      h.scale.setScalar(lerp(h.scale.x, this.scale * (1 + .06 * swing), a));
      const offset = new Vector3(this.grab.x, this.grab.y, 0).multiplyScalar(h.scale.x).applyQuaternion(h.quaternion);
      h.position.lerp(hit.sub(offset), motion.matches ? 1 : 1 - Math.exp(-dt * lerp(45, 12, friction)));
      this.tgt.bend = swing * (clamp(vx * .006, -.12, .12) + .025);
    }
    release() {
      if (this.state !== 'drag') { this.state = 'stuck'; this.origin = null; return; }
      const hit = rayOnObject(lidSurface);
      if (hit && Math.abs(hit.x) <= LW / 2 && Math.abs(hit.y) <= LH / 2) {
        const localQ = lidSurface.getWorldQuaternion(new Quaternion()).invert().multiply(this.holder.getWorldQuaternion(new Quaternion()));
        const axis = new Vector3(1, 0, 0).applyQuaternion(localQ), roll = Math.atan2(axis.y, axis.x);
        const g = this.grab.clone().multiplyScalar(this.scale).rotateAround(new Vector2(), roll);
        this.flyTo(lidSurface, this.bounds(lidSurface, hit.x - g.x, hit.y - g.y, roll), roll);
      } else this.home();
      this.origin = null;
    }
    home() {
      const h = this.def.home, roll = MathUtils.degToRad(this.settings.rotate);
      this.flyTo(sheet, this.bounds(sheet, h.x, h.y, roll), roll, .65, 1);
    }
    flyTo(surface, pos, roll, duration = .3, arc = 0) {
      this.settle(); this.state = 'fly'; this.hover = null;
      this.settings.rotate = Math.round(MathUtils.radToDeg(roll));
      const z = .024 + (++layer % 120) * .0015;
      this.destination = {surface, pos, roll, z};
      if (motion.matches) { this.settle(); return; }
      const h = this.holder; scene.attach(h);
      const p0 = h.position.clone(), q0 = h.quaternion.clone(), s0 = h.scale.x;
      surface.updateWorldMatrix(true, false);
      const p1 = surface.localToWorld(new Vector3(pos.x, pos.y, z));
      const q1 = surface.getWorldQuaternion(new Quaternion()).multiply(new Quaternion().setFromAxisAngle(Z, roll));
      tween(this, duration, t => {
        const e = ease(t); h.position.lerpVectors(p0, p1, e); h.position.z += Math.sin(PI * t) * arc;
        h.quaternion.slerpQuaternions(q0, q1, e); h.scale.setScalar(lerp(s0, this.scale, e));
        this.tgt.lift = (1 - e) * .5; this.tgt.bend = .08 * (1 - e) * this.settings.swing;
      }, () => {
        this.settle(); this.state = 'press';
        const dir = this.direction(this.grab), maxD = this.maxD(dir), bounce = this.settings.bounce;
        tween(this, .24 + bounce * .5, t => {
          this.cur.dir.copy(dir); this.cur.maxTh = PI / 2; this.cur.bend = 0;
          this.cur.curl = lerp(-maxD, maxD + .01, 1 - Math.pow(1 - t, 3));
          this.cur.k = (2 * (.03 + bounce * .38) / Math.pow(2 * maxD, 2)) * smooth(0, .15, t) + .00001;
          h.position.z = z + Math.sin(PI * t) * (1 - t) * bounce * .07;
        }, () => { h.position.z = z; this.settle(); });
      });
    }
    update(dt) {
      const T = this.tgt, C = this.cur, s = this.settings;
      if (this.state === 'peel') this.updatePeel();
      if (this.state === 'drag') this.updateDrag(dt);
      let amount = 0, g = this.hover || new Vector2(this.half.x, this.half.y * .35);
      if (this.state === 'hold') { amount = s.pressPeel; g = this.grab; }
      else if (this.state === 'stuck') {
        if (this === selected && preview !== 'none') amount = preview === 'hover' ? s.hoverPeel : s.pressPeel;
        else if (this.hover) amount = s.hoverPeel;
        if (this.intro > 0 && !motion.matches) {
          this.intro = Math.max(0, this.intro - dt);
          amount = Math.max(amount, s.hoverPeel * Math.sin(PI * clamp(1 - this.intro / 1.6, 0, 1)));
        }
      }
      if (this.state === 'stuck' || this.state === 'hold') {
        const dir = this.direction(g); T.dir.copy(dir);
        // 25% retains the original 0.09-unit hover fold depth.
        Object.assign(T, {curl: this.maxD(dir) - amount / 100 * .36, k: 1 / this.radius, maxTh: PI, bend: 0, lift: 0});
      } else if (this.state === 'drag' || this.state === 'fly') T.curl = this.maxD(C.dir) + .05;
      if (this.state !== 'press') {
        const a = motion.matches ? 1 : 1 - Math.exp(-dt * (this.state === 'peel' ? 30 : 14));
        C.dir.lerp(T.dir, a); if (C.dir.lengthSq() < .0001) C.dir.copy(T.dir); C.dir.normalize();
        for (const key of ['curl', 'k', 'maxTh', 'bend']) C[key] = lerp(C[key], T[key], a);
      }
      C.lift = lerp(C.lift, T.lift, 1 - Math.exp(-dt * 12));
      this.u.uDir.value.copy(C.dir); this.u.uCurl.value = C.curl; this.u.uK.value = C.k;
      this.u.uMaxTh.value = C.maxTh; this.u.uBend.value = C.bend;
      this.u.uPeel.value = clamp((this.maxD(C.dir) - C.curl) / .4, 0, 1); this.su.uLift.value = C.lift;
    }
  }
  const stickers = stickerDefinitions.map((d, i) => new Sticker(d, i)); selected = stickers[0];
  function select(id) {
    const next = stickers.find(s => s.def.id === id); if (!next) return;
    cancel(); selected = next; onSelect?.(id, {...next.settings}); notify();
  }
  function setRay(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    scene.updateMatrixWorld(true); raycaster.setFromCamera(ndc, camera);
  }
  function pick() {
    for (const hit of raycaster.intersectObjects(stickers.filter(s => s.state === 'stuck').map(s => s.mesh), false)) {
      const s = hit.object.userData.sticker;
      if (s.alphaAt(hit.uv) > .4) {
        const local = s.mesh.worldToLocal(hit.point.clone()); return {s, g: new Vector2(local.x, local.y)};
      }
    }
    return null;
  }
  function hover(hit) {
    if (hovered) hovered.hover = null;
    hovered = hit?.s || null;
    if (hit) hovered.hover = hit.g;
    canvas.style.cursor = hit ? (hit.s.settings.draggable ? 'grab' : 'pointer') : 'default';
  }
  function cancel() {
    if (!gesture) return;
    const old = gesture; gesture = null; old.s.cancel();
    if (canvas.hasPointerCapture(old.id)) canvas.releasePointerCapture(old.id);
    hover(null); notify();
  }
  listen(canvas, 'pointerdown', e => {
    if (!visible || gesture || !e.isPrimary || e.button !== 0) return;
    setRay(e); const hit = pick(); if (!hit) return;
    select(hit.s.def.id); canvas.focus({preventScroll: true});
    changePreview('none'); hover(null);
    gesture = {id: e.pointerId, s: hit.s, x: e.clientX, y: e.clientY};
    hit.s.begin(hit.g); canvas.setPointerCapture(e.pointerId); notify();
  });
  listen(canvas, 'pointermove', e => {
    if (!visible || !e.isPrimary || (gesture && gesture.id !== e.pointerId)) return;
    setRay(e);
    if (gesture) {
      if (gesture.s.settings.draggable && gesture.s.state === 'hold' && Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) > 6) {
        gesture.s.state = 'peel'; canvas.style.cursor = 'grabbing';
      }
      e.preventDefault();
    } else if (e.pointerType === 'mouse') hover(pick());
  });
  listen(canvas, 'pointerup', e => {
    if (!gesture || gesture.id !== e.pointerId) return;
    setRay(e); const old = gesture; gesture = null; old.s.release();
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    hover(null); notify();
  });
  for (const event of ['pointercancel', 'lostpointercapture']) listen(canvas, event, e => {
    if (gesture?.id === e.pointerId) cancel();
  });
  listen(canvas, 'pointerleave', () => { if (!gesture) hover(null); });
  listen(window, 'blur', cancel);
  function place() {
    cancel(); selected.settle();
    const roll = MathUtils.degToRad(selected.settings.rotate);
    const index = stickers.indexOf(selected);
    selected.flyTo(lidSurface, selected.bounds(lidSurface, (index % 3 - 1) * 1.1, index < 3 ? .55 : -.65, roll), roll);
    notify();
  }
  listen(canvas, 'keydown', e => {
    if (!visible) return;
    if (e.key === 'Escape') { cancel(); changePreview('none'); return; }
    if (e.key === 'Enter' || e.key.toLowerCase() === 's') { e.preventDefault(); place(); return; }
    if (e.key.toLowerCase() === 'r') { e.preventDefault(); cancel(); selected.home(); return; }
    const d = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1]}[e.key];
    if (!d || selected.state !== 'stuck') return;
    e.preventDefault();
    const h = selected.holder, amount = e.shiftKey ? .3 : .1;
    const p = selected.bounds(selected.surface, h.position.x + d[0] * amount, h.position.y + d[1] * amount, h.rotation.z);
    h.position.x = p.x; h.position.y = p.y;
  });
  function resetPositions() {
    cancel(); changePreview('none');
    for (const s of stickers) {
      s.settle(); sheet.add(s.holder); s.surface = sheet;
      s.holder.position.set(s.def.home.x, s.def.home.y, .025 + stickers.indexOf(s) * .003);
      s.apply(s.settings);
      if (s.settings.intro && !motion.matches) s.intro = 1.6;
    }
    notify();
  }
  function resize() {
    cancel();
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h;
    const narrow = camera.aspect < .95;
    sheet.position.set(narrow ? -2.1 : -3.15, narrow ? 1.75 : .15, .3);
    laptop.position.set(narrow ? 1.35 : 2.45, narrow ? -3.8 : -2.05, -.9);
    const t = Math.tan(MathUtils.degToRad(camera.fov / 2));
    const distance = Math.max((narrow ? 4.7 : 3.9) / t, (narrow ? 4.4 : 5.9) / (t * camera.aspect));
    camera.position.set(0, -.45 + distance * .09, distance); camera.lookAt(0, -.45, 0);
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    const hz = new Vector3(0, -.1, 0).project(camera), dpr = renderer.getPixelRatio();
    background(Math.round(w * dpr), Math.round(h * dpr), (1 - hz.y) / 2 * h * dpr);
  }
  const observer = new ResizeObserver(resize); observer.observe(canvas);
  function loop(now) {
    const dt = Math.min(.04, (now - last) / 1000); last = now;
    for (const tw of [...tweens]) {
      if (!tweens.includes(tw)) continue;
      tw.time += dt; const t = Math.min(tw.time / tw.duration, 1); tw.tick(t);
      if (t >= 1) { tweens = tweens.filter(item => item !== tw); tw.done?.(); }
    }
    for (const s of stickers) s.update(dt);
    notify(); renderer.render(scene, camera);
  }
  function syncVisibility() {
    const paused = !visible || document.hidden || disposed || contextLost;
    if (paused) { cancel(); hover(null); }
    last = performance.now(); renderer.setAnimationLoop(paused ? null : loop);
  }
  listen(document, 'visibilitychange', syncVisibility);
  listen(motion, 'change', () => { cancel(); for (const s of stickers) s.settle(); });
  listen(canvas, 'webglcontextlost', e => {
    e.preventDefault(); contextLost = true; syncVisibility(); onError?.('3D 图形上下文已中断，请重新加载场景。');
  });
  function dispose() {
    if (disposed) return; disposed = true; cancel(); tweens = [];
    renderer.setAnimationLoop(null); observer.disconnect(); events.abort();
    const geometries = new Set(), materials = new Set();
    scene.traverse(obj => {
      if (obj.geometry) geometries.add(obj.geometry);
      for (const material of Array.isArray(obj.material) ? obj.material : [obj.material]) if (material) materials.add(material);
    });
    geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose());
    textures.forEach(t => t.dispose()); environment.dispose(); renderer.dispose();
  }
  resize(); resetPositions(); syncVisibility();
  return {
    select,
    update(patch) { cancel(); selected.apply(patch); notify(); },
    preview(mode) { cancel(); selected.settle(); changePreview(mode); },
    place,
    home() { cancel(); selected.home(); notify(); },
    resetPositions,
    setVisible(value) {
      visible = Boolean(value);
      if (visible && !disposed && !contextLost) resize();
      syncVisibility();
    },
    settings: () => Object.fromEntries(stickers.map(s => [s.def.id, {...s.settings}])),
    selected: () => selected.def.id,
    dispose,
    debug: {stickers, camera, lidSurface, sheet, renderer}
  };
}
