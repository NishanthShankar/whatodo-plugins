/** Streaks, the grid of days and habit days. Days are "YYYY-MM-DD" in the person's zone. */

export function shiftDay(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
}

/** 0 Sunday ... 6 Saturday. */
export function weekday(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Weekdays a habit is due on. null or empty: every day. */
export type Days = number[] | null | undefined;

export function isOn(days: Days, day: string): boolean {
  return !days || !days.length || days.includes(weekday(day));
}

/**
 * Due days in a row up to today. Days the habit isn't due on are skipped (they don't break it),
 * though doing it on one still counts. Today not answered yet doesn't break it either.
 */
export function streak(done: Set<string>, today: string, days?: Days): number {
  let n = 0;
  let day = today;
  for (let i = 0; i < 3660; i++, day = shiftDay(day, -1)) {
    if (done.has(day)) n++;
    else if (day !== today && isOn(days, day)) break;
  }
  return n;
}

export function bestStreak(done: Set<string>, days?: Days, today?: string): number {
  const sorted = [...done].sort();
  if (!sorted.length) return 0;
  const end = today && today > sorted.at(-1)! ? today : sorted.at(-1)!;
  let best = 0;
  let run = 0;
  for (let day = sorted[0], i = 0; day <= end && i < 3660; day = shiftDay(day, 1), i++) {
    if (done.has(day)) best = Math.max(best, ++run);
    else if (isOn(days, day) && day !== today) run = 0;
  }
  return best;
}

/** One day in the grid: done, due and not done, or not one of the habit's days. */
export type Cell = "done" | "due" | "off";

/** Oldest to newest, ending today. Days before `since` are left out. copy.ts draws them. */
export function cells(done: Set<string>, today: string, n = 7, since?: string, days?: Days): Cell[] {
  const out: Cell[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = shiftDay(today, -i);
    if (since && d < since) continue;
    out.push(done.has(d) ? "done" : isOn(days, d) ? "due" : "off");
  }
  return out;
}

const WORDS: Record<string, number> = {
  sun: 0, sunday: 0, sundays: 0,
  mon: 1, monday: 1, mondays: 1,
  tue: 2, tues: 2, tuesday: 2, tuesdays: 2,
  wed: 3, weds: 3, wednesday: 3, wednesdays: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, thursdays: 4,
  fri: 5, friday: 5, fridays: 5,
  sat: 6, saturday: 6, saturdays: 6,
};

/**
 * "mon wed fri", "Tue and Thu", "weekdays", "weekends", "every day" → sorted weekdays, or
 * null for every day. undefined when the text isn't a list of days.
 */
export function parseDays(text: string): number[] | null | undefined {
  const t = text.toLowerCase().replace(/[.!]+$/, "").trim();
  if (/^(?:every ?day|daily|all days|each day|any day)$/.test(t)) return null;
  const tokens = t.split(/[\s,/&+]+/).filter((w) => w && !/^(?:and|on|every|each|only)$/.test(w));
  if (!tokens.length) return undefined;
  const set = new Set<number>();
  for (const w of tokens) {
    if (w === "weekdays" || w === "weekday") [1, 2, 3, 4, 5].forEach((d) => set.add(d));
    else if (w === "weekends" || w === "weekend") [0, 6].forEach((d) => set.add(d));
    else if (w in WORDS) set.add(WORDS[w]);
    else return undefined;
  }
  return set.size === 7 ? null : [...set].sort((a, b) => a - b);
}

/**
 * Day words found anywhere in a sentence ("I go to the gym on mondays and thursdays"):
 * sorted weekdays, null for every day, undefined when it names none.
 */
export function scanDays(text: string): number[] | null | undefined {
  const t = text.toLowerCase();
  if (/\b(?:every ?day|daily|each day|all days|every single day)\b/.test(t)) return null;
  const set = new Set<number>();
  for (const w of t.split(/[^a-z]+/)) {
    if (w === "weekdays" || w === "weekday") [1, 2, 3, 4, 5].forEach((d) => set.add(d));
    else if (w === "weekends" || w === "weekend") [0, 6].forEach((d) => set.add(d));
    else if (w in WORDS) set.add(WORDS[w]);
  }
  if (!set.size) return undefined;
  return set.size === 7 ? null : [...set].sort((a, b) => a - b);
}

export function cleanName(name: string): string {
  const n = name.trim().replace(/\s+/g, " ").replace(/^[:\-\s]+|[.\s]+$/g, "").slice(0, 60);
  return n.charAt(0).toUpperCase() + n.slice(1);
}

// ── The two check-ins of a day ──

/** A day has two check-ins: one poll in the morning, one in the evening. */
export type Batch = "morning" | "evening";
/** The hour (0-23, the person's time) each one goes out. */
export const BATCH_HOUR: Record<Batch, number> = { morning: 6, evening: 20 };

/**
 * Which check-in a habit is in, from the hour kept with it (its own, else the default). Hours
 * before noon are the morning one, the rest the evening one; null: it isn't asked about.
 * Habits from before 4.0.0 had an hour of their own, and land where that hour falls.
 */
export function batchOf(hour: number | null | undefined): Batch | null {
  if (typeof hour !== "number") return null;
  return hour < 12 ? "morning" : "evening";
}

/**
 * A check-in moves to the hour its person usually answers it, inside these hours (first and
 * last, the person's time). An answer outside them says when a habit got done, not when a
 * poll is welcome, so it isn't learned from.
 */
export const BATCH_WINDOW: Record<Batch, [number, number]> = { morning: [5, 10], evening: [18, 22] };
/** Answers on this many of the last days are needed before a check-in moves. */
export const USUAL_NEEDS = 5;
export const USUAL_DAYS = 7;

/**
 * The hour a check-in goes out for someone, from the hours they first answered it on the last
 * days: the middle one, once there are enough. Otherwise its set hour.
 */
export function usualHour(batch: Batch, hours: number[]): number {
  const [from, to] = BATCH_WINDOW[batch];
  const seen = hours.filter((h) => h >= from && h <= to).slice(-USUAL_DAYS);
  if (seen.length < USUAL_NEEDS) return BATCH_HOUR[batch];
  const sorted = [...seen].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

/** "morning", "evening" (also "night", "mornings") → its hour; null for anything else. */
export function batchWord(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (/^(?:in the |every )?mornings?$/.test(t)) return BATCH_HOUR.morning;
  if (/^(?:in the |every |at )?(?:evenings?|nights?)$/.test(t)) return BATCH_HOUR.evening;
  return null;
}

/** With late ticks on ("in good time"), a check-in's poll takes ticks for this many days after its own. */
export const LATE_DAYS = 7;

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * The day a check-in names, like "Sat 14 Nov": only when its poll stays open for days, so the
 * open ones tell apart (a weekday alone repeats within the 7 days).
 */
export function askedOn(today: string, lateTicks: boolean): string | null {
  if (!lateTicks) return null;
  const [, m, d] = today.split("-").map(Number);
  return `${DAY_SHORT[weekday(today)]} ${d} ${MONTH_SHORT[m - 1]}`;
}
