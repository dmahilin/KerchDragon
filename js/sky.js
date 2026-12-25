// Physically based atmosphere: transmittance, multiple scattering and sky-view tables,
// sun and moon position for the Kerch Strait in late May, ambient light as spherical harmonics.
import { THREE, U, renderer, pass, rt, V3, clamp, lerp, smooth } from './core.js';
import { COMMON, SKYLOOK } from './glsl.js';

const ATMO = /* glsl */`
const float RG = 6360., RT = 6440.; // km
const vec3 BR = vec3(5.802, 13.558, 33.1) * 1e-3; const float BM = 3.996e-3, BMA = 4.4e-3; const vec3 BO = vec3(.65, 1.881, .085) * 1e-3;
uniform float uMieK;
void media(float h, out vec3 sr, out float sm, out vec3 ext){ float r = exp(-h / 8.), m = exp(-h / 1.2) * uMieK, o = max(0., 1. - abs(h - 25.) / 15.); sr = BR * r; sm = BM * m; ext = sr + BMA * m + BO * o; }
float raySphere(vec3 o, vec3 d, float R){ float b = dot(o, d), c = dot(o, o) - R * R, q = b * b - c; if (q < 0.) return -1.; q = sqrt(q); if (-b - q > 0.) return -b - q; return -b + q; }
vec3 transLut(sampler2D t, float r, float mu){ return texture(t, vec2(mu * .5 + .5, sqrt(clamp((r - RG) / (RT - RG), 0., 1.)))).rgb; }
`;
const transRT = rt(256, 64), msRT = rt(32, 32), skyRT = rt(384, 216);
skyRT.texture.wrapS = THREE.RepeatWrapping;
const K = { uMieK: { value: 1.2 } };
const pTrans = pass(COMMON + ATMO + /* glsl */`in vec2 vUv; out vec4 o;
void main(){ float mu = vUv.x * 2. - 1., r = RG + vUv.y * vUv.y * (RT - RG); vec3 p = vec3(0, r, 0), d = vec3(sqrt(1. - mu * mu), mu, 0);
  float L = raySphere(p, d, RT); vec3 tau = vec3(0); float dt = L / 48.; vec3 sr, e; float sm;
  for (int i = 0; i < 48; i++){ vec3 q = p + d * (float(i) + .5) * dt; media(length(q) - RG, sr, sm, e); tau += e * dt; }
  o = vec4(exp(-tau) * (raySphere(p, d, RG) > 0. && mu < -.02 ? 0. : 1.), 1); }`, K);
const pMs = pass(COMMON + ATMO + /* glsl */`uniform sampler2D uT; in vec2 vUv; out vec4 o;
void main(){ float mus = vUv.x * 2. - 1., r = RG + vUv.y * (RT - RG) + .01; vec3 sd = vec3(sqrt(1. - mus * mus), mus, 0), p = vec3(0, r, 0); vec3 L2 = vec3(0), f = vec3(0);
  for (int i = 0; i < 8; i++) for (int j = 0; j < 8; j++){ float th = PI * (float(i) + .5) / 8., ph = acos(1. - 2. * (float(j) + .5) / 8.); vec3 d = vec3(sin(ph) * cos(th * 2.), cos(ph), sin(ph) * sin(th * 2.));
    float g = raySphere(p, d, RG), t = g > 0. ? g : raySphere(p, d, RT), dt = t / 20.; vec3 T = vec3(1), sr, e; float sm;
    for (int k = 0; k < 20; k++){ vec3 q = p + d * (float(k) + .5) * dt; float qr = length(q); media(qr - RG, sr, sm, e); vec3 s = sr + sm, Ts = exp(-e * dt), I = (1. - Ts) / max(e, 1e-7); float cs = dot(q / qr, sd); vec3 vis = transLut(uT, qr, cs) * smoothstep(-.02, .02, cs + sqrt(max(0., 1. - RG * RG / qr / qr))); L2 += T * s * vis * I / (4. * PI); f += T * s * I; T *= Ts; }
    if (g > 0.){ vec3 q = normalize(p + d * g); L2 += T * max(dot(q, sd), 0.) * transLut(uT, RG + .01, dot(q, sd)) * .3 / PI; } }
  L2 *= 1. / 64.; f *= 1. / 64.; o = vec4(L2 / (1. - f), 1); }`, { ...K, uT: { value: transRT.texture } });
