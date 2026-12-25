// Progress and settings kept in localStorage.
const KEY = 'kerch-dragon-1'; const def = { seen: [], break: 0, raid: 0, skin: 0, time: 19.2, sky: 1, hints: 0, set: { quality: 'high', scale: 1, fov: 74, sens: 1, invert: false, shake: 1, vol: .8, music: .55, auto: true, aa: 1 } };
let s; try { const j = JSON.parse(localStorage.getItem(KEY) || '{}'); s = { ...def, ...j, set: { ...def.set, ...(j.set || {}) } }; } catch { s = { ...def }; }
export const save = s; export const store = () => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } };
