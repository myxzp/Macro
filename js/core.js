// State, persistence helpers, formatting, icons, sheets, toasts, dialogs.
import * as C from './calc.js';
import * as DB from './db.js';

export const APP_VERSION = '1.11.3';

export const S = {
  foods: new Map(), entries: [], water: [], weights: [], templates: [], plans: [], photos: [], kv: {},
  tab: 'today', day: C.dayKey(), range: 7, flash: new Set(), anim: 'fade',
};

const DEFAULT_MEALS = [
  { id: 'breakfast', name: 'Breakfast', start: 300 },
  { id: 'lunch', name: 'Lunch', start: 660 },
  { id: 'dinner', name: 'Dinner', start: 1020 },
  { id: 'snacks', name: 'Snacks', start: 1260 },
];

export async function load() {
  await DB.open();
  const [foods, entries, water, weights, templates, plans, kv, photos] = await Promise.all(DB.STORES.map(DB.all));
  S.foods = new Map(foods.map(f => [f.id, f]));
  Object.assign(S, { entries, water, weights, templates, plans, photos });
  urlCache.forEach(u => URL.revokeObjectURL(u)); urlCache.clear();
  S.kv = Object.fromEntries(kv.map(x => [x.key, x.value]));
}

// ------------------------------------------------------------- photos (blobs in IndexedDB → object URLs)
const urlCache = new Map();
export function photoUrl(id, size = 'thumb') {
  const key = id + ':' + size;
  if (urlCache.has(key)) return urlCache.get(key);
  const p = S.photos.find(x => x.id === id);
  const b = p && (size === 'thumb' ? p.thumb || p.blob : p.blob);
  if (!b) return '';
  const u = URL.createObjectURL(b);
  urlCache.set(key, u);
  return u;
}
export function forgetPhotoUrls(id) { for (const s of ['thumb', 'full']) { const k = id + ':' + s; if (urlCache.has(k)) { URL.revokeObjectURL(urlCache.get(k)); urlCache.delete(k); } } }
/** Picture for a food: own package photo first, then the Open Food Facts image. */
export function foodImage(f, size = 'thumb') {
  if (!f) return '';
  if (f.photoId && S.photos.some(p => p.id === f.photoId)) return photoUrl(f.photoId, size);
  return (size === 'thumb' ? f.imageSmall || f.image : f.image || f.imageSmall) || '';
}

// ------------------------------------------------------------- render hook
let renderFn = () => {};
export const setRenderer = fn => { renderFn = fn; };
export const render = () => renderFn();

// ------------------------------------------------------------- persistence
export async function setKV(key, value) { S.kv[key] = value; await DB.put('kv', { key, value }); }
export async function saveFood(f) { f.updatedAt = Date.now(); S.foods.set(f.id, f); await DB.put('foods', f); return f; }
export async function saveEntry(e) {
  e.updatedAt = Date.now();
  const i = S.entries.findIndex(x => x.id === e.id);
  if (i < 0 && !e.createdAt) e.createdAt = Date.now();
  if (i >= 0) S.entries[i] = e; else S.entries.push(e);
  if (S.kv.trash?.some(t => t.entry.id === e.id)) setKV('trash', S.kv.trash.filter(t => t.entry.id !== e.id)); // restored
  S.flash.add(e.id);
  await DB.put('entries', e);
}
/** Delete a log entry. By default it goes to "Recently deleted" (Settings) for 30 days, so it can be restored. */
export async function removeEntry(id, { trash = true } = {}) {
  const e = S.entries.find(x => x.id === id);
  S.entries = S.entries.filter(x => x.id !== id);
  await DB.del('entries', id);
  if (trash && e) {
    const keep = (S.kv.trash || []).filter(t => Date.now() - t.at < 30 * 864e5 && t.entry.id !== id).slice(-99);
    await setKV('trash', [...keep, { at: Date.now(), entry: e }]);
  }
}
export async function saveIn(store, arr, obj) {
  const i = arr.findIndex(x => x.id === obj.id);
  if (i >= 0) arr[i] = obj; else arr.push(obj);
  await DB.put(store, obj);
}
export async function removeIn(store, arrName, id) { S[arrName] = S[arrName].filter(x => x.id !== id); await DB.del(store, id); }

