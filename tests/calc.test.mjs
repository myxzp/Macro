import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/calc.js';

const near = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);

test('scale per-100 to amount; unknown stays null', () => {
  const n = C.scale({ kcal: 250, protein: 10, carbs: null }, 40);
  near(n.kcal, 100); near(n.protein, 4); assert.equal(n.carbs, null); assert.equal(n.sodium, null);
});

test('per-serving → per-100', () => {
  const n = C.perServingToPer100({ kcal: 120, fat: 3 }, 30);
  near(n.kcal, 400); near(n.fat, 10);
});

test('resolveAmount: base, serving, package, invalid', () => {
  const f = { servings: [{ label: '1 bar', amount: 45 }], packageAmount: 180 };
  assert.equal(C.resolveAmount(f, 120, 'base'), 120);
  assert.equal(C.resolveAmount(f, 2, 's0'), 90);
  assert.equal(C.resolveAmount(f, 0.5, 'pkg'), 90);
  assert.equal(C.resolveAmount(f, 1, 's3'), null);
  assert.equal(C.resolveAmount({ servings: [] }, 1, 'pkg'), null);
  assert.equal(C.resolveAmount(f, -1, 'base'), null);
});

test('total reports coverage', () => {
  const t = C.total([{ kcal: 100, fibre: 2 }, { kcal: 50, fibre: null }]);
  assert.equal(t.kcal.value, 150); assert.equal(t.kcal.coverage, 'full');
  assert.equal(t.fibre.value, 2); assert.equal(t.fibre.coverage, 'partial');
  assert.equal(t.sodium.value, null); assert.equal(t.sodium.coverage, 'none');
});

test('recipe totals, per serving and per 100 g', () => {
  const r = C.computeRecipe([
    { per100: { kcal: 360, protein: 13, carbs: 72, fat: 1.5, fibre: 3 }, amount: 200 }, // pasta
    { per100: { kcal: 20, protein: 1, carbs: 4, fat: 0.2, fibre: null }, amount: 300 },  // sauce
  ], 4);
  near(r.totalWeight, 500); near(r.servingAmount, 125);
  near(r.whole.kcal, 780); near(r.perServing.kcal, 195); near(r.per100.kcal, 156);
  near(r.perServing.protein, (26 + 3) / 4);
  assert.equal(r.whole.fibre, null, 'partial data is not presented as a recipe value');
});

test('conversions', () => { near(C.kjToKcal(418.4), 100); near(C.saltToSodiumMg(1), 400); });

const base = { sex: 'male', age: 30, heightCm: 180, weightKg: 80, bodyFat: null, activity: 'sedentary', trainingDays: 0, trainingType: 'none', goal: 'maintain', pace: 'moderate', targetKg: null };

test('Mifflin-St Jeor BMR and TDEE', () => {
  const p = C.calcPlan(base);
  assert.equal(p.bmr, 1780); // 800 + 1125 - 150 + 5
  assert.equal(p.tdee, 2136);
  assert.equal(p.kcal, 2140);
});

test('Katch-McArdle when body fat known; protein on lean mass', () => {
  const p = C.calcPlan({ ...base, bodyFat: 20 });
  assert.equal(p.bmr, Math.round(370 + 21.6 * 64));
  assert.equal(p.protein, 115); // 1.8 × 64 = 115.2 → 115
  assert.ok(p.usedLeanMass);
});

test('training days raise the multiplier unless type is none', () => {
  assert.equal(C.calcPlan({ ...base, trainingDays: 4, trainingType: 'weights' }).mult, 1.3);
  assert.equal(C.calcPlan({ ...base, trainingDays: 4, trainingType: 'none' }).mult, 1.2);
});

