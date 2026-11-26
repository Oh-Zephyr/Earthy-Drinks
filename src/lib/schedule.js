// Africa/Lagos is UTC+1 all year (no daylight saving), so a fixed offset is exact.
const LAGOS_MS = 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

const iso = (utcMidnight) => new Date(utcMidnight).toISOString().slice(0, 10);

/** Instant (ms) of `time` Lagos time, `daysBefore` days before the date. */
function lagosInstant(dateMs, daysBefore, time) {
  const [h, m] = time.split(':').map(Number);
  return dateMs - daysBefore * DAY + (h * 60 + m) * 60 * 1000 - LAGOS_MS;
}

/**
 * Upcoming dates for the weekly collection/delivery runs.
 * Returns open dates (orderable now) and the next one that has not opened yet.
 */
export function upcomingDates(options, blackouts, now = Date.now(), horizonDays = 56) {
  const local = new Date(now + LAGOS_MS);
  const today = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const closed = new Set(blackouts);
  const open = [];
  const upcoming = [];
  for (const o of options) {
    if (!o.enabled) continue;
    let foundUpcoming = false;
    let count = 0;
    for (let i = 0; i <= horizonDays; i += 1) {
      const day = today + i * DAY;
      if (new Date(day).getUTCDay() !== o.weekday || closed.has(iso(day))) continue;
      const cutoff = lagosInstant(day, o.cutoff_days_before, o.cutoff_time);
      if (now >= cutoff) continue;
      const opens = o.opens_days_before == null ? null : lagosInstant(day, o.opens_days_before, o.opens_time);
      const entry = {
        optionId: o.id, method: o.method, label: o.label, timeWindow: o.time_window, date: iso(day),
        closesAt: new Date(cutoff).toISOString(), opensAt: opens == null ? null : new Date(opens).toISOString(),
        capacity: o.capacity_bottles,
      };
      if (opens != null && now < opens) {
        if (!foundUpcoming) { upcoming.push(entry); foundUpcoming = true; }
        break;
      }
      open.push(entry);
      count += 1;
      if (count >= 4) break;
    }
  }
  const byDate = (a, b) => a.date.localeCompare(b.date) || a.optionId - b.optionId;
  return { open: open.sort(byDate), upcoming: upcoming.sort(byDate) };
}
