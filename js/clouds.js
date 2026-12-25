// Volumetric cloud layer: 3D noise built on the GPU, half-resolution raymarch with temporal accumulation,
// plus a small panoramic map (sky + clouds) used for reflections.
import { THREE, U, renderer, pass, rt, V3, Q, HF, REV } from './core.js';
import { COMMON, SKYLOOK, CLOUDSHADE, LIGHT } from './glsl.js';
import { SKYBG, skyBgUniforms } from './sky.js';

const NOISE = /* glsl */`precision highp float; in vec2 vUv; out vec4 o; uniform float uZ;
vec3 h3(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float worley(vec3 p, float P){ p *= P; vec3 i = floor(p), f = fract(p); float d = 1e9; for (int z = -1; z < 2; z++) for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++){ vec3 g = vec3(x, y, z), q = g + h3(mod(i + g, P) + P * 1.7) - f; d = min(d, dot(q, q)); } return 1. - min(sqrt(d), 1.); }
float perlin(vec3 p, float P){ p *= P; vec3 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.); 
  #define GG(a) dot(h3(mod(i + a, P) + P * 5.3) * 2. - 1., f - a)
  return mix(mix(mix(GG(vec3(0, 0, 0)), GG(vec3(1, 0, 0)), u.x), mix(GG(vec3(0, 1, 0)), GG(vec3(1, 1, 0)), u.x), u.y), mix(mix(GG(vec3(0, 0, 1)), GG(vec3(1, 0, 1)), u.x), mix(GG(vec3(0, 1, 1)), GG(vec3(1, 1, 1)), u.x), u.y), u.z); }
float rm(float v, float a, float b, float c, float d){ return c + (v - a) / (b - a) * (d - c); }`;
function vol(n, src) {
  const t = new THREE.WebGL3DRenderTarget(n, n, n, { depthBuffer: false }); const x = t.texture; x.format = THREE.RGBAFormat; x.type = THREE.UnsignedByteType; x.minFilter = x.magFilter = THREE.LinearFilter; x.wrapS = x.wrapT = x.wrapR = THREE.RepeatWrapping; x.generateMipmaps = false;
  return { t, p: pass(NOISE + src, { uZ: { value: 0 } }), n, z: 0 };
}
const base = vol(96, `void main(){ vec3 p = vec3(vUv, uZ); float pf = 0., a = .5, P = 4.; for (int i = 0; i < 5; i++){ pf += a * perlin(p, P); P *= 2.; a *= .5; } pf = clamp(pf * 1.1 + .5, 0., 1.); float w1 = worley(p, 4.) * .625 + worley(p, 8.) * .25 + worley(p, 16.) * .125, w2 = worley(p, 8.) * .625 + worley(p, 16.) * .25 + worley(p, 32.) * .125; o = vec4(clamp(rm(pf, w1 - 1., 1., 0., 1.), 0., 1.), w1, w2, 1.); }`);
const detail = vol(40, `void main(){ vec3 p = vec3(vUv, uZ); float a = worley(p, 3.), b = worley(p, 6.), c = worley(p, 12.); o = vec4(a * .6 + b * .28 + c * .12, a, b, 1.); }`);
export function bakeCloudNoise() { for (const v of [base, detail]) for (let z = 0; z < v.n; z++) { v.p.uniforms.uZ.value = (z + .5) / v.n; drawLayer(v, z); } }
function drawLayer(v, z) { const s = renderer.setRenderTarget.bind(renderer); const orig = renderer.setRenderTarget; renderer.setRenderTarget = t => s(t, z); v.p.draw(v.t); renderer.setRenderTarget = orig; }