test('cut deficit from pace, macros, rounding, fibre and water', () => {
  const p = C.calcPlan({ ...base, activity: 'active', goal: 'cut', pace: 'moderate' });
  // TDEE 1780×1.55 = 2759; deficit 80×0.005×7700/7 = 440 → 2319 → 2320
  assert.equal(p.kcal, 2320);
  assert.equal(p.protein, 175); // 2.2×80 = 176 → 175
  assert.equal(p.fat, 65);      // max(64, 0.2×2320/9=51.6) → 64 → 65
  assert.equal(p.carbs, 260);   // (2320-700-585)/4 = 258.75 → 260
  assert.equal(p.kcal % 10, 0); assert.equal(p.protein % 5, 0);
  assert.equal(p.fibre, 32); assert.equal(p.waterMl, 2800);
  near(p.weeklyKg, -0.4, 0.02);
});

test('safety floor: never below BMR or sex minimum, with a note', () => {
  const p = C.calcPlan({ ...base, goal: 'cut', pace: 'aggressive' }); // 2136 - 880 = 1256 < BMR 1780
  assert.equal(p.kcal, 1780);
  assert.equal(p.notes.length, 1);
  const f = C.calcPlan({ ...base, sex: 'female', age: 60, heightCm: 150, weightKg: 45, goal: 'cut', pace: 'aggressive' });
  assert.ok(f.kcal >= 1200);
});

test('surplus goals and recomp', () => {
  assert.equal(C.calcPlan({ ...base, goal: 'leanBulk' }).kcal, 2390); // 2136+250 = 2386
  assert.equal(C.calcPlan({ ...base, goal: 'bulk' }).kcal, 2590);
  // recomp: 2136×0.95 = 2029 → below BMR 1780? no → 2030
  assert.equal(C.calcPlan({ ...base, goal: 'recomp' }).kcal, 2030);
});

test('carbs never negative across a wide input grid', () => {
  for (const sex of ['male', 'female']) for (const w of [40, 60, 90, 140]) for (const goal of Object.keys(C.GOALS)) {
    const p = C.calcPlan({ ...base, sex, weightKg: w, heightCm: 150 + w / 2, goal, pace: 'aggressive' });
    assert.ok(p.carbs >= 0 && p.kcal >= C.PLAN_CONST.minKcal[sex] && p.kcal >= p.bmr - 5, JSON.stringify({ sex, w, goal, p }));
  }
});

test('target date only when direction matches', () => {
  const p = C.calcPlan({ ...base, activity: 'active', goal: 'cut', targetKg: 76 }, new Date(2026, 0, 1));
  assert.ok(p.targetDate > '2026-03-01' && p.targetDate < '2026-04-01', p.targetDate); // 4 kg at 0.4 kg/wk ≈ 10 weeks
  const q = C.calcPlan({ ...base, goal: 'bulk', targetKg: 70 });
  assert.equal(q.targetDate, null); assert.ok(q.notes.length);
});

const series = (start, days, f) => Array.from({ length: days }, (_, i) => ({ day: C.addDays(start, i), kg: f(i) }));

test('weight trend 7-day average', () => {
  const t = C.weightTrend(series('2026-01-01', 10, i => 80 - i * 0.1));
  near(t[0].avg7, 80); near(t[9].avg7, 80 - 0.6);
});

test('check-in: on track, off track twice → suggestion, needs data', () => {
  const plan = { weeklyKg: -0.5, startDay: '2026-01-01', inputWeightKg: 80 };
  const onTrack = series('2026-01-01', 28, i => 80 - (i * 0.5) / 7);
  assert.equal(C.evaluateCheckIn(onTrack, plan, '2026-01-28').status, 'onTrack');
  const flat = series('2026-01-01', 28, () => 80);
  const r = C.evaluateCheckIn(flat, plan, '2026-01-28');
  assert.equal(r.status, 'offTrack'); assert.equal(r.deltaKcal, -100);
  assert.equal(C.evaluateCheckIn(flat.slice(0, 5), plan, '2026-01-28').status, 'insufficientData');
  const gain = series('2026-01-01', 28, i => 80 + i * 0.25);
  assert.equal(C.evaluateCheckIn(gain, plan, '2026-01-28').deltaKcal, -150);
  assert.ok(C.evaluateCheckIn(gain, plan, '2026-01-28').recalc, 'weight moved > 2 kg');
});

