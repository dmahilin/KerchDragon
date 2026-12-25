// The mount: skinned procedural dragon with saddle, rider, reins and cloak. All motion is computed, no clips.
import { THREE, U, scene, mat, bin, json, progress, V3, clamp, lerp, smooth, damp, REV } from './core.js';
import { ALL, COMMON } from './glsl.js';

export const dragon = { root: new THREE.Group(), bones: [], world: [], idx: {}, eye: V3(0, 2.20, -.40), firstPerson: true, skin: 0 };
export const SKINS = [
  { name: 'Crimson', back: [.050, .010, .010], side: [.235, .026, .018], belly: [.42, .215, .095], wing: [.40, .085, .030], horn: [.10, .075, .055], eye: [1, .62, .08] },
  { name: 'Obsidian', back: [.008, .009, .011], side: [.030, .032, .038], belly: [.12, .055, .04], wing: [.24, .040, .026], horn: [.045, .040, .038], eye: [1, .22, .05] },
  { name: 'Azov', back: [.006, .035, .060], side: [.012, .135, .185], belly: [.50, .44, .32], wing: [.05, .30, .34], horn: [.20, .165, .11], eye: [1, .80, .20] },
  { name: 'Ivory', back: [.30, .27, .235], side: [.56, .51, .44], belly: [.66, .58, .46], wing: [.62, .40, .27], horn: [.13, .10, .075], eye: [.25, .75, 1] },
];
const MAXB = 56, uB = { value: Array.from({ length: MAXB }, () => new THREE.Matrix4()) };
const su = { uB, uBillow: { value: new THREE.Vector4(0, 0, 0, 0) }, uFP: { value: 1 }, uBack: { value: V3() }, uSide: { value: V3() }, uBelly: { value: V3() }, uWing: { value: V3() }, uHorn: { value: V3() }, uGlowT: { value: 0 }, uWet: { value: 0 } };
export function setSkin(i) { dragon.skin = i; const s = SKINS[i]; su.uBack.value.set(...s.back); su.uSide.value.set(...s.side); su.uBelly.value.set(...s.belly); su.uWing.value.set(...s.wing); su.uHorn.value.set(...s.horn); if (dragon.eyeMat) dragon.eyeMat.uniforms.uIris.value.set(...s.eye); }
setSkin(0);

const SKIN_V = /* glsl */`
in vec4 skinIndex, skinWeight, aux; uniform mat4 uB[${MAXB}]; uniform vec4 uBillow;
void skin(out vec3 p, out vec3 n){ mat4 m = uB[int(skinIndex.x)] * skinWeight.x + uB[int(skinIndex.y)] * skinWeight.y + uB[int(skinIndex.z)] * skinWeight.z + uB[int(skinIndex.w)] * skinWeight.w;
  vec3 q = position, k = normal; if (aux.x > .1875 - .001 && aux.x < .1883 + .001) { float s = aux.z; float b = position.x > 0. ? uBillow.x : uBillow.y; q += k * s * (b + uBillow.z * .035 * sin(uTime * 23. + uv.y * 11. + uv.x * 5.) + uBillow.z * .02 * sin(uTime * 41. + uv.x * 17.)); }
  p = (m * vec4(q, 1.)).xyz; n = mat3(m) * k; }`;
