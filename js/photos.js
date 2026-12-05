// Meal photos & photo diary. Photos are compressed on the phone and kept in IndexedDB.
import * as C from './calc.js';
import {
  S, esc, fmt, icon, openSheet, toast, confirmBox, render, saveIn, removeIn, photoUrl, forgetPhotoUrls,
  mealById, dayEntries, dayLabel, longDate, saveFood,
} from './core.js';
import { uid } from './db.js';

/**
 * Opens the camera (capture=true) or the photo library. Must be called directly from a tap,
 * before any await, or iOS will block it.
 */
export function pickImage(capture, onFile) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*';
  if (capture) inp.setAttribute('capture', 'environment');
  inp.style.display = 'none';
  inp.addEventListener('change', () => { const f = inp.files?.[0]; inp.remove(); if (f) onFile(f); });
  document.body.appendChild(inp);
  inp.click();
}

async function decode(file) {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fall back */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

function toJpeg(src, max, quality) {
  const w0 = src.width, h0 = src.height, k = Math.min(1, max / Math.max(w0, h0));
  const c = document.createElement('canvas');
  c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Could not process this photo.'))), 'image/jpeg', quality));
}

/** Full image (max 1600 px, ~200–400 KB) + square-ish thumbnail (max 320 px). */
export async function compress(file) {
  const img = await decode(file);
  const [blob, thumb] = await Promise.all([toJpeg(img, 1600, 0.82), toJpeg(img, 320, 0.75)]);
  img.close?.();
  return { blob, thumb };
}

/** Saves a photo. kind: 'meal' (day + meal) or 'product' (foodId). */
export async function savePhoto(file, meta) {
  const { blob, thumb } = await compress(file);
  const p = { id: uid(), at: Date.now(), kind: 'meal', ...meta, blob, thumb };
  await saveIn('photos', S.photos, p);
  return p;
}

export async function deletePhoto(id) {
  forgetPhotoUrls(id);
  await removeIn('photos', 'photos', id);
}

export const mealPhotos = (day, meal) => S.photos.filter(p => p.kind === 'meal' && p.day === day && p.meal === meal).sort((a, b) => a.at - b.at);

/** Add a meal photo from a tap: camera or library. */
export function addMealPhoto(day, meal, capture = true) {
  pickImage(capture, async file => {
    try {
      toast('Saving photo…');
      await savePhoto(file, { kind: 'meal', day, meal });
      render(); toast(`Photo added to ${mealById(meal).name}`);
    } catch (e) { toast(e.message || 'That photo could not be saved.'); }
  });
}

export const thumbStrip = (day, meal) => {
  const ps = mealPhotos(day, meal);
  if (!ps.length) return '';
  return `<div class="thumbs">${ps.map(p => `<button class="thumb" data-a="photo" data-id="${esc(p.id)}" aria-label="Open ${esc(mealById(meal).name)} photo"><img src="${photoUrl(p.id)}" alt="" loading="lazy"></button>`).join('')}</div>`;
};

// ------------------------------------------------------------------ viewer

export function openPhotoViewer(ids, index = 0, { onGoToDay } = {}) {
  let i = index;
  const sh = openSheet({
    label: 'Photo', full: true, cls: 'viewer-wrap',
    render: () => {
      const p = S.photos.find(x => x.id === ids[i]);
      if (!p) return `<div class="viewer-top"><button class="icon-btn" data-a="close" aria-label="Close">${icon('close')}</button></div>`;
      let caption = '';
      if (p.kind === 'meal') {
        const list = dayEntries(p.day).filter(e => e.meal === p.meal);
        const k = C.sumValue(list.map(e => e.n), 'kcal');
        caption = `<b>${esc(mealById(p.meal).name)}</b> · ${esc(dayLabel(p.day))}, ${esc(longDate(p.day))}
          <div class="sub" style="color:rgba(255,255,255,.75)">${list.length ? `${fmt(k)} kcal · ${list.map(e => esc(e.name)).slice(0, 4).join(', ')}${list.length > 4 ? '…' : ''}` : 'Nothing logged for this meal'}</div>`;
      } else {
        const f = S.foods.get(p.foodId);
        caption = `<b>${esc(f?.name || 'Product photo')}</b>`;
      }
      return `<div class="viewer-top"><button class="icon-btn" data-a="close" aria-label="Close">${icon('close')}</button>
          <span class="sub" style="color:#fff">${ids.length > 1 ? `${i + 1} of ${ids.length}` : ''}</span>
          <button class="icon-btn" data-a="del" aria-label="Delete photo">${icon('trash')}</button></div>
        <div class="viewer-img"><img src="${photoUrl(p.id, 'full')}" alt="${p.kind === 'meal' ? esc(mealById(p.meal).name) + ' photo' : 'Product photo'}"></div>
        ${ids.length > 1 ? `<button class="icon-btn nav prev" data-a="prev" aria-label="Previous photo" ${i ? '' : 'disabled'}>${icon('left')}</button><button class="icon-btn nav next" data-a="next" aria-label="Next photo" ${i < ids.length - 1 ? '' : 'disabled'}>${icon('right')}</button>` : ''}
        <div class="viewer-cap">${caption}${p.kind === 'meal' && onGoToDay ? `<button class="btn small" style="margin-top:var(--s3);background:rgba(255,255,255,.18);color:#fff" data-a="goto">Open this day</button>` : ''}</div>`;
    },
  });
  sh.actions.prev = () => { if (i > 0) { i--; sh.refresh(); } };
  sh.actions.next = () => { if (i < ids.length - 1) { i++; sh.refresh(); } };
  sh.actions.goto = () => { const p = S.photos.find(x => x.id === ids[i]); sh.close(); onGoToDay?.(p.day); };
  sh.actions.del = async () => {
    if (!(await confirmBox('Delete this photo?', 'The photo is removed from your diary. Your logged food is not changed.', 'Delete', true))) return;
    const id = ids[i];
    await deletePhoto(id);
    for (const f of S.foods.values()) if (f.photoId === id) { delete f.photoId; await saveFood(f); }
    ids = ids.filter(x => x !== id);
    if (!ids.length) { sh.close(); render(); return; }
    i = Math.min(i, ids.length - 1); sh.refresh(); render();
  };
  // swipe between photos
  let x0 = null;
  sh.el.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  sh.el.addEventListener('touchend', e => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (dx > 60) sh.actions.prev(); else if (dx < -60) sh.actions.next();
  }, { passive: true });
  return sh;
}

