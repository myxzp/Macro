// Pure calculation core: nutrition maths, personal plan, check-in, trend, barcodes, dates.
// No DOM, no storage. Unit-tested in tests/calc.test.mjs.

export const NUTRIENTS = [
  { k: 'kcal', label: 'Calories', unit: 'kcal', primary: true },
  { k: 'protein', label: 'Protein', unit: 'g', primary: true },
  { k: 'carbs', label: 'Carbohydrate', unit: 'g', primary: true },
  { k: 'fat', label: 'Fat', unit: 'g', primary: true },
  { k: 'fibre', label: 'Fibre', unit: 'g' },
  { k: 'sugar', label: 'Sugars', unit: 'g' },
  { k: 'addedSugar', label: 'Added sugars', unit: 'g' },
  { k: 'satFat', label: 'Saturated fat', unit: 'g' },
  { k: 'sodium', label: 'Sodium', unit: 'mg' },
  { k: 'cholesterol', label: 'Cholesterol', unit: 'mg' },
  { k: 'potassium', label: 'Potassium', unit: 'mg' },
];
export const KEYS = NUTRIENTS.map(n => n.k);
export const PRIMARY = ['kcal', 'protein', 'carbs', 'fat'];

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Nutrient object with every key; unknown = null (never 0). */
export function emptyNutrients() {
  const o = {};
  for (const k of KEYS) o[k] = null;
  return o;
}

export function cleanNutrients(src = {}) {
  const o = emptyNutrients();
  for (const k of KEYS) { const v = num(src[k]); o[k] = v === null ? null : Math.max(0, v); }
  return o;
}

/** Scale per-100 values to an amount (same basis units). */
export function scale(per100, amount) {
  const o = emptyNutrients();
  const f = (num(amount) ?? 0) / 100;
  for (const k of KEYS) { const v = num(per100?.[k]); o[k] = v === null ? null : v * f; }
  return o;
}

/** Per-serving values to per-100 (servingAmount in g or ml). */
export function perServingToPer100(perServing, servingAmount) {
  if (!(num(servingAmount) > 0)) return emptyNutrients();
  return scale(perServing, (100 / servingAmount) * 100);
}

/**
 * Amount in basis units (g or ml) for a quantity in a unit.
 * unit: 'base' | 's<i>' (serving index) | 'pkg'
 */
export function resolveAmount(food, qty, unit) {
  const q = num(qty);
  if (q === null || q < 0) return null;
  if (unit === 'base') return q;
  if (unit === 'pkg') return num(food.packageAmount) > 0 ? q * food.packageAmount : null;
  if (typeof unit === 'string' && unit[0] === 's') {
    const s = food.servings?.[Number(unit.slice(1))];
    return s && num(s.amount) > 0 ? q * s.amount : null;
  }
  return null;
}

/** Totals with coverage: full (all items have it), partial, none. */
export function total(list) {
  const out = {};
  for (const k of KEYS) {
    let sum = 0, have = 0;
    for (const n of list) { const v = num(n?.[k]); if (v !== null) { sum += v; have++; } }
    out[k] = { value: have ? sum : null, coverage: !list.length ? 'none' : have === list.length ? 'full' : have ? 'partial' : 'none' };
  }
  return out;
}

/** Plain sum for primary figures (unknown counts as 0 but is reported via total()). */
export function sumValue(list, k) {
  return list.reduce((s, n) => s + (num(n?.[k]) ?? 0), 0);
}

/**
 * Recipe: items [{per100, amount}] (amount in g/ml), servings count.
 * Returns per100 of the cooked mix (by total weight), totalWeight, servingAmount, perServing.
 */
export function computeRecipe(items, servings) {
  const parts = items.filter(i => num(i.amount) > 0).map(i => scale(i.per100, i.amount));
  const totalWeight = items.reduce((s, i) => s + (num(i.amount) > 0 ? i.amount : 0), 0);
  const t = total(parts);
  const whole = emptyNutrients();
  for (const k of KEYS) whole[k] = t[k].coverage === 'full' ? t[k].value : null; // never present a partial sum as the recipe value
  const sv = num(servings) > 0 ? servings : 1;
  return {
    totalWeight,
    servingAmount: totalWeight / sv,
    per100: totalWeight > 0 ? scale(whole, 10000 / totalWeight) : emptyNutrients(),
    perServing: scale(whole, 100 / sv),
    whole,
  };
}

