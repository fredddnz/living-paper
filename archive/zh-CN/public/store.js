// 本机持久化存储（IndexedDB）。数据只在这个浏览器、这个地址（含端口）下可见。
const DB_NAME = 'living-paper';
const DB_VERSION = 1;
const STORES = ['versions', 'runs', 'findings', 'verifications', 'drafts', 'imports', 'settings', 'workbench'];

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

// 清空本机全部数据（仅供"重置本机数据"使用）
export async function wipe() {
  const db = await open();
  db.close();
  dbPromise = null;
  await new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = resolve;
    req.onerror = () => reject(req.error);
    req.onblocked = resolve;
  });
}
