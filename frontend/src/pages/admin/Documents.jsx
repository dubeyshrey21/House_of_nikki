import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { renderAsync } from "docx-preview";
import api from "../../services/api";
import { useDateTime } from "../../context/useDateTime";
import "./Documents.css";
import "./DocumentsExperience.css";

const EMPTY_FORM = { employee_id: "", document_type: "Identity Proof", document_name: "", document: null };
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function DocxPreview({ blob }) {
  const container = useRef(null);

  useEffect(() => {
    let active = true;
    if (container.current) {
      container.current.innerHTML = "";
      renderAsync(blob, container.current, undefined, {
        className: "docx-preview",
        inWrapper: true
      }).catch(() => {
        if (active && container.current) {
          container.current.textContent = "Unable to render this Word document.";
        }
      });
    }
    return () => { active = false; };
  }, [blob]);

  return (
    <div
      ref={container}
      style={{ background: "#fff", color: "#222", minHeight: 420, padding: 18, overflow: "auto" }}
    />
  );
}
const formatSize = bytes => {
  const size = Number(bytes || 0);
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

function Status({ value }) {
  const labels = { PENDING: "Pending review", VERIFIED: "Verified", REJECTED: "Rejected" };
  return <span className={`doc-status ${String(value).toLowerCase()}`}><i />{labels[value] || value}</span>;
}

export default function Documents() {
  const { formatDateTime } = useDateTime();
  const [documents, setDocuments] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("ALL");
  const [employeeFilter, setEmployeeFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [preview, setPreview] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadDocuments = useCallback(async () => {
    try {
      const response = await api.get("/documents");
      setDocuments(response.data.documents || []);
      setError("");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load documents.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadDocuments();
    });
    api.get("/employees", { params: { page: 1, limit: 100 } })
      .then(response => setEmployees(response.data.data || []))
      .catch(() => setEmployees([]));
    return () => {
      active = false;
    };
  }, [loadDocuments]);

  const refreshDocuments = () => {
    setLoading(true);
    setError("");
    void loadDocuments();
  };

  const filtered = useMemo(() => documents.filter(item => {
    const term = search.trim().toLowerCase();
    const matchesSearch = !term || [
      item.document_name, item.document_type, item.employee_name, item.employee_code
    ].some(value => String(value || "").toLowerCase().includes(term));
    return matchesSearch &&
      (filter === "ALL" || item.verification_status === filter) &&
      (employeeFilter === "ALL" || String(item.employee_id) === employeeFilter);
  }), [documents, search, filter, employeeFilter]);

  const counts = {
    total: documents.length,
    pending: documents.filter(item => item.verification_status === "PENDING").length,
    verified: documents.filter(item => item.verification_status === "VERIFIED").length,
    rejected: documents.filter(item => item.verification_status === "REJECTED").length
  };

  const saveDocument = async event => {
    event.preventDefault();

    if (!editingId && !form.document) {
      return setError("Please select a file to upload.");
    }

    setSaving(true);
    setError("");
    setNotice("");

    const payload = new FormData();
    payload.append("employee_id", form.employee_id);
    payload.append("document_type", form.document_type);
    payload.append("document_name", form.document_name.trim());

    if (form.document) payload.append("document", form.document);

    try {
      if (editingId) {
        await api.put(`/documents/${editingId}`, payload, {
          headers: { "Content-Type": "multipart/form-data" }
        });
      } else {
        await api.post("/documents", payload, {
          headers: { "Content-Type": "multipart/form-data" }
        });
      }

      setModal(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      setNotice(editingId ? "Document updated successfully." : "Document uploaded successfully and submitted for verification.");
      await loadDocuments();
    } catch (err) {
      setError(err.response?.data?.message || "Unable to save document.");
    } finally {
      setSaving(false);
    }
  };

  const edit = item => {
    setEditingId(item.id);
    setForm({
      employee_id: String(item.employee_id),
      document_type: item.document_type,
      document_name: item.document_name,
      document: null
    });
    setError("");
    setModal(true);
  };

  const verify = async (item, status) => {
    const prompt = status === "VERIFIED" ? "Mark this document as verified?" :
      status === "REJECTED" ? "Reject this document?" : "Return this document to pending review?";
    if (!window.confirm(prompt)) return;
    setError("");
    try {
      const response = await api.patch(`/documents/${item.id}/verification`, { status });
      setNotice(response.data.message);
      await loadDocuments();
    } catch (err) {
      setError(err.response?.data?.message || "Unable to update verification status.");
    }
  };

  const viewDocument = async item => {
    try {
      const response = await api.get(`/documents/${item.id}/download`, {
        responseType: "blob"
      });

      const mime = response.data.type || item.file_type || "";
      const isDocx =
        mime === DOCX_MIME ||
        mime.toLowerCase().includes("wordprocessingml") ||
        item.document_name.toLowerCase().endsWith(".docx");

      if (isDocx) {
        setPreview({ item, blob: response.data });
        return;
      }

      if (!["application/pdf", "image/jpeg", "image/png"].includes(mime)) {
        setError("This file format cannot be previewed.");
        return;
      }

      const previewTab = window.open("about:blank", "_blank");
      if (!previewTab) {
        setError("Allow pop-ups to open the document preview.");
        return;
      }

      const objectUrl = URL.createObjectURL(new Blob([response.data], { type: mime }));
      previewTab.location.href = objectUrl;
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
    } catch {
      setError("Unable to open this document.");
    }
  };

  const download = async item => {
    try {
      const response = await api.get(`/documents/${item.id}/download`, { responseType: "blob" });
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${item.document_name.replace(/[^\w.-]+/g, "_")}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError("Unable to download this document.");
    }
  };

  const remove = async item => {
    if (!window.confirm(`Permanently delete "${item.document_name}"? This also removes its stored file.`)) return;
    setError("");
    try {
      const response = await api.delete(`/documents/${item.id}`);
      setNotice(response.data.message);
      await loadDocuments();
    } catch (err) {
      setError(err.response?.data?.message || "Unable to delete document.");
    }
  };

  return (
    <section className="documents-page">
      <div className="documents-editorial" aria-label="Employee records and documentation">
        <div className="documents-editorial-copy">
          <span>HOUSE OF NIKKI DIGITAL · RECORDS & COMPLIANCE</span>
          <h2>Every record deserves careful handling.</h2>
          <p>Keep employee documents organised, protected and ready when they matter.</p>
        </div>
        <div className="documents-editorial-caption">PEOPLE · RECORDS · TRUST</div>
      </div>

      <div className="documents-heading">
        <div>
          <span className="documents-eyebrow">PEOPLE & RECORDS</span>
          <h2>Document management</h2>
          <p>Securely organise, review and maintain employee records.</p>
        </div>
        <button className="documents-primary" onClick={() => { setEditingId(null); setForm(EMPTY_FORM); setError(""); setModal(true); }}>＋ Upload document</button>
      </div>

      {notice && <div className="documents-notice" role="status">{notice}<button onClick={() => setNotice("")}>×</button></div>}
      {error && !modal && <div className="documents-error" role="alert">{error}<button onClick={() => setError("")}>×</button></div>}

      <div className="documents-metrics">
        <article><span>Total documents</span><strong>{counts.total}</strong><small>Stored employee records</small></article>
        <article><span>Pending review</span><strong>{counts.pending}</strong><small>Awaiting verification</small></article>
        <article><span>Verified</span><strong>{counts.verified}</strong><small>Approved records</small></article>
        <article><span>Rejected</span><strong>{counts.rejected}</strong><small>Require attention</small></article>
      </div>

      <div className="documents-toolbar">
        <div className="documents-search"><span>⌕</span><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search employee or document..." /></div>
        <select value={employeeFilter} onChange={e => setEmployeeFilter(e.target.value)} aria-label="Filter by employee">
          <option value="ALL">All employees</option>
          {employees.map(employee => <option key={employee.id} value={employee.id}>{employee.full_name} · {employee.employee_code}</option>)}
        </select>
        <select value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filter by verification status">
          <option value="ALL">All statuses</option><option value="PENDING">Pending</option><option value="VERIFIED">Verified</option><option value="REJECTED">Rejected</option>
        </select>
        <button className="documents-refresh" onClick={refreshDocuments} disabled={loading}>↻ Refresh</button>
      </div>

      <div className="documents-table-panel">
        <div className="documents-table-heading"><div><h3>Employee document register</h3><p>Files are stored privately and served only through authenticated access.</p></div><span>{filtered.length} records</span></div>
        {loading ? <div className="documents-empty">Loading document records...</div> :
          filtered.length === 0 ? <div className="documents-empty"><strong>No documents found</strong><p>{documents.length ? "Try changing your search or filters." : "Upload the first employee document to begin."}</p></div> :
          <div className="documents-table-wrap"><table>
            <thead><tr><th>DOCUMENT</th><th>EMPLOYEE</th><th>UPLOADED</th><th>FILE SIZE</th><th>VERIFICATION</th><th>ACTIONS</th></tr></thead>
            <tbody>{filtered.map(item => <tr key={item.id}>
              <td><div className="document-file"><span className="document-file-icon">▤</span><div><strong>{item.document_name}</strong><small>{item.document_type} · {item.file_type === DOCX_MIME ? "DOCX" : String(item.file_type || "").split("/").pop().toUpperCase()}</small></div></div></td>
              <td><strong>{item.employee_name}</strong><small className="document-subline">{item.employee_code}</small></td>
              <td>{formatDateTime(item.uploaded_at)}<small className="document-subline">{item.uploaded_by_name || "—"}</small></td>
              <td>{formatSize(item.file_size)}</td>
              <td><Status value={item.verification_status} /></td>
              <td><div className="document-actions">
                <button onClick={() => viewDocument(item)}>View</button>
                <button onClick={() => download(item)}>Download</button>
                <button onClick={() => edit(item)}>Edit</button>
                {item.verification_status !== "VERIFIED" && <button className="doc-verify" onClick={() => verify(item, "VERIFIED")}>Verify</button>}
                {item.verification_status !== "REJECTED" && <button className="doc-reject" onClick={() => verify(item, "REJECTED")}>Reject</button>}
                <button className="doc-delete" onClick={() => remove(item)}>Delete</button>
              </div></td>
            </tr>)}</tbody>
          </table></div>}
      </div>

      {preview && (
        <div className="documents-modal-backdrop" role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget) setPreview(null);
          }}>
          <div className="documents-modal"
            style={{ width: "min(1000px, 96vw)", maxWidth: "1000px", maxHeight: "90vh", overflow: "auto" }}>
            <div className="documents-modal-heading">
              <div>
                <span className="documents-eyebrow">DOCUMENT PREVIEW</span>
                <h3>{preview.item.document_name}</h3>
                <p>Word document · Read-only preview</p>
              </div>
              <button type="button" onClick={() => setPreview(null)}>×</button>
            </div>
            <DocxPreview blob={preview.blob} />
            <div className="documents-modal-actions">
              <button type="button" className="documents-cancel" onClick={() => setPreview(null)}>Close</button>
              <button type="button" className="documents-primary" onClick={() => download(preview.item)}>Download original</button>
            </div>
          </div>
        </div>
      )}

      {modal && <div className="documents-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !saving) setModal(false); }}>
        <form className="documents-modal" onSubmit={saveDocument}>
          <div className="documents-modal-heading"><div><span className="documents-eyebrow">SECURE RECORD UPLOAD</span><h3>{editingId ? "Edit employee document" : "Upload employee document"}</h3><p>{editingId ? "Update document details or replace the stored file." : "New files enter the pending verification queue."}</p></div><button type="button" onClick={() => { setModal(false); setEditingId(null); }} disabled={saving}>×</button></div>
          {error && <div className="documents-error" role="alert">{error}</div>}
          <label>Employee<select required value={form.employee_id} onChange={e => setForm({ ...form, employee_id: e.target.value })}><option value="">Select employee</option>{employees.map(employee => <option key={employee.id} value={employee.id}>{employee.full_name} · {employee.employee_code}</option>)}</select></label>
          <label>Document category<select value={form.document_type} onChange={e => setForm({ ...form, document_type: e.target.value })}><option>Identity Proof</option><option>Address Proof</option><option>Education Certificate</option><option>Employment Contract</option><option>Experience Letter</option><option>Bank Details</option><option>Tax Document</option><option>Other</option></select></label>
          <label>Document name<input required maxLength={255} value={form.document_name} onChange={e => setForm({ ...form, document_name: e.target.value })} placeholder="e.g. PAN Card" /></label>
          <label className="documents-file-input">{editingId ? "Replace file (optional)" : "Choose file"}<input required={!editingId} type="file" accept=".pdf,.jpg,.jpeg,.png,.docx" onChange={e => setForm({ ...form, document: e.target.files?.[0] || null })} /><small>{form.document ? `${form.document.name} · ${formatSize(form.document.size)}` : editingId ? "No replacement selected; existing file will be kept." : "PDF, JPG, PNG or DOCX · Maximum 10 MB"}</small></label>
          <div className="documents-modal-actions"><button type="button" className="documents-cancel" onClick={() => { setModal(false); setEditingId(null); }} disabled={saving}>Cancel</button><button className="documents-primary" type="submit" disabled={saving}>{saving ? "Saving..." : editingId ? "Save changes" : "Upload document"}</button></div>
        </form>
      </div>}
    </section>
  );
}
