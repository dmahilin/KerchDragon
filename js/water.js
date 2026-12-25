// The strait, its bays and the salt lakes: three tiled wave cascades evaluated on the GPU, screen-space reflections, foam and wakes.
import { THREE, U, renderer, mat, pass, rt, rng, V3, REV, WORLD_W, WORLD_H } from './core.js';
import { ALL, COMMON } from './glsl.js';
import { terrain, nodeGlsl, nodeU } from './world.js';

const TILE = [211, 37, 6.4], NW = 30, wr = rng(11), WIND = .9; // the usual north-easter
const sims = TILE.map((L, c) => {
  const w = []; let v = 0;
  for (let i = 0; i < NW; i++) {
    const lo = c ? 2.4 : 2, hi = c ? 13 : 12, k = lo * Math.pow(hi / lo, (i + wr()) / NW), spread = (wr() + wr() + wr() - 1.5) * (c === 0 ? .9 : c === 1 ? 1.5 : 2.4), a = WIND + spread;
    const kx = Math.round(Math.cos(a) * k), kz = Math.round(Math.sin(a) * k), kk = Math.hypot(kx, kz) || 1, lam = L / kk, s = [.0165, .024, .030][c] * (.6 + .8 * wr()); // steepness
    w.push(new THREE.Vector4(kx || (kz ? 0 : 1), kz, s * lam / 6.283, wr() * 6.283)); v += s * s / 2;
  }
  const t = rt(c === 0 ? 256 : 512, c === 0 ? 256 : 512, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }); t.texture.anisotropy = 8;
  const p = pass(/* glsl */`precision highp float; uniform float uTime; uniform vec4 uW[${NW}]; uniform float uL; in vec2 vUv; out vec4 o;
    void main(){ vec4 s = vec4(0); for (int i = 0; i < ${NW}; i++){ vec4 w = uW[i]; vec2 k = w.xy * 6.2831853 / uL; float q = length(k), a = dot(w.xy, vUv) * 6.2831853 - sqrt(9.81 * q) * uTime + w.w, sn = sin(a), cs = cos(a); s += vec4(sn, cs * k, sn * q) * w.z; } o = s; }`, { uW: { value: w }, uL: { value: L } });
  return { t, p, v };
});
export const waterU = { uW0: { value: sims[0].t.texture }, uW1: { value: sims[1].t.texture }, uW2: { value: sims[2].t.texture }, uVar: { value: V3(sims[0].v, sims[1].v, sims[2].v) }, uWake: { value: null }, uWakeC: { value: new THREE.Vector3(0, 0, 1) }, uPV: { value: new THREE.Matrix4() }, uSea: { value: 1 } };
export function updateWaves() { for (const s of sims) s.p.draw(s.t); }

export const waterScene = new THREE.Scene();
export function buildWater() { buildSea(); buildLakes(); }

