import { ArrowRight, Radio } from "lucide-react";
import { Link } from "react-router-dom";

export default function HomePage() {
  return (
    <section>
      <div className="page-heading"><div><p className="eyebrow">Match centre</p><h1>Today&apos;s cricket</h1></div></div>
      <article className="match-card">
        <div className="match-card-header"><span className="status-chip"><Radio size={13} /> Demo match</span><span>Awaiting live simulation</span></div>
        <div className="match-teams">
          <div><span className="team-badge">IND</span><strong>India</strong></div>
          <span className="versus">vs</span>
          <div><strong>Australia</strong><span className="team-badge">AUS</span></div>
        </div>
        <Link className="button button-primary" to="/match/demo">Open match centre <ArrowRight size={17} /></Link>
      </article>
    </section>
  );
}