const CB = 950, CT = 2350;
const MARCH = /* glsl */`
uniform sampler3D uBase, uDetail;
const float CB = ${CB}., CT = ${CT}.;
float dens(vec3 p, bool hi){
  float h = (p.y - CB) / (CT - CB); if (h < 0. || h > 1.) return 0.; float cov = cloudCover(p.xz); if (cov < .01) return 0.;
  float top = mix(.22, 1., cov * cov), g = smoothstep(0., .07, h) * smoothstep(top, top * .35, h); if (g <= 0.) return 0.;
  vec3 q = p; q.xz += uCloudOff * 1.15 + (p.y - CB) * vec2(.45, .2);
  vec4 b = texture(uBase, q / vec3(3300., 2300., 3300.)); float s = b.r * .62 + b.g * .30 + b.b * .16; float th = 1. - mix(.30, .72, cov); float d = (s * g - th) / (1. - th); if (d <= 0.) return 0.; d *= 2.6;
  if (hi) { float e = texture(uDetail, (q + vec3(0, uTime * 2., 0)) / 430.).r; e = mix(e, 1. - e, clamp(h * 4., 0., 1.)); d -= (1. - e) * .55 * (1. - clamp(d * .8, 0., 1.)); }
  return clamp(d, 0., 1.);
}
float hg(float c, float g){ return (1. - g * g) / (12.566 * pow(1. + g * g - 2. * g * c, 1.5)); }
vec4 clouds(vec3 ro, vec3 rd, int N, bool hi, float jit, out float mean){
  mean = 40000.; float t0, t1; if (abs(rd.y) < 1e-4) rd.y = 1e-4; float a = (CB - ro.y) / rd.y, b = (CT - ro.y) / rd.y; t0 = max(min(a, b), 0.); t1 = max(a, b); if (t1 <= 0. || t0 > 38000.) return vec4(0, 0, 0, 1); t1 = min(t1, t0 + mix(5200., 15000., smoothstep(.3, .0, abs(rd.y)))); 
  float n = float(N), dt = (t1 - t0) / n * 1.55, k0 = 0., T = 1., ws = 0., wt = 0.; vec3 L = vec3(0); float c = dot(rd, uSunDir), ph = mix(hg(c, -.18), hg(c, .72), .55) + hg(c, .93) * .06; vec3 up = irr(vec3(0, 1, 0)) / PI, dn = irr(vec3(0, -1, 0)) / PI * 1.3; float t = t0 + dt * jit; const float SIG = .021;
  for (int i = 0; i < N; i++){ vec3 p = ro + rd * t; float d = dens(p, hi), st = d > .002 || k0 > 0. ? dt * .36 : dt; if (t > t1) break; if (d > .002) { if (k0 <= 0. && hi) { k0 = 4.; t -= dt * .62; continue; } k0 = 4.; } else k0 -= 1.;
    if (d > .002) { float od = 0.; float ls = 60.; vec3 lp = p; int LN = hi ? 5 : 2; for (int k = 0; k < LN; k++){ lp += uSunDir * ls; od += dens(lp, false) * ls; ls *= hi ? 1.75 : 4.; }
      float h = clamp((p.y - CB) / (CT - CB), 0., 1.); od *= SIG * (hi ? 1. : .38); float be = exp(-od) * ph + exp(-od * .28) * .055 + exp(-od * .08) * .018; float pw = 1. - .55 * exp(-d * 9.);
      vec3 S = uSunCol * be * pw * 1.75 + mix(mix(dn, up, .55), up, smoothstep(0., .8, h)) * mix(.62, 1.15, h) * .80 + vec3(.010, .0065, .0035) * uNight * (1. - h) + uFlash * vec3(.6, .7, 1.) * .3; float e = d * SIG, Ts = exp(-e * st); L += T * S * (1. - Ts); ws += T * (1. - Ts) * t; wt += T * (1. - Ts); T *= Ts; if (T < .012) { T = 0.; break; } }
    t += st; }
  if (wt > 0.) mean = ws / wt; return vec4(L, T);
}`;
const cu = { uBase: { value: base.t.texture }, uDetail: { value: detail.t.texture } };
export const cloudU = { uPrevPV: { value: new THREE.Matrix4() }, uIPV: { value: new THREE.Matrix4() }, uFrame: { value: 0 }, uHist: { value: null }, uCur: { value: null }, uCurD: { value: null }, uReset: { value: 1 }, uCRes: { value: new THREE.Vector2() } };
const RAY = /* glsl */`uniform mat4 uIPV; vec3 ray(vec2 uv){ vec4 a = uIPV * vec4(uv * 2. - 1., ${REV ? '.5' : '0.'}, 1.); return normalize(a.xyz / a.w); }`;
let cur, hist = [], hi = 0;
const mk = n => pass(COMMON + SKYLOOK + CLOUDSHADE + LIGHT + RAY + MARCH + /* glsl */`uniform float uFrame; in vec2 vUv; layout(location = 0) out vec4 o; layout(location = 1) out vec4 o1;
void main(){ vec3 d = ray(vUv); float ig = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(uFrame, 32.), vec2(.06711056, .00583715)))), m; vec4 c = clouds(uCam, d, ${n}, true, ig, m); 
  vec3 T = exp(-hazeTau(d * m, m) * .8); c.rgb = c.rgb * T + hazeCol(d) * (1. - T) * (1. - c.a); o = c; o1 = vec4(m, 0, 0, 1); }`, { ...cu, ...cloudU });
