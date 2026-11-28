import type { Item, Movie, Series, StoredFile } from './types';

export const TRASH_DAYS = 15;
export const TRASH_MS = TRASH_DAYS * 24 * 60 * 60 * 1000;

// "items" = movie / series records (small). "files" = a link (file handle) or a video blob, keyed by file id.
let dbPromise: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  return (dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('movieVault', 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore('items', { keyPath: 'id' });
      d.createObjectStore('files');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

async function tx<T>(
  store: 'items' | 'files',
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest | void,
): Promise<T> {
  const d = await db();
  return new Promise<T>((resolve, reject) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    let out: T;
    if (req) req.onsuccess = () => (out = req.result as T);
    t.oncomplete = () => resolve(out);
    t.onerror = t.onabort = () => reject(t.error);
  });
}

const rawGetAllItems = () => tx<Item[]>('items', 'readonly', (s) => s.getAll());
export const getItem = (id: string) => tx<Item | undefined>('items', 'readonly', (s) => s.get(id));
export const putItem = (it: Item) => tx<void>('items', 'readwrite', (s) => s.put(it));
export const deleteItem = (id: string) => tx<void>('items', 'readwrite', (s) => s.delete(id));
export const putFile = (id: string, f: StoredFile) => tx<void>('files', 'readwrite', (s) => s.put(f, id));
export const getStoredFile = (id: string) => tx<StoredFile | undefined>('files', 'readonly', (s) => s.get(id));
export const deleteFile = (id: string) => tx<void>('files', 'readwrite', (s) => s.delete(id));

function clearItemProgress(it: Item) {
  try {
    if (it.type === 'movie') {
      localStorage.removeItem('pos:' + it.file.id);
    } else {
      for (const e of it.episodes) localStorage.removeItem('pos:' + e.id);
      localStorage.removeItem('last:' + it.id);
    }
  } catch { /* ignore */ }
}

/** Permanently deletes an item, its stored files, and its watch progress. */
export async function permanentlyDeleteItem(it: Item) {
  if (it.type === 'movie') {
    await deleteFile(it.file.id);
  } else {
    for (const e of it.episodes) await deleteFile(e.id);
  }
  await deleteItem(it.id);
  clearItemProgress(it);
}

/** Purges items that have been in Trash for 15+ days and returns remaining records. */
async function syncTrash(): Promise<Item[]> {
  const all = await rawGetAllItems();
  const now = Date.now();
  const keep: Item[] = [];
  for (const it of all) {
    if (it.deletedAt !== undefined && now - it.deletedAt >= TRASH_MS) {
      await permanentlyDeleteItem(it).catch(() => {});
    } else {
      keep.push(it);
    }
  }
  return keep;
}

export async function getAllItems() {
  return (await syncTrash()).filter((i) => i.deletedAt === undefined);
}

export async function getMovies() {
  return (await getAllItems())
    .filter((i): i is Movie => i.type === 'movie')
    .sort((a, b) => b.created - a.created);
}

export async function getSeriesList() {
  return (await getAllItems())
    .filter((i): i is Series => i.type === 'series')
    .sort((a, b) => b.created - a.created);
}

export async function getTrashItems() {
  return (await syncTrash())
    .filter((i) => i.deletedAt !== undefined)
    .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0));
}

export async function getTrashCount() {
  return (await getTrashItems()).length;
}

export async function moveToTrash(it: Item) {
  await putItem({ ...it, deletedAt: Date.now() });
}

export async function restoreFromTrash(it: Item) {
  const { deletedAt: _, ...rest } = it;
  await putItem(rest as Item);
}

export async function emptyTrash() {
  const items = await getTrashItems();
  for (const it of items) await permanentlyDeleteItem(it);
}
