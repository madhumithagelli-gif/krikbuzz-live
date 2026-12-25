import { useEffect, useRef, useState } from "react";
import { Radio, Trophy } from "lucide-react";
import { useParams } from "react-router-dom";
import EmptyState from "../components/common/EmptyState";
import ErrorState from "../components/common/ErrorState";
import LoadingState from "../components/common/LoadingState";
import Leaderboard from "../components/match/Leaderboard";
import PredictionPanel from "../components/match/PredictionPanel";
import ChatPanel from "../components/match/ChatPanel";
import AskMatchPanel from "../components/match/AskMatchPanel";
import AiInsights from "../components/match/AiInsights";
import { API_URL, apiRequest } from "../services/api";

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
  const overNumber =
    Number.isInteger(ball.overNumber) ? ball.overNumber : Number(ball.over);
  const deliveryNumber =
    Number.isInteger(ball.deliveryNumber) ? ball.deliveryNumber : 1;
  if (!Number.isInteger(overNumber)) return "—";
  return `${overNumber}.${deliveryNumber}`;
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
      <div className="table-scroll" data-lenis-prevent>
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
        <div className="table-scroll" data-lenis-prevent>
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
  const [connectionStatus, setConnectionStatus] = useState("connecting");
  const lastContiguousSequence = useRef(0);

  useEffect(() => {
    let cancelled = false;
    let socket = null;
    let reconnectTimer = null;
    let reconnectAttempts = 0;
    let replayComplete = false;
    const bufferedBalls = new Map();

    function updateStatus(status) {
      if (cancelled) return;
      setConnectionStatus(status);
      window.dispatchEvent(
        new CustomEvent("krikbuzz:socket-status", { detail: status }),
      );
    }

    function scheduleReconnect() {
      if (cancelled || reconnectTimer) return;
      reconnectAttempts += 1;
      updateStatus(reconnectAttempts >= 5 ? "offline" : "reconnecting");
      const ceiling = Math.min(30000, 1000 * 2 ** Math.min(reconnectAttempts - 1, 5));
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, ceiling * (0.5 + Math.random()));
    }

    function applyBall(ball) {
      setBalls((current) => {
        const bySequence = new Map(current.map((item) => [item.seq, item]));
        bySequence.set(ball.seq, ball);
        return [...bySequence.values()]
          .sort((left, right) => left.seq - right.seq)
          .slice(-18);
      });
      setMatch((current) => {
        if (!current) return current;
        const snapshot = ball.snapshot || {};
        return {
          ...current,
          latestSeq: ball.seq,
          runs: snapshot.runs ?? current.runs,
          wickets: snapshot.wickets ?? current.wickets,
          overs: snapshot.overs ?? current.overs,
          runRate: snapshot.runRate ?? current.runRate,
          target: snapshot.target ?? current.target,
          requiredRunRate: snapshot.requiredRunRate ?? current.requiredRunRate,
          currentInnings: current.currentInnings
            ? {
                ...current.currentInnings,
                runs: snapshot.runs ?? current.currentInnings.runs,
                wickets: snapshot.wickets ?? current.currentInnings.wickets,
                legalBalls: snapshot.legalBalls ?? current.currentInnings.legalBalls,
                overs: snapshot.overs ?? current.currentInnings.overs,
                runRate: snapshot.runRate ?? current.currentInnings.runRate,
                target: snapshot.target ?? current.currentInnings.target,
                requiredRunRate:
                  snapshot.requiredRunRate ?? current.currentInnings.requiredRunRate,
              }
            : current.currentInnings,
        };
      });
    }

    function acceptBall(ball) {
      if (!Number.isSafeInteger(ball.seq) || ball.seq <= lastContiguousSequence.current) {
        return;
      }
      if (
        !bufferedBalls.has(ball.seq) &&
        bufferedBalls.size >= 256 &&
        ball.seq !== lastContiguousSequence.current + 1
      ) {
        socket?.close(1013, "Delivery buffer exceeded");
        return;
      }
      bufferedBalls.set(ball.seq, ball);
      let nextSequence = lastContiguousSequence.current + 1;
      while (bufferedBalls.has(nextSequence)) {
        const nextBall = bufferedBalls.get(nextSequence);
        bufferedBalls.delete(nextSequence);
        lastContiguousSequence.current = nextSequence;
        applyBall(nextBall);
        nextSequence += 1;
      }
      if (bufferedBalls.size > 0) {
        updateStatus("catching_up");
        if (replayComplete && socket?.readyState === WebSocket.OPEN) {
          socket.close(1012, "Delivery sequence gap");
        }
      }
    }

    async function loadInitialState() {
      try {
        const detail = await apiRequest(`/matches/${matchId}`, { auth: false });
        const initialCursor = Math.max(0, detail.match.latestSeq - 12);
        lastContiguousSequence.current = initialCursor;
        const [nextScorecard] = await Promise.all([
          apiRequest(`/matches/${matchId}/scorecard`, { auth: false }),
        ]);
        if (cancelled) return;
        lastContiguousSequence.current = initialCursor;
        setMatch(detail.match);
        setScorecard(nextScorecard);
        setError("");
      } catch (requestError) {
        if (!cancelled) setError(requestError.message);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    async function refreshDetailAndScorecard() {
      try {
        const [detail, nextScorecard] = await Promise.all([
          apiRequest(`/matches/${matchId}`, { auth: false }),
          apiRequest(`/matches/${matchId}/scorecard`, { auth: false }),
        ]);
        if (cancelled) return;
        setMatch(detail.match);
        setScorecard(nextScorecard);
      } catch (requestError) {
        if (!cancelled) setError(requestError.message);
      }
    }

    function connect() {
      if (cancelled) return;
      replayComplete = false;
      updateStatus(reconnectAttempts ? "reconnecting" : "connecting");
      const wsBase = import.meta.env.VITE_WS_URL ||
        API_URL.replace(/^http/, "ws");
      socket = new WebSocket(
        `${wsBase.replace(/\/$/, "")}/ws?matchId=${encodeURIComponent(matchId)}&since=${lastContiguousSequence.current}`,
      );

      socket.addEventListener("open", () => {
        updateStatus("catching_up");
      });

      socket.addEventListener("message", (event) => {
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }

        if (message.type === "replay_complete") {
          replayComplete = true;
          reconnectAttempts = 0;
          if (bufferedBalls.size === 0) {
            updateStatus("live");
            setError("");
          } else {
            updateStatus("catching_up");
            socket.close(1012, "Delivery sequence gap");
          }
          window.dispatchEvent(
            new CustomEvent("krikbuzz:predictions-updated", {
              detail: { matchId },
            }),
          );
          window.dispatchEvent(new CustomEvent("krikbuzz:chat-refresh", { detail: { matchId } }));
          window.dispatchEvent(new CustomEvent("krikbuzz:ai-refresh", { detail: { matchId } }));
          return;
        }

        if (message.type === "chat.message") {
          window.dispatchEvent(
            new CustomEvent("krikbuzz:chat-message", { detail: message }),
          );
          return;
        }

        if (
          message.type === "commentary.ready" ||
          message.type === "innings_summary.ready"
        ) {
          window.dispatchEvent(
            new CustomEvent("krikbuzz:ai-ready", { detail: message }),
          );
          return;
        }

        if (
          message.type === "prediction.window.open" ||
          message.type === "prediction.window.locked" ||
          message.type === "prediction.settled" ||
          message.type === "prediction.cancelled" ||
          message.type === "leaderboard.updated"
        ) {
          window.dispatchEvent(
            new CustomEvent("krikbuzz:predictions-updated", {
              detail: { matchId },
            }),
          );
          return;
        }

        if (message.type === "ball") {
          acceptBall(message);
          return;
        }

        if (
          message.type === "innings_completed" ||
          message.type === "match_completed" ||
          message.type === "match_cycle_started"
        ) {
          refreshDetailAndScorecard();
        }
      });

      socket.addEventListener("close", () => {
        scheduleReconnect();
      });

      socket.addEventListener("error", () => {
        if (replayComplete) updateStatus("reconnecting");
      });
    }

    loadInitialState().finally(() => {
      if (!cancelled) connect();
    });

    return () => {
      cancelled = true;
      window.clearTimeout(reconnectTimer);
      bufferedBalls.clear();
      if (socket) socket.close();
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
        <span className="status-chip">
          <Radio size={13} />
          {connectionStatus === "live"
            ? "LIVE · WebSocket connected"
            : connectionStatus === "catching_up"
              ? "Catching up live feed…"
              : connectionStatus === "offline"
                ? "Offline · retrying live feed…"
                : connectionStatus === "reconnecting"
              ? "Reconnecting live feed…"
              : "Connecting live feed…"}
        </span>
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
            <section className="panel recent-panel" data-lenis-prevent>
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
            <PredictionPanel matchId={matchId} />
            <Leaderboard matchId={matchId} />
            <AiInsights matchId={matchId} />
            <ChatPanel matchId={matchId} connectionStatus={connectionStatus} />
            <AskMatchPanel matchId={matchId} />
          </div>
        </>
      )}
    </section>
  );
}
