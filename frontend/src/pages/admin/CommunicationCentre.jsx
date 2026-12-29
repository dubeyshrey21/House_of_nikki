import { useCallback, useEffect, useState } from "react";
import api from "../../services/api";
import "./Communications.css";

export default function CommunicationCentre() {
  const [recipients, setRecipients] = useState([]);
  const [employeeId, setEmployeeId] = useState("");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [type, setType] = useState("INFO");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadRecipients = useCallback(async () => {
    try {
      const response = await api.get("/notifications/recipients");
      const rows = response.data?.data || [];
      setRecipients(rows);
      setError("");
      setEmployeeId(current =>
        current && !rows.some(row => String(row.employee_id) === String(current))
          ? ""
          : current
      );
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load employee recipients.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadRecipients();
    });
    return () => {
      active = false;
    };
  }, [loadRecipients]);

  const submit = async event => {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (!employeeId || !title.trim() || !message.trim()) {
      setError("Select an employee and enter a subject and message.");
      return;
    }
    setSending(true);
    try {
      const response = await api.post("/notifications", {
        employee_id: Number(employeeId), title: title.trim(),
        message: message.trim(), notification_type: type
      });
      setSuccess(response.data?.message || "In-app notification created.");
      setTitle("");
      setMessage("");
      setType("INFO");
      await loadRecipients();
    } catch (err) {
      setError(err.response?.data?.message || "Notification could not be sent.");
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="communications-page">
      <div className="communication-intro">
        <span className="eyebrow">PEOPLE & CULTURE</span>
        <h2>Employee communication</h2>
        <p>Send a secure in-app message to an employee with an active linked account.</p>
      </div>
      <div className="communication-form-card">
        <div className="communication-form-heading">
          <div><h3>Compose notification</h3><p>The employee will receive this message in their EMS inbox.</p></div>
          <span className="communication-channel">IN-APP MESSAGE</span>
        </div>
        {error && <div className="communication-error" role="alert">{error}</div>}
        {success && <div className="communication-success" role="status">{success}</div>}
        <form onSubmit={submit} className="communication-form">
          <label htmlFor="notice-recipient">Recipient</label>
          <select id="notice-recipient" value={employeeId} onChange={e => setEmployeeId(e.target.value)} disabled={loading || sending} required>
            <option value="">{loading ? "Loading linked employees..." : "Select an employee"}</option>
            {recipients.map(person => (
              <option key={person.employee_id} value={person.employee_id}>
                {person.full_name} · {person.employee_code} · {person.email}
              </option>
            ))}
          </select>
          {!loading && recipients.length === 0 && (
            <p className="communication-hint">No active employee login accounts are linked yet. Link an employee record to an active membership before sending notices.</p>
          )}
          <label htmlFor="notice-type">Notification category</label>
          <select id="notice-type" value={type} onChange={e => setType(e.target.value)}>
            <option value="INFO">Information</option><option value="SUCCESS">Success</option>
            <option value="WARNING">Important notice</option><option value="ALERT">Urgent alert</option>
          </select>
          <label htmlFor="notice-title">Subject</label>
          <input id="notice-title" value={title} onChange={e => setTitle(e.target.value)} maxLength={200} placeholder="Enter a clear subject" required />
          <label htmlFor="notice-message">Message</label>
          <textarea id="notice-message" value={message} onChange={e => setMessage(e.target.value)} maxLength={10000} rows={7} placeholder="Write the message for the employee..." required />
          <div className="communication-form-footer">
            <span>{message.length}/10,000 characters</span>
            <button className="communication-primary" type="submit" disabled={sending || loading || recipients.length === 0}>
              {sending ? "Sending..." : "Send notification"} <span aria-hidden="true">→</span>
            </button>
          </div>
        </form>
      </div>
      <div className="communication-note">
        <strong>Delivery channels</strong>
        <p>In-app delivery is saved immediately. Email is queued separately when the recipient address and email queue are available; actual delivery depends on the configured email worker and sender provider. Official HR letters are a separate workflow.</p>
      </div>
    </section>
  );
}
