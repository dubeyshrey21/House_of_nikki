import { useCallback, useEffect, useState } from "react";
import { renderAsync } from "docx-preview";
import api from "../../services/api";
import { useAuth } from "../../context/useAuth";
import { useDateTime } from "../../context/useDateTime";
import "./EmployeeProfileExperience.css";

const card = {
  background: "#fff",
  border: "1px solid #e9e8e0",
  borderRadius: 9,
  padding: 22,
  marginBottom: 18
};

const input = {
  width: "100%",
  boxSizing: "border-box",
  padding: "11px 12px",
  border: "1px solid #dedfd7",
  borderRadius: 6,
  fontSize: 13,
  color: "#293a30",
  background: "#fff"
};

const labelStyle = {
  display: "grid",
  gap: 7,
  fontSize: 11,
  fontWeight: 700,
  color: "#59645b"
};

const button = {
  padding: "10px 15px",
  borderRadius: 6,
  border: "1px solid #d8dcd3",
  background: "#fff",
  color: "#345644",
  cursor: "pointer",
  fontSize: 12,
  fontWeight: 600
};

const primary = {
  ...button,
  border: 0,
  background: "#214b3b",
  color: "#fff"
};

const dateText = value => value ? String(value).slice(0, 10) : "—";

const isValidIndianMobile = value =>
  typeof value === "string" && /^[6-9]\d{9}$/.test(value.trim());

const isValidDateOfBirth = value => {
  if (!value) return true;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day &&
    date <= today;
};

