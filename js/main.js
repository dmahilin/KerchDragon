// Boot sequence and main loop.
import { THREE, U, Q, renderer, camera, scene, fxScene, progress, V3, damp, clamp } from './core.js';
import { loadWorld, loadRoads, buildTerrain, updateTerrain, updateRoads, updateTiles, groundY, surfaceY, coastDist, waterY, stream, roadGlsl, roadU, world } from './world.js';
import { buildWater } from './water.js';
import { initLane } from './lane.js';
import { loadCity, updateCity, updateWires, buildLamps } from './city.js';
import { buildLandmarks, clearSites, SITES } from './landmarks.js';
import { buildPlants, updatePlants } from './plants.js';
import { buildLife, updateLife, life } from './life.js';
import { buildTrees, updateTrees, buildGulls, updateGulls, gulls, nature } from './nature.js';
import { buildFx, updateFx, breath, explosion, splash, emit } from './fx.js';
import { shots } from './fire.js';
import { buildBridge, bridge, damage, P, repairBridge, touch } from './bridge.js';
import { buildAir, buildAirFx, addMissiles, air, deploy } from './airdef.js';
import { buildShips, updateShips, ships } from './ships.js';
import { sky, setTime } from './sky.js';
import { bakeCloudNoise, cloudU } from './clouds.js';
import { loadDragon, dragon, setSkin } from './dragon.js';
import { renderFrame, resize, shadowScene, dragonShadow, shadowFocus, grade, stats } from './post.js';
import { F, initInput, updateFlight, updateCamera, resetFlight, keys, mouse } from './flight.js';
import { game, buildGame, updateGame, press as gamePress, toMenu, start, tourBot, setHour, setSee, god, look } from './game.js';
import { buildHud, chartReady, updateHud, show, press as hudPress, lock, lockChanged, pause, hud, quality, apply, act, QUAL } from './hud.js';
import { play, updateAudio, audio, initAudio } from './audio.js';
import { save, store } from './save.js';

