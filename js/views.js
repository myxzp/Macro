// Main screens: Today, Search, Progress, Settings.
import * as C from './calc.js';
import * as DB from './db.js';
import {
  S, esc, fmt, g1, icon, macroDots, openSheet, sheetHead, toast, confirmBox, render, setKV, saveIn, removeIn,
  meals, mealById, settings, imperial, profile, activePlan, targets, dayEntries, dayWater, latestWeight, today,
  dayLabel, longDate, shortDate, kgOut, kgNum, kgIn, wUnit, mlOut, num, load, shareOrDownload, foodImage, photoUrl,
  removeEntry, saveEntry, APP_VERSION,
} from './core.js';
import { aiReady, photoRead, openDescribe, usage } from './ai.js';
import { openRestaurants } from './restaurants.js';
import { addMealPhoto, thumbStrip, mealPhotos, openPhotoViewer, openPhotoDiary, allMealPhotoIds, storageUsed } from './photos.js';
import {
  openAddSheet, openFoodSheet, openQuickAdd, servingText, saveTemplate, copyEntries, searchPanel, openScanner,
  openRecipeEditor,
} from './food.js';
import { openPlanWizard, openMyPlan, checkInCards, checkInActions, runCheckIn, weeklyText, effectiveResult } from './plan.js';
import { uid } from './db.js';

export const ACT = {};          // actions for the main view
export const viewHost = { el: null, actions: {}, inputs: {} }; // panel host for the Search tab
const prevUI = {};              // previous ring/bar values, for animating between renders

// ================================================================== TODAY

function planForDay(day) {
  const ps = [...S.plans].filter(p => p.startDay <= day).sort((a, b) => a.created - b.created);
  const p = ps[ps.length - 1] || (S.plans.length ? [...S.plans].sort((a, b) => a.created - b.created)[0] : null);
  if (!p) return null;
  const o = p.override || {};
  return { kcal: o.kcal ?? p.result.kcal, protein: o.protein ?? p.result.protein, carbs: o.carbs ?? p.result.carbs, fat: o.fat ?? p.result.fat };
}

