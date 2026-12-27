import assert from "node:assert/strict";
import test from "node:test";
import { contentDate } from "../src/content-schema/date";
import { dateKey, siteToday } from "../src/utils/siteDate.mjs";
import { getCalendarGrid, getMonthKey } from "../src/utils/calendar";
import { formatArticleDate } from "../src/utils/seo";

test("calendar carriers and legacy input keep their day in any build timezone", () => {
  for (const raw of ["02 29 2024", "2024-02-29", new Date("2024-02-29")]) {
    const day = contentDate.parse(raw);
    assert.equal(dateKey(day), "2024-02-29");
    assert.equal(getMonthKey(day), "24-02");
    assert.equal(formatArticleDate(day), "2024-02-29T00:00:00+08:00");
    assert.equal(new Date(formatArticleDate(day)).toISOString(), "2024-02-28T16:00:00.000Z");
  }
  assert.deepEqual(getCalendarGrid(2024, 1), { firstDayOfWeek: 4, daysInMonth: 29, trailingCellsCount: 2 });
});

test("invalid days, ambiguous formats and instants are rejected", () => {
  for (const raw of ["2025-02-29", "04 31 2026", "2026/1/1", "2026-03-01T23:00Z", 1, null, new Date(1)]) {
    assert.equal(contentDate.safeParse(raw).success, false);
  }
});

test("Shanghai day rolls over at 16:00 UTC even on a US build machine", () => {
  assert.equal(siteToday(new Date("2026-12-31T15:59:59Z")), "2026-12-31");
  assert.equal(siteToday(new Date("2026-12-31T16:00:00Z")), "2027-01-01");
});
