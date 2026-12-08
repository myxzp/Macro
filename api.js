// Open Food Facts + USDA FoodData Central clients and mappers.
import { emptyNutrients, kjToKcal, saltToSodiumMg, perServingToPer100, isIncomplete, gtinMatch, canonicalGtin } from './calc.js';

const APP = 'app_name=Macro&app_version=1.0';
const OFF_FIELDS = 'image_front_url,image_front_small_url,code,product_name,product_name_en,generic_name,brands,quantity,product_quantity,product_quantity_unit,serving_size,serving_quantity,serving_quantity_unit,nutriments';

export class ApiError extends Error {
  constructor(kind, msg) { super(msg); this.kind = kind; }
}
const MSG = {
  offline: "You're offline. Foods you've used before still work.",
  timeout: 'The food database is taking too long. Try again in a moment.',
  rate: 'Too many searches in a short time. Wait a minute and try again.',
  server: 'The food database is having problems. Try again later.',
  key: 'Your USDA key was refused. Check it in Settings.',
};

const sleep = ms => new Promise(r => setTimeout(r, ms));

/** GET JSON with a 10 s timeout and up to 2 retries for transient failures. 404 → null. */
export async function getJSON(url, { retries = 2, timeout = 10000 } = {}) {
  if (!navigator.onLine) throw new ApiError('offline', MSG.offline);
  let last;
  for (let a = 0; a <= retries; a++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    try {
      const r = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json' } });
      clearTimeout(timer);
      if (r.status === 404) return null;
      if (r.status === 401 || r.status === 403) throw new ApiError('key', MSG.key);
      if (r.status === 429) { last = new ApiError('rate', MSG.rate); const ra = Number(r.headers.get('Retry-After')); if (ra > 5) throw last; await sleep((ra || 1) * 1000); continue; }
      if (r.status >= 500) { last = new ApiError('server', MSG.server); await sleep(600 * 2 ** a); continue; }
      if (!r.ok) throw new ApiError('server', MSG.server);
      return await r.json();
    } catch (e) {
      clearTimeout(timer);
      if (e instanceof ApiError && e.kind !== 'server') throw e;
      last = e.name === 'AbortError' ? new ApiError('timeout', MSG.timeout) : e instanceof ApiError ? e : new ApiError(navigator.onLine ? 'server' : 'offline', navigator.onLine ? MSG.server : MSG.offline);
      if (a < retries) await sleep(600 * 2 ** a);
    }
  }
  throw last;
}

// Token bucket for OFF search (their limit: 10 requests/minute).
const offSearchTimes = [];
function offSearchAllowed() {
  const now = Date.now();
  while (offSearchTimes.length && now - offSearchTimes[0] > 60000) offSearchTimes.shift();
  if (offSearchTimes.length >= 9) return false;
  offSearchTimes.push(now);
  return true;
}

// ------------------------------------------------------------------ Open Food Facts

const n = v => (v === '' || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v));

export function mapOFF(p) {
  if (!p) return null;
  const nu = p.nutriments || {};
  const qtyText = `${p.quantity || ''} ${p.product_quantity_unit || ''}`;
  const basis = /\d\s*(ml|cl|dl|l)\b|^\s*(ml|l)\s*$/i.test(qtyText) || /ml|l/i.test(p.product_quantity_unit || '') ? 'ml' : 'g';
  const derived = [];
  const read = suffix => {
    const o = emptyNutrients();
    o.kcal = n(nu['energy-kcal' + suffix]);
    if (o.kcal === null) {
      const kj = n(nu['energy-kj' + suffix]) ?? (nu.energy_unit === 'kJ' || !nu.energy_unit ? n(nu['energy' + suffix]) : null);
      if (kj !== null) { o.kcal = kjToKcal(kj); derived.push('kcal'); }
    }
    o.protein = n(nu['proteins' + suffix]);
    o.carbs = n(nu['carbohydrates' + suffix]);
    o.fat = n(nu['fat' + suffix]);
    o.fibre = n(nu['fiber' + suffix]);
    o.sugar = n(nu['sugars' + suffix]);
    o.addedSugar = n(nu['added-sugars' + suffix]);
    o.satFat = n(nu['saturated-fat' + suffix]);
    const na = n(nu['sodium' + suffix]);
    if (na !== null) o.sodium = na * 1000;
    else { const salt = n(nu['salt' + suffix]); if (salt !== null) { o.sodium = saltToSodiumMg(salt); derived.push('sodium'); } }
    const ch = n(nu['cholesterol' + suffix]); o.cholesterol = ch === null ? null : ch * 1000;
    const k = n(nu['potassium' + suffix]); o.potassium = k === null ? null : k * 1000;
    return o;
  };
  const servingQty = n(p.serving_quantity);
  let per100 = read('_100g');
  const hasAny = o => Object.values(o).some(v => v !== null);
  if (!hasAny(per100) && servingQty > 0) {
    const s = read('_serving');
    if (hasAny(s)) per100 = perServingToPer100(s, servingQty);
  }
  const servings = [];
  if (servingQty > 0) servings.push({ label: p.serving_size ? String(p.serving_size).slice(0, 40) : `1 serving (${servingQty} ${basis})`, amount: servingQty });
  const pkg = n(p.product_quantity);
  const name = (p.product_name || p.product_name_en || p.generic_name || '').trim();
  return {
    name: name || 'Unnamed product',
    brand: (p.brands || '').split(',')[0].trim() || null,
    barcode: p.code ? canonicalGtin(p.code) : null,
    source: 'off', sourceId: p.code || null,
    basis, per100, derived: [...new Set(derived)], servings,
    packageAmount: pkg > 0 ? pkg : null,
    quality: isIncomplete(per100) ? 'incomplete' : 'complete',
    image: /^https:\/\//.test(p.image_front_url || '') ? p.image_front_url : null,
    imageSmall: /^https:\/\//.test(p.image_front_small_url || '') ? p.image_front_small_url : null,
  };
}

