import { Activity, LogOut, Menu, Radio, UserRound } from "lucide-react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/useAuth";

export default function AppLayout() {
  const { user, isLoading, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate("/", { replace: true });
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link className="brand" to="/" aria-label="Krikbuzz Live home">
          <span className="brand-mark"><Activity size={20} /></span>
          <span>KRIKBUZZ <b>LIVE</b></span>
        </Link>
        <nav className="nav-links" aria-label="Primary navigation">
          <NavLink to="/">Matches</NavLink>
          <NavLink to="/match/demo">Live centre</NavLink>
          {user?.role === "admin" && <NavLink to="/admin">Admin</NavLink>}
        </nav>
        <div className="nav-actions">
          <span className="connection-pill"><Radio size={14} /> Live polling · 2s</span>
          {!isLoading && !user && (
            <>
              <Link className="button button-secondary" to="/login">Log in</Link>
              <Link className="button button-primary" to="/signup">Sign up</Link>
            </>
          )}
          {user && (
            <div className="account-menu">
              <span className="account-profile"><UserRound size={16} aria-hidden="true" />{user.name}</span>
              <button className="button button-secondary" type="button" onClick={handleLogout}>
                <LogOut size={15} aria-hidden="true" /> Log out
              </button>
            </div>
          )}
          <button className="icon-button" type="button" aria-label="Open menu"><Menu size={20} /></button>
        </div>
      </header>
      <main className="main-content"><Outlet /></main>
    </div>
  );
}