test('applyDelta keeps protein, takes carbs', () => {
  const t = C.applyDelta({ kcal: 2000, protein: 160, carbs: 200, fat: 60 }, -100, 75);
  assert.deepEqual(t, { kcal: 1900, protein: 160, carbs: 175, fat: 60 });
});

test('GTIN check digit and canonical form', () => {
  assert.ok(C.gtinCheckValid('4006381333931'));
  assert.ok(!C.gtinCheckValid('4006381333932'));
  assert.ok(C.gtinCheckValid('036000291452'));
  assert.equal(C.canonicalGtin('036000291452'), '0036000291452');
  assert.equal(C.upcEtoA('04252614'), '042100005264');
  assert.equal(C.canonicalGtin('04252614', 'UPC_E'), '0042100005264');
  assert.equal(C.canonicalGtin('96385074'), '96385074');
  assert.ok(C.gtinMatch('0036000291452', '036000291452'));
});

test('dates and meal pick', () => {
  assert.equal(C.addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(C.daysBetween('2026-01-01', '2026-01-15'), 14);
  const meals = [{ id: 'b', start: 300 }, { id: 'l', start: 660 }, { id: 'd', start: 1020 }, { id: 's', start: 1260 }];
  assert.equal(C.mealForTime(meals, new Date(2026, 0, 1, 12, 30)).id, 'l');
  assert.equal(C.mealForTime(meals, new Date(2026, 0, 1, 2, 0)).id, 's');
});

import { mapOFF, mapUSDA } from '../js/api.js';

test('OFF mapper: per-100 g, kJ fallback, salt → sodium, serving, ml basis', () => {
  const f = mapOFF({ code: '5000112637922', product_name: 'Cola', brands: 'Brand A, Brand B', quantity: '330 ml', product_quantity: 330,
    serving_size: '1 can (330 ml)', serving_quantity: 330,
    nutriments: { 'energy-kj_100g': 180, proteins_100g: 0, carbohydrates_100g: 10.6, fat_100g: 0, salt_100g: 0.02, sugars_100g: 10.6 } });
  assert.equal(f.basis, 'ml'); assert.equal(f.brand, 'Brand A');
  near(f.per100.kcal, 43.02); near(f.per100.sodium, 8);
  assert.deepEqual(f.derived.sort(), ['kcal', 'sodium']);
  assert.equal(f.servings[0].amount, 330); assert.equal(f.packageAmount, 330);
  assert.equal(f.per100.fibre, null); assert.equal(f.quality, 'complete');
});

test('OFF mapper: per-serving only data converted; missing macros flagged', () => {
  const f = mapOFF({ code: '1', product_name: 'Bar', quantity: '45 g', serving_quantity: 45, nutriments: { 'energy-kcal_serving': 180, proteins_serving: 9 } });
  near(f.per100.kcal, 400); near(f.per100.protein, 20); assert.equal(f.quality, 'incomplete');
});

test('USDA mapper: nutrient ids, branded serving', () => {
  const f = mapUSDA({ fdcId: 1, description: 'GREEK YOGURT', dataType: 'Branded', brandOwner: 'Dairy Co', gtinUpc: '012345678905', servingSize: 170, servingSizeUnit: 'g',
    foodNutrients: [{ nutrientId: 1008, value: 59, unitName: 'KCAL' }, { nutrientId: 1003, value: 10.3, unitName: 'G' }, { nutrientId: 1005, value: 3.6 }, { nutrientId: 1004, value: 0.4 }, { nutrientId: 1093, value: 36, unitName: 'MG' }] });
  assert.equal(f.name, 'Greek Yogurt'); assert.equal(f.per100.kcal, 59); assert.equal(f.per100.sodium, 36);
  assert.equal(f.servings[0].amount, 170); assert.equal(f.barcode, '0012345678905'); assert.equal(f.quality, 'complete');
});
