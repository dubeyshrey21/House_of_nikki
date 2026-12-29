
import { useCallback, useEffect, useState } from "react";
import api from "../services/api";
import { useDateTime } from "../context/useDateTime";
import "./SessionHistory.css";

function SessionHistory() {
  const { formatDateTime } = useDateTime();
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadSessions = useCallback(async () => {

    try {
      const response = await api.get("/auth/sessions");
      setSessions(response.data?.sessions || []);
      setError("");
    } catch (err) {
      setError(
        err.response?.data?.message ||
        "Unable to load your login sessions."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadSessions();
    });
    return () => {
      active = false;
    };
  }, [loadSessions]);

  const refreshSessions = () => {
    setLoading(true);
    setError("");
    void loadSessions();
  };

  return (
    <section className="session-history">
      <div className="section-heading">
        <div>
          <h2>Login activity</h2>
          <p>
            Review devices and login activity associated with your account.
          </p>
        </div>

        <button
          type="button"
          className="primary-button"
          onClick={refreshSessions}
          disabled={loading}
        >
          {loading ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="module-placeholder">
          Loading your session history...
        </div>
      ) : sessions.length === 0 ? (
        <div className="module-placeholder">
          <div className="module-placeholder-icon">◷</div>
          <h2>No login history available</h2>
          <p>Your login sessions will appear here.</p>
        </div>
      ) : (
        <div className="session-list">
          {sessions.map((session) => (
            <article
              className="session-card"
              key={session.session_id}
            >
              <div className="session-card-header">
                <div>
                  <strong>
                    {session.device_name || "Unknown device"}
                  </strong>
                  <p>
                    {session.browser_name || "Unknown browser"}
                    {" · "}
                    {session.operating_system || "Unknown operating system"}
                  </p>
                </div>

                <div className="session-badges">
                  {Number(session.is_current) === 1 && (
                    <span className="live-status">
                      Current session
                    </span>
                  )}

                  {Number(session.is_active) === 1 ? (
                    <span className="session-status-active">
                      Active
                    </span>
                  ) : session.revoked_at ? (
                    <span className="session-status-closed">
                      Revoked
                    </span>
                  ) : (
                    <span className="session-status-closed">
                      Closed
                    </span>
                  )}
                </div>
              </div>

              <div className="session-details">
                <div>
                  <span>IP ADDRESS</span>
                  <strong>{session.ip_address || "Unavailable"}</strong>
                </div>

                <div>
                  <span>LOGIN TIME</span>
                  <strong>{formatDateTime(session.login_at)}</strong>
                </div>

                <div>
                  <span>LAST ACTIVITY</span>
                  <strong>{formatDateTime(session.last_activity_at)}</strong>
                </div>

                <div>
                  <span>LOGOUT TIME</span>
                  <strong>{formatDateTime(session.logout_at)}</strong>
                </div>

                <div>
                  <span>LOCATION PERMISSION</span>
                  <strong>
                    {session.login_location_permission || "NOT_ASKED"}
                  </strong>
                </div>
              </div>

              {session.revoked_at && (
                <p className="session-note">
                  Revoked: {formatDateTime(session.revoked_at)}
                </p>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export default SessionHistory;
