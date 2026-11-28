// PWA persistence. IndexedDB transactions commit before an action becomes visible.
const DB = "pitchside-pwa",
  STORE = "settings";
let opened: Promise<IDBDatabase> | undefined;
const channel =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("pitchside-storage")
    : null;
const listeners = new Set<(key: string) => void>();
channel?.addEventListener("message", (event) => {
  if (typeof event.data?.key === "string")
    for (const listener of listeners) listener(event.data.key);
});
function database() {
  if (!opened)
    opened = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onerror = () => {
        opened = undefined;
        reject(request.error ?? Error("Local storage is unavailable"));
      };
      request.onblocked = () => {
        opened = undefined;
        reject(
          Error("Close other Pitchside tabs to finish the storage update"),
        );
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          opened = undefined;
        };
        resolve(db);
      };
    });
  return opened;
}
async function read(key: string) {
  const db = await database();
  return new Promise<string | null>((resolve, reject) => {
    const request = db
      .transaction(STORE, "readonly")
      .objectStore(STORE)
      .get(key);
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(request.error);
  });
}
export async function mutateStored<T>(
  key: string,
  change: (previous: T | null) => T,
): Promise<T> {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite"),
      store = tx.objectStore(STORE),
      request = store.get(key);
    let next: T,
      changed = false;
    request.onsuccess = () => {
      try {
        const previous = request.result as string | undefined;
        next = change(previous ? JSON.parse(previous) : null);
        const encoded = JSON.stringify(next);
        changed = encoded !== previous;
        store.put(encoded, key);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    };
    tx.oncomplete = () => {
      if (changed) channel?.postMessage({ key });
      resolve(next!);
    };
    tx.onerror = () =>
      reject(tx.error ?? Error("Could not save on this phone"));
    tx.onabort = () =>
      reject(tx.error ?? Error("Local write was not committed"));
  });
}
export const storage = {
  async getItem(key: string) {
    const value = await read(key);
    if (value !== null) return value;
    let legacy: string | null = null;
    try {
      legacy = localStorage.getItem(key);
    } catch {}
    if (legacy !== null) await storage.setItem(key, legacy);
    return legacy;
  },
  async setItem(key: string, value: string) {
    const db = await database();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    channel?.postMessage({ key });
  },
  async removeItem(key: string) {
    const db = await database();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () =>
        reject(tx.error ?? Error("Local write was not committed"));
    });
    try {
      localStorage.removeItem(key);
    } catch {}
    channel?.postMessage({ key });
  },
};
export function onStoredChange(listener: (key: string) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
