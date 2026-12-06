// Food search, food detail/logging, quick add, custom foods, recipes, templates, scanner.
import * as C from './calc.js';
import * as API from './api.js';
import { Scanner, beep } from './scanner.js';
import {
  S, esc, fmt, g1, icon, macroDots, openSheet, sheetHead, toast, confirmBox, render, saveFood, saveEntry, removeEntry,
  saveIn, removeIn, meals, mealById, settings, dayEntries, today, num, foodImage,
} from './core.js';
import { pickImage, savePhoto, deletePhoto, openPhotoViewer } from './photos.js';
import { photoUrl as photoUrlFor } from './core.js';
import { photoRead, openDescribe } from './ai.js';
import { openRestaurants, openRestaurant, findRestaurants } from './restaurants.js';
import { uid } from './db.js';

// ------------------------------------------------------------------ helpers

export function unitOptions(f) {
  const o = f.portionOnly ? [] : [{ v: 'base', l: f.basis === 'ml' ? 'ml' : 'g' }];
  (f.servings || []).forEach((s, i) => o.push({ v: 's' + i, l: s.label }));
  if (f.packageAmount > 0) o.push({ v: 'pkg', l: f.source === 'recipe' ? `whole recipe (${fmt(f.packageAmount)} ${f.basis})` : `package (${fmt(f.packageAmount)} ${f.basis})` });
  return o;
}
export function servingText(e) {
  if (e.estimate) return e.unitLabel;
  if (e.quick) return e.name === 'Quick add' ? '' : 'Quick add';
  if (e.unit === 'base') return `${fmt(e.qty, 1)} ${e.unitLabel}`;
  return e.qty === 1 ? e.unitLabel : `${fmt(e.qty, 2)} × ${e.unitLabel}`;
}
function defaultPortion(f) {
  if (f.lastUnit && C.resolveAmount(f, f.lastQty, f.lastUnit) !== null) return { qty: f.lastQty, unit: f.lastUnit };
  return f.servings?.length ? { qty: 1, unit: 's0' } : { qty: 100, unit: 'base' };
}
function portionKcal(f) {
  const p = defaultPortion(f);
  const amt = C.resolveAmount(f, p.qty, p.unit);
  const n = C.scale(f.per100, amt);
  const lab = p.unit === 'base' ? `${fmt(p.qty)} ${f.basis}` : unitOptions(f).find(o => o.v === p.unit)?.l;
  return { kcal: n.kcal, label: lab };
}

/** Saves a remote/unsaved food to the local cache, reusing an existing copy when present. */
export async function ensureFood(f) {
  if (f.id && S.foods.has(f.id)) return S.foods.get(f.id);
  const existing = [...S.foods.values()].find(x =>
    (f.sourceId && x.source === f.source && x.sourceId === f.sourceId) || (f.barcode && x.barcode && C.gtinMatch(x.barcode, f.barcode) && x.source === f.source));
  if (existing) {
    if (f.image && !existing.image) { existing.image = f.image; existing.imageSmall = f.imageSmall; await saveFood(existing); }
    return existing;
  }
  return saveFood({ id: uid(), fav: false, archived: false, useCount: 0, lastUsed: 0, createdAt: Date.now(), derived: [], servings: [], ...f });
}

export function makeEntry(food, qty, unit, meal, day, id) {
  const amount = C.resolveAmount(food, qty, unit);
  return {
    id: id || uid(), day, at: Date.now(), meal, foodId: food.id, name: food.name, brand: food.brand || null,
    qty, unit, unitLabel: unitOptions(food).find(o => o.v === unit)?.l || food.basis, amount,
    n: C.scale(food.per100, amount), quick: false,
  };
}

export async function logFood(food, qty, unit, meal, day, entryId) {
  const f = await ensureFood(food);
  const old = entryId ? S.entries.find(e => e.id === entryId) : null;
  const e = makeEntry(f, qty, unit, meal, day, entryId);
  if (old) e.at = old.at;
  await saveEntry(e);
  if (!old) { f.useCount = (f.useCount || 0) + 1; f.lastUsed = Date.now(); }
  f.lastQty = qty; f.lastUnit = unit;
  await saveFood(f);
  return e;
}

export async function deleteEntryWithUndo(e) {
  await removeEntry(e.id);
  render();
  toast(`Deleted ${e.name}`, { label: 'Undo', run: async () => { await saveEntry(e); render(); } });
}

/** Smart recents: frequency + same meal + similar time of day + recency, last 60 days. */
export function recents(mealId) {
  const now = new Date(), since = C.addDays(today(), -60), hour = now.getHours();
  const score = new Map();
  for (const e of S.entries) {
    if (!e.foodId || e.day < since || !S.foods.has(e.foodId)) continue;
    const h = new Date(e.at).getHours();
    const age = C.daysBetween(e.day, today());
    const s = (1 + (e.meal === mealId ? 2 : 0) + (Math.abs(h - hour) <= 2 ? 1 : 0)) * (1 / (1 + age / 14));
    score.set(e.foodId, (score.get(e.foodId) || 0) + s);
  }
  return [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([id]) => S.foods.get(id)).filter(f => !f.archived);
}

const sourceName = f => ({ off: 'Open Food Facts', usda: 'USDA', custom: 'My food', recipe: 'Recipe', restaurant: 'Restaurant' }[f.source] || '');

// ------------------------------------------------------------------ search panel (used by Search tab and the Add sheet)

