/**
 * Statements (the owner, 2026-11-30): a bank or card statement's spends, checked against the bills. Each spend that
 * paid a bill is tied to it; the spends with no bill are tagged on the page; a new bill is tried against the unpaid
 * ones. All matching is in this code, never jev: a statement's lines never leave BillKeeper.
 *
 * Built to z-research-bot's review (docs/billkeeper-statements-research.md), 2026-11-30:
 * - Debits only. Credits are salary and money from people: the most private half, and no use for bills.
 * - What is kept of a spend: its date, its amount, and its description with long numbers and the part of an email
 *   before the @ masked. No balance, no account number. The page masks too; this file masks again and checks all.
 * - A spend tied to a bill is kept as long as the bill; "No bill needed" drops its description at once; one with no
 *   bill and nothing done goes 18 months after its date.
 */

export interface Statement {
  v: 1;
  source: "page" | "whatsapp" | "mail";
  /** The account's label (the file's name, or what the person called it). */
  name: string | null;
  at: number;
  by: string | null;
  /** The folder this account's spending belongs to, once the person says so: matched bills in no folder go there. */
  book: string | null;
  /** First and last dates covered: "no payment found" is only true for a bill inside them. */
  from: string | null;
  to: string | null;
  count: number;
  /** The file's own first and last payment, newly kept or not: the days it can speak for. Unset before 1.20.0. */
  first?: string;
  last?: string;
  /**
   * Earlier statements found to be of the same account when this one came (`compareFiles`), one from each group. Groups
   * are worked out from these lists (`groupsOf`), so dropping this one's list undoes all it joined.
   */
  accounts?: string[];
  /** Being removed, in parts: shown nowhere, matched to nothing. */
  removing?: boolean;
}

export interface Line {
  v: 1;
  statement: string;
  /** YYYY-MM-DD. */
  date: string;
  /** The description, masked, at most 120 characters; empty once the person says no bill is needed. */
  text: string;
  /** Always positive: a spend. */
  amount: number;
  /** Always "debit" since the review (credits are never taken); kept for the shape. */
  dir: "debit";
  /** Rupees, unless the statement said otherwise. */
  currency: string | null;
  /** The foreign amount and its currency, when the line printed them (a dollar charge on an Indian card). */
  fx: { amount: number; currency: string } | null;
  /** A key made in the browser from the raw row, so the same spend uploaded twice is kept once. */
  key: string | null;
  /** The bank's own kind of line, kept out of "No bill": a fee, interest, cash, a loan or investment, own money. */
  kind: "fee" | "own" | null;
  bill: string | null;
  how: "auto" | "person" | null;
  /** A tie Zelfred made: by which rule (RULE) and on what, and what a Maker said of it when checking. */
  auto?: { rule: number; by: "name" | "amount" };
  checked?: "right";
  /** Bills the person said this spend did not pay: never tied to it or suggested again, unless by hand. */
  not?: string[];
  /** The person said this spend needs no bill. */
  quiet: boolean;
  /**
   * Skipped by Zelfred, not by the person (BillKeeper 1.19.0): a salary paid, or a payee they said needs no bill
   * before. Quiet, but its description is kept so they can check, and "Needs a bill" undoes it.
   */
  skip?: { why: "salary" | "payee" | "payout"; word: string | null; name?: string | null; role?: Role } | null;
  /** The person said this spend needs a bill: Zelfred never skips it. */
  want?: boolean;
}

/** Who a payout went to, when the person said (the owner, 2026-12-03: "employees or consultants"). */
export type Role = "employee" | "consultant" | null;

/** A payee remembered: needing no bill, or paid as a payout to a named person. */
export interface Skip {
  word: string;
  at: number;
  as?: "payout";
  name?: string | null;
  role?: Role;
}

/**
 * A reimbursement is never a payout, even to a payee marked as one: it is usually once, and the employee's bill may
 * still be needed (the owner, 2026-12-03). Any spelling the bank writes ("REIMB", "REIMBURESMENT"), and expense claims.
 */
export const REIMBURSEMENT = /\b(reimb\w*|re-?imb\w*|exp(ense)?s? ?claims?)\b/i;

/** Salaries, wages and stipends paid out: never a bill (the owner, 2026-12-03: "salaries are a clear skip"). */
export const SALARY = /\b(salary|salaries|sal|payroll|wages?|stipend)\b/i;

