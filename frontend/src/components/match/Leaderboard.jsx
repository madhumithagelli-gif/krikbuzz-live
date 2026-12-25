import { useCallback, useEffect, useState } from "react";
import { Medal, Trophy } from "lucide-react";
import { useAuth } from "../../context/useAuth";
import EmptyState from "../common/EmptyState";
import ErrorState from "../common/ErrorState";
import { apiRequest } from "../../services/api";

function initials(name) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

export default function Leaderboard({ matchId }) {
  const { user } = useAuth();
  const [entries, setEntries] = useState([]);
  const [myRank, setMyRank] = useState(null);
  const [loadedMatchId, setLoadedMatchId] = useState(null);
  const isLoading = loadedMatchId !== matchId;
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    const [board, me] = await Promise.all([
      apiRequest(`/matches/${matchId}/leaderboard`, { auth: false }),
      user
        ? apiRequest(`/matches/${matchId}/leaderboard/me`)
        : Promise.resolve({ currentUser: null }),
    ]);
    setEntries(board.leaderboard);
    setMyRank(me.currentUser);
    setError("");
  }, [matchId, user]);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(refresh)
      .then(
        () => {
          if (active) setLoadedMatchId(matchId);
        },
        (requestError) => {
          if (active) {
            setError(requestError.message);
            setLoadedMatchId(matchId);
          }
        },
      );
    const handleUpdate = (event) => {
      if (event.detail?.matchId !== matchId) return;
      refresh().catch((requestError) => setError(requestError.message));
    };
    window.addEventListener("krikbuzz:predictions-updated", handleUpdate);
    return () => {
      active = false;
      window.removeEventListener("krikbuzz:predictions-updated", handleUpdate);
    };
  }, [refresh, matchId]);

  return (
    <section className="panel leaderboard-panel" aria-labelledby="leaderboard-heading" aria-live="polite">
      <div className="section-heading">
        <div>
          <p className="panel-label"><Trophy size={13} /> All-cycle standings</p>
          <h2 id="leaderboard-heading">Leaderboard</h2>
        </div>
        {myRank && <span className="my-rank-chip">Your rank #{myRank.rank}</span>}
      </div>
      {error && <ErrorState message={error} />}
      {isLoading ? (
        <div className="leaderboard-skeleton" role="status" aria-label="Loading leaderboard">
          {[1, 2, 3].map((item) => <span key={item} />)}
        </div>
      ) : entries.length === 0 ? (
        <EmptyState title="No settled predictions yet" description="The leaderboard will populate when the first predicted over is settled." />
      ) : (
        <div className="leaderboard-scroll" data-lenis-prevent>
          <table className="leaderboard-table">
            <thead><tr><th scope="col">Rank</th><th scope="col">Fan</th><th scope="col">Points</th><th scope="col">Correct</th><th scope="col">Accuracy</th></tr></thead>
            <tbody>
              {entries.map((entry) => (
                <tr className={`${entry.rank <= 3 ? `leaderboard-top-${entry.rank}` : ""}${entry.userId === user?.id ? " is-current-user" : ""}`} key={entry.userId}>
                  <td><span className="leaderboard-rank">{entry.rank <= 3 ? <Medal size={16} aria-label={`Rank ${entry.rank}`} /> : `#${entry.rank}`}</span></td>
                  <th scope="row"><span className="fan-avatar">{initials(entry.name)}</span>{entry.name}{entry.userId === user?.id && <span className="you-label">YOU</span>}</th>
                  <td className="points-cell">{entry.totalPoints}</td>
                  <td>{entry.correctPredictions}/{entry.totalSettledPredictions}</td>
                  <td>{entry.accuracy.toFixed(0)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="leaderboard-mobile">
            {entries.map((entry) => (
              <article className={`${entry.rank <= 3 ? `leaderboard-top-${entry.rank}` : ""}${entry.userId === user?.id ? " is-current-user" : ""}`} key={entry.userId}>
                <span className="mobile-rank">{entry.rank <= 3 ? <Medal size={16} /> : `#${entry.rank}`}</span>
                <span className="fan-avatar">{initials(entry.name)}</span>
                <span className="mobile-fan-name">{entry.name}{entry.userId === user?.id && <small>YOU</small>}<small>{entry.correctPredictions} correct · {entry.accuracy.toFixed(0)}% accuracy</small></span>
                <strong>{entry.totalPoints} pts</strong>
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
