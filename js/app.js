// Boot, routing, global event delegation.
import { S, load, setRenderer, render, openSheet, icon, setKV, profile, today, toast, APP_VERSION } from './core.js';
import { openWhatsNew, ACT, CHANGE, viewHost, renderToday, afterToday, renderSearch, renderProgress, afterProgress, renderSettings, afterSettings } from './views.js';
import { openScanner } from './food.js';
import { openPlanWizard, runCheckIn } from './plan.js';
import { openChat } from './chat.js';

const app = document.getElementById('app');
viewHost.el = app;

const VIEWS = {
  today: [renderToday, afterToday],
  search: [renderSearch],
  progress: [renderProgress, afterProgress],
  settings: [renderSettings, afterSettings],
};

function draw() {
  if (S.day > today()) S.day = today();
  const [r, after] = VIEWS[S.tab];
  const keepFocus = document.activeElement?.dataset?.i === 'q' && S.tab === 'search';
  if (keepFocus) { viewHost.panelPaint?.(); return; } // never rebuild the search box while typing
  app.innerHTML = r();
  if (S.anim) {
    app.classList.remove('v-fade', 'v-left', 'v-right');
    void app.offsetWidth; // restart the animation
    app.classList.add('v-' + S.anim);
    const a = S.anim; S.anim = null;
    clearTimeout(draw.t); draw.t = setTimeout(() => app.classList.remove('v-' + a), 700);
  }
  after?.();
  fab();
  document.querySelectorAll('.tab').forEach(b => {
    if (b.dataset.tab === S.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
}
setRenderer(draw);

// Floating "Ask Macro" button on Today and Search.
function fab() {
  let b = document.querySelector('.fab');
  const show = S.tab === 'today' || S.tab === 'search';
  if (!show) { b?.remove(); return; }
  if (!b) { b = document.createElement('button'); b.className = 'fab'; b.innerHTML = `${icon('chat')} Ask Macro`; b.setAttribute('aria-label', 'Ask Macro: tell the AI what you ate'); b.onclick = () => openChat(); document.body.appendChild(b); }
}

function go(tab) {
  if (tab === 'scan') return openScanner({});
  if (S.tab === tab) { if (tab === 'today') S.day = today(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  S.anim = S.tab === tab ? null : 'fade';
  S.tab = tab;
  draw();
}

document.querySelector('.tabbar').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) go(b.dataset.tab); });

app.addEventListener('click', e => {
  const t = e.target.closest('[data-a]');
  if (!t || !app.contains(t)) return;
  const a = t.dataset.a;
  const fn = (S.tab === 'search' && viewHost.actions[a]) || ACT[a];
  if (fn) { e.preventDefault(); fn(t, e); }
});
app.addEventListener('input', e => { if (S.tab === 'search') viewHost.inputs[e.target.dataset.i]?.(e.target, e); });
app.addEventListener('change', e => { CHANGE[e.target.dataset.c]?.(e.target, e); });
app.addEventListener('submit', e => {
  e.preventDefault();
  const fn = S.tab === 'search' ? viewHost.actions[e.target.dataset.submit] : null;
  fn?.(e.target, e);
});

// Swipe left/right between days on Today.
let touch = null;
app.addEventListener('touchstart', e => { if (S.tab === 'today' && e.touches.length === 1) touch = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }, { passive: true });
app.addEventListener('touchend', e => {
  if (!touch || S.tab !== 'today') return;
  const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y;
  touch = null;
  if (Math.abs(dx) > 70 && Math.abs(dy) < 45) (dx > 0 ? ACT.prevday : ACT.nextday)();
}, { passive: true });

// Offline indicator.
function net() {
  let p = document.querySelector('.offline-pill');
  if (navigator.onLine) { p?.remove(); return; }
  if (!p) { p = document.createElement('div'); p.className = 'offline-pill'; p.textContent = 'Offline · saved foods still work'; document.body.appendChild(p); }
}
addEventListener('online', net); addEventListener('offline', net);

// New day while the app stays open.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.lastSeenDay && S.lastSeenDay !== today()) { if (S.day === S.lastSeenDay) S.day = today(); runCheckIn().then(draw); }
  S.lastSeenDay = today();
});

function welcome() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const sh = openSheet({
    label: 'Welcome',
    render: () => `<div style="text-align:center;padding:var(--s4) 0">
        <div class="tab scan" style="display:inline-grid"><span class="disc" style="margin:0;border-color:var(--bg)">${icon('barcode')}</span></div>
        <h1 style="margin-top:var(--s4)">Welcome to Macro</h1>
        <p class="sub" style="font-size:1rem;margin:var(--s2) auto var(--s5);max-width:32ch">Scan, log and hit your calories and macros. Private, free and works offline.</p></div>
      ${standalone ? '' : `<div class="notice" style="margin-bottom:var(--s4)">${icon('warn')}<div><b>First, add Macro to your Home Screen.</b> Tap Share → “Add to Home Screen”, then open it from the icon. Data you enter in this Safari tab stays in Safari.</div></div>`}
      <div class="stack"><button class="btn primary" data-a="plan">Create my plan</button><button class="btn" style="width:100%" data-a="skip">Skip for now</button></div>`,
  });
  sh.actions.plan = async () => { await setKV('welcomed', true); sh.close(); openPlanWizard(); };
  sh.actions.skip = async () => { await setKV('welcomed', true); sh.close(); };
}

async function boot() {
  try {
    await load();
  } catch (e) {
    app.innerHTML = `<div class="empty">${icon('warn')}<p>Macro couldn't open its storage. If you're in Private Browsing, switch it off and reload.</p></div>`;
    return;
  }
  S.lastSeenDay = today();
  await runCheckIn();
  draw(); net();
  if (!profile() && !S.kv.welcomed) welcome();
  else if (S.kv.lastVersion && S.kv.lastVersion !== APP_VERSION) setTimeout(() => toast(`Updated to version ${APP_VERSION}`, { label: "What's new", run: openWhatsNew }), 900);
  if (S.kv.lastVersion !== APP_VERSION) setKV('lastVersion', APP_VERSION);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
boot();
