import type { LibraryBackend, LibraryStore, LibraryStores, LibraryTransaction } from "../../../client/src/library";

export class MemoryBackend implements LibraryBackend {
  readonly opfs = new Map<string, Blob>();
  useOpfs = false;
  failOpfsWrite = false;
  failOpfsDelete = false;
  storageUnavailable = false;
  quotaOnStore?: LibraryStore;
  damageSaveWrite = false;

  private readonly stores = new Map<LibraryStore, Map<string, unknown>>();
  private queue = Promise.resolve();

  store<S extends LibraryStore>(name: S): Map<string, LibraryStores[S]> {
    let store = this.stores.get(name);
    if (!store) this.stores.set(name, store = new Map());
    return store as Map<string, LibraryStores[S]>;
  }

  transaction<T>(names: readonly LibraryStore[], mode: "readonly" | "readwrite", run: (tx: LibraryTransaction) => Promise<T>) {
    const pending = this.queue.then(async () => {
      if (this.storageUnavailable) throw new DOMException("Private details", "SecurityError");
      const working = new Map(names.map((name) => [name, new Map(this.store(name))]));
      function getStore<S extends LibraryStore>(name: S): Map<string, LibraryStores[S]> {
        const store = working.get(name);
        if (!store) throw new Error("Store outside the transaction scope");
        return store as Map<string, LibraryStores[S]>;
      }
      const checkWrite = (name: LibraryStore) => {
        if (mode !== "readwrite") throw new Error("Write in a readonly transaction");
        if (this.quotaOnStore === name) throw new DOMException("Private details", "QuotaExceededError");
      };
      const result = await run({
        async get(name, key) { return structuredClone(getStore(name).get(key)); },
        async all(name) { return structuredClone([...getStore(name).values()]); },
        async forGame(name, gameId) {
          return structuredClone([...getStore(name).values()].filter((record) => record.gameId === gameId));
        },
        put: async (name, key, value) => {
          checkWrite(name);
          const copy = structuredClone(value);
          if (name === "saves" && this.damageSaveWrite) (copy as LibraryStores["saves"]).data[0] ^= 0xff;
          getStore(name).set(key, copy);
        },
        async delete(name, key) {
          checkWrite(name);
          getStore(name).delete(key);
        },
      });
      if (mode === "readwrite") {
        for (const [name, store] of working) this.stores.set(name, store);
      }
      return result;
    });
    this.queue = pending.then(() => {}, () => {});
    return pending;
  }

  async writeOpfs(key: string, blob: Blob): Promise<boolean> {
    if (this.failOpfsWrite) throw new DOMException("Private details", "QuotaExceededError");
    if (this.useOpfs) this.opfs.set(key, blob);
    return this.useOpfs;
  }

  async readOpfs(key: string) { return this.opfs.get(key) ?? null; }

  async deleteOpfs(key: string) {
    if (this.failOpfsDelete) throw new DOMException("Private details", "NotAllowedError");
    this.opfs.delete(key);
  }

  async usage() { return { usedBytes: 12, quotaBytes: 34, persisted: false, canRequestPersistence: true }; }
  async requestPersistence() { return true; }
}
