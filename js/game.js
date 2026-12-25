// Game modes: free flight with landmarks, breaking the bridge against the clock, the night raid on the arches, and the menu flight.
import { THREE, U, camera, V3, clamp, damp } from './core.js';
import { surfaceY } from './world.js';
import { SITES } from './landmarks.js';
import { life } from './life.js';
import { setTime, sky } from './sky.js';
import { F, resetFlight, aimDir, mouth, forward, hurt, keys, mouse, pad } from './flight.js';
import { breath, emit, fxOn } from './fx.js';
import { shootFireball, updateShots, breathDamage, shots, fireOn } from './fire.js';
import { bridge, updateBridge, drawBridge, repairBridge, touch, pushOut, downTotal, P } from './bridge.js';
import { air, updateAir, deploy, scare } from './airdef.js';
import { play, audio } from './audio.js';
import { save, store } from './save.js';

export const game = { mode: 'menu', state: 'menu', t: 0, time: 0, targets: [], ui: null, fireCool: 0, fire: 0, roarCool: 0, result: null, bot: null, cine: null, day: false, tl: 0, slowT: 0, charge: 0, see: 0, pal: 0, broken: false };
export const fmt = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`; export const num = n => Math.round(n).toLocaleString('en-US');
export const MEDAL = ['Bronze', 'Silver', 'Gold']; export const AIR = ['Off', 'Light', 'Full']; const KA = [.5, 1, 1.5], LIMIT = 420, RAID = [330, 220, 140], SCORE = [80000, 180000, 320000];

// ------------------------------------------------------------------ setup and scoring
const nv = V3();
export function buildGame() {
  F.solid = p => { if (p.y > 110) return null; const t = touch(p.x, p.y, p.z, 4); if (!t) return null; pushOut(t.i, p.x, p.y, p.z, nv); return { x: nv.x, y: nv.y, z: nv.z, d: 4 - t.d }; };
  fxOn.shake = (d, s) => { F.shake = Math.max(F.shake, clamp(s * 55 / (d + 30), 0, 1.1)); };
  bridge.on.down = (l, m) => { game.fall = (game.fall || 0) + m; game.fallT = .9; game.broken = true; };
  bridge.on.arch = (A, what) => { const n = A.g ? 'railway' : 'road'; if (what === 'warn') { game.ui?.toast(`The ${n} arch is giving way`, 'Keep clear of the falling steel'); return; } if (live()) { game.slowT = 4.5; gain(12000, `The ${n} arch is down`); play.boom(200); } if (game.mode === 'raid' && archesDown()) setTimeout(() => { if (game.mode === 'raid' && archesDown()) finish(true); }, 5200); };
  bridge.on.vehicle = v => gain(v.type === 'tank' ? 200 : v.type === 'loco' ? 500 : 120, v.type === 'loco' ? 'Locomotive destroyed' : null);
  air.onKill = u => { F.ember = Math.min(1, F.ember + .25); F.hp = Math.min(1, F.hp + .06); gain({ gun: 500, sam: 1200, radar: 1000, light: 200 }[u.type], `${u.name} destroyed`); };
  fireOn.land = (p, n) => { if (n > 0) wake(); };
}
const live = () => game.state === 'play', archesDown = () => bridge.arch.every(a => a.state === 2);
function wake() { if (!live()) return; game.broken = true; if (!air.hold) return; air.hold = false; if (air.level) game.ui?.toast('The air defence is awake', 'Fly low over the water to shake off missiles'); }
function gain(p, name) { if (!live()) return; const s = game.mode === 'break'; if (s) { game.combo = game.comboT > 0 ? Math.min(game.combo + 1, 10) : 1; game.comboT = 7; const q = p * game.combo * KA[air.level]; game.score += q; if (name) game.ui?.toast(name, `+${num(q)}${game.combo > 1 ? `  chain \u00d7${game.combo}` : ''}`); } else if (name) game.ui?.toast(name, ''); }
const clearAll = () => { shots.length = 0; game.targets = []; game.works = 0; game.fire = 0; game.bot = null; F.botW = F.botB = F.botS = false; game.cine = null; game.result = null; F.control = true; U.uMist.value = 0; game.hourTo = null; game.slowT = 0; game.charge = 0; game.fall = 0; game.fallT = 0; if (game.broken) { repairBridge(); game.broken = false; } };
export function setHour(h) { setTime(h); game.hour = h; }
export const SKIES = [['Clear', .28, 0], ['Broken cloud', .45, 0], ['Heavy cloud', .66, 0], ['Sea fog', .40, .0042]]; export function setSkyKind(i) { const s = SKIES[i]; U.uCloudP.value.x = s[1]; game.mist = s[2]; U.uMist.value = s[2]; sky.hazeK = i === 0 ? .8 : i === 3 ? 1.6 : 1; setTime(sky.hour); }
export function repair() { repairBridge(); deploy(save.set.aa); air.hold = game.mode === 'free'; game.broken = false; }
// off, night vision, thermal imager; the palettes are white hot, black hot and iron
export function setSee(n) { game.see = n; U.uSee.value = n < 2 ? n : 2 + game.pal; if (live()) play.see?.(n); } export const SEE = ['', 'Night vision', 'Thermal']; export const PALETTE = ['white hot', 'black hot', 'iron'];

export function start(mode) {
  clearAll(); game.mode = mode; game.state = 'play'; game.time = 0; game.score = 0; game.combo = 0; game.comboT = 0; U.uMist.value = game.mist || 0; F.view = game.view || 0; deploy(save.set.aa); air.hold = true; if (mode !== 'raid' && game.see === 1 && mode !== game.last) setSee(0); game.last = mode;
  if (mode === 'free') { resetFlight(-1200, 90, -3400, .62, 60); setHour(save.time); setSkyKind(save.sky); }
  if (mode === 'break') { const p = { x: -3100, z: -3300 }; resetFlight(p.x, 120, p.z, 0, 60); aimFrom(p, -2800, -950); setHour(save.time); setSkyKind(save.sky); air.hold = false; game.ui?.banner('Break the Bridge', `${Math.round(LIMIT / 60)} minutes. Every metre in the water counts`); }
  if (mode === 'raid') { const p = { x: -900, z: -4200 }; resetFlight(p.x, 90, p.z, 0, 60); aimFrom(p, -2690, -950); setHour(23.2); setSkyKind(1); air.hold = false; game.ui?.banner('Night Raid', 'Drop both arches. N switches night vision and the thermal imager'); }
  F.hp = 1; audio.state.menu = 0; game.ui?.begin(mode);
}
const aimFrom = (p, x, z) => { F.yaw = F.ay = Math.atan2(-(x - p.x), -(z - p.z)); };
export function toMenu() { clearAll(); setSee(0); game.mode = 'menu'; game.state = 'menu'; deploy(save.set.aa); air.hold = true; F.control = false; resetFlight(-3500, 95, -1500, .3, 55); setHour(save.time); setSkyKind(save.sky); game.bot = tourBot; game.cine = cineMenu; game.shot = -1; audio.state.menu = 1; }
const medal = (t, par) => t <= par[2] ? 3 : t <= par[1] ? 2 : t <= par[0] ? 1 : 0;
function finish(win) {
  if (game.state !== 'play') return; game.state = 'end'; F.control = false; game.charge = 0; const r = { win, mode: game.mode, rows: [] }, down = downTotal();
  if (game.mode === 'raid') { const t = game.time; r.title = win ? 'Both arches are down' : 'You fell to the guns'; r.medal = win ? medal(t, RAID) : 0; r.big = fmt(t); r.rec = win && (!save.raid || t < save.raid); if (r.rec) save.raid = t; r.rows = [['Air defence', `${AIR[air.level]}, ${air.kills} destroyed`], ['In the water', `${num(down)} m`], ['Best', save.raid ? fmt(save.raid) : 'none'], ['Gold', fmt(RAID[2])]]; if (win) game.works = 16; }
  if (game.mode === 'break') { const s = Math.round(game.score); r.title = win ? 'Time is up' : 'You fell to the guns'; r.big = num(s); r.medal = SCORE.filter(q => s >= q).length; r.rec = s > (save.break || 0); if (r.rec) save.break = s; r.rows = [['In the water', `${num(down)} m of ${num(bridge.total)} m`], ['Arches', `${bridge.arch.filter(a => a.state === 2).length} of 2`], ['Air defence', `${AIR[air.level]}, ${air.kills} destroyed`], ['Best score', num(save.break || 0)], ['Gold', num(SCORE[2])]]; }
  store(); game.bot = tourBot; air.hold = true; game.cine = cineEnd; game.endT = 0; game.result = r; setTimeout(() => { if (game.result === r) game.ui?.result(r); }, win && game.mode === 'raid' ? 4200 : 1300);
}

// ------------------------------------------------------------------ autopilots and cinematic cameras
export function tourBot(f) { // wide circles around the arches
  const cx = -2680, cz = -950, R = 780, a = Math.atan2(f.pos.z - cz, f.pos.x - cx) + .55, x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R; f.ay = Math.atan2(-(x - f.pos.x), -(z - f.pos.z)); const h = 112 + 14 * Math.sin(game.t * .13); f.ap = clamp((h - f.pos.y) / 170, -.4, .6); f.botW = Math.sin(game.t * .23) > .2; f.botB = false; f.botS = false; }
const cp = V3(), ct = V3(), cm = new THREE.Matrix4(), up = V3(0, 1, 0); let shotT = 0, fix = V3();
const SHOTS = [[7.5, (o, p, t) => o.set(15, 3.6, -2 + t * .6)], [7, (o, p, t) => o.set(-8 - t * .4, 1.5, -21)], [6.5, null], [8, (o, p, t) => o.set(6 - t, 5.5, 21)], [7, (o, p, t) => o.set(-19, -2.5, 6 - t)], [6.5, null]];
function cineMenu(cam, dt) {
  shotT -= dt; if (game.shot < 0 || shotT <= 0) { game.shot = (game.shot + 1) % SHOTS.length; shotT = SHOTS[game.shot][0]; game.shotAge = 0; if (!SHOTS[game.shot][1]) { fix.copy(F.pos).addScaledVector(F.vel, 2.6); fix.x += 26 * Math.cos(F.yaw); fix.z -= 26 * Math.sin(F.yaw); fix.y = Math.max(F.pos.y - 16, surfaceY(fix.x, fix.z) + 5); } }
  game.shotAge += dt; const f = SHOTS[game.shot][1]; if (f) { f(cp, 0, game.shotAge); const c = Math.cos(F.yaw), s = Math.sin(F.yaw), x = cp.x * c + cp.z * s, z = -cp.x * s + cp.z * c; cp.set(F.pos.x + x, F.pos.y + cp.y, F.pos.z + z); } else cp.copy(fix); const g = surfaceY(cp.x, cp.z) + 2; cp.y = Math.max(cp.y, g); cam.position.copy(cp); ct.copy(F.pos); const w = innerWidth > 900 && game.state === 'menu' ? 1 : 0; cm.lookAt(cp, ct, up); cam.quaternion.setFromRotationMatrix(cm); cam.rotateY(w * .20); cam.fov = 46; cam.updateProjectionMatrix();
}
function cineEnd(cam, dt) { game.endT += dt; const a = F.yaw + 2.5 + game.endT * .10, r = 26; cp.set(F.pos.x + Math.sin(a) * r, F.pos.y + 5, F.pos.z + Math.cos(a) * r); const g = surfaceY(cp.x, cp.z) + 3; cp.y = Math.max(cp.y, g); cam.position.lerp(cp, 1 - Math.exp(-dt * 3)); cam.position.addScaledVector(F.vel, dt); cm.lookAt(cam.position, F.pos, up); const q = new THREE.Quaternion().setFromRotationMatrix(cm); cam.quaternion.slerp(q, 1 - Math.exp(-dt * 5)); }

// ------------------------------------------------------------------ aiming and controls
const dir = V3(), tmp = V3(), hitP = V3();
export function look(range) { // first thing under the reticle: a part of the bridge, water or ground
  const v = F.back > .5 ? forward : aimDir, c = camera.position; for (let L = 14; L < range; L += L < 200 ? 5 : 9) { hitP.copy(c).addScaledVector(v, L); if (hitP.y < 100 && touch(hitP.x, hitP.y, hitP.z, 2)) return { L, part: true }; if (hitP.y < 1 || L % 3 < 1 && hitP.y < 200 && hitP.y < surfaceY(hitP.x, hitP.z)) return { L, part: false }; } return { L: range, part: false };
}
function lead(p, out) { // direction that makes a fireball pass through a point
  out.copy(p).sub(mouth); const D = out.length(), t = D / Math.max(90, 185 + .65 * F.vel.dot(out) / D); out.divideScalar(t).addScaledVector(F.vel, -.65); out.y += 3.5 * t; return out.normalize(); }
function aim(range = 900) {
  const v = F.back > .5 ? forward : aimDir; let b = .05, best = null; if (range > 200) for (const u of air.units) { if (!u.on || u.dead) continue; dir.copy(u.p).sub(camera.position); dir.y += 1.5; const L = dir.length(); if (L > range) continue; const a = Math.acos(clamp(dir.dot(v) / L, -1, 1)); if (a < b) { b = a; best = u.p; } } if (best) return lead(tmp.copy(best).setY(best.y + 1.5), V3()); const h = look(range); hitP.copy(camera.position).addScaledVector(v, h.L); if (range > 200) return lead(hitP, V3()); return hitP.sub(mouth).normalize().clone();
}
const canFire = () => game.fireCool <= 0 && F.ember > .10 && F.control;
export function press(code) {
  if (code === 'KeyN' && !game.ui?.busy()) { setSee((game.see + 1) % 3); game.ui?.seen?.(); return true; } if (code === 'KeyB' && !game.ui?.busy()) { if (game.see !== 2) return true; game.pal = (game.pal + 1) % 3; setSee(2); game.ui?.seen?.(); return true; }
  if (game.state !== 'play') return false; if (code === 'Mouse2' || code === 'KeyG' || code === 'Pad:ball') { if (canFire()) game.charge = .001; return true; }
  if (code === 'KeyR' || code === 'Pad:roar') { if (game.roarCool <= 0) { game.roarCool = 7; F.roar = 1.9; play.roar(); F.shake = .5; scare(); for (const s of life.trains) if (s.dist < 1500) setTimeout(() => play.horn(s.dist), 1500 + Math.random() * 1200); } return true; }
  if (code === 'KeyC' || code === 'Pad:view') { F.view = game.view = (F.view + 1) % 3; return true; } return false;
}
function release() { const k = game.charge < .4 ? 0 : clamp(game.charge / 1.3, 0, 1); game.charge = 0; if (F.ember < .10) return; F.ember = Math.max(0, F.ember - .10 - .38 * k); game.fireCool = .30; shootFireball(mouth, aim(1600), F.vel, k); F.shake = Math.max(F.shake, .18 + k * .3); game.puff = .22; }

// ------------------------------------------------------------------ per-frame logic
export function updateGame(dt) {
  game.t += dt; game.fireCool -= dt; game.roarCool -= dt; game.puff = Math.max(0, (game.puff || 0) - dt); game.comboT -= dt; const on1 = live(), lf = U.uFire.value;
  if (game.charge > 0) { const held = (mouse.r || keys.KeyG || pad.b.ball) && F.control && on1; if (held) { game.charge = Math.min(game.charge + dt, 1.3); if (game.charge > .3) { const k = game.charge / 1.3; for (let i = 0; i < 2; i++) emit(0, mouth.x + (Math.random() - .5) * k, mouth.y + (Math.random() - .5) * k, mouth.z + (Math.random() - .5) * k, F.vel.x, F.vel.y + 1, F.vel.z, .14, .3 + k * .8, .7 + k * 1.2, { drag: 0, a: .9 }); lf.set(mouth.x, mouth.y, mouth.z, 500 * k / sky.exposure); } } else release(); }
  const hold = on1 && F.control && (mouse.l || keys.KeyF || pad.b.fire) && !game.ui?.busy(); if (F.ember < .02) game.choke = true; if (F.ember > .18) game.choke = false; const on = hold && !game.choke; F.fire = damp(F.fire, on || game.puff > 0 ? 1 : 0, on ? 14 : 8, dt); audio.state.fire = on ? 1 : 0; if (on) { const d = aim(120); breath(mouth, d, F.vel, dt, 1); if (breathDamage(mouth, d, dt) > 0) wake(); lf.set(mouth.x + d.x * 13 + F.vel.x * .02, mouth.y + d.y * 13, mouth.z + d.z * 13, damp(lf.w, 1500 / sky.exposure * (.85 + Math.random() * .3), 14, dt)); } else if (!(game.charge > .3)) lf.w = damp(lf.w, 0, 9, dt);
  F.under = false; if (F.pos.y < 46) for (const h of [9, 19, 29]) if (!F.under && touch(F.pos.x, F.pos.y + h, F.pos.z, 5.5)) F.under = true; air.under = F.under;
  updateShots(dt); updateBridge(dt); updateAir(dt, F, on1 && !godmode ? hurt : () => {}, on1);
  if (game.fallT > 0) { game.fallT -= dt; if (game.fallT <= 0 && game.fall > 0) { const m = game.fall; game.fall = 0; gain(m * 12, `${Math.round(m)} m ${game.mode === 'free' && m > 300 ? 'of the bridge ' : ''}down`); } }
  const T = game.targets; T.length = 0; if (on1) { game.time += dt; if (game.mode === 'free') free(dt, T); if (game.mode === 'raid') for (const A of bridge.arch) if (A.state < 2) { const p = tmpA[A.g] ||= archTop(A); T.push({ p, n: A.g ? 'Railway arch' : 'Road arch', c: 'fire', d: p.distanceTo(F.pos), main: true }); } if (game.mode === 'break' && game.time >= LIMIT) finish(true); if (F.hp <= 0) { if (game.mode === 'free' && !air.level) F.hp = .3; else if (game.mode === 'free') { F.hp = 1; F.pos.y += 60; air.hold = true; for (const m of air.missiles) m.t = 99; game.ui?.toast('Shot down', 'The guns hold their fire until you strike again'); const a = Math.atan2(F.pos.x + 2680, F.pos.z + 950); resetFlight(F.pos.x + Math.sin(a) * 2600, 160, F.pos.z + Math.cos(a) * 2600, a, 60); } else finish(game.mode === 'raid' && archesDown()); } if (game.mode === 'break' || !air.hold) for (const u of air.units) if (u.on && !u.dead && u.type !== 'light') { const d = u.p.distanceTo(F.pos); if (d < 1500 && T.length < 9) T.push({ p: u.tp ||= u.p.clone().setY(u.p.y + 5), n: '', c: 'foe', d }); } }
  if (on1 && air.warn) T.push({ p: air.warn.p, n: '', c: 'msl', d: air.warn.d, main: true });
  if (game.works > 0) { game.works -= dt; if (Math.random() < dt * 3.2) firework(); } drawBridge(camera.position); game.limit = LIMIT;
  const ten = !on1 ? 0 : air.warn ? 1 : !air.hold && air.level && air.shells > 0 ? .9 : game.mode !== 'free' ? .65 : 0; audio.state.tension = damp(audio.state.tension, ten, .6, dt); audio.state.speed = F.speed; audio.state.alt = F.alt; audio.state.skim = F.skim; const w = air.warn; game.beep = (game.beep || 0) - dt; if (on1 && (w || air.lock > .1) && game.beep < 0) { game.beep = w ? clamp(w.d / 2200, .09, .5) : .7; play.warn?.(w ? 1 : 0); }
}
let godmode = false; export const god = v => { godmode = v; }; const tmpA = {}, archTop = A => { const i = A.ribs[0][10], j = A.ribs[1][10]; return V3((P.x[i] + P.x[j]) / 2, P.y[i] - 8, (P.z[i] + P.z[j]) / 2); };
function free(dt, T) {
  for (const s of SITES) { const d = Math.hypot(s.x - F.pos.x, s.z - F.pos.z), k = save.seen.includes(s.id); if (!k) T.push({ p: tmp2(s), n: s.n, c: 'site', d }); if (!k && d < (s.r || 330) && F.pos.y < s.y + 420) { save.seen.push(s.id); store(); play.chime(save.seen.length); setTimeout(() => play.chime(save.seen.length + 4), 160); game.ui?.card(s, save.seen.length); if (save.seen.length === SITES.length) { game.works = 20; game.ui?.toast('Every landmark found', 'Both shores of the strait know your wings'); } } }
  T.sort((a, b) => a.d - b.d); T.length = Math.min(T.length, 4); if (game.day) { game.hour = (game.hour + dt / 60) % 24; game.tl += dt; if (game.tl > .12) { game.tl = 0; setTime(game.hour); } }
}
const pv = {}; const tmp2 = s => pv[s.id] ||= V3(s.x, s.y + 12, s.z);
function firework() { const a = Math.random() * 6.283, r = 260 + Math.random() * 420, x = F.pos.x + forward.x * 420 + Math.cos(a) * r, z = F.pos.z + forward.z * 420 + Math.sin(a) * r, y = F.ground + 150 + Math.random() * 170, h = Math.random(), n = 80, v = 42 + Math.random() * 26; for (let i = 0; i < n; i++) { const u = 1 - 2 * (i + .5) / n, t = i * 2.39996, q = Math.sqrt(1 - u * u), k = v * (.9 + Math.random() * .2); emit(6, x, y, z, Math.cos(t) * q * k, u * k + 6, Math.sin(t) * q * k, 2.2 + Math.random() * .8, 3.6, 1.2, { drag: 1.1, g: 9, hue: h + (i % 5 === 0 ? .12 : 0) }); } play.boom(camera.position.distanceTo(tmp.set(x, y, z)) * .8); }