export const kjToKcal = kj => kj / 4.184;
export const saltToSodiumMg = saltG => saltG * 400;

export function isIncomplete(per100) {
  return PRIMARY.some(k => num(per100?.[k]) === null);
}

// ---------------------------------------------------------------- Personal plan

export const ACTIVITY = {
  sedentary: { m: 1.2, label: 'Sedentary', ex: 'Desk job, mostly sitting, little walking' },
  light: { m: 1.375, label: 'Lightly active', ex: 'On your feet some of the day, 5–7k steps' },
  active: { m: 1.55, label: 'Active', ex: 'Walking or standing most of the day, 8–12k steps' },
  very: { m: 1.725, label: 'Very active', ex: 'Physical job, 12k+ steps' },
};
export const GOALS = {
  cut: { label: 'Cut', ex: 'Lose fat', protein: 2.2 },
  maintain: { label: 'Maintain', ex: 'Keep your weight', protein: 1.8 },
  leanBulk: { label: 'Lean Bulk', ex: 'Build muscle slowly (+250 kcal)', protein: 1.8, surplus: 250 },
  bulk: { label: 'Bulk', ex: 'Build muscle faster (+450 kcal)', protein: 1.8, surplus: 450 },
  recomp: { label: 'Recomp', ex: 'Lose fat, gain muscle, slowly', protein: 2.2 },
};
export const PACES = {
  gentle: { pct: 0.0025, label: 'Gentle', ex: '0.25% of body weight per week' },
  moderate: { pct: 0.005, label: 'Moderate', ex: '0.5% of body weight per week' },
  aggressive: { pct: 0.01, label: 'Aggressive', ex: '1% of body weight per week' },
};
export const PLAN_CONST = {
  kcalPerKg: 7700,
  trainingPerDay: 0.025, // added to the activity multiplier per training day
  recompFactor: 0.95,
  fatPerKg: 0.8,
  fatMinShare: 0.2,
  fibrePer1000: 14,
  waterPerKg: 35,
  minKcal: { female: 1200, male: 1500 },
  maxLossPct: 0.01,
};

const r10 = x => Math.round(x / 10) * 10;
const r5 = x => Math.round(x / 5) * 5;

/**
 * inputs: {sex:'male'|'female', age, heightCm, weightKg, bodyFat|null, activity, trainingDays, trainingType,
 *          goal, pace (cut only), targetKg|null}
 */
