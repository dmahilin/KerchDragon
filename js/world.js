// Geodata: height, water levels, streamed 4 m land detail, road clipmap, terrain with continuous level of detail.
import { THREE, U, renderer, scene, mat, pass, bin, gz, json, progress, WORLD_W, WORLD_H, REV, clamp, lerp, smooth, V3 } from './core.js';
import { ALL, COMMON } from './glsl.js';

export const world = { ground: null, level: null, coast: null, vec: null, hw: 2560, hh: 2048, cw: 6400, ch: 5120, mw: 3200, mh: 2560 };
const mir = (i, n) => { i = ((i % (2 * n)) + 2 * n) % (2 * n); return i < n ? i : 2 * n - 1 - i; };
function bil(a, w, h, cell, x, z) {
  const u = (x + WORLD_W / 2) / cell - .5, v = (z + WORLD_H / 2) / cell - .5, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j;
  const i0 = mir(i, w), i1 = mir(i + 1, w), j0 = mir(j, h) * w, j1 = mir(j + 1, h) * w;
  return (a[j0 + i0] * (1 - f) + a[j0 + i1] * f) * (1 - g) + (a[j1 + i0] * (1 - f) + a[j1 + i1] * f) * g;
}
export const coastDist = (x, z) => (bil(world.coast, world.cw, world.ch, 8, x, z) - 128) * .5; // metres to the water edge, negative on water
export const waterY = (x, z) => bil(world.level, world.hw, world.hh, 20, x, z) / 128;
export function groundY(x, z) { // terrain height, river and pond beds included; same formula as terrH in GLSL
  const h = bil(world.ground, world.hw, world.hh, 20, x, z) / 128, s = coastDist(x, z); if (s > 48) return h; const l = waterY(x, z);
  return lerp(Math.min(l - .3 - Math.min(Math.max(-s, 0), 20) * .12, h), lerp(Math.max(h, l + .35), h, smooth(18, 48, s)), smooth(-1.5, 2, s));
}
export const surfaceY = (x, z) => coastDist(x, z) < 1 ? Math.max(groundY(x, z), waterY(x, z)) : groundY(x, z);
export const farMask = (x, z, k) => world.mask[(mir(Math.floor((z + WORLD_H / 2) / 16), world.mh) * world.mw + mir(Math.floor((x + WORLD_W / 2) / 16), world.mw)) * 4 + k] / 255; // k: tree, field, reeds, built

function dataTex(data, w, h, format, type, mips) {
  const t = new THREE.DataTexture(data, w, h, format, type); t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.magFilter = THREE.LinearFilter;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.generateMipmaps = mips; t.anisotropy = mips ? 8 : 1; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}
export async function loadWorld() {
  const step = (n, l) => r => (progress.add(n, l), r);
  const [hb, cb, mb, vec, img] = await Promise.all([gz('data/height.gz').then(step(1, 'Raising the ridges')), gz('data/coast.gz').then(step(1, 'Filling the strait')), gz('data/masks.gz').then(step(2, 'Growing the steppe')), json('data/vectors.json').then(step(1, 'Reading the maps')),
    fetch('data/albedo.jpg').then(r => r.blob()).then(b => createImageBitmap(b, { colorSpaceConversion: 'none' })).then(step(2, 'Painting the coast'))]);
  const n = world.hw * world.hh, s = new Int16Array(hb); world.ground = s.subarray(0, n); world.level = s.subarray(n); world.coast = new Uint8Array(cb); world.vec = vec;
  { const p = vec.bridge.road[0], { cw, ch, hw, hh, coast, ground } = world; for (let i = 200; i < 545; i += 4) { const [x, z] = p[i]; for (const [w, q, r, A, f] of [[cw, ch, 8, coast, 0], [hw, hh, 20, ground, 1]]) { const u = (x + WORLD_W / 2) / r, v = (z + WORLD_H / 2) / r, R = Math.ceil(170 / r); for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) { if (a * a + b * b > R * R) continue; const k = Math.round(v + b) * w + Math.round(u + a); A[k] = f ? Math.min(A[k], -5.5 * 128) : Math.min(A[k], 128 - 2 * 40); } } } }
  const h = new Float32Array(n * 2); for (let i = 0; i < n; i++) { h[i * 2] = s[i] / 128; h[i * 2 + 1] = s[n + i] / 128; } U.uHeight.value = dataTex(h, world.hw, world.hh, THREE.RGFormat, THREE.FloatType, false);
  U.uCoast.value = dataTex(world.coast, world.cw, world.ch, THREE.RedFormat, THREE.UnsignedByteType, false);
  const q = new Uint8Array(mb), m = world.mw * world.mh, a = world.mask = new Uint8Array(m * 4); for (let k = 0; k < 4; k++) for (let i = 0, o = k * m, e = k; i < m; i++, e += 4) a[e] = q[o + i];
  U.uMask.value = dataTex(a, world.mw, world.mh, THREE.RGBAFormat, THREE.UnsignedByteType, true);
  const t = new THREE.Texture(img); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.anisotropy = 8; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; U.uAlbedo.value = t;
  makeNoise(); initTiles();
}

