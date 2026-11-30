// Encrypted data loading, login session, reading progress and settings.

// Internal storage names: leave them unchanged if the app is renamed, so saved progress survives.
const SESSION = 'solaris:session';
const PROGRESS = 'solaris:progress';
const SETTINGS = 'solaris:settings';

let key = null;
let meta = null;
const covers = new Map();

const fromBase64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes));

async function fetchOk(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res;
}

async function decrypt(file, options) {
  const data = new Uint8Array(await (await fetchOk(`data/${file}`, options)).arrayBuffer());
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(0, 12) }, key, data.subarray(12));
}

async function decryptJson(file, options) {
  const packed = await decrypt(file, options);
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).json();
}

const importKey = (bytes) => crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['decrypt']);

// Must match the key derivation in tools/build.mjs
async function deriveKey(user, password) {
  const secret = `${user.trim().toLowerCase().normalize('NFC')}\u0000${password.normalize('NFC')}`;
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(meta.salt), iterations: meta.iterations }, base, 256));
}

// "Remember me" keeps a non-extractable key in IndexedDB; the password is never stored.
function idb(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('solaris', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('keys', mode);
      const request = action(tx.objectStore('keys'));
      tx.oncomplete = () => { open.result.close(); resolve(request.result); };
      tx.onerror = () => { open.result.close(); reject(tx.error); };
    };
  });
}

const loadCatalog = () => decryptJson('catalog.bin', { cache: 'no-cache' });

export async function init() {
  meta = await (await fetchOk('data/meta.json', { cache: 'no-cache' })).json();
}

/** Returns the catalog if there is a still valid saved login, otherwise null. */
export async function resume() {
  try {
    const session = sessionStorage.getItem(SESSION);
    key = session ? await importKey(fromBase64(session)) : await idb('readonly', (s) => s.get('main'));
    return key ? await loadCatalog() : null;
  } catch (error) {
    // A wrong key means the library was rebuilt with a new password.
    if (error.name === 'OperationError') await logout();
    else if (key) throw error;
    return null;
  }
}

export async function login(user, password, remember) {
  const bytes = await deriveKey(user, password);
  key = await importKey(bytes);
  const catalog = await loadCatalog(); // throws OperationError on wrong credentials
  try {
    if (remember) await idb('readwrite', (s) => s.put(key, 'main'));
    else sessionStorage.setItem(SESSION, toBase64(bytes));
  } catch { /* private window: stay logged in until reload */ }
  return catalog;
}

export async function logout() {
  key = null;
  for (const url of covers.values()) url.then(URL.revokeObjectURL, () => {});
  covers.clear();
  try { sessionStorage.removeItem(SESSION); } catch {}
  try { await idb('readwrite', (s) => s.delete('main')); } catch {}
}

export const loadBook = (book) => decryptJson(book.file);

export function coverUrl(book) {
  if (!book.cover) return Promise.reject(new Error('no cover'));
  if (!covers.has(book.cover)) {
    const url = decrypt(book.cover).then((data) => URL.createObjectURL(new Blob([data], { type: 'image/jpeg' })));
    url.catch(() => covers.delete(book.cover));
    covers.set(book.cover, url);
  }
  return covers.get(book.cover);
}

// ---------- reading progress ----------

const memory = {};
function read(name) {
  try { return JSON.parse(localStorage.getItem(name)) ?? memory[name] ?? {}; } catch { return memory[name] ?? {}; }
}
function write(name, value) {
  memory[name] = value;
  try { localStorage.setItem(name, JSON.stringify(value)); } catch {}
}

export const allProgress = () => read(PROGRESS);
export const getProgress = (id) => read(PROGRESS)[id] ?? null;
export function saveProgress(id, patch) {
  const all = read(PROGRESS);
  all[id] = { ...all[id], ...patch };
  write(PROGRESS, all);
}
export function setRead(id, isRead) {
  saveProgress(id, { read: isRead, finished: isRead ? Date.now() : null });
}
export function clearProgress(id) {
  const all = read(PROGRESS);
  delete all[id];
  write(PROGRESS, all);
}
/** 'read', 'reading' or 'new' */
export const statusOf = (p) => (p?.read ? 'read' : p?.last ? 'reading' : 'new');

export function exportBackup() {
  return JSON.stringify({ app: 'solaris', saved: new Date().toISOString(), progress: read(PROGRESS), settings: read(SETTINGS) }, null, 1);
}
export function importBackup(text) {
  const data = JSON.parse(text);
  if (data?.app !== 'solaris' || typeof data.progress !== 'object') throw new Error('not a backup');
  // keep whichever entry was read more recently
  const all = read(PROGRESS);
  for (const [id, entry] of Object.entries(data.progress)) {
    if (!all[id] || (entry.last ?? entry.finished ?? 0) >= (all[id].last ?? all[id].finished ?? 0)) all[id] = entry;
  }
  write(PROGRESS, all);
  if (data.settings) write(SETTINGS, data.settings);
}

// ---------- settings ----------

export const DEFAULTS = {
  theme: null, mode: 'paged', font: 'times', size: 20, line: 1.5, width: 'm', align: 'justify', toc: true,
  view: 'cards', contents: false,
};
export const getSettings = () => ({ ...DEFAULTS, ...read(SETTINGS) });
export const saveSettings = (patch) => write(SETTINGS, { ...read(SETTINGS), ...patch });

export const theme = () => getSettings().theme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
export const applyTheme = () => { document.documentElement.dataset.theme = theme(); };
export function toggleTheme() {
  saveSettings({ theme: theme() === 'dark' ? 'light' : 'dark' });
  applyTheme();
}
