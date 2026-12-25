// Life on both shores: cars on real streets, trains on the real railway, tractors in the fields, herds on the steppe.
import { THREE, U, scene, Build, V3, rng, clamp, lerp, WORLD_W, WORLD_H } from './core.js';
import { world, groundY, waterY, coastDist, landAt, roads, stream } from './world.js';
import { stoneMat, stoneDepth, addLamps } from './city.js';

export const life = { cars: [], trains: [], machines: [], cows: 0, bales: 0, dust: null };
let shadowS, mInst, mDep; const kits = {};
// a pool of instanced copies of one model; local +x is forward
function pool(name, build, n, far) {
  const b = new Build(); build(b); const s = b.geo(), g = new THREE.InstancedBufferGeometry(); for (const a of ['position', 'normal', 'color', 'kind']) g.setAttribute(a, s.getAttribute(a)); g.setIndex(s.index);
  const A = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); A.setUsage(THREE.DynamicDrawUsage); B.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iA', A); g.setAttribute('iB', B); g.instanceCount = 0;
  const me = new THREE.Mesh(g, mInst), sm = new THREE.Mesh(g, mDep); for (const m of [me, sm]) { m.frustumCulled = false; m.matrixAutoUpdate = false; } sm.layers.set(1); scene.add(me); shadowS.add(sm); return kits[name] = { g, A, B, n: 0, max: n, me, sm, far };
}
const reset = k => { k.n = 0; }; const put = (k, x, y, z, a, s = 1, b = 1, t = 0, sy = s) => { if (k.n >= k.max) return; k.A.array.set([x, y, z, a], k.n * 4); k.B.array.set([s, sy, b, t], k.n * 4); k.n++; };
const done = k => { k.g.instanceCount = k.n; k.me.visible = k.sm.visible = k.n > 0; k.A.needsUpdate = k.B.needsUpdate = true; };
const ell = (b, x, y, z, rx, ry, rz, seg = 10) => { const P = Array.from({ length: 7 }, (_, i) => [Math.sin(Math.PI * i / 6), -Math.cos(Math.PI * i / 6)]); b.pushM(new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion(), V3(rx, ry, rz))).lathe(0, 0, P, seg); b.pop(); };
const wheel = (b, x, z, r, w = .22) => { b.set(9, .035, .035, .037).push(x, r, z, 0).pushM(new THREE.Matrix4().makeRotationX(Math.PI / 2)).cyl(0, -w / 2, 0, r, r, w, 12).pop().pop(); };
const GLASS = [.05, .06, .07];

