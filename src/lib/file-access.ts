// Chrome/Edge's file and folder pickers (the File System Access API). Other browsers,
// like Safari, use a normal file input instead. Either way the app gets File objects,
// which are kept in memory only (see originals.ts).

type PermissionHandle = FileSystemHandle & {
  queryPermission?: (d: { mode: 'read' }) => Promise<PermissionState>;
  requestPermission?: (d: { mode: 'read' }) => Promise<PermissionState>;
};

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
export async function pickPhotoFolder(): Promise<{ dir: FileSystemDirectoryHandle; name: string; handles: FileSystemFileHandle[] }> {
  const dir = await w.showDirectoryPicker!({ id: 'photos', mode: 'read' });
  return { dir, name: dir.name, handles: await photosInFolder(dir) };
}

/** Asks for permission to read a remembered folder again (shows Chrome's prompt if needed). */
export async function canReadFolder(dir: FileSystemDirectoryHandle): Promise<boolean> {
  const h = dir as PermissionHandle;
  if (!h.queryPermission || !h.requestPermission) return false;
  if ((await h.queryPermission({ mode: 'read' })) === 'granted') return true;
  return (await h.requestPermission({ mode: 'read' })) === 'granted';
}

export async function photosInFolder(dir: FileSystemDirectoryHandle): Promise<FileSystemFileHandle[]> {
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
): Promise<{ folder?: FileSystemDirectoryHandle; folderName?: string; handles: FileSystemFileHandle[] }> | null {
  const items = Array.from(dt.items).filter((i) => i.kind === 'file') as DropItem[];
  if (items.length === 0 || !items.every((i) => typeof i.getAsFileSystemHandle === 'function')) return null;
  const pending = items.map((i) => i.getAsFileSystemHandle!()); // started synchronously, during the event

  return (async () => {
    const handles: FileSystemFileHandle[] = [];
    let folder: FileSystemDirectoryHandle | undefined;
    for (const h of await Promise.all(pending)) {
      if (!h) continue;
      if (h.kind === 'directory') {
        folder ??= h as FileSystemDirectoryHandle;
        handles.push(...(await photosInFolder(h as FileSystemDirectoryHandle)));
      } else {
        handles.push(h as FileSystemFileHandle); // non-photos are skipped (and counted) when adding
      }
    }
    return { folder, folderName: folder?.name, handles };
  })();
}

/** The person closed the picker without choosing anything. */
export function isPickerCancel(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError';
}
