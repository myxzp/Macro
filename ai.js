// Photo reading with Google Gemini (free tier, the user's own key):
//  • a nutrition label → the numbers are read into a new food, for the user to check and save;
//  • a plate of food → an editable estimate of each item's portion and macros.
// Nothing is logged without the user confirming it.
import * as C from './calc.js';
import {
  S, esc, fmt, icon, openSheet, sheetHead, toast, render, setKV, settings, meals, mealById, saveEntry, num, today,
} from './core.js';
import { pickImage, compress, savePhoto } from './photos.js';
import { uid } from './db.js';
import { parseSavedFoods } from './localparse.js';
const normText = t => String(t).toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, ' ').trim();

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
export const aiKey = () => settings().aiKey || '';
export const aiReady = () => !!aiKey();

export class AiError extends Error { constructor(kind, msg) { super(msg); this.kind = kind; } }

// ------------------------------------------------------------------ model discovery (names change often, so ask Google)

const SKIP = /(lite|image|tts|live|audio|embed|robotics|translate|transcribe|omni|computer|thinking-exp|learnlm|gemma|aqa)/i;
/** Available models, split into Flash (best quality) and Flash-Lite (much higher free daily allowance). Cached 7 days. */
async function models(key) {
  const cached = S.kv.aiModels;
  if (cached?.key === key && Date.now() - cached.at < 7 * 864e5 && cached.flash) return cached;
  let flash = [], lite = [];
  try {
    const r = await fetch(`${BASE}/models?pageSize=200&key=${encodeURIComponent(key)}`);
    if (r.status === 400 || r.status === 403) throw new AiError('key', 'Google refused your AI key. Check it in Settings.');
    const j = await r.json();
    const all = (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace(/^models\//, ''));
    const ver = n => parseFloat((n.match(/(\d+(?:\.\d+)?)/) || [0, 0])[1]);
    const order = (a, b) => (/latest/.test(b) - /latest/.test(a)) || (/preview|exp/.test(a) - /preview|exp/.test(b)) || ver(b) - ver(a);
    flash = all.filter(n => /flash/i.test(n) && !SKIP.test(n)).sort(order);
    lite = all.filter(n => /flash-lite/i.test(n) && !/image|tts|live|audio/i.test(n)).sort(order);
  } catch (e) { if (e instanceof AiError) throw e; }
  if (!flash.length) flash = ['gemini-flash-latest'];
  if (!lite.length) lite = ['gemini-flash-lite-latest'];
  const out = { key, at: Date.now(), flash: flash.slice(0, 3), lite: lite.slice(0, 3) };
  await setKV('aiModels', out);
  return out;
}

// ------------------------------------------------------------------ daily usage (Google's free limits reset at midnight Pacific = 11:00 Riyadh)

export const quotaDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
export function usage() {
  const u = S.kv.aiUsage;
  return u?.day === quotaDay() ? u : { day: quotaDay(), n: 0, byModel: {}, exhausted: {}, saved: 0 };
}
async function bumpUsage(patch) {
  const u = usage();
  await setKV('aiUsage', { ...u, ...patch(u) });
}
export const noteSaved = () => bumpUsage(u => ({ saved: (u.saved || 0) + 1 }));
const searchOff = () => (S.kv.aiNoSearchUntil || 0) > Date.now();
/** Models Google gives this key no free allowance for (limit 0) — skipped for a week. */
const blocked = () => { const b = S.kv.aiBlocked || {}; return Object.fromEntries(Object.entries(b).filter(([, until]) => until > Date.now())); };
async function noteError(model, status, msg) { await setKV('aiLastError', { at: Date.now(), model, status, msg: String(msg).slice(0, 200) }); }

/** Reads Google's 429 answer: which limit was hit, how long Google asks us to wait, and its own wording. */
export function quotaInfo(t) {
  let j = null; try { j = JSON.parse(t); } catch { /* plain text */ }
  const msg = String(j?.error?.message || t || '');
  const det = Array.isArray(j?.error?.details) ? j.error.details : [];
  const viol = det.flatMap(d => (Array.isArray(d.violations) ? d.violations : []));
  const all = `${msg} ${viol.map(v => `${v.quotaId || ''} ${v.quotaMetric || ''}`).join(' ')}`;
  const ri = det.find(d => /RetryInfo/.test(d['@type'] || ''))?.retryDelay;
  const w = ri ? parseFloat(ri) : parseFloat((msg.match(/retry in ([\d.]+)\s*s/i) || [])[1]);
  return {
    msg: errText(t),
    wait: Number.isFinite(w) ? Math.ceil(w) : null,
    daily: /per ?day|PerDay|daily/i.test(all),
    minute: /per ?minute|PerMinute/i.test(all),
    search: /search|ground/i.test(all),
    zero: /limit:\s*0\b/i.test(msg) || viol.some(v => String(v.quotaValue) === '0'),
  };
}

const blobToBase64 = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = () => rej(r.error); r.readAsDataURL(b); });

