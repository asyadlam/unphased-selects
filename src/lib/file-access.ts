// Chrome/Edge on a computer can give the app a link to a photo on disk instead of a copy
// (the File System Access API). Other browsers, like Safari, fall back to copying.

type PickerWindow = Window & {
  showOpenFilePicker?: (options?: object) => Promise<FileSystemFileHandle[]>;
  showDirectoryPicker?: (options?: object) => Promise<FileSystemDirectoryHandle>;
};

type PermissionHandle = FileSystemFileHandle & {
  queryPermission?: (d: { mode: 'read' }) => Promise<PermissionState>;
  requestPermission?: (d: { mode: 'read' }) => Promise<PermissionState>;
};

const w = window as PickerWindow;

/** True when originals can stay where they are on disk. */
export const canLinkFiles = typeof w.showOpenFilePicker === 'function' && typeof w.showDirectoryPicker === 'function';

const PHOTO_EXT = /\.(jpe?g|png)$/i;

export function pickPhotoFiles(): Promise<FileSystemFileHandle[]> {
  return w.showOpenFilePicker!({
    id: 'photos',
    multiple: true,
    excludeAcceptAllOption: true,
    types: [{ description: 'Photos', accept: { 'image/jpeg': ['.jpg', '.jpeg'], 'image/png': ['.png'] } }],
  });
}

/** JPEG and PNG files directly inside the chosen folder (not subfolders), sorted by name. */
export async function pickPhotoFolder(): Promise<{ name: string; handles: FileSystemFileHandle[] }> {
  const dir = await w.showDirectoryPicker!({ id: 'photos', mode: 'read' });
  return { name: dir.name, handles: await photosInFolder(dir) };
}

async function photosInFolder(dir: FileSystemDirectoryHandle): Promise<FileSystemFileHandle[]> {
  const handles: FileSystemFileHandle[] = [];
  const entries = (dir as unknown as { values(): AsyncIterable<FileSystemHandle> }).values();
  for await (const entry of entries) {
    if (entry.kind === 'file' && PHOTO_EXT.test(entry.name)) handles.push(entry as FileSystemFileHandle);
  }
  handles.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return handles;
}

type DropItem = DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> };

/**
 * Links to dropped photos and folders, when the browser supports it (Chrome/Edge).
 * Returns null otherwise, so the caller can fall back to copying dataTransfer.files.
 * Must be called inside the drop event: the browser forgets dropped items right after.
 */
export function handlesFromDrop(
  dt: DataTransfer,
): Promise<{ folderName?: string; handles: FileSystemFileHandle[] }> | null {
  const items = Array.from(dt.items).filter((i) => i.kind === 'file') as DropItem[];
  if (items.length === 0 || !items.every((i) => typeof i.getAsFileSystemHandle === 'function')) return null;
  const pending = items.map((i) => i.getAsFileSystemHandle!()); // started synchronously, during the event

  return (async () => {
    const handles: FileSystemFileHandle[] = [];
    let folderName: string | undefined;
    for (const h of await Promise.all(pending)) {
      if (!h) continue;
      if (h.kind === 'directory') {
        folderName ??= h.name;
        handles.push(...(await photosInFolder(h as FileSystemDirectoryHandle)));
      } else {
        handles.push(h as FileSystemFileHandle); // non-photos are skipped (and counted) when adding
      }
    }
    return { folderName, handles };
  })();
}

/** Reads a linked file, asking Chrome for permission again if needed (e.g. after a restart). */
export async function readLinkedFile(handle: FileSystemFileHandle): Promise<File> {
  const h = handle as PermissionHandle;
  if (h.queryPermission && (await h.queryPermission({ mode: 'read' })) !== 'granted') {
    const answer = h.requestPermission ? await h.requestPermission({ mode: 'read' }) : 'denied';
    if (answer !== 'granted') throw new Error(`No permission to read ${handle.name}`);
  }
  return handle.getFile();
}

/** The person closed the picker without choosing anything. */
export function isPickerCancel(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError';
}
