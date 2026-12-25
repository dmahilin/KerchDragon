// Frame graph: shadows, opaque MSAA pass, water, clouds, effects, bloom, light shafts, tone mapping, FXAA.
import { THREE, U, renderer, scene, fxScene, camera, pass, rt, mat, Q, REV, HF, V3, clamp, smooth, depthK } from './core.js';
import { COMMON, SKYLOOK } from './glsl.js';
import { SKYBG, skyBgUniforms, sky } from './sky.js';
import { waterScene, updateWaves, waterU } from './water.js';
import { drawClouds, drawEnv, resizeClouds, cloudU } from './clouds.js';

export const shadowScene = new THREE.Scene();
export const dragonShadow = new THREE.Scene(); // casters that also go into the tight cascade
const SM = 4096, SPLIT = [17, 150, 700, 3300];
const shadowRT = new THREE.WebGLRenderTarget(SM, SM, { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthTexture: new THREE.DepthTexture(SM, SM, THREE.FloatType) });
shadowRT.depthTexture.format = THREE.DepthFormat; shadowRT.depthTexture.compareFunction = REV ? THREE.GreaterEqualCompare : THREE.LessEqualCompare; shadowRT.depthTexture.magFilter = shadowRT.depthTexture.minFilter = THREE.LinearFilter;
U.uShadow.value = shadowRT.depthTexture; U.uShadowTexel.value.set(...SPLIT.map(s => 2 * s / (SM / 2)));
const scam = SPLIT.map((_, i) => { const c = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); c._reversedDepth = REV; c.layers.enable(i === 3 ? 2 : 1); return c; }); // layer 1: near trees, layer 2: far trees
let sf = 0; const tmp = V3(), bias = new THREE.Matrix4();
if (REV) bias.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, 1, 0, 0, 0, 0, 1); else bias.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1);
export const shadowFocus = V3(); shadowFocus.w = 60; // w: ground level under the camera
function drawShadows() {
  const L = U.uSunDir.value, fwd = tmp.set(0, 0, -1).applyQuaternion(camera.quaternion).clone(); fwd.y *= .3; fwd.normalize();
  for (let c = 0; c < 4; c++) {
    if (c === 2 && sf % 2 && sf > 4) continue; if (c === 3 && sf % 5 && sf > 4) continue;
    const s = SPLIT[c], cam = scam[c], ctr = c === 0 ? shadowFocus.clone() : camera.position.clone().addScaledVector(fwd, s * .72); if (c) ctr.y = Math.min(ctr.y, shadowFocus.w + 40 + s * .25);
    const range = c === 0 ? 40 : 1500 + s * 2.2; cam.left = -s; cam.right = s; cam.top = s; cam.bottom = -s; cam.near = 0; cam.far = range * 2; cam.up.set(0, 0, 1); cam.position.copy(ctr).addScaledVector(L, range); cam.lookAt(ctr); cam.updateMatrixWorld();
    if (c) { const t = 2 * s / (SM / 2), v = ctr.clone().applyMatrix4(cam.matrixWorldInverse.copy(cam.matrixWorld).invert()); const r = V3().setFromMatrixColumn(cam.matrixWorld, 0), u = V3().setFromMatrixColumn(cam.matrixWorld, 1); const a = ctr.dot(r), b = ctr.dot(u); cam.position.addScaledVector(r, Math.floor(a / t) * t - a).addScaledVector(u, Math.floor(b / t) * t - b); cam.updateMatrixWorld(); }
    cam.updateProjectionMatrix(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); U.uShadowMat.value[c].multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).premultiply(bias);
    const x = (c & 1) * SM / 2, y = (c >> 1) * SM / 2; shadowRT.viewport.set(x, y, SM / 2, SM / 2); shadowRT.scissor.set(x, y, SM / 2, SM / 2); shadowRT.scissorTest = true; renderer.setRenderTarget(shadowRT); renderer.clear(true, true, false);
    renderer.render(dragonShadow, cam); if (c && Q.shadows) renderer.render(shadowScene, cam);
  }
  sf++;
}