const PROMPT = `You are a precise nutrition assistant inside a calorie-tracking app. Look at the photo and answer with JSON only.

First decide "kind":
- "label": the photo shows a nutrition facts table / nutrition information panel (any language; Saudi labels are often Arabic + English).
- "meal": the photo shows food or drink to be eaten (a plate, bowl, snack, drink, restaurant meal).
- "other": neither.

If kind = "label": copy the numbers EXACTLY as printed. Do not estimate or invent anything. Use null for anything not printed.
  Prefer the "per 100 g" or "per 100 ml" column when the label has one; otherwise use the per-serving column.
  "label": {
    "productName": string|null (from the pack if visible),
    "basis": "100g" | "100ml" | "serving",
    "servingSize": number|null (grams or ml of one serving, if printed),
    "servingUnit": "g" | "ml",
    "kcal": number|null (if only kJ is printed, put null here and fill "kj"),
    "kj": number|null,
    "protein": number|null, "carbs": number|null, "fat": number|null,
    "fibre": number|null, "sugar": number|null, "addedSugar": number|null, "satFat": number|null,
    "sodiumMg": number|null (convert g to mg if printed in g), "saltG": number|null,
    "cholesterolMg": number|null, "potassiumMg": number|null
  }

If kind = "meal": identify each separate food or drink and estimate a realistic portion in grams (or ml for drinks) from what is visible (plate size, utensils, typical servings). Give nutrition for THAT portion, using standard food-composition values. Include cooking oil/sauces you can see.
  "items": [ { "name": string (short, specific, e.g. "White rice, cooked"), "grams": number, "kcal": number, "protein": number, "carbs": number, "fat": number } ],
  "confidence": "low" | "medium" | "high",
  "note": string (one short sentence about what is uncertain, e.g. hidden oil or portion size)

Always include "kind". Numbers are plain numbers without units.`;

const TEXT_PROMPT = `You are a precise nutrition assistant inside a calorie-tracking app. The user lists what they are eating, usually with weights. Answer with JSON only:
{ "kind": "meal", "items": [ { "name": string (short, specific), "grams": number, "kcal": number, "protein": number, "carbs": number, "fat": number } ], "confidence": "low"|"medium"|"high", "note": string }
Rules: one item per food. When the user gives a weight or amount (g, kg, ml, cups, tbsp, pieces), use it exactly and convert to grams. When no amount is given, use a typical single portion and say so in "note". Assume weights are as eaten (cooked) unless the user says raw/dry. Use standard food-composition values (e.g. USDA) for that exact amount. Numbers are plain numbers.`;

/** The user's saved foods (exact label values), most used first — the AI links items to them by number. */
export function savedFoods() {
  return [...S.foods.values()].filter(f => !f.archived && f.per100?.kcal !== null && f.per100?.kcal !== undefined)
    .sort((a, b) => (b.useCount || 0) - (a.useCount || 0) || (b.lastUsed || 0) - (a.lastUsed || 0)).slice(0, 150);
}
function savedBlock(list) {
  if (!list.length) return '';
  return `\n\nThe user's SAVED FOODS (numbered). When an item is clearly one of these (same product or same homemade food, any language), add "saved": <its number> to that item and still give its "grams"; otherwise "saved": null. Saved foods have exact label values, so prefer them over generic estimates.\n` +
    list.map((f, i) => `${i + 1}. ${f.name}${f.brand ? ' — ' + f.brand : ''}`).join('\n');
}

/** Sends a photo (or just text) to Gemini and returns the parsed JSON. */
export async function analyse(blob, hint = '', saved = []) {
  const key = aiKey();
  if (!key) throw new AiError('nokey', 'Add your free Google AI key in Settings to use photo reading.');
  if (!navigator.onLine) throw new AiError('offline', "You're offline. Photo reading needs the internet.");
  const weightsRule = '\nIf the user gives a weight or amount for any item, use that exact amount for it and estimate only the others.';
  const parts = blob
    ? [{ inline_data: { mime_type: blob.type || 'image/jpeg', data: await blobToBase64(blob) } }, { text: PROMPT + (hint ? `\n\nThe user adds this correction or detail — follow it: "${hint.slice(0, 400)}"${weightsRule}` : '') + savedBlock(saved) }]
    : [{ text: `${TEXT_PROMPT}${savedBlock(saved)}\n\nThe user is eating: "${hint.slice(0, 800)}"` }];
  return (await callGemini(parts, { effort: blob ? 'balanced' : 'fast', prefer: blob ? 'flash' : 'lite' })).json;
}

/**
 * One Gemini request, trying the available Flash models in order.
 * search: let the model look things up with Google Search (for restaurant calories); falls back to no search.
 * Returns { json, sources: [{title, uri}] }.
 */