export function calcPlan(inp, today = new Date()) {
  const C = PLAN_CONST;
  const w = inp.weightKg, bf = num(inp.bodyFat);
  const lbm = bf !== null && bf > 0 && bf < 70 ? w * (1 - bf / 100) : null;
  const bmr = lbm !== null
    ? 370 + 21.6 * lbm
    : 10 * w + 6.25 * inp.heightCm - 5 * inp.age + (inp.sex === 'male' ? 5 : -161);
  const trainAdj = inp.trainingType === 'none' ? 0 : C.trainingPerDay * Math.min(7, Math.max(0, inp.trainingDays | 0));
  const mult = ACTIVITY[inp.activity].m + trainAdj;
  const tdee = bmr * mult;
  const notes = [];

  let kcal = tdee;
  const g = inp.goal;
  if (g === 'cut') {
    let pct = PACES[inp.pace || 'moderate'].pct;
    if (pct > C.maxLossPct) pct = C.maxLossPct;
    kcal = tdee - (w * pct * C.kcalPerKg) / 7;
  } else if (g === 'recomp') kcal = tdee * C.recompFactor;
  else if (GOALS[g].surplus) kcal = tdee + GOALS[g].surplus;

  const floor = Math.max(bmr, C.minKcal[inp.sex]);
  if (kcal < floor) {
    kcal = floor;
    notes.push(`To keep you at or above ${Math.round(floor)} kcal (${bmr >= C.minKcal[inp.sex] ? 'your resting energy use' : 'the safe minimum'}), your pace has been slowed. You'll still make steady progress.`);
  }

  kcal = r10(kcal);
  const protBase = lbm ?? w;
  const protein = r5(GOALS[g].protein * protBase);
  const fat = r5(Math.max(C.fatPerKg * w, (C.fatMinShare * kcal) / 9));
  const carbs = r5(Math.max(0, (kcal - protein * 4 - fat * 9) / 4));
  if ((kcal - protein * 4 - fat * 9) < 0) notes.push('Calories are too low to cover protein and fat; carbohydrate is set to 0.');

  const weeklyKg = ((kcal - tdee) * 7) / C.kcalPerKg;
  let targetDate = null;
  const tgt = num(inp.targetKg);
  if (tgt !== null && Math.abs(tgt - w) >= 0.1) {
    if (Math.abs(weeklyKg) >= 0.02 && Math.sign(tgt - w) === Math.sign(weeklyKg)) {
      const weeks = (tgt - w) / weeklyKg;
      targetDate = addDays(dayKey(today), Math.round(weeks * 7));
    } else notes.push('Your target weight is in the other direction from this goal, so no date is shown.');
  }

  const mk = protein * 4 + carbs * 4 + fat * 9 || 1;
  return {
    bmr: Math.round(bmr), tdee: Math.round(tdee), mult: +mult.toFixed(3), usedLeanMass: lbm !== null,
    kcal, protein, carbs, fat,
    pct: { protein: Math.round((protein * 400) / mk), carbs: Math.round((carbs * 400) / mk), fat: Math.round((fat * 900) / mk) },
    fibre: Math.round((C.fibrePer1000 * kcal) / 1000),
    waterMl: Math.round((C.waterPerKg * w) / 50) * 50,
    weeklyKg: +weeklyKg.toFixed(2),
    targetDate, notes,
  };
}

/** Grams ↔ % helpers for manual overrides. */
export const macroKcal = { protein: 4, carbs: 4, fat: 9 };
export function gramsFromPct(pct, kcal, macro) { return r5((pct / 100) * kcal / macroKcal[macro]); }

// ---------------------------------------------------------------- Weight trend & check-in

/** Daily mean weights → [{day, kg, avg7}] sorted by day; avg7 = mean of days within the trailing 7 days. */
export function weightTrend(entries) {
  const byDay = new Map();
  for (const e of entries) { const a = byDay.get(e.day) || []; a.push(e.kg); byDay.set(e.day, a); }
  const days = [...byDay.keys()].sort();
  return days.map(d => {
    const kg = mean(byDay.get(d));
    const from = addDays(d, -6);
    const win = days.filter(x => x >= from && x <= d).map(x => mean(byDay.get(x)));
    return { day: d, kg, avg7: mean(win) };
  });
}

function windowMean(entries, from, to) {
  const v = entries.filter(e => e.day >= from && e.day <= to).map(e => e.kg);
  return v.length >= 3 ? mean(v) : null;
}

/** Weekly change ending at `end` day: mean(end-6..end) − mean(end-13..end-7). */
export function weeklyChange(entries, end) {
  const a = windowMean(entries, addDays(end, -6), end);
  const b = windowMean(entries, addDays(end, -13), addDays(end, -7));
  return a === null || b === null ? null : a - b;
}

/**
 * Check-in evaluation. Never changes anything; returns a suggestion.
 * plan: {weeklyKg, startDay, inputWeightKg}
 */
