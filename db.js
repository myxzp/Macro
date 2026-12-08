// IndexedDB persistence. Everything is loaded into memory at start (personal-scale data)
// and written through on every change.

const NAME = 'macro', VERSION = 2;
export const STORES = ['foods', 'entries', 'water', 'weights', 'templates', 'plans', 'kv', 'photos'];
let db = null;

function req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

export async function open() {
  const r = indexedDB.open(NAME, VERSION);
  r.onupgradeneeded = () => {
    const d = r.result;
    for (const s of STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: s === 'kv' ? 'key' : 'id' });
  };
  db = await req(r);
  try { await navigator.storage?.persist?.(); } catch { /* not supported */ }
  return db;
}

export async function all(store) {
  return req(db.transaction(store).objectStore(store).getAll());
}

export function put(store, obj) {
  const t = db.transaction(store, 'readwrite');
  t.objectStore(store).put(obj);
  return new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); });
}

export function del(store, id) {
  const t = db.transaction(store, 'readwrite');
  t.objectStore(store).delete(id);
  return new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); });
}

export async function clearAll() {
  const t = db.transaction(STORES, 'readwrite');
  for (const s of STORES) t.objectStore(s).clear();
  return new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); });
}

const blobToDataUrl = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
const dataUrlToBlob = async u => (await fetch(u)).blob();

/** Full backup. Photos are embedded as data URLs so one file restores everything. */
export async function dump() {
  const out = { app: 'macro', version: 2, exportedAt: new Date().toISOString() };
  for (const s of STORES) out[s] = await all(s);
  out.photos = await Promise.all(out.photos.map(async p => ({ ...p, blob: p.blob ? await blobToDataUrl(p.blob) : null, thumb: p.thumb ? await blobToDataUrl(p.thumb) : null })));
  return out;
}

export async function restore(data) {
  if (!data || data.app !== 'macro') throw new Error('This file is not a Macro backup.');
  data.photos = await Promise.all((data.photos || []).map(async p => ({ ...p, blob: typeof p.blob === 'string' ? await dataUrlToBlob(p.blob) : p.blob, thumb: typeof p.thumb === 'string' ? await dataUrlToBlob(p.thumb) : p.thumb })));
  await clearAll();
  const t = db.transaction(STORES, 'readwrite');
  for (const s of STORES) for (const o of data[s] || []) t.objectStore(s).put(o);
  return new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); });
}

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