// Thinking settings to try, per effort. 'fast' = simple lookups; 'balanced' = reading photos (more accurate).
const THINK = {
  fast: m => (/2\.5/.test(m) ? [{ thinkingBudget: 0 }, null] : [{ thinkingLevel: 'minimal' }, { thinkingBudget: 0 }, null]),
  balanced: m => (/2\.5/.test(m) ? [{ thinkingBudget: 512 }, null] : [{ thinkingLevel: 'low' }, { thinkingBudget: 512 }, null]),
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * One Gemini answer, spending as few requests of the free daily allowance as possible:
 *  • text jobs use Flash-Lite first (far more free requests per day), photos use Flash first (more accurate);
 *  • a model that says its daily allowance is used up is skipped until the 11:00 reset;
 *  • Google Search is only tried when the key allows it (it's not in the free tier) — remembered for a week;
 *  • settings a model rejects are remembered, so the same mistake is never paid for twice.
 * Returns { json, sources, searched, model }.
 */
// One request at a time, so a menu load and an item lookup never hit Google's per-minute limit together.
let queue = Promise.resolve();
export function callGemini(parts, opts) {
  const p = queue.then(() => callGeminiNow(parts, opts));
  queue = p.catch(() => {});
  return p;
}

async function callGeminiNow(parts, { search = false, effort = 'fast', prefer = 'lite' } = {}) {
  const key = aiKey();
  if (!key) throw new AiError('nokey', 'Add your free Google AI key in Settings to use AI features.');
  if (!navigator.onLine) throw new AiError('offline', "You're offline. This needs the internet.");
  const M = await models(key);
  const ex = { ...(usage().exhausted || {}), ...blocked() };
  const order = (prefer === 'flash' ? [M.flash[0], M.lite[0], M.flash[1], M.lite[1], M.flash[2], M.lite[2]] : [M.lite[0], M.flash[0], M.lite[1], M.flash[1], M.lite[2], M.flash[2]])
    .filter((m, i, a) => m && a.indexOf(m) === i && !ex[m]).slice(0, 4);
  if (!order.length) throw new AiError('rate', "Today's free AI allowance is used up. It resets at 11:00 (Saudi time). Everything you've saved still works without AI.");
  let last = null, useSearch = search && !searchOff(), thinkIdx = null, mi = 0, waitedFor = {};
  let simple = S.kv.aiSimple === true, triedSimple = simple;
  for (let attempt = 0; attempt < 12 && mi < order.length; attempt++) {
    const m = order[mi];
    const body = { contents: [{ role: 'user', parts }], generationConfig: { temperature: 0.1 } };
    const variants = THINK[effort](m);
    const memo = (S.kv.aiThink || {})[`${m}:${effort}`];
    if (thinkIdx === null) thinkIdx = Number.isInteger(memo) && memo < variants.length ? memo : 0;
    if (variants[thinkIdx]) body.generationConfig.thinkingConfig = variants[thinkIdx];
    if (useSearch) body.tools = [{ google_search: {} }];
    else body.generationConfig.responseMimeType = 'application/json';
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), useSearch ? 25000 : 30000);
    const next = () => { mi++; thinkIdx = null; };
    try {
      await bumpUsage(u => ({ n: u.n + 1, byModel: { ...u.byModel, [m]: (u.byModel[m] || 0) + 1 } }));
      const r = await post(m, key, body, ctl.signal, simple);
      clearTimeout(timer);
      if (r.status === 400 || r.status === 403 || r.status === 401) {
        const t = await r.text();
        if (/location is not supported|not available in your country|region/i.test(t)) throw new AiError('key', "Google AI isn't available on this connection (Google blocks some regions and VPNs). Turn off any VPN, or try Wi-Fi instead of mobile data, then try again.");
        if (/API key|API_KEY|PERMISSION_DENIED|unregistered callers/i.test(t)) throw new AiError('key', 'Google refused your AI key. Check it in Settings → Photo reading (AI), or create a new one.');
        if (variants[thinkIdx] && /think/i.test(t)) { thinkIdx++; continue; }
        if (useSearch) { useSearch = false; await setKV('aiNoSearchUntil', Date.now() + 7 * 864e5); continue; }
        last = new AiError('server', `Google could not handle this request (${errText(t)}).`); next(); continue;
      }
      if (r.status === 429) {
        const q = quotaInfo(await r.text());
        await noteError(m, 429, q.msg);
        // Search is the usual culprit on free keys: drop it (remembered) and ask again without it.
        if (useSearch && (q.search || q.zero || !q.minute)) {
          useSearch = false;
          if (q.search || q.zero) await setKV('aiNoSearchUntil', Date.now() + 7 * 864e5);
          continue;
        }
        if (q.zero) { await setKV('aiBlocked', { ...blocked(), [m]: Date.now() + 7 * 864e5 }); last = new AiError('rate', `Google gives your free key no allowance for ${m}.`); next(); continue; }
        if (q.daily) { await bumpUsage(u => ({ exhausted: { ...u.exhausted, [m]: true } })); next(); continue; }
        // Per-minute limit: wait as long as Google asks (up to a minute), then retry the same model once.
        const w = Math.min(Math.max(q.wait ?? 15, 3), 60);
        if (!waitedFor[m]) {
          waitedFor[m] = true;
          toast(`Google asked Macro to slow down. Retrying by itself in ${w} s…`);
          await sleep(w * 1000 + 500);
          continue;
        }
        last = new AiError('rate', `Google is limiting AI requests right now (${q.msg}). Try again in a minute.`); next(); continue;
      }
      if (r.status === 404) { await noteError(m, 404, 'model not found'); last = new AiError('server', 'No suitable Google AI model was available.'); next(); continue; }
      if (r.status >= 500) { last = new AiError('server', 'Google AI is busy right now. Try again shortly.'); next(); continue; }
      const j = await r.json();
      const cand = j.candidates?.[0];
      const text = (cand?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
      const json = parseJson(text);
      if (!json) { last = new AiError('server', 'The answer could not be read. Try again.'); next(); continue; }
      if ((S.kv.aiThink || {})[`${m}:${effort}`] !== thinkIdx) await setKV('aiThink', { ...(S.kv.aiThink || {}), [`${m}:${effort}`]: thinkIdx });
      const sources = (cand?.groundingMetadata?.groundingChunks || []).map(c => c.web).filter(w => w?.uri).map(w => ({ title: String(w.title || '').slice(0, 60), uri: w.uri }));
      return { json, sources, searched: useSearch, model: m };
    } catch (e) {
      clearTimeout(timer);
      if (e instanceof AiError && e.kind === 'key') throw e;
      if (e.name === 'AbortError' && useSearch) { useSearch = false; continue; }
      if (e.name === 'TypeError' && !triedSimple) { triedSimple = true; simple = true; continue; }
      last = e.name === 'AbortError' ? new AiError('timeout', 'Google AI took too long. Try again.') : e instanceof AiError ? e : new AiError('server', navigator.onLine ? `Could not reach Google AI (${e.name}: ${String(e.message || '').slice(0, 60)}). Open Settings → Photo reading (AI) → Test to see why.` : "You're offline.");
      next();
    }
  }
  const ex2 = { ...(usage().exhausted || {}), ...blocked() };
  if (!order.some(m => !ex2[m])) throw new AiError('rate', "Today's free AI allowance is used up. It resets at 11:00 (Saudi time). Everything you've saved still works without AI.");
  throw last || new AiError('server', 'Something went wrong. Try again.');
}

/** POST to Gemini. simple=true sends a plain-text body (no CORS pre-check), used if the normal way is blocked. */
function post(model, key, body, signal, simple) {
  return fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
    method: 'POST', headers: { 'Content-Type': simple ? 'text/plain;charset=UTF-8' : 'application/json' }, body: JSON.stringify(body), signal,
  });
}