/** Words in a line that never name a payee: how the money moved, and banks' own codes. */
const NOT_PAYEE = new Set(["upi", "neft", "imps", "rtgs", "transfer", "payment", "paytm", "phonepe", "gpay", "nach", "ecom", "debit", "credit", "card", "hdfc", "icic", "icici", "sbin", "utib", "kkbk", "yesb", "idfb", "punb", "barb", "cnrb", "ubin", "indb", "fdrl", "bank", "mmt", "billpay", "india", "private", "limited", "online", "payments", "salary", "salaries", "payroll", "wages", "wage", "stipend", "january", "february", "march", "april", "june", "july", "august", "sept", "september", "october", "november", "december"]);

/** The payee's word in a line: the first of 4 letters or more that isn't how the money moved. Null when none. */
export function payeeWord(text: string): string | null {
  return text.toLowerCase().replace(GATEWAY, " ").split(/[^a-z]+/).find((w) => w.length >= 4 && !NOT_PAYEE.has(w)) ?? null;
}

/** A line names this payee: the word whole, so "ravi" never takes "ravindra". */
export const names = (text: string, word: string) => new RegExp(`(^|[^a-z])${word}([^a-z]|$)`).test(text.toLowerCase());

type Paid = { date: string; amount: number };
const paidKey = (l: Paid) => `${l.date}|${Math.round(l.amount * 100)}`;
export function tally<T>(items: T[], key: (x: T) => string): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of items) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
  return m;
}

/** Which group of one account each statement is in, named by one of its ids, from the lists kept on them. */
export function groupsOf(statements: { key: string; data: { accounts?: string[] } }[]): Map<string, string> {
  const up = new Map<string, string>();
  const root = (id: string): string => {
    let r = id;
    while (up.has(r)) r = up.get(r)!;
    return r;
  };
  for (const s of statements)
    for (const a of s.data.accounts ?? []) {
      const [x, y] = [root(s.key), root(a)];
      if (x !== y) up.set(x, y);
    }
  return new Map(statements.map((s) => [s.key, root(s.key)]));
}

/** The days a kept account's files cover. */
export type Days = { from: string; to: string }[];
/** Fewer payments than this on either side say nothing about whose account it is. */
const ENOUGH = 5;

/**
 * Is this file of an account already kept? No account number is kept, nor a hash of one, so the payments say it: over
 * the days both cover, the same account's agree by date and amount nearly all, both ways, and another's only by chance
 * (z-research-bot, docs/billkeeper-statements-research.md, B9). `score` is the smaller of the two shares.
 */
export function compareFiles(file: Paid[], account: Paid[], days: Days): { verdict: "same" | "different" | "unsure"; score: number } {
  if (!file.length) return { verdict: "unsure", score: 0 };
  const dates = file.map((l) => l.date).sort();
  const [first, last] = [dates[0], dates[dates.length - 1]];
  const a = file.filter((l) => days.some((d) => d.from <= l.date && l.date <= d.to));
  const b = account.filter((l) => first <= l.date && l.date <= last);
  if (a.length < ENOUGH || b.length < ENOUGH) return { verdict: "unsure", score: 0 };
  const theirs = tally(b, paidKey);
  let agree = 0;
  for (const [k, n] of tally(a, paidKey)) agree += Math.min(n, theirs.get(k) ?? 0);
  const score = Math.min(agree / a.length, agree / b.length);
  const most = Math.max(agree / a.length, agree / b.length);
  return { verdict: score >= 0.8 ? "same" : most < 0.2 ? "different" : "unsure", score };
}

/**
 * A file's new payments, split into those to keep and those that look the same as ones kept: one kept payment answers
 * for one new one. `repeats` are the file's payments already kept by their key: each has its kept one, which answers for
 * no other. By date and amount within one account; with the text too when the account isn't known.
 */
export function leaveOut(fresh: Line[], repeats: Line[], kept: Line[], known: boolean): { keep: Line[]; alike: Line[] } {
  const key = (l: Line) => (known ? paidKey(l) : `${paidKey(l)}|${l.text}`);
  const again = new Set(repeats.map((l) => l.key).filter(Boolean));
  const left = tally(kept.filter((l) => (known || l.text) && !(l.key && again.has(l.key))), key);
  // A repeat known from what was set aside, not from a kept payment: the kept one it looked like is spoken for.
  const byKey = new Set(kept.map((l) => l.key).filter(Boolean));
  for (const r of repeats) if (!byKey.has(r.key) && (left.get(key(r)) ?? 0) > 0) left.set(key(r), left.get(key(r))! - 1);
  const keep: Line[] = [];
  const alike: Line[] = [];
  for (const l of fresh) {
    const n = left.get(key(l)) ?? 0;
    if (n > 0) left.set(key(l), n - 1), alike.push(l);
    else keep.push(l);
  }
  return { keep, alike };
}

