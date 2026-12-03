// When drafts get written and when approved posts go live. Pure functions:
// times are computed in the project's timezone with Intl, no date library.

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour: value("hour"),
    minute: value("minute"),
    second: value("second"),
  };
}

/** How far the zone's wall clock is ahead of UTC at that instant. */
function offsetMs(date: Date, timeZone: string): number {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(
    p.year,
    p.month - 1,
    p.day,
    p.hour,
    p.minute,
    p.second,
  );
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** The instant a wall-clock time happens in the zone (DST-safe). */
export function zonedTimeToUtc(
  local: { year: number; month: number; day: number; hour: number },
  timeZone: string,
): Date {
  const guess = Date.UTC(local.year, local.month - 1, local.day, local.hour);
  const first = guess - offsetMs(new Date(guess), timeZone);
  const second = guess - offsetMs(new Date(first), timeZone);
  return new Date(second);
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    return Boolean(
      new Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions().timeZone,
    );
  } catch {
    return false;
  }
}

/** Days between posts for a weekly cadence: 2 a week is every 3 days. */
function spacingDays(postsPerWeek: number): number {
  return Math.max(1, Math.floor(7 / Math.max(1, postsPerWeek)));
}

/**
 * The next publish slot: from tomorrow on, at the project's publish hour in
 * its timezone, on the first day far enough from every post already
 * scheduled to keep the weekly cadence.
 */
export function nextPublishSlot(input: {
  now: Date;
  timeZone: string;
  publishHour: number;
  postsPerWeek: number;
  taken: Date[];
}): Date {
  const minGap = spacingDays(input.postsPerWeek) * DAY_MS - HOUR_MS;
  const today = zonedParts(input.now, input.timeZone);
  for (let offset = 1; offset <= 120; offset++) {
    const day = new Date(
      Date.UTC(today.year, today.month - 1, today.day + offset),
    );
    const candidate = zonedTimeToUtc(
      {
        year: day.getUTCFullYear(),
        month: day.getUTCMonth() + 1,
        day: day.getUTCDate(),
        hour: input.publishHour,
      },
      input.timeZone,
    );
    const clear = input.taken.every(
      (taken) => Math.abs(candidate.getTime() - taken.getTime()) >= minGap,
    );
    if (clear) return candidate;
  }
  throw new Error("No publish slot in the next 120 days");
}

/** When the autopilot writes its next draft: one per post in the cadence. */
export function nextDraftRun(now: Date, postsPerWeek: number): Date {
  return new Date(now.getTime() + (7 * DAY_MS) / Math.max(1, postsPerWeek));
}

/** Start of the calendar month in UTC, for the monthly budget. */
export function monthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}
