import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import api from "../../services/api";
import "./UserApprovals.css";
import "./UserApprovalsExperience.css";

const PAGE_SIZES = [10, 25, 50];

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

const matchesDateRange = (value, range, now) => {
  if (range === "all") return true;
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return false;
  const age = now - timestamp;
  const days = range === "7" ? 7 : 30;
  return age >= 0 && age <= days * 24 * 60 * 60 * 1000;
};

export default function UserApprovals() {
  const [requests, setRequests] = useState([]);
  const [search, setSearch] = useState("");
  const [dateRange, setDateRange] = useState("all");
  const [sortBy, setSortBy] = useState("newest");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [referenceTime] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [processing, setProcessing] = useState(null);
  const [selected, setSelected] = useState(null);
  const [decision, setDecision] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const modalRef = useRef(null);
  const searchRef = useRef(null);

  const loadRequests = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");

    try {
      const response = await api.get("/admin/pending-employees");
      const rows = Array.isArray(response.data?.employees)
        ? response.data.employees
        : [];
      setRequests(rows);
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
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadRequests();
    });
    return () => {
      active = false;
    };
  }, [loadRequests]);

  useEffect(() => {
    if (!selected) return undefined;
    const previouslyFocused = document.activeElement;
    modalRef.current?.focus();
    return () => {
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [selected]);

  useEffect(() => {
    const handleShortcut = event => {
      const target = event.target;
      const isTyping = target instanceof HTMLElement &&
        (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
      if (event.key === "/" && !isTyping && !selected) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [selected]);

  const now = referenceTime;

  const filteredRequests = useMemo(() => {
    const term = search.trim().toLowerCase();
    const rows = requests.filter(person => {
      const matchesSearch = !term || [person.full_name, person.email, person.phone]
        .filter(Boolean)
        .some(value => String(value).toLowerCase().includes(term));
      return matchesSearch && matchesDateRange(person.created_at, dateRange, now);
    });

    rows.sort((a, b) => {
      if (sortBy === "name") {
        return String(a.full_name || "").localeCompare(String(b.full_name || ""));
      }
      const first = new Date(a.created_at).getTime() || 0;
      const second = new Date(b.created_at).getTime() || 0;
      return sortBy === "oldest" ? first - second : second - first;
    });
    return rows;
  }, [requests, search, dateRange, sortBy, now]);

  const recentCount = useMemo(
    () => requests.filter(person => matchesDateRange(person.created_at, "7", now)).length,
    [requests, now]
  );

  const totalPages = Math.max(1, Math.ceil(filteredRequests.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredRequests.slice(start, start + pageSize);
  }, [filteredRequests, currentPage, pageSize]);

  const openDetails = person => {
    setSelected(person);
    setDecision("details");
    setReason("");
    setError("");
    setNotice("");
  };

  const openDecision = action => {
    if (!selected) return;
    setDecision(action);
    setReason("");
    setError("");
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
    if (event.shiftKey && (
      document.activeElement === first || document.activeElement === modalRef.current
    )) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (
      document.activeElement === last || document.activeElement === modalRef.current
    )) {
      event.preventDefault();
      first.focus();
    }
  };

  const submitDecision = async () => {
    if (!selected || !["approve", "reject"].includes(decision) || processing !== null) return;
    if (decision === "reject" && reason.trim().length > 500) {
      setError("The explanation must be 500 characters or fewer.");
      return;
    }

    const userId = selected.id;
    const selectedName = selected.full_name || "This applicant";
    setProcessing(userId);
    setError("");
    setNotice("");

    try {
      const endpoint = decision === "approve"
        ? `/admin/approve-employee/${userId}`
        : `/admin/reject-employee/${userId}`;
      await api.put(endpoint, decision === "reject" ? { reason: reason.trim() } : {});

      window.dispatchEvent(new Event("hn:approvals-updated"));
      setRequests(current => current.filter(person => person.id !== userId));
      setNotice(
        decision === "approve"
          ? `${selectedName} has been approved. The account notification has been queued.`
          : `${selectedName}'s registration has been rejected.`
      );
      setSelected(null);
      setDecision("");
      setReason("");
      setPage(current => Math.min(current, Math.max(1, Math.ceil((filteredRequests.length - 1) / pageSize))));
    } catch (err) {
      setError(
        err.response?.data?.message ||
        "Unable to process this registration request."
      );
    } finally {
      setProcessing(null);
    }
  };

  const resetFilters = () => {
    setSearch("");
    setDateRange("all");
    setSortBy("newest");
    setPage(1);
  };

  const firstVisible = filteredRequests.length === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const lastVisible = Math.min(currentPage * pageSize, filteredRequests.length);

  return (
    <section className="approval-page approval-workflow-page">
      <div className="approval-summary approval-workflow-hero">
        <div>
          <span className="approval-eyebrow">HOUSE OF NIKKI / PEOPLE OPERATIONS</span>
          <h2>Approval Workflow Centre</h2>
          <p>Review employee registration requests before granting workspace access.</p>
        </div>
        <div className="approval-count">
          <strong>{requests.length}</strong>
          <span>Awaiting review</span>
        </div>
      </div>

      <div className="approval-workflow-metrics" aria-label="Approval queue summary">
        <article className="approval-workflow-metric">
          <span className="approval-workflow-metric-icon">◎</span>
          <div><span>Pending requests</span><strong>{requests.length}</strong></div>
        </article>
        <article className="approval-workflow-metric">
          <span className="approval-workflow-metric-icon">◷</span>
          <div><span>Submitted in last 7 days</span><strong>{recentCount}</strong></div>
        </article>
        <article className="approval-workflow-metric">
          <span className="approval-workflow-metric-icon">▤</span>
          <div><span>Matching current filters</span><strong>{filteredRequests.length}</strong></div>
        </article>
      </div>

      <div className="approval-workflow-section-head">
        <div>
          <h3>Registration review queue</h3>
          <p>Each approval or rejection is confirmed individually.</p>
        </div>
        <button
          type="button"
          className="approval-refresh"
          onClick={() => void loadRequests(true)}
          disabled={loading || refreshing}
        >
          <span aria-hidden="true">↻</span>
          {refreshing ? "Refreshing…" : "Refresh queue"}
        </button>
      </div>

      <div className="approval-workflow-toolbar">
        <label className="approval-search">
          <span aria-hidden="true">⌕</span>
          <input
            ref={searchRef}
            type="search"
            value={search}
            onChange={event => { setSearch(event.target.value); setPage(1); }}
            placeholder="Search name, email or phone…"
            aria-label="Search registration requests"
          />
          <kbd>/</kbd>
        </label>

        <label className="approval-workflow-select">
          <span>Submitted</span>
          <select value={dateRange} onChange={event => { setDateRange(event.target.value); setPage(1); }}>
            <option value="all">Any time</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
          </select>
        </label>

        <label className="approval-workflow-select">
          <span>Sort by</span>
          <select value={sortBy} onChange={event => { setSortBy(event.target.value); setPage(1); }}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Name A–Z</option>
          </select>
        </label>
      </div>

      {error && !selected && <div className="approval-alert approval-error" role="alert">{error}</div>}
      {notice && <div className="approval-alert approval-success" role="status">{notice}</div>}

      {loading ? (
        <div className="approval-workflow-skeletons" aria-label="Loading approval queue">
          {[1, 2, 3].map(item => <div className="approval-workflow-skeleton" key={item} />)}
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="approval-state">
          <span className="approval-empty-icon" aria-hidden="true">✓</span>
          <strong>{requests.length === 0 ? "No pending registrations" : "No matching requests"}</strong>
          <p>
            {requests.length === 0
              ? "The registration review queue is clear. New requests will appear here."
              : "Try changing your search or submitted-date filter."}
          </p>
          {(search || dateRange !== "all") && (
            <button type="button" className="approval-refresh" onClick={resetFilters}>Reset filters</button>
          )}
        </div>
      ) : (
        <div className="approval-list approval-workflow-list">
          <div className="approval-list-heading">
            <span>APPLICANT / SUBMISSION DETAILS</span>
            <span>{filteredRequests.length} MATCHING</span>
          </div>
          {pageRows.map(person => (
            <article className="approval-card approval-workflow-card" key={person.id}>
              <div className="approval-person">
                <div className="approval-avatar" aria-hidden="true">
                  {(person.full_name || "U").trim().charAt(0).toUpperCase()}
                </div>
                <div className="approval-person-info">
                  <h3>{person.full_name || "Name not provided"}</h3>
                  <a href={`mailto:${person.email}`}>{person.email || "Email not provided"}</a>
                  <span>{person.phone || "Phone number not provided"}</span>
                </div>
              </div>

              <div className="approval-submitted">
                <span>SUBMITTED</span>
                <strong>{formatDate(person.created_at)}</strong>
                <span className="approval-pending">Pending review</span>
              </div>

              <div className="approval-actions approval-workflow-actions">
                <button
                  type="button"
                  className="approval-workflow-details"
                  onClick={() => openDetails(person)}
                  disabled={processing !== null}
                >
                  Review details
                </button>
              </div>
            </article>
          ))}

          <div className="approval-workflow-pagination">
            <span className="approval-workflow-range">
              Showing <strong>{firstVisible}–{lastVisible}</strong> of <strong>{filteredRequests.length}</strong>
            </span>
            <div className="approval-workflow-page-size">
              <label htmlFor="approval-page-size">Rows</label>
              <select
                id="approval-page-size"
                value={pageSize}
                onChange={event => { setPageSize(Number(event.target.value)); setPage(1); }}
              >
                {PAGE_SIZES.map(size => <option value={size} key={size}>{size}</option>)}
              </select>
            </div>
            <div className="approval-workflow-page-controls" aria-label="Approval queue pages">
              <button type="button" onClick={() => setPage(1)} disabled={currentPage <= 1} aria-label="First page">«</button>
              <button type="button" onClick={() => setPage(currentPage - 1)} disabled={currentPage <= 1} aria-label="Previous page">‹</button>
              <span>Page <strong>{currentPage}</strong> of <strong>{totalPages}</strong></span>
              <button type="button" onClick={() => setPage(currentPage + 1)} disabled={currentPage >= totalPages} aria-label="Next page">›</button>
              <button type="button" onClick={() => setPage(totalPages)} disabled={currentPage >= totalPages} aria-label="Last page">»</button>
            </div>
          </div>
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
            className="approval-modal approval-workflow-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="approval-modal-title"
            aria-describedby="approval-modal-description"
            tabIndex={-1}
            onKeyDown={handleModalKeyDown}
          >
            <div className="approval-workflow-modal-top">
              <span className="approval-eyebrow">
                {decision === "details" ? "APPLICANT REVIEW" : "CONFIRM REGISTRATION DECISION"}
              </span>
              <span className="approval-pending">Pending review</span>
            </div>

            <h2 id="approval-modal-title">
              {decision === "details"
                ? "Registration details"
                : decision === "approve"
                  ? "Approve this employee?"
                  : "Reject this registration?"}
            </h2>
            <p id="approval-modal-description">
              {decision === "details"
                ? "Review the submitted contact details before making an individual decision."
                : decision === "approve"
                  ? `${selected.full_name} will receive an active employee account and an account notification.`
                  : `The pending registration submitted by ${selected.full_name} will be marked as rejected.`}
            </p>

            {decision === "details" ? (
              <dl className="approval-workflow-details-grid">
                <div><dt>Full name</dt><dd>{selected.full_name || "Not provided"}</dd></div>
                <div><dt>Email address</dt><dd>{selected.email || "Not provided"}</dd></div>
                <div><dt>Phone number</dt><dd>{selected.phone || "Not provided"}</dd></div>
                <div><dt>Submitted</dt><dd>{formatDate(selected.created_at)}</dd></div>
              </dl>
            ) : decision === "reject" ? (
              <label className="approval-reason">
                Explanation for the applicant <span>(optional)</span>
                <textarea
                  value={reason}
                  onChange={event => setReason(event.target.value)}
                  maxLength={500}
                  rows={4}
                  placeholder="Add a brief, professional explanation if appropriate…"
                />
                <small>{reason.length}/500 characters</small>
              </label>
            ) : null}

            {error && <div className="approval-alert approval-error" role="alert">{error}</div>}

            <div className="approval-modal-actions">
              <button
                type="button"
                className="approval-refresh"
                onClick={decision === "details" ? closeDecision : () => setDecision("details")}
                disabled={processing !== null}
              >
                {decision === "details" ? "Close" : "Back to details"}
              </button>
              {decision === "details" ? (
                <>
                  <button type="button" className="approval-reject" onClick={() => openDecision("reject")}>
                    Reject
                  </button>
                  <button type="button" className="approval-approve" onClick={() => openDecision("approve")}>
                    Approve
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className={decision === "approve" ? "approval-approve" : "approval-reject"}
                  onClick={() => void submitDecision()}
                  disabled={processing !== null}
                >
                  {processing !== null
                    ? "Processing…"
                    : decision === "approve"
                      ? "Confirm approval"
                      : "Confirm rejection"}
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
