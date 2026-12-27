// Civil dates are carried as UTC midnight. Only a real instant needs a zone.
const shanghai = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
});

/** @param {Date} [instant] */
export function siteToday(instant = new Date()) {
  return shanghai.format(instant);
}

/** @param {Date} date */
export function dateKey(date) {
  return date.toISOString().slice(0, 10);
}

/** @param {Date} date */
export function siteMidnight(date) {
  return dateKey(date) + "T00:00:00+08:00";
}

/** @param {unknown} value */
export function parseContentDate(value) {
  if (value instanceof Date) {
    return Number.isFinite(value.valueOf()) && value.valueOf() % 86400000 === 0
      ? value : null;
  }
  if (typeof value !== "string") return null;
  const key = value.replace(/^(\d{2}) (\d{2}) (\d{4})$/, "$3-$1-$2");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const date = new Date(key + "T00:00:00Z");
  return Number.isFinite(date.valueOf()) && dateKey(date) === key ? date : null;
}