const DV = COMMON + SKIN_V + /* glsl */`out vec3 vW, vN, vL; out vec2 vU; out vec4 vA; void main(){ vec3 p, n; skin(p, n); vec4 w = modelMatrix * vec4(p, 1.); vW = w.xyz; vN = mat3(modelMatrix) * n; vL = position; vU = uv; vA = aux; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`;
const DF = ALL + /* glsl */`
in vec3 vW, vN, vL; in vec2 vU; in vec4 vA; out vec4 o; uniform vec3 uBack, uSide, uBelly, uWing, uHorn; uniform float uFP, uGlowT, uWet;
// shingled shield scales, tips toward the tail; returns height, xy = id
vec3 shingle(vec2 p){ vec3 r = vec3(0); float f = floor(p.y);
  for (int j = 1; j >= 0; j--) { float row = f - float(j), sx = p.x + .5 * mod(row, 2.), cx = floor(sx); float x = fract(sx) - .5, y = p.y - row, k = clamp(1. - y / 1.72, 0., 1.), w = .60 * pow(k, .52); if (abs(x) < w || j == 0) { float e = x / max(w, .02); float d = min(1., (w - abs(x)) * 5.) * min(1., (1.72 - y) * 3.2); r = vec3(.30 * (1. - e * e) + .46 * y / 1.72 + .10 * exp(-x * x * 240.) * k + .22 * d, cx + row * .37, d); break; } }
  return r; }
vec3 perturb(vec3 N, vec3 P, vec2 uv, vec2 g, float s){ vec3 dx = dFdx(P), dy = dFdy(P); vec2 ux = dFdx(uv), uy = dFdy(uv); vec3 px = cross(dy, N), py = cross(N, dx); vec3 T = px * ux.x + py * uy.x, B = px * ux.y + py * uy.y; float m = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-16)); return normalize(N - (T * g.x + B * g.y) * m * s); }
void main(){
  float M = floor(vA.x * 255. / 16. + .5), ao = vA.y; vec3 N = normalize(vN), V = uCam - vW; float d = length(V); V /= d; vec3 c, em = vec3(0), f0 = vec3(.045), tr = vec3(0); float r = .5; bool front = gl_FrontFacing;
  if (uFP > .5 && (M > 10.5 || (M > 9.5 && vL.y > 1.90))) discard;
  if (M < .5) {
    float bel = vA.z, bord = vA.w, up = cos((vU.x) * 6.2831853); float n = texture(uNoise, vL.zy * .16 + vL.x * .09).r, nf = texture(uNoise, vL.zy * 1.3 + vL.x).b;
    vec2 q = vec2(vU.x * 30., -vU.y * 30. * .92); vec3 s = shingle(q); float e = .06; vec2 g = vec2(shingle(q + vec2(e, 0)).x - s.x, shingle(q + vec2(0, e)).x - s.x) / e; float w = max(fwidth(q.x), fwidth(q.y)); float lod = smoothstep(1.1, .30, w) * (1. - bord) ;
    // belly plates: wide transverse bands
    float pb = -vU.y * 9.; float py = fract(pb); vec2 gb = vec2(0., smoothstep(.0, .12, py) * smoothstep(1., .84, py) * .25 - smoothstep(.84, 1., py) * 1.8); g = mix(g, gb, bel); float id = hash1(floor(s.y * 7.31) + 3.);
    N = perturb(N, vW, vU, g * vec2(1., -1.), .34 * lod); N = normalize(N + (nf - .5) * .14 * vec3(1, .3, 1));
    float dark = smoothstep(.15, .95, up + (n - .5) * .9); c = mix(uSide, uBack, dark); c = mix(c, uBelly, bel * .92); c *= mix(1., .62 + .76 * id, lod * (1. - bel)); c *= mix(1., .38 + .72 * clamp(s.x * 1.15, 0., 1.), lod * (1. - bel) * .9); c *= mix(1., .55 + .45 * smoothstep(0., .14, py) * smoothstep(1., .9, py), bel);
    c = mix(c, uWing * .55, smoothstep(.62, .85, n) * .35 * (1. - bel)); r = mix(.36, .60, 1. - s.z * lod) + (nf - .5) * .25; r = mix(r, .25, uWet * .6); f0 = mix(vec3(.05), c * .9 + .03, .35);
    float hd = smoothstep(-5.0, -5.6, vL.z); c = mix(c, c * .72, hd * smoothstep(.6, 1., up)); 
    em += vec3(1., .30, .05) * uGlowT * exp(-pow((vL.z + 4.4) / 1.1, 2.)) * smoothstep(-.1, -.85, up) * .8 * (1. - s.z * .75);
  } else if (M < 1.5) { float t = vU.y; c = mix(uHorn, uHorn * .35, smoothstep(.0, .55, t)); c = mix(c, uHorn * 2.6 + .04, smoothstep(.70, 1., t)); float st = texture(uNoise, vec2(vU.x * 2.2, t * .6)).b; c *= .6 + .8 * st; r = .34 + .2 * st; f0 = vec3(.05);
  } else if (M < 2.5) { c = mix(vec3(.62, .54, .40), vec3(.34, .24, .14), smoothstep(.6, 0., vU.y)); r = .25;
  } else if (M < 3.5) { // wing membrane
    if (!front) N = -N; vec2 u = vec2(fract(vU.x), vU.y); float n = texture(uNoise, vec2(u.x * .8 + floor(vU.x) * .31, u.y * 1.1)).r, nb = texture(uNoise, vL.xz * .55).b; float x = u.x + (n - .5) * .16 * u.y;
    float v = 0.; v += smoothstep(.022, .0, abs(fract(x * 3. + .5) - .5) * .33) * smoothstep(.02, .25, u.y); float yb = u.y * 7. + abs(fract(x * 3.) - .5) * 2.6 + (nb - .5) * .7; v += .55 * smoothstep(.10, .0, abs(fract(yb) - .5)) * smoothstep(.05, .2, u.y); float vf = texture(uNoise, vL.xz * .9).a; v += .35 * smoothstep(.45, .75, 1. - vf);
    c = uWing * (.34 + .66 * nb) * (1. - .55 * clamp(v, 0., 1.)); float edge = smoothstep(.10, .0, min(u.x, 1. - u.x)) + smoothstep(.90, 1., u.y) * .6; c = mix(c, uSide * .6, clamp(edge, 0., 1.) * .6); r = .72 + .2 * nb; f0 = vec3(.022); N = normalize(N + vec3(nb - .5, 0., vf - .5) * .22);
    tr = pow(uWing * 1.9, vec3(.75)) * (1. - .72 * clamp(v, 0., 1.)) * (.55 + .5 * nb) * (1. - clamp(edge, 0., 1.) * .55);
  } else {
    vec3 a = abs(N); vec2 q = a.y > .6 ? vL.xz : a.x > .6 ? vL.zy : vL.xy; float n = texture(uNoise, q * 3.1).b, n2 = texture(uNoise, q * .9).r, cl = texture(uNoise, q * 9.).a;
    if (M < 4.5) { c = mix(vec3(.085, .038, .017), vec3(.19, .092, .040), n * .6 + n2 * .4); c *= .7 + .4 * cl; r = .48 + .2 * n; N = normalize(N + (n - .5) * .22); }
    else if (M < 5.5) { f0 = mix(vec3(.62, .40, .17), vec3(.30, .17, .07), smoothstep(.4, .7, n2)); c = f0 * .12; r = .30 + .3 * n; float en = texture(uNoise, vec2(atan(vL.x, vL.y) * 1.6, vL.z * 2.)).a; N = normalize(N + (en - .5) * .30); f0 *= .55 + .6 * smoothstep(.2, .5, en); }
    else if (M < 6.5) { float w = sin((vU.x * 2. + vU.y * 9.) * 6.283); c = mix(vec3(.05, .028, .016), vec3(.13, .075, .04), .5 + .5 * w) * (.7 + .5 * n); r = .7; N = normalize(N + w * .12); }
    else if (M < 7.5) { c = mix(vec3(.060, .030, .017), vec3(.125, .064, .034), n); float cr = texture(uNoise, q * 2.3).a; c *= .65 + .6 * cr; r = .46 + .22 * n; N = normalize(N + vec3(n - .5, cr - .5, n - .5) * .25); }
    else if (M < 8.5 || (M > 9.5 && M < 10.5)) { float wv = sin(q.x * 900.) * sin(q.y * 900.) * smoothstep(1.4, .3, fwidth(q.x) * 900.); c = mix(vec3(.030, .050, .075), vec3(.065, .092, .125), n2) * (1. + .25 * wv) * (.75 + .4 * n); r = .92; f0 = vec3(.02); }
    else if (M < 9.5) { c = mix(vec3(.10, .046, .021), vec3(.21, .105, .05), n * .7 + n2 * .3); r = .40 + .2 * n; N = normalize(N + (n - .5) * .16); }
    else { c = vec3(.040, .055, .075) * (.7 + .6 * n); r = .95; }
  }
  float sh = shadowAt(vW, N, 0) * cloudShadow(vW); vec3 q = lit(c, N, V, clamp(r, .12, 1.), f0, ao, sh) + em;
  if (M > 2.5 && M < 3.5) { float b = max(dot(-N, uSunDir), 0.); q += tr * uSunCol * b * sh / PI * .85 + tr * irr(-N) / PI * .30 + tr * max(dot(N, uSunDir), 0.) * uSunCol * sh * .02; }
  q += fireLight(c + f0 * .2, vW, N) * step(.5, uFire.w) * (M > 2.5 && M < 3.5 ? 1.5 : 1.);
  float gh = exp(-pow(d - 0., 2.) * 0.); gHeat = .62 + .16 * abs(dot(N, V)); o = vec4(aerial(q, vW), 1.); }`;

