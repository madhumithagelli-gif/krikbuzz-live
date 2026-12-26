import { useCallback, useEffect, useState } from "react";
import { Activity, Play, RefreshCw, Users } from "lucide-react";
import ErrorState from "../components/common/ErrorState";
import LoadingState from "../components/common/LoadingState";
import { apiRequest } from "../services/api";

export default function AdminPage() {
  const [match, setMatch] = useState(null);
  const [lastBall, setLastBall] = useState(null);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSimulating, setIsSimulating] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [sessionsError, setSessionsError] = useState("");
  const [isLoadingSessions, setIsLoadingSessions] = useState(true);
  const [sessionRefreshKey, setSessionRefreshKey] = useState(0);

  async function refreshMatch() {
    const { match: currentMatch } = await apiRequest("/matches/demo");
    setMatch(currentMatch);
  }

  const refreshSessions = useCallback(() => {
    setIsLoadingSessions(true);
    setSessionsError("");
    setSessionRefreshKey((key) => key + 1);
  }, []);

  useEffect(() => {
    let active = true;
    apiRequest("/matches/demo")
      .then(({ match: currentMatch }) => {
        if (active) setMatch(currentMatch);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    apiRequest("/admin/sessions")
      .then(({ sessions: activeSessions }) => {
        if (active) setSessions(activeSessions);
      })
      .catch((requestError) => {
        if (active) setSessionsError(requestError.message);
      })
      .finally(() => {
        if (active) setIsLoadingSessions(false);
      });
    return () => {
      active = false;
    };
  }, [sessionRefreshKey]);

  async function handleSimulate() {
    if (isSimulating) return;
    setIsSimulating(true);
    setError("");
    try {
      const result = await apiRequest("/matches/demo/simulate", { method: "POST" });
      setMatch(result.match);
      setLastBall(result.ball);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSimulating(false);
    }
  }

  if (isLoading) return <LoadingState label="Loading match administration" />;

  return (
    <section>
      <div className="page-heading"><div><p className="eyebrow">Restricted area</p><h1>Match administration</h1></div></div>
      {error && <ErrorState message={error} />}
      <div className="panel admin-panel">
        <p className="panel-label">Demo match simulator</p>
        <h2>{match?.teams?.map((team) => team.name).join(" vs ") || "Demo match"}</h2>
        <div className="admin-status">
          <span><Activity size={16} /> Status: {match?.status || "unknown"}</span>
          <span>Cycle {match?.cycleNumber || 0} · Sequence {match?.latestSeq || 0}</span>
        </div>
        <p className="form-note">The backend simulator runs automatically at its configured interval. This admin-only action records one additional delivery immediately.</p>
        <button className="button button-primary" type="button" onClick={handleSimulate} disabled={isSimulating || !match}>
          <Play size={16} aria-hidden="true" /> {isSimulating ? "Recording delivery…" : "Simulate next delivery"}
        </button>
        {lastBall && (
          <p className="score-line" role="status">
            Delivery {lastBall.seq}: {lastBall.totalRuns} run{lastBall.totalRuns === 1 ? "" : "s"}
            {lastBall.wicket ? ` · ${lastBall.wicketKind} wicket` : ""}
          </p>
        )}
      </div>
      <div className="panel admin-panel">
        <p className="panel-label">Current score</p>
        {match?.currentInnings
          ? <h2>{match.currentInnings.battingTeam} {match.currentInnings.runs}/{match.currentInnings.wickets} ({match.currentInnings.overs})</h2>
          : <p className="form-note">No active innings has been created yet.</p>}
        <button className="button button-secondary" type="button" onClick={() => refreshMatch().catch((requestError) => setError(requestError.message))}>
          Refresh match state
        </button>
      </div>
      <div className="panel admin-panel">
        <div className="section-heading">
          <div>
            <p className="panel-label"><Users size={14} aria-hidden="true" /> Active sessions</p>
            <h2>Logged-in users ({sessions.length})</h2>
          </div>
          <button
            className="button button-secondary"
            type="button"
            onClick={refreshSessions}
            disabled={isLoadingSessions}
          >
            <RefreshCw size={15} aria-hidden="true" />
            {isLoadingSessions ? "Refreshing…" : "Refresh"}
          </button>
        </div>
        <p className="form-note">Sessions remain active until logout or token expiry. Last activity updates on authenticated requests.</p>
        {sessionsError && <ErrorState message={sessionsError} />}
        {isLoadingSessions ? (
          <LoadingState label="Loading active sessions" />
        ) : sessionsError ? null : sessions.length === 0 ? (
          <p className="form-note">No active sessions.</p>
        ) : (
          <div className="table-scroll">
            <table className="session-table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Email</th>
                  <th scope="col">Role</th>
                  <th scope="col">Last active</th>
                  <th scope="col">Expires</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((session) => (
                  <tr key={session.id}>
                    <th scope="row">{session.user.name}</th>
                    <td>{session.user.email}</td>
                    <td>{session.user.role}</td>
                    <td>{new Date(session.lastSeenAt).toLocaleString()}</td>
                    <td>{new Date(session.expiresAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
