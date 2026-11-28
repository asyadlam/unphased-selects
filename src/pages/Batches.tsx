import { Link } from 'react-router-dom';
import PhotoPlaceholder from '../components/PhotoPlaceholder';

export default function Batches() {
  return (
    <section>
      <header className="page-head">
        <h1 className="brand">Unphased Selects</h1>
        <p className="muted">Your batches will appear here.</p>
      </header>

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

      <div className="empty">
        <p>No batches yet.</p>
        <Link to="/upload" className="button">Start a batch</Link>
      </div>
    </section>
  );
}
