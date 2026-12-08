// Understands simple messages on the phone, with no AI request at all:
//   "500 ml water", "2 glasses of water", "I weigh 82.5 kg", "وزني ٨٠",
//   "150 g almarai yogurt, 60 g arabic bread for breakfast"  (foods you've saved, with amounts)
// Anything it isn't sure about returns null, and the AI handles it instead.

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
export const normDigits = s => String(s || '').replace(/[٠-٩]/g, d => AR_DIGITS.indexOf(d)).replace(/٫/g, '.');
const norm = s => normDigits(s).toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, ' ').replace(/\s+/g, ' ').trim();

const MEAL_WORDS = [
  [/\b(breakfast|brekkie)\b|فطور|افطار|إفطار|ريوق/i, 'breakfast'],
  [/\blunch\b|غداء|غدا/i, 'lunch'],
  [/\b(dinner|supper)\b|عشاء|عشا/i, 'dinner'],
  [/\bsnacks?\b|سناك|وجبة خفيفة/i, 'snacks'],
];
export function mealFromText(text, meals) {
  for (const m of meals) if (m.name && new RegExp(`\\b${m.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text)) return m.id;
  for (const [re, id] of MEAL_WORDS) if (re.test(text) && meals.some(m => m.id === id)) return id;
  return null;
}
export const dayOffsetFromText = t => (/\byesterday\b|امس|أمس|البارحة/i.test(t) ? -1 : 0);

/** Water: returns ml or null. */
export function parseWater(text) {
  const t = normDigits(text).toLowerCase();
  if (!/\bwater\b|ماء|موية|مويه|مياه/.test(t)) return null;
  if (/\b(no|not|didn'?t|forgot)\b|ما شربت|لم اشرب/.test(t)) return null;
  let m;
  if ((m = t.match(/(\d+(?:\.\d+)?)\s*(ml|millilit\w*|مل)\b/))) return +m[1];
  if ((m = t.match(/(\d+(?:\.\d+)?)\s*(l|lit\w*|لتر)\b/))) return Math.round(+m[1] * 1000);
  if ((m = t.match(/(\d+(?:\.\d+)?)\s*(glass\w*|cups?|كوب|اكواب|أكواب|كاسات|كاس)/))) return Math.round(+m[1] * 250);
  if ((m = t.match(/(\d+(?:\.\d+)?)\s*(bottles?|قارور\w*|علب\w*)/))) return Math.round(+m[1] * 500);
  if (/كوبين|كاسين|كاستين|كأسين/.test(t)) return 500;
  if (/قارورتين|علبتين/.test(t)) return 1000;
  if (/(^|\s)(لتر|ليتر)(\s|$)/.test(t)) return 1000;
  if (/\b(a|one) (glass|cup)\b|كوب ماء|كاسة ماء/.test(t)) return 250;
  if (/\b(a|one) bottle\b|قارورة/.test(t)) return 500;
  return null;
}

/** Body weight: returns kg or null. */
export function parseWeight(text, imperial = false) {
  const t = normDigits(text).toLowerCase();
  const m = t.match(/(?:\bi weigh\b|\bweigh(?:t|ed)?\b|\bweight is\b|وزني|وزنت|الوزن)[^\d]{0,12}(\d{2,3}(?:\.\d+)?)\s*(kg|kilo\w*|كيلو|كغ|lbs?|pounds?|رطل)?/);
  if (!m) return null;
  let v = +m[1];
  const unit = m[2] || (imperial ? 'lb' : 'kg');
  if (/lb|pound|رطل/.test(unit)) v *= 0.45359237;
  return v >= 25 && v <= 350 ? +v.toFixed(2) : null;
}

/**
 * Foods: every part of the message must be "<amount> <unit?> <a saved food>".
 * Returns [{food, grams}] or null if any part isn't certain.
 */
export function parseSavedFoods(text, foods) {
  const cleaned = normDigits(text)
    .replace(/\b(i (had|ate|drank|have eaten)|for (breakfast|lunch|dinner|snacks?)|today|yesterday|please|add|log)\b/gi, ' ')
    .replace(/فطور|غداء|عشاء|اليوم|امس|أمس|اكلت|أكلت|شربت|ضيف|سجل/g, ' ');
  const parts = cleaned.split(/,|\n|\+|;|\band\b|\bwith\b| و(?=\s*\d)/i).map(p => p.trim()).filter(p => /\p{L}/u.test(p));
  if (!parts.length || parts.length > 8) return null;
  const pool = foods.filter(f => !f.archived && f.per100?.kcal !== null && f.per100?.kcal !== undefined);
  const out = [];
  for (const p of parts) {
    const m = p.match(/^(\d+(?:\.\d+)?)\s*(g|gr|grams?|gm|ml|غرام|جرام|جم|غ|مل)?\s+(?:of\s+)?(.+)$/i) || p.match(/^(.+?)\s+(\d+(?:\.\d+)?)\s*(g|gr|grams?|gm|ml|غرام|جرام|جم|غ|مل)$/i);
    if (!m) return null;
    const [amt, unit, name] = /^\d/.test(m[1]) ? [+m[1], m[2], m[3]] : [+m[2], m[3], m[1]];
    if (!(amt > 0 && amt <= 3000)) return null;
    const n = norm(name);
    if (n.length < 3) return null;
    // exact name match first, then "saved name contained in what was typed", longest wins; must be unambiguous
    const exact = pool.filter(f => norm(f.name) === n);
    const nt = n.split(' ');
    let cands = exact.length ? exact : pool.filter(f => {
      const fn = norm(f.name), ft = fn.split(' ');
      if (fn.length < 4) return false;
      const savedInTyped = ft.every(t => nt.includes(t));                                    // "150 g almarai greek yogurt cup"
      const typedInSaved = nt.every(t => ft.includes(t)) && nt.length >= Math.ceil(ft.length * 0.6); // "150 g almarai yogurt"
      return savedInTyped || typedInSaved;
    });
    if (!cands.length) return null;
    cands.sort((a, b) => norm(b.name).length - norm(a.name).length || (b.useCount || 0) - (a.useCount || 0));
    if (cands.length > 1 && norm(cands[0].name).length === norm(cands[1].name).length && cands[0].useCount === cands[1].useCount) return null;
    const food = cands[0];
    if (food.portionOnly) {
      if (unit) return null; // "1 item" foods need a count, not grams
      out.push({ food, qty: amt, unit: 's0' });
    } else if (!unit) {
      // a bare number: treat ≤ 10 as servings when the food has one, otherwise grams
      if (amt <= 10 && food.servings?.length) out.push({ food, qty: amt, unit: 's0' });
      else out.push({ food, qty: amt, unit: 'base' });
    } else out.push({ food, qty: amt, unit: 'base' });
  }
  return out;
}
