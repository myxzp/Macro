// Restaurant menus: browse Saudi + international chains, look up an item's calories with Google AI
// (official published values when it can find them, otherwise a labelled estimate), save it for next time.
import * as C from './calc.js';
import { S, esc, fmt, icon, openSheet, sheetHead, toast, setKV, saveFood, num } from './core.js';
import { RESTAURANTS, CATS, restaurantById } from './restaurant-data.js';
import { callGemini, aiReady, openAiSetup, AiError } from './ai.js';
import { openFoodSheet } from './food.js';
import { uid } from './db.js';

const norm = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const slug = s => 'x-' + norm(s).replace(/\s+/g, '-').slice(0, 40);

export function findRestaurants(q, limit = 6) {
  const t = norm(q);
  if (t.length < 2) return [];
  return allRestaurants().filter(r => norm(r.name).includes(t) || norm(r.ar).includes(t) || norm(r.name).replace(/\s/g, '').includes(t.replace(/\s/g, ''))).slice(0, limit);
}

/** Built-in list plus any restaurants the user typed in before. */
function allRestaurants() {
  const extra = new Map();
  for (const f of S.foods.values()) if (f.restaurantId?.startsWith('x-') && !extra.has(f.restaurantId)) extra.set(f.restaurantId, { id: f.restaurantId, name: f.brand || 'Restaurant', ar: '', cat: 'mine', items: [] });
  return [...extra.values(), ...RESTAURANTS];
}
const savedFrom = rid => [...S.foods.values()].filter(f => f.restaurantId === rid && !f.archived).sort((a, b) => (b.useCount || 0) - (a.useCount || 0) || a.name.localeCompare(b.name));

// ------------------------------------------------------------------ AI lookups

async function estimateItem(r, item) {
  const prompt = `You are a nutrition researcher for a calorie-tracking app in Saudi Arabia.
Restaurant: "${r.name}"${r.ar ? ` (${r.ar})` : ''}, Saudi Arabia.
Item the user ordered: "${item.slice(0, 200)}".

Find this item's nutrition. Restaurants in Saudi Arabia publish calories on their menus and apps (SFDA rule), so first search the restaurant's Saudi website/app/menu or other reliable sources for the official calories of this exact item and size, and protein/carbs/fat if published. If only calories are official, estimate protein/carbs/fat so they are consistent with those calories (4/4/9 kcal per gram). If nothing official exists, estimate from a typical recipe and portion for this restaurant. If the user did not give a size, assume the regular/standard size and say so.

Reply with JSON only, no other text:
{"name": string (menu name incl. size), "servingGrams": number|null, "kcal": number, "protein": number, "carbs": number, "fat": number, "sugar": number|null, "fibre": number|null, "sodiumMg": number|null, "kcalSource": "official"|"estimate", "macroSource": "official"|"estimate", "sourceName": string|null (e.g. the website or app), "note": string (one short sentence)}`;
  return callGemini([{ text: prompt }], { search: true, prefer: 'flash' }); // saved after, so worth the more accurate model
}

async function loadMenu(r) {
  const prompt = `List up to 30 popular menu items currently sold by "${r.name}"${r.ar ? ` (${r.ar})` : ''} in Saudi Arabia, using their English menu names (include meals, sizes and drinks where common). Search their Saudi menu if you can. Reply with JSON only: {"items": [string]}`;
  const { json } = await callGemini([{ text: prompt }], { search: true });
  const items = (json.items || []).map(x => String(x).trim().slice(0, 80)).filter(Boolean).slice(0, 30);
  await setKV('menus', { ...(S.kv.menus || {}), [r.id]: { at: Date.now(), items } });
  return items;
}

function toFood(r, query, j, sources) {
  const v = k => { const x = num(j[k]); return x === null || x < 0 ? null : x; };
  const perItem = C.emptyNutrients();
  perItem.kcal = v('kcal'); perItem.protein = v('protein'); perItem.carbs = v('carbs'); perItem.fat = v('fat');
  perItem.sugar = v('sugar'); perItem.fibre = v('fibre'); perItem.sodium = v('sodiumMg');
  const g = v('servingGrams');
  const hasGrams = g > 5 && g < 3000;
  return {
    id: uid(), name: String(j.name || query).slice(0, 80), brand: r.name, barcode: null, source: 'restaurant', sourceId: null,
    restaurantId: r.id, query: norm(query), basis: 'g',
    per100: hasGrams ? C.scale(perItem, 10000 / g) : perItem,
    servings: [{ label: hasGrams ? `1 item (${fmt(g)} g)` : '1 item', amount: hasGrams ? g : 100 }],
    portionOnly: !hasGrams, packageAmount: null, derived: [],
    quality: C.isIncomplete(perItem) ? 'incomplete' : 'complete',
    kcalSource: j.kcalSource === 'official' ? 'official' : 'estimate', macroSource: j.macroSource === 'official' ? 'official' : 'estimate',
    sourceName: j.sourceName ? String(j.sourceName).slice(0, 60) : (sources[0]?.title || null), sourceUrl: sources[0]?.uri || null,
    aiNote: j.note ? String(j.note).slice(0, 200) : '',
    fav: false, archived: false, useCount: 0, lastUsed: 0, createdAt: Date.now(), lastUnit: 's0', lastQty: 1,
  };
}