/** Step-by-step connection check, shown in Settings. */
export async function diagnose() {
  const key = aiKey(), out = [];
  if (!key) return [['No key saved', 'Paste your key from aistudio.google.com/apikey first.', false]];
  out.push(['Key saved', `${key.slice(0, 6)}…${key.slice(-4)} (${key.length} characters)${/\s/.test(key) ? ' — contains spaces, re-paste it' : ''}`, !/\s/.test(key) && key.length >= 30]);
  out.push(['Internet', navigator.onLine ? 'Online' : 'Offline', navigator.onLine]);
  let modelsList = [];
  try {
    const t0 = performance.now();
    const r = await fetch(`${BASE}/models?pageSize=200&key=${encodeURIComponent(key)}`);
    const txt = await r.text();
    if (r.ok) { modelsList = (JSON.parse(txt).models || []).map(x => x.name.replace(/^models\//, '')); out.push(['Reach Google', `OK in ${Math.round(performance.now() - t0)} ms · ${modelsList.length} models`, true]); }
    else out.push(['Reach Google', `HTTP ${r.status}: ${errText(txt)}`, false]);
  } catch (e) { out.push(['Reach Google', `${e.name}: ${e.message} — something on this phone or network is blocking Google (content blocker, VPN, Private Relay or a network filter).`, false]); return out; }
  await setKV('aiModels', null);
  const m = (await models(key)).lite[0];
  for (const simple of [false, true]) {
    try {
      const t0 = performance.now();
      await bumpUsage(u => ({ n: u.n + 1, byModel: { ...u.byModel, [m]: (u.byModel[m] || 0) + 1 } }));
      const r = await post(m, key, { contents: [{ role: 'user', parts: [{ text: 'Reply with JSON {"ok":true}' }] }], generationConfig: { responseMimeType: 'application/json' } }, undefined, simple);
      const txt = await r.text();
      out.push([`Ask ${m}${simple ? ' (backup way)' : ''}`, r.ok ? `OK in ${Math.round(performance.now() - t0)} ms` : `HTTP ${r.status}: ${errText(txt)}`, r.ok]);
      if (r.ok) { if (simple) await setKV('aiSimple', true); break; }
    } catch (e) { out.push([`Ask ${m}${simple ? ' (backup way)' : ''}`, `${e.name}: ${e.message}`, false]); }
  }
  return out;
}
const errText = t => { try { const j = JSON.parse(t); return String(j.error?.message || t).slice(0, 160); } catch { return String(t).slice(0, 160); } };

export function parseJson(text) {
  if (!text) return null;
  const t = text.replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
  try { return JSON.parse(t); } catch { /* try to cut out an object */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* give up */ } }
  return null;
}

const n0 = v => { const x = typeof v === 'string' ? parseFloat(v) : v; return typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null; };

/** Label JSON → prefill for the food editor (values exactly as read; conversions marked). */
export function labelToPrefill(L) {
  const raw = C.emptyNutrients();
  const derived = [];
  raw.kcal = n0(L.kcal);
  if (raw.kcal === null && n0(L.kj) !== null) { raw.kcal = Math.round(C.kjToKcal(n0(L.kj))); derived.push('kcal'); }
  for (const k of ['protein', 'carbs', 'fat', 'fibre', 'sugar', 'addedSugar', 'satFat']) raw[k] = n0(L[k]);
  raw.sodium = n0(L.sodiumMg);
  if (raw.sodium === null && n0(L.saltG) !== null) { raw.sodium = Math.round(C.saltToSodiumMg(n0(L.saltG))); derived.push('sodium'); }
  raw.cholesterol = n0(L.cholesterolMg); raw.potassium = n0(L.potassiumMg);
  const basis = L.basis === '100ml' || L.servingUnit === 'ml' ? 'ml' : 'g';
  const ss = n0(L.servingSize);
  return {
    name: (L.productName || '').toString().slice(0, 80), basis, per100: raw, derived,
    servings: ss ? [{ label: `1 serving (${fmt(ss)} ${basis})`, amount: ss }] : [],
    _per: L.basis === 'serving' ? 'serving' : '100', _fromLabel: true,
  };
}

/** Meal JSON → clean item list; items the AI matched to a saved food are linked to it. */
export function mealItems(j, saved = []) {
  return (j.items || []).map(i => ({
    foodId: Number.isInteger(+i.saved) && saved[+i.saved - 1] ? saved[+i.saved - 1].id : null,
    name: String(i.name || 'Food').slice(0, 60), grams: n0(i.grams) || 0,
    base: { grams: n0(i.grams) || 0, kcal: n0(i.kcal) ?? 0, protein: n0(i.protein) ?? 0, carbs: n0(i.carbs) ?? 0, fat: n0(i.fat) ?? 0 },
  })).map(i => (i.foodId ? { ...i, name: S.foods.get(i.foodId).name } : i)).filter(i => i.base.kcal > 0 || i.grams > 0 || i.foodId);
}
export function itemNutrients(i) {
  const food = i.foodId && S.foods.get(i.foodId);
  if (food) return C.scale(food.per100, i.grams);
  const f = i.base.grams > 0 ? i.grams / i.base.grams : 1;
  const n = C.emptyNutrients();
  for (const k of ['kcal', 'protein', 'carbs', 'fat']) n[k] = i.base[k] * f;
  return n;
}

// ------------------------------------------------------------------ UI flows

/**
 * Entry point. mode: 'any' (label or meal), 'label' (fill a food), 'meal'.
 * Must be called directly from a tap (opens the camera / library).
 */
export function photoRead({ mode = 'any', meal, day = S.day, barcode = null, onLabel, file = null } = {}) {
  const go = async f => {
    const loading = openSheet({
      label: 'Reading photo',
      render: () => `<div class="sheet-head"><h2>${mode === 'label' ? 'Reading the label…' : 'Looking at your photo…'}</h2></div>
        <p class="sub">Usually 3–8 seconds.</p><div class="skel"></div><div class="skel" style="height:110px"></div><div class="skel"></div>`,
    });
    let blob, j;
    const lastSaved = mode === 'label' ? [] : savedFoods();
    try {
      ({ blob } = await compress(f));
      j = await analyse(blob, '', lastSaved);
    } catch (e) {
      loading.close();
      if (e.kind === 'nokey') return openAiSetup();
      return toast(e.message || 'Could not read this photo.');
    }
    loading.close();
    const kind = j.kind === 'label' && j.label ? 'label' : j.kind === 'meal' && j.items?.length ? 'meal' : 'other';
    if (kind === 'label' && mode !== 'meal') {
      const pre = labelToPrefill(j.label);
      if (onLabel) return onLabel(pre);
      const { openFoodEditor } = await import('./food.js');
      return openFoodEditor({ prefill: pre, barcode, meal, day });
    }
    if (kind === 'meal' && mode !== 'label') return openEstimate({ items: mealItems(j, lastSaved), confidence: j.confidence, note: j.note, blob, meal, day });
    toast(mode === 'label' ? "Couldn't find a nutrition label in that photo. Try a closer, straighter shot." : mode === 'meal' ? "Couldn't recognise food in that photo." : "Couldn't find food or a nutrition label in that photo.");
  };
  if (!aiReady()) return openAiSetup();
  if (file) return go(file);
  pickImage(false, go);
}

export function openEstimate({ items, confidence, note, blob, meal, day, text = '' }) {
  const st = { items, meal: meal || C.mealForTime(meals()).id, hint: text, busy: false };
  const thumb = blob ? URL.createObjectURL(blob) : null;
  const tot = () => C.total(st.items.map(itemNutrients));
  const sh = openSheet({
    label: 'Meal estimate',
    onClose: () => { if (thumb) setTimeout(() => URL.revokeObjectURL(thumb), 1000); },
    render: () => {
      const t = tot();
      return `${sheetHead('Meal estimate')}
        <div class="row-flex" style="align-items:flex-start">
          ${thumb ? `<img src="${thumb}" alt="Your meal photo" style="width:88px;height:88px;border-radius:14px;object-fit:cover;flex:none">` : `<div class="icon-btn tint" style="width:56px;height:56px;flex:none">${icon('bowl')}</div>`}
          <div class="grow"><div class="big num" style="font-size:2.2rem" id="et">${fmt(t.kcal.value)}</div><div class="sub">kcal estimated</div>
            <div style="margin-top:6px" id="em"><span class="dots"><span class="dot P">${fmt(t.protein.value)} g</span><span class="dot Cb">${fmt(t.carbs.value)} g</span><span class="dot F">${fmt(t.fat.value)} g</span></span></div></div></div>
        ${st.items.some(i => i.foodId) ? `<div class="notice good" style="margin-top:var(--s3)">${icon('check')}<div>Items marked <b>label</b> use the exact numbers from your saved labels.</div></div>` : ''}
        ${st.items.length && st.items.every(i => i.foodId) ? `<p class="sub" style="margin-top:var(--s2)">${esc(note || '')}</p>` : `<div class="notice" style="margin-top:var(--s3)">${icon('warn')}<div>An AI estimate${confidence ? ` (${esc(confidence)} confidence)` : ''}. ${blob ? 'Portions are guesses — type your real grams in the boxes below.' : 'Check the grams below.'} ${note ? esc(note) : ''}</div></div>`}
        <div class="card" style="margin-top:var(--s3);padding-block:var(--s1)" id="eitems">${rows()}</div>
        <form class="row-flex" style="margin-top:var(--s3)" data-submit="retry">
          <input class="input grow" placeholder="${blob ? 'Fix it: e.g. “rice 200 g, chicken 150 g”' : 'Change what you ate'}" aria-label="Correction or weights for the estimate" data-i="hint" value="${esc(st.hint)}">
          <button class="btn small" ${st.busy ? 'disabled' : ''}>${st.busy ? '…' : 'Redo'}</button></form>
        <div class="chips" role="group" aria-label="Meal" style="margin-top:var(--s3)">${meals().map(m => `<button class="chip" data-a="meal" data-id="${esc(m.id)}" aria-pressed="${m.id === st.meal}">${esc(m.name)}</button>`).join('')}</div>
        ${blob ? '<p class="sub">Your photo is also saved to this meal in your photo diary.</p>' : ''}
        <div class="sticky-foot"><button class="btn primary" data-a="save" ${st.items.length ? '' : 'disabled'}>Add to ${esc(mealById(st.meal).name)}</button></div>`;
    },
  });
  function rows() {
    return st.items.length ? st.items.map((i, idx) => {
      const n = itemNutrients(i);
      return `<div class="rowbtn" style="cursor:default"><div class="grow"><div class="name">${esc(i.name)}</div>
          <div class="meta">${i.foodId ? `<button class="badge" style="padding:2px 8px;font-size:.72rem" data-a="unlink" data-idx="${idx}" aria-label="Exact values from your saved label. Tap to stop using it">${icon('check')} label</button>` : `<button class="badge" style="padding:2px 8px;font-size:.72rem;background:var(--fill);color:var(--ink)" data-a="link" data-idx="${idx}" aria-label="Use a nutrition label for ${esc(i.name)}">${icon('book')} add label</button>`}<span data-k="${idx}">${fmt(n.kcal)} kcal</span><span class="dots"><span class="dot P">${fmt(n.protein)}</span><span class="dot Cb">${fmt(n.carbs)}</span><span class="dot F">${fmt(n.fat)}</span></span></div></div>
        <input class="input" style="width:80px;text-align:right" inputmode="decimal" aria-label="Grams of ${esc(i.name)}" data-i="g" data-idx="${idx}" value="${Math.round(i.grams)}"><span class="sub">g</span>
        <button class="icon-btn" data-a="rm" data-idx="${idx}" aria-label="Remove ${esc(i.name)}">${icon('close')}</button></div>`;
    }).join('') : '<div class="empty-meal">No items left.</div>';
  }
  const paintTotals = () => {
    const t = tot();
    sh.el.querySelector('#et').textContent = fmt(t.kcal.value);
    sh.el.querySelector('#em').innerHTML = `<span class="dots"><span class="dot P">${fmt(t.protein.value)} g</span><span class="dot Cb">${fmt(t.carbs.value)} g</span><span class="dot F">${fmt(t.fat.value)} g</span></span>`;
  };
  sh.inputs.g = el => {
    const i = st.items[+el.dataset.idx]; i.grams = num(el.value) || 0;
    const n = itemNutrients(i);
    el.closest('.rowbtn').querySelector('[data-k]').textContent = `${fmt(n.kcal)} kcal`;
    el.closest('.rowbtn').querySelector('.meta .dots').outerHTML = `<span class="dots"><span class="dot P">${fmt(n.protein)}</span><span class="dot Cb">${fmt(n.carbs)}</span><span class="dot F">${fmt(n.fat)}</span></span>`;
    paintTotals();
  };
  sh.inputs.hint = el => { st.hint = el.value; };
  sh.actions.rm = t => { st.items.splice(+t.dataset.idx, 1); sh.refresh(); };
  sh.actions.unlink = t => { const i = st.items[+t.dataset.idx]; i.foodId = null; sh.refresh(); toast('Using the AI estimate for this item'); };
  sh.actions.link = t => {
    const idx = +t.dataset.idx, item = st.items[idx];
    const attach = f => { item.foodId = f.id; item.name = f.name; sh.refresh(); toast(`Using the label for ${f.name}`); };
    const ch = openSheet({
      label: 'Add a label',
      render: () => `${sheetHead(item.name)}<p class="sub" style="margin-top:-8px">Use exact numbers from a real nutrition label for this item. It's saved, so next time you type it the label is used automatically.</p>
        <div class="card list"><button class="item" data-a="snap">${icon('camera')}<div><b>Snap its nutrition label</b><div class="sub">Reads the numbers for you to check</div></div></button>
        <button class="item" data-a="pick">${icon('search')}<div><b>Choose from my saved foods</b><div class="sub">Foods you've scanned, saved or labelled before</div></div></button></div>`,
    });
    ch.actions.snap = () => {
      ch.close();
      photoRead({ mode: 'label', onLabel: async pre => {
        const { openFoodEditor } = await import('./food.js');
        openFoodEditor({ prefill: { ...pre, name: pre.name || item.name }, onSaved: attach });
      } });
    };
    ch.actions.pick = () => { ch.close(); openFoodPicker(item.name, attach); };
  };
  sh.actions.meal = t => { st.meal = t.dataset.id; sh.refresh(); };
  sh.actions.retry = async () => {
    if (st.busy) return;
    st.busy = true; sh.refresh();
    try {
      if (!blob && !st.hint.trim()) { st.busy = false; sh.refresh(); return; }
      const saved = savedFoods();
      const j = await analyse(blob, st.hint, saved);
      if (j.items?.length) { st.items = mealItems(j, saved); confidence = j.confidence; note = j.note; }
      else toast("Couldn't redo the estimate for that photo.");
    } catch (e) { toast(e.message); }
    st.busy = false; sh.refresh();
  };
  sh.actions.save = async () => {
    const { logFood } = await import('./food.js');
    for (const i of st.items) {
      const food = i.foodId && S.foods.get(i.foodId);
      if (food) { await logFood(food, Math.round(i.grams * 10) / 10, 'base', st.meal, day); continue; }
      const n = itemNutrients(i);
      for (const k of ['kcal', 'protein', 'carbs', 'fat']) n[k] = Math.round(n[k] * 10) / 10;
      await saveEntry({ id: uid(), day, at: Date.now(), meal: st.meal, foodId: null, name: i.name, brand: null, qty: 1, unit: 'quick', unitLabel: `AI estimate · ${Math.round(i.grams)} g`, amount: i.grams, n, quick: true, estimate: true });
    }
    if (blob) { try { await savePhoto(new File([blob], 'meal.jpg', { type: 'image/jpeg' }), { kind: 'meal', day, meal: st.meal }); } catch { /* photo optional */ } }
    sh.close(); render(); toast(`Added ${st.items.length} item${st.items.length > 1 ? 's' : ''} to ${mealById(st.meal).name}`);
  };
  return sh;
}

/** Type what you're eating, with grams → editable estimate. */
export function openDescribe({ meal, day = S.day } = {}) {
  if (!aiReady()) return openAiSetup();
  const st = { meal: meal || C.mealForTime(meals()).id, busy: false };
  const sh = openSheet({
    label: 'Type what you ate',
    render: () => `${sheetHead('Type what you ate')}
      <form class="stack" data-submit="go">
        <label class="field"><span>Foods and amounts — one per line or separated by commas</span>
          <textarea class="input" id="dt" rows="5" style="padding:12px 16px;min-height:130px;resize:vertical" placeholder="200 g cooked rice&#10;150 g grilled chicken breast&#10;1 tbsp olive oil&#10;1 medium apple"></textarea></label>
        <p class="sub">Give grams where you know them — those are used exactly. Anything without an amount gets a typical portion that you can change.</p>
        <div class="chips" role="group" aria-label="Meal">${meals().map(m => `<button type="button" class="chip" data-a="meal" data-id="${esc(m.id)}" aria-pressed="${m.id === st.meal}">${esc(m.name)}</button>`).join('')}</div>
        <button class="btn primary" ${st.busy ? 'disabled' : ''}>${st.busy ? 'Working it out…' : 'Work out the macros'}</button>
      </form>`,
  });
  sh.actions.meal = t => { st.meal = t.dataset.id; sh.el.querySelectorAll('[data-a=meal]').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === st.meal)); };
  sh.actions.go = async () => {
    const text = sh.el.querySelector('#dt').value.trim();
    if (text.length < 2 || st.busy) return;
    st.busy = true; sh.el.querySelector('button.primary').disabled = true; sh.el.querySelector('button.primary').textContent = 'Working it out…';
    try {
      // 1) saved foods with amounts → no AI needed
      const loc = parseSavedFoods(text, [...S.foods.values()]);
      if (loc?.length && loc.every(x => !x.food.portionOnly)) {
        await noteSaved();
        const items = loc.map(x => { const g = C.resolveAmount(x.food, x.qty, x.unit); return { foodId: x.food.id, name: x.food.name, grams: g, base: { grams: g, kcal: 0, protein: 0, carbs: 0, fat: 0 } }; });
        sh.close(); openEstimate({ items, confidence: 'high', note: 'All from your saved labels — no AI used.', blob: null, meal: st.meal, day, text });
        return;
      }
      // 2) the same text was worked out before → reuse it
      const ck = normText(text), cache = S.kv.aiCache || {};
      if (cache[ck] && Date.now() - cache[ck].at < 60 * 864e5 && cache[ck].items.every(i => !i.foodId || S.foods.has(i.foodId))) {
        await noteSaved();
        sh.close(); openEstimate({ items: structuredClone(cache[ck].items), confidence: cache[ck].confidence, note: 'Same as last time — no AI used.', blob: null, meal: st.meal, day, text });
        return;
      }
      const saved = savedFoods();
      const j = await analyse(null, text, saved);
      const items = mealItems(j, saved);
      if (!items.length) throw new AiError('empty', "Couldn't work out those foods. Try naming them more specifically.");
      const keys = Object.keys(cache).sort((a, b) => cache[b].at - cache[a].at).slice(0, 149);
      await setKV('aiCache', { ...Object.fromEntries(keys.map(k => [k, cache[k]])), [ck]: { at: Date.now(), items, confidence: j.confidence } });
      sh.close();
      openEstimate({ items, confidence: j.confidence, note: j.note, blob: null, meal: st.meal, day, text });
    } catch (e) {
      st.busy = false; const b = sh.el.querySelector('button.primary'); b.disabled = false; b.textContent = 'Work out the macros';
      toast(e.message || 'Something went wrong.');
    }
  };
}

