import { NavLink, Outlet } from 'react-router-dom';

const links = [
  { to: '/batches', label: 'Batches' },
  { to: '/upload', label: 'Upload' },
  { to: '/review', label: 'Review' },
  { to: '/keepers', label: 'Keepers' },
];

export default function Layout() {
  return (
    <div className="shell">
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
