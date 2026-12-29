import { useCallback, useEffect, useMemo, useState } from "react";
import api from "../../services/api";
import "./Designations.css";

const EMPTY_FORM = { designation_name: "", department_id: "", description: "" };

function Status({ value }) {
  return <span className={`des-status ${value === "ACTIVE" ? "is-active" : "is-inactive"}`}>
    <span />{value === "ACTIVE" ? "Active" : "Inactive"}
  </span>;
}

export default function Designations() {
  const [items, setItems] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [search, setSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionBusyId, setActionBusyId] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const load = useCallback(async () => {
    try {
      const response = await api.get("/designations");
      setItems(response.data.designations || []);
      setError("");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load designations.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void load();
    });
    api.get("/designations/options")
      .then(response => setDepartments(response.data.departments || []))
      .catch(err => setError(err.response?.data?.message || "Unable to load departments."));
    return () => {
      active = false;
    };
  }, [load]);

  const refreshDesignations = () => {
    setLoading(true);
    setError("");
    void load();
  };

  const filtered = useMemo(() => items.filter(item => {
    const term = search.trim().toLowerCase();
    const matchesSearch = !term || [
      item.designation_name, item.department_name, item.description
    ].some(value => String(value || "").toLowerCase().includes(term));
    return matchesSearch &&
      (departmentFilter === "ALL" || String(item.department_id) === departmentFilter) &&
      (statusFilter === "ALL" || item.status === statusFilter);
  }), [items, search, departmentFilter, statusFilter]);

  const activeCount = items.filter(item => item.status === "ACTIVE").length;
  const employeeCount = items.reduce((sum, item) => sum + Number(item.employee_count || 0), 0);

  const openCreate = () => {
    setEditing(null);
    setForm({ ...EMPTY_FORM, department_id: departments[0] ? String(departments[0].id) : "" });
    setError("");
    setModal(true);
  };

  const openEdit = item => {
    setEditing(item);
    setForm({
      designation_name: item.designation_name || "",
      department_id: String(item.department_id),
      description: item.description || ""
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
        ...form,
        designation_name: form.designation_name.trim(),
        department_id: form.department_id
      };
      if (editing) {
        await api.put(`/designations/${editing.id}`, payload);
        setNotice("Designation updated successfully.");
      } else {
        await api.post("/designations", payload);
        setNotice("Designation created successfully.");
      }
      setModal(false);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || "Unable to save designation.");
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async item => {
    if (actionBusyId !== null) return;
    const next = item.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    if (!window.confirm(
      next === "INACTIVE"
        ? `Deactivate ${item.designation_name}? Active or probation employees must be reassigned first.`
        : `Reactivate ${item.designation_name}?`
    )) return;
    setActionBusyId(item.id); setError(""); setNotice("");
    try {
      const response = await api.patch(`/designations/${item.id}/status`, { status: next });
      setNotice(response.data.message || "Designation status updated.");
      await load();
    } catch (err) {
      setError(err.response?.data?.message || "Unable to update designation status.");
    } finally { setActionBusyId(null); }
  };

  return (
    <section className="designations-page">
      <div className="des-visual-banner">
        <div className="des-visual-copy">
          <span>PEOPLE · LEADERSHIP · OPPORTUNITY</span>
          <h2>Every role contributes to a stronger organisation.</h2>
          <p>Define clear responsibilities and connect every position to the right department.</p>
        </div>
        <div className="des-visual-caption">ROLES & RESPONSIBILITIES</div>
      </div>
      <div className="des-heading">
        <div>
          <span className="des-eyebrow">PEOPLE & ORGANISATION</span>
          <h1>Designations</h1>
          <p>Manage job titles, department mapping and organisational roles.</p>
        </div>
        <button className="des-primary" onClick={openCreate} disabled={!departments.length}>＋ Add designation</button>
      </div>

      {notice && <div className="des-notice" role="status">{notice}<button onClick={() => setNotice("")}>×</button></div>}
      {error && !modal && <div className="des-error" role="alert">{error}<button onClick={() => setError("")}>×</button></div>}

      <div className="des-metrics">
        <article><span>Total designations</span><strong>{items.length}</strong><small>Registered job titles</small></article>
        <article><span>Active designations</span><strong>{activeCount}</strong><small>Available for assignment</small></article>
        <article><span>Employees mapped</span><strong>{employeeCount}</strong><small>Across listed designations</small></article>
        <article><span>Departments</span><strong>{departments.length}</strong><small>Active departments</small></article>
      </div>

      <div className="des-toolbar">
        <div className="des-search"><span>⌕</span><input maxLength={100} value={search} onChange={e => setSearch(e.target.value)} placeholder="Search job titles or departments..." /></div>
        <select value={departmentFilter} onChange={e => setDepartmentFilter(e.target.value)} aria-label="Filter by department">
          <option value="ALL">All departments</option>
          {departments.map(dep => <option key={dep.id} value={dep.id}>{dep.department_name}</option>)}
        </select>
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Filter by status">
          <option value="ALL">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option>
        </select>
        <button className="des-refresh" onClick={refreshDesignations} disabled={loading}>↻ Refresh</button>
      </div>

      <div className="des-table-panel">
        <div className="des-table-heading">
          <div><h2>Designation directory</h2><p>Job titles configured across your organisation</p></div>
          <span>{filtered.length} {filtered.length === 1 ? "designation" : "designations"}</span>
        </div>
        {loading ? <div className="des-empty">Loading designation records...</div> :
          filtered.length === 0 ? <div className="des-empty"><strong>No designations found</strong><p>{items.length ? "Try adjusting your search or filters." : "Add your first designation to get started."}</p></div> :
          <div className="des-table-wrap">
            <table>
              <thead><tr><th>DESIGNATION</th><th>DEPARTMENT</th><th>EMPLOYEES</th><th>STATUS</th><th>ACTIONS</th></tr></thead>
              <tbody>{filtered.map(item => <tr key={item.id}>
                <td><div className="des-name">{item.designation_name}</div>{item.description && <div className="des-description">{item.description}</div>}</td>
                <td>{item.department_name}</td>
                <td><span className="des-count">{item.employee_count}</span></td>
                <td><Status value={item.status} /></td>
                <td><div className="des-actions">
                  <button onClick={() => openEdit(item)}>Edit</button>
                  <button disabled={actionBusyId === item.id || actionBusyId !== null} className={item.status === "ACTIVE" ? "des-deactivate" : "des-activate"} onClick={() => changeStatus(item)}>{item.status === "ACTIVE" ? "Deactivate" : "Activate"}</button>
                </div></td>
              </tr>)}</tbody>
            </table>
          </div>}
      </div>

      <div className="des-footnote">ⓘ Designations assigned to active or probation employees cannot be deactivated. Employee records are preserved.</div>

      {modal && <div className="des-overlay" onMouseDown={event => { if (event.target === event.currentTarget && !saving) setModal(false); }}>
        <form className="des-modal" onSubmit={save}>
          <div className="des-modal-head">
            <div><span className="des-eyebrow">ORGANISATION SETUP</span><h2>{editing ? "Edit designation" : "Create designation"}</h2><p>{editing ? "Update job title and department mapping." : "Add a job title to an active department."}</p></div>
            <button type="button" className="des-close" onClick={() => setModal(false)}>×</button>
          </div>
          {error && <div className="des-error">{error}</div>}
          <div className="des-form-grid">
            <label>Designation name <span>*</span><input required maxLength={100} value={form.designation_name} onChange={e => setForm({ ...form, designation_name: e.target.value })} placeholder="e.g. Senior Software Developer" /></label>
            <label>Department <span>*</span><select required value={form.department_id} onChange={e => setForm({ ...form, department_id: e.target.value })}><option value="">Select department</option>{departments.map(dep => <option key={dep.id} value={dep.id}>{dep.department_name}</option>)}</select></label>
            <label className="des-full">Description<textarea rows="4" maxLength={5000} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="Describe the responsibilities of this designation..." /></label>
          </div>
          <div className="des-modal-footer"><button type="button" className="des-cancel" onClick={() => setModal(false)} disabled={saving}>Cancel</button><button className="des-primary" type="submit" disabled={saving || !departments.length}>{saving ? "Saving..." : editing ? "Save changes" : "Create designation"}</button></div>
        </form>
      </div>}
    </section>
  );
}