export async function offProduct(code) {
  const j = await getJSON(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}&${APP}`);
  if (!j || j.status === 0 || !j.product) return null;
  return mapOFF({ code, ...j.product });
}

export async function offSearch(q) {
  if (!offSearchAllowed()) throw new ApiError('rate', MSG.rate);
  const j = await getJSON(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=24&fields=${OFF_FIELDS}&${APP}`, { retries: 0 });
  return (j?.products || []).map(mapOFF).filter(f => f && f.name !== 'Unnamed product' && f.per100.kcal !== null);
}

// ------------------------------------------------------------------ USDA FoodData Central

const USDA_IDS = {
  kcal: [1008, 2047, 2048], protein: [1003], fat: [1004], carbs: [1005], fibre: [1079], sugar: [2000, 1063],
  addedSugar: [1235], satFat: [1258], sodium: [1093], cholesterol: [1253], potassium: [1092],
};

export function mapUSDA(f) {
  const byId = new Map();
  for (const x of f.foodNutrients || []) {
    const id = x.nutrientId ?? x.nutrient?.id;
    const v = x.value ?? x.amount;
    if (id && v !== undefined && v !== null) byId.set(Number(id), { v: Number(v), unit: String(x.unitName || x.nutrient?.unitName || '').toUpperCase() });
  }
  const per100 = emptyNutrients(), derived = [];
  for (const [k, ids] of Object.entries(USDA_IDS)) for (const id of ids) {
    const x = byId.get(id);
    if (x && !isNaN(x.v)) {
      per100[k] = k === 'kcal' && x.unit === 'KJ' ? kjToKcal(x.v) : x.v;
      break;
    }
  }
  if (per100.kcal === null && byId.get(1062)) { per100.kcal = kjToKcal(byId.get(1062).v); derived.push('kcal'); }
  const unit = String(f.servingSizeUnit || '').toLowerCase();
  const basis = /^(ml|mlt)$/.test(unit) ? 'ml' : 'g';
  const servings = [];
  const ss = Number(f.servingSize);
  if (ss > 0 && /^(g|grm|ml|mlt)$/.test(unit)) servings.push({ label: (f.householdServingFullText ? `${f.householdServingFullText} (${Math.round(ss)} ${basis})` : `1 serving (${Math.round(ss)} ${basis})`).slice(0, 48), amount: ss });
  const name = String(f.description || '').trim();
  return {
    name: f.dataType === 'Branded' ? titleCase(name) : name.charAt(0) + name.slice(1).toLowerCase(),
    brand: f.brandName || f.brandOwner || null,
    barcode: f.gtinUpc ? canonicalGtin(f.gtinUpc) : null,
    source: 'usda', sourceId: String(f.fdcId),
    basis, per100, derived, servings, packageAmount: null,
    quality: isIncomplete(per100) ? 'incomplete' : 'complete',
  };
}
const titleCase = s => s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

export async function usdaSearch(q, key) {
  if (!key) return [];
  const dt = encodeURIComponent('Foundation,SR Legacy,Survey (FNDDS)');
  const j = await getJSON(`https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(key)}&query=${encodeURIComponent(q)}&pageSize=20&dataType=${dt}`, { retries: 1 });
  return (j?.foods || []).map(mapUSDA).filter(f => f.per100.kcal !== null);
}

export async function usdaBarcode(code, key) {
  if (!key) return null;
  const j = await getJSON(`https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(key)}&query=${encodeURIComponent(code.replace(/^0+/, ''))}&dataType=Branded&pageSize=10`);
  const hit = (j?.foods || []).find(f => f.gtinUpc && gtinMatch(f.gtinUpc, code));
  return hit ? mapUSDA(hit) : null;
}
