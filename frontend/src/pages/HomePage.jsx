import { useEffect, useState } from "react";
import { ArrowRight, Radio } from "lucide-react";
import { Link } from "react-router-dom";
import EmptyState from "../components/common/EmptyState";
import ErrorState from "../components/common/ErrorState";
import LoadingState from "../components/common/LoadingState";
import { apiRequest } from "../services/api";

export default function HomePage() {
  const [matches, setMatches] = useState([]);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiRequest("/matches", { auth: false })
      .then(({ matches: currentMatches }) => {
        if (active) setMatches(currentMatches);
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

  return (
    <section>
      <div className="page-heading"><div><p className="eyebrow">Match centre</p><h1>Today&apos;s cricket</h1></div></div>
      {isLoading && <LoadingState label="Loading matches" />}
      {error && <ErrorState message={error} />}
      {!isLoading && !error && matches.length === 0 && (
        <EmptyState title="No matches available" description="Matches will appear here when they are added to the match centre." />
      )}
      <div className="match-list">
        {matches.map((match) => (
          <article className="match-card" key={match.id}>
            <div className="match-card-header">
              <span className="status-chip"><Radio size={13} /> {match.status === "live" ? "Live match" : match.status}</span>
              <span>{match.venue || "Krikbuzz demo centre"}</span>
            </div>
            <div className="match-teams">
              {match.teams.map((team, index) => (
                <div key={`${match.id}-${team.name}`} className={index === 1 ? "team-away" : undefined}>
                  {index === 0 && <span className="team-badge">{team.name.slice(0, 3).toUpperCase()}</span>}
                  <strong>{team.name}</strong>
                  {index === 1 && <span className="team-badge">{team.name.slice(0, 3).toUpperCase()}</span>}
                </div>
              ))}
            </div>
            <p className="match-card-score">
              {match.currentInnings
                ? `${match.currentInnings.battingTeam} ${match.runs}/${match.wickets} (${match.overs})`
                : "Awaiting first delivery"}
              {match.result && ` · ${match.result}`}
            </p>
            <Link className="button button-primary" to={`/match/${match.id}`}>Open match centre <ArrowRight size={17} /></Link>
          </article>
        ))}
      </div>
    </section>
  );
}