const $ = s => document.querySelector(s), paint = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
const fail = m => { const e = $('#loadmsg'); if (e) { e.textContent = m; $('#loadbar').parentNode.hidden = true; } };
async function boot() {
  if (!renderer.getContext()) throw new Error('WebGL2 is not available');
  document.body.replaceChild(renderer.domElement, $('#c')); progress.set(25); progress.cb = (k, l) => { $('#loadbar').style.width = (k * 100).toFixed(0) + '%'; if (l) $('#loadmsg').textContent = l; };
  const step = async (l, f) => { progress.add(0, l); await paint(); await f(); progress.add(1); };
  const chart = chartReady(); await loadWorld(); clearSites(); initLane(); await step('Gathering clouds', bakeCloudNoise); await loadRoads(); await step('Shaping the hills', () => { buildTerrain(shadowScene); buildWater(); }); await loadCity(shadowScene); await step('Building the towns', buildLamps); await loadDragon([dragonShadow]);
  await step('Raising the lighthouses', () => buildLandmarks(shadowScene)); await step('Setting the spans on their piers', () => { buildBridge(shadowScene, () => { buildAir(); addMissiles(); }); buildShips(shadowScene); }); await step('Planting the vineyards', () => { buildPlants(roadGlsl, roadU); buildTrees(shadowScene); }); await step('Waking the shore', () => { buildLife(shadowScene); buildFx(); buildAirFx(); buildGulls(); buildGame(); }); life.dust = (x, y, z, k) => { if (Math.hypot(x - camera.position.x, z - camera.position.z) < 1400) emit(1, x, y, z, 1.5 + Math.random(), 1.2, Math.random() - .5, 5, 1.6, 9, { drag: .5, a: .20 * k }); }; await chart;
  setSkin(save.skin); buildHud(); Object.assign(Q, QUAL[save.set.quality] || QUAL.high); hud.scale = Q.scale; resize(); addEventListener('resize', () => { dirty = true; }); apply();
  const cv = renderer.domElement; initInput(cv, { press, click: () => { if (game.state === 'play' && !game.paused) lock(); }, lock: lockChanged }); F.ev = (k, a) => { if (k === 'thud' || k === 'hurt') play.hit(); };
  toMenu(); await step('Lighting the sky', async () => { emit(0, 0, -900, 0, 0, 0, 0, .1, .1, .1); renderer.compile(scene, camera); renderer.compile(fxScene, camera); frame(performance.now()); await paint(); }); await step('Growing the gardens', async () => { const t0 = performance.now(); while (performance.now() - t0 < 9000 && (stream.pend > 0 || nature.pend > 0)) await paint(); });
  show('menu'); $('#load').classList.add('off'); setTimeout(() => $('#load').remove(), 1000); window.ready = true; document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
}
function press(c) { initAudio(); if (gamePress(c)) return; if (c === 'KeyT' && game.mode === 'free' && game.state === 'play') return; hudPress(c); }
let fresh = 6, dirty = false, last = 0, t = 0, fade = 0, fpsT = 0, fpsN = 0, slow = 0, good = 0, hornT = 9, birdT = 3, dogT = 4, slow1 = 1; const f3 = V3();
// Keep at most three frames queued on the GPU: a longer queue shows up as a 60 ms hitch several times a second.
const gl = renderer.getContext(), fences = [];
function gpuBusy() {
  while (fences.length && gl.clientWaitSync(fences[0], 0, 0) !== gl.TIMEOUT_EXPIRED) gl.deleteSync(fences.shift());
  return fences.length > 2;
}
function frame(now) {
  requestAnimationFrame(frame); if (gpuBusy()) return; if (dirty) { dirty = false; resize(); } const raw = Math.min((now - last) / 1000, .25); last = now; if (game.slowT > 0 && !game.paused) game.slowT -= raw; slow1 = damp(slow1, game.slowT > 0 ? .34 : 1, 5, raw); const dt = game.paused ? 0 : Math.min(raw, .05) * (window.warp || slow1); t += dt; U.uTime.value = t; U.uCloudOff.value.set(t * 9, t * 5);
  if (hud.jump) { const j = hud.jump; hud.jump = null; resetFlight(j.x, j.y, j.z, j.a, 60); fade = 0; fresh = 3; cloudU.uReset.value = 1; } if (keys.KeyT && game.mode === 'free' && game.state === 'play' && !game.paused) setHour((game.hour + raw * (keys.ShiftLeft ? -1.6 : 1.6) + 24) % 24);
  if (dt > 0) { for (let n = window.warp > 1 ? Math.ceil(dt / .05) : 1, i = 0; i < n; i++) sim(dt / n); }
  camera.updateMatrixWorld(); camera.matrixWorldInverse.copy(camera.matrixWorld).invert(); const cp = camera.position; updateTiles(cp.x, cp.z, raw); updateTerrain(camera); updateRoads(cp.x, cp.z); updateCity(cp); updateWires(cp); updatePlants(cp); updateTrees(cp, fresh > 0 ? 6 : 2); fresh -= raw; shadowFocus.copy(F.pos); shadowFocus.w = groundY(cp.x, cp.z); updateAudio(raw); updateHud(raw);
  if (fresh > 2.2 && stream.det < 500) fade = 0; else fade = damp(fade, 1, 2.4, raw); grade.uFade.value = game.paused ? .55 : fade; grade.uExp.value = sky.exposure; grade.uGain.value = .95 + U.uNight.value * 5.5; grade.uSat.value = 1.12 - .2 * U.uNight.value; grade.uSpeed.value = clamp((F.speed - 70) / 95, 0, 1) * (F.view === 0 && !game.cine ? 1 : .5) * opt_(); grade.uHurt.value = Math.max(F.hitT, game.state === 'play' && F.hp < .3 ? .4 : 0); renderFrame(raw); fences.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)); gl.flush(); window.frames_ = (window.frames_ || 0) + 1; adapt(raw);
}
const opt_ = () => save.set.shake > 0 ? 1 : 0;
function sim(dt) {
  updateFlight(dt, press, game.bot); updateCamera(dt, game.cine); f3.set(0, 0, -1).applyQuaternion(camera.quaternion); updateGame(dt); updateLife(dt, camera.position); updateShips(dt, camera.position); updateGulls(dt, camera.position, f3); updateFx(dt, camera.position, f3); U.uDragon.value.set(F.pos.x, F.pos.y, F.pos.z, 1);
  if (dragon.flapSound) play.flap(Math.min(1, dragon.flapSound) * (game.state === 'menu' ? .35 : 1)); voices(dt);
  if (F.tuck > .5 && F.speed > 95 || F.boost > 0 && F.speed > 100) for (const s of [-1, 1]) if (Math.random() < dt * 40) { const c = Math.cos(F.yaw), n = Math.sin(F.yaw); emit(3, F.pos.x + c * 9 * s, F.pos.y + Math.sin(F.roll) * 9 * s + .5, F.pos.z - n * 9 * s, F.vel.x * .75, F.vel.y * .75, F.vel.z * .75, .7, .25, 1.0, { drag: .5, a: .22 }); }
}
function voices(dt) { // gulls, dogs, roosters, ship and train horns, each heard from where it is
  const night = U.uNight.value, x = F.pos.x, z = F.pos.z; audio.state.night = night * (coastDist(x, z) > 0 ? 1 : 0); audio.state.shore = clamp(1 - Math.abs(coastDist(x, z)) / 60, 0, 1); birdT -= dt; if (birdT < 0) { birdT = 2.5 + Math.random() * 5; if (night < .4) { let b = 1e9; for (const g of gulls.c) b = Math.min(b, Math.hypot(g.x - x, g.y - F.pos.y, g.z - z)); play.gull(b); } }
  dogT -= dt; if (dogT < 0) { dogT = 2.5 + Math.random() * 6; let b = 1e9, p = null; for (const q of world.vec.places) { const d = Math.hypot(q[0] - x, q[1] - z); if (d < b) { b = d; p = q; } } const r = Math.hypot(Math.max(0, b - 420), F.alt) + Math.random() * 90; if (p) { if (game.hour > 4.3 && game.hour < 8 && Math.random() < .5) play.rooster(r); else play.dog(r); } }
  hornT -= dt; if (hornT < 0) { hornT = 18 + Math.random() * 30; const s = life.trains.filter(q => q.dist < 2200); if (s.length) play.horn(s[0].dist); else { const q = ships.filter(q => q.mode !== 'free' && q.d < 1800); if (q.length) play.horn(q[0].d + 300); } }
}
function adapt(raw) { // keep the frame rate up by scaling the internal resolution
  fpsT += raw; fpsN++; if (fpsT < 1.5) return; const fps = fpsN / fpsT; window.fps_ = fps; fpsT = fpsN = 0; if (!save.set.auto || document.hidden || game.paused || window.warp) return; const full = hud.scale || 1; if (fps < 50) { slow++; good = 0; } else { slow = 0; good = fps > 58 ? good + 1 : 0; } if (slow >= 2 && Q.scale > .55) { Q.scale = Math.max(.5, Q.scale * .86); slow = 0; dirty = true; } else if (good >= 14 && Q.scale < full) { Q.scale = Math.min(full, Q.scale * 1.1); good = 0; dirty = true; }
}
window.G = { F, game, start, act, show, camera, U, stats, sky, setHour, SITES, life, world, stream, nature, surfaceY, coastDist, waterY, scene, shots, tourBot, bridge, damage, P, repairBridge, touch, air, deploy, ships, setSee, god, look, renderer, grade, hud, Q, resize, dragon, explosion, splash, breath, keys, mouse, save, store, quality, groundY, press, audio };
boot().catch(e => { console.error(e); fail(/WebGL/i.test(e.message) ? 'This game needs WebGL2. Turn on hardware acceleration in the browser and reload.' : `The game could not start: ${e.message}`); window.failed = e.message; });
