// Saved batches, in the browser's IndexedDB. Nothing is sent over the network.
//
// What is saved: the batch (name, date, photo count, and in Chrome/Edge a link to its folder),
// and for each photo its file name,
// a small JPEG preview (max 600px) and its sorting results, plus the batch's stacks. Original files are never saved;
// they are kept in memory for the current session only (see originals.ts).
import { makePreview } from './preview';

export type Decision = 'keep' | 'pass';

/** Clear failures OpenAI can flag on a photo. */
export type Flag = 'blank' | 'blurry' | 'eyes_closed' | 'too_dark' | 'too_bright';
export const FLAG_LABELS: Record<Flag, string> = {
  blank: 'Blank frame',
  blurry: 'Blurry',
  eyes_closed: 'Eyes closed',
  too_dark: 'Too dark',
  too_bright: 'Too bright',
};

/** The chosen frame of a stack, with a one-line reason. Only an unflagged photo can be a pick. */
export type Pick = { photoId: string; reason: string };
/** What a stack gets: a pick, 'no_clean' when every frame is flagged, or null when OpenAI didn't answer. */
export type StackPick = Pick | 'no_clean' | null;

export type Photo = {
  id: string;
  name: string; // file name, used to match the original again in a later session
  type: string;
  preview?: Blob; // missing only if an older photo couldn't be converted
  decision?: Decision; // sorting result, set during Review
  size?: number; // original file size in bytes (used to put the biggest photo first in a stack)
  takenAt?: string; // when the camera took it, from the photo's EXIF data, if it has one
  flags?: Flag[]; // clear failures found by OpenAI
  notFailure?: boolean; // you moved it out of the "probably not" pile (its flags stay visible)
};

export type Batch = {
  id: string;
  name: string;
  createdAt: string; // ISO date string
  count: number;
  photos: Photo[];
  folder?: FileSystemDirectoryHandle; // Chrome/Edge: the folder the photos came from (a link, not the photos)
  stacks?: string[][]; // photo ids grouped into stacks by OpenAI, biggest photo first in each
  picks?: StackPick[]; // one per stack, same order as stacks
};

/** Photos in the "probably not" pile: flagged, and not moved out by you. Blank frames always are. Nothing is deleted. */
export function isProbablyNot(p: Photo): boolean {
  if (p.flags?.includes('blank')) return true;
  return (p.flags?.length ?? 0) > 0 && !p.notFailure;
}

/** Any flag at all, whatever you chose for the pile. A flagged photo is never a pick. */
export function isFlagged(p: Photo): boolean {
  return (p.flags?.length ?? 0) > 0;
}

const DB_NAME = 'unphased-selects';
const BATCHES = 'batches';
const OLD_ORIGINALS = 'originals'; // used by earlier versions; removed

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 3);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(BATCHES)) db.createObjectStore(BATCHES, { keyPath: 'id' });
      // Earlier versions kept original files (or links to them) here. Originals are no longer stored.
      if (db.objectStoreNames.contains(OLD_ORIGINALS)) db.deleteObjectStore(OLD_ORIGINALS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

type StoredPhoto = Photo & { blob?: Blob };
type StoredBatch = Omit<Batch, 'photos' | 'count'> & { count?: number; photos: StoredPhoto[] };

/**
 * The first version stored original files inside batch records. Make each one's preview,
 * then drop the original, one photo at a time. Also fills in the photo count if missing.
 */
async function tidyOldBatches(db: IDBDatabase): Promise<void> {
  const all = await getAll<StoredBatch>(db, BATCHES);
  for (const batch of all) {
    const hasOriginals = batch.photos.some((p) => p.blob);
    if (!hasOriginals && batch.count !== undefined) continue;
    const photos: Photo[] = [];
    for (const p of batch.photos) {
      const { blob, ...rest } = p;
      if (blob && !rest.preview) {
        try {
          rest.preview = await makePreview(blob);
        } catch (e) {
          console.error('Could not make a preview for', p.name, e);
        }
      }
      photos.push(rest);
    }
    await put(db, BATCHES, { ...batch, count: photos.length, photos });
  }
}

function getAll<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const req = db.transaction(storeName, 'readonly').objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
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

/** Saves the whole batch in one step: either all of it is saved, or nothing is. */
export async function saveBatch(batch: Batch): Promise<void> {
  const db = await openDb();
  try {
    await put(db, BATCHES, batch);
  } finally {
    db.close();
  }
}

/** Remembers the folder a batch's photos are in, so they can be reloaded from it next time. */
export async function rememberFolder(batchId: string, folder: FileSystemDirectoryHandle): Promise<void> {
  const db = await openDb();
  try {
    const all = await getAll<Batch>(db, BATCHES);
    const batch = all.find((b) => b.id === batchId);
    if (batch) await put(db, BATCHES, { ...batch, folder });
  } finally {
    db.close();
  }
}

/** Saved batches, newest first (previews only). */
export async function listBatches(): Promise<Batch[]> {
  const db = await openDb();
  try {
    await tidyOldBatches(db).catch((e) => console.error('Tidying old batches failed', e));
    const batches = await getAll<Batch>(db, BATCHES);
    return batches.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } finally {
    db.close();
  }
}

/** True when saving failed because the computer or browser is out of storage space. */
export function isStorageFull(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'QuotaExceededError';
}

export const ACCEPTED_TYPES = ['image/jpeg', 'image/png'];

export function newId(): string {
  return crypto.randomUUID();
}
