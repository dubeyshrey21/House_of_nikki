const hasOnlyKeys = (value, allowed) =>
  value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).every(key => allowed.includes(key));

const validTimezone = value => {
  if (typeof value !== "string" || value.length > 64) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: value }); return true; }
  catch { return false; }
};

const parseNotificationLimit = query => {
  if (!hasOnlyKeys(query, ["limit"])) return { valid: false };
  if (query.limit === undefined) return { valid: true, value: 50 };
  if (typeof query.limit !== "string" || !/^[1-9]\d{0,2}$/.test(query.limit)) return { valid: false };
  const value = Number(query.limit);
  return value >= 1 && value <= 100 ? { valid: true, value } : { valid: false };
};

module.exports = { hasOnlyKeys, validTimezone, parseNotificationLimit };