/** Open (or look up, save and open) an item. */
async function openItem(r, text, ctx) {
  const q = norm(text);
  const existing = savedFrom(r.id).find(f => f.query === q || norm(f.name) === q);
  if (existing) return openFoodSheet(existing, { meal: ctx.meal, day: ctx.day, onDone: ctx.onDone });
  if (!aiReady()) return openAiSetup();
  const loading = openSheet({
    label: 'Looking up',
    render: () => `<div class="sheet-head"><h2>Looking up calories…</h2></div><p class="sub">${esc(text)} · ${esc(r.name)}<br>Searching for the restaurant's published numbers. This can take 10–20 seconds.</p><div class="skel"></div><div class="skel" style="height:110px"></div>`,
  });
  try {
    const { json, sources } = await estimateItem(r, text);
    if (!(num(json.kcal) > 0)) throw new AiError('empty', `Couldn't find calories for “${text}”. Try the exact menu name.`);
    const f = await saveFood(toFood(r, text, json, sources));
    loading.close();
    openFoodSheet(f, { meal: ctx.meal, day: ctx.day, onDone: ctx.onDone });
  } catch (e) {
    loading.close();
    toast(e.message || 'Could not look that up.');
  }
}

// ------------------------------------------------------------------ UI

export function openRestaurants(ctx = {}) {
  const st = { q: '', cat: 'all' };
  const list = () => {
    const t = norm(st.q);
    let rs = allRestaurants();
    if (st.cat !== 'all') rs = rs.filter(r => r.cat === st.cat);
    if (t) rs = rs.filter(r => norm(r.name).includes(t) || norm(r.ar).includes(t) || norm(r.name).replace(/\s/g, '').includes(t.replace(/\s/g, '')) || r.items.some(i => norm(i).includes(t)));
    const custom = t && !rs.some(r => norm(r.name) === t) ? `<button class="rowbtn" data-a="custom">${icon('plus')}<div class="grow"><div class="name">Use “${esc(st.q.trim())}”</div><div class="meta">A restaurant that isn't listed</div></div>${icon('right', 'sub')}</button>` : '';
    return (rs.map(r => {
      const n = savedFrom(r.id).length;
      return `<button class="rowbtn" data-a="rest" data-id="${esc(r.id)}"><div class="rest-mark">${esc((r.name.replace(/[^A-Za-z0-9%]/g, '') || r.name)[0] || '?')}</div><div class="grow"><div class="name">${esc(r.name)} <span class="sub" style="font-weight:500" lang="ar">${esc(r.ar)}</span></div><div class="meta">${esc((CATS.find(c => c[0] === r.cat) || [0, 'Your restaurants'])[1])}${n ? ` · ${n} saved item${n > 1 ? 's' : ''}` : ''}</div></div>${icon('right', 'sub')}</button>`;
    }).join('') + custom) || `<div class="empty-meal">No match. Type the full name to add any restaurant.</div>${custom}`;
  };
  const sh = openSheet({
    label: 'Restaurants', full: true,
    render: () => `${sheetHead('Restaurants')}
      <div class="search">${icon('search')}<input class="input" type="search" placeholder="Search restaurants · ابحث عن مطعم" aria-label="Search restaurants" data-i="q" autocomplete="off"></div>
      <div class="chips" role="group" aria-label="Category" style="margin-top:var(--s3)">${[['all', 'All'], ...CATS].map(([v, l]) => `<button class="chip" data-a="cat" data-v="${v}" aria-pressed="${st.cat === v}">${esc(l)}</button>`).join('')}</div>
      <div class="card" id="rl" style="margin-top:var(--s3);padding-block:var(--s1)">${list()}</div>
      <p class="sub">${RESTAURANTS.length}+ restaurants. Not listed? Type its name and tap “Use”. Calories are looked up from the restaurant's published numbers where available, otherwise estimated by AI.</p>`,
  });
  const paint = () => { sh.el.querySelector('#rl').innerHTML = list(); };
  sh.inputs.q = el => { st.q = el.value; paint(); };
  sh.actions.cat = t => { st.cat = t.dataset.v; sh.el.querySelectorAll('[data-a=cat]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === st.cat)); paint(); };
  const inner = { ...ctx, onDone: () => { sh.close(); ctx.onDone?.(); } };
  sh.actions.rest = t => { const r = allRestaurants().find(x => x.id === t.dataset.id); if (r) openRestaurant(r, inner); };
  sh.actions.custom = () => { const name = st.q.trim(); openRestaurant({ id: slug(name), name, ar: '', cat: 'mine', items: [] }, inner); };
  return sh;
}

export function openRestaurant(r, ctx = {}) {
  const st = { loading: false };
  const sh = openSheet({
    label: r.name, full: true,
    render: () => {
      const saved = savedFrom(r.id);
      const savedQ = new Set(saved.flatMap(f => [f.query, norm(f.name)]));
      const menu = [...new Set([...(r.items || []), ...((S.kv.menus || {})[r.id]?.items || [])])].filter(i => !savedQ.has(norm(i)));
      return `${sheetHead(r.name)}${r.ar ? `<p class="sub" lang="ar" style="margin-top:-12px">${esc(r.ar)}</p>` : ''}
        <form class="card stack" data-submit="go">
          <label class="field"><span>What did you order?</span><input class="input" id="ri" placeholder="e.g. spicy chicken meal, large" autocomplete="off" enterkeyhint="go"></label>
          <button class="btn primary">${icon('search')} Get calories</button>
        </form>
        ${saved.length ? `<div class="section-label">Your saved items</div><div class="card" style="margin-top:var(--s2);padding-block:var(--s1)">${saved.map(f => `<button class="rowbtn" data-a="saved" data-id="${esc(f.id)}"><div class="grow"><div class="name">${esc(f.name)}</div><div class="meta">${f.kcalSource === 'official' ? `<span class="badge" style="padding:1px 7px;font-size:.7rem">${icon('check')} official</span>` : '<span>AI estimate</span>'}${'<span class="dots">' + ['protein', 'carbs', 'fat'].map((k, i) => `<span class="dot ${['P', 'Cb', 'F'][i]}">${fmt(C.scale(f.per100, f.servings[0].amount)[k])}</span>`).join('') + '</span>'}</div></div><span class="kcal">${fmt(C.scale(f.per100, f.servings[0].amount).kcal)}</span></button>`).join('')}</div>` : ''}
        <div class="section-label">${menu.length ? 'Menu' : 'Menu items'}</div>
        <div class="card" style="margin-top:var(--s2);padding-block:var(--s1)">
          ${menu.map(i => `<button class="rowbtn" data-a="item" data-v="${esc(i)}"><div class="grow"><div class="name">${esc(i)}</div><div class="meta">Tap to get calories</div></div>${icon('right', 'sub')}</button>`).join('')}
          ${st.loading ? '<div class="skel"></div><div class="skel"></div><div class="skel"></div>' : `<button class="btn ghost" style="width:100%" data-a="menu">${icon('book')} ${(S.kv.menus || {})[r.id] ? 'Refresh the menu' : menu.length ? 'Show more menu items' : 'Load the menu'}</button>`}
        </div>
        <p class="sub">Calories marked <b>official</b> were found in the restaurant's published information. Others are AI estimates — check them and adjust the amount if your portion was different.</p>`;
    },
  });
  sh.actions.go = () => { const v = sh.el.querySelector('#ri').value.trim(); if (v.length < 2) return; sh.el.querySelector('#ri').blur(); openItem(r, v, { ...ctx, onDone: () => { sh.close(); ctx.onDone?.(); } }); };
  sh.actions.item = t => openItem(r, t.dataset.v, { ...ctx, onDone: () => { sh.close(); ctx.onDone?.(); } });
  sh.actions.saved = t => { const f = S.foods.get(t.dataset.id); if (f) openFoodSheet(f, { meal: ctx.meal, day: ctx.day, onDone: () => { sh.close(); ctx.onDone?.(); } }); };
  sh.actions.menu = async () => {
    if (!aiReady()) return openAiSetup();
    st.loading = true; sh.refresh();
    try { const items = await loadMenu(r); if (!items.length) toast("Couldn't find this restaurant's menu. Type your item above instead."); }
    catch (e) { toast(e.message || 'Could not load the menu.'); }
    st.loading = false; sh.refresh();
  };
  return sh;
}

export const restaurantName = id => restaurantById(id)?.name || '';