// ------------------------------------------------------------------ diary (all meal photos, newest first, by day)

export function openPhotoDiary({ onGoToDay } = {}) {
  const sh = openSheet({
    label: 'Photo diary', full: true,
    render: () => {
      const ps = S.photos.filter(p => p.kind === 'meal').sort((a, b) => (a.day === b.day ? a.at - b.at : a.day < b.day ? 1 : -1));
      const ids = ps.map(p => p.id);
      const days = [...new Set(ps.map(p => p.day))];
      return `<div class="sheet-head"><h2>Photo diary</h2><button class="icon-btn" data-a="close" aria-label="Close">${icon('close')}</button></div>
        ${ps.length ? days.map(d => {
          const dayPs = ps.filter(p => p.day === d);
          const k = C.sumValue(dayEntries(d).map(e => e.n), 'kcal');
          return `<section style="margin-bottom:var(--s5)"><div class="meal-head"><h3>${esc(dayLabel(d))}</h3><span class="sub">${esc(longDate(d))} · ${fmt(k)} kcal</span></div>
            <div class="photo-grid">${dayPs.map(p => `<button class="thumb big" data-a="open" data-i="${ids.indexOf(p.id)}" aria-label="${esc(mealById(p.meal).name)} photo, ${esc(longDate(d))}"><img src="${photoUrl(p.id)}" alt="" loading="lazy"><span>${esc(mealById(p.meal).name)}</span></button>`).join('')}</div></section>`;
        }).join('') : `<div class="empty">${icon('camera')}<p>No meal photos yet. Tap the camera on any meal in Today to start your photo diary.</p></div>`}`;
    },
  });
  sh.actions.open = t => {
    const ids = S.photos.filter(p => p.kind === 'meal').sort((a, b) => (a.day === b.day ? a.at - b.at : a.day < b.day ? 1 : -1)).map(p => p.id);
    const v = openPhotoViewer(ids, +t.dataset.i, { onGoToDay: d => { sh.close(); onGoToDay?.(d); } });
    const prev = v.onClose; v.onClose = () => { prev?.(); sh.refresh(); };
  };
  return sh;
}

export const allMealPhotoIds = () => S.photos.filter(p => p.kind === 'meal').sort((a, b) => b.at - a.at).map(p => p.id);

export async function storageUsed() {
  try { const e = await navigator.storage.estimate(); return e.usage || 0; } catch { return null; }
}
