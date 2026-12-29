import { useCallback, useEffect, useState } from "react";

import api from "../services/api";
import { useAuth } from "./useAuth";
import DateTimeContext from "./DateTimeContextBase";
import {
  DEFAULT_DATE_TIME_PREFERENCES,
  formatDateTime
} from "../utils/dateTime";

export function DateTimeProvider({ children }) {
  const { user } = useAuth();
  const userId = user?.user_id ?? user?.id;

  const [preferences, setPreferences] = useState(DEFAULT_DATE_TIME_PREFERENCES);
  const [loadedUserId, setLoadedUserId] = useState(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;

    if (!userId) {
      localStorage.removeItem("hn-date-time-preferences");
      return () => {
        active = false;
      };
    }

    const loadPreferences = async () => {
      try {
        const response = await api.get("/preferences/date-time");

        if (!active) return;

        const next = {
          ...DEFAULT_DATE_TIME_PREFERENCES,
          ...response.data?.preferences
        };

        setPreferences(next);
        localStorage.setItem(
          "hn-date-time-preferences",
          JSON.stringify(next)
        );
      } catch (error) {
        console.error("Unable to load date/time preferences:", error);
      } finally {
        if (active) setLoadedUserId(userId);
      }
    };

    loadPreferences();

    return () => {
      active = false;
    };
  }, [userId]);

  const effectivePreferences = userId
    ? preferences
    : DEFAULT_DATE_TIME_PREFERENCES;

  const savePreferences = useCallback(async next => {
    const response = await api.put("/preferences/date-time", next);

    const saved = {
      ...DEFAULT_DATE_TIME_PREFERENCES,
      ...response.data.preferences
    };

    setPreferences(saved);
    localStorage.setItem(
      "hn-date-time-preferences",
      JSON.stringify(saved)
    );

    return saved;
  }, []);

  const format = useCallback(
    value => formatDateTime(value, effectivePreferences),
    [effectivePreferences]
  );

  return (
    <DateTimeContext.Provider
      value={{
        preferences: effectivePreferences,
        savePreferences,
        formatDateTime: format,
        now,
        loadingPreferences: Boolean(userId && loadedUserId !== userId)
      }}
    >
      {children}
    </DateTimeContext.Provider>
  );
}
