import { Activity, LogOut, Menu, Radio, UserRound, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/useAuth";

export default function AppLayout() {
  const { user, isLoading, logout } = useAuth();
  const navigate = useNavigate();
  const [connectionStatus, setConnectionStatus] = useState("connecting");
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [logoutWarning, setLogoutWarning] = useState("");
  const menuButtonRef = useRef(null);
  const navigationRef = useRef(null);
  const mainRef = useRef(null);

  useEffect(() => {
    const handleStatus = (event) => {
      setConnectionStatus(event.detail);
    };
    window.addEventListener("krikbuzz:socket-status", handleStatus);
    return () => window.removeEventListener("krikbuzz:socket-status", handleStatus);
  }, []);

  useEffect(() => {
    if (!isMenuOpen) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    navigationRef.current?.querySelector("a")?.focus();

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setIsMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    const mobileBreakpoint = window.matchMedia("(max-width: 760px)");
    const closeOnDesktop = (event) => {
      if (!event.matches) setIsMenuOpen(false);
    };

    document.addEventListener("keydown", handleKeyDown);
    mobileBreakpoint.addEventListener("change", closeOnDesktop);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      mobileBreakpoint.removeEventListener("change", closeOnDesktop);
    };
  }, [isMenuOpen]);

  async function handleLogout() {
    setIsMenuOpen(false);
    setLogoutWarning("");
    try {
      await logout();
    } catch {
      setLogoutWarning("You are signed out on this device, but the server could not revoke the session. It will expire automatically.");
    }
    navigate("/", { replace: true });
  }

  function handleNavigationClick() {
    setIsMenuOpen(false);
    window.requestAnimationFrame(() => mainRef.current?.focus());
  }

  function closeMenuAndRestoreFocus() {
    setIsMenuOpen(false);
    menuButtonRef.current?.focus();
  }

  return (
    <div className="app-shell">
      <header
        className="topbar"
        onClick={(event) => {
          if (
            isMenuOpen &&
            !navigationRef.current?.contains(event.target) &&
            !menuButtonRef.current?.contains(event.target)
          ) {
            setIsMenuOpen(false);
          }
        }}
      >
        <Link className="brand" to="/" aria-label="Krikbuzz Live home">
          <span className="brand-mark"><Activity size={20} /></span>
          <span>KRIKBUZZ <b>LIVE</b></span>
        </Link>
        <nav
          id="primary-navigation"
          ref={navigationRef}
          className={`nav-links${isMenuOpen ? " is-open" : ""}`}
          aria-label="Primary navigation"
          onClick={handleNavigationClick}
        >
          <NavLink to="/">Matches</NavLink>
          <NavLink to="/match/demo">Live centre</NavLink>
          {user?.role === "admin" && <NavLink to="/admin">Admin</NavLink>}
          <div className="nav-mobile-actions">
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
          </div>
        </nav>
        <div className="nav-actions">
          <span className="connection-pill"><Radio size={14} /> {connectionStatus === "live" ? "WebSocket connected" : connectionStatus === "catching_up" ? "Catching up…" : connectionStatus === "offline" ? "Offline · retrying…" : connectionStatus === "reconnecting" ? "Reconnecting…" : "Connecting…"}</span>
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
          <button
            ref={menuButtonRef}
            className="icon-button menu-toggle"
            type="button"
            aria-label={isMenuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={isMenuOpen}
            aria-controls="primary-navigation"
            onClick={() => setIsMenuOpen((open) => !open)}
          >
            {isMenuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          </button>
        </div>
      </header>
      <button
        className={`navigation-backdrop${isMenuOpen ? " is-visible" : ""}`}
        type="button"
        aria-label="Close navigation menu"
        aria-hidden={!isMenuOpen}
        tabIndex={isMenuOpen ? 0 : -1}
        onClick={closeMenuAndRestoreFocus}
      />
      <main ref={mainRef} className="main-content" tabIndex="-1">
        {logoutWarning && <p className="form-error" role="alert">{logoutWarning}</p>}
        <Outlet />
      </main>
    </div>
  );
}