/** Pick one of the user's saved foods. */
function openFoodPicker(q0, onPick) {
  const st = { q: '' };
  const listHtml = () => {
    const toks = st.q.toLowerCase().split(/\s+/).filter(Boolean);
    const all = [...S.foods.values()].filter(f => !f.archived && toks.every(t => `${f.name} ${f.brand || ''}`.toLowerCase().includes(t)))
      .sort((a, b) => (b.useCount || 0) - (a.useCount || 0)).slice(0, 40);
    return all.length ? all.map(f => `<button class="rowbtn" data-a="pick" data-id="${esc(f.id)}"><div class="grow"><div class="name">${esc(f.name)}</div><div class="meta">${esc(f.brand || '')} ${fmt(f.per100.kcal)} kcal / 100 ${esc(f.basis)}</div></div>${icon('plus')}</button>`).join('')
      : '<div class="empty-meal">No saved foods match. Snap the label instead.</div>';
  };
  const sh = openSheet({
    label: 'Choose a saved food',
    render: () => `${sheetHead('Choose a saved food')}<div class="search">${icon('search')}<input class="input" type="search" placeholder="Search my foods" aria-label="Search my foods" data-i="q" autocomplete="off"></div>
      <p class="sub">For: ${esc(q0)}</p><div class="card" id="pl" style="padding-block:var(--s1)">${listHtml()}</div>`,
  });
  sh.inputs.q = el => { st.q = el.value; sh.el.querySelector('#pl').innerHTML = listHtml(); };
  sh.actions.pick = t => { const f = S.foods.get(t.dataset.id); if (f) { sh.close(); onPick(f); } };
}

/** Shown when a photo feature is used before a key is set. */
export function openAiSetup() {
  const sh = openSheet({
    label: 'Set up photo reading',
    render: () => `${sheetHead('Set up photo reading')}
      <p style="margin-top:0">Photo reading uses Google's free AI. You need a free key — it takes about 2 minutes:</p>
      <ol style="padding-left:1.2em;margin:0 0 var(--s4)">
        <li>Open <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> and sign in with a Google account.</li>
        <li>Tap <b>Create API key</b>, then copy it.</li>
        <li>Paste it here.</li></ol>
      <label class="field"><span>Google AI key</span><input class="input" id="ak" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste your key"></label>
      <p class="sub">Photos you read are sent to Google. On the free tier, Google may use them to improve its products, so avoid photos with personal details. The key is stored only on this phone.</p>
      <button class="btn primary" data-a="save">Save key</button>`,
  });
  sh.actions.save = async () => {
    const v = sh.el.querySelector('#ak').value.trim();
    if (v.length < 20) { toast('That key looks too short.'); return; }
    await setKV('settings', { ...settings(), aiKey: v });
    sh.close(); render(); toast('Photo reading is ready');
  };
}
