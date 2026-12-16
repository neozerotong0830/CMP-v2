/**
 * IndexedDB binary/DataURL media vault ('ckw-mech-media-v1').
 * Keeps heavy base64 images and PDFs out of the 5MB localStorage string while
 * maintaining a synchronous in-memory lookup cache for instant HTML rendering.
 */

const DB_NAME = 'ckw-mech-media-v1';
const STORE_NAME = 'blobs';
const PREFIX = 'idb:';

const mediaCache = new Map();
let dbPromise = null;

export function isIdbRef(value) {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

function openMediaDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function initMediaVault(state, onMigrated) {
  const db = await openMediaDb();
  if (db) {
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.openCursor();
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) {
            resolve();
            return;
          }
          if (typeof cursor.key === 'string' && typeof cursor.value === 'string') {
            mediaCache.set(cursor.key, cursor.value);
          }
          cursor.continue();
        };
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  if (state) {
    const migrated = await migrateInlineMedia(state);
    if (migrated && typeof onMigrated === 'function') onMigrated();
  }
}

export async function putMedia(dataUrl, hint = 'm') {
  if (!dataUrl || typeof dataUrl !== 'string') return '';
  if (isIdbRef(dataUrl)) return dataUrl;
  const key = `${PREFIX}${hint}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  mediaCache.set(key, dataUrl);
  const db = await openMediaDb();
  if (!db) return dataUrl; // Graceful fallback if IndexedDB is unavailable
  const saved = await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(dataUrl, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
  if (!saved) {
    mediaCache.delete(key);
    return dataUrl;
  }
  return key;
}

export async function putMediaEntries(entries = {}) {
  const pairs = Object.entries(entries).filter(([k, v]) => isIdbRef(k) && typeof v === 'string');
  for (const [k, v] of pairs) mediaCache.set(k, v);
  const db = await openMediaDb();
  if (!db || !pairs.length) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const [k, v] of pairs) store.put(v, k);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearMediaVault() {
  mediaCache.clear();
  const db = await openMediaDb();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function resolveMedia(ref) {
  if (!ref || typeof ref !== 'string') return '';
  if (isIdbRef(ref)) return mediaCache.get(ref) || '';
  return ref;
}

export function exportReferencedMedia(state) {
  const refs = collectStateMediaRefs(state);
  const out = {};
  for (const ref of refs) {
    const val = mediaCache.get(ref);
    if (val) out[ref] = val;
  }
  return out;
}

export function storageStats(rawLocalStorageBytes = 0) {
  let idbBytes = 0;
  let idbCount = 0;
  for (const val of mediaCache.values()) {
    idbCount += 1;
    idbBytes += val.length;
  }
  return {
    localBytes: rawLocalStorageBytes,
    localLimit: 5 * 1024 * 1024,
    idbBytes,
    idbCount,
  };
}

function collectStateMediaRefs(state) {
  const refs = new Set();
  const check = (val) => {
    if (isIdbRef(val)) refs.add(val);
  };
  for (const type of state?.machineTypes || []) check(type?.preview?.dataUrl);
  for (const machine of state?.machines || []) {
    for (const ph of machine?.photos || []) check(ph?.dataUrl);
    for (const lib of machine?.library || []) check(lib?.dataUrl);
  }
  for (const cert of state?.certificates || []) check(cert?.href);
  for (const doc of state?.documents || []) check(doc?.href);
  return refs;
}

async function migrateInlineMedia(state) {
  let changed = false;
  const shouldMove = (val) => typeof val === 'string' && val.startsWith('data:') && val.length > 4096;

  for (const type of state.machineTypes || []) {
    if (shouldMove(type?.preview?.dataUrl)) {
      type.preview.dataUrl = await putMedia(type.preview.dataUrl, 'type');
      changed = true;
    }
  }
  for (const machine of state.machines || []) {
    for (const ph of machine.photos || []) {
      if (shouldMove(ph?.dataUrl)) {
        ph.dataUrl = await putMedia(ph.dataUrl, 'ph');
        changed = true;
      }
    }
    for (const lib of machine.library || []) {
      if (shouldMove(lib?.dataUrl)) {
        lib.dataUrl = await putMedia(lib.dataUrl, 'lib');
        changed = true;
      }
    }
  }
  for (const cert of state.certificates || []) {
    if (shouldMove(cert?.href)) {
      cert.href = await putMedia(cert.href, 'cert');
      changed = true;
    }
  }
  for (const doc of state.documents || []) {
    if (shouldMove(doc?.href)) {
      doc.href = await putMedia(doc.href, 'doc');
      changed = true;
    }
  }
  return changed;
}
