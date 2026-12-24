import { MessageCircle, Sparkles, Trophy } from "lucide-react";
import { useParams } from "react-router-dom";
import EmptyState from "../components/common/EmptyState";

export default function LiveMatchPage() {
  const { matchId } = useParams();
  return (
    <section>
      <div className="page-heading"><div><p className="eyebrow">Live match centre</p><h1>India vs Australia</h1></div><span className="status-chip">Demo match: {matchId}</span></div>
      <div className="dashboard-grid">
        <section className="panel scoreboard-panel"><p className="panel-label">Scoreboard</p><h2>Awaiting first delivery</h2><EmptyState title="Scoreboard not connected" description="The live simulator and WebSocket feed will be added in a later phase." /></section>
        <aside className="panel"><p className="panel-label">Prediction panel</p><Trophy size={22} /><EmptyState title="Predictions pending" description="Over locking and leaderboard scoring are awaiting implementation." /></aside>
        <section className="panel"><p className="panel-label">Ball-by-ball commentary</p><MessageCircle size={22} /><EmptyState title="No commentary yet" description="Live delivery updates will appear here." /></section>
        <aside className="panel ai-panel"><p className="panel-label">Ask the Match</p><Sparkles size={22} /><EmptyState title="AI assistant pending" description="Grounded match questions will be available in a later phase." /></aside>
      </div>
    </section>
  );
}
