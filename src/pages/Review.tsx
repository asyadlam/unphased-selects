import PhotoPlaceholder from '../components/PhotoPlaceholder';

export default function Review() {
  return (
    <section className="review">
      <header className="page-head">
        <h1>Review</h1>
        <p className="muted">One photo at a time. Keep or pass.</p>
      </header>

      <div className="stage">
        <PhotoPlaceholder label="No photo to review" />
      </div>

      <div className="actions">
        <button className="button ghost" type="button" disabled>Pass</button>
        <button className="button" type="button" disabled>Keep</button>
      </div>

      <div className="filmstrip" aria-label="Filmstrip">
        {Array.from({ length: 8 }).map((_, i) => (
          <PhotoPlaceholder key={i} ratio="1/1" />
        ))}
      </div>
    </section>
  );
}
