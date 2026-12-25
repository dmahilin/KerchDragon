// Shared GLSL: hashing, sky lookup, aerial perspective, shadows, lighting model.
import { WORLD_W, WORLD_H } from './core.js';
export const COMMON = /* glsl */`
precision highp float; precision highp int; precision highp sampler2DShadow; precision highp sampler3D;
#define PI 3.14159265
uniform float uTime, uNight, uMist, uFlash, uFxK, uSee; // uFxK: brightness of game effects, follows the exposure; uSee: 0 eyes, 1 night vision, 2 and more thermal imager
float gHeat = -1.; // surface heat for the thermal imager: 0.25 ground, 0.4 warm asphalt, 1 engine, 2 fire; below zero it is guessed from the lit colour
uniform vec3 uCam, uSunDir, uSunCol, uSunTrue;
uniform vec3 uSH[9];
uniform sampler2D uSky, uEnv, uHeight, uCoast, uMask, uAlbedo, uNoise, uDet, uCol;
uniform vec2 uDetR, uOrg;
const vec2 HALF = vec2(${WORLD_W / 2}., ${WORLD_H / 2}.);
uniform vec4 uHaze, uCloudP, uFire, uBlast, uDragon;
uniform vec2 uCloudOff, uDepthK, uRes;
float hash1(float n){ return fract(sin(n) * 43758.5453); }
float hash2(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash22(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
vec3 hash32(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
float ign(vec2 p){ return fract(52.9829189 * fract(dot(floor(p), vec2(.06711056, .00583715)))); } // even screen-door pattern for dissolving one level of detail into the next
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y); }
vec2 worldUv(vec2 xz){ return xz / vec2(${WORLD_W}., ${WORLD_H}.) + .5; }
float coastDist(vec2 xz){ return (texture(uCoast, worldUv(xz)).r * 255. - 128.) * .5; }
// terrain: ground relief with water bodies carved below their own level; red = ground, green = water level
float terrH(vec2 p){ vec2 h = textureLod(uHeight, worldUv(p), 0.).rg; float s = (textureLod(uCoast, worldUv(p), 0.).r * 255. - 128.) * .5, bed = min(h.g - .3 - min(max(-s, 0.), 20.) * .12, h.r), land = mix(max(h.r, h.g + .35), h.r, smoothstep(18., 48., s)); return mix(bed, land, smoothstep(-1.5, 2., s)); }
float waterL(vec2 p){ return textureLod(uHeight, worldUv(p), 0.).g; }
// streamed 4 m detail: r tree top, g crop << 5 | row direction, b ground class, a distance to the field edge
vec4 detAt(vec2 p){ return texelFetch(uDet, ivec2(mod(floor((p + HALF) / 4.), 2560.)), 0); }
float edgeAt(vec2 p){ return (textureLod(uDet, (p + HALF) / 10240., 0.).a * 255. - 128.) / 8.; }
vec3 satAt(vec2 p, float d){ vec3 f = texture(uAlbedo, worldUv(p)).rgb, n = texture(uCol, (p + HALF) / 20480.).rgb; return mix(f, n, uDetR.y > 0. ? 1. - smoothstep(uDetR.y * .8, uDetR.y, d) : 0.) * .4; }
// body colour of the sea: what the satellite saw, kept inside plausible limits
vec3 seaDeep(vec3 sat, float sd){ vec3 s = clamp(sat, vec3(.004, .014, .016), vec3(.055, .085, .080)); return mix(vec3(.0060, .0290, .0350), s * vec3(.72, .88, .92), .62); }
float linDepth(float d){ return uDepthK.y / (d + uDepthK.x); }
`;
export const SKYLOOK = /* glsl */`
vec2 skyUv(vec3 d){ float e = asin(clamp(d.y, -1., 1.)) / (PI * .5); return vec2(atan(d.z, d.x) / (2. * PI) + .5, .5 + .5 * sign(e) * sqrt(abs(e))); }
vec3 skyCol(vec3 d){ return textureLod(uSky, skyUv(d), 0.).rgb; }
vec3 envCol(vec3 d, float lod){ d.y = max(d.y, .002); return textureLod(uEnv, vec2(atan(d.z, d.x) / (2. * PI) + .5, sqrt(asin(min(d.y, 1.)) / (PI * .5))), lod).rgb; }
// haze optical depth between the camera and a point; thin layer near the ground plus Rayleigh
vec3 hazeTau(vec3 v, float d){
  float k = v.y / uHaze.y, m = exp(-max(uCam.y, 0.) / uHaze.y);
  float s = abs(k) > 1e-3 ? (1. - exp(-k)) / k : 1.;
  float mist = 0.;
  if (uMist > .001) { float H = 42., q = v.y / H, a = exp(-max(uCam.y, 0.) / H); mist = uMist * a * (abs(q) > 1e-3 ? (1. - exp(-clamp(q, -40., 40.))) / q : 1.); }
  return (vec3(5.8, 13.5, 33.1) * .95e-6 + vec3(12.5, 13., 14.) * 1e-6 * uHaze.x) * m * s * d + mist * d * 1e-3;
}
vec3 hazeCol(vec3 dir){ vec3 h = normalize(vec3(dir.x, max(dir.y, 0.) + .035, dir.z)); return textureLod(uSky, skyUv(h), 0.).rgb; }
vec3 aerial(vec3 col, vec3 wp){
  vec3 v = wp - uCam; float d = length(v); if (uSee > 1.5) { float h = gHeat; if (h < 0.) { float l = dot(col, vec3(.3, .5, .2)) / uFxK; h = .24 + .20 * l / (l + .30); } return vec3(mix(.20, h, exp(-d / 14000.))); }
  vec3 T = exp(-hazeTau(v, d));
  return col * T + hazeCol(v / d) * (1. - T);
}
`;
export const CLOUDSHADE = /* glsl */`
float cloudCover(vec2 xz){ // 2D weather field, 0..1, shared by the cloud raymarch and ground shadows
  vec2 p = (xz + uCloudOff) / 21000.;
  float a = texture(uNoise, p).r, b = texture(uNoise, p * 3.1 + .37).g;
  return clamp((a * .72 + b * .38 - (1. - uCloudP.x)) * 2.6, 0., 1.);
}
float cloudShadow(vec3 wp){
  if (uCloudP.y < .5) return 1.;
  vec3 q = wp + uSunDir * ((1500. - wp.y) / max(uSunDir.y, .12));
  return 1. - .72 * smoothstep(.05, .55, cloudCover(q.xz));
}
`;
export const SHADOW = /* glsl */`
uniform sampler2DShadow uShadow; uniform mat4 uShadowMat[4]; uniform vec4 uShadowTexel;
const vec2 SQ[4] = vec2[4](vec2(0, 0), vec2(.5, 0), vec2(0, .5), vec2(.5, .5));
float shadowTap(int c, vec3 s, float r){
  vec2 b = SQ[c], lo = b + 1.5 / 4096., hi = b + .5 - 1.5 / 4096.; float q = 0.;
  float a = hash2(gl_FragCoord.xy) * 6.283; mat2 R = mat2(cos(a), sin(a), -sin(a), cos(a));
  const vec2 P[8] = vec2[8](vec2(.35, .1), vec2(-.2, .5), vec2(-.55, -.25), vec2(.15, -.6), vec2(.8, -.35), vec2(.45, .8), vec2(-.75, .55), vec2(-.4, -.9));
  for (int i = 0; i < 8; i++) q += texture(uShadow, vec3(clamp(b + s.xy * .5 + R * P[i] * r / 4096., lo, hi), s.z));
  return q * .125;
}
float shadowAt(vec3 wp, vec3 n, int first){
  for (int c = first; c < 4; c++) {
    float t = uShadowTexel[c];
    vec3 p = wp + n * t * 1.6 + uSunDir * t * .8; vec3 s = (uShadowMat[c] * vec4(p, 1.)).xyz;
    vec2 e = abs(s.xy - .5); float m = max(e.x, e.y);
    if (m < .485 && s.z > .001 && s.z < .999) {
      float v = shadowTap(c, s, c == 0 ? 2.6 : c == 1 ? 1.9 : 1.5);
      if (c == 3) v = mix(v, 1., smoothstep(.40, .485, m));
      return v;
    }
  }
  return 1.;
}
`;
export const LIGHT = /* glsl */`
vec3 irr(vec3 n){ vec3 e = max(uSH[0] + uSH[1] * n.y + uSH[2] * n.z + uSH[3] * n.x + uSH[4] * n.x * n.y + uSH[5] * n.y * n.z + uSH[6] * (3. * n.z * n.z - 1.) + uSH[7] * n.x * n.z + uSH[8] * (n.x * n.x - n.y * n.y), vec3(0)); return mix(e, vec3(dot(e, vec3(.3, .6, .1))), .30) + vec3(.12, .105, .060) * uSunCol * max(uSunDir.y, 0.) * (.5 - .5 * n.y); } // sky light plus sunlight bounced off the ground
float ggx(float nh, float a){ float a2 = a * a, d = nh * nh * (a2 - 1.) + 1.; return a2 / (PI * d * d); }
vec3 fresnel(vec3 f0, float c){ return f0 + (1. - f0) * pow(1. - c, 5.); }
// sun + sky lighting for a surface; 'sh' is the combined sun visibility
vec3 lit(vec3 alb, vec3 N, vec3 V, float rough, vec3 f0, float ao, float sh){
  float nl = max(dot(N, uSunDir), 0.), nv = max(dot(N, V), .02); vec3 H = normalize(uSunDir + V); float nh = max(dot(N, H), 0.), a = rough * rough;
  vec3 F = fresnel(f0, max(dot(H, V), 0.));
  float k = (rough + 1.) * (rough + 1.) / 8., g = 1. / ((nl * (1. - k) + k) * (nv * (1. - k) + k)) * .25;
  vec3 sun = uSunCol * nl * sh; vec3 R = reflect(-V, N);
  vec3 env = envCol(R, rough * 7.) * smoothstep(-.35, .15, R.y);
  vec3 Fe = f0 + (max(vec3(1. - rough), f0) - f0) * pow(1. - nv, 5.);
  return alb / PI * (sun + irr(N) * ao) + sun * F * min(ggx(nh, a) * g, 40.) + env * Fe * ao;
}
// light cast by dragon fire on surrounding surfaces
vec3 fireLight(vec3 alb, vec3 wp, vec3 n){ vec3 s = vec3(0); if (uFire.w > 0.) { vec3 l = uFire.xyz - wp; float d2 = dot(l, l); s += vec3(1., .42, .11) * uFire.w * (max(dot(n, l) / sqrt(d2 + 1.), 0.) * .8 + .2) / (d2 + 6.); } if (uBlast.w > 0.) { vec3 l = uBlast.xyz - wp; float d2 = dot(l, l); s += vec3(1., .60, .28) * uBlast.w * (max(dot(n, l) / sqrt(d2 + 1.), 0.) * .8 + .2) / (d2 + 60.); } return alb / PI * s; }
`;
export const ALL = COMMON + SKYLOOK + CLOUDSHADE + SHADOW + LIGHT;
export const NOSHADOW = COMMON + SKYLOOK + CLOUDSHADE + LIGHT;
