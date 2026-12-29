import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import api from "../../services/api";
import "./SecurityAdmin.css";

const SCOPES = ["ALL", "SELF"];
const STATUSES = ["ACTIVE", "PENDING", "INACTIVE", "REJECTED"];

function Notice({ error, notice }) {
  return <>
    {error && <div className="sec-alert sec-error">{error}</div>}
    {notice && <div className="sec-alert sec-success">{notice}</div>}
  </>;
}

function UsersPanel() {
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [u, r] = await Promise.all([api.get("/admin/security/users"), api.get("/admin/security/roles")]);
      setUsers(u.data.users || []);
      setRoles(r.data.roles || []);
      setDrafts(Object.fromEntries((u.data.users || []).map(x => [x.user_id, {
        role_id: String(x.role_id), data_scope: x.data_scope, account_status: x.account_status
      }])));
    } catch (e) { setError(e.response?.data?.message || "Unable to load users."); }
    finally { setLoading(false); }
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

  const filtered = useMemo(() => users.filter(u =>
    `${u.full_name} ${u.email} ${u.role_name} ${u.employee_code || ""}`.toLowerCase().includes(search.toLowerCase())
  ), [users, search]);

  const updateDraft = (id, key, value) => setDrafts(old => ({ ...old, [id]: { ...old[id], [key]: value } }));

  const save = async id => {
    setSaving(id); setError(""); setNotice("");
    try {
      await api.put(`/admin/security/users/${id}`, drafts[id]);
      setNotice("User access updated successfully.");
      await load();
    } catch (e) { setError(e.response?.data?.message || "Unable to update user."); }
    finally { setSaving(null); }
  };

  return <section className="security-panel">
    <div className="sec-toolbar">
      <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, email or role..." />
      <button className="sec-button" onClick={load}>Refresh</button>
    </div>
    <Notice error={error} notice={notice} />
    {loading ? <p className="sec-empty">Loading user accounts...</p> : <div className="sec-table-wrap">
      <table className="sec-table"><thead><tr>
        <th>User</th><th>Role</th><th>Data scope</th><th>Account status</th><th>Action</th>
      </tr></thead><tbody>
        {filtered.map(u => {
          const isAdministrator = u.role_name === "Administrator";
          const availableRoles = roles.filter(role =>
            role.role_name !== "Administrator" || isAdministrator
          );
          return <tr key={u.user_id}>
            <td><strong>{u.full_name}</strong><small>{u.email}</small>{u.employee_code && <small>{u.employee_code}</small>}{isAdministrator && <small>Protected system Administrator</small>}</td>
            <td><select disabled={isAdministrator} value={drafts[u.user_id]?.role_id || ""} onChange={e => updateDraft(u.user_id, "role_id", e.target.value)}>
              {availableRoles.map(r => <option key={r.id} value={r.id}>{r.role_name}</option>)}
            </select></td>
            <td><select disabled={isAdministrator} value={drafts[u.user_id]?.data_scope || "SELF"} onChange={e => updateDraft(u.user_id, "data_scope", e.target.value)}>
              {SCOPES.map(s => <option key={s}>{s}</option>)}
            </select></td>
            <td><select disabled={isAdministrator} value={drafts[u.user_id]?.account_status || "PENDING"} onChange={e => updateDraft(u.user_id, "account_status", e.target.value)}>
              {STATUSES.map(s => <option key={s}>{s}</option>)}
            </select></td>
            <td>{isAdministrator ? <span className="sec-action-tag">Protected</span> : <button className="sec-button sec-primary" disabled={saving === u.user_id} onClick={() => save(u.user_id)}>{saving === u.user_id ? "Saving..." : "Save"}</button>}</td>
          </tr>;
        })}
        {!filtered.length && <tr><td colSpan="5" className="sec-empty">No user accounts found.</td></tr>}
      </tbody></table>
    </div>}
  </section>;
}

