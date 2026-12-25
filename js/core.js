// Renderer, shared uniforms, fullscreen pass helper, asset loading and small maths utilities.
import * as THREE from '../vendor/three.module.js';
export { THREE };

export const WORLD_W = 51200, WORLD_H = 40960;
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const wrapPi = a => { a = (a + Math.PI) % (2 * Math.PI); return a < 0 ? a + Math.PI : a - Math.PI; };
export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export const Q = { // quality settings, changed from the menu
  scale: 1, clouds: 2, trees: 2, shadows: 2, msaa: 4,
};

export const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', reversedDepthBuffer: true, stencil: false, alpha: false });
renderer.autoClear = false;
renderer.info.autoReset = false;
renderer.sortObjects = true;
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
export const REV = renderer.capabilities.reversedDepthBuffer === true;
export const NEAR = REV ? 0.12 : 0.5, FAR = 110000;
export const camera = new THREE.PerspectiveCamera(70, 16 / 9, NEAR, FAR);
camera._reversedDepth = REV;
camera.rotation.order = 'YXZ';
export const scene = new THREE.Scene();       // opaque world
scene.matrixWorldAutoUpdate = true;
export const fxScene = new THREE.Scene();     // transparent effects, drawn after water and clouds

// distance along view axis = B / (depth + A)
export const depthK = REV ? new THREE.Vector2(NEAR / (FAR - NEAR), FAR * NEAR / (FAR - NEAR)) : new THREE.Vector2(-FAR / (FAR - NEAR), -FAR * NEAR / (FAR - NEAR));

const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true;
export const whiteTex = white;

// Uniform objects shared by reference between every material.
export const U = {
  uTime: { value: 0 }, uCam: { value: V3() }, uSunDir: { value: V3(0, 1, 0) }, uSunCol: { value: V3(1, 1, 1) },
  uSH: { value: Array.from({ length: 9 }, () => V3()) }, uSky: { value: white }, uEnv: { value: white }, uHaze: { value: new THREE.Vector4(1, 900, 0, 0) },
  uNight: { value: 0 }, uShadow: { value: null }, uShadowMat: { value: Array.from({ length: 4 }, () => new THREE.Matrix4()) }, uShadowTexel: { value: new THREE.Vector4(.03, .3, 1.4, 6) },
  uHeight: { value: null }, uCoast: { value: null }, uMask: { value: null }, uAlbedo: { value: null }, uNoise: { value: null },
  uCloudP: { value: new THREE.Vector4(.45, 1, 0, 0) }, uCloudOff: { value: new THREE.Vector2() }, uDepthK: { value: depthK }, uRes: { value: new THREE.Vector2(1, 1) },
  uDepthTex: { value: null }, uSceneTex: { value: null }, uFire: { value: new THREE.Vector4(0, -999, 0, 0) }, uDragon: { value: new THREE.Vector4(0, -999, 0, 0) }, uSunTrue: { value: V3(0, 1, 0) }, uMist: { value: 0 }, uFxK: { value: 1 }, uFlash: { value: 0 },
  uDet: { value: white }, uCol: { value: white }, uDetR: { value: new THREE.Vector2(0, 0) }, uSee: { value: 0 }, uBlast: { value: new THREE.Vector4(0, -999, 0, 0) }, uOrg: { value: new THREE.Vector2() },
};

const DEF = { REVERSED: REV ? 1 : 0 };
export function mat(o) {
  const { uniforms = {}, defines = {}, ...rest } = o;
  if (rest.blending === THREE.AdditiveBlending) Object.assign(rest, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }); // additive colour, alpha ignored
  return new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { ...U, ...uniforms }, defines: { ...DEF, ...defines }, ...rest });
}

// ------------------------------------------------------------------ fullscreen passes
const fsGeo = new THREE.BufferGeometry();
fsGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
fsCam._reversedDepth = REV;
const fsMesh = new THREE.Mesh(fsGeo); fsMesh.frustumCulled = false;
const fsScene = new THREE.Scene(); fsScene.add(fsMesh);
export const FS_VERT = `out vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, ${REV ? '1.' : '-1.'}, 1.); }`;
export function pass(fragmentShader, uniforms = {}, opt = {}) {
  const m = mat({ vertexShader: FS_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...opt });
  m.draw = (target, clear = false) => {
    fsMesh.material = m; renderer.setRenderTarget(target);
    if (clear) renderer.clear();
    renderer.render(fsScene, fsCam);
  };
  return m;
}
export const HF = THREE.HalfFloatType;
export function rt(w, h, o = {}) {
  return new THREE.WebGLRenderTarget(w, h, { type: HF, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false, ...o });
}

// ------------------------------------------------------------------ loading
let loaded = 0; const total = { v: 1 };
export const progress = { cb: null, set(t) { total.v = t; }, add(n = 1, label) { loaded += n; this.cb && this.cb(Math.min(loaded / total.v, 1), label); } };
export async function bin(url) { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.arrayBuffer(); }
export const gz = async url => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); };
export async function json(url) { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); }
export const nextFrame = () => new Promise(r => setTimeout(r, 0));

