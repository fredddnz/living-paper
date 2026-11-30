// Persistent storage on this machine (IndexedDB).
// The data is only visible in this browser at this address (including the port).
const DB_NAME = 'living-paper';
// Version 2 adds the papers store (the PDFs a reader or author has bound, keyed by their SHA-256).
const DB_VERSION = 2;
const STORES = ['versions', 'runs', 'findings', 'verifications', 'drafts', 'imports', 'settings', 'workbench', 'papers'];

let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        for (const name of STORES) {
          if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('Another Living Paper tab is still open with the older local database. Close it and reload this page.'));
    });
  }
  return dbPromise;
}

function request(storeName, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const req = fn(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

export const get = (storeName, id) => request(storeName, 'readonly', (s) => s.get(id));
export const all = (storeName) => request(storeName, 'readonly', (s) => s.getAll());
export const put = (storeName, value) => request(storeName, 'readwrite', (s) => s.put(value));
export const del = (storeName, id) => request(storeName, 'readwrite', (s) => s.delete(id));

// Publish the sealed empirical generation and its local-only receipt together. A repeat lock is
// consumed in the same IndexedDB transaction, so a second tab cannot spend it twice.
export function commitSealed(records, flags = [], consumeLock = null) {
  const names = { version: 'versions', run: 'runs', finding: 'findings', verification: 'verifications' };
  return open().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction([...new Set(['workbench', ...records.map(r => names[r.type])])], 'readwrite');
    let failure = null;
    const abort = message => { failure = new Error(message); tx.abort(); };
    const write = () => {
      for (const record of records) {
        const store = tx.objectStore(names[record.type]);
        const existing = store.get(record.id);
        existing.onsuccess = () => {
          if (existing.result && existing.result.digest !== record.digest) return abort('A different record already has that ID.');
          if (!existing.result) store.add({ ...record, local: { origin: 'local', at: new Date().toISOString() } });
        };
      }
      for (const f of flags) tx.objectStore('workbench').put(f);
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('Could not save the complete generation.'));
    tx.onerror = () => { /* onabort reports the error and rolls back the entire publication */ };
    if (!consumeLock) write();
    else {
      const old = tx.objectStore('workbench').get(consumeLock);
      old.onsuccess = () => old.result?.pending ? write() : abort('This local repeat lock has already been used.');
    }
  }));
}
