import { useEffect, useRef, useState, type DragEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ACCEPTED_TYPES, isStorageFull, newId, saveBatch } from '../lib/batches';
import { rememberOriginal } from '../lib/originals';
import { makePreview } from '../lib/preview';
import { canLinkFiles, handlesFromDrop, isPickerCancel, pickPhotoFiles, pickPhotoFolder } from '../lib/file-access';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

// file is the original, kept in memory for this session only; preview is what gets saved.
type Item = { id: string; file: File; preview: Blob; url: string };
type Source = { file?: File; handle?: FileSystemFileHandle };

export default function Upload() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [date, setDate] = useState(today());
  const [items, setItems] = useState<Item[]>([]);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [skipped, setSkipped] = useState(0);
  const [failed, setFailed] = useState(0);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState('');

  const runRef = useRef(0); // bumping this cancels an in-progress add
  const folderRef = useRef<FileSystemDirectoryHandle | undefined>(undefined); // folder the photos came from
  const urlsRef = useRef<string[]>([]);

  function clearItems() {
    runRef.current++;
    urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    urlsRef.current = [];
    setItems([]);
    setProgress(null);
    setFailed(0);
  }

  useEffect(() => clearItems, []);

  // Stop the browser from opening a photo that's dropped outside the drop area.
  useEffect(() => {
    const block = (e: globalThis.DragEvent) => e.preventDefault();
    window.addEventListener('dragover', block);
    window.addEventListener('drop', block);
    return () => {
      window.removeEventListener('dragover', block);
      window.removeEventListener('drop', block);
    };
  }, []);

  async function addPhotos(sources: Source[], folder?: FileSystemDirectoryHandle) {
    clearItems();
    folderRef.current = folder;
    setSkipped(0);
    setError('');
    const run = runRef.current;

    // One photo at a time; each appears in the grid as soon as its preview is ready.
    for (let i = 0; i < sources.length; i++) {
      setProgress({ current: i + 1, total: sources.length });
      try {
        const { handle } = sources[i];
        const file = sources[i].file ?? (await handle!.getFile());
        if (!ACCEPTED_TYPES.includes(file.type)) {
          setSkipped((n) => n + 1);
          continue;
        }
        const preview = await makePreview(file);
        if (run !== runRef.current) return;
        const url = URL.createObjectURL(preview);
        urlsRef.current.push(url);
        setItems((prev) => [...prev, { id: newId(), file, preview, url }]);
      } catch {
        if (run !== runRef.current) return;
        setFailed((n) => n + 1);
      }
    }
    if (run === runRef.current) setProgress(null);
  }

  // Fallback for browsers that can't link to files: photos get copied in on save.
  function onInputPick(list: FileList | null) {
    addPhotos(Array.from(list ?? []).map((file) => ({ file })));
  }

  const [dragging, setDragging] = useState(false);

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer.files); // read now; the browser clears it after the event
    const droppedCount = e.dataTransfer.items.length;
    const linked = handlesFromDrop(e.dataTransfer); // also reads dropped folders, where the browser allows it
    if (!linked) {
      addPhotos(files.map((file) => ({ file }))); // otherwise copy, like the file picker fallback
      return;
    }
    linked
      .then(({ folder, folderName, handles }) => {
        if (handles.length === 0) {
          if (files.some((f) => ACCEPTED_TYPES.includes(f.type))) addPhotos(files.map((file) => ({ file })));
          else setError('No JPEG or PNG photos found in what you dropped.');
          return;
        }
        if (folderName && !name.trim()) setName(folderName);
        // Remember the folder only when exactly one folder (and nothing else) was dropped.
        const onlyFolder = folder && droppedCount === 1 ? folder : undefined;
        addPhotos(handles.map((handle) => ({ handle })), onlyFolder);
      })
      .catch((err) => setError(`Couldn't read what you dropped. (${err instanceof Error ? err.message : err})`));
  }

  const dropProps = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop,
  };

  async function onChoosePhotos() {
    try {
      const handles = await pickPhotoFiles();
      addPhotos(handles.map((handle) => ({ handle })));
    } catch (e) {
      if (!isPickerCancel(e)) setError(`Couldn't open your photos. (${e instanceof Error ? e.message : e})`);
    }
  }

  async function onChooseFolder() {
    try {
      const folder = await pickPhotoFolder();
      if (folder.handles.length === 0) {
        setError(`No JPEG or PNG photos found in “${folder.name}”.`);
        return;
      }
      if (!name.trim()) setName(folder.name);
      addPhotos(folder.handles.map((handle) => ({ handle })), folder.dir);
    } catch (e) {
      if (!isPickerCancel(e)) setError(`Couldn't open that folder. (${e instanceof Error ? e.message : e})`);
    }
  }

  async function onSave() {
    setSaving('Saving…');
    setError('');
    try {
      // Only names and previews are saved. Originals stay in memory for this session.
      await saveBatch({
        id: newId(),
        name: name.trim() || `Batch ${date}`,
        createdAt: new Date(`${date}T12:00:00`).toISOString(),
        count: items.length,
        folder: folderRef.current,
        photos: items.map((it) => ({ id: it.id, name: it.file.name, type: it.file.type, preview: it.preview })),
      });
      items.forEach((it) => rememberOriginal(it.id, it.file));
      navigate('/batches');
    } catch (e) {
      // The photos stay on screen, so nothing is lost and Save can be pressed again.
      console.error('Saving batch failed', e);
      setError(
        isStorageFull(e)
          ? "Your computer is out of storage space, so this batch couldn't be saved yet. Your photos are still here. Free up some space, then press Save batch again."
          : `Something went wrong and this batch wasn't saved. Your photos are still here, so you can press Save batch again. (${e instanceof Error ? e.message : e})`,
      );
      setSaving(null);
    }
  }

  const adding = progress !== null;

  return (
    <section>
      <header className="page-head">
        <h1>Upload</h1>
        <p className="muted">Add photos to begin a new batch.</p>
      </header>

      <div className="form-row">
        <label className="field">
          <span className="small muted">Batch name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={`Batch ${date}`} />
        </label>
        <label className="field">
          <span className="small muted">Date</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>

      {items.length === 0 && !adding ? (
        canLinkFiles ? (
          <div className={`dropzone${dragging ? ' dragging' : ''}`} {...dropProps}>
            <p>Drag photos or a folder here</p>
            <p className="muted small">JPEG or PNG. Only small previews are saved; your original files aren't copied.</p>
            <div className="actions inline">
              <button className="button" type="button" onClick={onChoosePhotos}>Choose photos</button>
              <button className="button ghost" type="button" onClick={onChooseFolder}>Choose folder</button>
            </div>
          </div>
        ) : (
          <label className={`dropzone${dragging ? ' dragging' : ''}`} aria-label="Choose photos" {...dropProps}>
            <p>Drag photos here</p>
            <p className="muted small">JPEG or PNG. Only small previews are saved; your original files aren't copied.</p>
            <span className="button">Choose photos</span>
            <input
              type="file"
              accept=".jpg,.jpeg,.png,image/jpeg,image/png"
              multiple
              hidden
              onChange={(e) => {
                onInputPick(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        )
      ) : (
        <>
          <div className="batch-bar">
            <p aria-live="polite">
              {adding
                ? `Adding photos... ${progress.current} of ${progress.total}`
                : `${items.length} ${items.length === 1 ? 'photo' : 'photos'} selected`}
            </p>
            <div className="actions inline">
              <button className="button ghost" type="button" onClick={clearItems} disabled={saving !== null}>
                {adding ? 'Cancel' : 'Clear'}
              </button>
              <button className="button" type="button" onClick={onSave} disabled={saving !== null || adding || items.length === 0}>
                {saving ?? 'Save batch'}
              </button>
            </div>
          </div>
          <div className="thumbs">
            {items.map((it) => (
              <img key={it.id} src={it.url} alt={it.file.name} className="thumb" loading="lazy" decoding="async" />
            ))}
          </div>
        </>
      )}

      <p className="muted small note">
        Photos are sent to OpenAI only to be sorted. When you group a batch on the Review screen, resized copies go to
        OpenAI to find similar shots. Nothing is sent when you upload, and your original files are never sent.
      </p>
      {skipped > 0 && <p className="muted small note">Skipped {skipped} file{skipped === 1 ? ' that wasn’t' : 's that weren’t'} JPEG or PNG.</p>}
      {failed > 0 && <p className="muted small note">Couldn't read {failed} file{failed === 1 ? '' : 's'}.</p>}
      {error && <p className="note">{error}</p>}
    </section>
  );
}
