// Local-only storage for batches, using the browser's IndexedDB.
// Photos stay on this device; nothing is sent over the network.
import { makePreview } from './preview';
import { readLinkedFile } from './file-access';
//
// Two stores:
//  - "batches": batch records with small JPEG previews (used by grids and strips)
//  - "originals": for each photo, either a link to the file on disk (Chrome/Edge)
//    or an exact copy of it (other browsers). Read only via getOriginal().

export type Photo = {
  id: string;
  name: string;
  type: string;
  preview?: Blob; // missing only if an older photo couldn't be converted
};

export type Batch = {
  id: string;
  name: string;
  createdAt: string; // ISO date string
  photos: Photo[];
};

export type Original = {
  id: string; // same id as the Photo
  name: string;
  type: string;
  handle?: FileSystemFileHandle; // link to the file where it is on disk; nothing copied
  blob?: Blob; // exact copy, used when the browser can't link to files
};

const DB_NAME = 'unphased-selects';
const BATCHES = 'batches';
const ORIGINALS = 'originals';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(BATCHES)) db.createObjectStore(BATCHES, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(ORIGINALS)) db.createObjectStore(ORIGINALS, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

type LegacyPhoto = Photo & { blob?: Blob };

/**
 * Batches saved by the first version kept originals inside the batch record and had no previews.
 * Move each original to the originals store and make its preview, one photo at a time.
 * Runs outside the upgrade step, because browsers can't copy stored files during an upgrade.
 */
async function migrateLegacyBatches(db: IDBDatabase): Promise<void> {
  const all = await getAll<Omit<Batch, 'photos'> & { photos: LegacyPhoto[] }>(db, BATCHES);
  for (const batch of all) {
    if (!batch.photos.some((p) => p.blob)) continue;
    const photos: Photo[] = [];
    for (const p of batch.photos) {
      const { blob, ...rest } = p;
      if (!blob) {
        photos.push(rest);
        continue;
      }
      try {
        const copy = new Blob([await blob.arrayBuffer()], { type: p.type });
        await put(db, ORIGINALS, { id: p.id, name: p.name, type: p.type, blob: copy });
        photos.push({ ...rest, preview: await makePreview(copy) });
      } catch (e) {
        console.error('Could not move photo', p.name, e);
        photos.push(p); // keep it as it was so nothing is lost
      }
    }
    await put(db, BATCHES, { ...batch, photos });
  }
}

function getAll<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const req = db.transaction(storeName, 'readonly').objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Saves originals one at a time, then the batch record.
 * Linked originals store only the link. Copied originals store an exact byte copy,
 * which avoids browsers refusing to store a file that still points at the disk.
 */
export async function saveBatch(
  batch: Batch,
  originals: Original[],
  onProgress?: (saved: number, total: number) => void,
): Promise<void> {
  const linked = originals.filter((o) => o.handle).length;
  console.info(`Saving batch: ${linked} linked, ${originals.length - linked} copied`);
  const db = await openDb();
  const written: string[] = [];
  try {
    for (let i = 0; i < originals.length; i++) {
      const o = originals[i];
      const record: Original = o.handle
        ? { id: o.id, name: o.name, type: o.type, handle: o.handle }
        : { ...o, blob: new Blob([await o.blob!.arrayBuffer()], { type: o.type }) };
      await put(db, ORIGINALS, record);
      written.push(o.id);
      onProgress?.(i + 1, originals.length);
    }
    await put(db, BATCHES, batch);
  } catch (e) {
    // Don't leave half a batch behind taking up space.
    await removeOriginals(db, written).catch(() => {});
    throw e;
  } finally {
    db.close();
  }
}

function removeOriginals(db: IDBDatabase, ids: string[]): Promise<void> {
  if (ids.length === 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ORIGINALS, 'readwrite');
    const store = tx.objectStore(ORIGINALS);
    ids.forEach((id) => store.delete(id));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Deletes originals that no batch refers to (left over from failed saves). */
async function removeOrphanOriginals(db: IDBDatabase, batches: Batch[]): Promise<void> {
  const used = new Set(batches.flatMap((b) => b.photos.map((p) => p.id)));
  const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
    const req = db.transaction(ORIGINALS, 'readonly').objectStore(ORIGINALS).getAllKeys();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  await removeOriginals(db, keys.map(String).filter((id) => !used.has(id)));
}

/** Readable summary of how much browser storage this site uses, e.g. "1.2 GB of 1.5 GB". */
export async function storageSummary(): Promise<string | null> {
  if (!navigator.storage?.estimate) return null;
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  const gb = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`);
  return `${gb(usage)} of ${gb(quota)}`;
}

function put(db: IDBDatabase, storeName: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Save was interrupted'));
  });
}

/** Batch records with previews only. Originals are not loaded. */
export async function listBatches(): Promise<Batch[]> {
  const db = await openDb();
  try {
    await migrateLegacyBatches(db);
    const batches = await getAll<Batch>(db, BATCHES);
    await removeOrphanOriginals(db, batches).catch((e) => console.error('Cleanup failed', e));
    return batches.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } finally {
    db.close();
  }
}

/**
 * The untouched original file. Use only for a large single-photo view, analysis or export.
 * For linked photos, Chrome may ask for permission again, so call this from a click.
 */
export async function getOriginal(photoId: string): Promise<Blob | undefined> {
  const db = await openDb();
  const original = await new Promise<Original | undefined>((resolve, reject) => {
    const req = db.transaction(ORIGINALS, 'readonly').objectStore(ORIGINALS).get(photoId);
    req.onsuccess = () => resolve(req.result as Original | undefined);
    req.onerror = () => reject(req.error);
  });
  db.close();
  if (!original) return undefined;
  return original.handle ? readLinkedFile(original.handle) : original.blob;
}

export const ACCEPTED_TYPES = ['image/jpeg', 'image/png'];

export function newId(): string {
  return crypto.randomUUID();
}