const march = { 1: mk(30), 2: mk(52), 3: mk(84) };
const taa = pass(COMMON + RAY + /* glsl */`uniform sampler2D uCur, uCurD, uHist; uniform mat4 uPrevPV; uniform float uReset; uniform vec2 uCRes; in vec2 vUv; out vec4 o;
void main(){ vec2 px = 1. / uCRes; vec4 c = texture(uCur, vUv), a = c, b = c, s = c; for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { if (x == 0 && y == 0) continue; vec4 q = texture(uCur, vUv + vec2(x, y) * px); a = min(a, q); b = max(b, q); s += q; }
  float m = texture(uCurD, vUv).r; vec4 q = uPrevPV * vec4(uCam + ray(vUv) * m, 1.); vec2 u = q.xy / q.w * .5 + .5; if (uReset > .5 || q.w < 0. || u.x < 0. || u.y < 0. || u.x > 1. || u.y > 1.) { o = s / 9.; return; }
  vec4 h = texture(uHist, u), e = (b - a) * .35; h = clamp(h, a - e, b + e); o = mix(h, s * .5 / 9. + c * .5, .085); }`, { ...cloudU });
const env = rt(256, 128, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); env.texture.wrapS = THREE.RepeatWrapping;
const envPass = pass(COMMON + SKYLOOK + CLOUDSHADE + LIGHT + MARCH + /* glsl */`in vec2 vUv; out vec4 o; void main(){ float e = vUv.y * vUv.y * PI * .5, a = (vUv.x - .5) * 2. * PI; vec3 d = vec3(cos(e) * cos(a), sin(e), cos(e) * sin(a)), c = skyCol(d); c += uSunCol * .55 * smoothstep(.985, .9995, dot(d, uSunTrue)) * (1. - uNight); if (uCloudP.y > .5 && d.y > .015) { float m; vec4 q = clouds(vec3(uCam.x, min(uCam.y, 800.), uCam.z), d, 11, false, .5, m); vec3 T = exp(-hazeTau(d * m, m) * .8); q.rgb = q.rgb * T + hazeCol(d) * (1. - T) * (1. - q.a); c = c * q.a + q.rgb; } o = vec4(c, 1.); }`, cu);
export function resizeClouds(w, h) {
  const cw = Math.ceil(w / 2), ch = Math.ceil(h / 2); cur?.dispose(); hist.forEach(t => t.dispose());
  cur = new THREE.WebGLRenderTarget(cw, ch, { count: 2, type: HF, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); hist = [rt(cw, ch), rt(cw, ch)]; cloudU.uCRes.value.set(cw, ch); cloudU.uReset.value = 1;
}
export function drawEnv() { U.uEnv.value = null; envPass.draw(env); U.uEnv.value = env.texture; }
export function drawClouds() { // returns premultiplied radiance with transmittance in alpha
  if (!Q.clouds || U.uCloudP.value.y < .5) return null;
  cloudU.uFrame.value++; march[Q.clouds].draw(cur); cloudU.uCur.value = cur.textures[0]; cloudU.uCurD.value = cur.textures[1]; cloudU.uHist.value = hist[hi].texture; hi ^= 1; taa.draw(hist[hi]); cloudU.uReset.value = 0; return hist[hi].texture;
}
