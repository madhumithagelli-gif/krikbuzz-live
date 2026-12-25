import { useEffect, useState } from "react";
import { Bot, Send, Sparkles } from "lucide-react";
import ErrorState from "../common/ErrorState";
import { apiRequest } from "../../services/api";

const suggestions = [
  "What is the current score?",
  "Who is the top scorer?",
  "How many runs are needed to win?",
  "What happened in the previous over?",
];

export default function AskMatchPanel({ matchId }) {
  const [question, setQuestion] = useState("");
  const [conversation, setConversation] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [availability, setAvailability] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest(`/matches/${matchId}/ask/status`, { auth: false })
      .then((response) => {
        if (active) setAvailability(response.ai);
      })
      .catch(() => {
        if (active) setAvailability({ configured: false });
      });
    return () => {
      active = false;
    };
  }, [matchId]);

  async function ask(value = question) {
    const submitted = value.trim();
    if (!submitted || isLoading) return;
    setQuestion("");
    setError("");
    setConversation((current) => [...current, { role: "user", text: submitted }]);
    setIsLoading(true);
    try {
      const response = await apiRequest(`/matches/${matchId}/ask`, {
        method: "POST",
        auth: false,
        body: JSON.stringify({ question: submitted }),
      });
      setConversation((current) => [...current, { role: "assistant", text: response.answer }]);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <section className="panel ask-panel" aria-labelledby="ask-heading">
      <div className="section-heading">
        <div>
          <p className="panel-label"><Sparkles size={13} /> Match-grounded assistant</p>
          <h2 id="ask-heading">Ask the Match</h2>
        </div>
        <span className="ai-availability">
          {availability === null
            ? "Checking…"
            : availability.configured
              ? `AI · ${availability.provider}`
              : "Verified stats"}
        </span>
      </div>
      {!availability?.configured && availability && (
        <p className="ask-availability-note">
          Answers use recorded match data. Configure a backend AI provider for natural-language explanations.
        </p>
      )}
      {error && <ErrorState message={error} />}
      <div className="ask-conversation" aria-live="polite">
        {conversation.length === 0 ? (
          <p className="ask-empty"><Bot size={18} /> Ask about recorded match statistics.</p>
        ) : (
          conversation.map((entry, index) => (
            <article className={`ask-message ask-message-${entry.role}`} key={`${entry.role}-${index}`}>
              {entry.role === "assistant" && <Bot size={15} aria-hidden="true" />}
              <p>{entry.text}</p>
            </article>
          ))
        )}
        {isLoading && <p className="ask-thinking" role="status">Checking the scorecard…</p>}
      </div>
      {conversation.length === 0 && (
        <div className="ask-suggestions" aria-label="Suggested questions">
          {suggestions.map((suggestion) => (
            <button key={suggestion} type="button" disabled={isLoading} onClick={() => ask(suggestion)}>
              {suggestion}
            </button>
          ))}
        </div>
      )}
      <form
        className="ask-compose"
        onSubmit={(event) => {
          event.preventDefault();
          ask();
        }}
      >
        <label className="sr-only" htmlFor={`ask-question-${matchId}`}>Ask about this match</label>
        <input
          id={`ask-question-${matchId}`}
          maxLength={300}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Ask about the match…"
        />
        <button className="button button-primary" type="submit" disabled={!question.trim() || isLoading} aria-label="Send question">
          <Send size={15} />
        </button>
      </form>
    </section>
  );
}
