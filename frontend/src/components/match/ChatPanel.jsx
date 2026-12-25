import { useCallback, useEffect, useRef, useState } from "react";
import { MessageCircle, Send } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../../context/useAuth";
import ErrorState from "../common/ErrorState";
import LoadingState from "../common/LoadingState";
import { apiRequest } from "../../services/api";

const MAX_LENGTH = 500;
const MAX_RENDERED_MESSAGES = 100;

function initials(name) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function timeLabel(value) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

export default function ChatPanel({ matchId, connectionStatus }) {
  const { user } = useAuth();
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [newMessages, setNewMessages] = useState(0);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const scrollRef = useRef(null);
  const preserveHeight = useRef(null);
  const wasAtBottom = useRef(true);

  const refresh = useCallback(
    async (before) => {
      const query = before ? `?before=${encodeURIComponent(before)}` : "";
      const response = await apiRequest(
        `/matches/${matchId}/chat${query}`,
        { auth: false },
      );
      if (before) {
        const element = scrollRef.current;
        preserveHeight.current = element
          ? element.scrollHeight - element.scrollTop
          : null;
        setMessages((current) =>
          [...response.messages, ...current]
            .filter(
              (message, index, all) =>
                all.findIndex((entry) => entry.id === message.id) === index,
            )
            .slice(-MAX_RENDERED_MESSAGES),
        );
      } else {
        setMessages(response.messages.slice(-MAX_RENDERED_MESSAGES));
      }
      setHasOlder(response.messages.length === 50);
      setError("");
    },
    [matchId],
  );

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => refresh())
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    const handleMessage = (event) => {
      const message = event.detail;
      if (message?.matchId !== matchId) return;
      const container = scrollRef.current;
      wasAtBottom.current = !container ||
        container.scrollHeight - container.scrollTop - container.clientHeight < 48;
      setMessages((current) => {
        if (current.some((entry) => entry.id === message.id)) return current;
        return [...current, message].slice(-MAX_RENDERED_MESSAGES);
      });
      if (!wasAtBottom.current) setNewMessages((count) => count + 1);
    };
    const handleReconnect = (event) => {
      if (event.detail?.matchId === matchId) {
        refresh().catch((requestError) => setError(requestError.message));
      }
    };
    window.addEventListener("krikbuzz:chat-message", handleMessage);
    window.addEventListener("krikbuzz:chat-refresh", handleReconnect);
    return () => {
      active = false;
      window.removeEventListener("krikbuzz:chat-message", handleMessage);
      window.removeEventListener("krikbuzz:chat-refresh", handleReconnect);
    };
  }, [matchId, refresh]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    if (preserveHeight.current !== null) {
      element.scrollTop =
        element.scrollHeight - preserveHeight.current;
      preserveHeight.current = null;
    } else if (wasAtBottom.current) {
      element.scrollTop = element.scrollHeight;
    }
  }, [messages]);

  async function loadOlder() {
    if (messages.length === 0) return;
    try {
      await refresh(messages[0].id);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function sendMessage(event) {
    event.preventDefault();
    if (!user || !text.trim() || isSending) return;
    setIsSending(true);
    setError("");
    setFeedback("");
    try {
      const response = await apiRequest(`/matches/${matchId}/chat`, {
        method: "POST",
        body: JSON.stringify({ text: text.trim() }),
      });
      setMessages((current) =>
        current.some((message) => message.id === response.message.id)
          ? current
          : [...current, response.message].slice(-MAX_RENDERED_MESSAGES),
      );
      setText("");
      setFeedback("Message sent");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSending(false);
    }
  }

  return (
    <section className="panel chat-panel" aria-labelledby="chat-heading">
      <div className="section-heading">
        <div>
          <p className="panel-label"><MessageCircle size={13} /> Fan zone</p>
          <h2 id="chat-heading">Match chat</h2>
        </div>
        <span className={`window-open-chip chat-status-${connectionStatus}`}>
          {connectionStatus === "live"
            ? "Live"
            : connectionStatus === "offline"
              ? "Offline"
              : connectionStatus === "catching_up"
                ? "Catching up"
                : "Reconnecting"}
        </span>
      </div>
      {error && <ErrorState message={error} />}
      {isLoading ? (
        <LoadingState label="Loading match chat" />
      ) : (
        <>
          {hasOlder && (
            <button className="chat-load-older" type="button" onClick={loadOlder}>
              Load earlier messages
            </button>
          )}
          <div
            ref={scrollRef}
            className="chat-message-list"
            data-lenis-prevent
            aria-label="Match messages"
            onScroll={(event) => {
              const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
              if (scrollHeight - scrollTop - clientHeight < 48) setNewMessages(0);
            }}
          >
            {messages.length === 0 ? (
              <p className="chat-empty">No messages yet. Start the conversation.</p>
            ) : (
              <ol>
                {messages.map((message) => (
                  <li className={`chat-message${message.userId === user?.id ? " is-own-message" : ""}`} key={message.id}>
                    <span className="fan-avatar" aria-hidden="true">{initials(message.name)}</span>
                    <div className="chat-message-content">
                      <div className="chat-message-meta">
                        <strong>{message.name}</strong>
                        <time dateTime={message.createdAt}>{timeLabel(message.createdAt)}</time>
                      </div>
                      <p>{message.text}</p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
          {newMessages > 0 && (
            <button
              type="button"
              className="chat-new-messages"
              onClick={() => {
                wasAtBottom.current = true;
                scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
                setNewMessages(0);
              }}
            >
              {newMessages} new message{newMessages === 1 ? "" : "s"}
            </button>
          )}
          {user ? (
            <form className="chat-compose" onSubmit={sendMessage}>
              <label className="sr-only" htmlFor={`chat-message-${matchId}`}>Your message</label>
              <textarea
                id={`chat-message-${matchId}`}
                value={text}
                maxLength={MAX_LENGTH}
                rows={2}
                placeholder="Keep it friendly…"
                onChange={(event) => setText(event.target.value)}
              />
              <div className="chat-compose-footer">
                <span aria-live="polite">{text.length}/{MAX_LENGTH} characters</span>
                <button className="button button-primary" type="submit" disabled={!text.trim() || isSending}>
                  <Send size={15} /> {isSending ? "Sending…" : "Send"}
                </button>
              </div>
              {feedback && <span className="chat-feedback" role="status">{feedback}</span>}
            </form>
          ) : (
            <p className="prediction-signin"><Link className="button button-primary" to="/login">Sign in to chat</Link></p>
          )}
        </>
      )}
    </section>
  );
}
