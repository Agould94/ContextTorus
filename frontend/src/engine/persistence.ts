// Persistence — the mind must never forget.
//
// IndexedDB is the browser-native database backing the mind between sessions;
// the Tauri desktop build swaps this module for a SQLite file with the same
// interface. Export/import gives the user full custody of their mind as a
// single JSON file — backup, migration, and the bridge to the backend store.

import { Network } from './types';

const DB_NAME = 'contexttorus';
const STORE = 'mind';
const KEY = 'network';
const EXPORT_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveMind(network: Network): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ version: EXPORT_VERSION, savedAt: Date.now(), network }, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Private browsing / storage denied — the session still works, just won't persist
  }
}

export async function loadMind(): Promise<Network | null> {
  try {
    const db = await openDb();
    const record = await new Promise<any>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (record?.network?.tori?.length) return record.network as Network;
    return null;
  } catch {
    return null;
  }
}

export async function clearMind(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

let saveTimer: number | undefined;
/** Debounced autosave — call on every network mutation. */
export function autosave(network: Network): void {
  if (typeof window === 'undefined') return;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => { void saveMind(network); }, 600);
}

// ---------------------------------------------------------------------------
// Export / import — the user owns their mind as a file
// ---------------------------------------------------------------------------

export function exportMind(network: Network): void {
  const payload = JSON.stringify({ version: EXPORT_VERSION, exportedAt: new Date().toISOString(), network }, null, 2);
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `contexttorus-mind-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function parseMindFile(text: string): Network | null {
  try {
    const parsed = JSON.parse(text);
    const network = parsed?.network ?? parsed;
    if (network?.tori?.length && network?.stats) return network as Network;
    return null;
  } catch {
    return null;
  }
}