// ------------------------------------------------------------- derived state
export const meals = () => S.kv.meals || DEFAULT_MEALS;
export const mealById = id => meals().find(m => m.id === id) || { id, name: 'Other', start: 0 };
export const settings = () => ({ units: 'metric', usdaKey: '', ...(S.kv.settings || {}) });
export const imperial = () => settings().units === 'imperial';
export const profile = () => S.kv.profile || null;
export const activePlan = () => S.plans.find(p => p.id === S.kv.activePlanId) || null;
export function targets() {
  const p = activePlan();
  if (!p) return null;
  const r = p.result, o = p.override || {};
  return { kcal: o.kcal ?? r.kcal, protein: o.protein ?? r.protein, carbs: o.carbs ?? r.carbs, fat: o.fat ?? r.fat, fibre: r.fibre, waterMl: r.waterMl };
}
export const dayEntries = day => S.entries.filter(e => e.day === day).sort((a, b) => a.at - b.at);
export const dayWater = day => S.water.filter(w => w.day === day);
export const latestWeight = () => [...S.weights].sort((a, b) => (a.day === b.day ? b.at - a.at : a.day < b.day ? 1 : -1))[0] || null;
export const today = () => C.dayKey();

// ------------------------------------------------------------- formatting
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt = (v, d = 0) => (v === null || v === undefined || Number.isNaN(v) ? '—' : Number(v).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: 0 }));
export const g1 = v => (v === null || v === undefined ? '—' : v < 10 ? fmt(v, 1) : fmt(v));
export function dayLabel(k) {
  const t = today();
  if (k === t) return 'Today';
  if (k === C.addDays(t, -1)) return 'Yesterday';
  if (k === C.addDays(t, 1)) return 'Tomorrow';
  return C.parseDay(k).toLocaleDateString(undefined, { weekday: 'long' });
}
export const longDate = k => C.parseDay(k).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
export const shortDate = k => C.parseDay(k).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
export const kgOut = kg => (imperial() ? `${fmt(kg / C.KG_PER_LB, 1)} lb` : `${fmt(kg, 1)} kg`);
export const kgNum = kg => (imperial() ? kg / C.KG_PER_LB : kg);
export const kgIn = v => (imperial() ? v * C.KG_PER_LB : v);
export const wUnit = () => (imperial() ? 'lb' : 'kg');
export const mlOut = ml => (imperial() ? `${fmt(ml / C.ML_PER_FLOZ)} fl oz` : `${fmt(ml)} ml`);
export const num = v => { const x = parseFloat(String(v).replace(',', '.')); return Number.isFinite(x) ? x : null; };

