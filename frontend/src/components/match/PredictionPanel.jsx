import { useCallback, useEffect, useState } from "react";
import { Check, LockKeyhole, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../../context/useAuth";
import ErrorState from "../common/ErrorState";
import LoadingState from "../common/LoadingState";
import { apiRequest } from "../../services/api";

const buckets = [
  { value: "0-5", title: "0–5 runs", detail: "A quiet over" },
  { value: "6-10", title: "6–10 runs", detail: "A steady over" },
  { value: "11+", title: "11+ runs", detail: "A big over" },
];

function sameWindow(prediction, window) {
  return prediction.cycleId === window.cycleId &&
    prediction.innings === window.innings &&
    prediction.over === window.over;
}

export default function PredictionPanel({ matchId }) {
  const { user } = useAuth();
  const [windowState, setWindowState] = useState(null);
  const [history, setHistory] = useState([]);
  const [selectedBucket, setSelectedBucket] = useState("");
  const [loadedMatchId, setLoadedMatchId] = useState(null);
  const isLoading = loadedMatchId !== matchId;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState("");

  const refresh = useCallback(async () => {
    const requests = [
      apiRequest(`/matches/${matchId}/predictions/window`, { auth: false }),
      user
        ? apiRequest(`/matches/${matchId}/predictions/mine`)
        : Promise.resolve({ predictions: [] }),
    ];
    const [windowResponse, historyResponse] = await Promise.all(requests);
    setWindowState(windowResponse.window);
    setHistory(historyResponse.predictions);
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

  const currentPrediction = windowState
    ? history.find((prediction) => sameWindow(prediction, windowState))
    : null;
  const latestPrediction = history[0] || null;
  const displayPrediction = currentPrediction || latestPrediction;
  const canSubmit = Boolean(
    user &&
    windowState?.isOpen &&
    selectedBucket &&
    !currentPrediction &&
    !isSubmitting,
  );

  async function submitPrediction() {
    if (!canSubmit || isSubmitting) return;
    setIsSubmitting(true);
    setError("");
    setConfirmation("");
    try {
      const response = await apiRequest(`/matches/${matchId}/predictions`, {
        method: "POST",
        body: JSON.stringify({
          innings: windowState.innings,
          over: windowState.over,
          bucket: selectedBucket,
        }),
      });
      setHistory((current) => [response.prediction, ...current]);
      setConfirmation(`Your ${selectedBucket} prediction is saved for over ${windowState.over}.`);
      setSelectedBucket("");
    } catch (requestError) {
      setError(requestError.message);
      if (requestError.status === 409) {
        refresh().catch((refreshError) => setError(refreshError.message));
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="panel prediction-panel" aria-labelledby="prediction-heading">
      <div className="section-heading">
        <div>
          <p className="panel-label"><Sparkles size={13} /> Fan predictions</p>
          <h2 id="prediction-heading">Call the next over</h2>
        </div>
        {windowState?.isOpen && <span className="window-open-chip">Window open</span>}
      </div>
      {isLoading ? (
        <LoadingState label="Loading prediction window" />
      ) : (
        <>
          {error && <ErrorState message={error} />}
          {windowState?.isOpen ? (
            <>
              <p className="prediction-window">
                Innings {windowState.innings} · Over {windowState.over}
                <span>Predictions lock on the first delivery, including wides and no-balls.</span>
              </p>
              <div className="prediction-options" role="group" aria-label="Predicted runs in the over">
                {buckets.map((bucket) => (
                  <button
                    className={`prediction-option${selectedBucket === bucket.value ? " is-selected" : ""}${currentPrediction?.bucket === bucket.value ? " is-saved" : ""}`}
                    key={bucket.value}
                    type="button"
                    aria-pressed={selectedBucket === bucket.value || currentPrediction?.bucket === bucket.value}
                    disabled={Boolean(currentPrediction)}
                    onClick={() => {
                      setSelectedBucket(bucket.value);
                      setConfirmation("");
                    }}
                  >
                    <strong>{bucket.title}</strong>
                    <span>{bucket.detail}</span>
                    {currentPrediction?.bucket === bucket.value && <Check size={16} aria-label="Your saved prediction" />}
                  </button>
                ))}
              </div>
              {user ? (
                <button
                  className="button button-primary prediction-submit"
                  type="button"
                  disabled={!canSubmit}
                  onClick={submitPrediction}
                >
                  {isSubmitting ? "Saving prediction…" : currentPrediction ? "Prediction submitted" : "Submit prediction"}
                </button>
              ) : (
                <p className="prediction-signin">
                  <Link className="button button-primary" to="/login">Sign in to predict</Link>
                </p>
              )}
              {confirmation && <p className="prediction-confirmation" role="status"><Check size={16} />{confirmation}</p>}
            </>
          ) : (
            <div className="prediction-closed" role="status">
              <LockKeyhole size={18} />
              <div>
                <strong>{windowState?.lockReason || "Prediction window closed"}</strong>
                <span>A new window opens when the next innings or over becomes eligible.</span>
              </div>
            </div>
          )}
          {displayPrediction && (
            <div className={`prediction-result prediction-result-${displayPrediction.status}`}>
              <div>
                <span className="result-label">Your latest call</span>
                <strong>Innings {displayPrediction.innings} · Over {displayPrediction.over} · {displayPrediction.bucket}</strong>
                <span>{displayPrediction.status === "pending" ? "Submitted · awaiting over start" : displayPrediction.status === "locked" ? "Locked · over in progress" : displayPrediction.status === "settled" ? `Actual ${displayPrediction.actualRuns} runs (${displayPrediction.actualBucket})` : "Cancelled · over not played"}</span>
              </div>
              {displayPrediction.status === "settled" && <strong className="prediction-points">+{displayPrediction.points} pts</strong>}
            </div>
          )}
          {history.length > 0 && (
            <details className="prediction-history">
              <summary>Prediction history ({history.length})</summary>
              <ul>
                {history.map((prediction) => (
                  <li key={prediction.id}>
                    <span>C{prediction.cycleNumber} · Innings {prediction.innings} · Over {prediction.over}</span>
                    <strong>{prediction.bucket}</strong>
                    <span>{prediction.status === "settled" ? `${prediction.actualRuns} runs · +${prediction.points} pts` : prediction.status}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