// sky drawn into the opaque pass at the far plane
const bg = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)), mat({ uniforms: { ...skyBgUniforms, uIPV: cloudU.uIPV }, depthWrite: false, vertexShader: `uniform mat4 uIPV; uniform vec3 uCam; out vec3 d; void main(){ vec4 a = uIPV * vec4(position.xy, ${REV ? '.5' : '0.'}, 1.); d = a.xyz / a.w; gl_Position = vec4(position.xy, ${REV ? '0.' : '1.'}, 1.); }`, fragmentShader: COMMON + SKYLOOK + SKYBG + `in vec3 d; out vec4 o; void main(){ vec3 q = normalize(d); if (uSee > 1.5) { o = vec4(vec3(.035 + .13 * exp(-max(q.y, 0.) * 7.) + 1.6 * smoothstep(.99992, .99998, dot(q, uSunTrue)) * (1. - uNight)), 1.); return; } o = vec4(background(q), 1.); }` }));
bg.frustumCulled = false; bg.renderOrder = 1000; scene.add(bg);

let main, hdr, ldr, bloom = [], shaft, W = 0, H = 0;
export const wakeScene = new THREE.Scene(), wakeRT = rt(1024, 1024, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); wakeRT.texture.anisotropy = 4; waterU.uWake.value = wakeRT.texture; const wakeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 20); wakeCam._reversedDepth = REV; wakeCam.rotation.set(-Math.PI / 2, 0, 0);
export function resize() {
  const w = Math.max(320, Math.round(innerWidth * Q.scale * Math.min(devicePixelRatio, 1.5))), h = Math.max(180, Math.round(innerHeight * Q.scale * Math.min(devicePixelRatio, 1.5))); renderer.setPixelRatio(1); renderer.setSize(w, h, false); Object.assign(renderer.domElement.style, { width: '100%', height: '100%' });
  if (w === W && h === H && main?.samples === Q.msaa) return; W = w; H = h; for (const t of [main, hdr, ldr, shaft, ...bloom]) t?.dispose();
  main = rt(w, h, { depthBuffer: true, samples: Q.msaa, depthTexture: new THREE.DepthTexture(w, h, THREE.FloatType) }); main.depthTexture.format = THREE.DepthFormat; hdr = rt(w, h); ldr = rt(w, h, { type: THREE.UnsignedByteType }); shaft = rt(Math.ceil(w / 4), Math.ceil(h / 4)); bloom = []; let bw = w, bh = h; for (let i = 0; i < 7; i++) { bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1); bloom.push(rt(bw, bh)); }
  U.uRes.value.set(w, h); U.uDepthTex.value = main.depthTexture; U.uSceneTex.value = main.texture; camera.aspect = w / h; camera.updateProjectionMatrix(); resizeClouds(w, h);
}
const T = { uA: { value: null }, uB: { value: null }, uC: { value: null }, uPx: { value: new THREE.Vector2() }, uK: { value: 0 }, uSunP: { value: V3() } };
const comp = pass(COMMON + /* glsl */`uniform sampler2D uA, uB, uDepthTex; uniform float uK; in vec2 vUv; out vec4 o; void main(){ vec3 c = texture(uA, vUv).rgb; o = vec4(c, 1.); }`, T);
const ipv = new THREE.Matrix4();
const cloudComp = pass(COMMON + /* glsl */`uniform mat4 uIPV; uniform sampler2D uA, uCurD, uDepthTex; in vec2 vUv; out vec4 o; void main(){ vec2 hp = .5 / vec2(textureSize(uA, 0)); vec4 c = .25 * (texture(uA, vUv + hp) + texture(uA, vUv - hp) + texture(uA, vUv + vec2(hp.x, -hp.y)) + texture(uA, vUv + vec2(-hp.x, hp.y))); float d = linDepth(texture(uDepthTex, vUv).r), n = smoothstep(60., 90., d), in1 = 1. - smoothstep(50., 160., texture(uCurD, vUv).r); // the dragon is veiled only inside a cloud, never by clouds behind it
   vec4 q = uIPV * vec4(vUv * 2. - 1., ${REV ? '.5' : '0.'}, 1.); vec3 rd = normalize(q.xyz / q.w); if (uCam.y < 950. && d < 60000. && d * 1.02 < (950. - uCam.y) / max(rd.y, 1e-4)) discard; if (uSee > 1.5) c.rgb = vec3(.13) * (1. - c.a); float k = mix((1. - c.a) * smoothstep(5., 26., d) * .30 * in1, 1. - c.a, n); o = vec4(c.rgb * mix(k / max(1. - c.a, 1e-3), 1., n), 1. - k); }`, { ...T, uIPV: cloudU.uIPV, uCurD: cloudU.uCurD }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor });
const down = pass(/* glsl */`precision highp float; uniform sampler2D uA; uniform vec2 uPx; uniform float uK; in vec2 vUv; out vec4 o; vec3 s(float x, float y){ vec3 c = texture(uA, vUv + vec2(x, y) * uPx).rgb; return uK > .5 ? c / (1. + max(c.r, max(c.g, c.b)) * .12) : c; }
void main(){ vec3 a = s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.), b = s(-2., -2.) + s(2., -2.) + s(-2., 2.) + s(2., 2.), c = s(0., -2.) + s(-2., 0.) + s(2., 0.) + s(0., 2.), e = s(0., 0.); vec3 q = a * .125 + b * .03125 + c * .0625 + e * .125; if (any(isnan(q)) || any(isinf(q))) q = vec3(0); o = vec4(min(q, vec3(200.)), 1.); }`, T);
const up = pass(/* glsl */`precision highp float; uniform sampler2D uA; uniform vec2 uPx; uniform float uK; in vec2 vUv; out vec4 o; vec3 s(float x, float y){ return texture(uA, vUv + vec2(x, y) * uPx).rgb; }
void main(){ o = vec4((s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.) + 2. * (s(0., -1.) + s(-1., 0.) + s(1., 0.) + s(0., 1.)) + 4. * s(0., 0.)) / 16. * uK, 1.); }`, T, { transparent: true, blending: THREE.AdditiveBlending });
const shaftP = pass(COMMON + /* glsl */`uniform sampler2D uA, uB, uDepthTex; uniform vec3 uSunP; uniform float uK; in vec2 vUv; out vec4 o;
void main(){ vec2 d = (uSunP.xy - vUv) / 40. * .85, u = vUv + d * fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))); vec3 s = vec3(0); float w = 1., tw = 0.; for (int i = 0; i < 40; i++){ vec2 a = clamp(u, 0., 1.); float z = linDepth(textureLod(uDepthTex, a, 0.).r); vec3 c = min(textureLod(uA, a, 0.).rgb, vec3(14.)) * step(45000., z); float r = length((a - uSunP.xy) * vec2(uRes.x / uRes.y, 1.)); s += c * exp(-r * r * 22.) * w; tw += w; w *= .965; u += d; } o = vec4(s / tw * uSunP.z, 1.); }`, T);
export const grade = { uExp: { value: 1 }, uBloom: { value: .013 }, uVig: { value: .30 }, uSpeed: { value: 0 }, uHurt: { value: 0 }, uFade: { value: 1 }, uSat: { value: 1.12 }, uGain: { value: 1 }, uSun0: { value: 0 }, uHeat: { value: new THREE.Vector3() } };
const tone = pass(COMMON + /* glsl */`uniform sampler2D uA, uB, uC, uDepthTex; uniform vec3 uSunP; uniform float uExp, uBloom, uVig, uSpeed, uHurt, uFade, uSat, uGain; in vec2 vUv; out vec4 o;
vec3 agx(vec3 c){ const mat3 A = mat3(.842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104); c = A * c; c = clamp(log2(max(c, 1e-10)), -12.47393, 4.026069); c = (c + 12.47393) / 16.5; vec3 x2 = c * c, x4 = x2 * x2; return 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + .4298 * x2 + .1191 * c - .00232; }
vec3 agxI(vec3 c){ const mat3 B = mat3(1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116); return B * c; }
vec3 iron(float t){ return clamp(vec3(smoothstep(.08, .62, t) * 1.05, smoothstep(.42, .95, t) * .98, .55 * smoothstep(.0, .22, t) * smoothstep(.62, .34, t) + smoothstep(.86, 1., t)), 0., 1.); }
vec3 tube(vec2 u){ // light amplifier: grain, blooming highlights, green phosphor
  vec3 c = mix(texture(uA, u).rgb, texture(uB, u).rgb, .10) + texture(uC, u).rgb * .5; float g = hash2(gl_FragCoord.xy + floor(uTime * 60.) * vec2(17., 31.)), g2 = hash2(floor(gl_FragCoord.xy / 2.) + floor(uTime * 40.) * vec2(7., 13.)); float l = dot(c, vec3(.42, .46, .12)) * uExp * uGain; l += (g2 - .5) * .09 * uGain / (uGain + 2.) + (g - .5) * .035; float v = pow(1. - exp(-max(l, 0.) * 1.55), .80); v *= .93 + .07 * sin(gl_FragCoord.y * 2.1);
  return vec3(.02, .055, .022) + vec3(.20, 1., .30) * v * .86 + vec3(.55, .30, .50) * smoothstep(.62, 1., v); }
vec3 imager(vec2 u){ // long-wave sensor: coarse detector rows, fixed pattern noise, three palettes
  vec2 n = vec2(uRes.x / uRes.y, 1.) * 620., p = (floor(u * n) + .5) / n; float h = mix(texture(uA, u).r, texture(uA, p).r, .55); h = mix(h, texture(uB, u).r, .10); float v = 1. - exp(-max(h, 0.) * 1.75); v = clamp((v - .06) / .84, 0., 1.); v = mix(v, v * v * (3. - 2. * v), .35); v += (hash2(floor(u * n) + floor(uTime * 50.) * 7.) - .5) * .045 + (hash2(vec2(floor(u.x * n.x), 3.)) - .5) * .014; v = clamp(v, 0., 1.);
  return uSee < 2.5 ? vec3(v) * vec3(.97, 1., .98) : uSee < 3.5 ? vec3(1. - v) * vec3(.95, .98, 1.) : iron(v); }
void main(){ vec2 u = vUv, q = u - .5; float r2 = dot(q, q);
  if (uSee > .5) { vec2 a = q * vec2(uRes.x / uRes.y, 1.); vec3 s = uSee < 1.5 ? tube(u) : imager(u); s *= uSee < 1.5 ? smoothstep(1.02, .52, length(a * vec2(.86, 1.))) : 1. - .35 * smoothstep(.2, .55, r2); s = mix(s, vec3(.55, .02, 0.) * (.3 + s.g), uHurt * smoothstep(.05, .5, r2) * .8); s = clamp(s, 0., 1.) * uFade; o = vec4(s, dot(s, vec3(.299, .587, .114))); return; }
  vec3 c = texture(uA, u).rgb; if (uSpeed > .01 && linDepth(texture(uDepthTex, u).r) > 40.) { vec3 s = c; for (int i = 1; i < 7; i++) s += texture(uA, u - q * float(i) * .0055 * uSpeed * smoothstep(.02, .30, r2)).rgb; c = s / 7.; }
  c = mix(c, texture(uB, u).rgb, uBloom); { vec2 k = 6. / uRes; c += (texture(uC, u + k * vec2(1., .3)).rgb + texture(uC, u + k * vec2(-.3, 1.)).rgb + texture(uC, u + k * vec2(-1., -.3)).rgb + texture(uC, u + k * vec2(.3, -1.)).rgb) * .21; }
  c *= uExp; c *= mix(1., smoothstep(.95, .12, r2 * 1.25), uVig); c = agx(max(c, 0.)); float l = dot(c, vec3(.2126, .7152, .0722)); c = pow(max(c, 0.), vec3(1.34)); l = pow(l, 1.34); c = l + (c - l) * uSat * 1.22; c = agxI(c); c = clamp(c, 0., 1.); c = mix(c, c * c * (3. - 2. * c), .42) * 1.06; c = mix(c, vec3(.55, .02, .0) * (.3 + l), uHurt * smoothstep(.05, .5, r2) * .8);
  c = clamp(c, 0., 1.) * uFade; c += (hash2(gl_FragCoord.xy + fract(uTime) * 91.) - .5) / 220.; o = vec4(c, dot(c, vec3(.299, .587, .114))); }`, { ...T, ...grade });