// ------------------------------------------------------------------ the sea: one radial sheet around the camera
function buildSea() {
  const NA = 320, NR = 190, p = [], ix = [];
  for (let i = 0; i <= NR; i++) { const r = i === 0 ? 0 : 1.3 * Math.exp((i - 1) * .0585); for (let j = 0; j < NA; j++) { const a = (j + (i & 1) * .5) / NA * Math.PI * 2; p.push(Math.cos(a) * r, r, Math.sin(a) * r); } }
  for (let i = NR - 1; i >= 0; i--) for (let j = 0; j < NA; j++) { const a = i * NA + j, b = i * NA + (j + 1) % NA, c = a + NA, d = b + NA; if (i & 1) ix.push(a, c, d, a, d, b); else ix.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix);
  const WAVE = /* glsl */`uniform sampler2D uW0, uW1, uW2, uWake; uniform vec3 uVar, uWakeC; uniform float uSea;
  float seaAmp(vec2 p){ float north = smoothstep(-9500., -16500., p.y), south = smoothstep(9500., 16000., p.y) * step(p.x, 9000.), bay = smoothstep(8500., 14000., p.x) * smoothstep(-5500., -1500., p.y) * (1. - smoothstep(9000., 11000., p.y)); return (.30 + north * .42 + south * .40 - bay * .12) * uSea; }
  const mat2 M1 = mat2(.86, .51, -.51, .86);`;
  const m = mat({ uniforms: { ...waterU }, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    vertexShader: COMMON + WAVE + /* glsl */`out vec3 vW; out float vD;
    void main(){ float r = position.y; vec2 c = uCam.xz, p = c + position.xz; float sp = r * .06, fd = 1. - smoothstep(600., 3000., r), at = smoothstep(-2., -26., coastDist(p)); float A = seaAmp(p) * mix(.35, 1., at);
      float h = textureLod(uW0, p / 211., log2(max(sp * 256. / 211., 1.))).r + textureLod(uW1, M1 * p / 37., log2(max(sp * 512. / 37., 1.))).r * .9; vW = vec3(p.x, h * A * fd, p.y);
      vec4 q = viewMatrix * vec4(vW, 1.); vD = -q.z; gl_Position = projectionMatrix * q; }`,
    fragmentShader: ALL + WAVE + /* glsl */`uniform sampler2D uDepthTex, uSceneTex; uniform mat4 uPV; in vec3 vW; in float vD; out vec4 o;
    vec4 ssr(vec3 p, vec3 R, float d, float j){
      float t = d * .012 + .4, st = t, w = (uPV * vec4(p, 1.)).w; vec3 q; 
      for (int i = 0; i < 26; i++){ q = p + R * (t + st * j); vec4 c = uPV * vec4(q, 1.); if (c.w < .1) break; vec2 u = c.xy / c.w * .5 + .5; if (u.x < 0. || u.x > 1. || u.y > 1. || u.y < 0.) break; float z = linDepth(textureLod(uDepthTex, u, 0.).r);
        float near = min(w, c.w) * .92 - min(st * 2.2, 40.) - z * .012; w = c.w; // whatever is nearer than this only covers the ray on the screen: the dragon, a span in front
        if (c.w > 60000.) break; // the open sky comes from the panorama, which has the clouds in it
        if (c.w > z && z > near) { float a = t - st, b = t; for (int k = 0; k < 4; k++){ float mm = (a + b) * .5; vec4 cc = uPV * vec4(p + R * mm, 1.); vec2 uu = cc.xy / cc.w * .5 + .5; float zz = linDepth(textureLod(uDepthTex, uu, 0.).r); if (cc.w > zz && zz > near) { b = mm; u = uu; } else a = mm; }
          vec2 e = smoothstep(vec2(0), vec2(.09, .06), u) * smoothstep(vec2(0), vec2(.09, .06), 1. - u); vec2 k = vec2(1.6, 5.) / uRes; vec3 q0 = textureLod(uSceneTex, u + k * vec2(.5, 1.), 0.).rgb + textureLod(uSceneTex, u + k * vec2(-1., .4), 0.).rgb + textureLod(uSceneTex, u + k * vec2(1., -.4), 0.).rgb + textureLod(uSceneTex, u - k * vec2(.5, 1.), 0.).rgb; return vec4(q0 * .25, e.x * e.y); }
        st *= 1.28; t += st; }
      return vec4(0); }
    void main(){
      vec2 su = gl_FragCoord.xy / uRes; float zs = linDepth(texture(uDepthTex, su).r); float dz1 = min(fwidth(vD), vD * .19); if (zs < vD - dz1 * .8) discard; // far away one pixel spans tens of metres, so a shallow bed must not win over the surface
      vec3 V = uCam - vW; float d = length(V); V /= d; vec2 p = vW.xz; float sd = -coastDist(p); if (sd < -3. - d * .002) discard; float A = seaAmp(p) * mix(.35, 1., smoothstep(2., 26., sd));
      float gust = .55 + .9 * texture(uNoise, p / 2300. + uTime * .0011).r; A *= gust;
      vec4 w0 = texture(uW0, p / 211.), w1 = texture(uW1, M1 * p / 37.), w2 = texture(uW2, p / 6.4), w3 = texture(uW2, M1 * p / 17.9 + .3);
      vec2 s = w0.yz + (w1.yz * M1) * 1.0 + w2.yz * .8 + (w3.yz * M1) * .7; s *= A;
      vec2 wu = (p - uWakeC.xy) / uWakeC.z; vec4 wk = max(abs(wu.x), abs(wu.y)) < .5 ? texture(uWake, vec2(wu.x, -wu.y) + .5) * (1. - smoothstep(.42, .5, max(abs(wu.x), abs(wu.y)))) : vec4(0); s += wk.yz;
      float fp = d * .0011 / max(V.y, .05); vec3 lost = smoothstep(vec3(0), vec3(1), log2(max(fp * vec3(3., 18., 100.), vec3(1.))) / 5.) * uVar * vec3(1., 1., 1.2) * A * A;
      float al = clamp(sqrt(.0009 + 2. * (lost.x + lost.y + lost.z)), .03, .5);
      vec3 N = normalize(vec3(-s.x, 1., -s.y)); float nv = dot(N, V); if (nv < .04) { N = normalize(N + V * (.05 - nv)); nv = .04; }
      vec3 R = reflect(-V, N); R.y = abs(R.y) + al * .10; R = normalize(R);
      float F = .02 + .98 * pow(1. - nv, 5. * exp(-2.69 * al)) / (1. + 22.7 * pow(al, 1.5));
      vec3 refl = envCol(R, 1.2 + al * 9.);
      if (d < 14000.) { vec4 h = ssr(vW, normalize(mix(R, reflect(-V, vec3(0, 1, 0)), .55)), d, hash2(gl_FragCoord.xy + fract(uTime) * 61.) * .4 - .1); refl = mix(refl, h.rgb, h.a * (1. - smoothstep(9000., 14000., d))); }
      float sh = shadowAt(vW, vec3(0, 1, 0), 1) * cloudShadow(vW);
      vec3 H = normalize(V + uSunDir); float nh = max(dot(N, H), 0.), nl = max(uSunDir.y, 0.); float D = ggx(nh, max(al, .045)); vec3 spec = uSunCol * sh * D * (.02 + .98 * pow(1. - max(dot(H, V), 0.), 5.)) / (4. * max(dot(H, V), .12)) * smoothstep(0., .06, uSunDir.y + .03); spec = min(spec, vec3(120.));
      // body colour: in-scatter plus whatever is visible on the bottom
      vec3 amb = irr(vec3(0, 1, 0)), light = amb + uSunCol * nl * mix(.35, 1., sh); vec3 sat = satAt(p, d); vec3 deep = seaDeep(sat, sd) * light / PI; float crest = clamp(w0.x * .7 + w1.x * 1.6, 0., 1.) * A; deep += vec3(.010, .085, .072) * crest * (uSunCol * pow(max(dot(-V, uSunDir), 0.), 3.) * sh * .16 + light * .05);
      float path = max(zs - vD + dz1 * .5, 0.) / max(dot(V, vec3(0)) + 1., 1.); vec2 ru = su + N.xz * .02 * min(path, 3.) / max(d * .05, 1.); if (linDepth(texture(uDepthTex, ru).r) < vD) ru = su; vec3 bed = texture(uSceneTex, ru).rgb; vec3 T = exp(-vec3(1.45, .74, .80) * path); vec3 body = mix(deep, bed, T * step(zs, 60000.));
      vec3 c = mix(body, refl, F) + spec;
      // foam: wakes, shore wash and whitecaps
      float fn = texture(uNoise, p / 7.3 + s * .05).a, fb = texture(uNoise, p / 23. - uTime * .004).b; float shore = (1. - smoothstep(0., 9., sd + (fb - .5) * 9.)) * (.45 + .55 * sin(sd * .9 + uTime * 1.1 + fb * 9.)) * step(0., sd) * (.35 + .8 * A); float cap = smoothstep(.62, 1.05, (w0.w * 1.2 + w1.w) * A * 2.1 + (fb - .5) * .35) * smoothstep(.55, .95, A);
      float foam = clamp(wk.x + max(shore, 0.) * .6 + cap * .8, 0., 1.); foam *= smoothstep(.72 - foam * .72, .95 - foam * .5, 1. - fn * .8); vec3 fc = vec3(.72, .76, .78) / PI * (amb + uSunCol * max(dot(N, uSunDir), 0.) * sh); c = mix(c, fc, clamp(foam, 0., .92));
      { vec3 fl = fireLight(vec3(.10, .13, .14), vW, N); c += fl; }
      { float fz = pow(1. - max(normalize(uCam - vW).y, 0.), 4.), l = dot(c, vec3(.3, .5, .2)) / uFxK; gHeat = mix(mix(.21, .37, uNight), .11, fz * .8) + .05 * l / (l + .4); } o = vec4(aerial(c, vW), 1.);
    }` });
  const me = new THREE.Mesh(g, m); me.frustumCulled = false; me.renderOrder = 0; waterScene.add(me);
}