const pSky = pass(COMMON + ATMO + /* glsl */`uniform sampler2D uT, uMs; uniform float uSunE; uniform vec3 uMoonD; uniform float uMoonE; uniform vec3 uGlow; in vec2 vUv; out vec4 o;
vec3 march(vec3 dir, vec3 sd, float E){
  vec3 p = vec3(0, RG + .25, 0); float g = raySphere(p, dir, RG), t = dir.y < -.0088 && g > 0. ? g : raySphere(p, dir, RT); vec3 L = vec3(0), T = vec3(1), sr, e; float sm, c = dot(dir, sd), G = .80;
  float pr = 3. / (16. * PI) * (1. + c * c), pm = 3. / (8. * PI) * (1. - G * G) * (1. + c * c) / ((2. + G * G) * pow(1. + G * G - 2. * G * c, 1.5)), a = 0.;
  for (int i = 0; i < 40; i++){ float b = t * pow((float(i) + 1.) / 40., 1.8), dt = b - a; vec3 q = p + dir * (a + dt * .5); a = b; float r = length(q); media(r - RG, sr, sm, e); float cs = dot(q / r, sd);
    vec3 vis = transLut(uT, r, cs) * smoothstep(-.02, .02, cs + sqrt(max(0., 1. - RG * RG / r / r))), ms = texture(uMs, vec2(cs * .5 + .5, clamp((r - RG) / (RT - RG), 0., 1.))).rgb;
    vec3 S = (sr * pr + sm * pm) * vis + (sr + sm) * ms, Ts = exp(-e * dt); L += T * (S - S * Ts) / max(e, 1e-7); T *= Ts; }
  return L * E;
}
void main(){ float v = vUv.y * 2. - 1., e = sign(v) * v * v * PI * .5, az = (vUv.x - .5) * 2. * PI; vec3 d = vec3(cos(e) * cos(az), sin(e), cos(e) * sin(az));
  vec3 c = march(d, uSunTrue, uSunE) + march(d, uMoonD, uMoonE);
  c += uGlow * exp(-max(d.y, 0.) * 6.) + vec3(.0016, .0024, .0046) * uNight; // light pollution and airglow
  o = vec4(max(c, 0.), 1); }`, { ...K, uT: { value: transRT.texture }, uMs: { value: msRT.texture }, uSunE: { value: 20 }, uMoonD: { value: V3(0, 1, 0) }, uMoonE: { value: 0 }, uGlow: { value: V3() } });

export const sky = { hour: 18.9, sunE: 22, exposure: 1, moonDir: V3(), elev: 0 };

function sunDir(hour, out) { // Kerch Strait, 22 May, UTC+3
  const lat = 45.3 * Math.PI / 180, dec = 20.4 * Math.PI / 180, H = (hour - 12.51) / 24 * 2 * Math.PI;
  const y = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H);
  const e = -Math.cos(dec) * Math.sin(H), n = Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(H);
  return out.set(e, y, -n).normalize();
}
const buf = new Uint16Array(384 * 216 * 4);
let first = true;
function transmit(y) { // sun transmittance for a ground observer, integrated on the CPU
  const RG = 6360, RT = 6440, mu = clamp(y, -.05, 1), p = RG + .1; const b = p * mu, L = -b + Math.sqrt(b * b - p * p + RT * RT), n = 64, dt = L / n; let r = 0, m = 0, o = 0;
  for (let i = 0; i < n; i++) { const t = (i + .5) * dt, h = Math.max(Math.sqrt(p * p + t * t + 2 * p * t * mu) - RG, 0); r += Math.exp(-h / 8) * dt; m += Math.exp(-h / 1.2) * dt; o += Math.max(0, 1 - Math.abs(h - 25) / 15) * dt; }
  const k = K.uMieK.value; return [5.802, 13.558, 33.1].map((b, i) => Math.exp(-1e-3 * (b * r + 4.4 * k * m + [.65, 1.881, .085][i] * o)));
}
export function setTime(hour) {
  sky.hour = hour = ((hour % 24) + 24) % 24;
  const s = sunDir(hour, U.uSunTrue.value), y = s.y; sky.elev = Math.asin(y) * 180 / Math.PI;
  const moon = sky.moonDir.set(-.55, .62, .35).normalize();
  const night = 1 - smooth(-7, 1.5, sky.elev); U.uNight.value = night;
  const u = pSky.uniforms; u.uSunE.value = sky.sunE; u.uMoonD.value.copy(moon); u.uMoonE.value = night * .020; u.uGlow.value.set(.030, .019, .0085).multiplyScalar(night * .40);
  if (first) { pTrans.draw(transRT); pMs.draw(msRT); first = false; }
  pSky.draw(skyRT); U.uSky.value = skyRT.texture;
  // key light: sun, or the moon once the sun is well below the horizon
  const day = smooth(-1.2, 1.2, sky.elev);
  if (sky.elev > -1.2) { const t = transmit(Math.max(y, .022)); U.uSunCol.value.set(t[0], t[1], t[2]).multiplyScalar(sky.sunE * day); U.uSunDir.value.copy(s); if (s.y < .03) { U.uSunDir.value.y = .03; U.uSunDir.value.normalize(); } }
  else { U.uSunDir.value.copy(moon); const k = .27 * smooth(.4, 4, -sky.elev); U.uSunCol.value.set(.62, .78, 1).multiplyScalar(k); }
  ambient();
  const e = sky.elev; // hand-tuned eye adaptation
  sky.exposure = e > 12 ? lerp(.62, .50, smooth(12, 45, e)) : e > 0 ? lerp(1.02, .62, smooth(0, 12, e)) : lerp(8.8, 1.02, smooth(-5.2, .4, e));
  U.uFxK.value = .62 / Math.pow(sky.exposure, .88);
  U.uHaze.value.x = lerp(.62, 1.35, smooth(24, 2, e)) * (sky.hazeK ?? 1);
}
const f16 = h => { const e = (h & 0x7C00) >> 10, f = h & 0x3FF; return (h & 0x8000 ? -1 : 1) * (e ? Math.pow(2, e - 15) * (1 + f / 1024) : Math.pow(2, -14) * f / 1024); };
function ambient() { // project the sky table on SH, already convolved with the cosine lobe
  renderer.readRenderTargetPixels(skyRT, 0, 0, 384, 216, buf);
  const c = Array.from({ length: 9 }, () => [0, 0, 0]); let ground = [0, 0, 0];
  for (let j = 4; j < 216; j += 8) for (let i = 4; i < 384; i += 16) {
    const v = (j + .5) / 216 * 2 - 1, e = Math.sign(v) * v * v * Math.PI / 2, az = ((i + .5) / 384 - .5) * 2 * Math.PI, dw = Math.cos(e) * Math.abs(v) * Math.PI * (16 / 216) / 2 * 2 * Math.PI * (16 / 384);
    const x = Math.cos(e) * Math.cos(az), y = Math.sin(e), z = Math.cos(e) * Math.sin(az), k = (j * 384 + i) * 4;
    let L = [f16(buf[k]), f16(buf[k + 1]), f16(buf[k + 2])];
    if (y > 0) for (let q = 0; q < 3; q++) ground[q] += L[q] * y * dw; else { const s = U.uSunCol.value, S = [s.x, s.y, s.z], sy = Math.max(U.uSunDir.value.y, 0); L = L.map((_, q) => (ground0[q] + S[q] * sy) * [.13, .125, .10][q] / Math.PI); }
    const Y = [.282095, .488603 * y, .488603 * z, .488603 * x, 1.092548 * x * y, 1.092548 * y * z, .315392 * (3 * z * z - 1), 1.092548 * x * z, .546274 * (x * x - y * y)];
    for (let b = 0; b < 9; b++) for (let q = 0; q < 3; q++) c[b][q] += L[q] * Y[b] * dw;
  }
  ground0 = ground;
  const A = [Math.PI, 2.094395, 2.094395, 2.094395, .785398, .785398, .785398, .785398, .785398], Yk = [.282095, .488603, .488603, .488603, 1.092548, 1.092548, .315392, 1.092548, .546274];
  for (let b = 0; b < 9; b++) U.uSH.value[b].set(...c[b].map(v => v * A[b] * Yk[b]));
}
let ground0 = [0, 0, 0];