// ------------------------------------------------------------------ models
const car = b => { b.set(8, 1, 1, 1).box(0, .32, 0, 4.1, .55, 1.65).box(-.15, .87, 0, 2.1, .52, 1.45); b.set(4, ...GLASS).box(-.15, .93, 0, 2.16, .36, 1.40).box(-.15, .93, 0, 1.7, .36, 1.49); b.set(9, .04, .04, .04).box(2.03, .34, 0, .12, .18, 1.6).box(-2.03, .34, 0, .12, .18, 1.6); b.set(9, .6, .6, .56).box(2.07, .60, .58, .05, .14, .3).box(2.07, .60, -.58, .05, .14, .3); b.set(9, .4, .02, .02).box(-2.07, .62, .6, .05, .14, .28).box(-2.07, .62, -.6, .05, .14, .28); for (const x of [-1.25, 1.25]) for (const z of [-.75, .75]) wheel(b, x, z, .31); };
const truck = b => { b.set(8, 1, 1, 1).box(2.5, .7, 0, 1.7, 1.9, 2.2); b.set(4, ...GLASS).box(2.66, 1.7, 0, 1.45, .7, 2.05); b.set(9, .10, .10, .10).box(0, .6, 0, 6.4, .22, 1.1); b.set(8, .75, .75, .75).box(-1, .95, 0, 5.0, 1.55, 2.4); b.set(9, .50, .40, .20).box(-1, 2.35, 0, 4.7, .25, 2.2); for (const x of [-2.4, -1.3, 2.5]) for (const z of [-1, 1]) wheel(b, x, z, .5, .34); };
const loco = b => { b.set(9, .05, .05, .055).box(0, .5, 0, 16.6, .7, 2.6); b.set(8, .12, .20, .32).box(0, 1.2, 0, 16.4, 2.5, 2.9); b.set(8, .62, .55, .12).box(0, 1.75, 0, 16.5, .35, 2.95); b.set(9, .13, .14, .15).box(0, 3.7, 0, 15.8, .45, 2.4).box(-2, 4.1, 0, 6, .3, 1.6); b.set(4, ...GLASS).box(7.9, 2.45, 0, .7, .85, 2.5).box(7.0, 2.5, 0, 1.2, .7, 2.98); for (let i = 0; i < 6; i++) for (const z of [-.75, .75]) wheel(b, -6.3 + (i > 2 ? 3.8 : 0) + i * 1.8, z, .52, .16); };
const hopper = b => { b.set(9, .05, .05, .055).box(0, .7, 0, 13, .4, 2.0); b.set(8, 1, 1, 1); b.quad([-5.8, 1.9, 1.5], [5.8, 1.9, 1.5], [6.2, 4.1, 1.5], [-6.2, 4.1, 1.5]).quad([5.8, 1.9, -1.5], [-5.8, 1.9, -1.5], [-6.2, 4.1, -1.5], [6.2, 4.1, -1.5]).quad([5.8, 1.9, 1.5], [5.8, 1.9, -1.5], [6.2, 4.1, -1.5], [6.2, 4.1, 1.5]).quad([-5.8, 1.9, -1.5], [-5.8, 1.9, 1.5], [-6.2, 4.1, 1.5], [-6.2, 4.1, -1.5]); b.quad([-4.4, 1.1, .8], [4.4, 1.1, .8], [5.8, 1.9, 1.5], [-5.8, 1.9, 1.5]).quad([4.4, 1.1, -.8], [-4.4, 1.1, -.8], [-5.8, 1.9, -1.5], [5.8, 1.9, -1.5]); b.set(8, .8, .8, .8).box(0, 4.05, 0, 12.4, .3, 2.6).box(0, 4.35, 0, 11, .12, .7); for (let i = -5; i <= 5; i += 1.25) b.set(8, .85, .85, .85).box(i, 1.9, 0, .12, 2.15, 3.08); for (const x of [-5, -3.4, 3.4, 5]) for (const z of [-.75, .75]) wheel(b, x, z, .48, .15); };
const coach = b => { b.set(9, .05, .05, .055).box(0, .6, 0, 23, .6, 2.4); b.set(8, .06, .16, .34).box(0, 1.2, 0, 24, 1.15, 3.0); b.set(8, .06, .16, .34).box(0, 3.2, 0, 24, .5, 3.0); b.set(8, .66, .56, .10).box(0, 2.28, 0, 24.02, .14, 3.03); b.set(6, .16, .17, .18).box(0, 2.42, 0, 23.6, .8, 2.98); b.set(9, .34, .35, .36).box(0, 3.7, 0, 23.8, .35, 2.5); for (const x of [-9.2, -6.8, 6.8, 9.2]) for (const z of [-.75, .75]) wheel(b, x, z, .48, .15); };
const combine = b => { b.set(8, .50, .055, .035).box(-.6, 1.3, 0, 5.4, 2.1, 2.8); b.set(8, .46, .05, .03).box(-1.6, 3.4, 0, 2.6, .6, 2.4); b.set(4, ...GLASS).box(2.5, 2.4, 0, 1.6, 1.6, 2.0); b.set(8, .62, .62, .60).box(2.4, 4.0, 0, 1.9, .16, 2.2); b.set(8, .52, .42, .06).box(4.7, .35, 0, 1.3, .8, 6.6); b.set(9, .30, .24, .10).beam([5.2, 1.35, -3.1], [5.2, 1.35, 3.1], .7, .7); b.set(8, .40, .05, .03).beam([3.2, 1.3, 0], [4.4, .8, 0], 1.1, .6).beam([-.6, 3.2, 1.6], [-3.6, 3.5, 2.2], .28, .28); for (const z of [-1.5, 1.5]) { wheel(b, 1.5, z, .92, .6); wheel(b, -2.6, z * .8, .55, .4); } };
const tractor = b => { b.set(8, .09, .25, .46).box(1.1, .95, 0, 2.6, .85, .95); b.set(4, ...GLASS).box(-.8, 1.7, 0, 1.4, 1.15, 1.4); b.set(8, .09, .25, .46).box(-.8, 2.85, 0, 1.6, .14, 1.6).box(-.8, 1.0, 0, 1.5, .75, 1.3); b.set(9, .06, .06, .06).box(1.6, 1.8, .3, .1, .9, .1); for (const z of [-.95, .95]) { wheel(b, -.9, z, .85, .45); wheel(b, 1.7, z * .85, .52, .3); } b.set(9, .30, .06, .04).beam([-1.7, .75, 0], [-4.8, .6, 0], .16, .16); for (let i = 0; i < 6; i++) b.beam([-2.3 - i * .46, .65, -1.1 + i * .44], [-2.5 - i * .46, .05, -1.0 + i * .44], .1, .34); };
const cow = b => { b.set(8, 1, 1, 1); ell(b, 0, 1.02, 0, .82, .37, .32); ell(b, .55, 1.12, 0, .36, .34, .26); ell(b, 1.12, 1.05, 0, .30, .17, .15); b.beam([.75, 1.2, 0], [1.05, 1.12, 0], .24, .26); for (const x of [-.55, .52]) for (const z of [-.18, .18]) b.box(x, 0, z, .13, .82, .13); b.set(8, .75, .75, .72); ell(b, -.12, .93, .11, .36, .22, .24); b.set(9, .45, .42, .35); for (const z of [-1, 1]) b.beam([1.02, 1.2, z * .1], [1.05, 1.36, z * .2], .035, .035); b.set(8, .9, .9, .9).beam([-.80, 1.15, 0], [-.88, .5, 0], .05, .05); };
const goat = b => { b.set(8, 1.9, 1.9, 1.8); ell(b, 0, .52, 0, .38, .17, .15, 8); b.beam([.28, .6, 0], [.46, .86, 0], .11, .13); ell(b, .52, .88, 0, .14, .08, .07, 8); for (const x of [-.24, .24]) for (const z of [-.08, .08]) b.box(x, 0, z, .055, .42, .055); };
const goose = b => { b.set(8, 1.9, 1.9, 1.85); ell(b, 0, .30, 0, .30, .16, .15, 8); b.beam([.2, .36, 0], [.32, .66, 0], .07, .07); ell(b, .36, .69, 0, .08, .055, .05, 6); b.set(9, .55, .25, .03).box(.45, .66, 0, .09, .035, .04); };
const bale = b => { b.set(9, .50, .39, .19).pushM(new THREE.Matrix4().compose(V3(0, .68, 0), new THREE.Quaternion().setFromAxisAngle(V3(1, 0, 0), Math.PI / 2), V3(1, 1, 1))).lathe(0, 0, [[0, -.6], [.70, -.6], [.70, .6], [0, .6]], 18).pop(); };