// ------------------------------------------------------------------ streamed tiles: 2560 m, 4 m land detail and 8 m colour kept in wrapping atlases
export const TT = 2560, TN = 640, tiles = new Map(); const TX = 20, TZ = 16, DA = 4, CA = 8; // tiles: key -> planar bytes [tree top, crop, class, edge]
const slotD = new Array(DA * DA).fill(''), slotC = new Array(CA * CA).fill(''), busy = new Set(), ready = []; let srcD, dstD, dstC, box2, pos2; export const stream = { det: 0, col: 0, pend: 0, gen: 0 };
function initTiles() {
  const mk = (data, n, srgb) => { const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = srgb ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.generateMipmaps = srgb; t.anisotropy = srgb ? 8 : 1; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
  dstD = mk(new Uint8Array(2560 * 2560 * 4), 2560, false); dstC = mk(new Uint8Array(2560 * 2560 * 4), 2560, true); srcD = mk(new Uint8Array(TN * TN * 4), TN, false); U.uDet.value = dstD; U.uCol.value = dstC; pos2 = new THREE.Vector2(); renderer.initTexture(dstD); renderer.initTexture(dstC);
}
const rectDist = (tx, tz, x, z) => { const x0 = tx * TT - WORLD_W / 2, z0 = tz * TT - WORLD_H / 2; return Math.max(x0 - x, x - x0 - TT, z0 - z, z - z0 - TT, 0); }; // Chebyshev distance to a tile
function fetchTile(kind, key) {
  const id = kind + key; if (busy.has(id)) return; busy.add(id);
  (kind === 'd' ? gz(`data/t/${key}.gz`).then(b => new Uint8Array(b)) : fetch(`data/t/${key}.jpg`).then(r => r.blob()).then(b => createImageBitmap(b, { colorSpaceConversion: 'none' }))).then(v => ready.push([kind, key, v]), () => { ready.push([kind, key, null]); });
}
export function updateTiles(x, z, dt) {
  const bx = (x + WORLD_W / 2) / TT, bz = (z + WORLD_H / 2) / TT, want = []; let miss = 0;
  const scan = (n, slot, kind) => { let near = 1e9; const x0 = Math.floor(bx - .5) - n / 2 + 1, z0 = Math.floor(bz - .5) - n / 2 + 1; for (let j = z0; j < z0 + n; j++) for (let i = x0; i < x0 + n; i++) { const d = rectDist(i, j, x, z), key = i + '_' + j; if (i < 0 || j < 0 || i >= TX || j >= TZ) continue; if (slot[(j % n) * n + i % n] !== key) { near = Math.min(near, d); miss++; if (!busy.has(kind + key)) want.push([d + (kind === 'd' ? 0 : 900), kind, key]); } } return Math.min(near, (n / 2 - .5) * TT); };
  const rd = scan(DA, slotD, 'd'), rc = scan(CA, slotC, 'c'); stream.pend = miss; want.sort((a, b) => a[0] - b[0]); for (const w of want) { if (busy.size > 9) break; fetchTile(w[1], w[2]); }
  stream.det = rd < stream.det ? rd : Math.min(rd, stream.det + dt * 2600); stream.col = rc < stream.col ? rc : Math.min(rc, stream.col + dt * 6000); U.uDetR.value.set(stream.det, stream.col);
  for (let k = 0; k < 2 && ready.length; k++) {
    const [kind, key, v] = ready.shift(), [i, j] = key.split('_').map(Number); busy.delete(kind + key); const n = kind === 'd' ? DA : CA, slot = kind === 'd' ? slotD : slotC, s = (j % n) * n + i % n, x0 = Math.floor(bx - .5) - n / 2 + 1, z0 = Math.floor(bz - .5) - n / 2 + 1; if (i < x0 || j < z0 || i >= x0 + n || j >= z0 + n) { v?.close?.(); continue; }
    if (kind === 'd') { if (slot[s]) tiles.delete(slot[s]); const o = srcD.image.data, m = TN * TN; if (v) for (let q = 0, e = 0; q < m; q++, e += 4) { o[e] = v[q]; o[e + 1] = v[m + q]; o[e + 2] = v[2 * m + q]; o[e + 3] = v[3 * m + q]; } else o.fill(0); srcD.needsUpdate = true; renderer.copyTextureToTexture(srcD, dstD, null, pos2.set((i % n) * TN, (j % n) * TN)); if (v) tiles.set(key, v); stream.gen++; }
    else if (v) { const t = new THREE.Texture(v); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; renderer.copyTextureToTexture(t, dstC, null, pos2.set((i % n) * 320, (j % n) * 320)); t.dispose(); v.close(); }
    slot[s] = key;
  }
}
export function landAt(x, z) { // [tree top, crop code, class, edge distance] at a point, or null when the tile is not loaded
  const u = (x + WORLD_W / 2) / 4, v = (z + WORLD_H / 2) / 4, i = Math.floor(u / TN), j = Math.floor(v / TN), t = tiles.get(i + '_' + j); if (!t) return null; const k = (Math.floor(v) - j * TN) * TN + Math.floor(u) - i * TN, m = TN * TN; return [t[k], t[m + k], t[2 * m + k], (t[3 * m + k] - 128) / 8];
}
function makeNoise() { // tiling noise: R soft fbm, G billow, B fine fbm, A cells
  const t = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  t.texture.anisotropy = 4;
  pass(/* glsl */`precision highp float; in vec2 vUv; out vec4 o;
  vec2 h(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy) * 2. - 1.; }
  float gn(vec2 p, float P){ vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.); 
    #define G(a) dot(h(mod(i + a, P) + P * 3.), f - a)
    return mix(mix(G(vec2(0, 0)), G(vec2(1, 0)), u.x), mix(G(vec2(0, 1)), G(vec2(1, 1)), u.x), u.y); }
  float fbm(vec2 p, float P, int n){ float a = .5, s = 0.; for (int i = 0; i < n; i++){ s += a * gn(p * P, P); P *= 2.; a *= .52; } return s; }
  float cell(vec2 p, float P){ p *= P; vec2 i = floor(p), f = fract(p); float d = 9.; for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++){ vec2 g = vec2(x, y), q = g + h(mod(i + g, P) + 17.) * .45 + .5 - f; d = min(d, dot(q, q)); } return sqrt(d); }
  void main(){ float a = fbm(vUv, 5., 7) * 1.25 + .5, b = 1. - (cell(vUv, 9.) * .55 + cell(vUv + .3, 19.) * .3 + cell(vUv + .7, 41.) * .15), c = fbm(vUv + .37, 24., 6) * 1.35 + .5, d = cell(vUv + .11, 48.); o = clamp(vec4(a, b, c, d), 0., 1.); }`).draw(t);
  U.uNoise.value = t.texture;
}

// ------------------------------------------------------------------ road and decal clipmap
const ROAD_W = 4096, L0 = 2048, L1 = 9216;
export const roadU = { uRoad0: { value: null }, uRoad1: { value: null }, uRoadC: { value: new THREE.Vector4(1e9, 1e9, 1e9, 1e9) } };
export const roads = { list: [] }; // classes: 0 motorway, 1 trunk, 2 primary, 3 secondary, 4 tertiary, 5 street, 6 earth road, 7 path, 8 railway, 9 driveway
let clip = [], roadScene, roadCam;
export async function loadRoads() {
  const b = await bin('data/roads.bin'); progress.add(1, 'Paving the streets');
  const [n, nv] = new Uint32Array(b, 0, 2), cnt = new Uint32Array(b, 8, n), cw = new Uint32Array(b, 8 + 4 * n, 2 * n), P = new Float32Array(b, 8 + 12 * n, nv * 2);
  const T = 2560, map = new Map(), order = []; let o = 0; for (let i = 0; i < n; i++) { order.push([i, o]); o += cnt[i]; }
  const pr = [0, 1, 2, 3, 4, 5, 7, 8, -1, 9]; order.sort((a, b) => pr[cw[b[0] * 2] & 15] - pr[cw[a[0] * 2] & 15]);
  for (const [i, off] of order) {
    const c = cw[i * 2] & 15, br = cw[i * 2] & 16, w = cw[i * 2 + 1] / 10, k = cnt[i]; roads.list.push({ c, br: !!br, w, off, k }); if (br) continue;
    let along = (i * 37) % 900; for (let s0 = 0; s0 < k - 1; s0 += 40) { // long roads are cut so that every piece lands in its own tile
      const s1 = Math.min(s0 + 40, k - 1), key = Math.floor(P[(off + s0) * 2] / T) + ',' + Math.floor(P[(off + s0) * 2 + 1] / T); let t = map.get(key); if (!t) map.set(key, t = { p: [], a: [], i: [] }); const base = t.p.length / 4;
      for (let j = s0; j <= s1; j++) {
        const x = P[(off + j) * 2], z = P[(off + j) * 2 + 1], a = Math.max(j - 1, 0), e = Math.min(j + 1, k - 1); let dx = P[(off + e) * 2] - P[(off + a) * 2], dz = P[(off + e) * 2 + 1] - P[(off + a) * 2 + 1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; if (j > s0) along += Math.hypot(x - P[(off + j - 1) * 2], z - P[(off + j - 1) * 2 + 1]);
        t.p.push(x, z, -dz, dx, x, z, dz, -dx); t.a.push(-1, along, c, w / 2, 1, along, c, w / 2); if (j > s0) { const q = base + (j - s0) * 2; t.i.push(q - 2, q - 1, q, q - 1, q + 1, q); }
      }
    }
  }
  roads.P = P; roadScene = new THREE.Scene(); roadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 10); roadCam._reversedDepth = REV;
  const m = mat({ side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { uPx: { value: 1 } },
    vertexShader: `in vec4 a; uniform float uPx; out vec4 v; out vec2 w; out float vG; void main(){ v = a; w = position.xy; float sh = a.z < 4.5 ? 1.7 : a.z < 5.5 ? .7 : a.z < 6.5 ? .5 : .15, h = a.w + sh, g = a.z > 9.5 ? 0. : max(h, uPx * .8); vG = h / max(g, .01); v.x = a.x * g; if (a.z < 9.5) v.w = a.w / h * g; w += normal2 * g; gl_Position = projectionMatrix * viewMatrix * vec4(w.x, 0., w.y, 1.); }`.replace('in vec4 a;', 'in vec4 a; in vec2 normal2;'),
    fragmentShader: COMMON + /* glsl */`in vec4 v; in vec2 w; in float vG; out vec4 o; uniform float uPx;
    void main(){ float x = abs(v.x), hw = v.w, c = v.z, fw = max(uPx, .3) * .75, far = smoothstep(1.2, 3., uPx); vec2 q = w - floor(w / 512.) * 512.; float n = texture(uNoise, w / 16.).b, n1 = texture(uNoise, w / 128.).r, n2 = texture(uNoise, w / 4.).r; vec3 al; float a = 1.;
      if (c > 9.5) { vec3 k = c < 10.5 ? mix(vec3(.050, .085, .022), vec3(.075, .115, .030), n1) : vec3(.20, .085, .06); o = vec4(k, 1.) * .9; return; }
      vec3 soil = mix(vec3(.115, .092, .068), vec3(.235, .20, .150), n1 * .75 + n * .35), dust = mix(vec3(.22, .195, .155), vec3(.31, .28, .23), n);
      if (c < 5.5) { // asphalt, patched and worn on small streets
        float wear = c < 2.5 ? .1 : c < 4.5 ? .45 : .85, e = x + (n2 - .5) * wear * 1.1, road = 1. - smoothstep(hw - fw, hw + fw, e); vec3 as = mix(vec3(.082, .083, .086), vec3(.142, .138, .131), n * .6 + wear * .45); as = mix(as, vec3(.050, .051, .054), smoothstep(.60, .66, texture(uNoise, w / 47.).a) * wear * .7); as *= 1. - .16 * (1. - smoothstep(.0, .55, abs(x - hw * .5))) * (1. - far);
        if (c < 4.5 && far < .5) { float dash = step(.62, fract(v.y / 12.)), lw = .1; as = mix(as, vec3(.46), ((1. - smoothstep(lw, lw + fw, x)) * dash + (1. - smoothstep(lw, lw + fw, abs(x - hw + .35))) * step(c, 2.5)) * min(1., .24 / fw) * (c < 2.5 ? .75 : c < 3.5 ? .45 : .22)); }
        al = mix(dust, as, road); a = max(road, (1. - smoothstep(hw + .2, hw + (c < 4.5 ? 1.6 : .7), x + (n - .5) * 1.4)) * .8); }
      else if (c < 6.5 || c > 8.5) { // earth road: two ruts with a grassy strip between them
        float dr = c > 8.5 ? .72 : 1., wob = (texture(uNoise, vec2(v.y / 90., c)).r - .5) * .5, u = abs(v.x + wob), rut = 1. - smoothstep(.28, .62 + fw * .5, abs(u - .82)), body = 1. - smoothstep(hw * .55, hw * 1.05, u + (n2 - .5) * .9), use = smoothstep(.30, .62, n1 + (c > 8.5 ? .08 : .12)); al = mix(soil, dust, rut * .55); a = max(rut * .95, body * mix(.35, .95, use)) * dr; a = mix(a, body * .8, far); }
      else if (c < 7.5) { al = mix(soil, dust, .6); a = (1. - smoothstep(hw * .5 - fw * .3, hw + fw * .6, x + (n - .5) * .5)) * .85; }
      else { al = mix(vec3(.15, .14, .13), vec3(.23, .215, .20), n); float sl = smoothstep(.55, .75, abs(fract(v.y / .62) - .5) * 2.) * step(x, 1.35) * (1. - smoothstep(.2, .6, uPx)); al = mix(al, vec3(.13, .10, .08), sl); al = mix(al, vec3(.17, .13, .11) * (1. + step(uPx, .7)), (1. - smoothstep(.05, .05 + fw, abs(x - .76))) * min(1., .16 / fw)); a = 1. - smoothstep(hw - .3, hw + .4 + fw, x + (n - .5) * .8); }
      a *= min(vG, 1.); if (a < .01) discard; o = vec4(al * a, a); }` });
  roads.mat = m; const mesh = (p, a, ix, order) => { const g = new THREE.BufferGeometry(), I = new THREE.InterleavedBuffer(new Float32Array(p), 4); g.setAttribute('position', new THREE.InterleavedBufferAttribute(I, 2, 0)); g.setAttribute('normal2', new THREE.InterleavedBufferAttribute(I, 2, 2)); g.setAttribute('a', new THREE.Float32BufferAttribute(a, 4)); g.setIndex(ix); g.boundingSphere = new THREE.Sphere(V3(), 1e6); const me = new THREE.Mesh(g, m); me.frustumCulled = false; me.matrixAutoUpdate = false; me.renderOrder = order; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < p.length; i += 4) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); } me.box = [x0 - 8, z0 - 8, x1 + 8, z1 + 8]; roadScene.add(me); };
  for (const t of map.values()) mesh(t.p, t.a, t.i, 1);
  for (const d of world.vec.decals) { const pts = []; for (let i = 1; i < d.length; i += 2) pts.push(new THREE.Vector2(d[i], d[i + 1])); const p = [], a = []; for (const q of pts) { p.push(q.x, q.y, 0, 0); a.push(0, 0, 9 + d[0], 1); } mesh(p, a, THREE.ShapeUtils.triangulateShape(pts, []).flat(), 0); }
  clip = [[ROAD_W, L0, 'uRoad0'], [2048, L1, 'uRoad1']].map(([px, ext, name]) => { const t = new THREE.WebGLRenderTarget(px, px, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }); t.texture.anisotropy = 8; roadU[name].value = t.texture; return { t, ext, x: 1e9, z: 1e9 }; });
}
export function updateRoads(x, z) {
  for (let l = 0; l < clip.length; l++) {
    const c = clip[l]; if (Math.hypot(c.x - x, c.z - z) < c.ext * .11) continue;
    const s = c.ext / c.t.width * 16; c.x = Math.round(x / s) * s; c.z = Math.round(z / s) * s; const h = c.ext / 2;
    roadCam.left = -h; roadCam.right = h; roadCam.top = h; roadCam.bottom = -h; roadCam.position.set(c.x, 5, c.z); roadCam.rotation.set(-Math.PI / 2, 0, 0); roadCam.updateProjectionMatrix(); roadCam.updateMatrixWorld();
    for (const m of roadScene.children) m.visible = m.box[2] > c.x - h && m.box[0] < c.x + h && m.box[3] > c.z - h && m.box[1] < c.z + h;
    roads.mat.uniforms.uPx.value = c.ext / c.t.width; renderer.setRenderTarget(c.t); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(roadScene, roadCam);
    const v = roadU.uRoadC.value; if (l) { v.z = c.x; v.w = c.z; } else { v.x = c.x; v.y = c.z; }
    if (!l) break; // at most one level per frame
  }
}
const ROADS_GLSL = /* glsl */`
uniform sampler2D uRoad0, uRoad1; uniform vec4 uRoadC;
vec4 roadAt(vec2 p){ vec2 a = (p - uRoadC.xy) / ${L0}., b = (p - uRoadC.zw) / ${L1}.; float ka = 1. - smoothstep(.40, .495, max(abs(a.x), abs(a.y))), kb = 1. - smoothstep(.40, .495, max(abs(b.x), abs(b.y)));
  a = vec2(a.x, -a.y) + .5; b = vec2(b.x, -b.y) + .5; vec4 q = texture(uRoad1, b) * kb, r = texture(uRoad0, a); return mix(q, r, ka); }
float roadGlow(vec2 p){ vec2 b = (p - uRoadC.zw) / ${L1}.; float k = 1. - smoothstep(.40, .49, max(abs(b.x), abs(b.y))); return textureLod(uRoad1, vec2(b.x, -b.y) + .5, 2.6).a * k; }
`;