export async function loadDragon(shadowScenes) {
  const [meta, buf] = await Promise.all([json('data/dragon.json'), bin('data/dragon.bin')]); progress.add(2, 'Waking the dragon');
  dragon.points = meta.points; meta.bones.forEach((b, i) => { dragon.idx[b.n] = i; dragon.bones.push({ ...b, rest: V3(...b.o), off: b.p < 0 ? V3(...b.o) : V3(...b.o).sub(V3(...meta.bones[b.p].o)), e: new THREE.Euler(0, 0, 0, 'YXZ'), t: V3() }); dragon.world.push(new THREE.Matrix4()); });
  const TY = { '<f4': Float32Array, '|i1': Int8Array, '|u1': Uint8Array, '<u4': Uint32Array };
  const m = mat({ uniforms: su, vertexShader: DV, fragmentShader: DF, side: THREE.DoubleSide }), md = mat({ uniforms: su, side: THREE.DoubleSide, vertexShader: COMMON + SKIN_V + `void main(){ vec3 p, n; skin(p, n); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`, fragmentShader: `void main(){}` });
  dragon.meshes = {};
  for (const [g, at] of Object.entries(meta.groups)) {
    const geo = new THREE.BufferGeometry(); for (const [n, [o, l, k, t]] of Object.entries(at)) { const a = new TY[t](buf, o, l); if (n === 'index') geo.setIndex(new THREE.BufferAttribute(a, 1)); else geo.setAttribute(n, new THREE.BufferAttribute(a, k, n === 'normal' || n === 'skinWeight' || n === 'aux')); }
    const me = new THREE.Mesh(geo, m); me.frustumCulled = false; me.renderOrder = -10; dragon.root.add(me); dragon.meshes[g] = me; geo.boundingSphere = new THREE.Sphere(V3(), 20);
  }
  dragon.shadowRoots = shadowScenes.map(s => { const r = new THREE.Group(); for (const g in dragon.meshes) { const x = new THREE.Mesh(dragon.meshes[g].geometry, md); x.frustumCulled = false; r.add(x); } r.matrixAutoUpdate = false; s.add(r); return r; });
  // eyes
  dragon.eyeMat = mat({ uniforms: { uIris: { value: V3(1, .6, .1) }, uLid: { value: 0 } }, vertexShader: COMMON + `out vec3 vL, vW, vN; void main(){ vL = position; vN = mat3(modelMatrix) * normal; vW = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: ALL + /* glsl */`in vec3 vL, vW, vN; uniform vec3 uIris; uniform float uLid; out vec4 o; void main(){ vec3 n = normalize(vL); vec3 N = normalize(vN), V = normalize(uCam - vW); vec2 p = n.zy; float r = length(p); float sl = abs(p.x) / (.10 + .10 * uNight); float pu = smoothstep(1.1, .8, length(vec2(sl, p.y / .62))); float a = atan(p.y, p.x), f = texture(uNoise, vec2(a * .7, r * .35)).b; vec3 c = mix(uIris, uIris * vec3(.5, .18, .08), smoothstep(.2, .75, r)) * (.45 + .9 * f); c = mix(vec3(.05, .02, .01), c, smoothstep(.95, .75, r)); c *= 1. - pu; 
      if (abs(n.y) > 1. - uLid * 1.1) { c = vec3(.05, .01, .01); } vec3 q = lit(c, N, V, .08, vec3(.05), 1., 1.) + c * (.10 + .10 * uNight); o = vec4(q, 1.); }` });
  dragon.eyes = [1, -1].map(s => { const e = new THREE.Mesh(new THREE.SphereGeometry(.098, 20, 14), dragon.eyeMat); e.matrixAutoUpdate = false; e.frustumCulled = false; e.renderOrder = -9; e.side = s; dragon.root.add(e); return e; });
  setSkin(dragon.skin);
  // reins: two tubes bent along four moving control points
  const N = 40, S = 7, rp = [], ri = []; for (let i = 0; i <= N; i++) for (let j = 0; j < S; j++) rp.push(i / N, j / S * Math.PI * 2, 0); for (let i = 0; i < N; i++) for (let j = 0; j < S; j++) { const a = i * S + j, b = i * S + (j + 1) % S; ri.push(a, a + S, b, b, a + S, b + S); }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setIndex(ri); rg.boundingSphere = new THREE.Sphere(V3(), 20);
  dragon.reins = [1, -1].map(s => { const c = Array.from({ length: 5 }, () => V3()); const rm = mat({ uniforms: { uC: { value: c } }, side: THREE.DoubleSide, vertexShader: COMMON + /* glsl */`uniform vec3 uC[5]; out vec3 vW, vN; out float vT; vec3 cr(vec3 a, vec3 b, vec3 c, vec3 d, float t){ return .5 * (2. * b + (c - a) * t + (2. * a - 5. * b + 4. * c - d) * t * t + (3. * b - a - 3. * c + d) * t * t * t); }
      vec3 at(float t){ t = clamp(t, 0., .9999) * 4.; int i = int(t); vec3 a = uC[max(i - 1, 0)], b = uC[i], c = uC[min(i + 1, 4)], e = uC[min(i + 2, 4)]; return cr(a, b, c, e, fract(t)); }
      void main(){ float t = position.x; vec3 p = at(t), T = normalize(at(t + .01) - at(t - .01)), B = normalize(cross(T, vec3(0, 1, 0))), M = cross(B, T); vec3 n = B * cos(position.y) * .5 + M * sin(position.y); p += (B * cos(position.y) * .38 + M * sin(position.y)) * .021; vT = t; vN = mat3(modelMatrix) * normalize(n); vW = (modelMatrix * vec4(p, 1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
      fragmentShader: ALL + `in vec3 vW, vN; in float vT; out vec4 o; void main(){ vec3 N = normalize(vN), V = normalize(uCam - vW); float n = texture(uNoise, vec2(vT * 9., .3)).b; vec3 c = mix(vec3(.07, .032, .015), vec3(.15, .075, .035), n); o = vec4(lit(c, N, V, .5, vec3(.04), 1., shadowAt(vW, N, 0)), 1.); }` }); const me = new THREE.Mesh(rg, rm); me.frustumCulled = false; me.c = c; me.side = s; dragon.root.add(me); return me; });
  cloak(); dragon.root.matrixAutoUpdate = false; scene.add(dragon.root);
}
function cloak() { // chase view only
  const g = new THREE.PlaneGeometry(1, 1, 14, 22); g.boundingSphere = new THREE.Sphere(V3(), 9); const m = mat({ side: THREE.DoubleSide, uniforms: { uSpd: { value: 1 } }, vertexShader: COMMON + /* glsl */`uniform float uSpd; out vec3 vW, vN; out vec2 vU; vec3 f(vec2 q){ float s = q.x, t = q.y; float w = mix(.24, .62, sqrt(t)); vec3 p = vec3(s * w, 2.02 - t * .36, -.22 + t * 1.75); float a = t * t; p.y += a * (.10 * sin(uTime * 9. - t * 7. + s * 1.6) + .06 * sin(uTime * 15. - t * 12. - s * 3.)) + .16 * a - .12 * s * s * (1. - t); p.x += a * .10 * sin(uTime * 7. - t * 6.); p.y -= .09 * abs(s) * (1. - t); return p; }
    void main(){ vec2 q = vec2(position.x * 2., .5 - position.y); vec3 p = f(q), n = normalize(cross(f(q + vec2(0, .02)) - p, f(q + vec2(.02, 0)) - p)); vU = q; vN = mat3(modelMatrix) * n; vW = (modelMatrix * vec4(p, 1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    fragmentShader: ALL + `in vec3 vW, vN; in vec2 vU; out vec4 o; void main(){ vec3 N = normalize(vN), V = normalize(uCam - vW); if (dot(N, V) < 0.) N = -N; float n = texture(uNoise, vU * .7).b; vec3 c = mix(vec3(.020, .045, .085), vec3(.045, .080, .135), n); float hem = smoothstep(.93, .95, max(abs(vU.x), vU.y)); c = mix(c, vec3(.42, .27, .08), hem * .7); float sh = shadowAt(vW, N, 0); o = vec4(lit(c, N, V, .9, vec3(.02), 1., sh) + c * uSunCol * max(dot(-N, uSunDir), 0.) * sh * .12, 1.); }` });
  dragon.cloak = new THREE.Mesh(g, m); dragon.cloak.frustumCulled = false; dragon.cloak.visible = false; dragon.root.add(dragon.cloak);
}

// ------------------------------------------------------------------ procedural motion
const FAZ = [.10, .72, 1.12, 1.56].map(v => v); // finger azimuths, folded toward the second finger
const st = { phase: 0, amp: .4, fold: 0, yaw: 0, pitch: 0, jaw: 0, blink: 0, nextBlink: 2, glance: 0, nextGlance: 9, gt: 0, tail: Array(8).fill(0), tailP: Array(8).fill(0), lean: 0, flare: 0 };
export const anim = st;
const M = new THREE.Matrix4(), QX = new THREE.Quaternion(), ONE = V3(1, 1, 1), P = V3();
// s: { speed, flap 0..1 effort, tuck 0..1, brake 0..1, turn (rad/s), climb (rad/s), roll, fire 0..1, roar 0..1, lookYaw, lookPitch }
export function animateDragon(dt, s) {
  const B = dragon.bones, I = dragon.idx; if (!B.length) return; const T = U.uTime.value;
  st.amp = damp(st.amp, lerp(.05, 1, s.flap), 3.2, dt); st.fold = damp(st.fold, s.tuck, 3.5, dt); st.flare = damp(st.flare, s.brake, 4, dt);
  const rate = lerp(1.5, 5.6, s.flap) * (1 - .5 * s.tuck) + s.brake * 1.6; const down = Math.cos(st.phase) < 0; st.phase += dt * rate * (down ? 1.22 : .86); const wrapped = st.phase > Math.PI * 2; if (wrapped) st.phase -= Math.PI * 2;
  const ph = st.phase, A = st.amp * (1 - st.fold * .85), sn = Math.sin(ph), cs = Math.cos(ph), F = clamp(st.fold + A * .30 * smooth(-.1, 1, cs), 0, 1);
  dragon.flapSound = wrapped && A > .22 ? A : 0; dragon.stroke = -cs * A; dragon.beat = sn * A;
  st.lean = damp(st.lean, clamp(s.turn, -1.4, 1.4), 3, dt);
  for (const [k, g] of [['R', 1], ['L', -1]]) {
    const L = st.lean * g, set = (n, x, y, z) => B[I[n + k]].e.set(x, y * g, z * g); const glide = (1 - A) * (1 - st.fold);
    set('hum', .05 - .22 * cs * A * .6 + st.flare * .30, -.30 * F * 1.6 + .20 * A * sn * -.5 + .10 + st.flare * .16, .16 * glide + .58 * A * sn + .10 * A - .16 * st.fold + L * .10 + st.flare * .22);
    set('arm', -.12 * cs * A, .95 * F, -.10 * glide + .40 * A * Math.sin(ph - .75) - .10 * A - .10 * st.fold + L * .06);
    set('hand', .16 * cs * A, -1.30 * F, -.05 * glide + .46 * A * Math.sin(ph - 1.25) + .05 * st.fold);
    for (let f = 0; f < 4; f++) { const c = (.62 - FAZ[f]) * -1, w = .30 * A * Math.sin(ph - 1.75 - f * .12); const y = c * (F * .62) + st.flare * (f - 1.5) * -.03; B[I[`f${f}0${k}`]].e.set(0, y * g, (w * .55 + .02 * glide) * g); B[I[`f${f}1${k}`]].e.set(0, 0, (w * .75 + .045 * glide + .015 * Math.sin(T * 2.3 + f)) * g); B[I[`f${f}2${k}`]].e.set(0, 0, (w * .95 + .07 * glide + .02 * Math.sin(T * 3.1 + f * 2)) * g); }
    const lg = .10 * A * sn + .06 * Math.sin(T * 1.3 + g); B[I['thigh' + k]].e.set(lg - st.flare * .55, 0, .06 * g); B[I['shin' + k]].e.set(-lg * .8 + st.flare * .9, 0, 0); B[I['foot' + k]].e.set(.1 + lg - st.flare * .5, 0, 0);
  }
  const load = clamp(s.speed / 70, .2, 1.6); su.uBillow.value.set(.34 * load * (1 - st.fold) + .52 * A * -cs * .9, .34 * load * (1 - st.fold) + .52 * A * -cs * .9, load * (1 + st.fold * 1.5), 0);
  // neck looks into the turn; now and then the dragon glances back at the rider
  st.nextGlance -= dt; if (st.nextGlance < 0) { st.nextGlance = 16 + Math.random() * 26; st.gt = 2.6; st.gs = Math.random() < .5 ? 1 : -1; } st.gt = Math.max(0, st.gt - dt); const gl = s.fire > .1 || s.roar > .1 || Math.abs(s.turn) > .5 || !dragon.firstPerson ? 0 : smooth(0, .7, st.gt) * smooth(2.6, 1.7, st.gt); st.glance = damp(st.glance, gl, 5, dt);
  const ty = clamp(s.lookYaw * .85 + s.turn * .28, -.95, .95) + st.glance * 1.55 * (st.gs || 1), tp = clamp(s.lookPitch * .7 + s.climb * .25, -.55, .55) + s.roar * .22 - st.glance * .05; st.yaw = damp(st.yaw, ty, 3.4, dt); st.pitch = damp(st.pitch, tp, 3.4, dt);
  const comp = -.050 * A * sn, br = Math.sin(T * 1.15) * .010; for (let i = 0; i < 5; i++) { const w = [.13, .16, .19, .19, .17][i]; B[I['neck' + i]].e.set(st.pitch * w + (i < 2 ? .075 : -.045) + comp * (i < 3 ? 1 : -.8) + br, st.yaw * w + .02 * Math.sin(T * .9 - i * .7), -st.yaw * w * .25); } 
  B[I.head].e.set(st.pitch * .18 - .05 + comp * -1.2 + s.fire * .06, st.yaw * .20, -st.yaw * .10 + Math.sin(T * .7) * .015); st.jaw = damp(st.jaw, Math.max(s.fire * .50, s.roar * .66, .02 + .02 * Math.sin(T * 1.1)), s.fire + s.roar > .1 ? 14 : 5, dt); B[I.jaw].e.set(-st.jaw + (s.roar > .1 ? .03 * Math.sin(T * 47) : 0), 0, 0);
  B[I.hips].e.set(-.05 * A * sn + st.flare * -.16, 0, 0); let ly = st.lean * -.10, lp = -s.climb * .08; for (let i = 0; i < 8; i++) { st.tail[i] = damp(st.tail[i], ly + .035 * Math.sin(T * 1.6 - i * .75), 6 - i * .45, dt); st.tailP[i] = damp(st.tailP[i], lp + .030 * A * Math.sin(ph - 1.2 - i * .55) + .012 * Math.sin(T * 1.1 - i * .6), 6 - i * .4, dt); ly = st.tail[i] * 1.12; B[I['tail' + i]].e.set(st.tailP[i], st.tail[i], 0); }
  B[I.body].t.set(0, -.20 * A * Math.sin(ph + .5), .05 * A * cs); B[I.body].e.set(.030 * A * cs, 0, 0);
  for (let i = 0; i < B.length; i++) { const b = B[i]; QX.setFromEuler(b.e); P.copy(b.off).add(b.t); const w = dragon.world[i].compose(P, QX, ONE); if (b.p >= 0) w.premultiply(dragon.world[b.p]); uB.value[i].copy(w).multiply(M.makeTranslation(-b.rest.x, -b.rest.y, -b.rest.z)); }
  st.nextBlink -= dt; if (st.nextBlink < 0) { st.nextBlink = 2 + Math.random() * 5; st.blink = 1; } st.blink = Math.max(0, st.blink - dt * 6); dragon.eyeMat.uniforms.uLid.value = Math.max(Math.sin(st.blink * Math.PI), s.roar * .3);
  const hb = uB.value[I.head]; for (const e of dragon.eyes) { const p = dragon.points.eyeR; e.matrix.copy(hb).multiply(M.makeTranslation(p[0] * e.side, p[1], p[2])).multiply(new THREE.Matrix4().makeRotationY(e.side > 0 ? .32 : Math.PI - .32)); e.matrixWorldNeedsUpdate = true; }
  for (const r of dragon.reins) { const g = r.side, h = dragon.points.hand, b = dragon.points.bridle; r.c[0].set(h[0] * g, h[1] - .035, h[2] - .01).applyMatrix4(uB.value[I.body]); r.c[1].set(.50 * g, 1.33, -2.15).applyMatrix4(uB.value[I.neck0]); r.c[2].set(.64 * g, 1.13, -3.5).applyMatrix4(uB.value[I.neck2]); r.c[3].set(.60 * g, .98, -4.9).applyMatrix4(uB.value[I.neck4]); r.c[4].set(b[0] * g, b[1], b[2]).applyMatrix4(hb); }
  su.uFP.value = dragon.firstPerson ? 1 : 0; dragon.cloak.visible = !dragon.firstPerson; su.uGlowT.value = damp(su.uGlowT.value, s.fire * 1.2, s.fire > .1 ? 7 : 2.5, dt);
}
export function placeDragon(pos, quat) { const r = dragon.root; r.position.copy(pos); r.quaternion.copy(quat); r.updateMatrix(); r.updateMatrixWorld(true); for (const s of dragon.shadowRoots) { s.matrix.copy(r.matrix); s.matrixWorldNeedsUpdate = true; } }
export const bonePoint = (name, local, out) => out.set(...local).applyMatrix4(uB.value[dragon.idx[name]]).applyMatrix4(dragon.root.matrix);
