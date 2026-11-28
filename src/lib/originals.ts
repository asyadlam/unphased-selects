// Original photo files, kept in memory for this session only (until the page is closed or reloaded).
// They are never written to browser storage. A File here is just a reference to the photo on
// disk, so holding many of them costs very little memory.
import type { Batch } from './batches';

const originals = new Map<string, File>(); // photo id -> original file

export function rememberOriginal(photoId: string, file: File): void {
  originals.set(photoId, file);
}

/** How many of this batch's originals are available in this session. */
export function loadedCount(batch: Batch): number {
  return batch.photos.filter((p) => originals.has(p.id)).length;
}

export class OriginalNotLoadedError extends Error {
  constructor(public photoName: string) {
    super(`The full-quality version of ${photoName} isn't loaded. Pick this batch's photos again.`);
    this.name = 'OriginalNotLoadedError';
  }
}

/**
 * The full-quality original, for a large single-photo view, analysis or export.
 * Throws OriginalNotLoadedError in a later session: ask the person to pick the batch's photos again.
 */
export function getOriginal(batch: Batch, photoId: string): File {
  const file = originals.get(photoId);
  if (file) return file;
  const photo = batch.photos.find((p) => p.id === photoId);
  throw new OriginalNotLoadedError(photo?.name ?? 'this photo');
}

/**
 * Matches files back to a batch's photos by file name and keeps every match in memory.
 * Photos without a match keep their place in the batch; they are only reported as missing.
 */
export function reloadOriginals(batch: Batch, files: File[]): { loaded: number; missing: string[] } {
  const byName = new Map<string, File[]>();
  for (const f of files) byName.set(f.name, [...(byName.get(f.name) ?? []), f]);
  for (const p of batch.photos) {
    const file = byName.get(p.name)?.shift(); // same name twice in a batch: matched in order
    if (file) originals.set(p.id, file);
  }
  const missing = batch.photos.filter((p) => !originals.has(p.id)).map((p) => p.name);
  return { loaded: batch.photos.length - missing.length, missing };
}

export function isLoaded(photoId: string): boolean {
  return originals.has(photoId);
}
