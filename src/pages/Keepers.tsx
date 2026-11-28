import PhotoPlaceholder from '../components/PhotoPlaceholder';

export default function Keepers() {
  return (
    <section>
      <header className="page-head">
        <h1>Keepers</h1>
        <p className="muted">The photos you chose to keep.</p>
      </header>

      <div className="grid wide">
        {Array.from({ length: 6 }).map((_, i) => (
          <PhotoPlaceholder key={i} ratio={i % 3 === 1 ? '4/5' : '3/2'} />
        ))}
      </div>

      <div className="empty">
        <p>No keepers yet.</p>
      </div>
    </section>
  );
}