const fxaa = pass(/* glsl */`precision highp float; uniform sampler2D uA; uniform vec2 uPx; uniform float uK; in vec2 vUv; out vec4 o; float L(vec2 d){ return textureLod(uA, vUv + d * uPx, 0.).a; }
void main(){ vec4 m = textureLod(uA, vUv, 0.); float n = L(vec2(0, 1)), s = L(vec2(0, -1)), e = L(vec2(1, 0)), w = L(vec2(-1, 0)), a = min(m.a, min(min(n, s), min(e, w))), b = max(m.a, max(max(n, s), max(e, w))); if (b - a < max(.035, b * .11)) { vec3 bl = (textureLod(uA, vUv + vec2(0, uPx.y), 0.).rgb + textureLod(uA, vUv - vec2(0, uPx.y), 0.).rgb + textureLod(uA, vUv + vec2(uPx.x, 0), 0.).rgb + textureLod(uA, vUv - vec2(uPx.x, 0), 0.).rgb) * .25; o = vec4(clamp(m.rgb + (m.rgb - bl) * .28, 0., 1.), 1); return; }
  float nw = L(vec2(-1, 1)), ne = L(vec2(1, 1)), sw = L(vec2(-1, -1)), se = L(vec2(1, -1)); vec2 d = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se)); float rd = max((nw + ne + sw + se) * .25 * .125, 1. / 128.), k = 1. / (min(abs(d.x), abs(d.y)) + rd); d = clamp(d.yx * vec2(1., 1.) * 0. + d * k, -uK, uK) * uPx;
  vec3 A = .5 * (textureLod(uA, vUv + d * (1. / 3. - .5), 0.).rgb + textureLod(uA, vUv + d * (2. / 3. - .5), 0.).rgb), B = A * .5 + .25 * (textureLod(uA, vUv - d * .5, 0.).rgb + textureLod(uA, vUv + d * .5, 0.).rgb); float l = dot(B, vec3(.299, .587, .114)); o = vec4(l < a || l > b ? A : B, 1.); }`, T);
