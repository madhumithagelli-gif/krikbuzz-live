import { useEffect, useState } from "react";
import { MessageCircle, Radio, Sparkles, Trophy } from "lucide-react";
import { useParams } from "react-router-dom";
import EmptyState from "../components/common/EmptyState";
import ErrorState from "../components/common/ErrorState";
import LoadingState from "../components/common/LoadingState";
import { apiRequest } from "../services/api";

function describeBall(ball) {
  if (ball.wicket) return `Wicket · ${(ball.wicketKind || "dismissal").replaceAll("_", " ")}`;
  if (ball.extraType === "wide") return `Wide +${ball.extraRuns}`;
  if (ball.extraType === "noball") {
    return `No-ball${ball.battingRuns ? ` +${ball.battingRuns}` : ""}`;
  }
  if (ball.extraType === "bye" || ball.extraType === "legbye") {
    return `${ball.extraType === "bye" ? "Bye" : "Leg-bye"} +${ball.extraRuns}`;
  }
  return ball.battingRuns === 0 ? "Dot ball" : `${ball.battingRuns} run${ball.battingRuns === 1 ? "" : "s"}`;
}

function formatBallOver(ball) {
  const legalBalls = ball.snapshot.legalBalls;
  if (!Number.isInteger(legalBalls)) {
    return `${ball.overNumber - 1}.${ball.deliveryNumber}`;
  }
  const ballInOver = legalBalls % 6 || (ball.isLegal ? 6 : 0);
  return `${ball.overNumber - 1}.${ballInOver}`;
}

