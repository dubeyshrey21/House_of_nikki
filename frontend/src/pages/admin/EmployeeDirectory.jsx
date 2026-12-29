import { useCallback, useEffect, useMemo, useState } from "react";
import api from "../../services/api";
import { useAuth } from "../../context/useAuth";
import EmployeeProfile from "./EmployeeProfile";
import "./EmployeeDirectoryExperience.css";

const STATUSES = [
  "ACTIVE",
  "PROBATION",
  "NOTICE_PERIOD",
  "RESIGNED",
  "TERMINATED"
];

const TYPES = ["FULL_TIME", "PART_TIME", "CONTRACT", "INTERN"];
const isValidIndianMobile = value => !value || /^[6-9]\d{9}$/.test(value.trim());

const EMPTY_FORM = {
  employee_code: "",
  full_name: "",
  phone: "",
  joining_date: "",
  employment_type: "FULL_TIME",
  employment_status: "ACTIVE",
  branch_id: "",
  department_id: "",
  designation_id: "",
  reporting_manager_id: "",
  account_user_id: ""
};

const EMPTY_OPTIONS = {
  branches: [],
  departments: [],
  designations: [],
  reportingManagers: [],
  loginAccounts: []
};

const styles = {
  page: { display: "grid", gap: 22, color: "#26362f" },
  toolbar: {
    display: "flex", flexWrap: "wrap", gap: 12,
    alignItems: "center", justifyContent: "space-between"
  },
  search: {
    flex: "1 1 260px", maxWidth: 440, minWidth: 180,
    padding: "12px 15px", border: "1px solid #dedfd7",
    borderRadius: 7, background: "#fff", fontSize: 13
  },
  select: {
    padding: "12px 14px", border: "1px solid #dedfd7",
    borderRadius: 7, background: "#fff", fontSize: 13,
    color: "#34453c"
  },
  primary: {
    padding: "12px 19px", border: 0, borderRadius: 6,
    background: "#214b3b", color: "#fff", fontWeight: 600,
    cursor: "pointer"
  },
  panel: {
    background: "#fff", border: "1px solid #e9e8e0",
    borderRadius: 9, overflow: "hidden"
  },
  panelHead: {
    padding: "20px 22px", display: "flex",
    alignItems: "center", justifyContent: "space-between",
    gap: 12, borderBottom: "1px solid #eeede7"
  },
  tableWrap: { width: "100%", overflowX: "auto" },
  table: {
    width: "100%", borderCollapse: "collapse",
    minWidth: 850, fontSize: 13
  },
  th: {
    textAlign: "left", padding: "14px 17px",
    background: "#f8f7f2", color: "#777d73",
    fontSize: 10, letterSpacing: 1,
    fontWeight: 700, whiteSpace: "nowrap"
  },
  td: {
    padding: "15px 17px", borderTop: "1px solid #f0efe9",
    color: "#536057", whiteSpace: "nowrap"
  },
  action: {
    border: "1px solid #dcded5", borderRadius: 5,
    padding: "7px 11px", background: "#fff",
    color: "#345644", cursor: "pointer", fontSize: 12
  },
  muted: { color: "#858b81", fontSize: 12 },
  overlay: {
    position: "fixed", inset: 0, zIndex: 1000,
    background: "rgba(16,30,24,.58)", display: "grid",
    placeItems: "center", padding: 16
  },
  modal: {
    width: "min(760px, 100%)", maxHeight: "90vh",
    overflowY: "auto", background: "#fff",
    borderRadius: 10, boxShadow: "0 20px 70px #0003"
  },
  modalHead: {
    padding: "22px 25px", borderBottom: "1px solid #ecebe5",
    display: "flex", justifyContent: "space-between",
    alignItems: "flex-start", gap: 12
  },
  modalBody: { padding: 25 },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))",
    gap: 17
  },
  field: { display: "grid", gap: 7 },
  label: {
    fontSize: 11, fontWeight: 700,
    color: "#59645b", letterSpacing: ".3px"
  },
  input: {
    width: "100%", boxSizing: "border-box",
    padding: "12px 13px", border: "1px solid #dcded6",
    borderRadius: 6, background: "#fff",
    color: "#293a30", fontSize: 13
  },
  footer: {
    display: "flex", justifyContent: "flex-end",
    gap: 10, paddingTop: 22, marginTop: 22,
    borderTop: "1px solid #eeede7"
  },
  secondary: {
    padding: "11px 17px", border: "1px solid #d8dcd3",
    borderRadius: 6, background: "#fff",
    color: "#48564c", cursor: "pointer"
  },
  sectionTitle: {
    gridColumn: "1 / -1",
    margin: "8px 0 -3px",
    paddingBottom: 10,
    borderBottom: "1px solid #eeede7",
    color: "#345644",
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: ".5px"
  }
};