/**
 * Long numbers hidden: any run of digits, alone or joined by spaces, hyphens, dots or slashes, that adds up to 6 or
 * more digits ("1234 5678 9012" is an Aadhaar or account number), and the part of an email before the @. UPI ids made
 * of letters stay: they name who was paid.
 */
export function mask(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+\.[A-Za-z.]{2,})/g, "••••@$1")
    .replace(/\d(?:[\d\s./-]*\d)?/g, (m) => (m.replace(/\D/g, "").length >= 6 ? "••••" : m))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

// The bank's own lines. Not "autopay", "nach" or "charges": a Netflix autopay or an insurance NACH debit is a payment
// with a bill (z-research-bot). A tagged line still matches a bill that fits by name and amount, and the person can
// take a tag off.
const FEE = /\b(annual fee|joining fee|late fee|finance charges?|interest|int\.? ?(pd|paid|coll)|igst|cgst|sgst|gst on|markup|mark-up|dcc|cash ?(wdl|withdrawal)|atm wdl|loan emi|mutual fund)\b/i;
const OWN = /\b(own a\/?c|self transfer|to self|card payment|cc payment|credit card payment|payment received|bill ?pay.*card)\b/i;

/** A row the page read from a CSV, checked here: nothing the page sends is trusted. Credits are refused. */
export function lineOf(raw: unknown, statement: string): Line | null {
  const r = raw as { date?: unknown; text?: unknown; amount?: unknown; dir?: unknown; currency?: unknown; key?: unknown; fx?: unknown } | null;
  if (!r || typeof r !== "object" || r.dir !== "debit") return null;
  const date = typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : null;
  const amount = typeof r.amount === "number" && Number.isFinite(r.amount) && r.amount > 0 && r.amount < 1e10 ? Math.round(r.amount * 100) / 100 : null;
  if (!date || amount === null) return null;
  const text = mask(typeof r.text === "string" ? r.text : "");
  const fxRaw = r.fx as { amount?: unknown; currency?: unknown } | null | undefined;
  const fx =
    fxRaw && typeof fxRaw.amount === "number" && fxRaw.amount > 0 && typeof fxRaw.currency === "string" && /^[A-Z]{3}$/.test(fxRaw.currency)
      ? { amount: Math.round(fxRaw.amount * 100) / 100, currency: fxRaw.currency }
      : null;
  return {
    v: 1,
    statement,
    date,
    text,
    amount,
    dir: "debit",
    currency: typeof r.currency === "string" && /^[A-Z]{3}$/.test(r.currency) ? r.currency : null,
    fx,
    key: typeof r.key === "string" && /^[0-9a-f]{64}$/.test(r.key) ? r.key : null,
    kind: FEE.test(text) ? "fee" : OWN.test(text) ? "own" : null,
    bill: null,
    how: null,
    quiet: false,
  };
}

/** The line without its bill, which the person said it did not pay. The last 20 are remembered. */
export function refuse({ auto: _auto, checked: _checked, ...l }: Line): Line {
  return { ...l, bill: null, how: null, ...(l.bill ? { not: [...(l.not ?? []).filter((b) => b !== l.bill), l.bill].slice(-20) } : {}) };
}

const DAY = 86_400_000;
const dayNum = (d: string) => Date.parse(`${d}T12:00:00Z`) / DAY;

/** What a bill offers to be matched by. */
export interface BillForMatch {
  id: string;
  amount: number | null;
  currency: string | null;
  /** The bill's own date, else the day it came. */
  date: string;
  /** When it is due, if the bill says. */
  due: string | null;
  /** Names it goes by, the sender's domain first: it beats the legal name (Bundl Technologies is Swiggy). */
  names: string[];
  aside: boolean;
}

/** Payment gateways that hide the merchant at the start of a line; build the list from real files over time. */
const GATEWAY = /^(raz\*?|razorpay|payu\*?|pyu\*?|paytm\*?|cashfree\*?|billdesk|ccavenue|ind\*|www\.?|google \*?|apple\.com\/bill|amzn|upi[-/])+/i;
const STOP = new Set(["india", "pvt", "private", "ltd", "limited", "llp", "technologies", "technology", "solutions", "services", "pay", "online", "bank", "upi", "payment", "payments", "invoice", "bill", "store", "mail", "billing", "bangalore", "bengaluru", "mumbai", "delhi", "chennai", "hyderabad", "pune", "kolkata", "gurgaon", "gurugram", "noida", "india.com"]);