const validateEmployeeProfileForm = (profile, contacts) => {
  const email = String(profile.alternate_email || "").trim();
  if (email && (email.length > 190 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return "Enter a valid alternate email address.";
  }
  if (!isValidDateOfBirth(profile.date_of_birth || "")) {
    return "Enter a valid date of birth that is not in the future.";
  }
  if ((profile.gender || "") &&
      !["Female", "Male", "Non-binary", "Prefer not to say"].includes(profile.gender)) {
    return "Select a valid gender option.";
  }
  if (String(profile.work_location || "").length > 150) {
    return "Work location must be 150 characters or fewer.";
  }
  if (String(profile.address || "").length > 5000) {
    return "Address must be 5,000 characters or fewer.";
  }
  if (!Array.isArray(contacts) || contacts.length > 10) {
    return "You can add a maximum of 10 emergency contacts.";
  }
  for (let index = 0; index < contacts.length; index += 1) {
    const contact = contacts[index] || {};
    if (!String(contact.contact_name || "").trim() ||
        String(contact.contact_name).trim().length > 100) {
      return `Emergency contact ${index + 1}: enter a name (maximum 100 characters).`;
    }
    if (!String(contact.relationship || "").trim() ||
        String(contact.relationship).trim().length > 50) {
      return `Emergency contact ${index + 1}: enter a relationship (maximum 50 characters).`;
    }
    if (!isValidIndianMobile(contact.phone)) {
      return `Emergency contact ${index + 1}: enter a valid 10-digit Indian mobile number.`;
    }
    if (contact.alternate_phone && !isValidIndianMobile(contact.alternate_phone)) {
      return `Emergency contact ${index + 1}: alternate phone must be a valid 10-digit Indian mobile number.`;
    }
  }
  return "";
};


const formatLabel = value =>
  value ? String(value).toLowerCase().replaceAll("_", " ").replace(/\b\w/g, c => c.toUpperCase()) : "—";

export default function EmployeeProfile({ employeeId, onBack }) {
  const { user } = useAuth();
  const { formatDateTime } = useDateTime();
  const canManage =
    (user?.role_name || user?.role) === "Administrator" &&
    user?.data_scope === "ALL";

  const [data, setData] = useState(null);
  const [profile, setProfile] = useState({});
  const [contacts, setContacts] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [statusDraft, setStatusDraft] = useState("ACTIVE");
  const [statusReason, setStatusReason] = useState("");
  const [statusSaving, setStatusSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await api.get(employeeId === "me" ? "/employee-profiles/me" : `/employee-profiles/${employeeId}`);
      const result = response.data.data;
      setError("");
      setData(result.employee);
      setStatusDraft(result.employee.employment_status || "ACTIVE");
      setProfile({
        alternate_email: result.employee.alternate_email || "",
        date_of_birth: dateText(result.employee.date_of_birth) === "—" ? "" : dateText(result.employee.date_of_birth),
        gender: result.employee.gender || "",
        address: result.employee.address || "",
        work_location: result.employee.work_location || ""
      });
      setContacts(result.emergency_contacts || []);
      setDocuments(result.documents || []);
      setHistory(result.status_history || []);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load employee profile.");
    } finally {
      setLoading(false);
    }
  }, [employeeId]);

  const refreshProfile = async () => {
    setLoading(true);
    setError("");
    await load();
  };

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  const updateProfile = (name, value) =>
    setProfile(current => ({ ...current, [name]: value }));

  const updateContact = (index, name, value) =>
    setContacts(current => current.map((contact, i) =>
      i === index ? { ...contact, [name]: value } : contact
    ));

  const addContact = () => setContacts(current => [
    ...current,
    { contact_name: "", relationship: "", phone: "", alternate_phone: "" }
  ]);

  const removeContact = index =>
    setContacts(current => current.filter((_, i) => i !== index));

  const save = async event => {
    event.preventDefault();
    const validationMessage = validateEmployeeProfileForm(profile, contacts);
    if (validationMessage) {
      setError(validationMessage);
      setMessage("");
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await api.put(`/employee-profiles/${employeeId}`, {
        profile,
        emergency_contacts: contacts
      });
      setEditing(false);
      setMessage("Employee profile saved successfully.");
      await refreshProfile();
    } catch (err) {
      setError(err.response?.data?.message || "Unable to save profile.");
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async event => {
    event.preventDefault();
    if (!statusReason.trim()) {
      setError("Please enter a reason for the status change.");
      return;
    }

    setStatusSaving(true);
    setError("");
    setMessage("");

    try {
      await api.patch(`/employee-profiles/${employeeId}/status`, {
        employment_status: statusDraft,
        reason: statusReason.trim()
      });
      setStatusReason("");
      setMessage("Employment status updated successfully. History has been recorded.");
      await refreshProfile();
    } catch (err) {
      setError(err.response?.data?.message || "Unable to update employment status.");
    } finally {
      setStatusSaving(false);
    }
  };

  const viewDocument = async document => {
    const previewTab = window.open("about:blank", "_blank");

    if (!previewTab) {
      setError("Allow pop-ups to open the document preview.");
      return;
    }

    // Do not let the newly opened preview window navigate back to the EMS tab.
    previewTab.opener = null;

    try {
      setError("");
      previewTab.document.write("<!doctype html><html><head><title>Document Preview</title></head><body style='font-family:Arial,sans-serif;padding:24px'>Loading document preview...</body></html>");
      previewTab.document.close();

      const response = await api.get(`/documents/${document.id}/download`, {
        responseType: "blob"
      });

      const mime = (
        response.data.type ||
        document.file_type ||
        ""
      ).toLowerCase();

      const isDocx =
        mime.includes("wordprocessingml") ||
        mime.includes("msword") ||
        (document.document_name || "").toLowerCase().endsWith(".docx");

      const isPdf = mime.includes("pdf");
      const isImage = mime.includes("image/jpeg") || mime.includes("image/png");

      const objectUrl = URL.createObjectURL(response.data);

      if (isPdf || isImage) {
        previewTab.location.href = objectUrl;
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 120000);
        return;
      }

      if (isDocx) {
        previewTab.document.open();
        previewTab.document.write(`<!doctype html>
          <html>
            <head>
              <meta charset="UTF-8">
              <title>Document Preview</title>
              <style>
                body { margin: 0; padding: 30px; background: #f3f4f1; }
                #docx-preview { max-width: 900px; margin: auto; background: white; padding: 35px; box-shadow: 0 2px 14px #0001; }
              </style>
            </head>
            <body><div id="docx-preview">Rendering document...</div></body>
          </html>`);
        previewTab.document.close();
        previewTab.document.title = String(document.document_name || "Document Preview").slice(0, 255);

        const container = previewTab.document.getElementById("docx-preview");
        await renderAsync(
          await response.data.arrayBuffer(),
          container,
          previewTab.document.head
        );
        return;
      }

      URL.revokeObjectURL(objectUrl);
      previewTab.close();
      setError("This file format cannot be previewed. Please download the document.");
    } catch (error) {
      previewTab.close();
      console.error("Document preview failed:", error);
      setError("Unable to preview this document. Please try Download.");
    }
  };

  const downloadDocument = async document => {
    try {
      const response = await api.get(`/documents/${document.id}/download`, {
        responseType: "blob"
      });
      const url = URL.createObjectURL(response.data);
      const anchor = window.document.createElement("a");
      anchor.href = url;
      anchor.download = document.document_name || "employee-document";
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to download document.");
    }
  };

  if (loading) return <div className="employee-profile-card" style={card}>Loading employee profile...</div>;
  if (error && !data) return (
    <div className="employee-profile-card" style={{
      ...card,
      padding: "30px",
      borderColor: "#e8e5da",
      background: "#fffefa"
    }}>
      <div style={{
        width: 42, height: 42, borderRadius: "50%",
        display: "grid", placeItems: "center",
        background: "#f3f0e7", color: "#806b43",
        fontSize: 19, marginBottom: 16
      }}>i</div>
      <div style={{
        color: "#9a8353", fontSize: 10,
        fontWeight: 700, letterSpacing: 1.2
      }}>HOUSE OF NIKKI DIGITAL · MY PROFILE</div>
      <h2 style={{ margin: "8px 0", color: "#293a30", fontSize: 21 }}>
        Your employee profile is not linked yet
      </h2>
      <p style={{ color: "#737d73", fontSize: 13, lineHeight: 1.7, maxWidth: 620 }}>
        {employeeId === "me"
          ? "Your login account does not currently have an employee record linked to it. Please ask your organisation Administrator to create your employee record and select your existing login account in the Employee Directory."
          : error}
      </p>
      {employeeId !== "me" && (
        <p style={{ color: "#a14c3e", fontSize: 12 }}>{error}</p>
      )}
      <button style={button} onClick={onBack}>← Back</button>
    </div>
  );
  if (!data) return null;

  const field = (title, name, type = "text") => (
    <label style={labelStyle}>
      {title}
      <input
        style={input}
        type={type}
        value={profile[name] || ""}
        disabled={!editing}
        onChange={event => updateProfile(name, event.target.value)}
      />
    </label>
  );

  const detail = (title, value) => (
    <div>
      <div style={{ fontSize: 11, color: "#858b81" }}>{title}</div>
      <div style={{ marginTop: 5, fontSize: 13, color: "#34463a", fontWeight: 600 }}>
        {value || "—"}
      </div>
    </div>
  );

  return (
    <section className="employee-profile-premium" style={{ color: "#26362f" }}>
      <div className="employee-profile-editorial-cover" aria-label="House of Nikki Digital employee profile">
        <div className="employee-profile-cover-copy">
          <span>HOUSE OF NIKKI DIGITAL · PEOPLE & CULTURE</span>
          <div>Every person has a part in our story.</div>
        </div>
      </div>
      <div className="employee-profile-heading" style={{
        display: "flex", justifyContent: "space-between",
        alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 20
      }}>
        <div>
          <button style={{ ...button, marginBottom: 12 }} onClick={onBack}>← Employee directory</button>
          <div style={{ fontSize: 10, letterSpacing: 1.4, color: "#9a8353", fontWeight: 700 }}>
            HOUSE OF NIKKI DIGITAL · EMPLOYEE PROFILE
          </div>
          <h2 style={{ margin: "7px 0 4px", fontSize: 24 }}>{data.full_name}</h2>
          <div style={{ fontSize: 12, color: "#858b81" }}>
            {data.employee_code} · {formatLabel(data.employment_status)}
          </div>
        </div>
        {canManage && !editing && (
          <button style={primary} onClick={() => { setEditing(true); setMessage(""); }}>
            Edit profile
          </button>
        )}
      </div>

      {error && <div role="alert" style={{ ...card, color: "#a14c3e", background: "#fff7f5" }}>{error}</div>}
      {message && <div role="status" style={{ ...card, color: "#286443", background: "#f1f7f1" }}>{message}</div>}

      <div className="employee-profile-card" style={card}>
        <h3 style={{ margin: "0 0 18px", fontSize: 16 }}>Employment information</h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 20 }}>
          {detail("Employee code", data.employee_code)}
          {detail("Employment type", formatLabel(data.employment_type))}
          {detail("Employment status", formatLabel(data.employment_status))}
          {detail("Joining date", dateText(data.joining_date))}
          {detail("Branch", data.branch_name)}
          {detail("Department", data.department_name)}
          {detail("Designation", data.designation_name)}
          {detail("Reporting manager", data.reporting_manager_name)}
          {detail("Phone", data.phone)}
        </div>
      </div>


      {canManage && (
        <div className="employee-profile-card" style={card}>
          <h3 style={{ margin: "0 0 8px", fontSize: 16 }}>Employment status management</h3>
          <p style={{ margin: "0 0 16px", color: "#858b81", fontSize: 12 }}>
            Every status change is recorded with its reason, administrator and timestamp.
          </p>
          <form onSubmit={changeStatus}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 14 }}>
              <label style={labelStyle}>
                New employment status
                <select style={input} value={statusDraft} onChange={e => setStatusDraft(e.target.value)}>
                  <option value="ACTIVE">Active</option>
                  <option value="PROBATION">Probation</option>
                  <option value="NOTICE_PERIOD">Notice Period</option>
                  <option value="RESIGNED">Resigned</option>
                  <option value="TERMINATED">Terminated</option>
                </select>
              </label>
              <label style={labelStyle}>
                Reason for change (required)
                <textarea
                  style={{ ...input, minHeight: 43, resize: "vertical" }}
                  maxLength={2000}
                  value={statusReason}
                  onChange={e => setStatusReason(e.target.value)}
                  placeholder="Enter the reason for this status change"
                  required
                />
              </label>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 14 }}>
              <button
                type="submit"
                style={primary}
                disabled={statusSaving || statusDraft === data.employment_status || !statusReason.trim()}
              >
                {statusSaving ? "Updating..." : "Update employment status"}
              </button>
            </div>
          </form>
        </div>
      )}

      <form onSubmit={save}>
        <div className="employee-profile-card" style={card}>
          <h3 style={{ margin: "0 0 18px", fontSize: 16 }}>Personal information</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(210px,1fr))", gap: 16 }}>
            {field("Alternate email", "alternate_email", "email")}
            {field("Date of birth", "date_of_birth", "date")}
            <label style={labelStyle}>
              Gender
              <select style={input} disabled={!editing} value={profile.gender || ""} onChange={e => updateProfile("gender", e.target.value)}>
                <option value="">Select gender</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Non-binary">Non-binary</option>
                <option value="Prefer not to say">Prefer not to say</option>
              </select>
            </label>
            {field("Work location", "work_location")}
            <label style={{ ...labelStyle, gridColumn: "1 / -1" }}>
              Residential address
              <textarea style={{ ...input, minHeight: 85, resize: "vertical" }} disabled={!editing} value={profile.address || ""} onChange={e => updateProfile("address", e.target.value)} />
            </label>
          </div>
        </div>

        <div className="employee-profile-card" style={card}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", marginBottom: 16 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Emergency contacts</h3>
            {editing && <button type="button" style={button} onClick={addContact} disabled={contacts.length >= 10}>+ Add contact</button>}
          </div>
          {contacts.length === 0 && !editing && <p style={{ color: "#858b81", fontSize: 13 }}>No emergency contacts added.</p>}
          {contacts.map((contact, index) => (
            <div key={contact.id || index} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 12, padding: "14px 0", borderTop: "1px solid #eeede7" }}>
              {[
                ["Contact name", "contact_name"],
                ["Relationship", "relationship"],
                ["Phone", "phone"],
                ["Alternate phone", "alternate_phone"]
              ].map(([title, name]) => (
                <label key={name} style={labelStyle}>
                  {title}
                  <input
                    style={input}
                    disabled={!editing}
                    value={contact[name] || ""}
                    maxLength={name === "contact_name" ? 100 : name === "relationship" ? 50 : 10}
                    inputMode={name.includes("phone") ? "numeric" : "text"}
                    onChange={e => updateContact(index, name, e.target.value)}
                  />
                </label>
              ))}
              {editing && <button type="button" style={{ ...button, alignSelf: "end" }} onClick={() => removeContact(index)}>Remove</button>}
            </div>
          ))}
        </div>

        {editing && (
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginBottom: 20 }}>
            <button type="button" style={button} disabled={saving} onClick={() => { setEditing(false); void refreshProfile(); }}>Cancel</button>
            <button type="submit" style={primary} disabled={saving}>{saving ? "Saving..." : "Save profile"}</button>
          </div>
        )}
      </form>

      <div className="employee-profile-card" style={card}>
        <h3 style={{ margin: "0 0 16px", fontSize: 16 }}>Employee documents</h3>
        {documents.length === 0 ? <p style={{ fontSize: 13, color: "#858b81" }}>No documents uploaded for this employee.</p> : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead><tr>{["DOCUMENT", "CATEGORY", "UPLOADED", "VERIFICATION", "ACTION"].map(item => <th key={item} style={{ textAlign: "left", padding: 10, color: "#858b81", background: "#f8f7f2" }}>{item}</th>)}</tr></thead>
              <tbody>{documents.map(doc => (
                <tr key={doc.id}>
                  <td style={{ padding: 11, borderTop: "1px solid #eeede7", fontWeight: 600 }}>{doc.document_name}</td>
                  <td style={{ padding: 11, borderTop: "1px solid #eeede7" }}>{formatLabel(doc.document_type)}</td>
                  <td style={{ padding: 11, borderTop: "1px solid #eeede7" }}>{formatDateTime(doc.uploaded_at)}</td>
                  <td style={{ padding: 11, borderTop: "1px solid #eeede7" }}>{formatLabel(doc.verification_status)}</td>
                  <td style={{ padding: 11, borderTop: "1px solid #eeede7", display: "flex", gap: 6 }}>
                    <button type="button" style={button} onClick={() => viewDocument(doc)}>View</button>
                    <button type="button" style={button} onClick={() => downloadDocument(doc)}>Download</button>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>

      <div className="employee-profile-card" style={card}>
        <h3 style={{ margin: "0 0 16px", fontSize: 16 }}>Employment status history</h3>
        {history.length === 0 ? <p style={{ fontSize: 13, color: "#858b81" }}>No status changes recorded yet.</p> : history.map(item => (
          <div key={item.id} style={{ padding: "12px 0", borderTop: "1px solid #eeede7", display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div style={{ fontSize: 13 }}>
              <strong>{formatLabel(item.previous_status || "New record")}</strong>
              {" → "}
              <strong>{formatLabel(item.new_status)}</strong>
              {item.reason && <div style={{ color: "#858b81", marginTop: 4 }}>{item.reason}</div>}
            </div>
            <div style={{ fontSize: 11, color: "#858b81" }}>
              {formatDateTime(item.changed_at)} · {item.changed_by_name || "Administrator"}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
