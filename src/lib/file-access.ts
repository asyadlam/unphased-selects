// Chrome/Edge's file and folder pickers (the File System Access API). Other browsers,
// like Safari, use a normal file input instead. Either way the app gets File objects,
// which are kept in memory only (see originals.ts).

type PickerWindow = Window & {
  showOpenFilePicker?: (options?: object) => Promise<FileSystemFileHandle[]>;
  showDirectoryPicker?: (options?: object) => Promise<FileSystemDirectoryHandle>;
};

const w = window as PickerWindow;

/** True when the browser has the Choose photos / Choose folder pickers. */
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
 * Dropped photos and folders, when the browser can read dropped folders (Chrome/Edge).
 * Returns null otherwise, so the caller can use dataTransfer.files instead.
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

/** The person closed the picker without choosing anything. */
export function isPickerCancel(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError';
}
