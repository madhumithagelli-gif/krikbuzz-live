import { useEffect, useState } from "react";
import { Activity, Play } from "lucide-react";
import ErrorState from "../components/common/ErrorState";
import LoadingState from "../components/common/LoadingState";
import { apiRequest } from "../services/api";

export default function AdminPage() {
  const [match, setMatch] = useState(null);
  const [lastBall, setLastBall] = useState(null);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSimulating, setIsSimulating] = useState(false);

  async function refreshMatch() {
    const { match: currentMatch } = await apiRequest("/matches/demo");
    setMatch(currentMatch);
  }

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
    </section>
  );
}