export function searchPanel(ctx) {
  // ctx: { meal, day, host: sheet-like object with el/actions/inputs, inSheet }
  const st = ctx.st || (ctx.st = { q: '', seg: 'recent', usda: null, off: null, usdaLoading: false, offLoading: false, err: '', offErr: '', remote: new Map() });
  const mealName = () => mealById(ctx.meal).name;

  const row = (f, key) => {
    const p = portionKcal(f);
    const meta = [f.brand, p.label].filter(Boolean).map(esc).join(' · ');
    const img = foodImage(f);
    return `<div class="rowbtn" style="padding-right:0">${img ? `<img class="fimg" src="${esc(img)}" alt="" loading="lazy">` : ''}
      <button class="grow" style="text-align:left;min-height:48px" data-a="open" data-k="${esc(key)}" aria-label="${esc(f.name)}, ${fmt(p.kcal)} kilocalories">
        <div class="name">${f.fav ? `<span style="color:var(--c)">${icon('star', 'fill')}</span> ` : ''}${esc(f.name)}</div>
        <div class="meta">${meta}${f.quality === 'incomplete' ? ' · <span style="color:var(--warn)">incomplete</span>' : ''}</div></button>
      <span class="kcal">${fmt(p.kcal)}</span>
      <button class="icon-btn tint" data-a="quick" data-k="${esc(key)}" aria-label="Add ${esc(f.name)} to ${esc(mealName())}">${icon('plus')}</button></div>`;
  };
  const list = (foods, prefix) => foods.map((f, i) => row(f, prefix === 'id' ? 'id:' + f.id : (st.remote.set(prefix + i, f), prefix + i))).join('');
  const emptyBox = (ic, text, btn = '') => `<div class="empty">${icon(ic)}<p>${esc(text)}</p>${btn}</div>`;

  function localMatches(q) {
    const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
    return [...S.foods.values()].filter(f => !f.archived && toks.every(t => `${f.name} ${f.brand || ''}`.toLowerCase().includes(t)))
      .sort((a, b) => (b.fav - a.fav) || (b.useCount || 0) - (a.useCount || 0)).slice(0, 25);
  }

  function results() {
    st.remote.clear();
    if (!st.q.trim()) {
      const segs = [['recent', 'Recent'], ['fav', 'Favourites'], ['mine', 'My foods'], ['meals', 'Meals']];
      let body = '';
      if (st.seg === 'recent') { const r = recents(ctx.meal); body = r.length ? list(r, 'id') : emptyBox('bowl', 'Foods you log will appear here for one-tap adding.'); }
      if (st.seg === 'fav') { const r = [...S.foods.values()].filter(f => f.fav && !f.archived); body = r.length ? list(r, 'id') : emptyBox('star', 'Tap the star on any food to keep it here.'); }
      if (st.seg === 'mine') {
        const r = [...S.foods.values()].filter(f => (f.source === 'custom' || f.source === 'recipe' || f.source === 'restaurant') && !f.archived).sort((a, b) => a.name.localeCompare(b.name));
        body = r.length ? list(r, 'id') : emptyBox('edit', 'Create foods and recipes for things you make often.', '<button class="btn small" data-a="newfood">New food</button>');
      }
      if (st.seg === 'meals') body = S.templates.length ? S.templates.map(t => {
        const k = t.items.reduce((s, i) => s + (i.n?.kcal || 0), 0);
        return `<div class="rowbtn"><button class="grow" style="text-align:left;min-height:48px" data-a="tpl" data-id="${esc(t.id)}"><div class="name">${esc(t.name)}</div><div class="meta">${t.items.length} items</div></button>
          <span class="kcal">${fmt(k)}</span><button class="icon-btn" data-a="deltpl" data-id="${esc(t.id)}" aria-label="Delete template ${esc(t.name)}">${icon('trash')}</button></div>`;
      }).join('') : emptyBox('copy', 'Save a meal as a template from its ••• menu on Today.');
      return `<div class="seg" role="group" aria-label="Lists" style="margin-top:var(--s4)">${segs.map(([v, l]) => `<button data-a="seg" data-v="${v}" aria-pressed="${st.seg === v}">${l}</button>`).join('')}</div>
        <div class="card" style="margin-top:var(--s3);padding-top:var(--s1);padding-bottom:var(--s1)">${body}</div>`;
    }
    const loc = localMatches(st.q);
    const key = settings().usdaKey;
    const rs = findRestaurants(st.q, 4);
    let h = rs.length ? `<div class="section-label">Restaurants</div><div class="card" style="margin-top:var(--s2);padding-block:var(--s1)">${rs.map(r => `<button class="rowbtn" data-a="rest" data-id="${esc(r.id)}" data-q="${esc(st.q)}"><div class="rest-mark">${esc(r.name[0])}</div><div class="grow"><div class="name">${esc(r.name)} <span class="sub" lang="ar">${esc(r.ar)}</span></div><div class="meta">Browse the menu or type what you ordered</div></div>${icon('right', 'sub')}</button>`).join('')}</div>` : '';
    h += `<div class="section-label">Your foods</div><div class="card" style="margin-top:var(--s2);padding-block:var(--s1)">${loc.length ? list(loc, 'id') : '<div class="empty-meal">No saved foods match.</div>'}</div>`;
    if (key) {
      h += `<div class="section-label">USDA generic foods</div><div class="card" style="margin-top:var(--s2);padding-block:var(--s1)">${
        st.usdaLoading ? '<div class="skel"></div><div class="skel"></div><div class="skel"></div>'
          : st.err ? `<div class="empty-meal">${esc(st.err)}</div>`
          : st.usda?.length ? list(st.usda, 'u') : '<div class="empty-meal">No USDA matches.</div>'}</div>`;
    }
    h += `<div class="section-label">Open Food Facts (packaged)</div><div class="card" style="margin-top:var(--s2);padding-block:var(--s1)">${
      st.offLoading ? '<div class="skel"></div><div class="skel"></div>'
        : st.offErr ? `<div class="empty-meal">${esc(st.offErr)}</div>`
        : st.off ? (st.off.length ? list(st.off, 'o') : '<div class="empty-meal">No products found.</div>')
        : `<button class="btn ghost" style="width:100%" data-a="offsearch">${icon('search')} Search packaged foods for “${esc(st.q.trim())}”</button>`}</div>`;
    if (!key) h += `<p class="sub" style="margin:var(--s3) var(--s1)">Add a free USDA key in Settings to also search generic foods like “banana” or “chicken breast”.</p>`;
    return h;
  }

  const paint = () => { const r = ctx.host.el.querySelector('.results'); if (r) r.innerHTML = results(); };
  const foodFor = k => (k.startsWith('id:') ? S.foods.get(k.slice(3)) : st.remote.get(k));

  async function runUsda() {
    const q = st.q.trim(), key = settings().usdaKey;
    if (!key || q.length < 3) { st.usda = null; return paint(); }
    st.usdaLoading = true; st.err = ''; paint();
    try { const r = await API.usdaSearch(q, key); if (q === st.q.trim()) st.usda = r; } catch (e) { st.err = e.message; }
    st.usdaLoading = false; paint();
  }

  const html = () => `
    <form data-submit="offsearch" role="search" class="search">${icon('search')}
      <input class="input" type="search" enterkeyhint="search" autocomplete="off" placeholder="Search foods" aria-label="Search foods" data-i="q" value="${esc(st.q)}"></form>
    <div class="chips" style="margin-top:var(--s3)">
      <button class="chip" data-a="quickadd">${icon('bolt')} Quick add</button>
      <button class="chip" data-a="newfood">${icon('edit')} New food</button>
      <button class="chip" data-a="recipe">${icon('book')} New recipe</button>
      <button class="chip" data-a="scan">${icon('barcode')} Scan</button>
      <button class="chip" data-a="chat">${icon('chat')} Ask Macro</button>
      <button class="chip" data-a="rests">${icon('bowl')} Restaurants</button>
      <button class="chip" data-a="aiphoto">${icon('camera')} Photo of label or meal</button>
      <button class="chip" data-a="describe">${icon('edit')} Type what you ate</button>
    </div>
    <div class="results">${results()}</div>`;

  const A = ctx.host.actions;
  A.seg = t => { st.seg = t.dataset.v; paint(); };
  A.open = t => { const f = foodFor(t.dataset.k); if (f) openFoodSheet(f, { meal: ctx.meal, day: ctx.day, onDone: ctx.onDone }); };
  A.quick = async t => {
    const f = foodFor(t.dataset.k); if (!f) return;
    const p = defaultPortion(f);
    const e = await logFood(f, p.qty, p.unit, ctx.meal, ctx.day);
    toast(`Added ${f.name} to ${mealName()}`, { label: 'Undo', run: async () => { await removeEntry(e.id, { trash: false }); render(); paint(); } });
    render(); paint();
  };
  A.offsearch = async () => {
    const q = st.q.trim(); if (q.length < 2) return;
    document.activeElement?.blur();
    st.offLoading = true; st.offErr = ''; paint();
    try { st.off = await API.offSearch(q); } catch (e) { st.offErr = e.message; }
    st.offLoading = false; paint();
  };
  A.quickadd = () => openQuickAdd({ meal: ctx.meal, day: ctx.day, onDone: ctx.onDone });
  A.newfood = () => openFoodEditor({ meal: ctx.meal, day: ctx.day, onDone: ctx.onDone, name: st.q.trim() });
  A.recipe = () => openRecipeEditor({});
  A.scan = () => openScanner({ meal: ctx.meal, day: ctx.day });
  A.aiphoto = () => photoRead({ meal: ctx.meal, day: ctx.day });
  A.chat = () => import('./chat.js').then(m => m.openChat());
  A.rests = () => openRestaurants({ meal: ctx.meal, day: ctx.day, onDone: ctx.onDone });
  A.rest = t => { const r = findRestaurants(t.dataset.q, 20).find(x => x.id === t.dataset.id); if (r) openRestaurant(r, { meal: ctx.meal, day: ctx.day, onDone: ctx.onDone }); };
  A.describe = () => openDescribe({ meal: ctx.meal, day: ctx.day });
  A.tpl = async t => {
    const tp = S.templates.find(x => x.id === t.dataset.id); if (!tp) return;
    await applyTemplate(tp, ctx.meal, ctx.day);
    toast(`Added “${tp.name}” to ${mealName()}`); render(); ctx.onDone?.();
  };
  A.deltpl = async t => {
    const tp = S.templates.find(x => x.id === t.dataset.id);
    if (tp && await confirmBox('Delete template?', `“${tp.name}” will be removed. Logged meals are not affected.`, 'Delete', true)) { await removeIn('templates', 'templates', tp.id); paint(); }
  };
  ctx.host.inputs.q = el => {
    st.q = el.value; st.off = null; st.offErr = ''; st.usda = null;
    clearTimeout(st.timer);
    paint();
    st.timer = setTimeout(runUsda, 300);
  };
  return { html, paint };
}