// ------------------------------------------------------------- icons (inline SVG, SF Symbols–style)
const P = {
  plus: '<path d="M12 5v14M5 12h14"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>', left: '<path d="m15 5-7 7 7 7"/>', right: '<path d="m9 5 7 7-7 7"/>',
  star: '<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.8z"/>',
  more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  warn: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4M12 17h.01"/>', check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  torch: '<path d="M8 3h8v4l-2 3v11h-4V10L8 7z"/><path d="M12 13v2"/>', drop: '<path d="M12 3.5s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  bowl: '<path d="M3 11h18a9 9 0 0 1-18 0zM8 7c0-1.5 1-2 1-3.5M12 7c0-1.5 1-2 1-3.5M16 7c0-1.5 1-2 1-3.5"/>',
  chart: '<path d="M5 20V11M12 20V5M19 20v-6"/>', scale: '<rect x="3.5" y="4" width="17" height="16" rx="4"/><path d="M8.5 10a3.5 3.5 0 0 1 7 0zM12 10l1.2-2"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>', bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>', book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8"/>', search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  barcode: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M8 9v6M11 9v6M14 9v6M17 9v6"/>',
  chat: '<path d="M5 18.5 3.5 21l.5-4A8 8 0 1 1 8 19.6z"/><path d="M9 10.5h.01M12 10.5h.01M15 10.5h.01"/>',
  camera: '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.2L9.2 5h5.6l1.5 2h2.2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="12.8" r="3.4"/>',
  wifi: '<path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0M12 19h.01"/>',
};
export const icon = (name, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`;

export const macroDots = n => `<span class="dots"><span class="dot P">${g1(n.protein)}</span><span class="dot Cb">${g1(n.carbs)}</span><span class="dot F">${g1(n.fat)}</span></span>`;

// ------------------------------------------------------------- sheets
const stack = [];
export function openSheet({ label, full = false, cls = '', render: r, mount, onClose }) {
  const wrap = document.createElement('div');
  wrap.className = `sheet-wrap ${full ? 'full' : ''} ${cls}`;
  wrap.innerHTML = `<div class="backdrop"></div><div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(label)}"></div>`;
  const sh = { wrap, el: wrap.querySelector('.sheet'), actions: {}, inputs: {}, state: {}, onClose };
  sh.refresh = () => { sh.el.innerHTML = r(sh); mount?.(sh); };
  sh.close = () => closeSheet(sh);
  sh.actions.close = () => sh.close();
  sh.el.addEventListener('click', e => {
    const t = e.target.closest('[data-a]');
    if (t && sh.el.contains(t) && sh.actions[t.dataset.a]) { e.preventDefault(); sh.actions[t.dataset.a](t, e); }
  });
  sh.el.addEventListener('input', e => { const f = sh.inputs[e.target.dataset.i]; if (f) f(e.target, e); });
  sh.el.addEventListener('change', e => { const f = sh.inputs[e.target.dataset.c]; if (f) f(e.target, e); });
  sh.el.addEventListener('submit', e => { e.preventDefault(); const f = sh.actions[e.target.dataset.submit]; if (f) f(e.target, e); });
  wrap.querySelector('.backdrop').addEventListener('click', () => sh.close());
  if (!full) { // swipe the sheet down to close it
    const el = sh.el, bd = wrap.querySelector('.backdrop');
    let y0 = null, dy = 0, drag = false, t0 = 0;
    el.addEventListener('touchstart', e => {
      if (el.scrollTop > 0 || e.touches.length > 1 || e.target.closest('input,textarea,select,.thumbs,.chips')) { y0 = null; return; }
      y0 = e.touches[0].clientY; dy = 0; drag = false; t0 = performance.now();
    }, { passive: true });
    el.addEventListener('touchmove', e => {
      if (y0 === null) return;
      dy = e.touches[0].clientY - y0;
      if (!drag && dy > 8 && el.scrollTop <= 0) { drag = true; el.classList.add('dragging'); }
      if (drag) { e.preventDefault(); const d = Math.max(0, dy); el.style.transform = `translateY(${d}px)`; bd.style.opacity = String(Math.max(0, 1 - d / 400)); }
    }, { passive: false });
    el.addEventListener('touchend', () => {
      if (!drag) { y0 = null; return; }
      el.classList.remove('dragging'); el.style.transform = ''; bd.style.opacity = '';
      const fast = dy / Math.max(1, performance.now() - t0) > 0.6;
      if (dy > 120 || (fast && dy > 40)) sh.close();
      y0 = null; drag = false;
    });
  }
  document.body.appendChild(wrap);
  stack.push(sh);
  sh.refresh();
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('open')));
  return sh;
}
export function closeSheet(sh) {
  const i = stack.indexOf(sh);
  if (i < 0) return;
  stack.splice(i, 1);
  sh.onClose?.();
  sh.wrap.classList.remove('open');
  setTimeout(() => sh.wrap.remove(), 320);
}
export const closeAll = () => [...stack].reverse().forEach(closeSheet);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && stack.length) closeSheet(stack[stack.length - 1]); });

export const sheetHead = (title, extra = '') => `<div class="sheet-head"><h2>${esc(title)}</h2>${extra}<button class="icon-btn" data-a="close" aria-label="Close">${icon('close')}</button></div>`;

/** In-page confirmation (native confirm() is blocked or ugly in standalone mode). */
export function confirmBox(title, body, ok = 'OK', danger = false) {
  return new Promise(resolve => {
    let done = false;
    const sh = openSheet({
      label: title, onClose: () => { if (!done) resolve(false); },
      render: () => `<h2>${esc(title)}</h2><p class="sub" style="font-size:.95rem">${esc(body)}</p>
        <div class="stack"><button class="btn primary" data-a="ok" style="${danger ? 'background:var(--danger);color:#fff' : ''}">${esc(ok)}</button>
        <button class="btn" style="width:100%" data-a="cancel">Cancel</button></div>`,
    });
    sh.actions.ok = () => { done = true; resolve(true); sh.close(); };
    sh.actions.cancel = () => sh.close();
  });
}

// ------------------------------------------------------------- toast
let toastTimer = null;
export function toast(msg, action) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast'; t.setAttribute('role', 'status');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`;
  if (action) t.querySelector('button').onclick = () => { action.run(); t.remove(); };
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, action ? 5000 : 2600);
}

// ------------------------------------------------------------- files out
export async function shareOrDownload(name, text, type) {
  const blob = new Blob([text], { type });
  const file = new File([blob], name, { type });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
