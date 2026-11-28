import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ACCEPTED_TYPES, newId, saveBatch } from '../lib/batches';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function Upload() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [date, setDate] = useState(today());
  const [files, setFiles] = useState<File[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  function onPick(list: FileList | null) {
    const picked = Array.from(list ?? []);
    const ok = picked.filter((f) => ACCEPTED_TYPES.includes(f.type));
    setSkipped(picked.length - ok.length);
    setFiles(ok);
  }

  async function onSave() {
    setSaving(true);
    setError('');
    try {
      await saveBatch({
        id: newId(),
        name: name.trim() || `Batch ${date}`,
        createdAt: new Date(`${date}T12:00:00`).toISOString(),
        photos: files.map((f) => ({ id: newId(), name: f.name, type: f.type, blob: f })),
      });
      navigate('/batches');
    } catch {
      setError('Could not save this batch. Please try again.');
      setSaving(false);
    }
  }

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

      {files.length === 0 ? (
        <label className="dropzone" aria-label="Choose photos">
          <p>Choose photos</p>
          <p className="muted small">JPEG or PNG. Photos stay on this device.</p>
          <span className="button">Choose files</span>
          <input type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" multiple hidden onChange={(e) => onPick(e.target.files)} />
        </label>
      ) : (
        <>
          <div className="batch-bar">
            <p>{files.length} {files.length === 1 ? 'photo' : 'photos'} selected</p>
            <div className="actions inline">
              <button className="button ghost" type="button" onClick={() => onPick(null)} disabled={saving}>Clear</button>
              <button className="button" type="button" onClick={onSave} disabled={saving}>
                {saving ? 'Saving…' : 'Save batch'}
              </button>
            </div>
          </div>
          <div className="thumbs">
            {previews.map((src, i) => (
              <img key={src} src={src} alt={files[i].name} className="thumb" />
            ))}
          </div>
        </>
      )}

      {skipped > 0 && <p className="muted small note">Skipped {skipped} file{skipped === 1 ? '' : 's'} that weren't JPEG or PNG.</p>}
      {error && <p className="note">{error}</p>}
    </section>
  );
}
