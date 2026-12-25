// The dragon's weapons: fireballs of growing size and the fire breath, and what they do to the bridge.
import { U, V3 } from './core.js';
import { emit, explosion, blast, splash } from './fx.js';
import { surfaceY, coastDist } from './world.js';
import { roofY } from './city.js';
import { solids } from './landmarks.js';
import { damage, touch } from './bridge.js';
import { air } from './airdef.js';
import { ships } from './ships.js';
import { play } from './audio.js';

export const shots = []; export const fireOn = { land: null };
const cam = p => p.distanceTo(U.uCam.value);
export function shootFireball(p, dir, vel, k = 0) { shots.push({ p: p.clone(), v: dir.clone().multiplyScalar(185 + 40 * k).addScaledVector(vel, .65), l: 7, k }); play.ball(k); }
function strike(s) {
  const p = s.p; for (const m of air.missiles) if (m.on && m.p.distanceTo(p) < 9 + s.k * 10) return { m }; if (p.y < 100 && touch(p.x, p.y, p.z, .9 + s.k)) return { part: true };
  for (const q of ships) if (q.d < 9000 && Math.abs(p.x - q.x) < q.L && Math.abs(p.z - q.z) < q.L && p.y < q.H) { const dx = p.x - q.x, dz = p.z - q.z, c = Math.cos(q.yaw), n = Math.sin(q.yaw), x = dx * c - dz * n, z = dx * n + dz * c; if (Math.abs(x) < q.W / 2 + 1 && Math.abs(z) < q.L / 2) return { wall: true }; }
  const y = surfaceY(p.x, p.z); if (p.y < y) return { water: coastDist(p.x, p.z) < 0 }; if (p.y - y < 60 && p.y < roofY(p.x, p.z)) return { wall: true }; for (const c of solids.cyl) if (Math.hypot(p.x - c[0], p.z - c[1]) < c[2] + 1 && p.y > c[3] && p.y < c[4]) return { wall: true }; return null;
}
function land(s, h) {
  const p = s.p, d = cam(p), k = s.k; if (h.m) h.m.t = 99; if (h.water) { splash(p.x, p.z, 2.2 + k * 3); for (let i = 0; i < 10 + k * 20; i++) emit(3, p.x, p.y + 1, p.z, (Math.random() - .5) * (9 + k * 12), 5 + Math.random() * (8 + k * 14), (Math.random() - .5) * (9 + k * 12), 2.4, 2, 9 + k * 6, { g: -1, a: .7 }); }
  if (h.water && k < .3) explosion(p.x, p.y + .4, p.z, .45); else blast(p.x, p.y + .4, p.z, .75 + k * 1.5); play.boom(d / (1 + k)); const n = damage(p.x, p.y, p.z, 9 + k * 12, 68 + k * 250, .75 + k * .7); fireOn.land?.(p, n, k);
}
export function updateShots(dt) {
  for (let i = shots.length - 1; i >= 0; i--) { const s = shots[i], z = 1 + s.k * 1.7; s.l -= dt; s.v.y -= 7 * dt; const n = Math.max(1, Math.ceil(s.v.length() * dt / 2)); let hit = null; for (let k = 0; k < n && !hit; k++) { s.p.addScaledVector(s.v, dt / n); hit = strike(s); }
    for (let k = 0; k < 2; k++) emit(0, s.p.x - s.v.x * dt * k * .5, s.p.y - s.v.y * dt * k * .5, s.p.z - s.v.z * dt * k * .5, s.v.x * .22 + (Math.random() - .5) * 5, s.v.y * .22 + (Math.random() - .5) * 5, s.v.z * .22 + (Math.random() - .5) * 5, .34 + Math.random() * .2 + s.k * .2, 1.5 * z, 3.4 * z, { drag: 2, g: -3 }); if (Math.random() < .4 + s.k) emit(2, s.p.x, s.p.y, s.p.z, s.v.x * .5 + (Math.random() - .5) * 18, s.v.y * .5 + (Math.random() - .5) * 18, s.v.z * .5 + (Math.random() - .5) * 18, .7, .16, .05, { g: 9 }); if (s.k > .5 && Math.random() < .5) emit(1, s.p.x, s.p.y, s.p.z, 0, 1, 0, 1.8, 1.5, 6, { a: .4 });
    if (hit || s.l < 0) { shots.splice(i, 1); if (hit) land(s, hit); } }
}
const q = V3(); let bt = 0;
export function breathDamage(p, d, dt) { // the cone of the breath in steps; the first thing it meets takes most of the heat
  bt += dt; if (bt < .05) return 0; const t = bt; bt = 0; let n = 0; for (const [r, w] of [[9, 3], [19, 4.5], [31, 6], [45, 7.5], [61, 9], [78, 10]]) { q.copy(p).addScaledVector(d, r); if (q.y > 120) break; for (const m of air.missiles) if (m.on && m.p.distanceTo(q) < w + 4) m.t = 99; const k = damage(q.x, q.y, q.z, w, 95 * t * (1 - r / 130), 1.15 * t * (1 - r / 130)); n += k; if (k > 2) break; } return n;
}
