import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import PhotoPlaceholder from '../components/PhotoPlaceholder';
import { listBatches, type Batch } from '../lib/batches';

function BatchSection({ batch }: { batch: Batch }) {
  // Previews only. Originals stay in their own store until a photo is opened large.
  const urls = useMemo(() => batch.photos.map((p) => (p.preview ? URL.createObjectURL(p.preview) : '')), [batch]);
  useEffect(() => () => urls.forEach((u) => u && URL.revokeObjectURL(u)), [urls]);
  const count = batch.photos.length;
  const date = new Date(batch.createdAt).toLocaleDateString(undefined, { dateStyle: 'medium' });

  return (
    <article className="batch">
      <header className="batch-bar">
        <h2>{batch.name}</h2>
        <p className="muted small">{date} · {count} {count === 1 ? 'photo' : 'photos'}</p>
      </header>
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
