// Groups a batch's photos into stacks with OpenAI, through the app's own server function (/api/group).
// Needs the batch's full-quality photos in memory. Sends resized copies (about 1024px), never the originals.
import type { Batch, Photo } from './batches';
import { getOriginal } from './originals';
import { makePreview } from './preview';
import { readTakenAt } from './exif';

const SEND_SIDE = 1024; // longest side of the copies sent to OpenAI
const MAX_PHOTOS_PER_REQUEST = 20; // including carried photos (see below)
const CARRY = 3;
const MAX_REQUEST_CHARS = 3_000_000; // keeps each request well under the server's 4.5 MB limit

type Chunk = { photo: Photo; image: string }[];

export async function groupBatch(batch: Batch, onStatus: (text: string) => void): Promise<Batch> {
  const total = batch.photos.length;

  // 1. Size and time taken for each photo (only the start of each file is read).
  const photos: Photo[] = [];
  for (let i = 0; i < total; i++) {
    onStatus(`Reading photos… ${i + 1} of ${total}`);
    const p = batch.photos[i];
    const file = getOriginal(batch, p.id);
    photos.push({ ...p, size: file.size, takenAt: p.takenAt ?? (await readTakenAt(file).catch(() => undefined)) });
  }

  // 2. Send in time order, so shots of the same moment usually travel in the same request.
  const ordered = [...photos].sort(
    (a, b) => (a.takenAt ?? '').localeCompare(b.takenAt ?? '') || a.name.localeCompare(b.name, undefined, { numeric: true }),
  );

  // A scene can fall across two requests. So each request starts with up to CARRY photos of the
  // previous request's last stack, and anything the model puts with them joins that same stack.
  const stacks: string[][] = [];
  const stackOf = new Map<string, number>(); // photo id -> index in stacks
  let sorted = 0;
  let carried: Chunk = [];
  let chunk: Chunk = [];
  let chars = 0;
  const send = async () => {
    const carriedIds = new Set(carried.map((c) => c.photo.id));
    for (const ids of await sendChunk([...carried, ...chunk])) {
      const joinTo = ids.find((id) => carriedIds.has(id));
      const fresh = ids.filter((id) => !carriedIds.has(id));
      const k = joinTo !== undefined ? stackOf.get(joinTo)! : stacks.push([]) - 1;
      for (const id of fresh) {
        stacks[k].push(id);
        stackOf.set(id, k);
      }
    }
    // Carry the latest photos of the stack holding the last photo sent.
    const last = chunk[chunk.length - 1].photo.id;
    const tail = new Set(stacks[stackOf.get(last)!].slice(-CARRY));
    carried = chunk.filter((c) => tail.has(c.photo.id));
    sorted += chunk.length;
    chunk = [];
    chars = carried.reduce((n, c) => n + c.image.length, 0);
  };
  for (const p of ordered) {
    onStatus(`Grouping with OpenAI… ${sorted} of ${total} photos sorted`);
    const copy = await makePreview(getOriginal(batch, p.id), SEND_SIDE, 0.75);
    const image = await toDataUrl(copy);
    const full = carried.length + chunk.length >= MAX_PHOTOS_PER_REQUEST;
    if (chunk.length > 0 && (full || chars + image.length > MAX_REQUEST_CHARS)) {
      onStatus(`Grouping with OpenAI… ${sorted} of ${total} photos sorted`);
      await send();
    }
    chunk.push({ photo: p, image });
    chars += image.length;
  }
  if (chunk.length) await send();

  // 3. Biggest photo (largest file) first in each stack.
  const sizeOf = new Map(photos.map((p) => [p.id, p.size ?? 0]));
  const biggestFirst = stacks.map((s) => [...s].sort((a, b) => (sizeOf.get(b) ?? 0) - (sizeOf.get(a) ?? 0)));
  return { ...batch, photos, stacks: biggestFirst };
}

async function sendChunk(chunk: Chunk): Promise<string[][]> {
  let res: Response;
  try {
    res = await fetch('/api/group', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ photos: chunk.map((c) => ({ name: c.photo.name, takenAt: c.photo.takenAt, image: c.image })) }),
    });
  } catch {
    throw new Error("Couldn't reach the server. Check your internet connection and try again.");
  }
  const data = (await res.json().catch(() => ({}))) as { stacks?: unknown; error?: string };
  if (!res.ok || !Array.isArray(data.stacks)) throw new Error(errorMessage(res.status, data.error));

  // Positions back to photo ids. Every photo ends up in exactly one stack.
  const used = new Set<number>();
  const out: string[][] = [];
  for (const s of data.stacks) {
    const ids: string[] = [];
    for (const i of Array.isArray(s) ? s : []) {
      if (Number.isInteger(i) && i >= 0 && i < chunk.length && !used.has(i)) {
        used.add(i);
        ids.push(chunk[i].photo.id);
      }
    }
    if (ids.length) out.push(ids);
  }
  chunk.forEach((c, i) => {
    if (!used.has(i)) out.push([c.photo.id]);
  });
  return out;
}

function errorMessage(status: number, code?: string): string {
  if (code === 'not_configured') return "Grouping isn't set up on the server yet: the OPENAI_API_KEY setting is missing.";
  if (code === 'provider_busy') return 'OpenAI is busy right now. Please try again in a minute.';
  if (status === 404) return "Grouping needs the app's server function, which isn't running here. Use the deployed app.";
  return `Grouping didn't work this time. Please try again. (${code ?? `status ${status}`})`;
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