export function renderToday() {
  const d = S.day, t = targets(), es = dayEntries(d);
  const eaten = { kcal: C.sumValue(es.map(e => e.n), 'kcal'), protein: C.sumValue(es.map(e => e.n), 'protein'), carbs: C.sumValue(es.map(e => e.n), 'carbs'), fat: C.sumValue(es.map(e => e.n), 'fat') };
  const R = 52, CIRC = 2 * Math.PI * R;
  const frac = t ? Math.min(1, eaten.kcal / t.kcal) : 0;
  const over = t && eaten.kcal > t.kcal;
  const remaining = t ? t.kcal - eaten.kcal : 0;
  const isToday = d === today();
  const yday = C.addDays(d, -1);

  const bar = (k, lab, cls, bg) => {
    const tg = t?.[k];
    const w = tg ? Math.min(100, (eaten[k] / tg) * 100) : 0;
    const left = tg ? tg - eaten[k] : null;
    return `<div class="macro"><div class="lab"><span class="${cls}">${lab}</span></div>
      <div class="track-bar"><i class="${bg}" data-w="${w}" style="width:${prevUI[k] ?? 0}%"></i></div>
      <div class="num" style="font-size:.85rem;font-weight:700">${fmt(eaten[k])}${tg ? `<span class="sub"> / ${fmt(tg)} g</span>` : ' g'}</div>
      <div class="sub">${left === null ? '&nbsp;' : left >= 0 ? `${fmt(left)} g left` : `${fmt(-left)} g over`}</div></div>`;
  };

  const mealCards = meals().map(m => {
    const list = es.filter(e => e.meal === m.id);
    const k = C.sumValue(list.map(e => e.n), 'kcal');
    return `<section class="card" aria-label="${esc(m.name)}">
      <div class="meal-head"><h3>${esc(m.name)}</h3><span class="num sub" style="font-size:.95rem;font-weight:700">${list.length ? fmt(k) + ' kcal' : ''}</span>
        <button class="icon-btn" data-a="mealphoto" data-id="${esc(m.id)}" aria-label="Add a photo of ${esc(m.name)}">${icon('camera')}</button>
        <button class="icon-btn" data-a="mealmenu" data-id="${esc(m.id)}" aria-label="${esc(m.name)} options">${icon('more')}</button>
        <button class="icon-btn tint addbtn" data-a="add" data-id="${esc(m.id)}" aria-label="Add food to ${esc(m.name)}">${icon('plus')}</button></div>
      ${thumbStrip(d, m.id)}
      ${list.length ? list.map(e => { const img = e.foodId && foodImage(S.foods.get(e.foodId)); return `<button class="rowbtn${S.flash.has(e.id) ? ' flash' : ''}" data-a="entry" data-id="${esc(e.id)}" aria-label="${esc(e.name)}, ${fmt(e.n.kcal)} kilocalories">
          ${img ? `<img class="fimg" src="${esc(img)}" alt="" loading="lazy">` : ''}<div class="grow"><div class="name">${esc(e.name)}</div><div class="meta"><span>${esc(servingText(e))}</span>${macroDots(e.n)}</div></div>
          <span class="kcal">${fmt(e.n.kcal)}</span></button>`; }).join('') : `<div class="empty-meal">Nothing logged yet</div>`}
    </section>`;
  }).join('');
  // entries whose meal was deleted
  const orphans = es.filter(e => !meals().some(m => m.id === e.meal));
  const orphanCard = orphans.length ? `<section class="card"><div class="meal-head"><h3>Other</h3></div>${orphans.map(e => `<button class="rowbtn" data-a="entry" data-id="${esc(e.id)}"><div class="grow"><div class="name">${esc(e.name)}</div><div class="meta">${esc(servingText(e))}</div></div><span class="kcal">${fmt(e.n.kcal)}</span></button>`).join('')}</section>` : '';

  const waterMl = dayWater(d).reduce((s, w) => s + w.ml, 0);
  const wTarget = t?.waterMl || 2000;
  const glassesN = Math.min(16, Math.ceil(wTarget / 250));
  const filled = Math.floor(waterMl / 250);

  return `<header class="top">
      <button class="icon-btn" data-a="prevday" aria-label="Previous day">${icon('left')}</button>
      <div class="title"><h1>${esc(dayLabel(d))}</h1><span class="sub">${esc(longDate(d))}</span></div>
      <button class="icon-btn" data-a="nextday" aria-label="Next day" ${isToday ? 'disabled' : ''}>${icon('right')}</button></header>
    <div class="stack">
    <section class="card hero" aria-label="Calories">
      <div class="ring ${over ? 'over' : ''}" role="img" aria-label="${t ? `${fmt(Math.abs(remaining))} kilocalories ${over ? 'over' : 'left'} of ${fmt(t.kcal)}` : `${fmt(eaten.kcal)} kilocalories eaten`}">
        <svg viewBox="0 0 120 120"><circle class="track" cx="60" cy="60" r="${R}"/><circle class="bar" id="ringbar" cx="60" cy="60" r="${R}" stroke-dasharray="${CIRC}" style="stroke-dashoffset:${CIRC * (1 - (prevUI.ring ?? 0))}" data-off="${CIRC * (1 - frac)}"/></svg>
        <div class="center"><div class="big" id="bigk" data-to="${Math.round(t ? Math.abs(remaining) : eaten.kcal)}">${fmt(prevUI.big ?? (t ? Math.abs(remaining) : eaten.kcal))}</div><div class="sub">${t ? (over ? 'kcal over' : 'kcal left') : 'kcal eaten'}</div></div>
      </div>
      <div class="sub num" style="font-size:.95rem">${t ? `${fmt(eaten.kcal)} eaten · ${fmt(t.kcal)} goal` : '<button class="btn small" data-a="plan">Set my calorie goal</button>'}</div>
      <div class="macros">${bar('protein', 'Protein', 'P', 'bgP')}${bar('carbs', 'Carbs', 'Cb', 'bgC')}${bar('fat', 'Fat', 'F', 'bgF')}</div>
    </section>
    ${checkInCards()}
    ${!t ? `<section class="card row-flex">${icon('target')}<div class="grow"><h3>Create your plan</h3><div class="sub">Calories and macros built for your body and goal.</div></div><button class="btn small primary" style="width:auto" data-a="plan">Start</button></section>`
      : `<button class="card row-flex" style="width:100%;text-align:left" data-a="myplan">${icon('target')}<div class="grow"><h3>My plan</h3><div class="sub">${esc(C.GOALS[activePlan().inputs.goal].label)} · ${esc(weeklyText(effectiveResult(activePlan().result, activePlan().inputs, activePlan().override).weeklyKg))}</div></div>${icon('right', 'sub')}</button>`}
    ${!es.length && dayEntries(yday).length ? `<button class="btn" style="width:100%" data-a="copyyday">${icon('copy')} Copy everything from ${esc(dayLabel(yday).toLowerCase())}</button>` : ''}
    ${mealCards}${orphanCard}
    <section class="card" aria-label="Water">
      <div class="meal-head">${icon('drop', 'P')}<h3>Water</h3><span class="num sub" style="font-weight:700">${esc(mlOut(waterMl))} / ${esc(mlOut(wTarget))}${t ? '' : ' (default)'}</span></div>
      <div class="glasses" role="group" aria-label="Glasses of water, 250 ml each">${Array.from({ length: glassesN }, (_, i) => `<button class="glass ${i < filled ? 'full' : ''}" data-a="glass" data-i="${i}" aria-label="${i < filled ? 'Remove last drink' : 'Add a 250 ml glass'}"></button>`).join('')}</div>
      <div class="row-flex" style="margin-top:var(--s3)"><button class="btn small" data-a="water" data-v="250">+${imperial() ? '8 fl oz' : '250 ml'}</button><button class="btn small" data-a="water" data-v="500">+${imperial() ? '17 fl oz' : '500 ml'}</button>
        ${waterMl ? `<button class="btn small ghost right" data-a="waterundo">Undo</button>` : ''}</div>
    </section>
    </div>`;
}