// ------------------------------------------------------------------ lakes and ponds, each at its own level
function buildLakes() {
  const g = terrain.wGeo;
  const WAVE = /* glsl */`uniform sampler2D uW0, uW1, uW2, uWake; uniform vec3 uVar, uWakeC; uniform float uSea;
  float seaAmp(float sd){ return (.10 + .13 * smoothstep(8., 55., sd)) * uSea; }
  const mat2 M1 = mat2(.86, .51, -.51, .86);`;
  const m = mat({ uniforms: { ...waterU, ...nodeU }, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    vertexShader: COMMON + WAVE + nodeGlsl + /* glsl */`out vec3 vW; out float vD;
    void main(){ node(); vec2 p = nodeP; float r = nodeD, sp = r * .02, fd = 1. - smoothstep(300., 900., r), sd = -coastDist(p);
      float h = textureLod(uW0, p / 211., log2(max(sp * 256. / 211., 1.))).r + textureLod(uW1, M1 * p / 37., log2(max(sp * 512. / 37., 1.))).r * .9; vW = vec3(p.x, waterL(p) + h * seaAmp(sd) * smoothstep(0., 9., sd) * fd, p.y);
      vec4 q = viewMatrix * vec4(vW, 1.); vD = -q.z; gl_Position = projectionMatrix * q; }`,
    fragmentShader: ALL + WAVE + /* glsl */`uniform sampler2D uDepthTex, uSceneTex; uniform mat4 uPV; in vec3 vW; in float vD; out vec4 o;
    vec4 ssr(vec3 p, vec3 R, float d, float j){
      float t = d * .012 + .4, st = t, w = (uPV * vec4(p, 1.)).w; vec3 q; 
      for (int i = 0; i < 26; i++){ q = p + R * (t + st * j); vec4 c = uPV * vec4(q, 1.); if (c.w < .1) break; vec2 u = c.xy / c.w * .5 + .5; if (u.x < 0. || u.x > 1. || u.y > 1. || u.y < 0.) break; float z = linDepth(textureLod(uDepthTex, u, 0.).r);
        float near = min(w, c.w) * .92 - min(st * 2.2, 40.) - z * .012; w = c.w; // whatever is nearer than this only covers the ray on the screen: the dragon, a span in front
        if (c.w > 60000.) break; // the open sky comes from the panorama, which has the clouds in it
        if (c.w > z && z > near) { float a = t - st, b = t; for (int k = 0; k < 4; k++){ float mm = (a + b) * .5; vec4 cc = uPV * vec4(p + R * mm, 1.); vec2 uu = cc.xy / cc.w * .5 + .5; float zz = linDepth(textureLod(uDepthTex, uu, 0.).r); if (cc.w > zz && zz > near) { b = mm; u = uu; } else a = mm; }
          vec2 e = smoothstep(vec2(0), vec2(.09, .06), u) * smoothstep(vec2(0), vec2(.09, .06), 1. - u); vec2 k = vec2(1.6, 5.) / uRes; vec3 q0 = textureLod(uSceneTex, u + k * vec2(.5, 1.), 0.).rgb + textureLod(uSceneTex, u + k * vec2(-1., .4), 0.).rgb + textureLod(uSceneTex, u + k * vec2(1., -.4), 0.).rgb + textureLod(uSceneTex, u - k * vec2(.5, 1.), 0.).rgb; return vec4(q0 * .25, e.x * e.y); }
        st *= 1.28; t += st; }
      return vec4(0); }
    void main(){
      vec2 su = gl_FragCoord.xy / uRes; float zs = linDepth(texture(uDepthTex, su).r); float dz1 = min(fwidth(vD), vD * .19); if (zs < vD - dz1 * .8) discard; // far away one pixel spans tens of metres, so a shallow bed must not win over the surface
      vec3 V = uCam - vW; float d = length(V); V /= d; vec2 p = vW.xz; float sd = -coastDist(p); if (sd < -1.6 || waterL(p) < .06) discard; float A = seaAmp(sd) * mix(.45, 1., smoothstep(1., 14., sd));
      float gust = .45 + 1.1 * texture(uNoise, p / 410. + uTime * .006).r; A *= gust;
      vec4 w0 = texture(uW0, p / 211.), w1 = texture(uW1, M1 * p / 37.), w2 = texture(uW2, p / 6.4), w3 = texture(uW2, M1 * p / 17.9 + .3);
      vec2 s = w0.yz + (w1.yz * M1) * 1.0 + w2.yz * .8 + (w3.yz * M1) * .7; s *= A;
      vec2 wu = (p - uWakeC.xy) / uWakeC.z; vec4 wk = max(abs(wu.x), abs(wu.y)) < .5 ? texture(uWake, vec2(wu.x, -wu.y) + .5) * (1. - smoothstep(.42, .5, max(abs(wu.x), abs(wu.y)))) : vec4(0); s += wk.yz;
      float fp = d * .0011 / max(V.y, .05); vec3 lost = smoothstep(vec3(0), vec3(1), log2(max(fp * vec3(3., 18., 100.), vec3(1.))) / 5.) * uVar * vec3(1., 1., 1.2) * A * A;
      float al = clamp(sqrt(.0009 + 2. * (lost.x + lost.y + lost.z)), .03, .5);
      vec3 N = normalize(vec3(-s.x, 1., -s.y)); float nv = dot(N, V); if (nv < .04) { N = normalize(N + V * (.05 - nv)); nv = .04; }
      vec3 R = reflect(-V, N); R.y = abs(R.y) + al * .10; R = normalize(R);
      float F = .02 + .98 * pow(1. - nv, 5. * exp(-2.69 * al)) / (1. + 22.7 * pow(al, 1.5));
      vec3 refl = envCol(R, 1.2 + al * 9.);
      if (d < 5000.) { vec4 h = ssr(vW, normalize(mix(R, reflect(-V, vec3(0, 1, 0)), .55)), d, hash2(gl_FragCoord.xy + fract(uTime) * 61.) * .4 - .1); refl = mix(refl, h.rgb, h.a * (1. - smoothstep(3500., 5000., d))); }
      float sh = shadowAt(vW, vec3(0, 1, 0), 1) * cloudShadow(vW);
      vec3 H = normalize(V + uSunDir); float nh = max(dot(N, H), 0.), nl = max(uSunDir.y, 0.); float D = ggx(nh, max(al, .045)); vec3 spec = uSunCol * sh * D * (.02 + .98 * pow(1. - max(dot(H, V), 0.), 5.)) / (4. * max(dot(H, V), .12)) * smoothstep(0., .06, uSunDir.y + .03); spec = min(spec, vec3(120.));
      // body colour: in-scatter plus whatever is visible on the bottom
      vec3 amb = irr(vec3(0, 1, 0)), light = amb + uSunCol * nl * mix(.35, 1., sh); vec3 sat = satAt(p, d); vec3 deep = mix(vec3(.018, .034, .030), sat * .85, .6) * light / PI; float crest = clamp(w0.x * .7 + w1.x * 1.6, 0., 1.) * A; deep += vec3(.020, .050, .028) * crest * (uSunCol * pow(max(dot(-V, uSunDir), 0.), 3.) * sh * .16 + light * .05);
      float path = max(zs - vD + dz1 * .5, 0.) / max(dot(V, vec3(0)) + 1., 1.); vec2 ru = su + N.xz * .02 * min(path, 3.) / max(d * .05, 1.); if (linDepth(texture(uDepthTex, ru).r) < vD) ru = su; vec3 bed = texture(uSceneTex, ru).rgb; vec3 T = exp(-vec3(1.5, 1.0, 1.2) * path); vec3 body = mix(deep, bed, T * step(zs, 60000.));
      vec3 c = mix(body, refl, F) + spec;
      float fn = texture(uNoise, p / 7.3 + s * .05).a, foam = clamp(wk.x, 0., 1.); foam *= smoothstep(.72 - foam * .72, .95 - foam * .5, 1. - fn * .8); vec3 fc = vec3(.72, .76, .78) / PI * (amb + uSunCol * max(dot(N, uSunDir), 0.) * sh); c = mix(c, fc, clamp(foam, 0., .85));
      { vec3 fl = fireLight(vec3(.10, .13, .14), vW, N); c += fl; }
      { float fz = pow(1. - max(normalize(uCam - vW).y, 0.), 4.), l = dot(c, vec3(.3, .5, .2)) / uFxK; gHeat = mix(mix(.21, .37, uNight), .11, fz * .8) + .05 * l / (l + .4); } o = vec4(aerial(c, vW), 1.);
    }` });
  const me = new THREE.Mesh(g, m); me.frustumCulled = false; me.renderOrder = 1; waterScene.add(me);
}
