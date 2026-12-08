// "Ask Macro": a chat assistant that understands what you ate and logs it for you.
// Every change it makes is shown as a card with Undo. Uses the same Google AI key.
import * as C from './calc.js';
import {
  S, esc, fmt, icon, openSheet, toast, render, setKV, saveEntry, removeEntry, saveIn, removeIn,
  meals, mealById, targets, dayEntries, dayWater, latestWeight, today, settings, imperial, dayLabel,
} from './core.js';
import { callGemini, aiReady, openAiSetup, savedFoods, AiError, noteSaved } from './ai.js';
import { pickImage, compress, savePhoto } from './photos.js';
import { parseWater, parseWeight, parseSavedFoods, mealFromText, dayOffsetFromText } from './localparse.js';
import { RESTAURANTS } from './restaurant-data.js';
const norm = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
import { uid } from './db.js';
import { saveFood } from './core.js';

const MAX_KEEP = 60;
const toB64 = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
const history = () => S.kv.chat || [];
const saveHistory = h => setKV('chat', h.slice(-MAX_KEEP));

function context(saved) {
  const t = targets(), d = today();
  const es = dayEntries(d);
  const tot = k => Math.round(C.sumValue(es.map(e => e.n), k));
  const water = dayWater(d).reduce((s, w) => s + w.ml, 0);
  const now = new Date();
  const lw = latestWeight();
  const ago = e => { const m = Math.round((Date.now() - (e.createdAt || e.at || 0)) / 60000); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  const entryLine = e => `- id:${e.id} | ${e.day === d ? 'today' : 'yesterday'} | ${mealById(e.meal).name} | ${e.name} | ${Math.round(e.n.kcal || 0)} kcal, P${Math.round(e.n.protein || 0)} C${Math.round(e.n.carbs || 0)} F${Math.round(e.n.fat || 0)} | logged ${ago(e)}`;
  return `TODAY: ${d} (${now.toLocaleDateString('en', { weekday: 'long' })}), time ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}.
USER'S MEALS (use these ids): ${meals().map(m => `${m.id} = ${m.name} (from ${String(Math.floor(m.start / 60)).padStart(2, '0')}:${String(m.start % 60).padStart(2, '0')})`).join('; ')}.
DAILY TARGETS: ${t ? `${t.kcal} kcal, protein ${t.protein} g, carbs ${t.carbs} g, fat ${t.fat} g, water ${t.waterMl} ml` : 'not set up yet'}.
EATEN TODAY: ${tot('kcal')} kcal, protein ${tot('protein')} g, carbs ${tot('carbs')} g, fat ${tot('fat')} g; water ${water} ml.
LATEST WEIGHT: ${lw ? `${lw.kg} kg on ${lw.day}` : 'none'}. Units the user prefers: ${imperial() ? 'imperial (lb, fl oz)' : 'metric (kg, ml)'}.
LOGGED ENTRIES (today and yesterday, newest first):
${[...dayEntries(C.addDays(d, -1)), ...es].sort((x, y) => (y.createdAt || y.at) - (x.createdAt || x.at)).map(entryLine).join('\n') || '- none'}
SAVED FOODS with exact label values (numbered):
${saved.map((f, i) => `${i + 1}. ${f.name}${f.brand ? ' — ' + f.brand : ''}`).join('\n') || '- none'}`;
}

const RULES = `You are "Macro", the friendly nutrition assistant inside the user's calorie and macro tracking app. You can change their log by returning actions.

Reply with JSON only:
{"reply": string, "actions": [ ...zero or more actions... ]}

Actions:
- {"type":"log","meal": meal id,"dayOffset": 0 (today) or -1 (yesterday) … down to -7,"items":[{"name": string,"grams": number,"kcal": number,"protein": number,"carbs": number,"fat": number,"saved": number|null}]}
- {"type":"water","ml": number,"dayOffset": 0}
- {"type":"weight","kg": number}
- {"type":"delete","entryIds":[string]}   (only ids from LOGGED ENTRIES)
- {"type":"saveFood","name": string,"basis":"100g"|"100ml"|"serving","servingSize": number|null,"kcal": number,"protein": number|null,"carbs": number|null,"fat": number|null,"fibre": number|null,"sugar": number|null,"satFat": number|null,"sodiumMg": number|null,"eatenGrams": number|null,"meal": meal id|null,"dayOffset": 0}
  (from a photographed nutrition label: copy the numbers EXACTLY as printed, prefer the per-100 g/ml column; "eatenGrams" only if the user said how much they had)

Rules:
1. When the user says they ate or drank something (any tense, any language), add a "log" action. One item per food. Nutrition numbers are for the amount eaten.
2. Use amounts the user gives exactly (g, ml, pieces, cups, spoons → convert to grams). If no amount is given, use a typical single portion and say what you assumed in the reply.
3. If an item is clearly one of the SAVED FOODS, set "saved" to its number (exact label values will be used); still give grams and your best numbers.
4. For restaurant items use the restaurant's published calories if you know them or can find them; otherwise estimate and say it's an estimate.
5. Meal: use the meal the user names; otherwise pick by the current time and the meal start times.
6. To change something already logged, delete the old entry and log the corrected one. "What you just added / the last thing" means ONLY the ids in Macro's most recent [changes: added id:…] note — never other entries. Only delete entries the user clearly identified; if unsure which one, ask instead of deleting.
7. Never invent foods the user didn't mention. If the message is too unclear to log, ask one short question and return no actions.
8. Questions (remaining macros, what to eat, progress): answer from the numbers above, briefly, with concrete numbers and food ideas. Don't give medical advice.
10. If a PHOTO is attached: a plate/food/drink → identify each item, estimate realistic portions from what is visible (plate size, utensils) and log them unless the user says not to; use any amounts or details the user wrote. A nutrition label → return "saveFood" (it becomes a saved food with exact values) and say what you read; never guess unreadable numbers (use null). Neither → say what you see and ask what to do.
9. Keep "reply" short: 1–3 sentences. After logging, confirm what you added and how many kcal/protein are left today. Write "reply" in the language named in LANGUAGE below.`;

async function ask(text, blob = null) {
  const saved = savedFoods();
  const hist = history().slice(-12).map(m => `${m.role === 'user' ? 'User' : 'Macro'}: ${m.img ? '[sent a photo] ' : ''}${m.text}${m.ops?.length ? ` [${m.undone ? 'undone' : 'changes: ' + m.ops.map(o => (o.k === 'add' ? 'added id:' + o.id : o.k === 'del' ? 'removed id:' + o.entry.id : o.k)).join(', ')}]` : ''}`).join('\n');
  const prompt = `${RULES}\n\n${context(saved)}\n\nRECENT CONVERSATION:\n${hist || '(none)'}\n\nUser: ${text}`;
  const t = norm(text), tc = t.replace(/\s/g, '');
  const restaurantish = /restaurant|مطعم/i.test(text) || RESTAURANTS.some(r => {
    const n = norm(r.name).replace(/\s/g, '');
    return (n.length >= 3 && tc.includes(n)) || (r.ar && t.includes(norm(r.ar)));
  });
  const lang = msgLang(text) || lastLang();
  const langLine = lang === 'ar' ? '\n\nLANGUAGE: The user wrote in Arabic. Write "reply" only in Arabic.' : '\n\nLANGUAGE: Write "reply" only in the same language as the user\'s latest message above (it is not Arabic — if it is English, reply in English). Never switch to another language because of food or restaurant names.';
  const parts = [{ text: prompt + (blob ? '\n(The user attached the photo above.)' : '') + langLine }];
  if (blob) parts.unshift({ inline_data: { mime_type: 'image/jpeg', data: await toB64(blob) } });
  const { json } = await callGemini(parts, blob ? { effort: 'balanced', prefer: 'flash' } : { search: restaurantish, effort: 'fast' });
  return { json, saved };
}

/** Simple messages are handled on the phone — no AI request used. */
function understandLocally(text) {
  const lg = msgLang(text) || lastLang();
  const single = !/,|\band\b|\+|\n|\s+و\s*\S/i.test(text) && text.length < 80;
  const day = dayOffsetFromText(text);
  const leftLine = (ar = false) => {
    const t = targets(); if (!t) return '';
    const es = dayEntries(today());
    const kcal = Math.round(t.kcal - C.sumValue(es.map(e => e.n), 'kcal')), p = Math.round(t.protein - C.sumValue(es.map(e => e.n), 'protein'));
    return ar ? ` باقي لك اليوم ${fmt(Math.max(0, kcal))} سعرة و${fmt(Math.max(0, p))} غ بروتين.` : ` You have ${fmt(Math.max(0, kcal))} kcal and ${fmt(Math.max(0, p))} g protein left today.`;
  };
  // "undo" / "remove what you just added" → reverse exactly Macro's last change, on the phone (never guessed by the AI)
  const bare = text.toLowerCase().replace(/[.!?،,]+/g, ' ').replace(/\b(please|pls|plz|bro|macro|now|ok|okay|actually|can you|could you)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(undo|undo (that|it|this|the last( one)?)|revert( (that|it))?|take (it|that) back|(remove|delete|undo) (what|everything|all|the stuff|the things?) (you|u) (just )?(added|logged|did|put)( (in|now))?|(remove|delete) (that|it|those|them|the last( one| thing)?)|that('s| is| was) wrong|wrong|تراجع|الغ[يه]?|ألغ[يه]?|(شيل|احذف|امسح)(ه|ها|هم)?( اللي| الي)?( ضفته| سجلته| اضفته| أضفته)?)$/i.test(bare)) {
    const last = [...history()].reverse().find(m => m.role === 'ai' && m.ops?.length && !m.undone);
    if (last) {
      return {
        undo: async () => {
          await undoOps(last.ops);
          await saveHistory(history().map(x => (x.id === last.id ? { ...x, undone: true } : x)));
          render();
          return { lines: [`${icon('check')} Undid: ${last.card.replace(/<br>/g, ' · ').replace(/<span class="sub">[^<]*<\/span>/g, '').replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').slice(0, 240)}`], ops: [] };
        },
        reply: () => L(lg, 'Done — I removed exactly what I added last. Nothing else was touched.', 'تم — حذفت فقط آخر شيء أضفته، وما لمست أي شيء ثاني.'),
      };
    }
  }
  const ml = single ? parseWater(text) : null;
  if (ml && ml <= 5000) return { actions: [{ type: 'water', ml, dayOffset: day }], reply: () => L(lg, `Logged ${fmt(ml)} ml of water — today: ${fmt(dayWater(today()).reduce((s, w) => s + w.ml, 0))} ml.`, `سجلت ${fmt(ml)} مل ماء — مجموع اليوم: ${fmt(dayWater(today()).reduce((s, w) => s + w.ml, 0))} مل.`) };
  const kg = single ? parseWeight(text, imperial()) : null;
  if (kg) return { actions: [{ type: 'weight', kg }], reply: () => L(lg, `Saved your weight: ${fmt(kg, 1)} kg.`, `سجلت وزنك: ${fmt(kg, 1)} كغ.`) };
  const items = parseSavedFoods(text, [...S.foods.values()]);
  if (items?.length) {
    const meal = mealFromText(text, meals()) || C.mealForTime(meals()).id;
    return { actions: [{ type: 'logLocal', meal, dayOffset: day, items }], reply: () => L(lg, `Added from your saved labels.${leftLine()}`, `أضفتها من أطعمتك المحفوظة.${leftLine(true)}`) };
  }
  return null;
}

/** Language of a message, worked out on the phone: mostly Arabic letters → Arabic, otherwise the message's own language. */
function msgLang(text) {
  const t = String(text || '').replace(/[\d\s\p{P}\p{S}]/gu, '');
  if (!t) return null;
  const ar = (t.match(/[\u0600-\u06FF]/g) || []).length;
  return ar / t.length > 0.3 ? 'ar' : 'other';
}
const lastLang = () => { for (const m of [...history()].reverse()) if (m.role === 'user') { const l = msgLang(m.text); if (l) return l; } return 'other'; };
const L = (lang, en, ar) => (lang === 'ar' ? ar : en);

const n0 = v => { const x = typeof v === 'string' ? parseFloat(v) : v; return Number.isFinite(x) && x >= 0 ? x : 0; };

/** Entry ids that are safe to remove without asking: added by Macro's last change, or in the last 15 minutes. */
function recentIds() {
  const ids = new Set(S.entries.filter(e => Date.now() - (e.createdAt || e.at || 0) < 15 * 60000).map(e => e.id));
  const last = [...history()].reverse().find(m => m.role === 'ai' && m.ops?.length && !m.undone);
  for (const o of last?.ops || []) if (o.k === 'add') ids.add(o.id);
  return ids;
}

/** Reverse a message's changes (newest first). */
export async function undoOps(ops) {
  const { deletePhoto } = await import('./photos.js');
  for (const o of [...ops].reverse()) {
    if (o.k === 'add') await removeEntry(o.id, { trash: false });
    else if (o.k === 'del') await saveEntry(o.entry);
    else if (o.k === 'water') await removeIn('water', 'water', o.id);
    else if (o.k === 'weight') await removeIn('weights', 'weights', o.id);
    else if (o.k === 'food') { const f = S.foods.get(o.id); if (f) { f.archived = true; await saveFood(f); } }
    else if (o.k === 'photo') await deletePhoto(o.id);
  }
}

/**
 * Carry out the AI's actions. Returns a summary card, the list of changes made (saved with the message,
 * so Undo works any time later) and any deletions that need the user to confirm first.
 */
async function apply(actions, saved, blob = null) {
  const ops = [], lines = [], pending = [];
  const recent = recentIds();
  const { logFood } = await import('./food.js');
  for (const a of Array.isArray(actions) ? actions : []) {
    const off = Math.max(-7, Math.min(0, Math.round(n0(-a.dayOffset) ? a.dayOffset : 0) || 0));
    const day = C.addDays(today(), off);
    if (a.type === 'logLocal') {
      const meal = meals().some(m => m.id === a.meal) ? a.meal : C.mealForTime(meals()).id;
      for (const it of a.items) {
        const e = await logFood(it.food, it.qty, it.unit, meal, day);
        ops.push({ k: 'add', id: e.id });
        lines.push(`${icon('plus')} <b>${esc(e.name)}</b> · ${esc(it.unit === 'base' ? `${fmt(it.qty)} ${it.food.basis}` : `${fmt(it.qty, 2)} × ${e.unitLabel}`)} → ${esc(mealById(meal).name)}${off ? ` (${esc(dayLabel(day))})` : ''} <span class="sub">${fmt(e.n.kcal)} kcal · from your label</span>`);
      }
    } else if (a.type === 'log' && Array.isArray(a.items)) {
      const meal = meals().some(m => m.id === a.meal) ? a.meal : C.mealForTime(meals()).id;
      for (const it of a.items) {
        const grams = n0(it.grams);
        const food = Number.isInteger(+it.saved) && saved[+it.saved - 1];
        let e;
        if (food && grams > 0 && !food.portionOnly) e = await logFood(food, Math.round(grams * 10) / 10, 'base', meal, day);
        else {
          const n = C.emptyNutrients();
          for (const k of ['kcal', 'protein', 'carbs', 'fat']) n[k] = Math.round(n0(it[k]) * 10) / 10;
          if (!(n.kcal > 0)) continue;
          e = { id: uid(), day, at: Date.now(), meal, foodId: null, name: String(it.name || 'Food').slice(0, 60), brand: null, qty: 1, unit: 'quick', unitLabel: `AI chat${grams ? ` · ${Math.round(grams)} g` : ''}`, amount: grams, n, quick: true, estimate: true };
          await saveEntry(e);
        }
        ops.push({ k: 'add', id: e.id });
        lines.push(`${icon('plus')} <b>${esc(e.name)}</b>${grams ? ` · ${Math.round(grams)} g` : ''} → ${esc(mealById(meal).name)}${off ? ` (${esc(dayLabel(day))})` : ''} <span class="sub">${fmt(e.n.kcal)} kcal${food ? ' · from your label' : ''}</span>`);
      }
    } else if (a.type === 'saveFood' && n0(a.kcal) > 0) {
      const raw = C.emptyNutrients();
      const v = k => (a[k] === null || a[k] === undefined || !Number.isFinite(+a[k]) ? null : Math.max(0, +a[k]));
      raw.kcal = v('kcal'); raw.protein = v('protein'); raw.carbs = v('carbs'); raw.fat = v('fat');
      raw.fibre = v('fibre'); raw.sugar = v('sugar'); raw.satFat = v('satFat'); raw.sodium = v('sodiumMg');
      const basis = a.basis === '100ml' ? 'ml' : 'g';
      const ss = n0(a.servingSize);
      if (a.basis === 'serving' && !ss) { lines.push(`${icon('warn')} Couldn't save <b>${esc(a.name || 'the label')}</b>: the serving size wasn't readable.`); continue; }
      const per100 = C.cleanNutrients(a.basis === 'serving' ? C.perServingToPer100(raw, ss) : raw);
      const f = await saveFood({ id: uid(), name: String(a.name || 'Food from label').slice(0, 80), brand: null, barcode: null, source: 'custom', basis, per100, derived: [],
        servings: ss ? [{ label: `1 serving (${fmt(ss)} ${basis})`, amount: ss }] : [], packageAmount: null, quality: C.isIncomplete(per100) ? 'incomplete' : 'complete',
        fav: false, archived: false, useCount: 0, lastUsed: 0, createdAt: Date.now() });
      ops.push({ k: 'food', id: f.id });
      lines.push(`${icon('book')} Saved <b>${esc(f.name)}</b> to your foods <span class="sub">${fmt(per100.kcal)} kcal / 100 ${basis}</span>`);
      if (n0(a.eatenGrams) > 0) {
        const meal = meals().some(m => m.id === a.meal) ? a.meal : C.mealForTime(meals()).id;
        const e = await logFood(f, Math.round(n0(a.eatenGrams)), 'base', meal, day);
        ops.push({ k: 'add', id: e.id });
        lines.push(`${icon('plus')} <b>${esc(e.name)}</b> · ${fmt(n0(a.eatenGrams))} ${basis} → ${esc(mealById(meal).name)} <span class="sub">${fmt(e.n.kcal)} kcal</span>`);
      }
    } else if (a.type === 'water' && n0(a.ml) > 0 && n0(a.ml) <= 5000) {
      const w = { id: uid(), day, at: Date.now(), ml: Math.round(n0(a.ml)) };
      await saveIn('water', S.water, w);
      ops.push({ k: 'water', id: w.id });
      lines.push(`${icon('drop')} Water +${fmt(w.ml)} ml`);
    } else if (a.type === 'weight' && n0(a.kg) >= 25 && n0(a.kg) <= 350) {
      const w = { id: uid(), day: today(), at: Date.now(), kg: +n0(a.kg).toFixed(2) };
      await saveIn('weights', S.weights, w);
      ops.push({ k: 'weight', id: w.id });
      lines.push(`${icon('scale')} Weight ${fmt(w.kg, 1)} kg`);
      import('./plan.js').then(p => p.runCheckIn());
    } else if (a.type === 'delete' && Array.isArray(a.entryIds)) {
      for (const id of a.entryIds) {
        const e = S.entries.find(x => x.id === id);
        if (!e) continue;
        // Only things just added (by this chat, or in the last 15 minutes) are removed straight away.
        // Anything older needs a tap to confirm — the AI can pick the wrong entry.
        if (!recent.has(id)) { pending.push(id); continue; }
        await removeEntry(id, { trash: true });
        ops.push({ k: 'del', entry: e });
        lines.push(`${icon('trash')} Removed <b>${esc(e.name)}</b> <span class="sub">${esc(mealById(e.meal).name)}${e.day !== today() ? ` · ${esc(dayLabel(e.day))}` : ''} · ${fmt(e.n.kcal)} kcal</span>`);
      }
    }
  }
  // a logged meal photo also goes into the photo diary
  const logged = (Array.isArray(actions) ? actions : []).find(a => a.type === 'log');
  if (blob && logged) {
    try {
      const day = C.addDays(today(), Math.max(-7, Math.min(0, Math.round(+logged.dayOffset || 0))));
      const meal = meals().some(m => m.id === logged.meal) ? logged.meal : C.mealForTime(meals()).id;
      const p = await savePhoto(new File([blob], 'meal.jpg', { type: 'image/jpeg' }), { kind: 'meal', day, meal });
      ops.push({ k: 'photo', id: p.id });
    } catch { /* photo is optional */ }
  }
  if (lines.length) render();
  return { lines, ops, pending };
}

// ------------------------------------------------------------------ UI

function pendingCard(m) {
  if (!m.pending?.length) return '';
  const es = m.pending.map(id => S.entries.find(e => e.id === id)).filter(Boolean);
  if (!es.length) return '';
  return `<div class="msg-card"><b>Remove ${es.length > 1 ? 'these' : 'this'}?</b><br>${es.map(e => `${icon('trash')} ${esc(e.name)} <span class="sub">${esc(mealById(e.meal).name)} · ${esc(dayLabel(e.day))} · ${fmt(e.n.kcal)} kcal</span>`).join('<br>')}
    <div class="row-flex" style="margin-top:6px;justify-content:flex-end"><button class="btn small" data-a="keepdel" data-id="${esc(m.id)}">Keep</button><button class="btn small" style="background:var(--danger);color:#fff" data-a="confirmdel" data-id="${esc(m.id)}">Remove</button></div></div>`;
}

const SUGGEST = [
  'I had 2 eggs and a slice of toast for breakfast',
  'How much protein do I have left today?',
  'Log 500 ml of water',
  'What should I eat for dinner to hit my protein?',
];

export function openChat() {
  if (!aiReady()) return openAiSetup();
  const st = { busy: false };
  const bubble = m => {
    if (m.role === 'user') return `<div class="msg me">${m.img ? `<img class="msg-img" src="${m.img}" alt="Your photo">` : ''}${m.text ? esc(m.text) : ''}</div>`;
    return `<div class="msg ai">${esc(m.text)}${m.local ? '<span class="sub" style="display:block;font-size:.72rem;margin-top:4px">Done on your phone · no AI used</span>' : ''}${m.card ? `<div class="msg-card">${m.card}${m.undone ? '<span class="sub">Undone</span>' : m.ops?.length ? `<button class="btn small ghost" data-a="undo" data-id="${esc(m.id)}">Undo</button>` : ''}</div>` : ''}${pendingCard(m)}</div>`;
  };
  const sh = openSheet({
    label: 'Ask Macro', full: true, cls: 'chat-wrap',
    render: () => {
      const h = history();
      return `<div class="sheet-head"><h2>Ask Macro</h2>${h.length ? `<button class="btn small ghost" data-a="clear">Clear</button>` : ''}<button class="icon-btn" data-a="close" aria-label="Close">${icon('close')}</button></div>
        <div class="chat-log" id="log" aria-live="polite">
          ${h.length ? h.map(bubble).join('') : `<div class="msg ai">Hi! Tell me what you ate or drank — like “200 g chicken and a cup of rice for lunch” — or tap the camera to send a photo of your plate or a nutrition label, and I'll add it. You can also ask how much you have left, or for meal ideas.</div>
            <div class="chips" style="flex-wrap:wrap;margin-top:var(--s2)">${SUGGEST.map(s => `<button class="chip" data-a="sug">${esc(s)}</button>`).join('')}</div>`}
          ${st.busy ? '<div class="msg ai typing" aria-label="Macro is typing"><i></i><i></i><i></i></div>' : ''}
        </div>
        ${st.blob ? `<div class="chat-attach"><img src="${st.preview}" alt="Photo to send"><span class="sub">Photo attached — add a note (optional) and send</span><button type="button" class="icon-btn" data-a="unattach" aria-label="Remove photo">${icon('close')}</button></div>` : ''}
        <form class="chat-bar" data-submit="send">
          <button type="button" class="icon-btn" data-a="photo" aria-label="Add a photo of food or a nutrition label">${icon('camera')}</button>
          <textarea class="input" id="ct" rows="1" placeholder="Message Macro…" aria-label="Message" enterkeyhint="send"></textarea>
          ${'webkitSpeechRecognition' in window || 'SpeechRecognition' in window ? `<button type="button" class="icon-btn" data-a="mic" aria-label="Speak">${micIcon}</button>` : ''}
          <button class="icon-btn tint" aria-label="Send" ${st.busy ? 'disabled' : ''}>${icon('right')}</button>
        </form>`;
    },
  });
  const scroll = () => { const l = sh.el.querySelector('#log'); if (l) l.scrollTop = l.scrollHeight; };
  const refresh = () => { const v = sh.el.querySelector('#ct')?.value || ''; sh.refresh(); const t = sh.el.querySelector('#ct'); t.value = v; grow(t); scroll(); };
  const grow = t => { t.style.height = 'auto'; t.style.height = Math.min(120, t.scrollHeight) + 'px'; };
  sh.el.addEventListener('input', e => { if (e.target.id === 'ct') grow(e.target); });
  sh.el.addEventListener('keydown', e => { if (e.target.id === 'ct' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sh.actions.send(); } });
  async function send(text) {
    text = text.trim();
    const blob = st.blob, img = st.thumb;
    if ((!text && !blob) || st.busy) return;
    st.blob = null; st.thumb = null; if (st.preview) URL.revokeObjectURL(st.preview); st.preview = null;
    const h = history();
    h.push({ id: uid(), role: 'user', text, img, at: Date.now() });
    await saveHistory(h);
    st.busy = true; refresh();
    let msg;
    try {
      const local = blob ? null : understandLocally(text);
      if (local) {
        const { lines, ops } = local.undo ? await local.undo() : await apply(local.actions, []);
        if (lines.length) {
          await noteSaved();
          msg = { id: uid(), role: 'ai', text: local.reply(), card: lines.join('<br>'), ops, at: Date.now(), local: true };
          const h2 = history(); h2.push(msg); await saveHistory(h2);
          st.busy = false; refresh(); return;
        }
      }
      const { json, saved } = await ask(text || (blob ? 'Here is a photo.' : ''), blob);
      const { lines, ops, pending } = await apply(json.actions, saved, blob);
      let reply = String(json.reply || (lines.length ? 'Done.' : "Sorry, I didn't get that.")).slice(0, 800);
      if (pending.length) reply = lines.length ? `${reply.replace(/\s*$/, '')} Please confirm the removal below.` : 'Please confirm the removal — tap Remove below to delete it, or Keep.';
      msg = { id: uid(), role: 'ai', text: reply, card: lines.length ? lines.join('<br>') : '', ops, pending, at: Date.now() };
    } catch (e) {
      if (e.kind === 'nokey') { st.busy = false; sh.close(); return openAiSetup(); }
      msg = { id: uid(), role: 'ai', text: e.message || 'Something went wrong. Try again.', at: Date.now() };
    }
    const h2 = history(); h2.push(msg); await saveHistory(h2);
    st.busy = false; refresh();
  }
  sh.actions.send = () => { const t = sh.el.querySelector('#ct'); const v = t.value; t.value = ''; send(v); };
  sh.actions.sug = t => send(t.textContent);
  sh.actions.photo = () => pickImage(false, async file => {
    try {
      const { blob, thumb } = await compress(file);
      st.blob = blob;
      st.preview = URL.createObjectURL(thumb);
      st.thumb = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(thumb); }); // small copy kept in the chat history
      refresh(); sh.el.querySelector('#ct').focus();
    } catch (e) { toast(e.message || 'That photo could not be used.'); }
  });
  sh.actions.unattach = () => { st.blob = null; st.thumb = null; if (st.preview) URL.revokeObjectURL(st.preview); st.preview = null; refresh(); };
  sh.actions.clear = async () => { await setKV('chat', []); refresh(); };
  sh.actions.undo = async t => {
    const m = history().find(x => x.id === t.dataset.id); if (!m?.ops?.length || m.undone) return;
    await undoOps(m.ops);
    await saveHistory(history().map(x => (x.id === m.id ? { ...x, undone: true } : x)));
    render(); refresh(); toast('Undone');
  };
  sh.actions.confirmdel = async t => {
    const m = history().find(x => x.id === t.dataset.id); if (!m?.pending?.length) return;
    const ops = [], lines = [];
    for (const id of m.pending) {
      const e = S.entries.find(x => x.id === id); if (!e) continue;
      await removeEntry(id, { trash: true });
      ops.push({ k: 'del', entry: e });
      lines.push(`${icon('trash')} Removed <b>${esc(e.name)}</b> <span class="sub">${esc(mealById(e.meal).name)} · ${esc(dayLabel(e.day))} · ${fmt(e.n.kcal)} kcal</span>`);
    }
    await saveHistory(history().map(x => (x.id === m.id ? { ...x, pending: [], card: [x.card, ...lines].filter(Boolean).join('<br>'), ops: [...(x.ops || []), ...ops] } : x)));
    render(); refresh();
  };
  sh.actions.keepdel = async t => { await saveHistory(history().map(x => (x.id === t.dataset.id ? { ...x, pending: [], kept: true } : x))); refresh(); };
  sh.actions.mic = () => {
    const R = window.SpeechRecognition || window.webkitSpeechRecognition;
    try {
      const r = new R(); r.lang = /[؀-ۿ]/.test(history().slice(-1)[0]?.text || '') ? 'ar-SA' : (navigator.language || 'en-US'); r.interimResults = false;
      r.onresult = e => { const v = e.results[0][0].transcript; const t = sh.el.querySelector('#ct'); t.value = (t.value ? t.value + ' ' : '') + v; grow(t); };
      r.onerror = () => toast('Voice input not available. Use the mic on your keyboard instead.');
      r.start(); toast('Listening…');
    } catch { toast('Voice input not available. Use the mic on your keyboard instead.'); }
  };
  setTimeout(scroll, 50);
  return sh;
}

const micIcon = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
