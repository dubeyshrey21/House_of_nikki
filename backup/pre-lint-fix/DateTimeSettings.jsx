
import { useEffect, useMemo, useState } from "react";
import { useDateTime } from "../context/DateTimeContext";
import { formatDateTime } from "../utils/dateTime";
import "./DateTimeSettings.css";

const COMMON_ZONES = [
  "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo",
  "Europe/London", "Europe/Paris", "Europe/Berlin",
  "America/New_York", "America/Chicago", "America/Los_Angeles",
  "Australia/Sydney", "UTC"
];

function timezoneLabel(zone) {
  try {
    const offset = new Intl.DateTimeFormat("en-US", {
      timeZone: zone, timeZoneName: "longOffset"
    }).formatToParts(new Date()).find(part => part.type === "timeZoneName")?.value || "";
    return `${zone.replaceAll("_", " ")} (${offset})`;
  } catch {
    return zone;
  }
}

export default function DateTimeSettings() {
  const { preferences, savePreferences, now, loadingPreferences } = useDateTime();
  const [draft, setDraft] = useState(preferences);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [zoneSearch, setZoneSearch] = useState("");

  useEffect(() => setDraft(preferences), [preferences]);

  const zones = useMemo(() => {
    let all = COMMON_ZONES;
    try {
      if (Intl.supportedValuesOf) all = [...new Set([...COMMON_ZONES, ...Intl.supportedValuesOf("timeZone")])];
    } catch {}
    const query = zoneSearch.trim().toLowerCase();
    return all.filter(zone => !query || zone.toLowerCase().includes(query));
  }, [zoneSearch]);

  const update = (key, value) => {
    setDraft(current => ({ ...current, [key]: value }));
    setMessage("");
    setError("");
  };

  const submit = async event => {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    setError("");
    try {
      await savePreferences(draft);
      setMessage("Your date and time preferences have been saved.");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to save your preferences.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="datetime-settings">
      <div className="datetime-intro">
        <span className="eyebrow">PERSONAL WORKSPACE SETTINGS</span>
        <h2>Date &amp; Time Preferences</h2>
        <p>Choose how dates and times appear throughout your workspace. These settings apply to your account only.</p>
      </div>

      <div className="datetime-live-card">
        <div>
          <span className="datetime-card-label">YOUR CURRENT LOCAL TIME</span>
          <strong>{formatDateTime(now, draft)}</strong>
          <small>{timezoneLabel(draft.timezone)}</small>
        </div>
        <span className="datetime-live-indicator"><i /> LIVE</span>
      </div>

      <form className="datetime-form" onSubmit={submit}>
        <div className="datetime-field">
          <label htmlFor="datetime-zone">Time zone</label>
          <input
            id="datetime-zone-search"
            type="search"
            placeholder="Search time zones, e.g. Kolkata or London"
            value={zoneSearch}
            onChange={event => setZoneSearch(event.target.value)}
          />
          <select id="datetime-zone" value={draft.timezone}
            onChange={event => update("timezone", event.target.value)}>
            {!zones.includes(draft.timezone) && <option value={draft.timezone}>{draft.timezone}</option>}
            {zones.map(zone => <option key={zone} value={zone}>{timezoneLabel(zone)}</option>)}
          </select>
          <small>All displayed timestamps will use this timezone.</small>
        </div>

        <div className="datetime-field">
          <label htmlFor="datetime-time-format">Time format</label>
          <select id="datetime-time-format" value={draft.time_format}
            onChange={event => update("time_format", event.target.value)}>
            <option value="24H">24-hour (17:30)</option>
            <option value="12H">12-hour (05:30 PM)</option>
          </select>
        </div>

        <div className="datetime-field">
          <label htmlFor="datetime-date-format">Date format</label>
          <select id="datetime-date-format" value={draft.date_format}
            onChange={event => update("date_format", event.target.value)}>
            <option value="DD/MM/YYYY">DD/MM/YYYY (24/12/2026)</option>
            <option value="MM/DD/YYYY">MM/DD/YYYY (12/24/2026)</option>
            <option value="YYYY-MM-DD">YYYY-MM-DD (2026-12-24)</option>
          </select>
        </div>

        <div className="datetime-preview">
          <span>PREVIEW</span>
          <strong>{formatDateTime(now, draft)}</strong>
        </div>

        {message && <p className="datetime-success" role="status">{message}</p>}
        {error && <p className="datetime-error" role="alert">{error}</p>}

        <button className="primary-button datetime-save" type="submit" disabled={saving || loadingPreferences}>
          {saving ? "Saving..." : "Save preferences"}
        </button>
      </form>
    </section>
  );
}