// ------------------------------------------------------------------ road traffic
const B = 1280, near = new Map(), ends = new Map(); let ways = [], lights;
function buildRoadIndex() {
  const P = roads.P; roads.list.forEach((r, i) => { if (r.c > 5 || r.k < 2) return; let L = 0; const s = [0]; for (let j = 1; j < r.k; j++) { L += Math.hypot(P[(r.off + j) * 2] - P[(r.off + j - 1) * 2], P[(r.off + j) * 2 + 1] - P[(r.off + j - 1) * 2 + 1]); s.push(L); } if (L < 6) return; const w = { r, s, L, id: ways.length }; ways.push(w); const seen = new Set(); for (let j = 0; j < r.k; j++) { const k = Math.floor(P[(r.off + j) * 2] / B) + ',' + Math.floor(P[(r.off + j) * 2 + 1] / B); if (!seen.has(k)) { seen.add(k); (near.get(k) || near.set(k, []).get(k)).push(w); } } for (const e of [0, 1]) { const j = e ? r.k - 1 : 0, k = Math.round(P[(r.off + j) * 2]) + ',' + Math.round(P[(r.off + j) * 2 + 1]); (ends.get(k) || ends.set(k, []).get(k)).push([w, e]); } });
}
function at(w, d, o) { const { r, s } = w, P = roads.P; d = clamp(d, 0, w.L); let lo = 0, hi = r.k - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (s[m] <= d) lo = m; else hi = m - 1; } const a = (r.off + lo) * 2, t = (d - s[lo]) / (s[lo + 1] - s[lo] || 1), dx = P[a + 2] - P[a], dz = P[a + 3] - P[a + 1], l = Math.hypot(dx, dz) || 1; o.x = P[a] + dx * t; o.z = P[a + 1] + dz * t; o.dx = dx / l; o.dz = dz / l; return o; }
const Rn = rng(91), N_CARS = 110; const WEIGHT = [9, 8, 7, 5, 3.2, .8];
function spawn(c, cam, fresh) {
  const cx = Math.floor(cam.x / B), cz = Math.floor(cam.z / B), L = []; let sum = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) for (const w of near.get((cx + i) + ',' + (cz + j)) || []) { const k = WEIGHT[w.r.c] * Math.min(w.L, 900); sum += k; L.push(w, k); } if (!L.length) { c.w = null; c.wait = 2; return; }
  for (let t = 0; t < 6; t++) { let q = Rn() * sum, i = 0; while (i < L.length - 2 && (q -= L[i + 1]) > 0) i += 2; const w = L[i], d = Rn() * w.L; at(w, d, c); const r = Math.hypot(c.x - cam.x, c.z - cam.z); if (r > 3000 || (!fresh && r < 700)) continue; c.w = w; c.d = d; c.dir = Rn() < .5 ? 1 : -1; c.v = (w.r.c < 3 ? 19 : w.r.c < 5 ? 14 : 8) * (.8 + Rn() * .4); return; } c.w = null; c.wait = 1;
}
function traffic(dt, cam) {
  const K = kits.car, T = kits.truck, A = lights.geometry.attributes.position; reset(K); reset(T); let li = 0; const night = U.uNight.value > .05;
  for (const c of life.cars) {
    if (!c.w) { if ((c.wait -= dt) < 0) spawn(c, cam, false); if (!c.w) continue; }
    c.d += c.dir * c.v * dt; if (c.d < 0 || c.d > c.w.L) { const P = roads.P, r = c.w.r, j = c.d < 0 ? 0 : r.k - 1, k = Math.round(P[(r.off + j) * 2]) + ',' + Math.round(P[(r.off + j) * 2 + 1]), o = (ends.get(k) || []).filter(q => q[0] !== c.w); if (o.length) { const [w, e] = o[Math.floor(Rn() * o.length)]; c.w = w; c.dir = e ? -1 : 1; c.d = e ? w.L : 0; } else c.dir = -c.dir; }
    at(c.w, c.d, c); if (Math.hypot(c.x - cam.x, c.z - cam.z) > 3400) { c.w = null; c.wait = 0; continue; } const o = Math.min(c.w.r.w * .25, 2) * c.dir, x = c.x - c.dz * o, z = c.z + c.dx * o, an = Math.atan2(c.dz * c.dir, c.dx * c.dir); c.an = c.an === undefined ? an : c.an + Math.atan2(Math.sin(an - c.an), Math.cos(an - c.an)) * Math.min(1, dt * 5); const g = groundY(x, z), y = c.w.r.br || coastDist(x, z) < 1 ? Math.max(g, waterY(x, z) + 1.3) + .35 : g + .05;
    put(c.big ? T : K, x, y, z, c.an, 1, 1, c.big ? 1 + c.t % 5 : 1 + c.t); if (night) { const u = Math.cos(c.an), v = Math.sin(c.an); A.array.set([x + u * 2.3, y + .7, z + v * 2.3, x - u * 2.3, y + .7, z - v * 2.3], li); li += 6; }
  }
  done(K); done(T); lights.visible = night; lights.geometry.setDrawRange(0, li / 3); A.needsUpdate = night;
}
// ------------------------------------------------------------------ railway: join the mapped pieces into through lines
let lines = [];
function buildRails() {
  const R = world.vec.rails.map(l => l.map(p => [p[0], p[1]])), len = l => l.reduce((s, p, i) => i ? s + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0, 0), used = new Set(), order = R.map((_, i) => i).sort((a, b) => len(R[b]) - len(R[a]));
  for (const i0 of order) { if (used.has(i0)) continue; used.add(i0); let L = R[i0].slice(); for (const side of [0, 1]) { for (;;) { const e = L[L.length - 1], q = L[L.length - 2], dx = e[0] - q[0], dz = e[1] - q[1], l = Math.hypot(dx, dz) || 1; let best = .7, bi = -1, bl = null; R.forEach((r, i) => { if (used.has(i)) return; for (const rev of [0, 1]) { const s = rev ? r.slice().reverse() : r; if (Math.hypot(s[0][0] - e[0], s[0][1] - e[1]) > 3) continue; const ux = s[1][0] - s[0][0], uz = s[1][1] - s[0][1], c = (ux * dx + uz * dz) / l / (Math.hypot(ux, uz) || 1); if (c > best) { best = c; bi = i; bl = s; } } }); if (bi < 0) break; used.add(bi); L = L.concat(bl.slice(1)); } L.reverse(); } const s = [0]; for (let i = 1; i < L.length; i++) s.push(s[i - 1] + Math.hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1])); lines.push({ p: L, s, L: s[s.length - 1] }); }
  lines = lines.filter(l => l.L > 6000).sort((a, b) => b.L - a.L); const kinds = [['freight', 26, 14], ['local', 4, 10], ['freight', 34, 13], ['local', 5, 17]]; kinds.forEach(([k, n, v], i) => { const l = lines[i % Math.max(lines.length, 1)]; if (l) life.trains.push({ l, k, n, v, d: l.L * (.15 + .23 * i), dir: i % 2 ? 1 : -1, wait: 0, x: 0, z: 0 }); });
}
function railAt(l, d, o) { d = clamp(d, 0, l.L); let lo = 0, hi = l.p.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (l.s[m] <= d) lo = m; else hi = m - 1; } const a = l.p[lo], b = l.p[lo + 1], t = (d - l.s[lo]) / (l.s[lo + 1] - l.s[lo] || 1); o.x = lerp(a[0], b[0], t); o.z = lerp(a[1], b[1], t); return o; }
const q0 = {}, q1 = {};
function trains(dt, cam) {
  const K = [kits.loco, kits.hopper, kits.coach]; K.forEach(reset); for (const t of life.trains) { const total = t.k === 'local' ? 18 + t.n * 25 : 36 + t.n * 13.6; t.d += t.dir * t.v * dt; if (t.d > t.l.L - 5 || t.d < 5) { t.dir = -t.dir; t.d = clamp(t.d, 6, t.l.L - 6); } railAt(t.l, t.d, q0); t.x = q0.x; t.z = q0.z; t.y = groundY(q0.x, q0.z); t.dist = Math.hypot(q0.x - cam.x, q0.z - cam.z); if (t.dist > 6500 + total) continue;
    let s = 0; const unit = (k, L, br, tint) => { const c = t.d - t.dir * (s + L / 2); s += L; if (c < L || c > t.l.L - L) return; railAt(t.l, c + t.dir * L * .36, q0); railAt(t.l, c - t.dir * L * .36, q1); const x = (q0.x + q1.x) / 2, z = (q0.z + q1.z) / 2; put(k, x, groundY(x, z) + .32, z, Math.atan2(q0.z - q1.z, q0.x - q1.x), 1, br, tint); };
    if (t.k === 'local') { unit(K[0], 17.4, 1, 0); for (let i = 0; i < t.n; i++) unit(K[2], 25, 1, 0); } else { unit(K[0], 17.4, 1, 0); unit(K[0], 17.4, .95, 0); for (let i = 0; i < t.n; i++) unit(K[1], 13.6, .8 + (i * 37 % 11) * .03, 11 + (i * 7 % 5 > 3 ? 1 : 0)); }
    if (t.dist < 2500 && Math.random() < dt * 9) { railAt(t.l, t.d - t.dir * 9, q0); life.dust?.(q0.x, t.y + 5, q0.z, .12); } }
  K.forEach(done);
}
// ------------------------------------------------------------------ fields and meadows: placed from the loaded land tiles
const h2 = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); }; let scanAt = V3(1e9, 0, 0), scanN = -1, scanT = 0;
function scan(cam) {
  const R = 2100, S = 46; for (const k of ['bale', 'cow', 'goat', 'goose']) reset(kits[k]); life.machines.length = 0; const x0 = Math.floor((cam.x - R) / S), z0 = Math.floor((cam.z - R) / S), n = Math.ceil(2 * R / S);
  for (let j = z0; j < z0 + n; j++) for (let i = x0; i < x0 + n; i++) {
    const h = h2(i, j); if (h > .62) continue; const x = (i + .2 + .6 * h2(i + 9, j)) * S, z = (j + .2 + .6 * h2(i, j + 9)) * S; if ((x - cam.x) ** 2 + (z - cam.z) ** 2 > R * R) continue; const t = landAt(x, z); if (!t) continue; const cr = t[1] >> 5;
    if (t[2] === 1 && t[0] < 4 && cr === 0 && h < .013 && farVillage(x, z) < 1900 && coastDist(x, z) > 8) { const m = 5 + Math.floor(h * 1100), kind = h2(i, j + 70) < .8 ? 'cow' : 'goat'; for (let q = 0; q < m; q++) { const cx = x + (h2(q, i) - .5) * 74, cz = z + (h2(j, q) - .5) * 74, l = landAt(cx, cz); if (l && l[2] === 1 && l[0] < 4 && coastDist(cx, cz) > 2) put(kits[kind], cx, groundY(cx, cz), cz, h2(q, i + j) * 6.283, .92 + .16 * h2(q, 5), 1, kind === 'cow' ? 8 + Math.floor(h2(q, j) * 3) : 0); } }
    if (cr === 0 && t[0] < 4 && h < .05 && coastDist(x, z) > 1 && coastDist(x, z) < 26 && farVillage(x, z) < 1200) for (let q = 0; q < 9; q++) { const cx = x + (h2(q, i) - .5) * 14, cz = z + (h2(j, q) - .5) * 14; if (coastDist(cx, cz) > .6) put(kits.goose, cx, groundY(cx, cz), cz, h2(q, i + j) * 6.283, 1); }
  }
  const M = 560; for (let j = Math.floor((cam.z - R) / M); j <= (cam.z + R) / M; j++) for (let i = Math.floor((cam.x - R) / M); i <= (cam.x + R) / M; i++) { const x = (i + h2(i + 3, j)) * M, z = (j + h2(i, j + 3)) * M, t = landAt(x, z); if (!t || t[3] < 14) continue; const cr = t[1] >> 5; if (cr !== 4 && cr !== 5) continue; const a = (t[1] & 31) * Math.PI / 32, c = Math.cos(a), s = Math.sin(a), run = d => { let l = 0; while (l < 700) { const q = landAt(x + c * d * (l + 14), z + s * d * (l + 14)); if (!q || q[3] < 9 || (q[1] >> 5) !== cr) break; l += 12; } return l; }; const u = run(1), v = run(-1); if (u + v < 120) continue; life.machines.push({ x, z, c, s, a, u, v, k: 'tractor', t0: h2(j, i) * 900 }); }
  for (const k of ['bale', 'cow', 'goat', 'goose']) done(kits[k]); life.bales = kits.bale.n; life.cows = kits.cow.n;
}
const villages = []; function farVillage(x, z) { let b = 1e9; for (const p of villages) { const d = (p[0] - x) ** 2 + (p[1] - z) ** 2; if (d < b) b = d; } return Math.sqrt(b); }
function machines(dt) {
  reset(kits.combine); reset(kits.tractor); for (const m of life.machines) { m.t = m.t0 + U.uTime.value; const L = m.u + m.v, v = 2.4, T = L / v, k = Math.floor(m.t / T), f = m.t / T - k, back = k & 1, d = (back ? 1 - f : f) * L - m.v, o = ((k % 9) - 4) * 6.4, x = m.x + m.c * d - m.s * o, z = m.z + m.s * d + m.c * o; m.px = x; m.pz = z; put(kits[m.k], x, groundY(x, z), z, m.a + (back ? Math.PI : 0), 1); if (Math.random() < dt * 5) life.dust?.(x - m.c * (back ? -4 : 4), groundY(x, z) + 1, z - m.s * (back ? -4 : 4), 1); }
  done(kits.combine); done(kits.tractor);
}
export function buildLife(shadowScene) {
  shadowS = shadowScene; mInst = stoneMat(0, true); mDep = stoneDepth(true); pool('car', car, N_CARS); pool('truck', truck, 30); pool('loco', loco, 8); pool('hopper', hopper, 70); pool('coach', coach, 12); pool('combine', combine, 24); pool('tractor', tractor, 24); pool('cow', cow, 420); pool('goat', goat, 160); pool('goose', goose, 420); pool('bale', bale, 2600);
  for (const p of world.vec.places) villages.push(p); buildRoadIndex(); buildRails(); for (let i = 0; i < N_CARS; i++) life.cars.push({ t: Math.floor(Rn() * 7), big: Rn() < .16, w: null, wait: -1, fresh: true });
  lights = addLamps(new Array(N_CARS * 6).fill(0), Array.from({ length: N_CARS * 2 }, (_, i) => i & 1 ? [.55, 2] : [1.0, 1]).flat()); lights.geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
}
export function updateLife(dt, cam) {
  scanT -= dt; if (scanT < 0 && (Math.hypot(scanAt.x - cam.x, scanAt.z - cam.z) > 420 || scanN !== stream.gen)) { scanAt.copy(cam); scanN = stream.gen; scanT = .35; scan(cam); } traffic(dt, cam); trains(dt, cam); machines(dt);
}
