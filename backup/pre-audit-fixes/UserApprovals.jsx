import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import api from "../../services/api";
import "./UserApprovals.css";

const formatDate = value => {
  if (!value) return "—";
  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString(undefined, {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
};

export default function UserApprovals() {
  const [requests, setRequests] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [processing, setProcessing] = useState(null);
  const [selected, setSelected] = useState(null);
  const [decision, setDecision] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const modalRef = useRef(null);

  const loadRequests = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);

    setError("");

    try {
      const response = await api.get("/admin/pending-employees");
      setRequests(response.data.employees || []);
    } catch (err) {
      setError(
        err.response?.data?.message ||
        "Unable to load registration requests."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  // Manage keyboard focus when the decision modal opens and closes.
  useEffect(() => {
    if (!selected) return undefined;

    const previouslyFocused = document.activeElement;

    modalRef.current?.focus();

    return () => {
      if (previouslyFocused?.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [selected]);

  const filteredRequests = useMemo(() => {
    const term = search.trim().toLowerCase();

    if (!term) return requests;

    return requests.filter(person =>
      [person.full_name, person.email, person.phone]
        .filter(Boolean)
        .some(value => String(value).toLowerCase().includes(term))
    );
  }, [requests, search]);

  const openDecision = (person, action) => {
    setSelected(person);
    setDecision(action);
    setReason("");
    setError("");
    setNotice("");
  };

  const closeDecision = () => {
    if (processing !== null) return;

    setSelected(null);
    setDecision("");
    setReason("");
  };

  const handleModalKeyDown = event => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeDecision();
      return;
    }

    if (event.key !== "Tab") return;

    const focusable = modalRef.current?.querySelectorAll(
      'button:not(:disabled), textarea:not(:disabled), input:not(:disabled), select:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'
    );

    if (!focusable?.length) {
      event.preventDefault();
      modalRef.current?.focus();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    if (event.shiftKey) {
      if (
        document.activeElement === first ||
        document.activeElement === modalRef.current
      ) {
        event.preventDefault();
        last.focus();
      }
    } else if (
      document.activeElement === last ||
      document.activeElement === modalRef.current
    ) {
      event.preventDefault();
      first.focus();
    }
  };

  const submitDecision = async () => {
    if (!selected || !decision || processing !== null) return;

    if (decision === "reject" && reason.trim().length > 500) {
      setError("The explanation must be 500 characters or fewer.");
      return;
    }

    const userId = selected.id;
    setProcessing(userId);
    setError("");
    setNotice("");

    try {
      const endpoint = decision === "approve"
        ? `/admin/approve-employee/${userId}`
        : `/admin/reject-employee/${userId}`;

      await api.put(
        endpoint,
        decision === "reject" ? { reason: reason.trim() } : {}
      );

      window.dispatchEvent(new Event("hn:approvals-updated"));

      setRequests(current =>
        current.filter(person => person.id !== userId)
      );

      setNotice(
        decision === "approve"
          ? `${selected.full_name} has been approved. The account notification has been queued.`
          : `${selected.full_name}'s registration has been rejected.`
      );

      setSelected(null);
      setDecision("");
      setReason("");
    } catch (err) {
      setError(
        err.response?.data?.message ||
        "Unable to process this registration request."
      );
    } finally {
      setProcessing(null);
    }
  };

  return (
    <section className="approval-page">
      <div className="approval-summary">
        <div>
          <span className="approval-eyebrow">REGISTRATION WORKFLOW</span>
          <h2>Employee registration requests</h2>
          <p>
            Review new employee accounts before granting access to the workspace.
          </p>
        </div>

        <div className="approval-count">
          <strong>{requests.length}</strong>
          <span>Pending requests</span>
        </div>
      </div>

      <div className="approval-toolbar">
        <div className="approval-search">
          <span aria-hidden="true">⌕</span>
          <input
            type="search"
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder="Search by name, email or phone..."
            aria-label="Search registration requests"
          />
        </div>

        <button
          type="button"
          className="approval-refresh"
          onClick={() => loadRequests(true)}
          disabled={loading || refreshing}
        >
          <span aria-hidden="true">↻</span>
          {refreshing ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {error && !selected && (
        <div className="approval-alert approval-error" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="approval-alert approval-success" role="status">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="approval-state">
          <span className="approval-loader" />
          <strong>Loading registration requests</strong>
          <p>Retrieving pending employee registrations...</p>
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="approval-state">
          <span className="approval-empty-icon" aria-hidden="true">✓</span>
          <strong>{search ? "No matching requests" : "All caught up"}</strong>
          <p>
            {search
              ? "Try another name, email address or phone number."
              : "There are currently no pending employee registrations."}
          </p>
        </div>
      ) : (
        <div className="approval-list">
          <div className="approval-list-heading">
            <span>REQUEST DETAILS</span>
            <span>
              {filteredRequests.length}{" "}
              {filteredRequests.length === 1 ? "REQUEST" : "REQUESTS"}
            </span>
          </div>

          {filteredRequests.map(person => (
            <article className="approval-card" key={person.id}>
              <div className="approval-person">
                <div className="approval-avatar" aria-hidden="true">
                  {(person.full_name || "U").trim().charAt(0).toUpperCase()}
                </div>

                <div className="approval-person-info">
                  <h3>{person.full_name}</h3>
                  <a href={`mailto:${person.email}`}>{person.email}</a>
                  <span>{person.phone || "Phone number not provided"}</span>
                </div>
              </div>

              <div className="approval-submitted">
                <span>SUBMITTED</span>
                <strong>{formatDate(person.created_at)}</strong>
                <span className="approval-pending">Pending review</span>
              </div>

              <div className="approval-actions">
                <button
                  type="button"
                  className="approval-reject"
                  onClick={() => openDecision(person, "reject")}
                  disabled={processing !== null}
                >
                  Reject
                </button>

                <button
                  type="button"
                  className="approval-approve"
                  onClick={() => openDecision(person, "approve")}
                  disabled={processing !== null}
                >
                  Approve
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {selected && (
        <div
          className="approval-modal-backdrop"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget) closeDecision();
          }}
        >
          <section
            ref={modalRef}
            className="approval-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="approval-modal-title"
            aria-describedby="approval-modal-description"
            tabIndex={-1}
            onKeyDown={handleModalKeyDown}
          >
            <span className="approval-eyebrow">
              CONFIRM REGISTRATION DECISION
            </span>

            <h2 id="approval-modal-title">
              {decision === "approve"
                ? "Approve this employee?"
                : "Reject this registration?"}
            </h2>

            <p id="approval-modal-description">
              {decision === "approve"
                ? `${selected.full_name} will receive an active employee account and an account notification.`
                : `The pending registration submitted by ${selected.full_name} will be marked as rejected.`}
            </p>

            {decision === "reject" && (
              <label className="approval-reason">
                Explanation for the applicant <span>(optional)</span>
                <textarea
                  value={reason}
                  onChange={event => setReason(event.target.value)}
                  maxLength={500}
                  rows={4}
                  placeholder="Add a brief, professional explanation if appropriate..."
                />
                <small>{reason.length}/500 characters</small>
              </label>
            )}

            {error && (
              <div className="approval-alert approval-error" role="alert">
                {error}
              </div>
            )}

            <div className="approval-modal-actions">
              <button
                type="button"
                className="approval-refresh"
                onClick={closeDecision}
                disabled={processing !== null}
              >
                Cancel
              </button>

              <button
                type="button"
                className={
                  decision === "approve"
                    ? "approval-approve"
                    : "approval-reject"
                }
                onClick={submitDecision}
                disabled={processing !== null}
              >
                {processing !== null
                  ? "Processing..."
                  : decision === "approve"
                    ? "Confirm approval"
                    : "Confirm rejection"}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
