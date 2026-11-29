import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { isStorageFull, listBatches, saveBatch, type Batch } from '../lib/batches';
import { loadedCount } from '../lib/originals';
import { groupBatch } from '../lib/grouping';

export default function Review() {
  const [batches, setBatches] = useState<Batch[] | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [unsaved, setUnsaved] = useState(false); // stacks are shown but couldn't be saved yet

  useEffect(() => {
    listBatches()
      .then((all) => {
        setBatches(all);
        setSelectedId(all[0]?.id ?? '');
      })
      .catch(() => setBatches([]));
  }, []);

  const batch = batches?.find((b) => b.id === selectedId);

  // Previews only, never the originals.
  const urls = useMemo(() => {
    const map = new Map<string, string>();
    batch?.photos.forEach((p) => p.preview && map.set(p.id, URL.createObjectURL(p.preview)));
    return map;
  }, [batch]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);

  function replaceBatch(next: Batch) {
    setBatches((all) => all?.map((b) => (b.id === next.id ? next : b)) ?? null);
  }

  async function save(next: Batch) {
    try {
      await saveBatch(next);
      setUnsaved(false);
    } catch (e) {
      setUnsaved(true);
      setError(
        isStorageFull(e)
          ? "The stacks are below, but your computer is out of storage space, so they couldn't be saved yet. Free up some space, then press Save stacks."
          : `The stacks are below, but they couldn't be saved yet. Press Save stacks to try again. (${e instanceof Error ? e.message : e})`,
      );
    }
  }

  async function onGroup() {
    if (!batch) return;
    setBusy(true);
    setError('');
    try {
      const grouped = await groupBatch(batch, setStatus);
      replaceBatch(grouped);
      await save(grouped);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setStatus('');
    }
  }

  if (batches === null) return <section />;

  if (batches.length === 0 || !batch) {
    return (
      <section>
        <header className="page-head">
          <h1>Review</h1>
          <p className="muted">Stacks of similar photos.</p>
        </header>
        <div className="empty">
          <p>No batches yet.</p>
          <Link to="/upload" className="button">Start a batch</Link>
        </div>
      </section>
    );
  }

  const allLoaded = loadedCount(batch) === batch.photos.length;
  const byId = new Map(batch.photos.map((p) => [p.id, p]));
  const stacks = (batch.stacks ?? []).map((s) => s.filter((id) => byId.has(id))).filter((s) => s.length > 0);

  return (
    <section>
      <header className="page-head">
        <h1>Review</h1>
        <p className="muted">Stacks of similar photos, biggest photo first.</p>
      </header>

      {batches.length > 1 && (
        <label className="field batch-picker">
          <span className="small muted">Batch</span>
          <select
            value={selectedId}
            disabled={busy}
            onChange={(e) => {
              setSelectedId(e.target.value);
              setError('');
              setUnsaved(false);
            }}
          >
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} · {b.photos.length} {b.photos.length === 1 ? 'photo' : 'photos'}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="group-panel">
        {allLoaded ? (
          <>
            <p className="muted small">
              Grouping sends resized copies (about 1024px) of this batch's photos to OpenAI, only to sort them into
              stacks. Your original files are not sent.
            </p>
            <div className="actions inline">
              {unsaved && (
                <button className="button ghost" type="button" onClick={() => save(batch)} disabled={busy}>
                  Save stacks
                </button>
              )}
              <button className="button" type="button" onClick={onGroup} disabled={busy}>
                {busy ? 'Grouping…' : batch.stacks ? 'Group again' : 'Group photos'}
              </button>
            </div>
          </>
        ) : (
          <p className="muted small">
            Grouping needs this batch's full-quality photos, and they aren't loaded right now. Reload them with{' '}
            <strong>Reload batch photos</strong> on the <Link to="/batches">Batches</Link> screen, then come back here.
          </p>
        )}
      </div>
      {status && <p className="note" aria-live="polite">{status}</p>}
      {error && <p className="note">{error}</p>}

      {stacks.length > 0 ? (
        <>
          <p className="muted small note">
            {stacks.length} {stacks.length === 1 ? 'stack' : 'stacks'} from {batch.photos.length} photos
          </p>
          {stacks.map((stack, i) => (
            <article key={stack[0]} className="stack">
              <h2 className="small muted">
                Stack {i + 1} · {stack.length} {stack.length === 1 ? 'photo' : 'photos'}
              </h2>
              <div className="stack-photos">
                {stack.map((id, j) => {
                  const photo = byId.get(id)!;
                  const src = urls.get(id);
                  const cls = `thumb${j === 0 ? ' stack-lead' : ''}`;
                  return src ? (
                    <img key={id} src={src} alt={photo.name} className={cls} loading="lazy" decoding="async" />
                  ) : (
                    <div key={id} className={cls} aria-label={`${photo.name} (no preview)`} />
                  );
                })}
              </div>
            </article>
          ))}
        </>
      ) : (
        <div className="empty">
          <p>No stacks yet.</p>
        </div>
      )}
    </section>
  );
}