const pv = new THREE.Matrix4(), sp = new THREE.Vector4(); export const stats = { calls: 0, tris: 0 };
let shaftV = 0;
export function renderFrame(dt, updateWake) {
  camera.updateMatrixWorld(); camera.matrixWorldInverse.copy(camera.matrixWorld).invert(); U.uCam.value.copy(camera.position); pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); waterU.uPV.value.copy(pv); ipv.copy(camera.matrixWorldInverse).setPosition(0, 0, 0); cloudU.uIPV.value.multiplyMatrices(camera.projectionMatrix, ipv).invert(); // rays are relative to the camera: world coordinates are too coarse in 32-bit floats
  renderer.info.reset(); renderer.setClearColor(0, 0);
  updateWaves(); drawShadows(); drawEnv();
  const ws = 1500; wakeCam.left = -ws / 2; wakeCam.right = ws / 2; wakeCam.top = ws / 2; wakeCam.bottom = -ws / 2; const st = ws / 128; wakeCam.position.set(Math.round(camera.position.x / st) * st, 10, Math.round(camera.position.z / st) * st); wakeCam.updateProjectionMatrix(); wakeCam.updateMatrixWorld(); waterU.uWakeC.value.set(wakeCam.position.x, wakeCam.position.z, ws); renderer.setRenderTarget(wakeRT); renderer.clear(); renderer.render(wakeScene, wakeCam);
  renderer.setRenderTarget(main); renderer.clear(); renderer.render(scene, camera);
  T.uA.value = main.texture; comp.draw(hdr);
  renderer.setRenderTarget(hdr); renderer.render(waterScene, camera);
  const cl = drawClouds(); if (cl) { T.uA.value = cl; cloudComp.draw(hdr); }
  renderer.setRenderTarget(hdr); renderer.render(fxScene, camera);
  // bloom pyramid
  let src = hdr; for (let i = 0; i < 7; i++) { T.uA.value = src.texture; T.uPx.value.set(1 / src.width, 1 / src.height); T.uK.value = i ? 0 : 1; down.draw(bloom[i]); src = bloom[i]; }
  T.uK.value = 1; for (let i = 6; i > 0; i--) { T.uA.value = bloom[i].texture; T.uPx.value.set(1 / bloom[i].width, 1 / bloom[i].height); T.uK.value = .92; up.draw(bloom[i - 1]); }
  // shafts from the sun or the moon
  const d = U.uSunDir.value; sp.set(camera.position.x + d.x * 5e4, camera.position.y + d.y * 5e4, camera.position.z + d.z * 5e4, 1).applyMatrix4(pv); const sx = sp.x / sp.w * .5 + .5, sy = sp.y / sp.w * .5 + .5, off = Math.max(Math.abs(sx - .5), Math.abs(sy - .5)); const vis = sp.w > 0 ? smooth(1.25, .55, off) : 0; shaftV = vis; T.uSunP.value.set(sx, sy, vis * .16 * (U.uSee.value > 1.5 ? 0 : 1));
  T.uA.value = hdr.texture; if (vis > .001) shaftP.draw(shaft); else { renderer.setRenderTarget(shaft); renderer.clear(); }
  T.uA.value = hdr.texture; T.uB.value = bloom[0].texture; T.uC.value = shaft.texture; tone.uniforms.uBloom.value = grade.uBloom.value; tone.draw(ldr);
  T.uA.value = ldr.texture; T.uPx.value.set(1 / W, 1 / H); T.uK.value = Q.msaa ? 2 : 8; fxaa.draw(null);
  cloudU.uPrevPV.value.copy(pv); stats.calls = renderer.info.render.calls; stats.tris = renderer.info.render.triangles;
}