// ------------------------------------------------------------------ terrain
const GRID = 64, SIZE0 = 160, LEV = 9, RANGE = Array.from({ length: LEV }, (_, i) => SIZE0 * 2 ** i * 2.7);
const NODE_V = /* glsl */`in vec4 iN; uniform float uDy; uniform vec2 uLodC; vec2 nodeP; float nodeD;
void node(){ vec2 g = position.xy, p = iN.xy + g * iN.z; float d = length(vec3(p - uLodC, uDy)), r = iN.w; float m = clamp((d - r * .68) / (r * .27), 0., 1.); vec2 fr = fract(g * ${GRID / 2}.) * 2. / ${GRID}.; nodeP = iN.xy + (g - fr * m) * iN.z; nodeD = d; }
`;
const TERR_V = NODE_V + /* glsl */`
vec3 terrPos(out float ex){ node(); vec2 p = nodeP; float d = nodeD, y = terrH(p); ex = 0.;
  float c = textureLod(uMask, worldUv(p), clamp(log2(max(iN.z / 1024., 1.)), 0., 3.)).r; ex = 14. * smoothstep(.22, .75, c) * smoothstep(min(uDetR.x, 3600.) - 1300., min(uDetR.x, 3600.) - 350., d); // distant canopy
  if (d > 45. && d < min(uDetR.x, 2000.)) { float e = edgeAt(p); if (e > -1.) { vec2 gr = vec2(edgeAt(p + vec2(3, 0)) - edgeAt(p - vec2(3, 0)), edgeAt(p + vec2(0, 3)) - edgeAt(p - vec2(0, 3))); int cr = int(detAt(p + gr / max(length(gr), .1) * max(5. - e, 0.)).g * 255. + .5) >> 5; ex += (cr == 2 || cr == 6 ? 1.5 : cr == 4 || cr == 1 ? .55 : 0.) * smoothstep(-.6, 1.6, e) * smoothstep(60., 130., d) * (1. - smoothstep(1300., 2000., d)); } }
  return vec3(p.x, y + ex, p.y); }
`;
const LAND_F = /* glsl */`
float fbN(vec2 p){ return texture(uNoise, p).b; }
// kitchen garden: beds run away from the street, every bed grows its own thing
vec3 garden(vec2 q, vec2 pl, float fw, float d, vec3 soil){
  float wd = 6.5, x = q.x / wd + .2 * sin(q.x * .37 + 1.), id = floor(x), h0 = hash2(vec2(id, 7.)); float ln = 26. + 40. * h0, seg = floor(q.y / ln + h0 * 9.), h = hash2(vec2(id, seg)), h1 = fract(h * 17.3), n = texture(uNoise, pl / 8.).b, n1 = texture(uNoise, pl / 32.).r; float row = .5 + .5 * cos(q.x * 6.2832 / .7), rf = 1. - smoothstep(.2, .5, fw / .7); vec3 leaf; float cov, h2 = fract(h * 7.7);
  if (h < .32) { leaf = mix(vec3(.036, .070, .018), vec3(.052, .090, .026), h1); cov = .86; } // potatoes
  else if (h < .47) { leaf = mix(vec3(.030, .072, .014), vec3(.062, .100, .026), h1); cov = .95; } // corn
  else if (h < .56) { leaf = mix(vec3(.055, .085, .020), vec3(.34, .23, .015), .35); cov = .9; } // sunflower
  else if (h < .70) { leaf = mix(vec3(.040, .088, .040), vec3(.085, .125, .075), h1); cov = .62; } // beet, carrot, cabbage
  else if (h < .78) { leaf = vec3(.045, .095, .022); cov = smoothstep(.35, .62, n1 + n * .3); row = 1.; } // pumpkins
  else if (h < .90) { leaf = mix(vec3(.17, .145, .070), vec3(.10, .10, .045), h1); cov = .30; } // lifted onions, dry soil
  else { leaf = mix(vec3(.060, .092, .026), vec3(.115, .118, .048), n1); cov = 1.; row = 1.; } // hay grass
  cov *= mix(.80, smoothstep(.12, .55, row + (n - .5) * .5), rf) * (.75 + .5 * n1); vec3 c = mix(soil, leaf * (.75 + .5 * n), clamp(cov, 0., 1.)); float gap = 1. - smoothstep(.16, .30 + fw * .7, min(fract(x), 1. - fract(x)) * wd); return mix(c, mix(soil * 1.25, vec3(.07, .09, .03), .4), gap * .75 * min(1., .5 / max(fw, .01)));
}
vec3 fieldCol(int code, vec2 p, vec2 pl, float ed, vec3 sat, float d, float fw, out float rough){
  int cr = code >> 5; float a = float(code & 31) * PI / 32., ca = cos(a), sa = sin(a); vec2 q = vec2(dot(p, vec2(-sa, ca)), dot(p, vec2(ca, sa))); if (cr != 7 && cr != 3 && ed < 9.) q.x = ed; rough = .95;
  vec4 n0 = texture(uNoise, pl / 512.), n1 = texture(uNoise, pl / 64.), n2 = texture(uNoise, pl / 8.), n3 = texture(uNoise, pl / 2.); float lum = dot(sat, vec3(.3, .6, .1)); vec3 soil = mix(vec3(.060, .048, .038), vec3(.125, .102, .080), n2.b * .6 + n1.r * .4);
  float tr = abs(abs(mod(q.x, 24.) - 12.) - .9), tram = (1. - smoothstep(.16, .30 + fw * .6, tr)) * min(1., .4 / fw); // sprayer wheel tracks
  if (cr == 7) return garden(q, pl, fw, d, soil) * mix(1., clamp(lum / .075, .6, 1.5), .45);
  vec3 c = sat * (.86 + .28 * n1.b);
  if (cr == 1) { float wind = texture(uNoise, pl / 90. + vec2(uTime * .012, uTime * .007)).b, row = .5 + .5 * cos(q.x * 6.2832 / .15); vec3 lf = mix(vec3(.058, .092, .027), vec3(.155, .155, .060), n0.r * .55 + n1.r * .45) * (.80 + .40 * n3.b); lf *= mix(1., .7 + .4 * row, 1. - smoothstep(.02, .07, fw)); c = mix(sat * (.90 + .22 * n1.b), lf * mix(1., clamp(lum / .075, .6, 1.5), .6), .45); c *= .92 + .18 * wind; } // cereals coming into ear
  else if (cr == 5) { float row = .5 + .5 * cos(q.x * 6.2832 / .45), rf = 1. - smoothstep(.12, .3, fw / .45 * .5); vec3 st = mix(soil * 1.7, vec3(.24, .20, .145), .45 + .4 * n2.b) * (.85 + .3 * n3.b); c = mix(sat * (.88 + .24 * n1.b), st * mix(1., clamp(lum / .11, .6, 1.6), .7), .45); c *= mix(1., .80 + .3 * row, rf); }
  else if (cr == 2 || cr == 6) { float row = .5 + .5 * cos(q.x * 6.2832 / .7), rf = 1. - smoothstep(.18, .5, fw / .7); vec3 lf = mix(vec3(.034, .062, .016), vec3(.062, .090, .026), n2.b); lf = mix(lf, soil, (1. - row) * .5 * rf); float hd = smoothstep(.36, .62, texture(uNoise, pl / 4.).a * .7 + .3 * mix(.5, 1. - row, rf)), nf = 1. - smoothstep(.25, 1.2, fw); vec3 ye = cr == 2 ? mix(vec3(.50, .34, .015), vec3(.62, .45, .03), n3.b) : vec3(.105, .085, .030); vec3 k = mix(lf, ye, (1. - hd) * (cr == 2 ? .72 : .5)); c = mix(sat * (.88 + .24 * n1.b), k * mix(1., lum / .06, cr == 2 ? .1 : .5), .25 + .45 * nf); c = mix(mix(lf * .8, soil, .35), c, smoothstep(50., 150., d) * .85 + .15); } // under the standing plants the ground is leafy and dark
  else if (cr == 3) { float u = abs(fract(q.x / 3. + .5) - .5) * 3., w = max(fw, .02), k = (smoothstep(.62 + w, .34 - w * .4, u + (n2.b - .5) * .30)) * min(1., 1.0 / max(w * .8, .01)), rf = 1. - smoothstep(1.1, 3.2, fw); vec3 gr = mix(soil * 1.5, vec3(.105, .110, .046), smoothstep(.42, .70, n1.r * .5 + n2.b * .5)) * (.85 + .3 * n3.b), lf = mix(vec3(.036, .064, .018), vec3(.070, .106, .031), n3.b); vec3 v = mix(gr, lf, k * mix(.92, .74, rf)); v *= 1. - .25 * smoothstep(1.2, .5, u) * (1. - k) * rf; c = mix(sat * (.90 + .22 * n1.b), v * mix(1., clamp(lum / .085, .7, 1.5), .7), .62); } // vines three metres apart, grass or tilled soil between
  else if (cr == 4) { float row = .5 + .5 * cos(q.x * 6.2832 / .45), rf = 1. - smoothstep(.12, .3, fw / .45 * .5); c = mix(sat * 1.1, vec3(.056, .088, .027) * (.7 + .6 * n2.b), .5); c *= mix(1., .55 + .5 * row, rf); }
  if (cr >= 1 && cr <= 6 && cr != 3) c = mix(c, cr == 1 ? soil * 1.6 : soil, tram * (cr == 1 ? .45 : .7));
  return c;
}
`;
export const terrain = { count: 0, wet: 0 };
const tU = { uDy: { value: 0 }, uLodC: { value: new THREE.Vector2() } };
export function buildTerrain(shadowScene) {
  const p = [], ix = []; for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) p.push(i / GRID, j / GRID, 0);
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) { const a = j * (GRID + 1) + i, b = a + 1, c = a + GRID + 1, d = c + 1; if ((i + j) & 1) ix.push(a, c, b, b, c, d); else ix.push(a, c, d, a, d, b); }
  const mk = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); const inst = new THREE.InstancedBufferAttribute(new Float32Array(4 * 2048), 4); inst.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iN', inst); return { g, inst }; };
  const A = mk(), W = mk(); terrain.inst = A.inst; terrain.geo = A.g; terrain.wInst = W.inst; terrain.wGeo = W.g; const g = A.g;
  const m = mat({ uniforms: { ...roadU, ...tU }, vertexShader: COMMON + TERR_V + `out vec3 vW; out float vEx; void main(){ vW = terrPos(vEx); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`,
    fragmentShader: ALL + ROADS_GLSL + LAND_F + /* glsl */`in vec3 vW; in float vEx; out vec4 o;
    float H(vec2 p){ return textureLod(uHeight, worldUv(p), 0.).r; }
    void main(){
      vec2 p = vW.xz, uv = worldUv(p), pl = p - uOrg; vec3 V = uCam - vW; float d = length(V); V /= d; float sd = coastDist(p), fw = max(length(dFdx(pl)), length(dFdy(pl))) * .7;
      float e = mix(20., 40., smoothstep(800., 6000., d)); vec3 N = normalize(vec3(H(p - vec2(e, 0)) - H(p + vec2(e, 0)), 2. * e, H(p - vec2(0, e)) - H(p + vec2(0, e)))); vec3 N0 = N;
      vec3 sat = satAt(p, d); vec4 m = texture(uMask, uv); vec4 n0 = texture(uNoise, pl / 512.), n1 = texture(uNoise, pl / 64.), n2 = texture(uNoise, pl / 8.), n3 = texture(uNoise, pl / 1.6);
      float kd = uDetR.x > 0. ? 1. - smoothstep(uDetR.x * .78, uDetR.x * .97, d) : 0., near = 1. - smoothstep(60., 420., d), mid = 1. - smoothstep(900., 2600., d), lum = dot(sat, vec3(.3, .6, .1)); vec3 al = sat * (.90 + .22 * n1.b); float rough = .95, wood = m.r, built = m.a, ed = -9., reed = m.b;
      if (kd > 0. && abs(p.x) < HALF.x && abs(p.y) < HALF.y) {
        vec2 g = (p + HALF) / 4. - .5 + (n2.rb - .5) * 1.1, f = fract(g); ivec2 b = ivec2(floor(g)); vec4 A = vec4(0), B = vec4(0); float tall = 0.; // A: grass, forest, yard, hard; B: reeds, sand, orchard, scrub
        for (int k = 0; k < 4; k++) { ivec2 q = ivec2(k & 1, k >> 1); vec4 t = texelFetch(uDet, (b + q + 2560) % 2560, 0); float w = (q.x == 1 ? f.x : 1. - f.x) * (q.y == 1 ? f.y : 1. - f.y); int c = int(t.b * 255. + .5); tall += w * step(.03, t.r);
          if (c == 2 || c == 3) A.y += w; else if (c == 5 || c == 8) A.z += w; else if (c == 6 || c == 7) A.w += w; else if (c == 4) B.x += w; else if (c == 10) B.y += w; else if (c == 11) B.z += w; else if (c == 13) B.w += w; else A.x += w; }
        vec3 gr = mix(vec3(.040, .070, .017), vec3(.105, .118, .040), clamp(n1.r * .55 + n2.b * .55 - .05 + (n0.r - .5) * .5, 0., 1.)); gr = mix(gr, gr * (.62 + .75 * n3.b), near); gr = mix(gr, sat * (.72 + .56 * n2.b), mix(.48, .80, smoothstep(150., 1300., d))); { float mo = texture(uNoise, pl / 23.).g, m2 = texture(uNoise, pl / 5.3).b; gr *= mix(1., (.70 + .60 * mo) * (.80 + .40 * m2), .9 * mid); gr = mix(gr, vec3(.165, .150, .070) * (.75 + .5 * m2), smoothstep(.50, .68, n1.g * .55 + mo * .45) * .42 * mid); } // tussocks and dry patches
        gr += vec3(.05, .05, .055) * step(.80, n3.a) * smoothstep(.52, .7, n1.r) * near * .8;
        vec3 fl = mix(vec3(.022, .024, .010), vec3(.060, .056, .028), n2.b) * (.7 + .6 * n3.b); vec3 dirt = mix(vec3(.110, .092, .068), vec3(.215, .185, .140), n2.b * .7 + n3.b * .3), yard = mix(gr, dirt * .85, .10 + .62 * smoothstep(.52, .66, n1.a * .5 + n2.r * .55)); yard = mix(yard, sat * (.85 + .3 * n2.b), .45);
        vec3 hard = mix(vec3(.105, .105, .102), vec3(.200, .195, .182), n1.b * .6 + n2.b * .4); hard = mix(hard, sat, .45); vec3 rd = mix(vec3(.030, .060, .014), vec3(.080, .105, .034), n2.b * .6 + n1.r * .4) * (.7 + .6 * n3.b); rd = mix(rd, sat, .35);
        vec3 q = gr * A.x + fl * A.y + yard * A.z + hard * A.w + rd * B.x + mix(sat, vec3(.33, .28, .19), .5) * B.y + gr * .95 * B.z + mix(gr, fl, .45) * B.w;
        ed = edgeAt(p) + (n2.r - .5) * .9; float kf = smoothstep(-.45, .45, ed);
        // field roads: ruts along the borders of ploughed land
        float mu = 1. - A.y - A.w - B.x, out1 = -ed; if (out1 > -.2 && out1 < 4.2 && mu > .05) { vec2 ge = vec2(edgeAt(p + vec2(3, 0)) - edgeAt(p - vec2(3, 0)), edgeAt(p + vec2(0, 3)) - edgeAt(p - vec2(0, 3))); int cn = int(detAt(p + ge / max(length(ge), .1) * (6. + out1)).g * 255. + .5) >> 5; float use = smoothstep(.47, .58, n0.b * .5 + n0.r * .5) * float(cn > 0 && cn < 7), rut = max(1. - smoothstep(.20, .42 + fw, abs(out1 - 1.0)), 1. - smoothstep(.20, .42 + fw, abs(out1 - 2.7))), bd = 1. - smoothstep(1.4, 2.3, abs(out1 - 1.85)); q = mix(q, dirt * 1.05, (rut * .62 + bd * .20) * use * mu * (1. - .8 * step(.5, A.z))); }
        if (kf > 0.) { vec2 ge = vec2(edgeAt(p + vec2(3, 0)) - edgeAt(p - vec2(3, 0)), edgeAt(p + vec2(0, 3)) - edgeAt(p - vec2(0, 3))); int code = int(detAt(p + ge / max(length(ge), .1) * max(6. - ed, 0.)).g * 255. + .5); if (code > 31) q = mix(q, fieldCol(code, p, pl, ed, sat, d, fw, rough), kf); }
        q *= mix(1., .62, clamp(tall * 1.4, 0., 1.) * (1. - kf)); al = mix(al, q, kd * mix(.55, 1., mid)); wood = mix(m.r, max(A.y, tall * .7), kd);
      }
      float cano = smoothstep(1., 9., vEx) * step(3., vEx) * smoothstep(1800., 2600., d); // distant forest seen as a canopy
      if (cano > 0.) { vec2 q = pl / 128.; float cn = texture(uNoise, q).a, cx = texture(uNoise, q + vec2(.010, 0)).a, cz = texture(uNoise, q + vec2(0, .010)).a, c2 = texture(uNoise, pl / 51.2).a, cf = cano * (1. - smoothstep(7000., 16000., d)); N = normalize(N + vec3(cx - cn, 0, cz - cn) * cf * 3.4); al = mix(al, mix(sat, vec3(.030, .050, .016), .3) * mix(1., .50 + .95 * (1. - cn) * (.6 + .6 * c2), cf), cano); }
      al *= mix(1., .82 + .36 * n1.b, (1. - kd) * m.g * (1. - smoothstep(6000., 15000., d)));
      vec4 rd = roadAt(p); float land = smoothstep(.5, 3., sd); rd *= land * (1. - .45 * smoothstep(.4, .9, wood) * step(3000., d)) * (1. - cano); al = mix(al, rd.rgb / max(rd.a, .01), rd.a);
      if (sd < 16.) { // sand and shell beaches, wet at the water line; sand, stones and sea grass on the bottom
        float salt = step(waterL(p), .06), bank = 1. - smoothstep(mix(.6, 3.5, salt), mix(3.4, 12., salt), sd + (n2.b - .5) * mix(2., 7., salt) + (n1.r - .5) * 8. * salt); vec3 sand = mix(vec3(.30, .245, .165), vec3(.42, .36, .255), n2.b * .6 + n1.r * .4) * (.86 + .28 * n3.b); sand = mix(sand, vec3(.36, .34, .31), step(.74, n3.a) * near * .6); al = mix(al, mix(mix(vec3(.060, .054, .036), vec3(.115, .100, .066), n2.b), sand, salt * .85), bank * mix(.85, 1. - .55 * smoothstep(.45, .7, wood + m.a), salt)); al *= 1. - .42 * (1. - smoothstep(-.3, 2.2, sd));
        if (sd < 0.) { float dp = -vW.y, gw = smoothstep(.46, .62, n1.b * .5 + n0.g * .3 + n2.r * .25) * smoothstep(.8, 2.2, dp) * (1. - smoothstep(9., 14., dp)); vec3 fl = mix(sand * .85, vec3(.17, .165, .125), smoothstep(4., 9., dp)); al = mix(al, mix(fl, vec3(.028, .044, .018) * (.7 + .6 * n2.b), gw * .85), smoothstep(0., 3., -sd)); }
      }
      N = normalize(N + vec3(n2.b - .5, 0, n1.b - .5) * .20 * mid + vec3(n3.b - .5, 0, n3.r - .5) * .35 * near);
      float sh = shadowAt(vW, N, 1) * cloudShadow(vW), ao = mix(1., .66, wood * mid);
      vec3 c = lit(al, N, V, rough, vec3(.022), ao, sh) + fireLight(al, vW, N); c += al * uSunCol * sh * pow(max(dot(-V, uSunDir), 0.), 4.) * .10 * (1. - built); // light through leaves and stalks
      if (d > 3600. && sd < 60.) { float w1 = max(fw * 1.3, 1.), f = clamp(.5 - sd / (2. * w1), 0., 1.) * smoothstep(3600., 4600., d) * (1. - smoothstep(26., 60., fw)); vec3 R = reflect(-V, normalize(vec3((n1.b - .5) * .03, 1., (n2.b - .5) * .03))); float F = .02 + .98 * pow(1. - max(V.y, 0.), 5.); vec3 wb = seaDeep(sat, -sd) * (irr(vec3(0, 1, 0)) + uSunCol * max(uSunDir.y, 0.) * sh) / PI; c = mix(c, mix(wb, envCol(R, 1.6), F), f); }
      if (uNight > .01) { float gl = roadGlow(p), bz = smoothstep(.25, .75, m.a); vec3 w = mix(vec3(1., .56, .22), vec3(1., .80, .56), smoothstep(.4, .6, n0.r)); c += (al + .02) * w * gl * uNight * .30 * land * bz; c += w * uNight * bz * land * smoothstep(.60, .92, n1.a + n2.a * .3) * .012 * smoothstep(2600., 6000., d); }
      o = vec4(aerial(c, vW), 1.);
    }` });
  terrain.mesh = new THREE.Mesh(g, m); terrain.mesh.frustumCulled = false; terrain.mesh.renderOrder = 5; scene.add(terrain.mesh);
  const s = new THREE.Mesh(g, mat({ uniforms: tU, vertexShader: COMMON + TERR_V + `void main(){ float e; gl_Position = projectionMatrix * viewMatrix * vec4(terrPos(e), 1.); }`, fragmentShader: `void main(){}`, side: THREE.DoubleSide })); s.frustumCulled = false; shadowScene.add(s);
  wetCells();
}
export const roadGlsl = ROADS_GLSL; export const nodeGlsl = NODE_V, nodeU = tU; // the water sheet rides on the same level-of-detail grid
let wet = []; const CX = 160, CZ = 128; // 160 m cells counted from the world centre, and a pyramid over them
function wetCells() {
  let w = CX * 2, h = CZ * 2, a = new Uint8Array(w * h); const c = world.coast, cw = world.cw, ch = world.ch, ox = Math.round(CX * 20 - cw / 2), oz = Math.round(CZ * 20 - ch / 2);
  for (let j = 0; j < ch; j++) { const r = Math.floor((j + oz) / 20) * w; for (let i = 0, o = j * cw; i < cw; i++) if (c[o + i] < 131 && world.level[Math.floor((j * 8 + 4) / 20) * world.hw + Math.floor((i * 8 + 4) / 20)] > 7) a[r + Math.floor((i + ox) / 20)] = 1; } wet = [{ a, w, h }];
  for (let l = 1; l < LEV; l++) { const p = wet[l - 1], W = Math.ceil(p.w / 2) + 1, H = Math.ceil(p.h / 2) + 1, b = new Uint8Array(W * H), cx = CX / 2 ** (l - 1), cz = CZ / 2 ** (l - 1), nx = Math.ceil(cx / 2), nz = Math.ceil(cz / 2); for (let j = 0; j < p.h; j++) for (let i = 0; i < p.w; i++) if (p.a[j * p.w + i]) { const u = Math.floor((i - Math.ceil(cx)) / 2) + nx, v = Math.floor((j - Math.ceil(cz)) / 2) + nz; if (u >= 0 && v >= 0 && u < W && v < H) b[v * W + u] = 1; } wet.push({ a: b, w: W, h: H }); }
}
const isWet = (x, z, l) => { const p = wet[l], s = SIZE0 * 2 ** l, u = Math.round(x / s) + Math.ceil(CX / 2 ** l), v = Math.round(z / s) + Math.ceil(CZ / 2 ** l); return u >= 0 && v >= 0 && u < p.w && v < p.h && p.a[v * p.w + u]; };
const fr = new THREE.Frustum(), pm = new THREE.Matrix4(), box = new THREE.Box3();
export function updateTerrain(cam) {
  const c = cam.position, a = terrain.inst.array, b = terrain.wInst.array; let n = 0, w = 0; tU.uLodC.value.set(c.x, c.z); U.uOrg.value.set(Math.round(c.x / 512) * 512, Math.round(c.z / 512) * 512); const dy = tU.uDy.value = Math.max(c.y - 90, 0);
  fr.setFromProjectionMatrix(pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), THREE.WebGLCoordinateSystem, REV);
  const rec = (x, z, l) => {
    const s = SIZE0 * 2 ** l, qx = Math.max(x - c.x, 0, c.x - x - s), qz = Math.max(z - c.z, 0, c.z - z - s), d = Math.hypot(qx, qz, dy);
    if (d > 1500) { box.min.set(x, -26, z); box.max.set(x + s, 235, z + s); if (!fr.intersectsBox(box)) return; }
    if (l > 0 && d < RANGE[l - 1]) { const h = s / 2; rec(x, z, l - 1); rec(x + h, z, l - 1); rec(x, z + h, l - 1); rec(x + h, z + h, l - 1); return; }
    if (n < 2048) { a.set([x, z, s, RANGE[l]], n * 4); n++; if (d < 5000 && isWet(x, z, l)) { b.set([x, z, s, RANGE[l]], w * 4); w++; } }
  };
  const S = SIZE0 * 2 ** (LEV - 1), x0 = Math.round(c.x / S), z0 = Math.round(c.z / S); for (let z = -2; z < 2; z++) for (let x = -2; x < 2; x++) rec((x0 + x) * S, (z0 + z) * S, LEV - 1);
  for (const [i, k, g] of [[terrain.inst, n, terrain.geo], [terrain.wInst, w, terrain.wGeo]]) { i.needsUpdate = true; i.clearUpdateRanges(); i.addUpdateRange(0, k * 4); g.instanceCount = k; } terrain.count = n; terrain.wet = w;
}