/** The words of a name worth looking for in a statement line ("airtel.in" gives "airtel"): 4 letters or more. */
export function nameWords(names: string[]): string[] {
  const out = new Set<string>();
  for (const n of names) {
    const base = n.toLowerCase().replace(/^www\./, "").replace(/\.(com|in|co|net|org|io|ai|app|co\.in)$/g, "");
    for (const w of base.split(/[^a-z0-9]+/)) if (w.length >= 4 && !STOP.has(w)) out.add(w);
  }
  return [...out];
}

/**
 * The rules for a tie made alone, by number. Raise it with any change to `fit` or `sureOf`: the Makers' count of right
 * and wrong ties is about one set of rules and starts again. 2: a name counts only from the start of a word. The test
 * "the rules for a tie made alone" fails when they change.
 */
export const RULE = 2;

/** A line names a seller: a word of theirs after anything but a letter ("mart" is not in "smartworks", "airtel" is in "0042AIRTEL"; a cut end is fine). */
const naming = (words: string, w: string) => words.startsWith(w) || new RegExp(`[^a-z]${w}`).test(words);

/** A line's words, gateway start stripped. */
const lineWords = (text: string) => text.toLowerCase().replace(GATEWAY, " ");

/** Not a round figure: not a multiple of 50 (Rs 500 by chance is everywhere; Rs 1,179.82 is not). */
export const notRound = (n: number) => Math.round(n * 100) % 5000 !== 0;

export interface Fit {
  score: number;
  /** The amount the same, to the paisa or once both are rounded to the rupee. */
  exact: boolean;
  named: boolean;
  /** Inside the narrow window a tie made alone needs. */
  tight: boolean;
  /** Paid in another currency: rupees over dollars in a believable band. Only ever a suggestion. */
  converted: boolean;
  /** Rupees off, when not exact (a gateway's fee): shown beside the suggestion. */
  diff: number;
}

/** How well a spend fits a bill, or null when it can't be the one. Suggestions: 10 days before the bill to 45 after. */
export function fit(line: Line, bill: BillForMatch, own: string | null): Fit | null {
  if (line.quiet || bill.aside || bill.amount === null || line.not?.includes(bill.id)) return null;
  // A statement is in its bank's money, rupees unless it said otherwise: never the person's own currency, which may
  // be learnt from dollar bills (the owner, 2026-12-03: "currency is wrong").
  const lc = line.currency ?? "INR";
  const bc = bill.currency ?? own ?? "INR";
  let exact = false;
  let converted = false;
  let diff = 0;
  if (lc === bc) {
    exact = Math.abs(line.amount - bill.amount) < 0.005 || Math.round(line.amount) === Math.round(bill.amount);
    diff = Math.round((line.amount - bill.amount) * 100) / 100;
    // A fee-sized gap above the bill (1 to 2 in 100) is a suggestion that shows the difference; nothing below it.
    if (!exact && (diff < 0 || diff > Math.max(2, bill.amount * 0.025))) return null;
  } else if (line.fx && line.fx.currency === bc) {
    exact = Math.abs(line.fx.amount - bill.amount) < 0.005;
    if (!exact) return null;
  } else if (lc === "INR" && (bc === "USD" || bc === "EUR" || bc === "GBP")) {
    // No rate feed: a believable band only, and only ever a suggestion.
    const rate = line.amount / bill.amount;
    const band = bc === "USD" ? [80, 100] : bc === "EUR" ? [85, 110] : [100, 125];
    if (rate < band[0] || rate > band[1]) return null;
    converted = true;
  } else return null;
  const gap = dayNum(line.date) - dayNum(bill.date);
  if (gap < -10 || gap > 45) return null;
  const words = lineWords(line.text);
  const named = nameWords(bill.names).some((w) => naming(words, w));
  // A line tagged as the bank's own fits only a bill it names, at the same amount.
  if (line.kind && !(named && exact)) return null;
  // A tie made alone: a receipt 3 days either side; a bill with a due date, its date to 7 days past due.
  const tight = bill.due ? gap >= -1 && dayNum(line.date) <= dayNum(bill.due) + 7 : Math.abs(gap) <= 3;
  return { score: (exact ? 4 : 1) + (named ? 3 : 0) + (tight ? 1 : 0) - Math.abs(gap) / 100 - (converted ? 2 : 0), exact, named, tight, converted, diff };
}

/**
 * A tie Zelfred makes alone: the amount exact, inside the narrow window, and either the name found, or the amount
 * not round and seen once among the spends in that window (`unique`). Never a converted amount.
 */
export const sureOf = (f: Fit, unique: boolean) => f.exact && !f.converted && f.tight && (f.named || unique);