// background: sky, sun disc, moon, stars
export const SKYBG = /* glsl */`
uniform vec3 uMoonD;
vec3 background(vec3 d){
  vec3 c = skyCol(d); float s = dot(d, uSunTrue);
  c += uSunCol * smoothstep(.99995, .99998, s) * 700. * smoothstep(-.012, .004, d.y) * (1. - uNight);
  if (uNight > .02 && d.y > -.02) {
    float ext = smoothstep(-.02, .30, d.y);
    float a = .55; vec3 q = vec3(d.x, d.y * cos(a) - d.z * sin(a), d.y * sin(a) + d.z * cos(a)); vec3 st = vec3(0);
    for (int l = 0; l < 2; l++) { float S = l == 0 ? 90. : 210.; vec3 aq = abs(q); vec2 f = aq.x > aq.y && aq.x > aq.z ? q.yz / aq.x + 3. : aq.y > aq.z ? q.xz / aq.y + 7. : q.xy / aq.z + 13.; vec2 g = f * S, id = floor(g); vec3 h = hash32(id + float(l) * 71.); if (h.z > (l == 0 ? .86 : .90)) { float r = length(fract(g) - .2 - h.xy * .6), m = pow(hash2(id + 9.), 6.) * 3. + .16; st += mix(vec3(1., .82, .62), vec3(.66, .8, 1.), h.x) * m * smoothstep(.10 + m * .02, 0., r) * (.75 + .25 * sin(uTime * (3. + h.y * 5.) + h.x * 60.)); } }
    float mw = exp(-pow(dot(q, normalize(vec3(.35, .55, .76))) * 4.2, 2.)); float n = texture(uNoise, q.xy * .7 + q.z * .3).r; st += vec3(.55, .62, .8) * mw * smoothstep(.3, .85, n) * .055;
    c += st * uNight * ext * .055;
    float m = dot(d, uMoonD); if (m > .9998) { vec3 mx = normalize(cross(uMoonD, vec3(0, 1, 0))), my = cross(mx, uMoonD); vec2 p = vec2(dot(d, mx), dot(d, my)) / .0132; float r = length(p); float t = texture(uNoise, p * .11 + .3).r; c += vec3(1., .96, .88) * smoothstep(1., .94, r) * (.45 + .6 * t) * uNight * .42; }
    c += vec3(.5, .62, .85) * uNight * .006 * pow(max(m, 0.), 380.);
  }
  return c;
}`;
export const skyBgUniforms = { uMoonD: { value: sky.moonDir } };
