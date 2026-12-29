import { useEffect, useMemo, useState } from "react";
import { useDateTime } from "../context/useDateTime";
import { formatDateTime, formatTime } from "../utils/dateTime";
import "./DateTimeSettings.css";

const COMMON_ZONES = [
  "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo",
  "Europe/London", "Europe/Paris", "Europe/Berlin",
  "America/New_York", "America/Chicago", "America/Los_Angeles",
  "Australia/Sydney", "UTC"
];

function timezoneLabel(zone, date = new Date()) {
  try {
    const offset = new Intl.DateTimeFormat("en-US", {
      timeZone: zone, timeZoneName: "longOffset"
    }).formatToParts(date).find(part => part.type === "timeZoneName")?.value || "GMT";
    return `${zone.replaceAll("_", " ")} · ${offset}`;
  } catch {
    return zone;
  }
}

function getClockParts(date, timezone) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const hours = Number(values.hour || 0);
  const minutes = Number(values.minute || 0);
  const seconds = Number(values.second || 0);
  return {
    hour: (hours % 12) * 30 + minutes * 0.5,
    minute: minutes * 6 + seconds * 0.1,
    second: seconds * 6
  };
}

function longDate(date, timezone) {
  try {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: timezone
    }).format(date);
  } catch {
    return "Local date unavailable";
  }
}

function AnalogueClock({ now, timezone }) {
  const hands = getClockParts(now, timezone);
  return (
    <div className="hn-clock-face" role="img" aria-label={`Analogue clock showing ${formatTime(now, { timezone, time_format: "12H" })}`}>
      <div className="hn-clock-ring" />
      <div className="hn-clock-markers" aria-hidden="true">
        {Array.from({ length: 12 }, (_, index) => <span key={index} />)}
      </div>
      <span className="hn-clock-hand hn-clock-hour" style={{ "--hand-angle": `${hands.hour}deg` }} />
      <span className="hn-clock-hand hn-clock-minute" style={{ "--hand-angle": `${hands.minute}deg` }} />
      <span className="hn-clock-hand hn-clock-second" style={{ "--hand-angle": `${hands.second}deg` }} />
      <span className="hn-clock-pin" />
      <span className="hn-clock-brand">HN</span>
    </div>
  );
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
    } catch (zoneError) {
      console.warn("Unable to list all supported time zones:", zoneError);
    }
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
    } catch (saveError) {
      setError(saveError.response?.data?.message || "Unable to save your preferences.");
    } finally {
      setSaving(false);
    }
  };

  const activeZone = draft.timezone || "Asia/Kolkata";

  return (
    <section className="datetime-settings hn-theatre-module">
      <div className="datetime-intro hn-reveal-enter">
        <span className="eyebrow">PERSONAL WORKSPACE SETTINGS</span>
        <h2>Date &amp; Time Preferences</h2>
        <p>Choose how dates and times appear throughout your workspace. These settings apply to your account only.</p>
      </div>

      <section className="datetime-live-card hn-clock-stage" aria-label="Live local clock">
        <div className="hn-clock-stage-copy">
          <span className="datetime-card-label">YOUR CURRENT LOCAL TIME</span>
          <strong className="hn-clock-digital" aria-live="off">{formatTime(now, draft)}</strong>
          <span className="hn-clock-date">{longDate(now, activeZone)}</span>
          <small className="hn-clock-zone">{timezoneLabel(activeZone, now)}</small>
          <span className="datetime-live-indicator"><i /> LIVE · UPDATING EVERY SECOND</span>
        </div>
        <div className="hn-clock-stage-art">
          <div className="hn-clock-orbit hn-clock-orbit-one" />
          <div className="hn-clock-orbit hn-clock-orbit-two" />
          <AnalogueClock now={now} timezone={activeZone} />
        </div>
        <span className="hn-clock-stage-glint" aria-hidden="true" />
      </section>

      <form className="datetime-form hn-settings-panel" onSubmit={submit}>
        <div className="hn-settings-heading">
          <span className="eyebrow">DISPLAY CONFIGURATION</span>
          <h3>Personalise your time display</h3>
          <p>Changes are previewed instantly and saved to your account when you confirm.</p>
        </div>

        <div className="datetime-field hn-datetime-zone-field">
          <label htmlFor="datetime-zone-search">Time zone</label>
          <input
            id="datetime-zone-search"
            type="search"
            placeholder="Search time zones, e.g. Kolkata or London"
            value={zoneSearch}
            onChange={event => setZoneSearch(event.target.value)}
          />
          <select id="datetime-zone" value={activeZone}
            onChange={event => update("timezone", event.target.value)}>
            {!zones.includes(activeZone) && <option value={activeZone}>{activeZone}</option>}
            {zones.map(zone => <option key={zone} value={zone}>{timezoneLabel(zone, now)}</option>)}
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
          <small>Choose how hours are represented across your workspace.</small>
        </div>

        <div className="datetime-field">
          <label htmlFor="datetime-date-format">Date format</label>
          <select id="datetime-date-format" value={draft.date_format}
            onChange={event => update("date_format", event.target.value)}>
            <option value="DD/MM/YYYY">DD/MM/YYYY (24/12/2026)</option>
            <option value="MM/DD/YYYY">MM/DD/YYYY (12/24/2026)</option>
            <option value="YYYY-MM-DD">YYYY-MM-DD (2026-12-24)</option>
          </select>
          <small>Applied consistently to supported workspace timestamps.</small>
        </div>

        <div className="datetime-preview hn-live-preview">
          <div>
            <span>LIVE PREVIEW</span>
            <strong>{formatDateTime(now, draft)}</strong>
          </div>
          <span className="hn-preview-zone">{activeZone}</span>
        </div>

        {message && <p className="datetime-success" role="status">{message}</p>}
        {error && <p className="datetime-error" role="alert">{error}</p>}

        <div className="hn-settings-actions">
          <span className="hn-settings-note">Your preferences are private to your account.</span>
          <button className="primary-button datetime-save" type="submit" disabled={saving || loadingPreferences}>
            {saving ? "Saving preferences…" : "Save preferences"}
            {!saving && <span aria-hidden="true">→</span>}
          </button>
        </div>
      </form>
    </section>
  );
}
