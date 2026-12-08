// Onboarding / My Plan wizard, Your Plan screen, manual adjust, weekly check-in.
import * as C from './calc.js';
import {
  S, esc, fmt, icon, openSheet, sheetHead, toast, render, setKV, saveIn, activePlan, targets, profile, settings,
  imperial, kgOut, kgNum, kgIn, wUnit, mlOut, latestWeight, today, num, shortDate,
} from './core.js';
import { macroLegend } from './food.js';
import { uid } from './db.js';

const goalVerb = { cut: 'Cutting', maintain: 'Maintaining', leanBulk: 'Lean bulking', bulk: 'Bulking', recomp: 'Recomposition' };
/** Weekly change actually implied by the targets in use (manual/check-in adjustments included). */
export function effectiveResult(result, inputs, override) {
  if (!override?.kcal) return result;
  const weeklyKg = +(((override.kcal - result.tdee) * 7) / C.PLAN_CONST.kcalPerKg).toFixed(2);
  let targetDate = null;
  const tgt = inputs.targetKg;
  if (tgt && Math.abs(weeklyKg) >= 0.02 && Math.sign(tgt - inputs.weightKg) === Math.sign(weeklyKg)) targetDate = C.addDays(today(), Math.round(((tgt - inputs.weightKg) / weeklyKg) * 7));
  return { ...result, weeklyKg, targetDate };
}
export const weeklyText = kg => (Math.abs(kg) < 0.02 ? 'steady weight' : `${kg > 0 ? '+' : '−'}${imperial() ? fmt(Math.abs(kg) / C.KG_PER_LB, 2) + ' lb' : fmt(Math.abs(kg), 2) + ' kg'}/week`);

function defaultsFromState() {
  const p = profile(), ap = activePlan(), lw = latestWeight();
  const base = ap?.inputs || p || {};
  return {
    sex: base.sex || null, age: base.age || null, heightCm: base.heightCm || null, weightKg: lw?.kg || base.weightKg || null,
    bodyFat: base.bodyFat ?? null, bfKnown: base.bodyFat !== null && base.bodyFat !== undefined,
    activity: base.activity || null, trainingDays: base.trainingDays ?? 3, trainingType: base.trainingType || 'weights',
    goal: base.goal || null, pace: base.pace || 'moderate', targetKg: base.targetKg ?? null,
  };
}

const opt = (act, val, cur, title, ex = '') => `<button class="opt" data-a="${act}" data-v="${esc(val)}" aria-pressed="${String(cur) === String(val)}"><b>${esc(title)}</b>${ex ? `<span>${esc(ex)}</span>` : ''}</button>`;

// ------------------------------------------------------------------ Your Plan view (shared)

