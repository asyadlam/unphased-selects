import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import PhotoPlaceholder from '../components/PhotoPlaceholder';
import { listBatches, rememberFolder, type Batch } from '../lib/batches';
import { isLoaded, loadedCount, reloadOriginals } from '../lib/originals';
import { canLinkFiles, canReadFolder, isPickerCancel, photosInFolder, pickPhotoFolder } from '../lib/file-access';

function BatchSection({ batch }: { batch: Batch }) {
  // Previews only. Full-quality originals are only used when a photo is needed at full size.
  const urls = useMemo(() => batch.photos.map((p) => (p.preview ? URL.createObjectURL(p.preview) : '')), [batch]);
  useEffect(() => () => urls.forEach((u) => u && URL.revokeObjectURL(u)), [urls]);
  const count = batch.photos.length;
  const [loaded, setLoaded] = useState(() => loadedCount(batch));
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState(false);
  const [skipRemembered, setSkipRemembered] = useState(false); // remembered folder already tried
  const folderInput = useRef<HTMLInputElement>(null);
  const photosInput = useRef<HTMLInputElement>(null);

  function finish(files: File[]) {
    const before = loadedCount(batch);
    const { loaded: now, missing } = reloadOriginals(batch, files);
    setLoaded(now);
    const shown = missing.slice(0, 10).join(', ') + (missing.length > 10 ? ` and ${missing.length - 10} more` : '');
    setSummary(`Loaded ${now} of ${count}.${missing.length ? ` Missing: ${shown}.` : ''}`);
    return now > before;
  }

  async function filesFrom(dir: FileSystemDirectoryHandle): Promise<File[]> {
    const handles = await photosInFolder(dir);
    const files: File[] = [];
    for (const h of handles) files.push(await h.getFile());
    return files;
  }

  async function onReload() {
    setSummary('');
    if (!canLinkFiles) {
      folderInput.current?.click(); // other browsers: pick the folder with the normal file input
      return;
    }
    setBusy(true);
    try {
      // 1. Try the remembered folder first (Chrome may ask for permission).
      if (batch.folder && !skipRemembered) {
        setSkipRemembered(true); // if it doesn't help, the next click goes straight to the picker
        try {
          if (await canReadFolder(batch.folder)) {
            if (finish(await filesFrom(batch.folder))) return;
          }
        } catch (e) {
          console.info('Remembered folder could not be used', e); // moved, renamed or deleted
        }
      }
      // 2. Otherwise ask for the folder, and remember it for next time.
      let picked;
      try {
        picked = await pickPhotoFolder();
      } catch (e) {
        if (isPickerCancel(e)) return;
        // Chrome only opens a picker straight after a click; the permission prompt can use that up.
        setSummary('Press Reload batch photos once more to choose the folder.');
        return;
      }
      finish(await filesFrom(picked.dir));
      batch.folder = picked.dir;
      setSkipRemembered(false);
      await rememberFolder(batch.id, picked.dir).catch((e) => console.error('Could not remember folder', e));
    } catch (e) {
      setSummary(`Couldn't read those photos. (${e instanceof Error ? e.message : e})`);
    } finally {
      setBusy(false);
    }
  }

  const fileInputProps = (folder: boolean) => ({
    type: 'file',
    accept: '.jpg,.jpeg,.png,image/jpeg,image/png',
    multiple: true,
    hidden: true,
    ...(folder ? { webkitdirectory: '' } : {}),
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      finish(Array.from(e.target.files ?? []));
      e.target.value = '';
    },
  });

  const date = new Date(batch.createdAt).toLocaleDateString(undefined, { dateStyle: 'medium' });
  const someMissing = loaded > 0 && loaded < count; // after a reload, mark the photos that weren't found

  return (
    <article className="batch">
      <header className="batch-bar">
        <h2>{batch.name}</h2>
        <p className="muted small">{date} · {count} {count === 1 ? 'photo' : 'photos'}</p>
      </header>
      {loaded < count && (
        <div className="reload">
          <p className="muted small">
            The full-quality photos for this batch aren't loaded right now. You'll need them to view photos at full size
            or export them.
          </p>
          <button className="button ghost small-button" type="button" onClick={onReload} disabled={busy}>
            {busy ? 'Loading…' : 'Reload batch photos'}
          </button>
          <button className="link-button small" type="button" onClick={() => photosInput.current?.click()} disabled={busy}>
            or choose the photos themselves
          </button>
          <input ref={folderInput} {...(fileInputProps(true) as object)} />
          <input ref={photosInput} {...(fileInputProps(false) as object)} />
        </div>
      )}
      {summary && <p className="muted small note" aria-live="polite">{summary}</p>}
      <div className="thumbs">
        {urls.map((src, i) => {
          const photo = batch.photos[i];
          const notLoaded = someMissing && !isLoaded(photo.id);
          const label = notLoaded ? `${photo.name} (not loaded)` : photo.name;
          return (
            <div key={photo.id} className={`thumb-wrap${notLoaded ? ' not-loaded' : ''}`}>
              {src ? (
                <img src={src} alt={label} className="thumb" loading="lazy" decoding="async" />
              ) : (
                <div className="thumb" aria-label={`${label} (no preview)`} />
              )}
              {notLoaded && <span className="thumb-badge">Not loaded</span>}
            </div>
          );
        })}
      </div>
    </article>
  );
}

export default function Batches() {
  const [batches, setBatches] = useState<Batch[] | null>(null);

  useEffect(() => {
    listBatches().then(setBatches).catch(() => setBatches([]));
  }, []);

  return (
    <section>
      <header className="page-head">
        <h1 className="brand">Unphased Selects</h1>
        <p className="muted">Your batches</p>
      </header>

      {batches && batches.length > 0 ? (
        <>
          {batches.map((b) => <BatchSection key={b.id} batch={b} />)}
          <div className="empty">
            <Link to="/upload" className="button">New batch</Link>
          </div>
        </>
      ) : (
        <>
          <div className="grid">
            {[0, 1, 2].map((i) => (
              <div key={i} className="card">
                <PhotoPlaceholder />
                <div className="card-meta">
                  <span className="skeleton-line" />
                  <span className="skeleton-line short" />
                </div>
              </div>
            ))}
          </div>
          {batches && (
            <div className="empty">
              <p>No batches yet.</p>
              <Link to="/upload" className="button">Start a batch</Link>
            </div>
          )}
        </>
      )}
    </section>
  );
}
