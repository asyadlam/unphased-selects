export default function Upload() {
  return (
    <section>
      <header className="page-head">
        <h1>Upload</h1>
        <p className="muted">Add photos to begin a new batch.</p>
      </header>

      <div className="dropzone" role="region" aria-label="Upload area">
        <p>Drop photos here</p>
        <p className="muted small">Uploading isn't connected yet.</p>
        <button className="button" type="button" disabled>
          Choose files
        </button>
      </div>
    </section>
  );
}