function RolesPanel() {
  const [data, setData] = useState({ roles: [], permissions: [], assignments: [] });
  const [selected, setSelected] = useState("");
  const selectedRef = useRef("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [chosen, setChosen] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await api.get("/admin/security/roles");
      const d = r.data;
      setError("");
      setData(d);
      const preferred = selectedRef.current;
      const id = d.roles?.some(role => String(role.id) === preferred)
        ? preferred
        : String(d.roles?.[0]?.id || "");
      selectedRef.current = id;
      setSelected(id);
      setChosen((d.assignments || []).filter(x => String(x.role_id) === id).map(x => x.permission_code));
    } catch (e) {
      setError(e.response?.data?.message || "Unable to load roles.");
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

  const current = data.roles.find(r => String(r.id) === selected);
  const protectedRole = !current || Boolean(current.is_system) || current.role_name === "Administrator";

  const chooseRole = id => {
    selectedRef.current = id;
    setSelected(id);
    setChosen(data.assignments.filter(x => String(x.role_id) === id).map(x => x.permission_code));
    setError(""); setNotice("");
  };

  const toggle = code => setChosen(old => old.includes(code) ? old.filter(x => x !== code) : [...old, code]);

  const create = async e => {
    e.preventDefault(); setError(""); setNotice(""); setSaving(true);
    try {
      const r = await api.post("/admin/security/roles", { role_name: name, description });
      setName(""); setDescription("");
      setNotice("Custom role created.");
      selectedRef.current = String(r.data.role_id);
      await load();
    } catch (e) { setError(e.response?.data?.message || "Unable to create role."); }
    finally { setSaving(false); }
  };

  const save = async () => {
    if (protectedRole) return;
    setSaving(true); setError(""); setNotice("");
    try {
      await api.put(`/admin/security/roles/${selected}/permissions`, { permissions: chosen });
      setNotice("Role permissions saved.");
      await load();
    } catch (e) { setError(e.response?.data?.message || "Unable to save permissions."); }
    finally { setSaving(false); }
  };

  const grouped = data.permissions.reduce((acc, p) => {
    (acc[p.module_code] ||= []).push(p);
    return acc;
  }, {});

  return <section className="security-panel">
    <div className="sec-roles-editorial">
      <div className="sec-roles-editorial-copy">
        <span>HOUSE OF NIKKI DIGITAL · GOVERNANCE & ACCESS</span>
        <h2>Clear roles. Responsible access.</h2>
        <p>Manage organisational roles and the permissions that define each level of access.</p>
      </div>
    </div>
    <Notice error={error} notice={notice} />
    <div className="sec-role-layout">
      <div className="sec-role-list">
        <h3>Organisation roles</h3>
        {loading ? <p>Loading...</p> : data.roles.map(r => <button key={r.id} className={selected === String(r.id) ? "sec-role-active" : ""} onClick={() => chooseRole(String(r.id))}>
          <strong>{r.role_name}</strong><small>{r.user_count} users {r.is_system ? " · System role" : ""}</small>
        </button>)}
        <form className="sec-create-role" onSubmit={create}>
          <h3>Create custom role</h3>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Role name" minLength="2" maxLength="100" required />
          <input value={description} onChange={e => setDescription(e.target.value)} placeholder="Description (optional)" />
          <button className="sec-button sec-primary" disabled={saving}>{saving ? "Saving..." : "Create role"}</button>
        </form>
      </div>
      <div className="sec-permissions">
        <div className="sec-permission-heading"><div><h3>{current?.role_name || "Select a role"}</h3><p>{protectedRole ? "System role permissions are protected." : "Select the permissions assigned to this role."}</p></div>
          {!protectedRole && <button className="sec-button sec-primary" disabled={saving} onClick={save}>{saving ? "Saving..." : "Save permissions"}</button>}
        </div>
        {Object.entries(grouped).map(([module, items]) => <div className="sec-permission-group" key={module}>
          <h4>{module.toUpperCase()}</h4>
          <div className="sec-permission-grid">{items.map(p => <label key={p.code}>
            <input type="checkbox" checked={chosen.includes(p.code)} disabled={protectedRole} onChange={() => toggle(p.code)} />
            <span><strong>{p.code}</strong><small>{p.permission_name}</small></span>
          </label>)}</div>
        </div>)}
      </div>
    </div>
  </section>;
}

function AuditPanel() {
  const [logs, setLogs] = useState([]);
  const [search, setSearch] = useState("");
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const r = await api.get("/admin/security/audit-logs", { params: { search, action, page, limit: 25 } });
      setLogs(r.data.logs || []);
      setPagination(r.data.pagination || { pages: 1, total: 0 });
    } catch (e) { setError(e.response?.data?.message || "Unable to load audit history."); }
    finally { setLoading(false); }
  }, [search, action, page]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  return <section className="security-panel">
    <div className="sec-toolbar">
      <input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} placeholder="Search user, email or entity..." />
      <input value={action} onChange={e => { setAction(e.target.value); setPage(1); }} placeholder="Filter exact action..." />
      <button className="sec-button" onClick={load}>Refresh</button>
    </div>
    {error && <Notice error={error} />}
    <div className="sec-audit-summary"><strong>{pagination.total} recorded activities</strong><span>Organisation audit trail</span></div>
    {loading ? <p className="sec-empty">Loading audit history...</p> : <div className="sec-table-wrap">
      <table className="sec-table"><thead><tr><th>Date & time</th><th>Performed by</th><th>Action</th><th>Entity</th><th>IP address</th></tr></thead>
        <tbody>{logs.map(log => <tr key={log.id}>
          <td>{log.created_at ? new Date(log.created_at).toLocaleString() : "—"}</td>
          <td><strong>{log.actor_name || "System"}</strong><small>{log.actor_email || ""}</small></td>
          <td><span className="sec-action-tag">{log.action}</span></td>
          <td>{log.entity_type}{log.entity_id ? ` #${log.entity_id}` : ""}</td>
          <td>{log.ip_address || "—"}</td>
        </tr>)}
        {!logs.length && <tr><td colSpan="5" className="sec-empty">No audit records match these filters.</td></tr>}</tbody>
      </table>
    </div>}
    <div className="sec-pagination"><span>Page {page} of {Math.max(1, pagination.pages)}</span>
      <button className="sec-button" disabled={page <= 1 || loading} onClick={() => setPage(p => p - 1)}>Previous</button>
      <button className="sec-button" disabled={page >= pagination.pages || loading} onClick={() => setPage(p => p + 1)}>Next</button>
    </div>
  </section>;
}

export default function SecurityAdmin({ section }) {
  return section === "users" ? <UsersPanel /> : section === "roles" ? <RolesPanel /> : <AuditPanel />;
}