function projection(result, inputs) {
  const w0 = inputs.weightKg, wk = result.weeklyKg;
  let weeks = 12;
  if (result.targetDate) weeks = Math.min(52, Math.max(2, Math.ceil(C.daysBetween(today(), result.targetDate) / 7)));
  const pts = [];
  for (let i = 0; i <= weeks; i++) {
    let w = w0 + wk * i;
    if (inputs.targetKg !== null && result.targetDate && ((wk < 0 && w < inputs.targetKg) || (wk > 0 && w > inputs.targetKg))) w = inputs.targetKg;
    pts.push(kgNum(w));
  }
  const W = 320, H = 130, pad = 22;
  const lo = Math.min(...pts) - 1, hi = Math.max(...pts) + 1;
  const x = i => pad + (i / weeks) * (W - pad * 2), y = v => 10 + (1 - (v - lo) / (hi - lo)) * (H - 34);
  const path = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Projected weight from ${fmt(pts[0], 1)} to ${fmt(pts[pts.length - 1], 1)} ${wUnit()} over ${weeks} weeks">
    <path d="${path}" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round"/>
    <circle cx="${x(0)}" cy="${y(pts[0])}" r="4" fill="var(--accent)"/><circle cx="${x(weeks)}" cy="${y(pts[weeks])}" r="4" fill="var(--accent)"/>
    <text x="${x(0)}" y="${H - 4}" style="font-size:10px;fill:var(--sub)">Now · ${fmt(pts[0], 1)}</text>
    <text x="${x(weeks)}" y="${H - 4}" text-anchor="end" style="font-size:10px;fill:var(--sub)">${weeks} wk · ${fmt(pts[weeks], 1)} ${wUnit()}</text></svg>`;
}

export function planBody(result0, inputs, override = null) {
  const result = effectiveResult(result0, inputs, override);
  const t = { kcal: override?.kcal ?? result.kcal, protein: override?.protein ?? result.protein, carbs: override?.carbs ?? result.carbs, fat: override?.fat ?? result.fat };
  const lm = result.usedLeanMass;
  const delta = Math.round(t.kcal - result.tdee);
  return `<div class="card" style="text-align:center;padding:var(--s5) var(--s4)">
      <span class="badge">${icon('target')} ${esc(goalVerb[inputs.goal])} · ${esc(weeklyText(result.weeklyKg))}</span>
      <div class="big num" style="margin-top:var(--s4)">${fmt(t.kcal)}</div><div class="sub">kcal per day${override ? ' · adjusted by you' : ''}</div>
      <div class="donut-wrap" style="margin-top:var(--s4)">${donutBig(t)}${macroLegend(t)}</div>
    </div>
    <div class="card kv">
      <div><b>${fmt(result.fibre)} g</b><span class="sub">fibre</span></div>
      <div><b>${esc(mlOut(result.waterMl))}</b><span class="sub">water</span></div>
      <div><b>${result.targetDate ? esc(shortDate(result.targetDate)) : '—'}</b><span class="sub">${inputs.targetKg ? `reach ${esc(kgOut(inputs.targetKg))}` : 'no target set'}</span></div>
    </div>
    <div class="card"><h3>Projected weight</h3><div style="margin-top:var(--s2)">${projection(result, inputs)}</div><p class="sub">An estimate. Real progress is never a straight line — the weekly check-in adjusts for it.</p></div>
    ${result.notes.map(n => `<div class="notice">${icon('warn')}<div>${esc(n)}</div></div>`).join('')}
    <div class="card"><details class="why"><summary>Why these numbers</summary>
      <p><b>Resting energy (BMR): ${fmt(result.bmr)} kcal.</b> ${lm ? 'Worked out from your lean mass (Katch-McArdle), because you gave your body-fat %.' : 'Worked out from your sex, age, height and weight (Mifflin-St Jeor).'}</p>
      <p><b>Daily energy use (TDEE): ${fmt(result.tdee)} kcal.</b> BMR × ${result.mult} for your daily activity${inputs.trainingType !== 'none' && inputs.trainingDays ? ` and ${inputs.trainingDays} training day${inputs.trainingDays > 1 ? 's' : ''} a week` : ''}.</p>
      <p><b>${delta < 0 ? `Deficit: ${fmt(-delta)} kcal/day.` : delta > 0 ? `Surplus: ${fmt(delta)} kcal/day.` : 'No deficit or surplus.'}</b> About 7,700 kcal equals 1 kg of body weight, so this gives ${esc(weeklyText(result.weeklyKg))}.</p>
      <p><b>Protein ${fmt(t.protein)} g</b> (${C.GOALS[inputs.goal].protein} g per kg of ${lm ? 'lean mass' : 'body weight'}) protects muscle. <b>Fat ${fmt(t.fat)} g</b> (at least 0.8 g/kg and 20% of calories) supports hormones. <b>Carbs ${fmt(t.carbs)} g</b> fill the rest and fuel training.</p>
      <p>Never below ${inputs.sex === 'male' ? '1,500' : '1,200'} kcal or your BMR, and weight loss is capped at 1% of body weight a week. This is general guidance, not medical advice.</p>
    </details></div>`;
}

function donutBig(t) {
  const p = t.protein * 4, c = t.carbs * 4, f = t.fat * 9, tot = p + c + f || 1;
  let off = 25;
  const seg = (v, col) => { const len = (v / tot) * 100; const s = `<circle cx="21" cy="21" r="15.9" fill="none" stroke="${col}" stroke-width="5" stroke-dasharray="${len} ${100 - len}" stroke-dashoffset="${off}"/>`; off -= len; return s; };
  return `<svg class="donut" style="width:110px;height:110px" viewBox="0 0 42 42" aria-hidden="true">${seg(p, 'var(--p)')}${seg(c, 'var(--c)')}${seg(f, 'var(--f)')}</svg>`;
}

// ------------------------------------------------------------------ wizard

export function openPlanWizard({ startStep = 0 } = {}) {
  const st = { step: startStep, units: settings().units, ...defaultsFromState(), override: null };
  const STEPS = 6;
  const valid = () => {
    if (st.step === 0) return !!st.sex;
    if (st.step === 1) return st.age >= 16 && st.age <= 100 && st.heightCm >= 120 && st.heightCm <= 230 && st.weightKg >= 30 && st.weightKg <= 300;
    if (st.step === 2) return !st.bfKnown || (st.bodyFat >= 3 && st.bodyFat <= 60);
    if (st.step === 3) return !!st.activity;
    if (st.step === 4) return !!st.goal && (st.targetKg === null || (st.targetKg >= 30 && st.targetKg <= 300));
    return true;
  };
  const inputs = () => ({ sex: st.sex, age: st.age, heightCm: st.heightCm, weightKg: st.weightKg, bodyFat: st.bfKnown ? st.bodyFat : null, activity: st.activity, trainingDays: st.trainingType === 'none' ? 0 : st.trainingDays, trainingType: st.trainingType, goal: st.goal, pace: st.goal === 'cut' ? st.pace : null, targetKg: st.targetKg });
  const imp = () => st.units === 'imperial';
  const wv = kg => (kg === null ? '' : imp() ? +(kg / C.KG_PER_LB).toFixed(1) : +kg.toFixed(1));
  const ft = () => (st.heightCm ? Math.floor(st.heightCm / 2.54 / 12) : '');
  const inch = () => (st.heightCm ? Math.round((st.heightCm / 2.54) % 12) : '');

  const body = () => {
    switch (st.step) {
      case 0: return `<h1>About you</h1><p class="sub" style="font-size:1rem">Your plan is built from a few quick answers.</p>
        <div class="section-label">Units</div><div class="seg" style="margin-top:var(--s2)">${['metric', 'imperial'].map(u => `<button data-a="units" data-v="${u}" aria-pressed="${st.units === u}">${u === 'metric' ? 'Metric (kg, cm)' : 'Imperial (lb, ft)'}</button>`).join('')}</div>
        <div class="section-label">Sex (used in the energy formula)</div><div class="options" style="margin-top:var(--s2)">${opt('sex', 'female', st.sex, 'Female')}${opt('sex', 'male', st.sex, 'Male')}</div>`;
      case 1: return `<h1>Your body</h1><p class="sub" style="font-size:1rem">Used to estimate how much energy you use.</p>
        <div class="stack" style="margin-top:var(--s4)">
          <label class="field"><span>Age (years)</span><input class="input num" inputmode="numeric" data-i="age" value="${st.age ?? ''}"></label>
          ${imp() ? `<div class="grid2"><label class="field"><span>Height (ft)</span><input class="input" inputmode="numeric" data-i="ft" value="${ft()}"></label><label class="field"><span>(in)</span><input class="input" inputmode="numeric" data-i="in" value="${inch()}"></label></div>`
          : `<label class="field"><span>Height (cm)</span><input class="input" inputmode="decimal" data-i="cm" value="${st.heightCm ?? ''}"></label>`}
          <label class="field"><span>Current weight (${imp() ? 'lb' : 'kg'})</span><input class="input" inputmode="decimal" data-i="w" value="${wv(st.weightKg)}"></label></div>`;
      case 2: return `<h1>Body fat</h1><p class="sub" style="font-size:1rem">Optional. If you know it (from a scan or calipers), your plan uses lean mass, which is more accurate.</p>
        <div class="options" style="margin-top:var(--s4)">${opt('bf', 'no', st.bfKnown ? 'yes' : 'no', "I don't know", 'Totally fine — most people skip this')}${opt('bf', 'yes', st.bfKnown ? 'yes' : 'no', 'I know my body-fat %')}</div>
        ${st.bfKnown ? `<label class="field" style="margin-top:var(--s4)"><span>Body fat (%)</span><input class="input" inputmode="decimal" data-i="bfv" value="${st.bodyFat ?? ''}"></label>` : ''}`;
      case 3: return `<h1>How active are you?</h1><p class="sub" style="font-size:1rem">Outside the gym, on a normal day.</p>
        <div class="options" style="margin-top:var(--s3)">${Object.entries(C.ACTIVITY).map(([k, a]) => opt('act', k, st.activity, a.label, a.ex)).join('')}</div>
        <div class="section-label">Training type</div><div class="opt-row" style="margin-top:var(--s2)">${[['weights', 'Weights'], ['cardio', 'Cardio'], ['mixed', 'Mixed'], ['none', 'None']].map(([v, l]) => opt('ttype', v, st.trainingType, l)).join('')}</div>
        ${st.trainingType !== 'none' ? `<div class="section-label">Training days per week</div><div class="opt-row" style="margin-top:var(--s2)">${[0, 1, 2, 3, 4, 5, 6, 7].map(d => opt('tdays', d, st.trainingDays, String(d))).join('')}</div>` : ''}`;
      case 4: return `<h1>Your goal</h1>
        <div class="options" style="margin-top:var(--s3)">${Object.entries(C.GOALS).map(([k, g]) => opt('goal', k, st.goal, g.label, g.ex)).join('')}</div>
        ${st.goal === 'cut' ? `<div class="section-label">Pace</div><div class="options" style="margin-top:var(--s2)">${Object.entries(C.PACES).map(([k, p]) => opt('pace', k, st.pace, p.label, `${p.ex} (≈${kgOut(st.weightKg * p.pct)})`)).join('')}</div>` : ''}
        <label class="field" style="margin-top:var(--s4)"><span>Target weight (${imp() ? 'lb' : 'kg'}, optional)</span><input class="input" inputmode="decimal" data-i="tgt" value="${wv(st.targetKg)}" placeholder="Shows an estimated date"></label>`;
      default: {
        const r = C.calcPlan(inputs());
        st.result = r;
        return `<h1>Your plan</h1><div class="stack" style="margin-top:var(--s4)">${planBody(r, inputs(), st.override)}</div>`;
      }
    }
  };

  const sh = openSheet({
    label: 'My plan', full: true,
    render: () => `<div class="sheet-head">${st.step ? `<button class="icon-btn" data-a="back" aria-label="Back">${icon('left')}</button>` : '<span style="width:44px"></span>'}
        <div class="dots-nav grow" style="margin:0" aria-label="Step ${st.step + 1} of ${STEPS}">${Array.from({ length: STEPS }, (_, i) => `<i class="${i === st.step ? 'on' : ''}"></i>`).join('')}</div>
        <button class="icon-btn" data-a="close" aria-label="Close">${icon('close')}</button></div>
      <div>${body()}</div>
      <div class="sticky-foot">${st.step < STEPS - 1
        ? `<button class="btn primary" data-a="next" id="next" ${valid() ? '' : 'disabled'}>Continue</button>`
        : `<button class="btn primary" data-a="start">Start this plan</button><button class="btn ghost" style="width:100%;margin-top:var(--s2)" data-a="adjust">Adjust targets</button>`}</div>`,
  });
  const re = () => { sh.refresh(); sh.el.scrollTop = 0; };
  const check = () => { const b = sh.el.querySelector('#next'); if (b) b.disabled = !valid(); };
  const A = sh.actions, I = sh.inputs;
  A.back = () => { st.step--; re(); };
  A.next = () => { if (valid()) { st.step++; re(); } };
  A.units = t => { st.units = t.dataset.v; re(); };
  A.sex = t => { st.sex = t.dataset.v; re(); };
  A.bf = t => { st.bfKnown = t.dataset.v === 'yes'; re(); };
  A.act = t => { st.activity = t.dataset.v; re(); };
  A.ttype = t => { st.trainingType = t.dataset.v; re(); };
  A.tdays = t => { st.trainingDays = +t.dataset.v; re(); };
  A.goal = t => { st.goal = t.dataset.v; re(); };
  A.pace = t => { st.pace = t.dataset.v; re(); };
  I.age = el => { st.age = num(el.value); check(); };
  I.cm = el => { st.heightCm = num(el.value); check(); };
  const setFtIn = () => { const f = num(sh.el.querySelector('[data-i=ft]').value) || 0, i = num(sh.el.querySelector('[data-i=in]').value) || 0; st.heightCm = (f * 12 + i) * 2.54 || null; check(); };
  I.ft = setFtIn; I.in = setFtIn;
  I.w = el => { const v = num(el.value); st.weightKg = v === null ? null : imp() ? v * C.KG_PER_LB : v; check(); };
  I.bfv = el => { st.bodyFat = num(el.value); check(); };
  I.tgt = el => { const v = num(el.value); st.targetKg = v === null ? null : imp() ? v * C.KG_PER_LB : v; check(); };
  A.adjust = () => openAdjust(st.result, st.override, o => { st.override = o; re(); });
  A.start = async () => {
    const inp = inputs();
    await setKV('settings', { ...settings(), units: st.units });
    await setKV('profile', { ...inp, onboarded: true });
    const reason = activePlan() ? (Math.abs((activePlan().inputs.weightKg || 0) - inp.weightKg) > 2 ? 'weightChange' : 'updated') : 'onboarding';
    await activate({ inputs: inp, result: st.result, override: st.override, reason });
    const lw = latestWeight();
    if (!lw || lw.day !== today() || Math.abs(lw.kg - inp.weightKg) > 0.05) await saveIn('weights', S.weights, { id: uid(), day: today(), at: Date.now(), kg: +inp.weightKg.toFixed(2) });
    sh.close(); render(); toast('Your plan is active');
  };
  return sh;
}

export async function activate({ inputs, result, override = null, reason }) {
  const p = { id: uid(), created: Date.now(), startDay: today(), reason, inputs, result, override };
  await saveIn('plans', S.plans, p);
  await setKV('activePlanId', p.id);
  await setKV('checkin', { planId: p.id });
}

// ------------------------------------------------------------------ adjust (manual override)

export function openAdjust(result, current, onSave) {
  const st = { mode: 'g', kcal: current?.kcal ?? result.kcal, protein: current?.protein ?? result.protein, carbs: current?.carbs ?? result.carbs, fat: current?.fat ?? result.fat };
  const pct = m => Math.round((st[m] * C.macroKcal[m] * 100) / st.kcal);
  const sh = openSheet({
    label: 'Adjust targets',
    render: () => `${sheetHead('Adjust targets')}
      <div class="stack">
        <label class="field"><span>Calories (kcal)</span><input class="input num" inputmode="numeric" data-i="kcal" value="${st.kcal}"></label>
        <div class="seg">${['g', '%'].map(m => `<button data-a="mode" data-v="${m}" aria-pressed="${st.mode === m}">${m === 'g' ? 'Grams' : 'Percent'}</button>`).join('')}</div>
        <div class="grid3">${[['protein', 'Protein', 'P'], ['carbs', 'Carbs', 'Cb'], ['fat', 'Fat', 'F']].map(([k, l, c]) => `<label class="field"><span class="${c}">${l} ${st.mode}</span><input class="input" inputmode="decimal" data-i="m" data-k="${k}" value="${st.mode === 'g' ? st[k] : pct(k)}"></label>`).join('')}</div>
        <p class="sub" id="adjsum"></p>
        <div class="row-flex"><button class="btn" data-a="reset">Use calculated</button><button class="btn primary grow" data-a="save" style="width:auto">Save</button></div>
      </div>`,
  });
  const sum = () => {
    const mk = st.protein * 4 + st.carbs * 4 + st.fat * 9;
    const el = sh.el.querySelector('#adjsum');
    if (st.mode === '%') { const t = ['protein', 'carbs', 'fat'].reduce((s, m) => s + pct(m), 0); el.textContent = `Percentages add up to ${t}%${Math.abs(t - 100) > 2 ? ' — aim for 100%.' : '.'}`; }
    else el.textContent = `Macros add up to ${fmt(mk)} kcal${Math.abs(mk - st.kcal) > 50 ? ` — ${fmt(Math.abs(mk - st.kcal))} kcal ${mk > st.kcal ? 'over' : 'under'} your calorie target.` : '.'}`;
  };
  sh.actions.mode = t => { st.mode = t.dataset.v; sh.refresh(); sum(); };
  sh.inputs.kcal = el => { st.kcal = num(el.value) || 0; sum(); };
  sh.inputs.m = el => {
    const v = num(el.value) || 0, k = el.dataset.k;
    st[k] = st.mode === 'g' ? v : C.gramsFromPct(v, st.kcal, k);
    sum();
  };
  sh.actions.reset = () => { sh.close(); onSave(null); };
  sh.actions.save = () => {
    if (!(st.kcal >= 800)) { sh.el.querySelector('#adjsum').textContent = 'Calories look too low. Enter at least 800 kcal.'; return; }
    sh.close(); onSave({ kcal: Math.round(st.kcal), protein: Math.round(st.protein), carbs: Math.round(st.carbs), fat: Math.round(st.fat) });
  };
  sum();
}

// ------------------------------------------------------------------ My Plan (active)

export function openMyPlan() {
  const p = activePlan();
  if (!p) return openPlanWizard();
  const sh = openSheet({
    label: 'My plan', full: true,
    render: () => {
      const cur = activePlan();
      return `${sheetHead('My plan')}<p class="sub" style="margin-top:-12px">Started ${esc(shortDate(cur.startDay))}</p>
        <div class="stack" style="margin-top:var(--s3)">${planBody(cur.result, cur.inputs, cur.override)}</div>
        <div class="sticky-foot"><button class="btn primary" data-a="adjust">Adjust targets</button><button class="btn ghost" style="width:100%;margin-top:var(--s2)" data-a="redo">Update my details or goal</button></div>`;
    },
  });
  sh.actions.adjust = () => {
    const cur = activePlan();
    openAdjust(cur.result, cur.override, async o => {
      await activate({ inputs: cur.inputs, result: cur.result, override: o, reason: 'manual' });
      sh.refresh(); render(); toast('Targets updated');
    });
  };
  sh.actions.redo = () => { sh.close(); openPlanWizard(); };
}

// ------------------------------------------------------------------ weekly check-in

export async function runCheckIn() {
  const p = activePlan(); if (!p) return;
  let ci = S.kv.checkin?.planId === p.id ? { ...S.kv.checkin } : { planId: p.id };
  const res = C.evaluateCheckIn(S.weights, { weeklyKg: effectiveResult(p.result, p.inputs, p.override).weeklyKg, startDay: p.startDay, inputWeightKg: p.inputs.weightKg }, today());
  ci.recalc = res.recalc;
  if (!ci.lastDay || C.daysBetween(ci.lastDay, today()) >= 7) {
    if (res.status !== 'insufficientData') { ci.lastDay = today(); ci.res = res; ci.decision = res.deltaKcal ? 'pending' : 'none'; }
  }
  await setKV('checkin', ci);
}

export function checkInCards() {
  const p = activePlan(); const ci = S.kv.checkin;
  if (!p || !ci || ci.planId !== p.id) return '';
  let h = '';
  if (ci.decision === 'pending' && ci.res?.deltaKcal) {
    const d = ci.res.deltaKcal;
    h += `<div class="card"><div class="row-flex">${icon('scale')}<h3 class="grow">Weekly check-in</h3></div>
      <p style="margin:var(--s2) 0">Your weight trend is ${esc(weeklyText(ci.res.actual))} against a plan of ${esc(weeklyText(ci.res.expected))}, two weeks running. We suggest <b>${d > 0 ? '+' : '−'}${Math.abs(d)} kcal a day</b>, taken from carbs and fat. Protein stays the same.</p>
      <div class="row-flex"><button class="btn small" data-a="ci-dismiss">Not now</button><button class="btn small primary" style="width:auto" data-a="ci-accept">Apply ${d > 0 ? '+' : '−'}${Math.abs(d)} kcal</button></div></div>`;
  }
  if (ci.recalc && ci.recalcDismissed !== true) {
    h += `<div class="card"><div class="row-flex">${icon('target')}<h3 class="grow">Your weight has changed</h3></div>
      <p style="margin:var(--s2) 0">You're more than ${imperial() ? '4.4 lb' : '2 kg'} away from the weight your plan was built on. Recalculate so your targets stay accurate?</p>
      <div class="row-flex"><button class="btn small" data-a="rc-dismiss">Keep current plan</button><button class="btn small primary" style="width:auto" data-a="rc-go">Review new plan</button></div></div>`;
  }
  return h;
}

export const checkInActions = {
  'ci-accept': async () => {
    const p = activePlan(), ci = S.kv.checkin;
    const t = targets();
    const next = C.applyDelta(t, ci.res.deltaKcal, latestWeight()?.kg || p.inputs.weightKg);
    await activate({ inputs: p.inputs, result: p.result, override: { kcal: next.kcal, protein: next.protein, carbs: next.carbs, fat: next.fat }, reason: 'checkIn' });
    await setKV('checkin', { ...S.kv.checkin, lastDay: today(), decision: 'accepted' });
    render(); toast(`Daily target is now ${fmt(next.kcal)} kcal`);
  },
  'ci-dismiss': async () => { await setKV('checkin', { ...S.kv.checkin, decision: 'dismissed' }); render(); },
  'rc-dismiss': async () => { await setKV('checkin', { ...S.kv.checkin, recalcDismissed: true }); render(); },
  'rc-go': () => openPlanWizard({ startStep: 5 }),
};
