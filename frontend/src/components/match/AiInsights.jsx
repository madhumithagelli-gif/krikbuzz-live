import { useCallback, useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import EmptyState from "../common/EmptyState";
import ErrorState from "../common/ErrorState";
import { apiRequest } from "../../services/api";

export default function AiInsights({ matchId }) {
  const [commentary, setCommentary] = useState([]);
  const [summaries, setSummaries] = useState([]);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    const [commentaryResponse, summaryResponse] = await Promise.all([
      apiRequest(`/matches/${matchId}/commentary`, { auth: false }),
      apiRequest(`/matches/${matchId}/summaries`, { auth: false }),
    ]);
    setCommentary(commentaryResponse.commentary.slice(-30));
    setSummaries(summaryResponse.summaries);
    setError("");
  }, [matchId]);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(refresh)
      .catch((requestError) => {
        if (active) setError(requestError.message);
      });
    const handleReady = (event) => {
      if (event.detail?.matchId !== matchId) return;
      if (event.detail.type === "commentary.ready") {
        setCommentary((current) => {
          if (current.some((entry) => entry.seq === event.detail.seq)) return current;
          return [...current, event.detail].slice(-30);
        });
      } else {
        refresh().catch((requestError) => setError(requestError.message));
      }
    };
    window.addEventListener("krikbuzz:ai-ready", handleReady);
    window.addEventListener("krikbuzz:ai-refresh", refresh);
    return () => {
      active = false;
      window.removeEventListener("krikbuzz:ai-ready", handleReady);
      window.removeEventListener("krikbuzz:ai-refresh", refresh);
    };
  }, [matchId, refresh]);

  return (
    <>
      <section className="panel commentary-panel" aria-labelledby="commentary-heading">
        <div className="section-heading">
          <div>
            <p className="panel-label"><Sparkles size={13} /> Ball-linked insights</p>
            <h2 id="commentary-heading">Commentary</h2>
          </div>
        </div>
        {error && <ErrorState message={error} />}
        {commentary.length === 0 ? (
          <EmptyState title="Commentary is being prepared" description="Factual commentary is generated asynchronously from persisted deliveries." />
        ) : (
          <ol className="commentary-list" data-lenis-prevent aria-live="polite">
            {commentary.slice(-20).reverse().map((entry) => (
              <li key={entry.seq}>
                <span className="commentary-sequence">#{entry.seq}</span>
                <p>{entry.text}</p>
                <small>{entry.source === "ai_provider" ? "AI-generated · fact checked" : "Factual fallback"}</small>
              </li>
            ))}
          </ol>
        )}
      </section>
      {summaries.map((summary) => (
        <section className="panel innings-summary-panel" key={`${summary.innings}-${summary.createdAt}`}>
          <p className="panel-label">Innings {summary.innings} · {summary.battingTeam}</p>
          <h2><Sparkles size={16} /> AI innings summary</h2>
          <ul>
            {summary.highlights.map((highlight, index) => <li key={`${index}-${highlight}`}>{highlight}</li>)}
          </ul>
        </section>
      ))}
    </>
  );
}
