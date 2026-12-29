
import {
  createContext, useCallback, useContext, useEffect, useState
} from "react";
import api from "../services/api";
import { useAuth } from "./AuthContext";
import {
  DEFAULT_DATE_TIME_PREFERENCES,
  formatDateTime
} from "../utils/dateTime";

const DateTimeContext = createContext(null);

export function DateTimeProvider({ children }) {
  const { user } = useAuth();
  const [preferences, setPreferences] = useState(DEFAULT_DATE_TIME_PREFERENCES);
  const [now, setNow] = useState(() => new Date());
  const [loadingPreferences, setLoadingPreferences] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;

    if (!user) {
      localStorage.removeItem("hn-date-time-preferences");
      setPreferences(DEFAULT_DATE_TIME_PREFERENCES);
      return () => { active = false; };
    }

    setLoadingPreferences(true);
    api.get("/preferences/date-time")
      .then(response => {
        if (!active) return;
        const next = {
          ...DEFAULT_DATE_TIME_PREFERENCES,
          ...response.data?.preferences
        };
        setPreferences(next);
        localStorage.setItem("hn-date-time-preferences", JSON.stringify(next));
      })
      .catch(error => {
        console.error("Unable to load date/time preferences:", error);
      })
      .finally(() => {
        if (active) setLoadingPreferences(false);
      });

    return () => { active = false; };
  }, [user?.user_id, user?.id]);

  const savePreferences = useCallback(async next => {
    const response = await api.put("/preferences/date-time", next);
    const saved = {
      ...DEFAULT_DATE_TIME_PREFERENCES,
      ...response.data.preferences
    };
    setPreferences(saved);
    localStorage.setItem("hn-date-time-preferences", JSON.stringify(saved));
    return saved;
  }, []);

  const format = useCallback(value => formatDateTime(value, preferences), [preferences]);

  return (
    <DateTimeContext.Provider value={{
      preferences, savePreferences, formatDateTime: format, now, loadingPreferences
    }}>
      {children}
    </DateTimeContext.Provider>
  );
}

export function useDateTime() {
  const value = useContext(DateTimeContext);
  if (!value) throw new Error("useDateTime must be used inside DateTimeProvider.");
  return value;
}
