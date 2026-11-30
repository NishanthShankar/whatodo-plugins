/**
 * Statements (the owner, 2026-11-30): a bank or card statement's lines, checked against the bills. Each line that
 * paid a bill is tied to it; the lines with no bill are tagged on the page; a new bill is tried against the unpaid
 * lines. All matching is in this code, never jev: a statement's lines never leave BillKeeper.
 *
 * What is kept of a line: its date, its description with every run of 6 or more digits masked (UPI, reference and
 * account numbers), its amount and whether it is a debit or a credit. No balance, no account number.
 */

export interface Statement {
  v: 1;
  /** Where it came from: uploaded on the page (a CSV read in the browser), or later a read PDF. */
  source: "page" | "whatsapp" | "mail";
  /** Its file name, cleaned, to tell statements apart. */
  name: string | null;
  at: number;
  by: string | null;
  /** The folder this account's spending belongs to, once the person says so: matched unfiled bills go there. */
  book: string | null;
  /** First and last line dates. */
  from: string | null;
  to: string | null;
  count: number;
}

export interface Line {
  v: 1;
  statement: string;
  /** YYYY-MM-DD. */
  date: string;
  /** The description, masked, at most 120 characters. */
  text: string;
  /** Always positive; `dir` says which way. */
  amount: number;
  dir: "debit" | "credit";
  currency: string | null;
  /** The bill this line paid, and how it was tied: by Zelfred's matching, or by the person. */
  bill: string | null;
  how: "auto" | "person" | null;
  /** The person said this line needs no bill (a transfer, a fee). */
  quiet: boolean;
}

/** Every run of 6 or more digits, masked: references and account numbers never kept. */
export function mask(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\d[\d\s-]{4,}\d/g, (m) => (m.replace(/\D/g, "").length >= 6 ? "••••" : m))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

/** A row the page read from a CSV, checked here: nothing the page sends is trusted. */
export function lineOf(raw: unknown, statement: string): Line | null {
  const r = raw as { date?: unknown; text?: unknown; amount?: unknown; dir?: unknown; currency?: unknown } | null;
  if (!r || typeof r !== "object") return null;
  const date = typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : null;
  const amount = typeof r.amount === "number" && Number.isFinite(r.amount) && r.amount > 0 && r.amount < 1e10 ? Math.round(r.amount * 100) / 100 : null;
  const dir = r.dir === "credit" ? "credit" : r.dir === "debit" ? "debit" : null;
  if (!date || amount === null || !dir) return null;
  const currency = typeof r.currency === "string" && /^[A-Z]{3}$/.test(r.currency) ? r.currency : null;
  return { v: 1, statement, date, text: mask(typeof r.text === "string" ? r.text : ""), amount, dir, currency, bill: null, how: null, quiet: false };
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
  /** Words naming who it is from: company domain, seller, folder. */
  names: string[];
  aside: boolean;
}

/** The words of a name worth looking for in a statement line ("airtel.in" gives "airtel"). */
export function nameWords(names: string[]): string[] {
  const out = new Set<string>();
  for (const n of names) {
    const base = n.toLowerCase().replace(/\.(com|in|co|net|org|io|ai|app|co\.in)$/g, "").replace(/^www\./, "");
    for (const w of base.split(/[^a-z0-9]+/)) if (w.length >= 4 && !STOP.has(w)) out.add(w);
  }
  return [...out];
}
const STOP = new Set(["private", "limited", "india", "services", "technologies", "solutions", "invoice", "bill", "payment", "store", "online", "mail", "billing"]);

/** How well a line fits a bill, or null when it can't be the one. */
export function fit(line: Line, bill: BillForMatch, own: string | null): { score: number; exact: boolean; named: boolean; near: boolean } | null {
  if (line.dir !== "debit" || line.quiet || bill.aside || bill.amount === null) return null;
  const lc = line.currency ?? own;
  const bc = bill.currency ?? own;
  if (lc && bc && lc !== bc) return null;
  const diff = Math.abs(line.amount - bill.amount);
  const exact = diff < 0.005;
  if (!exact && diff > Math.max(1, bill.amount * 0.01)) return null;
  // Paid from 3 days before the bill's date (a card charge before the receipt) to 45 after (paid on its due date).
  const gap = dayNum(line.date) - dayNum(bill.date);
  if (gap < -3 || gap > 45) return null;
  const text = line.text.toLowerCase();
  const named = nameWords(bill.names).some((w) => text.includes(w));
  const near = Math.abs(gap) <= 3;
  return { score: (exact ? 4 : 2) + (named ? 3 : 0) + (near ? 1 : 0) - Math.abs(gap) / 100, exact, named, near };
}

/** A tie Zelfred makes alone: one candidate only, the amount exact, and the name or the date fitting. */
export const sureOf = (f: { exact: boolean; named: boolean; near: boolean }) => f.exact && (f.named || f.near);
