const DATABASE = "dualscreen-scrapbook";
const STORE = "drawings";
export const SCRAPBOOK_LIMIT = 100;

export interface SavedDrawing {
  id: number;
  bytes: ArrayBuffer;
}

export class ScrapbookFullError extends Error {}

function openScrapbook() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Scrapbook storage is blocked."));
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) db.close();
      else resolve(db);
    };
  });
}

function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => Promise<T>) {
  const db = await openScrapbook();
  try {
    const tx = db.transaction(STORE, mode);
    const complete = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error("Scrapbook storage was interrupted."));
    });
    const [value] = await Promise.all([run(tx.objectStore(STORE)), complete]);
    return value;
  } finally {
    db.close();
  }
}

export async function listDrawings() {
  const drawings: SavedDrawing[] = await transact("readonly", (store) => result(store.getAll()));
  return drawings.reverse();
}

export function addDrawing(bytes: ArrayBuffer) {
  return transact("readwrite", (store) => new Promise<SavedDrawing>((resolve, reject) => {
    // Schedule the insert within the count event so WebKit keeps the transaction
    // active. Both requests serialize with writes from other tabs.
    const count = store.count();
    count.onerror = () => reject(count.error);
    count.onsuccess = () => {
      if (count.result >= SCRAPBOOK_LIMIT) {
        reject(new ScrapbookFullError());
        return;
      }
      try {
        void result(store.add({ bytes })).then((id) => resolve({ id: Number(id), bytes }), reject);
      } catch (error) {
        reject(error);
      }
    };
  }));
}

export function removeDrawing(id: number) {
  return transact("readwrite", (store) => result(store.delete(id)));
}

function newDrawings(current: SavedDrawing[], incoming: ArrayBuffer[]) {
  const available = current.map(({ bytes }) => new Uint8Array(bytes));
  return incoming.filter((bytes) => {
    const copy = new Uint8Array(bytes);
    const same = available.findIndex((existing) => existing.length === copy.length &&
      existing.every((byte, index) => byte === copy[index]));
    if (same < 0) return true;
    available.splice(same, 1);
    return false;
  });
}

export async function checkDrawingCapacity(incoming: ArrayBuffer[]) {
  const current = await listDrawings();
  if (current.length + newDrawings(current, incoming).length > SCRAPBOOK_LIMIT) throw new ScrapbookFullError();
}

/** Merge by PNG bytes and preserve repeated copies from an archive. Safe to retry after a commit. */
export function mergeDrawings(incoming: ArrayBuffer[]) {
  return transact("readwrite", (store) => new Promise<void>((resolve, reject) => {
    const get = store.getAll();
    get.onerror = () => reject(get.error);
    get.onsuccess = () => {
      const additions = newDrawings(get.result, incoming);
      if (get.result.length + additions.length > SCRAPBOOK_LIMIT) {
        reject(new ScrapbookFullError());
        return;
      }
      try {
        for (const bytes of additions) store.add({ bytes });
        resolve();
      } catch (error) {
        try { store.transaction.abort(); } catch { /* An already-aborted transaction needs no cleanup. */ }
        reject(error);
      }
    };
  }));
}