export function openAddSheet(meal, day) {
  const ctx = { meal, day };
  const sh = openSheet({
    label: 'Add food', render: () => sheetHead(`Add to ${mealById(meal).name}`) + (ctx.panel ? ctx.panel.html() : ''),
  });
  ctx.host = sh;
  ctx.onDone = () => sh.close();
  ctx.panel = searchPanel(ctx);
  sh.refresh();
}

// ------------------------------------------------------------------ food detail / log sheet

const donut = n => {
  const p = (n.protein || 0) * 4, c = (n.carbs || 0) * 4, f = (n.fat || 0) * 9, t = p + c + f;
  if (!t) return `<svg class="donut" viewBox="0 0 42 42" aria-hidden="true"><circle cx="21" cy="21" r="15.9" fill="none" stroke="var(--card2)" stroke-width="6"/></svg>`;
  let off = 25;
  const seg = (v, col) => { const len = (v / t) * 100; const s = `<circle cx="21" cy="21" r="15.9" fill="none" stroke="${col}" stroke-width="6" stroke-dasharray="${len} ${100 - len}" stroke-dashoffset="${off}"/>`; off -= len; return s; };
  return `<svg class="donut" viewBox="0 0 42 42" aria-hidden="true">${seg(p, 'var(--p)')}${seg(c, 'var(--c)')}${seg(f, 'var(--f)')}</svg>`;
};
export const macroLegend = (n, withPct = true) => {
  const t = (n.protein || 0) * 4 + (n.carbs || 0) * 4 + (n.fat || 0) * 9 || 1;
  const r = (lab, cls, v, k) => `<div><span class="dot ${cls}"></span> ${lab} <b>${g1(v)} g</b>${withPct && v !== null ? ` <span class="sub">${Math.round((v * k * 100) / t)}%</span>` : ''}</div>`;
  return `<div class="legend">${r('Protein', 'P', n.protein, 4)}${r('Carbs', 'Cb', n.carbs, 4)}${r('Fat', 'F', n.fat, 9)}</div>`;
};
function labelTable(n, derived = []) {
  const d = k => (derived.includes(k) ? '*' : '');
  const rowv = (label, k, unit, cls = '') => `<tr class="${cls}"><td>${label}</td><td>${n[k] === null ? '—' : unit === 'kcal' ? fmt(n[k]) + ' kcal' : (unit === 'mg' ? fmt(n[k]) : g1(n[k])) + ' ' + unit}${d(k)}</td></tr>`;
  return `<table class="label-table"><tbody>
    ${rowv('Calories', 'kcal', 'kcal', 'strong')}${rowv('Fat', 'fat', 'g', 'strong')}${rowv('Saturated fat', 'satFat', 'g', 'indent')}
    ${rowv('Cholesterol', 'cholesterol', 'mg', 'strong')}${rowv('Sodium', 'sodium', 'mg', 'strong')}${rowv('Carbohydrate', 'carbs', 'g', 'strong')}
    ${rowv('Fibre', 'fibre', 'g', 'indent')}${rowv('Sugars', 'sugar', 'g', 'indent')}${rowv('Added sugars', 'addedSugar', 'g', 'indent')}
    ${rowv('Protein', 'protein', 'g', 'strong')}${rowv('Potassium', 'potassium', 'mg', '')}</tbody></table>
    ${derived.length ? '<p class="sub">* Converted from the label (kJ → kcal or salt → sodium).</p>' : ''}`;
}