function label(value) {
  if (!value) return "—";

  return String(value)
    .toLowerCase()
    .split("_")
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function dateValue(value) {
  if (!value) return "";
  return String(value).slice(0, 10);
}

function dateLabel(value) {
  const date = dateValue(value);

  if (!date) return "—";

  const parts = date.split("-");

  if (parts.length !== 3) return "—";

  return `${parts[2]} ${new Date(
    Number(parts[0]),
    Number(parts[1]) - 1
  ).toLocaleString("en-IN", { month: "short" })} ${parts[0]}`;
}

function csvCell(value) {
  let text = String(value ?? "");
  // Prevent spreadsheet formula injection when a CSV is opened in Excel/Sheets.
  let firstNonWhitespace = 0;
  while (firstNonWhitespace < text.length) {
    const code = text.charCodeAt(firstNonWhitespace);
    if (code <= 0x20 || code === 0xfeff) {
      firstNonWhitespace += 1;
    } else {
      break;
    }
  }
  const firstCharacter = text[firstNonWhitespace];
  if (firstCharacter && "=+@-".includes(firstCharacter)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function exportEmployeePage(employees, page) {
  const columns = [
    ["Employee name", "full_name"],
    ["Employee code", "employee_code"],
    ["Phone", "phone"],
    ["Employment type", "employment_type"],
    ["Employment status", "employment_status"],
    ["Joining date", "joining_date"]
  ];
  const csv = "\uFEFF" + [
    columns.map(([heading]) => csvCell(heading)).join(","),
    ...employees.map((employee) => columns
      .map(([, key]) => csvCell(employee[key]))
      .join(","))
  ].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `house-of-nikki-employees-page-${page}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Status({ value }) {
  const color = value === "ACTIVE"
    ? ["#e8f3eb", "#286443"]
    : value === "TERMINATED" || value === "RESIGNED"
      ? ["#f8e9e6", "#984c40"]
      : ["#f5f0df", "#806a32"];

  return (
    <span style={{
      display: "inline-block",
      padding: "5px 9px",
      borderRadius: 20,
      background: color[0],
      color: color[1],
      fontSize: 10,
      fontWeight: 700
    }}>
      {label(value)}
    </span>
  );
}

function Field({
  name,
  title,
  value,
  onChange,
  type = "text",
  options,
  disabled
}) {
  return (
    <div style={styles.field}>
      <label style={styles.label} htmlFor={`employee-${name}`}>
        {title}
      </label>

      {options ? (
        <select
          id={`employee-${name}`}
          name={name}
          value={value}
          onChange={onChange}
          disabled={disabled}
          style={styles.input}
        >
          {options.map(option => (
            <option key={option} value={option}>
              {label(option)}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={`employee-${name}`}
          name={name}
          type={type}
          value={value ?? ""}
          onChange={onChange}
          disabled={disabled}
          style={styles.input}
          maxLength={
            name === "employee_code"
              ? 30
              : name === "full_name"
                ? 150
                : 20
          }
          required={["employee_code", "full_name"].includes(name)}
        />
      )}
    </div>
  );
}

function LookupField({
  name,
  title,
  value,
  onChange,
  options,
  placeholder,
  disabled
}) {
  return (
    <div style={styles.field}>
      <label style={styles.label} htmlFor={`employee-${name}`}>
        {title}
      </label>

      <select
        id={`employee-${name}`}
        name={name}
        value={value}
        onChange={onChange}
        disabled={disabled}
        style={styles.input}
      >
        <option value="">{placeholder || `Select ${title.toLowerCase()}`}</option>

        {options.map(option => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export default function EmployeeDirectory() {
  const { user } = useAuth();

  const canManage =
    (user?.role_name || user?.role) === "Administrator" &&
    user?.data_scope === "ALL";

  const draftKey = `hn_ems_employee_create_draft_${user?.tenant_id || 1}_${user?.id || user?.email || "admin"}`;

  const [employees, setEmployees] = useState([]);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: 10,
    totalPages: 0
  });

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [pageSize, setPageSize] = useState(10);
  const [typeFilter, setTypeFilter] = useState("");
  const [sortBy, setSortBy] = useState("full_name");
  const [sortDirection, setSortDirection] = useState("asc");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [modal, setModal] = useState("");
  const [profileEmployeeId, setProfileEmployeeId] = useState(() => {
    try {
      const saved = sessionStorage.getItem("hn-ems-open-profile");
      return saved && /^\d+$/.test(saved) ? Number(saved) : null;
    } catch {
      return null;
    }
  });
  const [form, setForm] = useState(EMPTY_FORM);
  const [selected, setSelected] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [draftSaved, setDraftSaved] = useState("");

  const [options, setOptions] = useState(EMPTY_OPTIONS);
  const [optionsLoading, setOptionsLoading] = useState(false);

  const loadEmployees = useCallback(async (signal) => {
    setLoading(true);
    setError("");

    try {
      const response = await api.get("/employees", {
        params: {
          page,
          limit: pageSize,
          search: search.trim() || undefined,
          status: status || undefined
        },
        signal
      });

      setEmployees(response.data.data || []);

      setPagination(response.data.pagination || {
        total: 0,
        page: 1,
        limit: pageSize,
        totalPages: 0
      });
    } catch (err) {
      if (err.code === "ERR_CANCELED") return;

      setError(
        err.response?.data?.message ||
        "Unable to load employee records."
      );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [page, pageSize, search, status]);

  useEffect(() => {
    const controller = new AbortController();

    const timer = setTimeout(
      () => loadEmployees(controller.signal),
      250
    );

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadEmployees]);

  const loadFormOptions = async () => {
    setOptionsLoading(true);

    try {
      const response = await api.get("/employees/form-options");

      const data = response.data.data || {};

      setOptions({
        branches: data.branches || [],
        departments: data.departments || [],
        designations: data.designations || [],
        reportingManagers: data.reportingManagers || [],
        loginAccounts: data.loginAccounts || []
      });
    } catch (err) {
      setFormError(
        err.response?.data?.message ||
        "Unable to load employee form options."
      );
    } finally {
      setOptionsLoading(false);
    }
  };

  const openCreate = async () => {
    let savedDraft = null;

    try {
      const stored = localStorage.getItem(draftKey);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed === "object") {
          savedDraft = { ...EMPTY_FORM, ...parsed };
        }
      }
    } catch (error) {
      console.error("Unable to restore employee draft:", error);
    }

    setForm(savedDraft || EMPTY_FORM);
    setDraftSaved(savedDraft ? "Draft restored" : "");
    setSelected(null);
    setFormError("");
    setOptions(EMPTY_OPTIONS);
    setModal("create");

    if (canManage) {
      await loadFormOptions();
    }
  };

  const openEmployee = async (employee, mode) => {
    setFormError("");
    setSelected(employee);
    setModal(mode);

    if (canManage) {
      await loadFormOptions();
    }

    try {
      const response = await api.get(`/employees/${employee.id}`);
      const data = response.data.data;

      setSelected(data);

      setForm({
        employee_code: data.employee_code || "",
        full_name: data.full_name || "",
        phone: data.phone || "",
        joining_date: dateValue(data.joining_date),
        employment_type: data.employment_type || "FULL_TIME",
        employment_status: data.employment_status || "ACTIVE",
        branch_id: data.branch_id ? String(data.branch_id) : "",
        department_id: data.department_id ? String(data.department_id) : "",
        designation_id: data.designation_id ? String(data.designation_id) : "",
        reporting_manager_id: data.reporting_manager_id
          ? String(data.reporting_manager_id)
          : "",
        account_user_id: ""
      });
    } catch (err) {
      setFormError(
        err.response?.data?.message ||
        "Unable to load employee details."
      );
    }
  };

  const updateField = event => {
    const { name, value } = event.target;

    setForm(current => {
      const next = { ...current, [name]: value };

      if (name === "department_id") {
        next.designation_id = "";
      }

      return next;
    });
  };

  const closeModal = () => {
    if (saving) return;

    setModal("");
    setSelected(null);
    setFormError("");
  };

  const departmentOptions = useMemo(
    () => options.departments.map(item => ({
      id: item.id,
      label: item.department_name
    })),
    [options.departments]
  );

  const branchOptions = useMemo(
    () => options.branches.map(item => ({
      id: item.id,
      label: item.branch_name
    })),
    [options.branches]
  );

  const designationOptions = useMemo(
    () => options.designations
      .filter(item => String(item.department_id) === String(form.department_id))
      .map(item => ({
        id: item.id,
        label: item.designation_name
      })),
    [options.designations, form.department_id]
  );

  const managerOptions = useMemo(
    () => options.reportingManagers
      .filter(item => String(item.id) !== String(selected?.id || ""))
      .map(item => ({
        id: item.id,
        label: `${item.full_name} (${item.employee_code})`
      })),
    [options.reportingManagers, selected]
  );

  const lookupName = (items, id, key) => {
    if (!id) return "Not assigned";

    const found = items.find(
      item => String(item.id) === String(id)
    );

    return found ? found[key] : `ID: ${id}`;
  };

  const handleArchiveEmployee = async employee => {
    const confirmed = window.confirm(
      `Archive ${employee.full_name} (${employee.employee_code})? The record will be hidden from the active directory, while historical records are retained.`
    );
    if (!confirmed) return;

    try {
      await api.delete(`/employees/${employee.id}`);
      setSuccess(`${employee.full_name} was archived successfully.`);
      await loadEmployees();
    } catch (error) {
      setError(error.response?.data?.message || "Unable to archive this employee.");
    }
  };

  const handleSave = async event => {
    event.preventDefault();

    if (!form.employee_code.trim() || !form.full_name.trim()) {
      setFormError("Employee code and full name are required.");
      return;
    }

    if (form.designation_id && !form.department_id) {
      setFormError("Select a department before assigning a designation.");
      return;
    }

    if (!isValidIndianMobile(form.phone)) {
      setFormError("Enter a valid 10-digit Indian mobile number starting with 6, 7, 8 or 9.");
      return;
    }

    setSaving(true);
    setFormError("");
    setSuccess("");

    const payload = {
      employee_code: form.employee_code.trim(),
      full_name: form.full_name.trim(),
      phone: form.phone.trim() || null,
      joining_date: form.joining_date || null,
      employment_type: form.employment_type,
      employment_status: form.employment_status,
      branch_id: form.branch_id ? Number(form.branch_id) : null,
      department_id: form.department_id ? Number(form.department_id) : null,
      designation_id: form.designation_id ? Number(form.designation_id) : null,
      reporting_manager_id: form.reporting_manager_id
        ? Number(form.reporting_manager_id)
        : null,
      ...(modal === "create"
        ? { user_id: form.account_user_id ? Number(form.account_user_id) : null }
        : {})
    };

    try {
      if (modal === "create") {
        await api.post("/employees", payload);

        try {
          localStorage.removeItem(draftKey);
        } catch (error) {
          console.error("Unable to clear employee draft:", error);
        }

        setDraftSaved("");
        setForm(EMPTY_FORM);
        setSuccess("Employee created successfully.");
      } else {
        await api.put(`/employees/${selected.id}`, payload);
        setSuccess("Employee updated successfully.");
      }

      setModal("");
      setSelected(null);
      setSearch("");
      setStatus("");
      setTypeFilter("");
      setPage(1);

      const response = await api.get("/employees", {
        params: { page: 1, limit: pageSize }
      });

      setEmployees(response.data.data || []);

      setPagination(response.data.pagination || {
        total: 0,
        page: 1,
        limit: pageSize,
        totalPages: 0
      });
    } catch (err) {
      setFormError(
        err.response?.data?.message ||
        "Unable to save employee. Please try again."
      );
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (modal !== "create" || saving) return;


    const timer = setTimeout(() => {
      try {
        localStorage.setItem(draftKey, JSON.stringify(form));
        setDraftSaved("Draft saved");
      } catch (error) {
        console.error("Unable to save employee draft:", error);
        setDraftSaved("Draft could not be saved");
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [form, modal, saving, draftKey]);

  const totalPages = Math.max(1, pagination.totalPages || 1);
  const displayEmployees = useMemo(() => {
    const filtered = typeFilter
      ? employees.filter(employee => employee.employment_type === typeFilter)
      : employees;

    return [...filtered].sort((left, right) => {
      const a = String(left?.[sortBy] ?? "").toLocaleLowerCase("en-IN");
      const b = String(right?.[sortBy] ?? "").toLocaleLowerCase("en-IN");
      const comparison = a.localeCompare(b, "en-IN", { numeric: true, sensitivity: "base" });
      return sortDirection === "desc" ? -comparison : comparison;
    });
  }, [employees, sortBy, sortDirection, typeFilter]);
  const readOnly = modal === "view";

  if (profileEmployeeId) {
    return <EmployeeProfile employeeId={profileEmployeeId} onBack={() => {
      sessionStorage.removeItem("hn-ems-open-profile");
      setProfileEmployeeId(null);
    }} />;
  }

  return (
    <section className="employee-directory-premium" style={styles.page}>
      <div className="employee-directory-editorial" role="region" aria-label="People and culture">
        <div className="employee-directory-editorial-copy">
          <span>HOUSE OF NIKKI DIGITAL · PEOPLE & CULTURE</span>
          <h1>People make the difference.</h1>
          <p>A considered view of the people, roles and relationships that shape our workplace.</p>
        </div>
      </div>
      <div className="employee-directory-toolbar" style={styles.toolbar}>
        <input
          style={styles.search}
          type="search"
          placeholder="Search name, employee code or phone..."
          value={search}
          maxLength={100}
          onChange={event => {
            setSearch(event.target.value);
            setPage(1);
            setSuccess("");
          }}
          aria-label="Search employees"
        />

        <select
          style={styles.select}
          value={status}
          onChange={event => {
            setStatus(event.target.value);
            setPage(1);
          }}
          aria-label="Filter by employment status"
        >
          <option value="">All employment statuses</option>

          {STATUSES.map(item => (
            <option key={item} value={item}>
              {label(item)}
            </option>
          ))}
        </select>

        <select
          style={styles.select}
          value={typeFilter}
          onChange={event => setTypeFilter(event.target.value)}
          aria-label="Filter this page by employment type"
          title="Employment type filter applies to the currently loaded page"
        >
          <option value="">All employment types · this page</option>
          {TYPES.map(item => (
            <option key={item} value={item}>{label(item)}</option>
          ))}
        </select>

        <select
          style={styles.select}
          value={sortBy}
          onChange={event => setSortBy(event.target.value)}
          aria-label="Sort current employee page"
          title="Sorting applies to the currently loaded page"
        >
          <option value="full_name">Sort: Name</option>
          <option value="employee_code">Sort: Employee code</option>
          <option value="joining_date">Sort: Joining date</option>
          <option value="employment_type">Sort: Employment type</option>
          <option value="employment_status">Sort: Status</option>
        </select>

        <button
          type="button"
          style={styles.secondary}
          onClick={() => setSortDirection(current => current === "asc" ? "desc" : "asc")}
          aria-label={`Sort ${sortDirection === "asc" ? "descending" : "ascending"}`}
          title="Reverse current page sort order"
        >
          {sortDirection === "asc" ? "A–Z ↑" : "Z–A ↓"}
        </button>

        {canManage && (
          <button
            type="button"
            style={styles.secondary}
            onClick={() => exportEmployeePage(displayEmployees, page)}
            disabled={loading || displayEmployees.length === 0}
            title="Export the visible records on this page only"
          >
            ↓ Export page ({displayEmployees.length})
          </button>
        )}

        {canManage && (
          <button
            type="button"
            style={styles.primary}
            onClick={openCreate}
          >
            + Add employee
          </button>
        )}
      </div>

      {success && (
        <div
          role="status"
          style={{
            padding: 13,
            borderRadius: 6,
            background: "#eaf4ed",
            color: "#286443",
            fontSize: 13
          }}
        >
          {success}
        </div>
      )}

      <div className="employee-directory-panel" style={styles.panel}>
        <div style={styles.panelHead}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 650 }}>
              Employee directory
            </h2>

            <p style={{ ...styles.muted, margin: "6px 0 0" }}>
              {loading
                ? "Loading records..."
                : `${pagination.total} employee records · ${displayEmployees.length} shown on this page`}
            </p>
          </div>

          <label className="employee-directory-page-size">
            <span>Rows per page</span>
            <select
              value={pageSize}
              onChange={event => {
                setPageSize(Number(event.target.value));
                setPage(1);
              }}
              aria-label="Rows per page"
              disabled={loading}
            >
              {[10, 25, 50].map(size => <option key={size} value={size}>{size}</option>)}
            </select>
          </label>
        </div>

        <div className="employee-directory-table-wrap" style={styles.tableWrap}>
          <table style={styles.table}>
            <thead>
              <tr>
                {[
                  "EMPLOYEE",
                  "EMPLOYEE CODE",
                  "PHONE",
                  "EMPLOYMENT TYPE",
                  "STATUS",
                  "JOINING DATE",
                  "ACTIONS"
                ].map(item => (
                  <th style={styles.th} key={item}>{item}</th>
                ))}
              </tr>
            </thead>

            <tbody>
              {loading && (
                <tr>
                  <td
                    colSpan="7"
                    style={{
                      ...styles.td,
                      textAlign: "center",
                      padding: 35
                    }}
                  >
                    Loading employee records...
                  </td>
                </tr>
              )}

              {!loading && error && (
                <tr>
                  <td
                    colSpan="7"
                    style={{
                      ...styles.td,
                      textAlign: "center",
                      color: "#a14c3e"
                    }}
                  >
                    {error}
                  </td>
                </tr>
              )}

              {!loading && !error && displayEmployees.length === 0 && (
                <tr>
                  <td
                    colSpan="7"
                    style={{
                      ...styles.td,
                      textAlign: "center",
                      padding: 40
                    }}
                  >
                    {employees.length === 0
                      ? "No employee records found."
                      : "No employees on this page match the selected employment type."}
                  </td>
                </tr>
              )}

              {!loading && !error && displayEmployees.map(employee => (
                <tr key={employee.id}>
                  <td style={styles.td}>
                    <div style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 11
                    }}>
                      <span style={{
                        width: 34,
                        height: 34,
                        borderRadius: "50%",
                        display: "grid",
                        placeItems: "center",
                        background: "#edf1e9",
                        color: "#315b43",
                        fontWeight: 700
                      }}>
                        {(employee.full_name || "U").charAt(0).toUpperCase()}
                      </span>

                      <strong style={{ color: "#34463a" }}>
                        {employee.full_name}
                      </strong>
                    </div>
                  </td>

                  <td style={styles.td}>{employee.employee_code}</td>
                  <td style={styles.td}>{employee.phone || "—"}</td>
                  <td style={styles.td}>{label(employee.employment_type)}</td>
                  <td style={styles.td}>
                    <Status value={employee.employment_status} />
                  </td>
                  <td style={styles.td}>{dateLabel(employee.joining_date)}</td>

                  <td style={styles.td}>
                    <div style={{ display: "flex", gap: 7 }}>
                      <button
                        type="button"
                        style={styles.action}
                        onClick={() => {
                          sessionStorage.setItem("hn-ems-open-profile", String(employee.id));
                          setProfileEmployeeId(employee.id);
                        }}
                      >
                        Profile
                      </button>

                      <button
                        type="button"
                        style={styles.action}
                        onClick={() => openEmployee(employee, "view")}
                      >
                        View
                      </button>

                      {canManage && (
                        <>
                          <button
                            type="button"
                            style={styles.action}
                            onClick={() => openEmployee(employee, "edit")}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            style={{ ...styles.action, color: "#9a3f35", borderColor: "#d9b5ae" }}
                            onClick={() => handleArchiveEmployee(employee)}
                          >
                            Archive
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{
          padding: "15px 20px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
          borderTop: "1px solid #eeede7"
        }}>
          <span style={styles.muted}>
            {pagination.total === 0
              ? "No records"
              : `Page ${page} of ${totalPages} · ${displayEmployees.length} visible`}
          </span>
          <span className="employee-directory-scope-note">
            Type filter, sorting and CSV export apply to this page only.
          </span>

          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              style={styles.secondary}
              disabled={loading || page <= 1}
              onClick={() => setPage(current => Math.max(1, current - 1))}
            >
              Previous
            </button>

            <button
              type="button"
              style={styles.secondary}
              disabled={
                loading ||
                page >= totalPages ||
                pagination.total === 0
              }
              onClick={() => setPage(current => Math.min(totalPages, current + 1))}
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {modal && (
        <div
          style={styles.overlay}
          onMouseDown={event => {
            if (event.target === event.currentTarget) closeModal();
          }}
        >
          <div
            style={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="employee-modal-title"
          >
            <div style={styles.modalHead}>
              <div>
                <span style={{
                  fontSize: 10,
                  letterSpacing: 1.5,
                  color: "#9a8353",
                  fontWeight: 700
                }}>
                  HOUSE OF NIKKI DIGITAL
                </span>

                <h2
                  id="employee-modal-title"
                  style={{ margin: "7px 0 0", fontSize: 20 }}
                >
                  {modal === "create"
                    ? "Add employee"
                    : modal === "edit"
                      ? "Edit employee"
                      : "Employee details"}
                </h2>

                <p style={{ ...styles.muted, margin: "5px 0 0" }}>
                  {readOnly
                    ? "Employment information and current status."
                    : "Maintain accurate employee records."}
                </p>

                {modal === "create" && (
                  <p
                    role="status"
                    style={{
                      margin: "7px 0 0",
                      fontSize: 11,
                      color: draftSaved === "Draft could not be saved"
                        ? "#a14c3e"
                        : "#477354",
                      fontWeight: 600
                    }}
                  >
                    {draftSaved}
                  </p>
                )}
              </div>

              <button
                type="button"
                style={styles.secondary}
                onClick={closeModal}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div style={styles.modalBody}>
              {formError && (
                <div
                  role="alert"
                  style={{
                    marginBottom: 18,
                    padding: 12,
                    background: "#fff1ee",
                    color: "#a14c3e",
                    borderRadius: 6,
                    fontSize: 13
                  }}
                >
                  {formError}
                </div>
              )}

              {readOnly && selected && (
                <div style={{ marginBottom: 22 }}>
                  <Status value={selected.employment_status} />

                  <p style={{
                    margin: "12px 0 0",
                    fontSize: 19,
                    fontWeight: 650
                  }}>
                    {selected.full_name}
                  </p>

                  <p style={styles.muted}>
                    Employee ID: {selected.employee_code}
                  </p>

                  <div style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))",
                    gap: 14,
                    padding: 16,
                    background: "#f8f7f2",
                    borderRadius: 7,
                    fontSize: 12
                  }}>
                    <div>
                      <span style={styles.muted}>Branch</span>
                      <p style={{ margin: "5px 0 0", fontWeight: 600 }}>
                        {lookupName(options.branches, selected.branch_id, "branch_name")}
                      </p>
                    </div>

                    <div>
                      <span style={styles.muted}>Department</span>
                      <p style={{ margin: "5px 0 0", fontWeight: 600 }}>
                        {lookupName(options.departments, selected.department_id, "department_name")}
                      </p>
                    </div>

                    <div>
                      <span style={styles.muted}>Designation</span>
                      <p style={{ margin: "5px 0 0", fontWeight: 600 }}>
                        {lookupName(options.designations, selected.designation_id, "designation_name")}
                      </p>
                    </div>

                    <div>
                      <span style={styles.muted}>Reporting Manager</span>
                      <p style={{ margin: "5px 0 0", fontWeight: 600 }}>
                        {lookupName(options.reportingManagers, selected.reporting_manager_id, "full_name")}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {optionsLoading && canManage && (
                <p style={styles.muted}>Loading organisation options...</p>
              )}

              <form onSubmit={handleSave}>
                <div style={styles.grid}>
                  <h3 style={styles.sectionTitle}>Personal and employment information</h3>

                  <Field
                    name="employee_code"
                    title="Employee code *"
                    value={form.employee_code}
                    onChange={updateField}
                    disabled={readOnly}
                  />

                  <Field
                    name="full_name"
                    title="Full name *"
                    value={form.full_name}
                    onChange={updateField}
                    disabled={readOnly}
                  />

                  <Field
                    name="phone"
                    title="Phone number (10-digit Indian mobile)"
                    value={form.phone}
                    onChange={updateField}
                    type="tel"
                    disabled={readOnly}
                  />

                  <Field
                    name="joining_date"
                    title="Joining date"
                    value={form.joining_date}
                    onChange={updateField}
                    type="date"
                    disabled={readOnly}
                  />

                  <Field
                    name="employment_type"
                    title="Employment type"
                    value={form.employment_type}
                    onChange={updateField}
                    options={TYPES}
                    disabled={readOnly}
                  />

                  <Field
                    name="employment_status"
                    title="Employment status"
                    value={form.employment_status}
                    onChange={updateField}
                    options={STATUSES}
                    disabled={readOnly}
                  />

                  {canManage && (
                    <>
                      <h3 style={styles.sectionTitle}>Organisation and reporting structure</h3>

                      {modal === "create" && (
                        <div style={styles.field}>
                          <label style={styles.label} htmlFor="employee-account-user">
                            Link existing login account (optional)
                          </label>
                          <select
                            id="employee-account-user"
                            name="account_user_id"
                            value={form.account_user_id || ""}
                            onChange={updateField}
                            disabled={readOnly || optionsLoading}
                            style={styles.input}
                          >
                            <option value="">Create employee without a login account</option>
                            {options.loginAccounts.map(account => (
                              <option key={account.user_id} value={account.user_id}>
                                {account.full_name} · {account.email}
                              </option>
                            ))}
                          </select>
                          <span style={styles.muted}>
                            Only active Employee accounts in this organisation that are not linked to another employee are listed.
                          </span>
                        </div>
                      )}

                      <LookupField
                        name="branch_id"
                        title="Branch"
                        value={form.branch_id}
                        onChange={updateField}
                        options={branchOptions}
                        placeholder="Select branch"
                        disabled={readOnly || optionsLoading}
                      />

                      <LookupField
                        name="department_id"
                        title="Department"
                        value={form.department_id}
                        onChange={updateField}
                        options={departmentOptions}
                        placeholder="Select department"
                        disabled={readOnly || optionsLoading}
                      />

                      <LookupField
                        name="designation_id"
                        title="Designation"
                        value={form.designation_id}
                        onChange={updateField}
                        options={designationOptions}
                        placeholder={
                          form.department_id
                            ? "Select designation"
                            : "Select department first"
                        }
                        disabled={
                          readOnly ||
                          optionsLoading ||
                          !form.department_id
                        }
                      />

                      <LookupField
                        name="reporting_manager_id"
                        title="Reporting manager"
                        value={form.reporting_manager_id}
                        onChange={updateField}
                        options={managerOptions}
                        placeholder="No reporting manager"
                        disabled={readOnly || optionsLoading}
                      />
                    </>
                  )}
                </div>

                <div style={styles.footer}>
                  <button
                    type="button"
                    style={styles.secondary}
                    onClick={closeModal}
                  >
                    {readOnly ? "Close" : "Cancel"}
                  </button>

                  {!readOnly && canManage && (
                    <button
                      type="submit"
                      style={styles.primary}
                      disabled={saving || optionsLoading}
                    >
                      {saving
                        ? "Saving..."
                        : modal === "create"
                          ? "Create employee"
                          : "Save changes"}
                    </button>
                  )}
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
