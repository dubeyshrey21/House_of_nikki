import { useCallback, useEffect, useMemo, useState } from "react";
import api from "../../services/api";
import "./Branches.css";

const EMPTY_FORM = { branch_name: "", address: "" };

const REFERENCE_FIELDS = [
  ["employee_count", "Employees"],
  ["holiday_count", "Holidays"],
  ["geofence_count", "Geofences"],
  ["biometric_device_count", "Biometric devices"]
];

const getReferenceTotal = item =>
  REFERENCE_FIELDS.reduce(
    (total, [field]) => total + Number(item[field] || 0),
    0
  );

export default function Branches() {
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [action, setAction] = useState(null);

  const load = useCallback(async () => {

    try {
      const response = await api.get("/branches");
      setItems(response.data.branches || []);
      setError("");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load branches.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  const refreshBranches = () => {
    setLoading(true);
    setError("");
    void load();
  };

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();

    if (!term) return items;

    return items.filter(item =>
      [item.branch_name, item.address, item.status].some(value =>
        String(value || "").toLowerCase().includes(term)
      )
    );
  }, [items, search]);

  const employeeCount = items.reduce(
    (sum, item) => sum + Number(item.employee_count || 0),
    0
  );

  const activeBranches = items.filter(
    item => item.status === "ACTIVE"
  ).length;

  const archivedBranches = items.filter(
    item => item.status === "INACTIVE"
  ).length;

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setError("");
    setModal(true);
  };

  const openEdit = item => {
    setEditing(item);
    setForm({
      branch_name: item.branch_name || "",
      address: item.address || ""
    });
    setError("");
    setModal(true);
  };

  const save = async event => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");

    try {
      const payload = {
        branch_name: form.branch_name.trim(),
        address: form.address.trim()
      };

      if (editing) {
        await api.put(`/branches/${editing.id}`, payload);
        setNotice("Branch updated successfully.");
      } else {
        await api.post("/branches", payload);
        setNotice("Branch created successfully.");
      }

      setModal(false);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || "Unable to save branch.");
    } finally {
      setSaving(false);
    }
  };

  const openAction = (type, item) => {
    setError("");
    setAction({ type, item });
  };

  const executeAction = async () => {
    if (!action) return;

    setActionBusy(true);
    setError("");
    setNotice("");

    try {
      const { type, item } = action;

      if (type === "archive") {
        await api.patch(`/branches/${item.id}/status`, {
          status: "INACTIVE"
        });
        setNotice("Branch archived. Existing records remain preserved.");
      }

      if (type === "restore") {
        await api.patch(`/branches/${item.id}/status`, {
          status: "ACTIVE"
        });
        setNotice("Branch restored and available for new assignments.");
      }

      if (type === "delete") {
        await api.delete(`/branches/${item.id}`);
        setNotice("Branch permanently deleted.");
      }

      setAction(null);
      await load();
    } catch (err) {
      const references = err.response?.data?.references;
      let message =
        err.response?.data?.message || "Unable to complete this action.";

      if (references) {
        const details = REFERENCE_FIELDS
          .filter(([field]) => Number(references[field] || 0) > 0)
          .map(([field, label]) => `${label}: ${references[field]}`);

        if (details.length) {
          message += ` ${details.join(" · ")}`;
        }
      }

      setError(message);
      setAction(null);
      await load();
    } finally {
      setActionBusy(false);
    }
  };

  const actionDetails = action
    ? {
        archive: {
          title: "Archive this branch?",
          description:
            "The branch will no longer be available for new employee assignments. Existing employees and linked records will remain unchanged.",
          confirm: "Archive branch"
        },
        restore: {
          title: "Restore this branch?",
          description:
            "This branch will become active and available for new employee assignments again.",
          confirm: "Restore branch"
        },
        delete: {
          title: "Permanently delete branch?",
          description:
            "This action cannot be undone. The branch can only be deleted when no employee, holiday, geofence or biometric device records reference it.",
          confirm: "Delete permanently"
        }
      }[action.type]
    : null;

  return (
    <section className="branches-page">
      <div className="br-heading">
        <div>
          <span className="br-eyebrow">PEOPLE & ORGANISATION</span>
          <h1>Branches</h1>
          <p>Manage office locations and organisational branch information.</p>
        </div>

        <button className="br-primary" onClick={openCreate}>
          ＋ Add branch
        </button>
      </div>

      {notice && (
        <div className="br-notice" role="status">
          {notice}
          <button onClick={() => setNotice("")}>×</button>
        </div>
      )}

      {error && !modal && (
        <div className="br-error" role="alert">
          {error}
          <button onClick={() => setError("")}>×</button>
        </div>
      )}

      <div className="br-metrics">
        <article>
          <span>Total branches</span>
          <strong>{items.length}</strong>
          <small>Registered office locations</small>
        </article>

        <article>
          <span>Active branches</span>
          <strong>{activeBranches}</strong>
          <small>Available for new assignments</small>
        </article>

        <article>
          <span>Employees assigned</span>
          <strong>{employeeCount}</strong>
          <small>Across active and archived branches</small>
        </article>
      </div>

      <div className="br-status-summary">
        <span>{activeBranches} active</span>
        <span>{archivedBranches} archived</span>
      </div>

      <div className="br-toolbar">
        <div className="br-search">
          <span>⌕</span>
          <input
            maxLength={100}
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder="Search branch name or address..."
          />
        </div>

        <button className="br-refresh" onClick={refreshBranches} disabled={loading}>
          ↻ Refresh
        </button>
      </div>

      <div className="br-table-panel">
        <div className="br-table-heading">
          <div>
            <h2>Branch directory</h2>
            <p>Office locations registered for your organisation</p>
          </div>
          <span>
            {filtered.length} {filtered.length === 1 ? "branch" : "branches"}
          </span>
        </div>

        {loading ? (
          <div className="br-empty">Loading branch records...</div>
        ) : filtered.length === 0 ? (
          <div className="br-empty">
            <strong>No branches found</strong>
            <p>
              {items.length
                ? "Try another search."
                : "Add your first branch to get started."}
            </p>
          </div>
        ) : (
          <div className="br-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>BRANCH</th>
                  <th>STATUS</th>
                  <th>ADDRESS</th>
                  <th>EMPLOYEES</th>
                  <th>ACTIVE EMPLOYEES</th>
                  <th>OTHER RECORDS</th>
                  <th>ACTIONS</th>
                </tr>
              </thead>

              <tbody>
                {filtered.map(item => {
                  const references = getReferenceTotal(item);
                  const otherRecords =
                    Number(item.holiday_count || 0) +
                    Number(item.geofence_count || 0) +
                    Number(item.biometric_device_count || 0);

                  const isActive = item.status === "ACTIVE";

                  return (
                    <tr key={item.id}>
                      <td>
                        <div className="br-name">{item.branch_name}</div>
                        <div className="br-id">Branch ID #{item.id}</div>
                      </td>

                      <td>
                        <span
                          className={`br-status ${
                            isActive ? "is-active" : "is-archived"
                          }`}
                        >
                          {isActive ? "Active" : "Archived"}
                        </span>
                      </td>

                      <td className="br-address">
                        {item.address || "Address not provided"}
                      </td>

                      <td>
                        <span className="br-count">
                          {Number(item.employee_count || 0)}
                        </span>
                      </td>

                      <td>
                        <span className="br-count">
                          {Number(item.active_employee_count || 0)}
                        </span>
                      </td>

                      <td>
                        <span className="br-count">{otherRecords}</span>
                        <div className="br-reference-detail">
                          {Number(item.holiday_count || 0)} holidays ·{" "}
                          {Number(item.geofence_count || 0)} geofences ·{" "}
                          {Number(item.biometric_device_count || 0)} devices
                        </div>
                      </td>

                      <td>
                        <div className="br-actions">
                          <button onClick={() => openEdit(item)}>Edit</button>

                          {isActive ? (
                            <button
                              className="br-action-warning"
                              onClick={() => openAction("archive", item)}
                            >
                              Archive
                            </button>
                          ) : (
                            <button
                              className="br-action-restore"
                              onClick={() => openAction("restore", item)}
                            >
                              Restore
                            </button>
                          )}

                          <button
                            className="br-action-danger"
                            disabled={references > 0}
                            title={
                              references > 0
                                ? "Linked records exist. Archive this branch instead."
                                : "Permanently delete branch"
                            }
                            onClick={() => openAction("delete", item)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="br-footnote">
        Branches with linked records cannot be permanently deleted. Archive
        preserves employee history and other references without making the
        location available for new assignments.
      </div>

      {modal && (
        <div
          className="br-overlay"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !saving) {
              setModal(false);
            }
          }}
        >
          <form className="br-modal" onSubmit={save}>
            <div className="br-modal-head">
              <div>
                <span className="br-eyebrow">ORGANISATION SETUP</span>
                <h2>{editing ? "Edit branch" : "Create branch"}</h2>
                <p>
                  {editing
                    ? "Update office location details."
                    : "Register a new office location."}
                </p>
              </div>

              <button
                type="button"
                className="br-close"
                onClick={() => setModal(false)}
              >
                ×
              </button>
            </div>

            {error && <div className="br-error">{error}</div>}

            <div className="br-form-grid">
              <label>
                Branch name <span>*</span>
                <input
                  required
                  maxLength={150}
                  value={form.branch_name}
                  onChange={event =>
                    setForm({ ...form, branch_name: event.target.value })
                  }
                  placeholder="e.g. House of Nikki Digital - Pune"
                />
              </label>

              <label>
                Branch address
                <textarea
                  rows="4"
                  maxLength={5000}
                  value={form.address}
                  onChange={event =>
                    setForm({ ...form, address: event.target.value })
                  }
                  placeholder="Enter complete office address..."
                />
              </label>
            </div>

            <div className="br-modal-footer">
              <button
                type="button"
                className="br-cancel"
                onClick={() => setModal(false)}
                disabled={saving}
              >
                Cancel
              </button>

              <button className="br-primary" type="submit" disabled={saving}>
                {saving
                  ? "Saving..."
                  : editing
                    ? "Save changes"
                    : "Create branch"}
              </button>
            </div>
          </form>
        </div>
      )}

      {action && actionDetails && (
        <div
          className="br-overlay"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !actionBusy) {
              setAction(null);
            }
          }}
        >
          <div className="br-confirm-modal" role="dialog" aria-modal="true">
            <span className="br-eyebrow">BRANCH MANAGEMENT</span>
            <h2>{actionDetails.title}</h2>
            <p>{actionDetails.description}</p>

            <div className="br-confirm-branch">
              <strong>{action.item.branch_name}</strong>
              <span>Branch ID #{action.item.id}</span>
            </div>

            {action.type === "delete" && (
              <div className="br-delete-warning">
                Permanent deletion is irreversible. All reference checks will
                be performed again by the server before deletion.
              </div>
            )}

            <div className="br-modal-footer">
              <button
                className="br-cancel"
                disabled={actionBusy}
                onClick={() => setAction(null)}
              >
                Cancel
              </button>

              <button
                className={
                  action.type === "delete"
                    ? "br-confirm-danger"
                    : "br-primary"
                }
                disabled={actionBusy}
                onClick={executeAction}
              >
                {actionBusy ? "Please wait..." : actionDetails.confirm}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