export function openFoodSheet(food, { meal, day = S.day, entry = null, onDone } = {}) {
  const p = entry ? { qty: entry.qty, unit: entry.unit } : defaultPortion(food);
  const st = { qty: p.qty, unit: p.unit, meal: entry?.meal || meal || C.mealForTime(meals()).id };
  if (!unitOptions(food).some(o => o.v === st.unit)) { if (food.portionOnly) { st.unit = 's0'; st.qty = 1; } else { st.unit = 'base'; st.qty = 100; } }
  const live = () => C.scale(food.per100, C.resolveAmount(food, st.qty, st.unit) ?? 0);

  const sh = openSheet({
    label: food.name,
    render: () => {
      const n = live();
      const isFav = food.id && S.foods.get(food.id)?.fav;
      return `<div class="sheet-head"><h2 style="font-size:1.15rem">${esc(food.name)}</h2>
          <button class="icon-btn" data-a="fav" aria-pressed="${!!isFav}" aria-label="${isFav ? 'Remove from' : 'Add to'} favourites" style="color:${isFav ? 'var(--c)' : 'var(--sub)'}">${icon('star', isFav ? 'fill' : '')}</button>
          <button class="icon-btn" data-a="close" aria-label="Close">${icon('close')}</button></div>
        <p class="sub" style="margin-top:-12px">${[food.brand, sourceName(food), food.barcode].filter(Boolean).map(esc).join(' · ')}</p>
        ${foodImage(food, 'full') ? `<button class="product-hero" data-a="viewimg" aria-label="View product picture"><img src="${esc(foodImage(food, 'full'))}" alt="Picture of ${esc(food.name)}"></button>` : ''}
        ${food.source === 'restaurant' ? `<div class="notice ${food.kcalSource === 'official' ? 'good' : ''}" style="margin-bottom:var(--s2)">${icon(food.kcalSource === 'official' ? 'check' : 'warn')}<div>${food.kcalSource === 'official' ? `<b>Official calories</b>${food.sourceName ? ` from ${esc(food.sourceName)}` : ''}.` : '<b>AI estimate</b> — no official figure was found.'} ${food.macroSource === 'official' ? 'Macros are official too.' : 'Protein, carbs and fat are estimated.'} ${esc(food.aiNote || '')}</div></div>` : ''}
        ${food.quality === 'incomplete' ? `<div class="notice">${icon('warn')}<div>Some values are missing for this product. Unknown values show as “—”.${food.source !== 'recipe' ? ' <button class="btn ghost small" style="padding:0;min-height:32px" data-a="editfood">Fill in from the label</button>' : ''}</div></div>` : ''}
        <div class="stack" style="margin-top:var(--s3)">
          <div class="card" style="text-align:center">
            <div class="big num" id="fk">${fmt(n.kcal)}</div><div class="sub">kcal</div>
            <div class="donut-wrap" id="fmac" style="margin-top:var(--s3)">${donut(n)}${macroLegend(n)}</div>
          </div>
          <div class="card">
            <div class="stepper">
              <button class="icon-btn tint" data-a="minus" aria-label="Less">−</button>
              <input class="input grow" id="fq" inputmode="decimal" aria-label="Amount" value="${fmt(st.qty, 2).replace(/,/g, '')}" data-i="qty">
              <button class="icon-btn tint" data-a="plus" aria-label="More">${icon('plus')}</button>
            </div>
            <select class="input" style="margin-top:var(--s3)" data-c="unit" aria-label="Unit">${unitOptions(food).map(o => `<option value="${o.v}" ${o.v === st.unit ? 'selected' : ''}>${esc(o.l)}</option>`).join('')}</select>
            <div class="chips" style="margin-top:var(--s3)" role="group" aria-label="Meal">${meals().map(m => `<button class="chip" data-a="meal" data-id="${esc(m.id)}" aria-pressed="${m.id === st.meal}">${esc(m.name)}</button>`).join('')}</div>
          </div>
          <div class="card"><h3 style="margin-bottom:var(--s2)">Nutrition <span class="sub" id="famt"></span></h3><div id="ftab">${labelTable(n, food.derived)}</div></div>
          ${food.id && (food.source === 'custom' || food.source === 'recipe') ? `<button class="btn ghost" style="width:100%" data-a="editfood">${icon('edit')} Edit ${food.source === 'recipe' ? 'recipe' : 'food'}</button>` : ''}
          <button class="btn ghost" style="width:100%" data-a="pkgphoto">${icon('camera')} ${food.photoId ? 'Change my photo of this product' : 'Add my own photo of this product'}</button>
          ${entry ? `<button class="btn danger" style="width:100%" data-a="delete">${icon('trash')} Delete entry</button>` : ''}
          <p class="sub">${food.source === 'off' ? 'Data © Open Food Facts contributors, ODbL.' : food.source === 'usda' ? 'Data: USDA FoodData Central (public domain).' : ''}</p>
        </div>
        <div class="sticky-foot"><button class="btn primary" data-a="save" id="fsave">${entry ? 'Save changes' : `Add to ${esc(mealById(st.meal).name)}`}</button></div>`;
    },
  });
  const update = () => {
    const amt = C.resolveAmount(food, st.qty, st.unit);
    const n = C.scale(food.per100, amt ?? 0);
    sh.el.querySelector('#fk').textContent = fmt(n.kcal);
    sh.el.querySelector('#fmac').innerHTML = donut(n) + macroLegend(n);
    sh.el.querySelector('#ftab').innerHTML = labelTable(n, food.derived);
    sh.el.querySelector('#famt').textContent = amt !== null ? `for ${fmt(amt, 1)} ${food.basis}` : '';
    sh.el.querySelector('#fsave').disabled = !(amt > 0);
  };
  const step = dir => {
    const s = st.unit === 'base' ? (st.qty >= 100 ? 25 : 10) : 0.5;
    st.qty = Math.max(0, Math.round((st.qty + dir * s) * 100) / 100);
    sh.el.querySelector('#fq').value = st.qty; update();
  };
  sh.actions.minus = () => step(-1);
  sh.actions.plus = () => step(1);
  sh.inputs.qty = el => { st.qty = num(el.value) ?? 0; update(); };
  sh.inputs.unit = el => {
    const prevAmt = C.resolveAmount(food, st.qty, st.unit);
    st.unit = el.value;
    st.qty = st.unit === 'base' ? Math.round(prevAmt || 100) : 1;
    sh.el.querySelector('#fq').value = st.qty; update();
  };
  sh.actions.meal = t => { st.meal = t.dataset.id; sh.el.querySelectorAll('[data-a=meal]').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === st.meal)); if (!entry) sh.el.querySelector('#fsave').textContent = `Add to ${mealById(st.meal).name}`; };
  sh.actions.fav = async () => {
    const f = await ensureFood(food); food = f;
    f.fav = !f.fav; await saveFood(f); sh.refresh(); update();
    toast(f.fav ? 'Added to favourites' : 'Removed from favourites');
  };
  sh.actions.save = async () => {
    const amt = C.resolveAmount(food, st.qty, st.unit);
    if (!(amt > 0)) return;
    if (entry && entry.day !== day) day = entry.day;
    await logFood(food, st.qty, st.unit, st.meal, entry?.day || day, entry?.id);
    sh.close(); render();
    if (!entry) toast(`Added ${food.name} to ${mealById(st.meal).name}`);
    onDone?.();
  };
  sh.actions.delete = async () => { sh.close(); await deleteEntryWithUndo(entry); };
  sh.actions.viewimg = () => {
    if (food.photoId) openPhotoViewer([food.photoId]);
    else { const v = openSheet({ label: 'Product picture', full: true, cls: 'viewer-wrap', render: () => `<div class="viewer-top"><button class="icon-btn" data-a="close" aria-label="Close">${icon('close')}</button></div><div class="viewer-img"><img src="${esc(foodImage(food, 'full'))}" alt="Picture of ${esc(food.name)}"></div><div class="viewer-cap"><b>${esc(food.name)}</b><div class="sub" style="color:rgba(255,255,255,.75)">Picture © Open Food Facts contributors</div></div>` }); }
  };
  sh.actions.pkgphoto = () => pickImage(false, async file => {
    try {
      const f = await ensureFood(food); food = f;
      const old = f.photoId;
      const p = await savePhoto(file, { kind: 'product', foodId: f.id });
      f.photoId = p.id; await saveFood(f);
      if (old) await deletePhoto(old);
      sh.refresh(); update(); render(); toast('Photo saved');
    } catch (e) { toast(e.message || 'That photo could not be saved.'); }
  });
  sh.actions.editfood = async () => {
    if (food.source === 'recipe') { sh.close(); openRecipeEditor({ food }); return; }
    const f = await ensureFood(food);
    openFoodEditor({ food: f, onSaved: nf => { food = nf; sh.refresh(); update(); } });
  };
  update();
  return sh;
}