// ------------------------------------------------------------------ merged geometry builder for architecture
// kind: 0 stone, 1 lead dome, 2 gold, 3 windowed wall, 4 steel, 5 dark roof tile, 6 glass, 7 emissive, 8 white paint, 9 plain
export class Build {
  constructor() { this.p = []; this.n = []; this.c = []; this.k = []; this.i = []; this.m = new THREE.Matrix4(); this.stack = []; this.col = [1, 1, 1]; this.kind = 0; this.v = V3(); this.w = V3(); this.nm = new THREE.Matrix3(); }
  push(x = 0, y = 0, z = 0, ry = 0, s = 1) { this.stack.push(this.m.clone()); this.m.multiply(new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), ry), typeof s === 'number' ? V3(s, s, s) : V3(...s))); this.nm.getNormalMatrix(this.m); return this; }
  pushM(m) { this.stack.push(this.m.clone()); this.m.multiply(m); this.nm.getNormalMatrix(this.m); return this; }
  pop() { this.m = this.stack.pop(); this.nm.getNormalMatrix(this.m); return this; }
  set(kind, r, g, b) { this.kind = kind; this.col = [r, g, b]; return this; }
  vert(x, y, z, nx, ny, nz) {
    const v = this.v.set(x, y, z).applyMatrix4(this.m), w = this.w.set(nx, ny, nz).applyMatrix3(this.nm).normalize(); if (!(w.lengthSq() > .5)) w.set(0, 1, 0);
    this.p.push(v.x, v.y, v.z); this.n.push(w.x, w.y, w.z); this.c.push(...this.col); this.k.push(this.kind); return this.p.length / 3 - 1;
  }
  quad(a, b, c, d) { // counter-clockwise corners; the normal comes from the diagonals, so two corners may coincide
    const e1 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], e2 = [d[0] - b[0], d[1] - b[1], d[2] - b[2]]; if (Math.hypot(...e1) < 1e-6 || Math.hypot(...e2) < 1e-6) return this;
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const i = this.vert(...a, ...n); this.vert(...b, ...n); this.vert(...c, ...n); this.vert(...d, ...n); this.i.push(i, i + 1, i + 2, i, i + 2, i + 3); return this;
  }
  tri(a, b, c) {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const i = this.vert(...a, ...n); this.vert(...b, ...n); this.vert(...c, ...n); this.i.push(i, i + 1, i + 2); return this;
  }
  box(x, y, z, w, h, d) { // x,z centre, y bottom
    const a = x - w / 2, b = x + w / 2, c = z - d / 2, e = z + d / 2, t = y + h;
    this.quad([a, y, e], [b, y, e], [b, t, e], [a, t, e]); this.quad([b, y, c], [a, y, c], [a, t, c], [b, t, c]);
    this.quad([b, y, e], [b, y, c], [b, t, c], [b, t, e]); this.quad([a, y, c], [a, y, e], [a, t, e], [a, t, c]);
    this.quad([a, t, e], [b, t, e], [b, t, c], [a, t, c]); this.quad([a, y, c], [b, y, c], [b, y, e], [a, y, e]); return this;
  }
  // profile: [[radius, y], ...] revolved; arc limits allow half domes
  lathe(x, z, prof, seg = 20, a0 = 0, a1 = Math.PI * 2, flat = false) {
    for (let j = 0; j < prof.length - 1; j++) {
      const [r0, y0] = prof[j], [r1, y1] = prof[j + 1], l = Math.hypot(r1 - r0, y1 - y0) || 1, nr = (y1 - y0) / l, ny = -(r1 - r0) / l;
      let n0r = nr, n0y = ny, n1r = nr, n1y = ny;
      if (!flat) {
        const mix = (k) => { let sr = nr, sy = ny; const q = k === 0 ? prof[j - 1] : prof[j + 2], p0 = k === 0 ? prof[j] : prof[j + 1]; if (q) { const dr = k === 0 ? p0[0] - q[0] : q[0] - p0[0], dy = k === 0 ? p0[1] - q[1] : q[1] - p0[1], m = Math.hypot(dr, dy) || 1; const or = dy / m, oy = -dr / m; if (or * nr + oy * ny > .72) { sr += or; sy += oy; } } return [sr, sy]; };
        [n0r, n0y] = mix(0); [n1r, n1y] = mix(1);
      }
      const base = this.p.length / 3;
      for (let i = 0; i <= seg; i++) {
        const a = a0 + (a1 - a0) * i / seg, c = Math.cos(a), s = Math.sin(a);
        this.vert(x + c * r0, y0, z + s * r0, c * n0r, n0y, s * n0r); this.vert(x + c * r1, y1, z + s * r1, c * n1r, n1y, s * n1r);
      }
      for (let i = 0; i < seg; i++) { const q = base + i * 2; if (r0 > 1e-4) this.i.push(q, q + 1, q + 2); if (r1 > 1e-4) this.i.push(q + 1, q + 3, q + 2); }
    }
    return this;
  }
  cyl(x, y, z, r0, r1, h, seg = 12, cap = true) { return this.lathe(x, z, cap ? [[r0, y], [r1, y + h], [0, y + h]] : [[r0, y], [r1, y + h]], seg); }
  beam(a, b, w, h) { // box between two points
    const A = V3(...a), B = V3(...b), d = B.clone().sub(A), L = d.length(); if (L < 1e-4) return this;
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(B, A, Math.abs(d.y / L) > .99 ? V3(0, 0, 1) : V3(0, 1, 0)));
    this.pushM(new THREE.Matrix4().compose(A.add(B).multiplyScalar(.5), q, V3(1, 1, 1))); this.box(0, -h / 2, 0, w, h, L); return this.pop();
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('kind', new THREE.Float32BufferAttribute(this.k, 1));
    g.setIndex(this.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1)); g.computeBoundingSphere(); return g;
  }
}
