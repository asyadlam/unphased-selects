import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';

// When a new version of the app has been deployed, the old one keeps running until the page reloads.
// So instead of carrying on with old code, show a bar that offers to switch.
let applyUpdate: (() => void) | null = null;
const updateListeners = new Set<() => void>();
const updateSW = registerSW({
  onNeedRefresh() {
    applyUpdate = () => updateSW(true);
    updateListeners.forEach((l) => l());
  },
});

const links = [
  { to: '/batches', label: 'Batches' },
  { to: '/upload', label: 'Upload' },
  { to: '/review', label: 'Review' },
  { to: '/keepers', label: 'Keepers' },
];

export default function Layout() {
  const [updateReady, setUpdateReady] = useState(applyUpdate !== null);
  useEffect(() => {
    const show = () => setUpdateReady(true);
    updateListeners.add(show);
    return () => {
      updateListeners.delete(show);
    };
  }, []);

  return (
    <div className="shell">
      {updateReady && (
        <div className="update-bar" role="status">
          <p className="small">
            A new version of the app is ready. Updating reloads the page, so photos loaded in this session will need
            reloading.
          </p>
          <button className="button small-button" type="button" onClick={() => applyUpdate?.()}>
            Update now
          </button>
        </div>
      )}
      <nav className="nav" aria-label="Main">
        {links.map((l) => (
          <NavLink key={l.to} to={l.to} className="nav-link">
            {l.label}
          </NavLink>
        ))}
      </nav>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