// ------------------------------------------------------------------ quick add

export function openQuickAdd({ meal, day = S.day, entry = null, onDone } = {}) {
  const st = { meal: entry?.meal || meal || C.mealForTime(meals()).id };
  const v = k => (entry?.n?.[k] ?? '') === null ? '' : entry?.n?.[k] ?? '';
  const sh = openSheet({
    label: 'Quick add',
    render: () => `${sheetHead(entry ? 'Edit quick add' : 'Quick add')}
      <div class="stack">
        <label class="field"><span>Description (optional)</span><input class="input" id="qn" value="${esc(entry?.name === 'Quick add' ? '' : entry?.name || '')}" placeholder="e.g. Coffee shop muffin"></label>
        <label class="field"><span>Calories (kcal)</span><input class="input num" id="qk" inputmode="decimal" value="${esc(v('kcal') === '' ? '' : Math.round(v('kcal')))}"></label>
        <div class="grid3">
          <label class="field"><span class="P">Protein g</span><input class="input" id="qp" inputmode="decimal" value="${esc(v('protein'))}"></label>
          <label class="field"><span class="Cb">Carbs g</span><input class="input" id="qc" inputmode="decimal" value="${esc(v('carbs'))}"></label>
          <label class="field"><span class="F">Fat g</span><input class="input" id="qf" inputmode="decimal" value="${esc(v('fat'))}"></label>
        </div>
        <p class="sub" id="qhint">Enter calories, macros, or both. If you leave calories empty they are worked out from the macros.</p>
        <div class="chips" role="group" aria-label="Meal">${meals().map(m => `<button class="chip" data-a="meal" data-id="${esc(m.id)}" aria-pressed="${m.id === st.meal}">${esc(m.name)}</button>`).join('')}</div>
        ${entry ? `<button class="btn danger" style="width:100%" data-a="delete">${icon('trash')} Delete entry</button>` : ''}
        <button class="btn primary" data-a="save">${entry ? 'Save' : 'Add'}</button>
      </div>`,
  });
  sh.actions.meal = t => { st.meal = t.dataset.id; sh.el.querySelectorAll('[data-a=meal]').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === st.meal)); };
  sh.actions.delete = async () => { sh.close(); await deleteEntryWithUndo(entry); };
  sh.actions.save = async () => {
    const g = id => num(sh.el.querySelector(id).value);
    const n = C.emptyNutrients();
    n.protein = g('#qp'); n.carbs = g('#qc'); n.fat = g('#qf');
    n.kcal = g('#qk') ?? (n.protein !== null || n.carbs !== null || n.fat !== null ? (n.protein || 0) * 4 + (n.carbs || 0) * 4 + (n.fat || 0) * 9 : null);
    if (!(n.kcal > 0)) { sh.el.querySelector('#qhint').style.color = 'var(--danger)'; return; }
    const name = sh.el.querySelector('#qn').value.trim() || 'Quick add';
    await saveEntry({ id: entry?.id || uid(), day: entry?.day || day, at: entry?.at || Date.now(), meal: st.meal, foodId: null, name, brand: null, qty: 1, unit: 'quick', unitLabel: entry?.estimate ? entry.unitLabel : 'Quick add', amount: entry?.amount || 0, n, quick: true, estimate: !!entry?.estimate });
    sh.close(); render(); toast(entry ? 'Saved' : `Added to ${mealById(st.meal).name}`); onDone?.();
  };
}

// ------------------------------------------------------------------ custom food editor (also the barcode "not found" flow)

const EXTRA = [['fibre', 'Fibre', 'g'], ['sugar', 'Sugars', 'g'], ['addedSugar', 'Added sugars', 'g'], ['satFat', 'Saturated fat', 'g'], ['sodium', 'Sodium', 'mg'], ['cholesterol', 'Cholesterol', 'mg'], ['potassium', 'Potassium', 'mg']];