function InningsScorecard({ innings }) {
  return (
    <section className="panel scorecard-panel">
      <div className="section-heading">
        <div>
          <p className="panel-label">Innings {innings.number}</p>
          <h2>{innings.battingTeam}</h2>
        </div>
        <strong className="innings-total">{innings.runs}/{innings.wickets}</strong>
      </div>
      <p className="scorecard-summary">
        {innings.overs} overs · RR {innings.runRate.toFixed(2)}
        {innings.target !== null && ` · Target ${innings.target}`}
      </p>
      <div className="table-scroll">
        <table className="scorecard-table">
          <thead><tr><th scope="col">Batter</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th><th scope="col">SR</th></tr></thead>
          <tbody>
            {innings.batsmen.filter((batter) => batter.balls || batter.out || batter.dismissal === "not out").map((batter) => (
              <tr key={batter.player.id}>
                <th scope="row">{batter.player.name}<span className="player-dismissal">{batter.dismissal}</span></th>
                <td>{batter.runs}</td><td>{batter.balls}</td><td>{batter.fours}</td><td>{batter.sixes}</td><td>{batter.strikeRate.toFixed(1)}</td>
              </tr>
            ))}
            {innings.batsmen.every((batter) => !batter.balls && !batter.out && batter.dismissal !== "not out") && (
              <tr><td colSpan="6">No batting deliveries yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="scorecard-summary">
        Extras {innings.extras.total} (wd {innings.extras.wides}, nb {innings.extras.noBalls}, b {innings.extras.byes}, lb {innings.extras.legByes})
      </p>
      <details className="scorecard-details">
        <summary>Bowling figures</summary>
        <div className="table-scroll">
          <table className="scorecard-table">
            <thead><tr><th scope="col">Bowler</th><th scope="col">O</th><th scope="col">M</th><th scope="col">R</th><th scope="col">W</th><th scope="col">Econ</th></tr></thead>
            <tbody>
              {innings.bowlers.filter((bowler) => bowler.legalBalls || bowler.runs || bowler.wickets).map((bowler) => (
                <tr key={bowler.player.id}>
                  <th scope="row">{bowler.player.name}</th><td>{bowler.overs}</td><td>{bowler.maidens}</td><td>{bowler.runs}</td><td>{bowler.wickets}</td><td>{bowler.economy.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      {innings.fallOfWickets.length > 0 && (
        <p className="scorecard-summary">
          Fall of wickets: {innings.fallOfWickets.map((wicket) => `${wicket.score} (${wicket.batter}, ${wicket.over})`).join(" · ")}
        </p>
      )}
    </section>
  );
}

export default function LiveMatchPage() {
  const { matchId } = useParams();
  const [match, setMatch] = useState(null);
  const [scorecard, setScorecard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let timer;
    let cursor = null;

    async function poll() {
      try {
        const detail = await apiRequest(`/matches/${matchId}`, { auth: false });
        const latestSeq = detail.match.latestSeq;
        if (cursor === null) cursor = Math.max(0, latestSeq - 12);
        const [replay, nextScorecard] = await Promise.all([
          apiRequest(`/matches/${matchId}/balls?since=${cursor}`, { auth: false }),
          apiRequest(`/matches/${matchId}/scorecard`, { auth: false }),
        ]);
        if (cancelled) return;

        const freshBalls = replay.balls || [];
        if (freshBalls.length) {
          cursor = Math.max(cursor, freshBalls[freshBalls.length - 1].seq);
          setBalls((current) => {
            const bySequence = new Map(current.map((ball) => [ball.seq, ball]));
            freshBalls.forEach((ball) => bySequence.set(ball.seq, ball));
            return [...bySequence.values()]
              .sort((left, right) => left.seq - right.seq)
              .slice(-18);
          });
        }
        setMatch(detail.match);
        setScorecard(nextScorecard);
        setError("");
      } catch (requestError) {
        if (!cancelled) setError(requestError.message);
      } finally {
        if (!cancelled) {
          setIsLoading(false);
          timer = window.setTimeout(poll, 2000);
        }
      }
    }

    poll();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [matchId]);

  if (isLoading && !match) return <LoadingState label="Loading live match centre" />;

  const teams = match?.teams || [];
  const currentInnings = match?.currentInnings;
  const recentBalls = balls.slice(-12).reverse();

  return (
    <section>
      <div className="page-heading">
        <div><p className="eyebrow">Live match centre</p><h1>{teams.length === 2 ? `${teams[0].name} vs ${teams[1].name}` : match?.title || "Match centre"}</h1></div>
        <span className="status-chip"><Radio size={13} /> {match?.status === "live" ? "LIVE · updates every 2 seconds" : match?.status || `Match ${matchId}`}</span>
      </div>
      {error && <ErrorState message={`${error} Live updates will retry automatically.`} />}
      {match && (
        <>
          <div className="dashboard-grid">
            <section className="panel scoreboard-panel">
              <p className="panel-label">Scoreboard · Innings {currentInnings?.number || "—"}</p>
              <h2>{currentInnings ? `${currentInnings.runs}/${currentInnings.wickets}` : "Waiting for the first delivery"}</h2>
              {currentInnings ? (
                <>
                  <p className="score-line">{currentInnings.battingTeam} · {currentInnings.overs} overs · Run rate {currentInnings.runRate.toFixed(2)}</p>
                  {currentInnings.target !== null && (
                    <p className="score-line">Target {currentInnings.target} · Required rate {currentInnings.requiredRunRate === null ? "—" : currentInnings.requiredRunRate.toFixed(2)}</p>
                  )}
                  <div className="live-player-grid">
                    <div><span>Striker</span><strong>{currentInnings.striker?.name || "—"}</strong></div>
                    <div><span>Non-striker</span><strong>{currentInnings.nonStriker?.name || "—"}</strong></div>
                    <div><span>Bowler</span><strong>{currentInnings.currentBowler?.name || "—"}</strong></div>
                    <div><span>Extras</span><strong>{currentInnings.extras}</strong></div>
                  </div>
                </>
              ) : (
                <EmptyState title="Simulator is starting" description="The persisted score will appear here as soon as the first delivery is recorded." />
              )}
              {match.result && <p className="match-result"><Trophy size={16} /> {match.result}</p>}
            </section>
            <section className="panel recent-panel">
              <p className="panel-label">Ball-by-ball</p>
              {recentBalls.length > 0 ? (
                <ol className="ball-list" aria-live="polite">
                  {recentBalls.map((ball) => (
                    <li key={ball.seq}>
                      <span className="ball-sequence">{formatBallOver(ball)}</span>
                      <span><strong>{describeBall(ball)}</strong><small>{ball.batsman} · {ball.bowler}</small></span>
                      <span className="ball-total">{ball.totalRuns}</span>
                    </li>
                  ))}
                </ol>
              ) : <EmptyState title="No deliveries recorded" description="The feed will update automatically." />}
            </section>
            <section className="panel full-width-panel">
              <p className="panel-label">Scorecard</p>
              {scorecard?.innings?.length
                ? scorecard.innings.map((innings) => <InningsScorecard key={innings.id} innings={innings} />)
                : <EmptyState title="Scorecard is ready" description="Batting and bowling figures will be calculated from persisted deliveries." />}
            </section>
            <aside className="panel">
              <p className="panel-label">Prediction panel</p><Trophy size={22} />
              <EmptyState title="Predictions coming later" description="Prediction actions are not available in this phase." />
            </aside>
            <aside className="panel ai-panel">
              <p className="panel-label">Ask the Match</p><Sparkles size={22} />
              <EmptyState title="AI assistant coming later" description="Match-grounded AI answers are not available in this phase." />
            </aside>
            <aside className="panel">
              <p className="panel-label">Match conversation</p><MessageCircle size={22} />
              <EmptyState title="Chat coming later" description="Live chat is not available in this phase." />
            </aside>
          </div>
        </>
      )}
    </section>
  );
}
