import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import PhotoPlaceholder from '../components/PhotoPlaceholder';
import { listBatches, type Batch } from '../lib/batches';
import { loadedCount, reloadOriginals } from '../lib/originals';

function BatchSection({ batch }: { batch: Batch }) {
  // Previews only. Full-quality originals are only used when a photo is needed at full size.
  const urls = useMemo(() => batch.photos.map((p) => (p.preview ? URL.createObjectURL(p.preview) : '')), [batch]);
  useEffect(() => () => urls.forEach((u) => u && URL.revokeObjectURL(u)), [urls]);
  const count = batch.photos.length;
  const [loaded, setLoaded] = useState(() => loadedCount(batch));
  const [reloadNote, setReloadNote] = useState('');

  function onPickAgain(list: FileList | null) {
    const { matched, missing } = reloadOriginals(batch, Array.from(list ?? []));
    setLoaded(loadedCount(batch));
    const shown = missing.slice(0, 5).join(', ') + (missing.length > 5 ? ` and ${missing.length - 5} more` : '');
    setReloadNote(
      missing.length === 0
        ? `All ${count === 1 ? 'photos' : `${count} photos`} matched.`
        : `Matched ${matched} of ${count}. Not found: ${shown}.`,
    );
  }

  const date = new Date(batch.createdAt).toLocaleDateString(undefined, { dateStyle: 'medium' });

  return (
    <article className="batch">
      <header className="batch-bar">
        <h2>{batch.name}</h2>
        <p className="muted small">{date} · {count} {count === 1 ? 'photo' : 'photos'}</p>
      </header>
      {loaded < count && (
        <div className="reload">
          <p className="muted small">
            The full-quality photos for this batch aren't loaded right now. To view them at full size or export
            them, pick this batch's photos again and they'll be matched by file name.
          </p>
          <label className="button ghost small-button">
            Pick photos again
            <input
              type="file"
              accept=".jpg,.jpeg,.png,image/jpeg,image/png"
              multiple
              hidden
              onChange={(e) => {
                onPickAgain(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      )}
      {reloadNote && <p className="muted small note">{reloadNote}</p>}
      <div className="thumbs">
        {urls.map((src, i) =>
          src ? (
            <img key={batch.photos[i].id} src={src} alt={batch.photos[i].name} className="thumb" loading="lazy" decoding="async" />
          ) : (
            <div key={batch.photos[i].id} className="thumb" aria-label={`${batch.photos[i].name} (no preview)`} />
          ),
        )}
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
