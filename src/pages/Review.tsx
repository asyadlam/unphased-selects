import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FLAG_LABELS, isFlagged, isProbablyNot, isStorageFull, listBatches, saveBatch, type Batch, type Photo } from '../lib/batches';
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

  // Moving a photo out of (or back into) the "probably not" pile. Its flags stay; nothing is deleted.
  async function setNotFailure(photoId: string, notFailure: boolean) {
    if (!batch) return;
    const next = { ...batch, photos: batch.photos.map((p) => (p.id === photoId ? { ...p, notFailure } : p)) };
    replaceBatch(next);
    await save(next);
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
  const probablyNot = batch.stacks ? stacks.flat().map((id) => byId.get(id)!).filter(isProbablyNot) : [];

  return (
    <section>
      <header className="page-head">
        <h1>Review</h1>
        <p className="muted">Stacks of similar photos, each led by its pick.</p>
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
              stacks, flag clear failures and choose a pick for each stack. Your original files are not sent.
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
          {stacks.map((stack, i) => {
            const pick = batch.picks?.[(batch.stacks ?? []).findIndex((s) => s[0] === stack[0])] ?? null;
            // A flagged photo is never shown as a pick, even from older saved results.
            const real = pick && pick !== 'no_clean' && stack.includes(pick.photoId) && !isFlagged(byId.get(pick.photoId)!) ? pick : null;
            const pickId = real?.photoId ?? null;
            const noClean = pick === 'no_clean' || (batch.picks && !real && stack.every((id) => isFlagged(byId.get(id)!)));
            // The pick leads the stack; the rest stay biggest first.
            const shown = pickId ? [pickId, ...stack.filter((id) => id !== pickId)] : stack;
            return (
              <article key={stack[0]} className="stack">
                <h2 className="small muted">
                  Stack {i + 1} · {stack.length} {stack.length === 1 ? 'photo' : 'photos'}
                </h2>
                <div className="stack-photos">
                  {shown.map((id, j) => (
                    <Tile
                      key={id}
                      photo={byId.get(id)!}
                      src={urls.get(id)}
                      lead={j === 0}
                      isPick={id === pickId}
                      reason={id === pickId ? real!.reason : undefined}
                      action={
                        byId.get(id)!.notFailure && isFlagged(byId.get(id)!) && !isProbablyNot(byId.get(id)!)
                          ? { label: 'Back to probably not', run: () => setNotFailure(id, false) }
                          : undefined
                      }
                    />
                  ))}
                </div>
                {noClean ? (
                  <p className="muted small note">No clean frame in this stack.</p>
                ) : (
                  !pickId &&
                  batch.picks && (
                    <p className="muted small note">
                      No pick yet: OpenAI didn't answer for this stack. Press Group again to try once more.
                    </p>
                  )
                )}
              </article>
            );
          })}
          {probablyNot.length > 0 && (
            <article className="stack probably-not">
              <h2 className="small muted">Probably not · {probablyNot.length} {probablyNot.length === 1 ? 'photo' : 'photos'}</h2>
              <p className="muted small note">
                Photos with a clear problem. They also stay in their stacks above, and nothing is deleted. If one is fine,
                press Not a problem to move it out of this pile. Blank frames always stay here.
              </p>
              <div className="stack-photos">
                {probablyNot.map((p) => (
                  <Tile
                    key={p.id}
                    photo={p}
                    src={urls.get(p.id)}
                    action={
                      p.flags?.includes('blank') ? undefined : { label: 'Not a problem', run: () => setNotFailure(p.id, true) }
                    }
                  />
                ))}
              </div>
            </article>
          )}
        </>
      ) : (
        <div className="empty">
          <p>No stacks yet.</p>
        </div>
      )}
    </section>
  );
}

type TileProps = {
  photo: Photo;
  src?: string;
  lead?: boolean;
  isPick?: boolean;
  reason?: string;
  action?: { label: string; run: () => void };
};

/** One photo (its preview), with small plain labels for the pick and any flags. */
function Tile({ photo, src, lead, isPick, reason, action }: TileProps) {
  const labels = [...(isPick ? ['Pick'] : []), ...(photo.flags ?? []).map((f) => FLAG_LABELS[f])];
  return (
    <figure className={`tile${lead ? ' stack-lead' : ''}${isPick ? ' is-pick' : ''}`}>
      <div className="tile-photo">
        {src ? (
          <img src={src} alt={photo.name} className="thumb" loading="lazy" decoding="async" />
        ) : (
          <div className="thumb" aria-label={`${photo.name} (no preview)`} />
        )}
        {labels.length > 0 && (
          <div className="tile-labels">
            {labels.map((l) => (
              <span key={l} className={`tile-label${l === 'Pick' ? ' pick' : ''}`}>{l}</span>
            ))}
          </div>
        )}
      </div>
      {reason && <figcaption className="small">{reason}</figcaption>}
      {action && (
        <button className="link-button small" type="button" onClick={action.run}>
          {action.label}
        </button>
      )}
    </figure>
  );
}
