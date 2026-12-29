import { useCallback, useEffect, useMemo, useState } from "react";
import api from "../../services/api";
import "./Departments.css";

const EMPTY_FORM = {
  department_name: "",
  department_code: "",
  description: "",
  head_employee_id: ""
};

function Status({ value }) {
  return <span className={`dept-status ${value === "ACTIVE" ? "is-active" : "is-inactive"}`}>
    <span />{value === "ACTIVE" ? "Active" : "Inactive"}
  </span>;
}

export default function Departments() {
  const [departments, setDepartments] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionBusyId, setActionBusyId] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const loadDepartments = useCallback(async () => {
    try {
      const response = await api.get("/departments");
      setDepartments(response.data.departments || []);
      setError("");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load departments. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadDepartments();
    });
    api.get("/departments/options")
      .then(response => setEmployees(response.data.employees || []))
      .catch(() => setEmployees([]));
    return () => {
      active = false;
    };
  }, [loadDepartments]);

  const refreshDepartments = () => {
    setLoading(true);
    setError("");
    void loadDepartments();
  };

  const filtered = useMemo(() => departments.filter(item => {
    const term = search.trim().toLowerCase();
    const matchesSearch = !term || [
      item.department_name, item.department_code, item.description, item.head_name
    ].some(value => String(value || "").toLowerCase().includes(term));
    const matchesStatus = filter === "ALL" || item.status === filter;
    return matchesSearch && matchesStatus;
  }), [departments, search, filter]);

  const activeCount = departments.filter(item => item.status === "ACTIVE").length;
  const employeeCount = departments.reduce((sum, item) => sum + Number(item.employee_count || 0), 0);
  const designationCount = departments.reduce((sum, item) => sum + Number(item.designation_count || 0), 0);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setError("");
    setModal(true);
  };

  const openEdit = item => {
    setEditing(item);
    setForm({
      department_name: item.department_name || "",
      department_code: item.department_code || "",
      description: item.description || "",
      head_employee_id: item.head_employee_id ? String(item.head_employee_id) : ""
    });
    setError("");
    setModal(true);
  };

  const saveDepartment = async event => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    const payload = {
      ...form,
      department_name: form.department_name.trim(),
      department_code: form.department_code.trim().toUpperCase(),
      head_employee_id: form.head_employee_id || null
    };
    try {
      if (editing) {
        await api.put(`/departments/${editing.id}`, payload);
        setNotice("Department details updated successfully.");
      } else {
        await api.post("/departments", payload);
        setNotice("New department created successfully.");
      }
      setModal(false);
      await loadDepartments();
    } catch (err) {
      setError(err.response?.data?.message || "Unable to save the department. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async item => {
    if (actionBusyId !== null) return;
    const next = item.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    const confirmed = window.confirm(
      next === "INACTIVE"
        ? `Deactivate ${item.department_name}? Departments with active or probation employees cannot be deactivated.`
        : `Reactivate ${item.department_name}?`
    );
    if (!confirmed) return;
    setActionBusyId(item.id); setError(""); setNotice("");
    try {
      const response = await api.patch(`/departments/${item.id}/status`, { status: next });
      setNotice(response.data.message || "Department status updated.");
      await loadDepartments();
    } catch (err) {
      setError(err.response?.data?.message || "Unable to update department status. Please try again.");
    } finally { setActionBusyId(null); }
  };

  return (
    <section className="departments-page">
      <div className="dept-visual-banner">
        <div className="dept-visual-copy">
          <span>PEOPLE · STRUCTURE · PROGRESS</span>
          <h2>Great organisations are built around great teams.</h2>
          <p>Bring clarity to responsibilities, leadership and the way your people work together.</p>
        </div>
        <div className="dept-visual-caption">ORGANISATION & CULTURE</div>
      </div>
      <div className="dept-heading">
        <div>
          <span className="dept-eyebrow">PEOPLE & ORGANISATION</span>
          <h1>Departments</h1>
          <p>Manage your organisation structure, department ownership and workforce distribution.</p>
        </div>
        <button className="dept-primary" onClick={openCreate}>＋ Add department</button>
      </div>

      {notice && <div className="dept-notice" role="status">{notice}<button onClick={() => setNotice("")}>×</button></div>}
      {error && !modal && <div className="dept-error" role="alert">{error}<button onClick={() => setError("")}>×</button></div>}

      <div className="dept-metrics">
        <article><span>Total departments</span><strong>{departments.length}</strong><small>Registered in this workspace</small></article>
        <article><span>Active departments</span><strong>{activeCount}</strong><small>Currently operational</small></article>
        <article><span>Employees mapped</span><strong>{employeeCount}</strong><small>Across listed departments</small></article>
        <article><span>Designations</span><strong>{designationCount}</strong><small>Configured job titles</small></article>
      </div>

      <div className="dept-toolbar">
        <div className="dept-search"><span>⌕</span><input maxLength={100} value={search} onChange={e => setSearch(e.target.value)} placeholder="Search departments, codes or department heads..." /></div>
        <select value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filter departments by status">
          <option value="ALL">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
        </select>
        <button className="dept-refresh" onClick={refreshDepartments} disabled={loading}>↻ Refresh</button>
      </div>

      <div className="dept-table-panel">
        <div className="dept-table-heading">
          <div><h2>Department directory</h2><p>Verified records from your organisation database</p></div>
          <span>{filtered.length} {filtered.length === 1 ? "department" : "departments"}</span>
        </div>
        {loading ? <div className="dept-empty">Loading department records...</div> :
          filtered.length === 0 ? <div className="dept-empty"><strong>No departments found</strong><p>{departments.length ? "Try adjusting your search or filters." : "Add your first department to get started."}</p></div> :
          <div className="dept-table-wrap">
            <table>
              <thead><tr>
                <th>DEPARTMENT</th><th>DEPARTMENT HEAD</th><th>EMPLOYEES</th><th>DESIGNATIONS</th><th>STATUS</th><th>ACTIONS</th>
              </tr></thead>
              <tbody>
                {filtered.map(item => <tr key={item.id}>
                  <td><div className="dept-name">{item.department_name}</div><div className="dept-code">{item.department_code}</div>{item.description && <div className="dept-description">{item.description}</div>}</td>
                  <td>{item.head_name ? <><strong className="dept-head-name">{item.head_name}</strong><small className="dept-head-code">{item.head_employee_code}</small></> : <span className="dept-muted">Not assigned</span>}</td>
                  <td><span className="dept-count">{item.employee_count}</span></td>
                  <td><span className="dept-count">{item.designation_count}</span></td>
                  <td><Status value={item.status} /></td>
                  <td><div className="dept-actions"><button onClick={() => openEdit(item)}>Edit</button><button disabled={actionBusyId === item.id || actionBusyId !== null} className={item.status === "ACTIVE" ? "dept-deactivate" : "dept-activate"} onClick={() => changeStatus(item)}>{item.status === "ACTIVE" ? "Deactivate" : "Activate"}</button></div></td>
                </tr>)}
              </tbody>
            </table>
          </div>}
      </div>

      <div className="dept-footnote"><span>ⓘ</span> Departments with active or probation employees cannot be deactivated. Existing employee records are always preserved.</div>

      {modal && <div className="dept-overlay" onMouseDown={event => { if (event.target === event.currentTarget && !saving) setModal(false); }}>
        <form className="dept-modal" onSubmit={saveDepartment}>
          <div className="dept-modal-head"><div><span className="dept-eyebrow">ORGANISATION SETUP</span><h2>{editing ? "Edit department" : "Create department"}</h2><p>{editing ? "Update department information and ownership." : "Add a new department to your organisation."}</p></div><button type="button" className="dept-close" onClick={() => setModal(false)}>×</button></div>
          {error && <div className="dept-error">{error}</div>}
          <div className="dept-form-grid">
            <label>Department name <span>*</span><input required maxLength={150} value={form.department_name} onChange={e => setForm({ ...form, department_name: e.target.value })} placeholder="e.g. Human Resources" /></label>
            <label>Department code <span>*</span><input required maxLength={30} value={form.department_code} onChange={e => setForm({ ...form, department_code: e.target.value.toUpperCase() })} placeholder="e.g. HR" /></label>
            <label className="dept-full">Department head<select value={form.head_employee_id} onChange={e => setForm({ ...form, head_employee_id: e.target.value })}><option value="">Not assigned</option>{employees.map(person => <option key={person.id} value={person.id}>{person.full_name} · {person.employee_code}</option>)}</select><small>Only active and probation employees are available.</small></label>
            <label className="dept-full">Description<textarea rows="4" maxLength={5000} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="Describe the department's responsibilities..." /></label>
          </div>
          <div className="dept-modal-footer"><button type="button" className="dept-cancel" onClick={() => setModal(false)} disabled={saving}>Cancel</button><button className="dept-primary" type="submit" disabled={saving}>{saving ? "Saving..." : editing ? "Save changes" : "Create department"}</button></div>
        </form>
      </div>}
    </section>
  );
}