export function afterToday() {
  // count the big number up/down to its new value
  const bk = document.getElementById('bigk');
  if (bk) {
    const to = +bk.dataset.to, from = prevUI.big ?? to;
    prevUI.big = to;
    if (from !== to && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const t0 = performance.now(), dur = 600;
      const step = now => { const k = Math.min(1, (now - t0) / dur), e = 1 - (1 - k) ** 3; bk.textContent = fmt(Math.round(from + (to - from) * e)); if (k < 1 && bk.isConnected) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    } else bk.textContent = fmt(to);
  }
  S.flash.clear();
  const ring = document.getElementById('ringbar');
  const t = targets(), es = dayEntries(S.day);
  const eaten = C.sumValue(es.map(e => e.n), 'kcal');
  requestAnimationFrame(() => {
    if (ring) ring.style.strokeDashoffset = ring.dataset.off;
    document.querySelectorAll('.track-bar > i').forEach(i => { i.style.width = i.dataset.w + '%'; });
  });
  prevUI.ring = t ? Math.min(1, eaten / t.kcal) : 0;
  for (const k of ['protein', 'carbs', 'fat']) prevUI[k] = t?.[k] ? Math.min(100, (C.sumValue(es.map(e => e.n), k) / t[k]) * 100) : 0;
}

Object.assign(ACT, {
  prevday: () => { S.day = C.addDays(S.day, -1); S.anim = 'left'; render(); },
  nextday: () => { if (S.day < today()) { S.day = C.addDays(S.day, 1); S.anim = 'right'; render(); } },
  add: t => openAddSheet(t.dataset.id, S.day),
  entry: t => {
    const e = S.entries.find(x => x.id === t.dataset.id); if (!e) return;
    const f = e.foodId && S.foods.get(e.foodId);
    if (e.quick || !f) openQuickAdd({ entry: e });
    else openFoodSheet(f, { entry: e, day: e.day });
  },
  plan: () => openPlanWizard(),
  myplan: () => openMyPlan(),
  copyyday: async () => {
    const list = dayEntries(C.addDays(S.day, -1));
    await copyEntries(list, S.day);
    render(); toast(`Copied ${list.length} item${list.length > 1 ? 's' : ''}`);
  },
  water: async t => { await saveIn('water', S.water, { id: uid(), day: S.day, at: Date.now(), ml: +t.dataset.v }); render(); },
  waterundo: async () => {
    const last = dayWater(S.day).sort((a, b) => b.at - a.at)[0];
    if (last) { await removeIn('water', 'water', last.id); render(); }
  },
  glass: async t => {
    const filled = Math.floor(dayWater(S.day).reduce((s, w) => s + w.ml, 0) / 250);
    if (+t.dataset.i < filled) return ACT.waterundo();
    await saveIn('water', S.water, { id: uid(), day: S.day, at: Date.now(), ml: 250 }); render();
  },
  mealmenu: t => openMealMenu(t.dataset.id),
  mealphoto: t => {
    const meal = t.dataset.id, day = S.day;
    const sh = openSheet({
      label: 'Meal photo',
      render: () => `${sheetHead(`${mealById(meal).name}`)}<div class="card list">
        <button class="item" data-a="est">${icon('bolt')}<div><b>Estimate calories from a photo</b><div class="sub">AI guesses each food and portion — you check and adjust${aiReady() ? '' : ' · needs a free key'}</div></div></button>
        <button class="item" data-a="chat">${icon('chat')}<div><b>Tell Macro what you ate</b><div class="sub">Just type or speak it — the AI adds it for you</div></div></button>
        <button class="item" data-a="rest">${icon('bowl')}<div><b>Restaurant meal</b><div class="sub">Al Baik, Kudu, McDonald's, Starbucks… calories looked up for you</div></div></button>
        <button class="item" data-a="desc">${icon('edit')}<div><b>Type what you ate, with grams</b><div class="sub">e.g. “200 g rice, 150 g chicken” — macros worked out for you</div></div></button>
        <button class="item" data-a="label">${icon('book')}<div><b>Read a nutrition label</b><div class="sub">Copies the numbers from a pack into a new food</div></div></button>
        <button class="item" data-a="only">${icon('camera')}<div><b>Just save a photo</b><div class="sub">Adds it to your photo diary, nothing else</div></div></button></div>`,
    });
    sh.actions.est = () => { sh.close(); photoRead({ mode: 'meal', meal, day }); };
    sh.actions.label = () => { sh.close(); photoRead({ mode: 'label', meal, day }); };
    sh.actions.desc = () => { sh.close(); openDescribe({ meal, day }); };
    sh.actions.chat = () => { sh.close(); import('./chat.js').then(m => m.openChat()); };
    sh.actions.rest = () => { sh.close(); openRestaurants({ meal, day }); };
    sh.actions.only = () => { sh.close(); addMealPhoto(day, meal); };
  },
  photo: t => {
    const p = S.photos.find(x => x.id === t.dataset.id); if (!p) return;
    const ids = mealPhotos(p.day, p.meal).map(x => x.id);
    openPhotoViewer(ids, ids.indexOf(p.id));
  },
  diary: () => openPhotoDiary({ onGoToDay: goToDay }),
  dphoto: t => { const ids = allMealPhotoIds(); openPhotoViewer(ids, ids.indexOf(t.dataset.id), { onGoToDay: goToDay }); },
  ...checkInActions,
});

function openMealMenu(mealId) {
  const d = S.day, m = mealById(mealId);
  const list = dayEntries(d).filter(e => e.meal === mealId);
  const yList = dayEntries(C.addDays(d, -1)).filter(e => e.meal === mealId);
  const sh = openSheet({
    label: `${m.name} options`,
    render: () => `${sheetHead(m.name)}<div class="card list">
      <button class="item" data-a="quick">${icon('bolt')} Quick add calories</button>
      <button class="item" data-a="photo">${icon('camera')} Add a photo of this meal</button>
      ${yList.length ? `<button class="item" data-a="copyy">${icon('copy')} Copy ${esc(dayLabel(C.addDays(d, -1)).toLowerCase())}'s ${esc(m.name.toLowerCase())} (${yList.length})</button>` : ''}
      ${list.length && d !== today() ? `<button class="item" data-a="totoday">${icon('copy')} Copy this meal to today</button>` : ''}
      ${list.length ? `<button class="item" data-a="tpl">${icon('book')} Save as meal template</button>` : ''}
      ${list.length ? `<button class="item" data-a="clear" style="color:var(--danger)">${icon('trash')} Clear this meal</button>` : ''}
    </div>`,
  });
  sh.actions.quick = () => { sh.close(); openQuickAdd({ meal: mealId, day: d }); };
  sh.actions.photo = () => { sh.close(); addMealPhoto(d, mealId); };
  sh.actions.copyy = async () => { await copyEntries(yList, d, mealId); sh.close(); render(); toast(`Copied ${yList.length} item${yList.length > 1 ? 's' : ''}`); };
  sh.actions.totoday = async () => { await copyEntries(list, today(), mealId); sh.close(); toast('Copied to today'); };
  sh.actions.tpl = async () => { await saveTemplate(mealId, d); sh.close(); };
  sh.actions.clear = async () => {
    sh.close();
    for (const e of list) await removeEntry(e.id);
    render();
    toast(`Cleared ${m.name}`, { label: 'Undo', run: async () => { for (const e of list) await saveEntry(e); render(); } });
  };
}

// ================================================================== SEARCH TAB

const searchCtx = { meal: null, day: null, host: viewHost };
export function renderSearch() {
  searchCtx.meal ||= C.mealForTime(meals()).id;
  searchCtx.day = S.day;
  searchCtx.panel ||= searchPanel(searchCtx);
  viewHost.panelPaint = searchCtx.panel.paint;
  return `<header class="top" style="justify-content:flex-start"><h1>Search</h1></header>
    <div class="chips" role="group" aria-label="Add to meal" style="margin-bottom:var(--s3)">${meals().map(m => `<button class="chip" data-a="smeal" data-id="${esc(m.id)}" aria-pressed="${m.id === searchCtx.meal}">${esc(m.name)}</button>`).join('')}</div>
    ${S.day !== today() ? `<p class="sub">Adding to ${esc(dayLabel(S.day))}, ${esc(longDate(S.day))}</p>` : ''}
    ${searchCtx.panel.html()}`;
}
viewHost.actions.smeal = t => { searchCtx.meal = t.dataset.id; render(); };

// ================================================================== PROGRESS

const charts = new Map();
const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(es => es.forEach(e => drawChart(e.target))) : null;

function drawChart(el) {
  const spec = charts.get(el.dataset.chart);
  if (!spec || !el.isConnected) return;
  const W = el.clientWidth, H = el.clientHeight;
  if (!W) return;
  el.innerHTML = spec(W, H);
}

function barChart(days, values, goal) {
  return (W, H) => {
    const L = 36, B = 20, T = 8;
    const max = Math.max(goal ? goal * 1.15 : 0, ...values, 100) * 1.05;
    const y = v => T + (1 - v / max) * (H - T - B);
    const slot = (W - L) / days.length, bw = Math.max(2, Math.min(28, slot * 0.62));
    const ticks = [0, max / 3, (2 * max) / 3].map(v => Math.round(v / 100) * 100);
    let s = `<svg role="img" aria-label="Daily calories">`;
    for (const tk of ticks) s += `<line x1="${L}" x2="${W}" y1="${y(tk)}" y2="${y(tk)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(tk) + 3}" text-anchor="end">${fmt(tk)}</text>`;
    days.forEach((d, i) => {
      const v = values[i]; if (!v) return;
      const x = L + i * slot + (slot - bw) / 2;
      const col = goal && v > goal * 1.05 ? 'var(--warn)' : 'var(--accent)';
      s += `<rect x="${x.toFixed(1)}" y="${y(v).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0, H - B - y(v)).toFixed(1)}" rx="${Math.min(4, bw / 2)}" fill="${col}"><title>${shortDate(d)}: ${fmt(v)} kcal</title></rect>`;
    });
    const every = days.length <= 7 ? 1 : days.length <= 31 ? 7 : 30;
    days.forEach((d, i) => {
      if ((days.length - 1 - i) % every) return;
      const lab = days.length <= 7 ? C.parseDay(d).toLocaleDateString(undefined, { weekday: 'narrow' }) : shortDate(d);
      s += `<text x="${(L + i * slot + slot / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle">${esc(lab)}</text>`;
    });
    if (goal) s += `<line x1="${L}" x2="${W}" y1="${y(goal)}" y2="${y(goal)}" stroke="var(--ink)" stroke-dasharray="5 4" stroke-width="1.5" opacity=".55"/><text x="${W}" y="${y(goal) - 5}" text-anchor="end" style="fill:var(--ink)">Goal ${fmt(goal)}</text>`;
    return s + '</svg>';
  };
}

function weightChart(from, to, trend) {
  return (W, H) => {
    if (!trend.length) return '';
    const L = 40, B = 20, T = 10, n = C.daysBetween(from, to) || 1;
    const vals = trend.flatMap(p => [kgNum(p.kg), kgNum(p.avg7)]);
    const lo = Math.min(...vals) - 0.5, hi = Math.max(...vals) + 0.5;
    const x = d => L + (C.daysBetween(from, d) / n) * (W - L - 8);
    const y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    let s = `<svg role="img" aria-label="Weight and 7-day average">`;
    for (const v of [lo + 0.5, (lo + hi) / 2, hi - 0.5]) s += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(v) + 3}" text-anchor="end">${fmt(v, 1)}</text>`;
    for (const p of trend) s += `<circle cx="${x(p.day).toFixed(1)}" cy="${y(kgNum(p.kg)).toFixed(1)}" r="3" fill="var(--sub)" opacity=".55"/>`;
    s += `<path d="${trend.map((p, i) => `${i ? 'L' : 'M'}${x(p.day).toFixed(1)},${y(kgNum(p.avg7)).toFixed(1)}`).join('')}" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;
    s += `<text x="${L}" y="${H - 4}">${esc(shortDate(from))}</text><text x="${W - 8}" y="${H - 4}" text-anchor="end">${esc(shortDate(to))}</text>`;
    return s + '</svg>';
  };
}

export function renderProgress() {
  const N = S.range, end = today(), start = C.addDays(end, -(N - 1));
  const days = Array.from({ length: N }, (_, i) => C.addDays(start, i));
  const byDay = days.map(d => dayEntries(d));
  const kcals = byDay.map(l => C.sumValue(l.map(e => e.n), 'kcal'));
  const logged = byDay.map((l, i) => (l.length ? i : -1)).filter(i => i >= 0);
  const t = targets();
  const avg = k => (logged.length ? logged.reduce((s, i) => s + C.sumValue(byDay[i].map(e => e.n), k), 0) / logged.length : null);
  const kAvg = avg('kcal');
  const daysOnTarget = logged.filter(i => { const pt = planForDay(days[i]); return pt && Math.abs(kcals[i] - pt.kcal) <= pt.kcal * 0.1; }).length;

  let streak = 0;
  for (let d = dayEntries(end).length ? end : C.addDays(end, -1); dayEntries(d).length; d = C.addDays(d, -1)) streak++;

  charts.set('kcal', barChart(days, kcals, t?.kcal));
  const wIn = S.weights.filter(w => w.day >= C.addDays(start, -6) && w.day <= end);
  const trend = C.weightTrend(wIn).filter(p => p.day >= start);
  charts.set('weight', weightChart(start, end, trend));
  const lw = latestWeight();
  const wChange = trend.length > 1 ? trend[trend.length - 1].avg7 - trend[0].avg7 : null;

  const all = logged.flatMap(i => byDay[i].map(e => e.n));
  const tot = C.total(all);
  const macroRow = (k, lab, cls, bg) => {
    const a = avg(k), tg = t?.[k];
    return `<div class="macro" style="margin-top:var(--s3)"><div class="lab"><span class="${cls}">${lab}</span><span class="num">${fmt(a)} g${tg ? `<span class="sub"> / ${fmt(tg)}</span>` : ''}</span></div>
      <div class="track-bar"><i class="${bg}" style="width:${tg && a ? Math.min(100, (a / tg) * 100) : 0}%"></i></div></div>`;
  };

  return `<header class="top" style="justify-content:flex-start"><h1>Progress</h1></header>
    <div class="seg" role="group" aria-label="Range">${[[7, 'Week'], [30, 'Month'], [90, '3M']].map(([v, l]) => `<button data-a="range" data-v="${v}" aria-pressed="${S.range === v}">${l}</button>`).join('')}</div>
    <div class="stack" style="margin-top:var(--s4)">
    <section class="card">
      <div class="stat-row"><div class="stat"><b>${fmt(kAvg)}</b><span class="sub">avg kcal</span></div><div class="stat"><b>${logged.length}/${N}</b><span class="sub">days logged</span></div><div class="stat"><b>${streak}</b><span class="sub">day streak</span></div></div>
      ${logged.length ? `<div class="chart" data-chart="kcal"></div><p class="sub">${daysOnTarget} of ${logged.length} logged days within 10% of target.</p>`
        : `<div class="empty">${icon('chart')}<p>Log a few days and your calorie chart will appear here.</p></div>`}
    </section>
    ${photoCard()}
    <section class="card"><h3>Average macros</h3>${macroRow('protein', 'Protein', 'P', 'bgP')}${macroRow('carbs', 'Carbs', 'Cb', 'bgC')}${macroRow('fat', 'Fat', 'F', 'bgF')}</section>
    <section class="card">
      <div class="meal-head"><h3>Weight</h3><button class="btn small primary" style="width:auto" data-a="logweight">Log weight</button></div>
      <div class="stat-row"><div class="stat"><b>${lw ? esc(kgOut(lw.kg)) : '—'}</b><span class="sub">latest</span></div><div class="stat"><b>${wChange === null ? '—' : (wChange > 0 ? '+' : wChange < 0 ? '−' : '') + esc(kgOut(Math.abs(wChange)))}</b><span class="sub">trend change</span></div><div class="stat"><b>${trend.length ? esc(kgOut(trend[trend.length - 1].avg7)) : '—'}</b><span class="sub">7-day avg</span></div></div>
      ${trend.length ? `<div class="chart" data-chart="weight"></div><p class="sub"><span style="color:var(--accent)">━</span> 7-day average · <span style="opacity:.6">●</span> weigh-ins</p>`
        : `<div class="empty">${icon('scale')}<p>Weigh in a few times a week, at the same time of day, to see your trend.</p></div>`}
    </section>
    <section class="card"><h3>Nutrient report</h3><p class="sub">Average per logged day, ${N === 7 ? 'this week' : N === 30 ? 'last 30 days' : 'last 90 days'}.</p>
      ${logged.length ? `<table class="label-table"><tbody>${C.NUTRIENTS.map(n => {
        const v = tot[n.k].value === null ? null : tot[n.k].value / logged.length;
        return `<tr><td>${n.label}</td><td>${v === null ? '—' : (n.unit === 'kcal' ? fmt(v) : n.unit === 'mg' ? fmt(v) : g1(v)) + ' ' + n.unit}${tot[n.k].coverage === 'partial' ? '*' : ''}</td></tr>`;
      }).join('')}</tbody></table><p class="sub">* Some foods don't list this nutrient, so the real figure is likely higher.</p>` : '<div class="empty-meal">No data yet.</div>'}
    </section>
    ${S.plans.length ? `<section class="card"><h3>Plan history</h3>${[...S.plans].sort((a, b) => b.created - a.created).slice(0, 12).map(p => {
      const o = p.override || {}, r = p.result;
      return `<div class="rowbtn" style="cursor:default"><div class="grow"><div class="name">${esc(C.GOALS[p.inputs.goal].label)} · ${fmt(o.kcal ?? r.kcal)} kcal</div>
        <div class="meta">${esc(shortDate(p.startDay))} · P ${fmt(o.protein ?? r.protein)} · C ${fmt(o.carbs ?? r.carbs)} · F ${fmt(o.fat ?? r.fat)} g · ${esc({ onboarding: 'first plan', manual: 'adjusted', checkIn: 'check-in', weightChange: 'recalculated', updated: 'updated' }[p.reason] || '')}</div></div>
        ${p.id === S.kv.activePlanId ? '<span class="badge">Active</span>' : ''}</div>`;
    }).join('')}</section>` : ''}
    </div>`;
}

function photoCard() {
  const ids = allMealPhotoIds();
  return `<section class="card"><div class="meal-head"><h3>Photo diary</h3>${ids.length ? `<button class="btn small ghost" data-a="diary">See all ${ids.length}</button>` : ''}</div>
    ${ids.length ? `<div class="photo-grid">${ids.slice(0, 6).map(id => { const p = S.photos.find(x => x.id === id); return `<button class="thumb big" data-a="dphoto" data-id="${esc(id)}" aria-label="${esc(mealById(p.meal).name)} photo, ${esc(longDate(p.day))}"><img src="${photoUrl(id)}" alt="" loading="lazy"><span>${esc(shortDate(p.day))}</span></button>`; }).join('')}</div>`
      : `<div class="empty-meal">Tap the camera on any meal in Today to photograph what you eat. Your photos are kept here, day by day.</div>`}</section>`;
}

function goToDay(d) { S.tab = 'today'; S.day = d; render(); window.scrollTo(0, 0); }

export function afterSettings() {
  storageUsed().then(u => { const el = document.getElementById('usage'); if (el && u) el.textContent = `, using about ${u > 1e9 ? (u / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(u / 1e6)) + ' MB'}`; });
}

export function afterProgress() {
  document.querySelectorAll('.chart[data-chart]').forEach(el => { drawChart(el); ro?.observe(el); });
}

Object.assign(ACT, {
  range: t => { S.range = +t.dataset.v; render(); },
  logweight: () => openWeightSheet(),
});

function openWeightSheet() {
  const st = { day: today() };
  const lw = latestWeight();
  const sh = openSheet({
    label: 'Log weight',
    render: () => `${sheetHead('Log weight')}
      <form class="stack" data-submit="save">
        <div class="grid2"><label class="field"><span>Weight (${wUnit()})</span><input class="input num" id="wv" inputmode="decimal" value="${lw ? fmt(kgNum(lw.kg), 1).replace(/,/g, '') : ''}" autofocus></label>
        <label class="field"><span>Date</span><input class="input" id="wd" type="date" value="${st.day}" max="${today()}"></label></div>
        <p class="sub" id="werr" style="color:var(--danger)"></p>
        <button class="btn primary">Save</button></form>
      <div class="section-label">Recent</div>
      <div class="card" style="margin-top:var(--s2);padding-block:var(--s1)">${[...S.weights].sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, 10).map(w => `<div class="rowbtn" style="cursor:default"><div class="grow">${esc(longDate(w.day))}</div><span class="kcal">${esc(kgOut(w.kg))}</span><button class="icon-btn" data-a="del" data-id="${esc(w.id)}" aria-label="Delete weigh-in on ${esc(longDate(w.day))}">${icon('trash')}</button></div>`).join('') || '<div class="empty-meal">No weigh-ins yet.</div>'}</div>`,
  });
  sh.actions.save = async () => {
    const v = num(sh.el.querySelector('#wv').value), d = sh.el.querySelector('#wd').value || today();
    const kg = v === null ? null : kgIn(v);
    if (!(kg >= 25 && kg <= 350)) { sh.el.querySelector('#werr').textContent = 'Enter a valid weight.'; return; }
    await saveIn('weights', S.weights, { id: uid(), day: d > today() ? today() : d, at: Date.now(), kg: +kg.toFixed(2) });
    await runCheckIn();
    sh.close(); render(); toast('Weight saved');
  };
  sh.actions.del = async t => { await removeIn('weights', 'weights', t.dataset.id); await runCheckIn(); sh.refresh(); render(); };
}

// ================================================================== SETTINGS

export function renderSettings() {
  const st = settings(), p = activePlan();
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  return `<header class="top" style="justify-content:flex-start"><h1>Settings</h1></header>
    <div class="stack">
    <section class="card list">
      <button class="item" data-a="myplan2">${icon('target')}<div><b>My plan</b><div class="sub">${p ? `${esc(C.GOALS[p.inputs.goal].label)} · ${fmt(targets().kcal)} kcal` : 'Not set up yet'}</div></div>${icon('right', 'chev')}</button>
      <div class="item"><span class="grow">Units</span><div class="seg" style="width:200px">${['metric', 'imperial'].map(u => `<button data-a="units" data-v="${u}" aria-pressed="${st.units === u}">${u === 'metric' ? 'Metric' : 'Imperial'}</button>`).join('')}</div></div>
    </section>

    <div class="section-label">Meals</div>
    <section class="card">
      ${meals().map(m => `<div class="row-flex" style="margin-bottom:var(--s2)"><input class="input grow" aria-label="Meal name" value="${esc(m.name)}" data-c="mealname" data-id="${esc(m.id)}">
        <input class="input" style="width:132px" type="time" aria-label="${esc(m.name)} usually starts at" value="${String(Math.floor(m.start / 60)).padStart(2, '0')}:${String(m.start % 60).padStart(2, '0')}" data-c="mealtime" data-id="${esc(m.id)}">
        <button class="icon-btn" data-a="delmeal" data-id="${esc(m.id)}" aria-label="Delete ${esc(m.name)}" ${meals().length <= 1 ? 'disabled' : ''}>${icon('trash')}</button></div>`).join('')}
      <button class="btn small" data-a="addmeal">${icon('plus')} Add meal</button>
      <p class="sub">The start time decides which meal the scanner and search pick automatically.</p>
    </section>

    <div class="section-label">Food databases</div>
    <section class="card stack">
      <label class="field"><span>USDA FoodData Central API key (free, optional)</span><input class="input" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste your key" value="${esc(st.usdaKey)}" data-c="usdakey"></label>
      <p class="sub">Adds generic foods (fruit, meat, rice…) to search and a second barcode source. Get a key in a minute at <a href="https://fdc.nal.usda.gov/api-key-signup" target="_blank" rel="noopener">fdc.nal.usda.gov/api-key-signup</a>. It is stored only on this device.</p>
      <p class="sub">Barcodes use Open Food Facts (free, no key). Every product you scan is saved here so it works offline next time.</p>
    </section>

    <div class="section-label">Photo reading (AI)</div>
    <section class="card stack">
      <label class="field"><span>Google AI key (free)</span><input class="input" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste your key" value="${esc(st.aiKey || '')}" data-c="aikey"></label>
      ${(() => { const u = usage(); const ex = Object.keys(u.exhausted || {}); return `<div class="sub">AI requests today: <b>${u.n}</b>${u.saved ? ` · ${u.saved} handled on your phone with no AI` : ''}${ex.length ? ` · used up today: ${ex.map(esc).join(', ')}` : ''}. Google's free daily allowance resets at 11:00 (Saudi time).</div>`; })()}
      ${(() => { const e = S.kv.aiLastError; if (!e || Date.now() - e.at > 864e5) return ''; return `<div class="sub">Last message from Google (${new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}, ${esc(e.model || '')}): ${esc(e.msg || '')}</div>`; })()}
      <button class="btn small" data-a="aitest">${icon('check')} Test connection (uses 1 request)</button>
      <div id="aitestout"></div>
      <p class="sub">Lets Macro read nutrition labels and estimate meals from photos. Get a free key at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> (Create API key → copy → paste here). Photos you read are sent to Google; on the free tier Google may use them to improve its products. The key stays on this phone.</p>
    </section>

    <div class="section-label">Your data</div>
    <section class="card list">
      <button class="item" data-a="trash">${icon('trash')} Recently deleted${(S.kv.trash || []).length ? ` (${(S.kv.trash || []).length})` : ''}${icon('right', 'chev')}</button>
      <button class="item" data-a="csv">${icon('copy')} Export logs as CSV</button>
      <button class="item" data-a="backup">${icon('book')} Back up everything (JSON)</button>
      <label class="item" style="cursor:pointer">${icon('right')} Restore from a backup<input type="file" accept="application/json,.json" data-c="restore" class="sr"></label>
      <button class="item" data-a="wipe" style="color:var(--danger)">${icon('trash')} Delete all data</button>
    </section>
    <p class="sub">Your data lives only on this device: ${S.entries.length.toLocaleString()} log entries, ${S.photos.length.toLocaleString()} photos<span id="usage"></span>. Back up now and then — if you delete the app or clear Safari data, it's gone. Backups include your photos.</p>

    ${standalone ? '' : `<div class="notice">${icon('warn')}<div><b>Add Macro to your Home Screen.</b> In Safari tap Share → “Add to Home Screen”, then always open it from the icon. The Home Screen app keeps its own data, separate from this Safari tab.</div></div>`}

    <div class="section-label">About</div>
    <section class="card"><p class="sub" style="margin:0">Macro · version ${APP_VERSION}. <button class="btn small ghost" style="padding:0;min-height:32px" data-a="whatsnew">What's new</button><br> Product data © Open Food Facts contributors (ODbL). Generic food data: USDA FoodData Central (public domain). Plan calculations use Mifflin-St Jeor or Katch-McArdle and are general guidance, not medical advice.</p></section>
    </div>`;
}

Object.assign(ACT, {
  myplan2: () => openMyPlan(),
  whatsnew: () => openWhatsNew(),
  trash: () => {
    const sh = openSheet({
      label: 'Recently deleted',
      render: () => {
        const items = [...(S.kv.trash || [])].filter(t => Date.now() - t.at < 30 * 864e5).reverse();
        return `${sheetHead('Recently deleted')}<p class="sub" style="margin-top:-8px">Deleted log entries are kept for 30 days.</p>
          <div class="card" style="padding-block:var(--s1)">${items.length ? items.map(t => `<div class="rowbtn" style="cursor:default"><div class="grow"><div class="name">${esc(t.entry.name)}</div><div class="meta">${esc(mealById(t.entry.meal).name)} · ${esc(dayLabel(t.entry.day))}, ${esc(shortDate(t.entry.day))} · ${fmt(t.entry.n.kcal)} kcal</div></div><button class="btn small" data-a="restore" data-id="${esc(t.entry.id)}">Restore</button></div>`).join('') : '<div class="empty-meal">Nothing deleted recently.</div>'}</div>`;
      },
    });
    sh.actions.restore = async t => {
      const it = (S.kv.trash || []).find(x => x.entry.id === t.dataset.id); if (!it) return;
      await saveEntry(it.entry); sh.refresh(); render(); toast(`Restored ${it.entry.name} to ${dayLabel(it.entry.day)}`);
    };
  },
  aitest: async t => {
    const box = document.getElementById('aitestout');
    t.disabled = true; box.innerHTML = '<div class="skel"></div>';
    const { diagnose } = await import('./ai.js');
    const rows = await diagnose();
    box.innerHTML = `<div class="card" style="padding:var(--s3);background:var(--fill);box-shadow:none">${rows.map(([k, v, ok]) => `<div style="display:flex;gap:8px;padding:4px 0"><span style="color:${ok ? 'var(--accent)' : 'var(--danger)'}">${ok ? '✓' : '✕'}</span><div><b>${esc(k)}</b><div class="sub" style="word-break:break-word">${esc(v)}</div></div></div>`).join('')}</div>`;
    t.disabled = false;
  },
  units: async t => { await setKV('settings', { ...settings(), units: t.dataset.v }); render(); },
  addmeal: async () => { await setKV('meals', [...meals(), { id: uid(), name: 'New meal', start: 15 * 60 }]); render(); },
  delmeal: async t => {
    const id = t.dataset.id;
    if (S.entries.some(e => e.meal === id)) return toast('This meal has logged food, so it can’t be deleted. Rename it instead.');
    await setKV('meals', meals().filter(m => m.id !== id)); render();
  },
  csv: async () => {
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['date', 'meal', 'food', 'brand', 'serving', 'amount', 'unit', ...C.NUTRIENTS.map(n => `${n.k}_${n.unit}`)];
    const rows = [...S.entries].sort((a, b) => (a.day === b.day ? a.at - b.at : a.day < b.day ? -1 : 1)).map(e => {
      const f = e.foodId && S.foods.get(e.foodId);
      return [e.day, mealById(e.meal).name, e.name, e.brand, servingText(e), e.quick ? '' : +(+e.amount).toFixed(1), e.quick ? '' : f?.basis || '', ...C.KEYS.map(k => (e.n[k] === null ? '' : +e.n[k].toFixed(2)))].map(q).join(',');
    });
    const water = S.water.reduce((m, w) => m.set(w.day, (m.get(w.day) || 0) + w.ml), new Map());
    const wRows = [...water.entries()].sort().map(([d, ml]) => [d, 'Water', 'Water', '', `${ml} ml`, ml, 'ml'].map(q).join(','));
    await shareOrDownload(`macro-log-${today()}.csv`, [head.map(q).join(','), ...rows, ...wRows].join('\n'), 'text/csv');
  },
  backup: async () => shareOrDownload(`macro-backup-${today()}.json`, JSON.stringify(await DB.dump()), 'application/json'),
  wipe: async () => {
    if (!(await confirmBox('Delete all data?', 'Every log, food, weight and plan on this device will be erased. This cannot be undone.', 'Delete everything', true))) return;
    await DB.clearAll(); await load(); S.day = today(); render(); toast('All data deleted');
  },
});

export const CHANGE = {
  mealname: async el => { await setKV('meals', meals().map(m => (m.id === el.dataset.id ? { ...m, name: el.value.trim() || m.name } : m))); },
  mealtime: async el => {
    const [h, m] = (el.value || '00:00').split(':').map(Number);
    await setKV('meals', meals().map(x => (x.id === el.dataset.id ? { ...x, start: h * 60 + m } : x)));
  },
  aikey: async el => { await setKV('settings', { ...settings(), aiKey: el.value.replace(/\s+/g, '') }); await setKV('aiModels', null); toast(el.value.trim() ? 'Photo reading is ready' : 'AI key removed'); },
  usdakey: async el => { await setKV('settings', { ...settings(), usdaKey: el.value.trim() }); toast(el.value.trim() ? 'USDA key saved' : 'USDA key removed'); },
  restore: async el => {
    const file = el.files?.[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!(await confirmBox('Restore this backup?', 'Everything currently on this device will be replaced by the backup.', 'Restore', true))) return;
      await DB.restore(data); await load(); render(); toast('Backup restored');
    } catch (e) { toast(e.message || 'That file could not be read.'); }
    el.value = '';
  },
};

/** "What's new": renders CHANGELOG.md (cached for offline by the service worker). */
export async function openWhatsNew() {
  let md = '';
  try { md = await (await fetch('CHANGELOG.md', { cache: 'no-cache' })).text(); } catch { md = ''; }
  const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  let html = '', inList = false;
  for (const line of md.split('\n')) {
    if (/^##\s/.test(line)) { if (inList) { html += '</ul></div>'; inList = false; } html += `<h3 style="margin-top:var(--s5)">${inline(line.replace(/^##\s*/, ''))}</h3>`; }
    else if (/^\s*-\s/.test(line)) { if (!inList) { html += '<div class="card" style="margin-top:var(--s2)"><ul style="margin:0;padding-left:1.1em;display:grid;gap:6px">'; inList = true; } html += `<li${/^\s{2,}-/.test(line) ? ' style="margin-left:1em;list-style:circle"' : ''}>${inline(line.replace(/^\s*-\s*/, ''))}</li>`; }
  }
  if (inList) html += '</ul></div>';
  openSheet({ label: "What's new", full: true, render: () => `${sheetHead("What's new")}${html || '<p class="sub">Could not load the changelog. Connect to the internet once and try again.</p>'}` });
}
