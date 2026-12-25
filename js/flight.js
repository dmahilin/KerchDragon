// Player input, dragon flight model, collisions and the camera rig.
import { THREE, U, camera, V3, clamp, lerp, damp, smooth, wrapPi, WORLD_W, WORLD_H } from './core.js';
import { surfaceY, coastDist, landAt } from './world.js';
import { roofY } from './city.js';
import { solids } from './landmarks.js';
import { dragon, animateDragon, placeDragon, bonePoint } from './dragon.js';
import { splash, ripple, emit } from './fx.js';

export const opt = { sens: 1, invert: false, fov: 74, shake: 1 };
export const keys = {}; export const pad = { on: false, x: 0, y: 0, lx: 0, ly: 0, b: {}, p: {} };
export const F = { pos: V3(-3500, 95, -1500), vel: V3(), yaw: 0, pitch: 0, roll: 0, speed: 50, ay: 0, ap: 0, turn: 0, climb: 0, vy: 0, stamina: 1, ember: 1, hp: 1, flap: .6, tuck: 0, brake: 0, look: { y: 0, p: 0 }, view: 0, shake: 0, fire: 0, roar: 0, alt: 0, ground: 0, control: true, invul: 0, hitT: 0, boost: 0, ev: null, gust: 0, back: 0, skim: 0, tired: false };
const q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), fwd = V3(), cq = new THREE.Quaternion(), tv = V3(), camPos = V3(), chase = V3(); let chaseInit = false; const mouse = { x: 0, y: 0, l: false, r: false, free: false, cx: 0, cy: 0 }; export { mouse }; // free: pointer lock refused, steer with the visible cursor
export const forward = fwd, aimDir = V3(), mouth = V3();

export function initInput(canvas, hooks) {
  addEventListener('keydown', ev => { if (ev.target.tagName === 'INPUT' || ev.target.tagName === 'SELECT') return; if (!keys[ev.code]) hooks.press(ev.code); keys[ev.code] = true; if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'AltLeft'].includes(ev.code) || (ev.altKey && ev.code !== 'F4' && (mouse.free || document.pointerLockElement === canvas))) ev.preventDefault(); }); // Alt is held in flight, so Alt+D or Alt+F must not open browser menus
  addEventListener('keyup', ev => { keys[ev.code] = false; if (ev.code === 'AltLeft') ev.preventDefault(); }); addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.l = mouse.r = false; });
  canvas.addEventListener('mousedown', ev => { if (document.pointerLockElement !== canvas) { hooks.click?.(); if (!mouse.free) return; } if (ev.button === 0) mouse.l = true; if (ev.button === 2) { mouse.r = true; hooks.press('Mouse2'); } if (ev.button === 1) ev.preventDefault(); });
  addEventListener('mouseup', ev => { if (ev.button === 0) mouse.l = false; if (ev.button === 2) mouse.r = false; }); addEventListener('contextmenu', ev => ev.preventDefault());
  addEventListener('mousemove', ev => { if (document.pointerLockElement === canvas && Math.abs(ev.movementX) < 400) { mouse.x += ev.movementX; mouse.y += ev.movementY; } mouse.cx = ev.clientX / innerWidth * 2 - 1; mouse.cy = ev.clientY / innerHeight * 2 - 1; });
  document.addEventListener('pointerlockchange', () => hooks.lock?.(document.pointerLockElement === canvas));
}
function readPad(press) {
  const g = [...(navigator.getGamepads?.() || [])].find(p => p && p.connected && p.axes.length >= 2); pad.on = !!g; if (!g) { pad.x = pad.y = pad.lx = pad.ly = 0; pad.b = {}; return; } const dz = v => Math.abs(v) < .12 ? 0 : (v - Math.sign(v) * .12) / .88; pad.lx = dz(g.axes[0]); pad.ly = dz(g.axes[1]); pad.x = dz(g.axes[2] || 0); pad.y = dz(g.axes[3] || 0);
  const m = { 0: 'climb', 1: 'ball', 2: 'roar', 3: 'view', 4: 'behind', 5: 'ball', 6: 'brake', 7: 'fire', 8: 'map', 9: 'pause', 10: 'boost' }; const b = {}; g.buttons.forEach((k, i) => { if (m[i] && (k.pressed || k.value > .3)) b[m[i]] = true; }); for (const k in b) if (!pad.b[k]) press('Pad:' + k); pad.b = b;
}
export function resetFlight(x, y, z, yaw, speed = 50) { F.pos.set(x, y, z); F.yaw = F.ay = yaw; F.pitch = F.ap = F.roll = F.turn = F.climb = F.vy = 0; F.speed = speed; F.look.y = F.look.p = 0; F.hp = F.stamina = F.ember = 1; F.shake = 0; F.boost = 0; chaseInit = false; F.tired = false; }
export function hurt(d, x, y, z) { if (F.invul > 0) return; F.hp = Math.max(0, F.hp - d); F.hitT = 1; F.shake = Math.max(F.shake, .5 + d * 2); F.invul = .35; F.since = 0; F.ev?.('hurt', d); }