export function evaluateCheckIn(entries, plan, today) {
  const res = { status: 'insufficientData', actual: null, expected: plan.weeklyKg, deltaKcal: 0, recalc: false };
  const latest = [...entries].sort((x, y) => (x.day < y.day ? 1 : -1))[0];
  if (latest && Math.abs(latest.kg - plan.inputWeightKg) > 2) res.recalc = true;
  if (addDays(plan.startDay, 14) > today) return res;
  const now = weeklyChange(entries, today);
  const prev = weeklyChange(entries, addDays(today, -7));
  if (now === null) return res;
  res.actual = +now.toFixed(2);
  const tol = Math.max(0.2, 0.5 * Math.abs(plan.weeklyKg));
  const off = x => x !== null && Math.abs(x - plan.weeklyKg) > tol;
  if (!off(now)) { res.status = 'onTrack'; return res; }
  res.status = 'offTrack';
  if (off(prev) && Math.sign(now - plan.weeklyKg) === Math.sign(prev - plan.weeklyKg)) {
    const dev = now - plan.weeklyKg;
    res.deltaKcal = (dev > 0 ? -1 : 1) * (Math.abs(dev) > 2 * tol ? 150 : 100);
  }
  return res;
}

/** Apply a kcal change, keeping protein: carbs first, fat floor protected. */
export function applyDelta(targets, delta, weightKg) {
  const kcal = targets.kcal + delta;
  const fatMin = r5(Math.max(PLAN_CONST.fatPerKg * weightKg, (PLAN_CONST.fatMinShare * kcal) / 9));
  let carbs = targets.carbs + delta / 4, fat = targets.fat;
  if (carbs < 0) { fat = Math.max(fatMin, fat + (carbs * 4) / 9); carbs = 0; }
  return { ...targets, kcal: r10(kcal), carbs: r5(carbs), fat: r5(fat) };
}

// ---------------------------------------------------------------- Barcodes

export function gtinCheckValid(code) {
  if (!/^\d{8,14}$/.test(code)) return false;
  const d = code.split('').map(Number), check = d.pop();
  let s = 0;
  for (let i = d.length - 1, w = 3; i >= 0; i--, w = 4 - w) s += d[i] * w;
  return (10 - (s % 10)) % 10 === check;
}

export function upcEtoA(code) {
  const ns = code[0], d = code.slice(1, 7), ck = code[7], l = d[5];
  let body;
  if ('012'.includes(l)) body = d[0] + d[1] + l + '0000' + d[2] + d[3] + d[4];
  else if (l === '3') body = d[0] + d[1] + d[2] + '00000' + d[3] + d[4];
  else if (l === '4') body = d[0] + d[1] + d[2] + d[3] + '00000' + d[4];
  else body = d[0] + d[1] + d[2] + d[3] + d[4] + '0000' + l;
  return ns + body + ck;
}

/** Canonical key: UPC-E expanded; 12-digit UPC-A → 13-digit EAN; EAN-8 kept. */
export function canonicalGtin(raw, format = '') {
  let c = String(raw || '').replace(/\D/g, '');
  if (/UPC_E/i.test(format) && c.length === 8) c = upcEtoA(c);
  if (c.length === 12) c = '0' + c;
  if (c.length === 14 && c[0] === '0') c = c.slice(1);
  return c;
}
export const gtinMatch = (a, b) => String(a).replace(/^0+/, '') === String(b).replace(/^0+/, '');

// ---------------------------------------------------------------- Dates & misc

export function dayKey(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function parseDay(k) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12); }
export function addDays(k, n) { const d = parseDay(k); d.setDate(d.getDate() + n); return dayKey(d); }
export function daysBetween(a, b) { return Math.round((parseDay(b) - parseDay(a)) / 864e5); }
export function mean(a) { return a.length ? a.reduce((s, x) => s + x, 0) / a.length : null; }

/** Meal for a time: last meal whose start ≤ now; before the first start → last meal of the list (snacks). */
export function mealForTime(meals, date = new Date()) {
  const m = date.getHours() * 60 + date.getMinutes();
  const sorted = [...meals].sort((a, b) => a.start - b.start);
  let pick = null;
  for (const x of sorted) if (x.start <= m) pick = x;
  return pick || sorted[sorted.length - 1];
}

export const KG_PER_LB = 0.45359237;
export const ML_PER_FLOZ = 29.5735;
