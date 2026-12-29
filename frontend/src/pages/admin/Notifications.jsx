import { useCallback, useEffect, useMemo, useState } from "react";
import api from "../../services/api";
import { useDateTime } from "../../context/useDateTime";
import "./NotificationsExperience.css";

const FILTERS = [
  { id: "all", label: "All activity" },
  { id: "unread", label: "Unread" },
  { id: "read", label: "Read" },
];

const safeType = (value) => String(value || "update").toLowerCase().replace(/[^a-z0-9_-]/g, "");

export default function Notifications({ onUnreadChange }) {
  const { formatDateTime } = useDateTime();
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({ total: 0, unread: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const [filter, setFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [sortOrder, setSortOrder] = useState("newest");
  const [search, setSearch] = useState("");

  const load = useCallback(async (showLoader = false) => {
    if (showLoader) setRefreshing(true);
    try {
      const response = await api.get("/notifications");
      const data = Array.isArray(response.data?.data) ? response.data.data : [];
      const responseCounts = response.data?.counts || {};
      const unread = data.filter((item) => !item.read_at).length;
      const nextCounts = {
        total: Number(responseCounts.total ?? data.length),
        unread: Number(responseCounts.unread ?? unread),
      };
      setItems(data);
      setCounts(nextCounts);
      onUnreadChange?.(nextCounts.unread);
      setError("");
      setSelected((current) => current ? (data.find((item) => item.id === current.id) || null) : null);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load notifications. Please try again.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [onUnreadChange]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  useEffect(() => {
    if (!selected) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selected]);

  const updateUnreadCount = useCallback((nextItems) => {
    const unread = nextItems.filter((item) => !item.read_at).length;
    setCounts((current) => ({ ...current, total: Math.max(current.total, nextItems.length), unread }));
    onUnreadChange?.(unread);
  }, [onUnreadChange]);

  const markOneAsRead = async (item) => {
    if (item.read_at) {
      setSelected(item);
      return;
    }
    try {
      await api.patch(`/notifications/${item.id}/read`);
      const readAt = new Date().toISOString();
      const nextItems = items.map((row) => row.id === item.id ? { ...row, read_at: readAt } : row);
      setItems(nextItems);
      updateUnreadCount(nextItems);
      setSelected({ ...item, read_at: readAt });
      setError("");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to mark this notification as read.");
    }
  };

  const markAllAsRead = async () => {
    if (counts.unread === 0 || bulkUpdating) return;
    setBulkUpdating(true);
    setError("");
    try {
      await api.patch("/notifications/read-all");
      const readAt = new Date().toISOString();
      const nextItems = items.map((item) =>
        item.read_at ? item : { ...item, read_at: readAt }
      );
      setItems(nextItems);
      updateUnreadCount(nextItems);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to mark all notifications as read. Please retry.");
    } finally {
      setBulkUpdating(false);
    }
  };

  const availableTypes = useMemo(() => {
    return [...new Set(items.map((item) => String(item.notification_type || "Update")))]
      .sort((a, b) => a.localeCompare(b));
  }, [items]);

  const visibleItems = useMemo(() => {
    const query = search.trim().toLowerCase();
    return items
      .filter((item) => {
        if (filter === "unread" && item.read_at) return false;
        if (filter === "read" && !item.read_at) return false;
        if (typeFilter !== "all" && String(item.notification_type || "Update") !== typeFilter) return false;
        if (!query) return true;
        return [item.title, item.message, item.notification_type]
          .some((value) => String(value || "").toLowerCase().includes(query));
      })
      .sort((a, b) => {
        const delta = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        return sortOrder === "oldest" ? delta : -delta;
      });
  }, [items, filter, typeFilter, search, sortOrder]);

  const formatTime = (value) => {
    try {
      return formatDateTime(value);
    } catch {
      return value ? new Date(value).toLocaleString() : "Date unavailable";
    }
  };

  return (
    <section className="communications-page hn-notifications" aria-labelledby="hn-notifications-title">
      <header className="hn-notifications-hero">
        <div>
          <span className="hn-notifications-eyebrow">WORKSPACE / UPDATES</span>
          <h2 id="hn-notifications-title">Notification Centre</h2>
          <p>Keep track of important organisation updates and actions.</p>
        </div>
        <div className="hn-notifications-hero-count" aria-label={`${counts.unread} unread notifications`}>
          <strong>{counts.unread}</strong>
          <span>UNREAD</span>
        </div>
      </header>

      <div className="hn-notifications-summary" aria-label="Notification summary">
        <div className="hn-notifications-stat">
          <span>Total updates</span>
          <strong>{counts.total}</strong>
        </div>
        <div className="hn-notifications-stat">
          <span>Unread</span>
          <strong>{counts.unread}</strong>
        </div>
        <div className="hn-notifications-stat">
          <span>Read</span>
          <strong>{Math.max(0, counts.total - counts.unread)}</strong>
        </div>
      </div>

      <div className="hn-notifications-toolbar">
        <div className="hn-notifications-toolbar-copy">
          <h3>Recent activity</h3>
          <p>Search, filter and review your notifications.</p>
        </div>
        <div className="hn-notifications-actions">
          <button type="button" className="hn-notifications-button hn-notifications-button-secondary"
            onClick={() => void load(true)} disabled={refreshing || loading}>
            <span aria-hidden="true">↻</span> {refreshing ? "Refreshing…" : "Refresh"}
          </button>
          <button type="button" className="hn-notifications-button hn-notifications-button-primary"
            onClick={markAllAsRead} disabled={counts.unread === 0 || bulkUpdating || loading}>
            {bulkUpdating ? "Updating…" : "Mark all as read"}
          </button>
        </div>
      </div>

      <div className="hn-notifications-controls">
        <div className="hn-notifications-tabs" role="tablist" aria-label="Filter notifications">
          {FILTERS.map((item) => (
            <button key={item.id} type="button" role="tab"
              aria-selected={filter === item.id}
              className={`hn-notifications-tab ${filter === item.id ? "is-active" : ""}`}
              onClick={() => setFilter(item.id)}>
              {item.label}
              {item.id === "unread" && <span>{counts.unread}</span>}
            </button>
          ))}
        </div>
        <div className="hn-notifications-filter-row">
          <label className="hn-notifications-search">
            <span className="hn-notifications-search-icon" aria-hidden="true">⌕</span>
            <span className="hn-sr-only">Search notifications</span>
            <input value={search} onChange={(event) => setSearch(event.target.value)}
              placeholder="Search notifications…" type="search" />
            {search && <button type="button" onClick={() => setSearch("")} aria-label="Clear search">×</button>}
          </label>
          <label className="hn-notifications-select-label">
            <span className="hn-sr-only">Notification type</span>
            <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
              <option value="all">All types</option>
              {availableTypes.map((type) => <option key={type} value={type}>{type}</option>)}
            </select>
          </label>
          <label className="hn-notifications-select-label">
            <span className="hn-sr-only">Sort order</span>
            <select value={sortOrder} onChange={(event) => setSortOrder(event.target.value)}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
        </div>
      </div>

      {error && <div className="hn-notifications-error" role="alert">{error}</div>}

      <div className="hn-notifications-result-line" aria-live="polite">
        <span>{loading ? "Loading updates…" : `${visibleItems.length} of ${items.length} notifications`}</span>
        {(filter !== "all" || typeFilter !== "all" || search) && (
          <button type="button" onClick={() => { setFilter("all"); setTypeFilter("all"); setSearch(""); }}>
            Clear filters
          </button>
        )}
      </div>

      {loading ? (
        <div className="hn-notifications-skeletons" aria-label="Loading notifications">
          {[1, 2, 3].map((item) => <div className="hn-notifications-skeleton" key={item} />)}
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="hn-notifications-empty">
          <span className="hn-notifications-empty-mark" aria-hidden="true">✓</span>
          <strong>{items.length === 0 ? "You're all caught up" : "No matching notifications"}</strong>
          <p>{items.length === 0 ? "New organisation updates will appear here." : "Try changing your filters or search terms."}</p>
          {(filter !== "all" || typeFilter !== "all" || search) && (
            <button type="button" className="hn-notifications-button hn-notifications-button-secondary"
              onClick={() => { setFilter("all"); setTypeFilter("all"); setSearch(""); }}>
              Reset filters
            </button>
          )}
        </div>
      ) : (
        <div className="hn-notifications-list">
          {visibleItems.map((item) => (
            <article key={item.id}
              className={`hn-notification-card ${item.read_at ? "is-read" : "is-unread"}`}>
              <span className={`hn-notification-indicator type-${safeType(item.notification_type)}`} aria-hidden="true" />
              <button type="button" className="hn-notification-main" onClick={() => void markOneAsRead(item)}>
                <span className="hn-notification-topline">
                  <span className="hn-notification-title">{item.title || "Organisation update"}</span>
                  {!item.read_at && <span className="hn-notification-new">UNREAD</span>}
                </span>
                <span className="hn-notification-message">{item.message || "No additional details provided."}</span>
                <span className="hn-notification-meta">
                  <span className={`hn-notification-type type-${safeType(item.notification_type)}`}>
                    {item.notification_type || "Update"}
                  </span>
                  <span>{formatTime(item.created_at)}</span>
                </span>
              </button>
              <div className="hn-notification-card-actions">
                <button type="button" className="hn-notification-view"
                  onClick={() => void markOneAsRead(item)}>View details</button>
                {!item.read_at && (
                  <button type="button" className="hn-notification-mark"
                    onClick={() => void markOneAsRead(item)} aria-label={`Mark ${item.title || "notification"} as read`}>
                    Mark read
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {selected && (
        <div className="hn-notification-modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setSelected(null);
        }}>
          <section className="hn-notification-modal" role="dialog" aria-modal="true"
            aria-labelledby="hn-notification-modal-title">
            <div className="hn-notification-modal-top">
              <span className={`hn-notification-type type-${safeType(selected.notification_type)}`}>
                {selected.notification_type || "Update"}
              </span>
              <button type="button" className="hn-notification-modal-close"
                onClick={() => setSelected(null)} aria-label="Close notification details">×</button>
            </div>
            <h3 id="hn-notification-modal-title">{selected.title || "Organisation update"}</h3>
            <p>{selected.message || "No additional details provided."}</p>
            <footer>
              <span>{formatTime(selected.created_at)}</span>
              <span className={selected.read_at ? "" : "is-unread"}>{selected.read_at ? "Read" : "Unread"}</span>
            </footer>
            <button type="button" className="hn-notifications-button hn-notifications-button-primary"
              onClick={() => setSelected(null)}>Done</button>
          </section>
        </div>
      )}
    </section>
  );
}
