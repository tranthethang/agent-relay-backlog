/**
 * The translations in IndexedDB, in this browser only. A failure here never reaches the page: a read
 * gives nothing, and a write is lost.
 */
const DATABASE = "atry-backlog";
const STORE = "translations";

export interface Entry {
  key: string;
  text: string;
  /** The ids of the projects that showed this text. */
  projects: string[];
}

/** Texts that look the same must have the same key. */
export const normalize = (text: string): string => text.replace(/\r\n?/g, "\n").normalize("NFC");

/** The language pair and the SHA-256 hash of the normalized source text. */
export async function keyOf(pair: string, source: string): Promise<string> {
  const bytes = new TextEncoder().encode(normalize(source));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return `${pair}:${[...hash].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

let database: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "key" });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const forget = () => {
        database = undefined;
      };
      // Let another tab, or the browser, delete or upgrade the database.
      db.onversionchange = () => {
        db.close();
        forget();
      };
      db.onclose = forget;
      resolve(db);
    };
  });
  return database;
}

/** Run one transaction. It resolves when the transaction is complete, or with undefined on a failure. */
async function transact<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => T,
): Promise<T | undefined> {
  try {
    const db = await open();
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      transaction.onabort = () => reject(transaction.error);
      const result = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(result);
    });
  } catch {
    return undefined;
  }
}

/** The entries of the keys that are in the cache, by key. */
export async function readEntries(keys: string[]): Promise<Map<string, Entry>> {
  const found = await transact("readonly", (store) => {
    const entries = new Map<string, Entry>();
    for (const key of keys) {
      const request = store.get(key);
      request.onsuccess = () => {
        if (request.result) entries.set(key, request.result as Entry);
      };
    }
    return entries;
  });
  return found ?? new Map();
}

/** Change an entry in one transaction, so that two tabs do not lose a project id. */
async function change(key: string, next: (old: Entry | undefined) => Entry | undefined) {
  await transact("readwrite", (store) => {
    const request = store.get(key);
    request.onsuccess = () => {
      const entry = next(request.result as Entry | undefined);
      if (entry) store.put(entry);
    };
  });
}

const union = (a: string[], b: string[]): string[] => [...new Set([...a, ...b])];

/** Write an entry. It keeps the project ids that are already in the cache. */
export const writeEntry = (entry: Entry): Promise<void> =>
  change(entry.key, (old) => ({ ...entry, projects: union(old?.projects ?? [], entry.projects) }));

/** Add project ids to an entry. Do nothing when the entry is gone. */
export const addProjects = (key: string, projects: string[]): Promise<void> =>
  change(key, (old) => old && { ...old, projects: union(old.projects, projects) });

export async function clearEntries(): Promise<void> {
  await transact("readwrite", (store) => {
    store.clear();
  });
}