export function openFoodEditor(opts = {}) {
  const { food = null, prefill = null, barcode = null, name = '', meal, day = S.day, onDone, onSaved, fromScan = false } = opts;
  const f = food || prefill || {};
  const st = { basis: f.basis || 'g', per: prefill ? prefill._per : food ? '100' : 'serving' };
  const sv = f.servings?.[0];
  // For an existing food values are shown per 100; for a new food from a label, per serving is the default.
  const val = k => { const v = f.per100?.[k]; return v === null || v === undefined ? '' : +v.toFixed(2); };
  const sh = openSheet({
    label: 'Food', full: false,
    render: () => `${sheetHead(food ? 'Edit food' : prefill ? 'Check the label' : fromScan ? 'Add this product' : 'New food')}
      ${prefill ? `<div class="notice good" style="margin-bottom:var(--s4)">${icon('check')}<div>Read from your photo. <b>Check each number against the label</b>, add a name, then save.</div></div>`
        : fromScan ? `<div class="notice" style="margin-bottom:var(--s4)">${icon('barcode')}<div>We couldn't find barcode <b>${esc(barcode)}</b>. Enter it once from the nutrition label and it will be found instantly next time.</div></div>` : ''}
      ${!food ? `<button class="btn" style="width:100%;margin-bottom:var(--s4)" data-a="readlabel">${icon('camera')} ${prefill ? 'Read the label again' : 'Fill in from a photo of the label'}</button>` : ''}
      <div class="stack">
        <label class="field"><span>Name</span><input class="input" id="en" value="${esc(f.name || name)}" placeholder="e.g. Oat granola" required></label>
        <div class="grid2">
          <label class="field"><span>Brand (optional)</span><input class="input" id="eb" value="${esc(f.brand || '')}"></label>
          <label class="field"><span>Barcode (optional)</span><input class="input" id="ebc" inputmode="numeric" value="${esc(f.barcode || barcode || '')}"></label>
        </div>
        <div><div class="sub" style="margin:0 0 4px 4px">Measured in</div><div class="seg" role="group" aria-label="Measured in">
          <button data-a="basis" data-v="g" aria-pressed="${st.basis === 'g'}">Grams</button><button data-a="basis" data-v="ml" aria-pressed="${st.basis === 'ml'}">Millilitres</button></div></div>
        <div><div class="sub" style="margin:0 0 4px 4px">Values on the label are per</div><div class="seg" role="group" aria-label="Values per">
          <button data-a="per" data-v="100" aria-pressed="${st.per === '100'}">100 <span class="bu">${st.basis}</span></button><button data-a="per" data-v="serving" aria-pressed="${st.per === 'serving'}">Serving</button></div></div>
        <div class="grid2">
          <label class="field"><span>Serving size (<span class="bu">${st.basis}</span>)${st.per === 'serving' ? '' : ' — optional'}</span><input class="input" id="es" inputmode="decimal" value="${esc(sv?.amount ?? '')}"></label>
          <label class="field"><span>Serving name (optional)</span><input class="input" id="esn" value="${esc(sv ? sv.label.replace(/\s*\(.*\)$/, '') : '')}" placeholder="e.g. 1 bowl"></label>
        </div>
        <div class="row-flex">${st.photoId || f.photoId ? `<img class="fimg" style="width:56px;height:56px" src="${esc(photoUrlFor(st.photoId || f.photoId))}" alt="Package photo">` : ''}<button class="btn small" data-a="photo">${icon('camera')} ${st.photoId || f.photoId ? 'Change package photo' : 'Add a photo of the package (optional)'}</button></div>
        <label class="field"><span>Package size (<span class="bu">${st.basis}</span>, optional)</span><input class="input" id="epk" inputmode="decimal" value="${esc(f.packageAmount ?? '')}"></label>
        <div class="card">
          <label class="field"><span>Calories (kcal) — required</span><input class="input num" id="v_kcal" inputmode="decimal" value="${esc(val('kcal'))}"></label>
          <div class="grid3" style="margin-top:var(--s3)">
            <label class="field"><span class="P">Protein g</span><input class="input" id="v_protein" inputmode="decimal" value="${esc(val('protein'))}"></label>
            <label class="field"><span class="Cb">Carbs g</span><input class="input" id="v_carbs" inputmode="decimal" value="${esc(val('carbs'))}"></label>
            <label class="field"><span class="F">Fat g</span><input class="input" id="v_fat" inputmode="decimal" value="${esc(val('fat'))}"></label>
          </div>
          <details style="margin-top:var(--s3)" ${EXTRA.some(([k]) => f.per100?.[k] !== null && f.per100?.[k] !== undefined) ? 'open' : ''}><summary style="min-height:44px;display:flex;align-items:center;font-weight:600">More nutrients (optional)</summary>
            <div class="grid2">${EXTRA.map(([k, l, u]) => `<label class="field"><span>${l} ${u}</span><input class="input" id="v_${k}" inputmode="decimal" value="${esc(val(k))}"></label>`).join('')}</div></details>
          <p class="sub">Leave a value empty if it isn't on the label — it will show as “—”, never as 0.</p>
        </div>
        <p class="sub" id="eerr" style="color:var(--danger)"></p>
        ${food && food.id ? `<button class="btn danger" style="width:100%" data-a="archive">${icon('trash')} Remove from my foods</button>` : ''}
      </div>
      <div class="sticky-foot"><button class="btn primary" data-a="save">${food ? 'Save' : 'Save food'}</button></div>`,
  });
  if (food) st.per = '100';
  sh.refresh();
  let saved = false;
  sh.onClose = () => { if (!saved && st.photoId) deletePhoto(st.photoId); };
  const keep = () => { // keep typed values across segment switches
    const o = {}; sh.el.querySelectorAll('input').forEach(i => { o[i.id] = i.value; }); return o;
  };
  const restore = o => { for (const [id, v] of Object.entries(o)) { const i = sh.el.querySelector('#' + id); if (i) i.value = v; } };
  sh.actions.photo = () => pickImage(false, async file => {
    try { const o = keep(); const p = await savePhoto(file, { kind: 'product', foodId: f.id || null }); if (st.photoId) await deletePhoto(st.photoId); st.photoId = p.id; sh.refresh(); restore(o); }
    catch (e) { toast(e.message || 'That photo could not be saved.'); }
  });
  sh.actions.basis = t => { const o = keep(); st.basis = t.dataset.v; sh.refresh(); restore(o); };
  sh.actions.per = t => { const o = keep(); st.per = t.dataset.v; sh.refresh(); restore(o); };
  sh.actions.readlabel = () => photoRead({ mode: 'label', onLabel: pre => {
    const o = keep();
    sh.close();
    openFoodEditor({ ...opts, prefill: { ...pre, name: o.en || pre.name, brand: o.eb || pre.brand || null, barcode: o.ebc || barcode } });
  } });
  sh.actions.archive = async () => {
    if (await confirmBox('Remove this food?', 'It will disappear from search. Past log entries keep their values.', 'Remove', true)) {
      food.archived = true; await saveFood(food); sh.close(); render(); toast('Food removed');
    }
  };
  sh.actions.save = async () => {
    const q = id => sh.el.querySelector(id);
    const err = m => { q('#eerr').textContent = m; };
    const nm = q('#en').value.trim(); if (!nm) return err('Enter a name.');
    const kcal = num(q('#v_kcal').value); if (kcal === null) return err('Enter the calories from the label.');
    const serving = num(q('#es').value);
    if (st.per === 'serving' && !(serving > 0)) return err('Enter the serving size in ' + st.basis + '.');
    const raw = C.emptyNutrients();
    for (const k of C.KEYS) { const el = q('#v_' + k); raw[k] = el ? num(el.value) : null; }
    const per100 = C.cleanNutrients(st.per === 'serving' ? C.perServingToPer100(raw, serving) : raw);
    const bc = q('#ebc').value.replace(/\D/g, '');
    const svName = q('#esn').value.trim();
    const pkg = num(q('#epk').value);
    const out = {
      ...(food || {}), id: food?.id || uid(), name: nm, brand: q('#eb').value.trim() || null, barcode: bc ? C.canonicalGtin(bc) : null,
      source: ['off', 'usda', 'restaurant'].includes(food?.source) ? food.source : 'custom', basis: st.basis, per100,
      derived: (food || prefill)?.derived?.filter(k => per100[k] !== null && (st.per === 'serving' || (food || prefill).per100?.[k] === per100[k])) || [],
      servings: serving > 0 ? [{ label: `${svName || '1 serving'} (${fmt(serving)} ${st.basis})`, amount: serving }] : [],
      packageAmount: pkg > 0 ? pkg : null, quality: C.isIncomplete(per100) ? 'incomplete' : 'complete',
      photoId: st.photoId || food?.photoId || null,
      fav: food?.fav || false, archived: false, useCount: food?.useCount || 0, lastUsed: food?.lastUsed || 0, createdAt: food?.createdAt || Date.now(),
    };
    if (food && out.servings.length !== (food.servings || []).length) { delete out.lastUnit; delete out.lastQty; }
    if (st.photoId) { const ph = S.photos.find(x => x.id === st.photoId); if (ph && ph.foodId !== out.id) { ph.foodId = out.id; await saveIn('photos', S.photos, ph); } if (food?.photoId && food.photoId !== st.photoId) await deletePhoto(food.photoId); }
    await saveFood(out);
    saved = true;
    sh.close(); render();
    if (onSaved) onSaved(out);
    else openFoodSheet(out, { meal, day, onDone });
  };
  return sh;
}

// ------------------------------------------------------------------ recipes

export function openRecipeEditor({ food = null } = {}) {
  const st = {
    name: food?.name || '', servings: food?.recipe?.servings || 4, q: '',
    items: (food?.recipe?.items || []).map(i => ({ ...i })).filter(i => S.foods.has(i.foodId)),
  };
  const calc = () => C.computeRecipe(st.items.map(i => ({ per100: S.foods.get(i.foodId).per100, amount: i.amount })), st.servings);
  const summary = () => {
    const r = calc();
    return `<div class="kv"><div><b class="num">${fmt(r.perServing.kcal)}</b><span class="sub">kcal / serving</span></div><div><b class="num">${fmt(r.totalWeight)} g</b><span class="sub">total weight</span></div><div><b class="num">${fmt(r.servingAmount)} g</b><span class="sub">per serving</span></div></div>
      <div style="margin-top:var(--s3);display:flex;justify-content:center">${macroLegend(r.perServing, false)}</div>
      ${st.items.some(i => C.isIncomplete(S.foods.get(i.foodId).per100)) ? `<div class="notice" style="margin-top:var(--s3)">${icon('warn')}<div>One ingredient has missing values, so some totals show “—”.</div></div>` : ''}`;
  };
  const items = () => st.items.length ? st.items.map((i, idx) => {
    const f = S.foods.get(i.foodId);
    return `<div class="rowbtn"><div class="grow"><div class="name">${esc(f.name)}</div><div class="meta">${fmt(C.scale(f.per100, i.amount).kcal)} kcal</div></div>
      <input class="input" style="width:88px;text-align:right" inputmode="decimal" aria-label="Amount of ${esc(f.name)} in ${f.basis}" data-i="amt" data-idx="${idx}" value="${i.amount}">
      <span class="sub">${f.basis}</span><button class="icon-btn" data-a="rm" data-idx="${idx}" aria-label="Remove ${esc(f.name)}">${icon('close')}</button></div>`;
  }).join('') : '<div class="empty-meal">No ingredients yet. Search your foods below.</div>';
  const picks = () => {
    const toks = st.q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!toks.length) return '';
    const r = [...S.foods.values()].filter(f => !f.archived && f.source !== 'recipe' && f.id !== food?.id && toks.every(t => `${f.name} ${f.brand || ''}`.toLowerCase().includes(t))).slice(0, 8);
    return r.length ? r.map(f => `<button class="rowbtn" data-a="addi" data-id="${esc(f.id)}"><div class="grow"><div class="name">${esc(f.name)}</div><div class="meta">${esc(f.brand || '')} ${fmt(f.per100.kcal)} kcal / 100 ${f.basis}</div></div>${icon('plus')}</button>`).join('')
      : '<div class="empty-meal">No saved foods match. Search or scan a food first so it is saved, then add it here.</div>';
  };
  const sh = openSheet({
    label: 'Recipe', full: true,
    render: () => `${sheetHead(food ? 'Edit recipe' : 'New recipe')}
      <div class="stack">
        <label class="field"><span>Recipe name</span><input class="input" id="rn" value="${esc(st.name)}" placeholder="e.g. Chicken rice bowl" data-i="name"></label>
        <label class="field"><span>Number of servings</span><input class="input" inputmode="decimal" value="${st.servings}" data-i="serv"></label>
        <div class="card" id="rsum">${summary()}</div>
        <h3>Ingredients</h3>
        <div class="card" id="ritems" style="padding-block:var(--s1)">${items()}</div>
        <div class="search">${icon('search')}<input class="input" type="search" placeholder="Add an ingredient from your foods" aria-label="Find an ingredient" data-i="q" autocomplete="off"></div>
        <div class="card" id="rpicks" style="padding-block:var(--s1);${st.q ? '' : 'display:none'}"></div>
        <p class="sub" id="rerr" style="color:var(--danger)"></p>
        ${food ? `<button class="btn danger" style="width:100%" data-a="archive">${icon('trash')} Delete recipe</button>` : ''}
      </div>
      <div class="sticky-foot"><button class="btn primary" data-a="save">Save recipe</button></div>`,
  });
  const paint = (all = true) => {
    sh.el.querySelector('#rsum').innerHTML = summary();
    if (all) sh.el.querySelector('#ritems').innerHTML = items();
    const p = sh.el.querySelector('#rpicks'); p.innerHTML = picks(); p.style.display = st.q ? '' : 'none';
  };
  sh.inputs.name = el => { st.name = el.value; };
  sh.inputs.serv = el => { st.servings = num(el.value) || 1; paint(false); };
  sh.inputs.q = el => { st.q = el.value; paint(false); };
  sh.inputs.amt = el => { st.items[+el.dataset.idx].amount = num(el.value) || 0; paint(false); };
  sh.actions.rm = t => { st.items.splice(+t.dataset.idx, 1); paint(); };
  sh.actions.addi = t => {
    const f = S.foods.get(t.dataset.id);
    st.items.push({ foodId: f.id, amount: f.servings?.[0]?.amount || 100 });
    st.q = ''; sh.el.querySelector('[data-i=q]').value = ''; paint();
  };
  sh.actions.archive = async () => {
    if (await confirmBox('Delete recipe?', 'Past log entries keep their values.', 'Delete', true)) { food.archived = true; await saveFood(food); sh.close(); render(); }
  };
  sh.actions.save = async () => {
    if (!st.name.trim()) { sh.el.querySelector('#rerr').textContent = 'Give the recipe a name.'; return; }
    if (!st.items.some(i => i.amount > 0)) { sh.el.querySelector('#rerr').textContent = 'Add at least one ingredient with an amount.'; return; }
    const r = calc();
    const out = {
      ...(food || {}), id: food?.id || uid(), name: st.name.trim(), brand: null, barcode: null, source: 'recipe', basis: 'g',
      per100: r.per100, derived: [], servings: [{ label: `1 serving (${fmt(r.servingAmount)} g)`, amount: r.servingAmount }], packageAmount: r.totalWeight,
      quality: C.isIncomplete(r.per100) ? 'incomplete' : 'complete', recipe: { items: st.items, servings: st.servings },
      fav: food?.fav || false, archived: false, useCount: food?.useCount || 0, lastUsed: food?.lastUsed || 0, createdAt: food?.createdAt || Date.now(),
      lastUnit: 's0', lastQty: 1,
    };
    await saveFood(out); sh.close(); render(); toast('Recipe saved');
  };
}

// ------------------------------------------------------------------ templates & copying

export async function saveTemplate(mealId, day) {
  const items = dayEntries(day).filter(e => e.meal === mealId);
  if (!items.length) return toast('This meal is empty.');
  const name = `${mealById(mealId).name} · ${items.map(e => e.name).slice(0, 2).join(', ')}${items.length > 2 ? '…' : ''}`;
  await saveIn('templates', S.templates, { id: uid(), name, createdAt: Date.now(), items: items.map(e => ({ foodId: e.foodId, qty: e.qty, unit: e.unit, name: e.name, n: e.n, quick: e.quick })) });
  toast('Saved as a meal template');
}
export async function applyTemplate(t, meal, day) {
  for (const i of t.items) {
    const f = i.foodId && S.foods.get(i.foodId);
    if (f && !i.quick && C.resolveAmount(f, i.qty, i.unit) !== null) await logFood(f, i.qty, i.unit, meal, day);
    else await saveEntry({ id: uid(), day, at: Date.now(), meal, foodId: null, name: i.name, brand: null, qty: 1, unit: 'quick', unitLabel: 'Quick add', amount: 0, n: i.n, quick: true });
  }
}
export async function copyEntries(list, toDay, toMeal) {
  for (const e of list) await saveEntry({ ...e, id: uid(), day: toDay, meal: toMeal || e.meal, at: Date.now() });
}

// ------------------------------------------------------------------ barcode scanner

export async function lookupBarcode(code) {
  const local = [...S.foods.values()].find(f => f.barcode && C.gtinMatch(f.barcode, code) && !f.archived);
  if (local) return { food: local, cached: true };
  let found = await API.offProduct(code);
  if (!found || found.per100.kcal === null) {
    const u = await API.usdaBarcode(code, settings().usdaKey).catch(() => null);
    if (u) found = u;
  }
  if (!found) return { food: null };
  found.barcode = code;
  for (const u of [found.image, found.imageSmall]) if (u) { const im = new Image(); im.src = u; }
  return { food: await ensureFood(found), cached: false };
}

export function openScanner({ meal, day = S.day } = {}) {
  let scanner = null, busy = false;
  const sh = openSheet({
    label: 'Scan barcode', full: true, cls: 'scan-wrap',
    onClose: () => scanner?.stop(),
    render: () => `<div class="scan-stage"><video playsinline muted aria-label="Camera preview"></video><div class="viewfinder" aria-hidden="true"></div></div>
      <div class="scan-top"><button class="icon-btn" data-a="close" aria-label="Close scanner">${icon('close')}</button>
        <button class="icon-btn" data-a="torch" aria-label="Torch" id="torch" hidden>${icon('torch')}</button></div>
      <p class="scan-hint" id="hint">Point at a barcode</p>
      <form class="scan-manual" data-submit="manual"><button type="button" class="icon-btn" style="background:rgba(255,255,255,.16);color:#fff;flex:none" data-a="aiphoto" aria-label="Photo of a label or meal">${icon('camera')}</button><input class="input" inputmode="numeric" placeholder="Or type the barcode" aria-label="Barcode number" id="man"><button class="btn small" style="background:#fff;color:#000">Find</button></form>`,
  });
  const hint = t => { sh.el.querySelector('#hint').textContent = t; };
  async function handle(code) {
    // Ignore codes while a result, editor or error sheet is open on top of the camera.
    if (busy || document.querySelectorAll('.sheet-wrap').length > 1) return;
    busy = true; beep(); hint(`Found ${code}. Looking it up…`);
    const loading = openSheet({ label: 'Looking up', render: () => `<div class="sheet-head"><h2>Looking up…</h2></div><p class="sub">${esc(code)}</p><div class="skel"></div><div class="skel" style="height:120px"></div><div class="skel"></div>` });
    let res;
    try { res = await lookupBarcode(code); }
    catch (e) {
      loading.close();
      const s = openSheet({
        label: 'Lookup failed', onClose: () => { busy = false; hint('Point at a barcode'); },
        render: () => `${sheetHead('Couldn’t look it up')}<div class="notice">${icon('wifi')}<div>${esc(e.message)}</div></div>
          <div class="stack" style="margin-top:var(--s4)"><button class="btn primary" data-a="manual">Enter from the label instead</button><button class="btn" style="width:100%" data-a="close">Try again</button></div>`,
      });
      s.actions.manual = () => { s.close(); openFoodEditor({ barcode: code, meal, day, fromScan: true, onDone: () => sh.close() }); };
      return;
    }
    loading.close();
    if (!res.food) {
      const s = openFoodEditor({ barcode: code, meal, day, fromScan: true, onDone: () => sh.close() });
      busy = false; hint('Point at a barcode');
      return s;
    }
    const fs = openFoodSheet(res.food, { meal, day, onDone: () => sh.close() });
    const prev = fs.onClose; fs.onClose = () => { prev?.(); busy = false; hint('Point at a barcode'); };
  }
  sh.actions.aiphoto = () => { busy = true; scanner?.stop(); sh.close(); photoRead({ meal, day }); };
  sh.actions.manual = () => {
    const raw = sh.el.querySelector('#man').value.replace(/\D/g, '');
    const code = C.canonicalGtin(raw);
    if (!C.gtinCheckValid(code)) { hint('That barcode number doesn’t look right. Check the digits.'); return; }
    sh.el.querySelector('#man').blur(); handle(code);
  };
  let torchOn = false;
  sh.actions.torch = async () => { torchOn = !torchOn; try { await scanner.setTorch(torchOn); } catch { /* unsupported */ } };
  scanner = new Scanner(sh.el.querySelector('video'), handle);
  scanner.start().then(() => { if (scanner.torchSupported) sh.el.querySelector('#torch').hidden = false; })
    .catch(e => hint(e.name === 'NotAllowedError' ? 'Camera access is off. Allow it in Settings › Safari › Camera, or type the barcode below.' : (e.message || 'Camera unavailable. Type the barcode below.')));
  return sh;
}