export function updateFlight(dt, press, bot) {
  readPad(press); const c = F.control, K = c ? keys : {}, P = c ? pad : { lx: 0, ly: 0, x: 0, y: 0, b: {} }; const s = .00175 * opt.sens, inv = opt.invert ? -1 : 1; const free = c && (K.AltLeft || K.KeyE); let mx = mouse.x, my = mouse.y; mouse.x = mouse.y = 0; if (mouse.free && !document.pointerLockElement) { const z = v => Math.sign(v) * Math.max(Math.abs(v) - .08, 0); mx = z(mouse.cx) * 1100 * dt; my = z(mouse.cy) * 800 * dt; } if (!c) mx = my = 0;
  if (free) { F.look.y = clamp(F.look.y - mx * s * 1.4, -2.7, 2.7); F.look.p = clamp(F.look.p - my * s * 1.4 * inv, -1.1, 1.0); } else { F.ay -= mx * s; F.ap -= my * s * inv; const bk = K.KeyQ || P.b.behind ? 1 : 0; F.back = damp(F.back, bk, 9, dt); F.look.y = damp(F.look.y, 0, 7, dt); F.look.p = damp(F.look.p, 0, 7, dt); }
  const kx = (K.KeyD || K.ArrowRight ? 1 : 0) - (K.KeyA || K.ArrowLeft ? 1 : 0), ky = (K.ArrowUp ? 1 : 0) - (K.ArrowDown ? 1 : 0); F.kx = damp(F.kx || 0, kx, 6, dt); F.ky = damp(F.ky || 0, ky, 6, dt);
  F.ay -= (F.kx * 1.05 + (P.lx + P.x * .8) * 1.35) * dt; F.ap += (F.ky * .9 * inv - (P.ly + P.y * .8) * 1.1 * inv * (opt.invert ? 1 : 1)) * dt; if (bot) bot(F, dt);
  F.ap = clamp(F.ap, -1.35, 1.25); const lim = 1.9; let dy = wrapPi(F.ay - F.yaw); if (Math.abs(dy) > lim) { F.ay = F.yaw + Math.sign(dy) * lim; dy = Math.sign(dy) * lim; } const dp = F.ap - F.pitch;
  // ---- energy model
  const want = (K.KeyW || F.botW ? 1 : 0), br = (K.KeyS || P.b.brake || F.botS ? 1 : 0), up = (K.Space || P.b.climb ? 1 : 0); let sprint = (K.ShiftLeft || K.ShiftRight || P.b.boost || F.botB) && !br; if (F.stamina <= 0) F.tired = true; if (F.tired && F.stamina > .25) F.tired = false; if (F.tired) sprint = false;
  F.boost = Math.max(0, F.boost - dt); const dive = smooth(-.22, -.75, F.pitch); F.stamina = clamp(F.stamina + (sprint ? -.155 : up ? -.05 : .105 + dive * .10) * dt, 0, 1); F.ember = clamp(F.ember + (F.fire > .5 ? -.22 : .16) * dt, 0, 1);
  const target = br ? 11 : (sprint ? 118 : want ? 76 : 52) + (F.boost > 0 ? 42 : 0); const g = -9.81 * Math.sin(F.pitch) * 1.15, k = F.speed > target ? (br ? 1.1 : .20 + .10 * Math.max(F.pitch, 0)) : (sprint || F.boost > 0 ? .85 : .55); F.speed += ((target - F.speed) * k + (br ? 0 : g * (F.pitch < 0 ? 1.35 : .75))) * dt; F.speed = clamp(F.speed, 6, 168);
  F.flap = damp(F.flap, clamp((sprint ? .95 : want ? .72 : .26) + F.pitch * .75 + (up ? .6 : 0) + br * .5 + (F.boost > 0 ? .2 : 0) - dive * 1.2, 0, 1), 2.6, dt); F.tuck = damp(F.tuck, dive * (br ? 0 : 1) * .95, 3, dt); F.brake = damp(F.brake, br, 4, dt);
  // ---- steering
  const agile = lerp(1.35, .72, smooth(20, 130, F.speed)) * (1 + br * .35); const tr = clamp(dy * 1.9, -agile, agile); F.turn = damp(F.turn, tr, 3.6, dt); F.yaw = wrapPi(F.yaw + F.turn * dt); F.ay = F.yaw + wrapPi(F.ay - F.yaw); const cr = clamp(dp * 2.1, -1.15, 1.15); F.climb = damp(F.climb, cr, 4.2, dt); F.pitch = clamp(F.pitch + F.climb * dt, -1.35, 1.25);
  const bank = clamp(F.turn * lerp(.55, 1.15, smooth(15, 80, F.speed)), -1.18, 1.18); F.roll = damp(F.roll, bank, 3.4, dt); F.vy = damp(F.vy, up * 17 + (F.speed < 24 && !up ? -(24 - F.speed) * .16 : 0), 2.2, dt);
  e.set(F.pitch, F.yaw, F.roll); q.setFromEuler(e); fwd.set(0, 0, -1).applyQuaternion(q); F.vel.copy(fwd).multiplyScalar(F.speed); F.vel.y += F.vy; F.pos.addScaledVector(F.vel, dt);
  collide(dt); F.since = (F.since || 0) + dt; if (F.since > 5) F.hp = Math.min(1, F.hp + .045 * dt); F.invul = Math.max(0, F.invul - dt); F.hitT = damp(F.hitT, 0, 2.2, dt);
  const out = Math.max(Math.abs(F.pos.x) - WORLD_W / 2 + 2600, Math.abs(F.pos.z) - WORLD_H / 2 + 2600); F.edge = out > 0; if (out > 0) { const a = Math.atan2(F.pos.x, F.pos.z); F.ay = F.yaw + clamp(wrapPi(a - F.yaw), -1.4, 1.4); } if (F.pos.y > 2900) F.ap = Math.min(F.ap, .0);
  F.roar = Math.max(0, F.roar - dt / 1.9);
  const lk = F.look.y + 0; animateDragon(dt, { speed: F.speed, flap: F.flap, tuck: F.tuck, brake: F.brake, turn: F.turn, climb: F.climb, roll: F.roll, fire: F.fire, roar: F.roar > 0 ? Math.sin(Math.min(1, F.roar * 1.15) * Math.PI) : 0, lookYaw: clamp(dy, -1.1, 1.1), lookPitch: clamp(dp, -.7, .7) });
  placeDragon(F.pos, q); bonePoint('head', dragon.points.mouth, mouth);
}
function bump(nx, ny, nz, depth, hard) { F.pos.x += nx * depth; F.pos.y += ny * depth; F.pos.z += nz * depth; const vn = fwd.x * nx + fwd.y * ny + fwd.z * nz; if (vn < -.12) { const ax = fwd.x - nx * vn * 1.25, ay = fwd.y - ny * vn * 1.25, az = fwd.z - nz * vn * 1.25, l = Math.hypot(ax, ay, az) || 1; F.yaw = Math.atan2(-ax / l, -az / l); F.pitch = clamp(Math.asin(ay / l), -1, 1); F.ay = F.yaw; F.ap = F.pitch; if (hard && vn < -.35 && F.speed > 25) { hurt(clamp(-vn * F.speed / 420, .03, .28)); F.speed *= 1 + vn * .55; F.ev?.('thud', -vn); } } }
function collide(dt) {
  const p = F.pos, water = coastDist(p.x, p.z) < 0, base = surfaceY(p.x, p.z); F.ground = base; const wood = (x, z) => { const t = landAt(x, z); return t && (t[2] === 2 || t[2] === 3) ? (t[0] >> 2) * .82 : 0; }; const look = clamp(F.speed * .55, 10, 60), gx = p.x + fwd.x * look, gz = p.z + fwd.z * look, ahead = surfaceY(gx, gz) + wood(gx, gz), need = ahead + 5 - (p.y + fwd.y * look); if (need > 0) { F.ap = Math.max(F.ap, Math.min(F.pitch + need / look * 1.1, .85)); F.pitch += Math.min(need / look, .7) * dt * 1.6; }
  F.alt = p.y - base; F.skim = 0; const minA = water ? 2.3 : 3.4; if (F.alt < minA) { p.y = base + minA; if (F.pitch < 0) F.pitch *= Math.exp(-dt * 9); F.ap = Math.max(F.ap, -.02); if (!water) F.speed = Math.max(F.speed - dt * 20, 22); }
  const top = wood(p.x, p.z) + 1.5, sink = base + top - p.y; if (top > 4 && sink > 0) { p.y += sink * (1 - Math.exp(-dt * 3.2)); if (F.pitch < .1) F.pitch = damp(F.pitch, .12, 4, dt); F.ap = Math.max(F.ap, .03); if (F.speed > 34) F.speed -= dt * 14; F.shake = Math.max(F.shake, .10); } // the closed canopy carries the dragon like a soft floor
  if (water && F.alt < 7.5) { F.skim = smooth(7.5, 2.4, F.alt); const n = F.skim * F.speed / 60; if (Math.random() < n * dt * 26) splash(p.x + (Math.random() - .5) * 5, p.z + 2 + (Math.random() - .5) * 5, .25 + n * .35, F.vel.x, F.vel.z); F.rip = (F.rip || 0) + dt * F.speed; if (F.rip > 7) { F.rip = 0; ripple(p.x, p.z, F.skim * .9); } }
  if (F.alt < 330) { const r = Math.max(roofY(p.x, p.z), roofY(p.x + fwd.x * 9, p.z + fwd.z * 9)); if (r > -1e8 && p.y < r + 3) { const d = r + 3 - p.y; if (d < 7) { p.y += d * (1 - Math.exp(-dt * 14)); if (F.pitch < .1) F.pitch = damp(F.pitch, .12, 6, dt); F.ap = Math.max(F.ap, .04); } else { bump(-fwd.x, .35, -fwd.z, 4, true); } } }
  { const h = F.solid?.(p); if (h) bump(h.x, h.y, h.z, h.d, true); } // the bridge
  for (const s of solids.cyl) { const dx = p.x - s[0], dz = p.z - s[1], r = s[2] + 3.2; if (Math.abs(dx) > r || Math.abs(dz) > r || p.y < s[3] - 1 || p.y > s[4] + 2) continue; const d = Math.hypot(dx, dz) || .01; if (d < r) { if (p.y > s[4] - 3) p.y += (s[4] + 2 - p.y) * Math.min(1, dt * 10); else bump(dx / d, 0, dz / d, r - d, true); } }
  for (const s of solids.seg) { const ax = s[3] - s[0], az = s[5] - s[2], L2 = ax * ax + az * az, t = clamp(((p.x - s[0]) * ax + (p.z - s[2]) * az) / L2, 0, 1), dx = p.x - s[0] - ax * t, dz = p.z - s[2] - az * t; if (dx * dx + dz * dz > (s[6] + 2) ** 2) continue; const y = lerp(s[1], s[4], t), dv = p.y - y, h = s[7] + 2.6; if (Math.abs(dv) < h) bump(0, dv > 0 ? 1 : -1, 0, h - Math.abs(dv), true); }
}
export function updateCamera(dt, cine) {
  const sp = smooth(40, 150, F.speed); F.shake = damp(F.shake, 0, 2.6, dt); const T = U.uTime.value, amp = (F.shake * .05 + sp * .0028 + F.skim * .003 + F.fire * .003) * opt.shake, n = k => Math.sin(T * 31 * k + k * 9) * .6 + Math.sin(T * 47 * k + k * 3) * .4; const fov = opt.fov + sp * 15 + (F.boost > 0 ? 4 : 0); camera.fov = damp(camera.fov, cine ? 50 : fov, 4, dt); camera.updateProjectionMatrix();
  if (cine) { dragon.firstPerson = false; cine(camera, dt); return; } const by = F.back * Math.PI;
  if (F.view === 0) { dragon.firstPerson = true; const b = dragon.bones[dragon.idx.body].t; tv.copy(dragon.eye); tv.y += b.y * .62; tv.z += b.z * .5; if (F.back > .05) tv.y += F.back * .35; tv.applyMatrix4(dragon.root.matrix); camera.position.copy(tv); e.set(F.ap * (1 - F.back * 1.6) + F.look.p - .035 + n(1) * amp - F.climb * .02, F.ay + F.look.y + by + n(1.3) * amp, F.roll * .58 * (1 - F.back * 1.6) + n(.8) * amp * .7); camera.quaternion.setFromEuler(e); }
  else { dragon.firstPerson = false; const near = F.view === 1; e.set(F.ap * .9 + F.look.p, F.ay + F.look.y + by, F.roll * .22); cq.setFromEuler(e); tv.set(0, near ? 4.6 : 7.5, (near ? 17 : 29) + sp * 5).applyQuaternion(cq).add(F.pos); if (!chaseInit) { chase.copy(tv); chaseInit = true; } chase.addScaledVector(F.vel, dt); chase.lerp(tv, 1 - Math.exp(-dt * 7)); const g = surfaceY(chase.x, chase.z) + 2.2; if (chase.y < g) chase.y = g; camera.position.copy(chase); tv.set(0, 2.4, -26).applyQuaternion(cq).add(F.pos); const m = new THREE.Matrix4().lookAt(chase, tv, V3(0, 1, 0)); camera.quaternion.setFromRotationMatrix(m); e.setFromQuaternion(camera.quaternion, 'YXZ'); e.z += F.roll * .22; e.x += n(1) * amp; e.y += n(1.3) * amp; camera.quaternion.setFromEuler(e); }
  aimDir.set(0, 0, -1).applyQuaternion(camera.quaternion);
}
