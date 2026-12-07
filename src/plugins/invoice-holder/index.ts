import { definePlugin, type Json, type Kit, type MailEvent, type Photo, type Sender } from "../../sdk";
import { ASIDE_DAYS, BOOK_EMOJI, BOOKS, BOOKS_TOO, MAIL_SUMMARY_MANY, MAIL_SUMMARY_ONE, NO_NOTE, copy, KEPT, money, NEVER_A_BOOK, type BookLine } from "./copy";
import { compareFiles, type Days, fit, groupsOf, leaveOut, lineOf, mask, names, notRound, payeeWord, refuse, REIMBURSEMENT, RULE, SALARY, sureOf, type BillForMatch, type Line, type Role, type Skip, type Statement } from "./statements";
import { bare, cleanGst, cleanName, CURRENCIES, MAX_NAME, MAX_NOTE, oneEmoji, readWords, type Currency } from "./words";

/**
 * BillKeeper (id "invoice-holder"; called InvoiceHolder until 1.1.0)
 *
 * Bills, sorted by whose they are. A photo sent in the group is a bill; so is a picture put on
 * the page. A bill is filed under a book (a business or a person) by a reaction with the
 * book's emoji, a reply with the book's name, a caption, a poll, or a tap on the page. Zelfred
 * answers with reactions: 👍 when a bill is kept, changed to the book's emoji when it is filed.
 * Step 1 of three (docs/invoice-holder-brief.md in the whatodo repo): nothing is sent on to
 * anyone, and nothing is read from the picture.
 *
 * Storage
 *   books  key: book id   data: Book   sort: order
 *   bills  key: bill id   data: Bill   sort: when it came (ms)
 *   state  key: "taught"      1 once the first bill was explained
 *          key: "understood"  1 once a caption's reading was said back
 *          key: "asking"      { bill } while the first book's name is asked for
 *          key: "batch"       { id, at }: the pictures sent together a moment ago
 *          key: "weekly"      the day the last "waiting" reminder went
 *          key: "month"       the month (YYYY-MM) the last monthly line was about
 */

/** The weekly reminder goes on this day (0 Sunday) at REMIND_HOUR, when bills wait for a folder. */
export const REMIND_DAY = 0;
export const REMIND_HOUR = 10;
/** The month's line goes on the 1st at this hour, about the month before. */
export const MONTH_HOUR = 9;
/** A plain line this soon after the note question is its answer, while it is the one open question. */
export const NOTE_WINDOW_MS = 10 * 60_000;
/** A mail older than this when the app hears of it (the catch-up of held mail) is never asked about. */
export const CATCHUP_MS = 60 * 60_000;
/** No note questions from NIGHT_FROM to NIGHT_TO, the person's time; they are not held for later either (z-research-bot: that steps round the cap). */
export const NIGHT_FROM = 22;
export const NIGHT_TO = 8;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Day of the week of a YYYY-MM-DD, 0 for Sunday, without a Date. */
export function weekday(day: string): number {
  let [y, m, d] = day.split("-").map(Number);
  if (m < 3) {
    m += 12;
    y -= 1;
  }
  const k = y % 100;
  const j = Math.floor(y / 100);
  const h = (d + Math.floor((13 * (m + 1)) / 5) + k + Math.floor(k / 4) + Math.floor(j / 4) + 5 * j) % 7;
  return (h + 6) % 7;
}

/** The month before a YYYY-MM-DD, as YYYY-MM. */
function monthBefore(day: string): string {
  const [y, m] = day.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/** Books with an emoji, the ones that can be filed to from WhatsApp. More can exist on the page. */
export const EMOJI_BOOKS = 7;
/** Pictures sent within this of each other came together. */
export const BATCH_MS = 2 * 60_000;
/** The history kept per bill. */
const HISTORY = 30;
/** A poll holds 12 options; a reply that needs one asks about the first 12 books. */
const POLL = 12;

export type Kind = "business" | "person";

export interface Book {
  name: string;
  /** The emoji that files a bill here from WhatsApp; null for books past the seventh. */
  emoji: string | null;
  kind: Kind;
  /** A business's GST number; kept now, used once bills come by mail. */
  gst: string | null;
  order: number;
  at: number;
}

export type How = "reaction" | "reply" | "caption" | "poll" | "page" | "first" | "sender" | "gstin" | "seller" | "guess" | "label" | "mailbox" | "statement";

/** Filed by the person's own hand: what Zelfred may learn from (a label's folder, since 1.11.0). */
const BY_HAND: How[] = ["reaction", "reply", "caption", "poll", "page", "first"];

/** What Zelfred read inside a mailed PDF (SDK 1.35.0): "the bill says", never stated as true. Since 1.7.0. */
export interface BillFacts {
  amount?: number;
  currency?: string;
  date?: string;
  due?: string;
  number?: string;
  gstins?: string[];
  seller?: string;
  /** The company domain the PDF itself prints most ("airtel.in"): a name only, never proof. Since 1.10.0. */
  site?: string;
}

export interface BillFile {
  id: string;
  /** "image/jpeg" today; a PDF once bills come by mail. */
  type: string;
  /** Bytes, when known (mailed PDFs, since 1.3.0). */
  size?: number;
  /** "receipt": the receipt that came with the bill's invoice in the same mail, same amount and number. Since 1.13.0. */
  role?: "receipt";
}

/**
 * A mail's PDFs, with each receipt joined to its invoice (the owner, 2026-11-27: "same amount and same invoice number"):
 * Stripe and the like send both, and the payment must count once. A file named like a receipt is the receipt.
 */
function joinReceipts<T extends { name: string | null; facts: BillFacts | null }>(items: T[]): { main: T; receipts: T[] }[] {
  const key = (x: T) => (x.facts?.amount !== undefined && x.facts?.number ? `${x.facts.amount}|${x.facts.number.replace(/[^a-z0-9]/gi, "").toUpperCase()}` : null);
  const groups: { main: T; receipts: T[] }[] = [];
  for (const it of items) {
    const k = key(it);
    const g = k ? groups.find((x) => key(x.main) === k) : undefined;
    if (!g) groups.push({ main: it, receipts: [] });
    else if (/receipt/i.test(g.main.name ?? "") && !/receipt/i.test(it.name ?? "")) {
      g.receipts.unshift(g.main);
      g.main = it;
    } else g.receipts.push(it);
  }
  return groups;
}

export interface BillEvent {
  at: number;
  what: "came" | "filed" | "unfiled" | "changed" | "read" | "aside" | "back";
  how?: How;
  book?: string | null;
  by?: string | null;
}

export interface Bill {
  /** Shape version, so the next steps add to it. */
  v: 1;
  /** Where it came from. "mail": sent to the person's Zelfred mail address (since 1.2.0). */
  source: "whatsapp" | "page" | "mail";
  /** Its pictures, or its PDFs for a bill that came by mail. */
  files: BillFile[];
  /** For a bill that came by mail: who sent it (as Zelfred proved it), the person's label and Zelfred's mail id. */
  mail?: {
    from: string;
    domain: string;
    label: string;
    id: string;
    /** "mailbox" when it came from the person's own address: a forward. Since 1.3.0. */
    kind?: "company" | "mailbox";
    /** Which of the mail's PDFs this is, and how many it brought; each PDF is its own bill. Since 1.3.0. */
    part?: number;
    of?: number;
    /** The PDF's file name as sent, when Zelfred passes one. Since 1.3.0. */
    name?: string | null;
    /** The mail's Message-ID, only to link back to it in Gmail; never shown as text, sent or logged. Since 1.8.0. */
    msg?: string | null;
    /** For a forward: the original sender's domain as Zelfred read it from the forward, unchecked; to name it only. Since 1.9.0. */
    forwarded?: string | null;
    /** When the mail (for a forward, the original) was sent, as its sender wrote it: to order bills as a mailbox would. Since 1.12.0. */
    sent?: number | null;
  } | null;
  /** Who sent it (`sender.id`), even though only one person can today. */
  by: string | null;
  at: number;
  /** "to-tag" or "filed" today; "waiting", "sent" and "held" come with accountants. */
  state: "to-tag" | "filed";
  book: string | null;
  tagged: { how: How; by: string | null; at: number } | null;
  amount: number | null;
  /** The date on the bill, YYYY-MM-DD, when someone gave it. */
  billDate: string | null;
  note: string | null;
  /** The amount's currency; null for the person's own (or rupees). Since 1.6.0; any ISO code the reader found since 1.7.0. */
  currency?: string | null;
  /** What the PDF reader found in this bill, when it could read it. Since 1.7.0. */
  facts?: BillFacts | null;
  /**
   * Set aside as not a bill (a ticket, a statement): kept, in "Not bills", never in the lists, sums or WhatsApp lines.
   * "reader" when Zelfred's reader said so, "person" when they put it there. Since 1.9.0.
   */
  aside?: { sort: string; by: "reader" | "person"; at: number } | null;
  /** When the daily catch-up read it again for its company's name, so it is read once. Since 1.10.0. */
  caught?: number | null;
  /** A PDF sent in WhatsApp: its file name, for the small line under the title. Since 1.16.0. */
  fileName?: string | null;
  /** When "Read again" was asked and not answered yet. Since 1.8.0. */
  reading?: number | null;
  /** Why the last reading found nothing: "locked", "picture" or "failed"; null when it read. Since 1.8.0. */
  unread?: "locked" | "picture" | "failed" | "limit" | null;
  /** The bill's short name, its title on the page; apart from the note since 1.5.0. */
  name?: string | null;
  /** Pictures sent together share this. */
  batch: string | null;
  history: BillEvent[];
  /** When BillKeeper asked for a note on this bill in WhatsApp (mailed bills, since 1.4.0). */
  asked?: number | null;
  /** How the note question was answered: "no" when they said no note. Since 1.4.0. */
  noteBy?: "now" | "reply" | "no" | null;
}

/** Whether to ask for a note when a sender's bill comes: "auto" follows the routine rules, the page can force either way. */
export interface SenderPref {
  ask: "auto" | "yes" | "no";
}

interface BillRef {
  kind: "bill";
  id: string;
}
/** The note question about the bills of one mail. Its own kind: an answer is a note, never read for a folder or an amount. */
interface NoteRef {
  kind: "note";
  bills: string[];
}
const isNoteRef = (r: unknown): r is NoteRef => !!r && typeof r === "object" && (r as NoteRef).kind === "note" && Array.isArray((r as NoteRef).bills);

interface WhichRef {
  kind: "which";
  bill: string;
  books: string[];
}

const billRef = (id: string) => ({ kind: "bill", id }) as unknown as Json;
const isBillRef = (r: unknown): r is BillRef => !!r && typeof r === "object" && (r as BillRef).kind === "bill" && typeof (r as BillRef).id === "string";
const isWhichRef = (r: unknown): r is WhichRef =>
  !!r && typeof r === "object" && (r as WhichRef).kind === "which" && typeof (r as WhichRef).bill === "string" && Array.isArray((r as WhichRef).books);

async function allBooks(kit: Kit): Promise<{ id: string; book: Book }[]> {
  return (await kit.store.list<Book>("books")).map((r) => ({ id: r.key, book: r.data }));
}

const lines = (books: { book: Book }[]): BookLine[] => books.map(({ book }) => ({ emoji: book.emoji, name: book.name }));

const senderOf = (sender: Sender | undefined): string | null => sender?.id ?? null;

function withEvent(bill: Bill, e: BillEvent): Bill {
  return { ...bill, history: [...bill.history, e].slice(-HISTORY) };
}

/** The next free emoji for a new book, or null when seven books have one already. */
function nextEmoji(books: { book: Book }[]): string | null {
  const used = new Set(books.map((b) => (b.book.emoji ? bare(b.book.emoji) : null)).filter(Boolean));
  if (used.size >= EMOJI_BOOKS) return null;
  return BOOK_EMOJI.find((e) => !used.has(bare(e))) ?? null;
}

async function makeBook(kit: Kit, name: string, kind: Kind = "business", gst: string | null = null, emoji?: string | null): Promise<{ id: string; book: Book }> {
  const books = await allBooks(kit);
  const order = books.length ? Math.max(...books.map((b) => b.book.order)) + 1 : 0;
  const book: Book = { name, emoji: emoji === undefined ? nextEmoji(books) : emoji, kind, gst, order, at: kit.now };
  const id = kit.id();
  await kit.store.put("books", id, book as unknown as Json, order);
  return { id, book };
}

/** The mark Zelfred puts on a bill's message: the book's emoji when it is filed, 👍 otherwise. */
const markOf = (book: Book | null) => (book?.emoji ? book.emoji : KEPT);

/**
 * File a bill under a book (or take it out, with null), and show it in WhatsApp. `react` puts
 * the mark on the message being handled, for a bill that arrived in this very message.
 */
async function file(kit: Kit, id: string, bookId: string | null, how: How, by: string | null, opts: { react?: boolean } = {}): Promise<Bill | null> {
  const bill = await kit.store.get<Bill>("bills", id);
  if (!bill) return null;
  const book = bookId ? await kit.store.get<Book>("books", bookId) : null;
  if (bookId && !book) return bill;
  const next: Bill = withEvent(
    { ...bill, book: book ? bookId : null, state: book ? "filed" : "to-tag", tagged: book ? { how, by, at: kit.now } : null },
    { at: kit.now, what: book ? "filed" : "unfiled", how, book: book ? bookId : null, by },
  );
  await kit.store.put("bills", id, next as unknown as Json);
  // A bill sent to a +label address and filed by hand ties that label to the folder: the next ones go there unasked
  // (the owner, 2026-11-27: "which email it came from ... thats a important what to auto file"). Settings can undo it.
  if (book && bookId && BY_HAND.includes(how) && bill.mail?.label) await kit.store.put("labels", bill.mail.label.toLowerCase(), { book: bookId, at: kit.now } as unknown as Json);
  if (bill.source === "whatsapp") {
    if (opts.react) kit.react(markOf(book));
    else kit.reactTo(billRef(id), markOf(book));
  }
  return next;
}

/** Ask which book, with a poll of the books. */
function askWhich(kit: Kit, bill: string, books: { id: string; book: Book }[]) {
  const shown = books.slice(0, POLL);
  if (shown.length < 2) return;
  kit.ask(
    copy.whichBook(),
    shown.map(({ book }) => `${book.emoji ? `${book.emoji} ` : ""}${book.name}`),
    { ref: { kind: "which", bill, books: shown.map((b) => b.id) } as unknown as Json, confirm: false },
  );
}

/** The pictures sent within a moment of each other share a batch. */
async function batchFor(kit: Kit): Promise<string> {
  const last = await kit.store.get<{ id: string; at: number }>("state", "batch");
  const id = last && kit.now - last.at <= BATCH_MS ? last.id : kit.id();
  await kit.store.put("state", "batch", { id, at: kit.now });
  return id;
}

/**
 * A mail to the person's Zelfred mail address with a PDF: a bill, waiting for a folder like a photo. If an earlier bill
 * from the same sender was filed, this one goes in the same folder. Nothing is sent in WhatsApp: the weekly count
 * names the bills waiting (the platform's cap on lines for mail is not built yet). A mail with no PDF is not a bill.
 */
/** "monid.com" as a name in a question: "Monid". Never the address or the domain itself (WhatsApp would make it a link). */
function brandOf(domain: string): string {
  const parts = domain.toLowerCase().split(".").filter((p) => p && !/^(?:www|mail|email|e|billing|bills|invoice|invoices|noreply|no-reply|alerts|info|accounts|notify)$/.test(p));
  const first = parts[0] ?? domain;
  return first.charAt(0).toUpperCase() + first.slice(1);
}

const isNoNote = (text: string) => NO_NOTE.includes(text.toLowerCase().replace(/[.!\s]+$/g, "").trim());

/**
 * A sender whose bills are routine, so no note is asked for (my default, not the owner's ruling; see the brief):
 * three earlier mails each 25 to 35 days after the one before with no note on any, or the last two questions for
 * this sender left with no note. A note on any of the sender's bills breaks the second rule.
 */
function routine(all: { data: Bill }[], from: string): boolean {
  const mine = all.map((r) => r.data).filter((b) => b.source === "mail" && b.mail?.from === from);
  // One entry per mail, its first PDF.
  const mails = [...new Map(mine.map((b) => [b.mail!.id, b])).values()].sort((a, b) => a.at - b.at);
  const notedAny = (id: string) => mine.some((b) => b.mail?.id === id && b.note);
  const last = mails.slice(-3);
  if (last.length === 3 && !last.some((b) => notedAny(b.mail!.id))) {
    const day = 24 * 3600_000;
    const gaps = [last[1].at - last[0].at, last[2].at - last[1].at];
    if (gaps.every((g) => g >= 25 * day && g <= 35 * day)) return true;
  }
  const asked = mails.filter((b) => b.asked).slice(-2);
  return asked.length === 2 && asked.every((b) => !notedAny(b.mail!.id));
}

const night = (kit: Kit) => {
  const h = kit.time.hour(kit.now);
  return h >= NIGHT_FROM || h < NIGHT_TO;
};

/** Ask for a note on one mail's bills, as one message that carries their ref. */
async function askNote(kit: Kit, ids: string[], who: string | null) {
  const first = !(await kit.store.get("state", "noteFirst"));
  if (first) await kit.store.put("state", "noteFirst", 1);
  kit.send((first ? copy.noteAskFirst : copy.noteAsk)({ who, count: ids.length }), { ref: { kind: "note", bills: ids } as unknown as Json });
  for (const id of ids) {
    const b = await kit.store.get<Bill>("bills", id);
    if (b) await kit.store.put("bills", id, { ...b, asked: kit.now } as unknown as Json);
  }
  // One open question takes a plain line; two at once take none, a reply is needed (my default).
  const open = await kit.store.get<{ bills: string[]; at: number } | { none: true; at: number }>("state", "noteOpen");
  if (open && kit.now - open.at <= NOTE_WINDOW_MS) await kit.store.put("state", "noteOpen", { none: true, at: kit.now });
  else await kit.store.put("state", "noteOpen", { bills: ids, at: kit.now });
}

/** Whether a mail's bills get the note question now, later (night), or never. */
async function noteQuestion(kit: Kit, e: MailEvent, ids: string[]) {
  if (kit.now - e.at > CATCHUP_MS) return;
  const own = e.from.kind === "mailbox";
  if (!own) {
    const pref = (await kit.store.get<SenderPref>("senders", e.from.address.toLowerCase()))?.ask ?? "auto";
    if (pref === "no") return;
    if (pref === "auto") {
      const all = (await kit.store.list<Bill>("bills")).filter((r) => !ids.includes(r.key));
      if (routine(all, e.from.address)) return;
    }
  }
  // The platform caps lines caused by mail (SDK 1.34.0); when none are left for this mail, ask nothing and open no
  // window, or a plain line would become a note on a bill the person was never asked about.
  if (e.lines !== undefined && e.lines <= 0) return;
  if (night(kit)) return;
  await askNote(kit, ids, own ? null : brandOf(e.from.domain));
}

/** Their answer to a note question: the whole text is the note, or "no". */
async function takeNote(kit: Kit, ids: string[], text: string, how: "now" | "reply", by: string | null) {
  await kit.store.delete("state", "noteOpen");
  const no = isNoNote(text);
  const note = text.replace(/\s+/g, " ").trim().slice(0, MAX_NOTE);
  let any = false;
  for (const id of ids) {
    const b = await kit.store.get<Bill>("bills", id);
    if (!b) continue;
    any = true;
    const next: Bill = no ? { ...b, noteBy: "no" } : withEvent({ ...b, note, noteBy: how }, { at: kit.now, what: "changed", how: "reply", by });
    await kit.store.put("bills", id, next as unknown as Json);
  }
  if (!any) return kit.send(copy.gone());
  // The first note gets words, once; after that the 👍 is the whole answer. A reaction or a reply, never both.
  if (!no && !(await kit.store.get("state", "noteTaught"))) {
    await kit.store.put("state", "noteTaught", 1);
    return kit.send(copy.noteTaught());
  }
  kit.react(KEPT);
}

/** Reads asked today (UTC), counted here so the nightly catch-up leaves the person their share. Since 1.14.0. */
const CATCHUP_SHARE = 10;
async function readsToday(kit: Kit): Promise<number> {
  const r = await kit.store.get<{ day: string; n: number }>("state", "reads");
  return r?.day === new Date(kit.now).toISOString().slice(0, 10) ? r.n : 0;
}
async function countRead(kit: Kit) {
  const day = new Date(kit.now).toISOString().slice(0, 10);
  await kit.store.put("state", "reads", { day, n: (await readsToday(kit)) + 1 } as unknown as Json);
}

/** Who a bill is from, for learning what to set aside: the forward's original domain, else the sender's. */
const whoOf = (b: Bill) => (b.mail?.forwarded ?? b.mail?.domain ?? "").toLowerCase() || null;

/** Per sender: how often a bill set aside was brought back, and how often the person set one aside by hand. */
interface Learned {
  back: number;
  hand: number;
}

/**
 * Whether a bill is set aside (z-research-bot, docs/bill-or-not-research.md): when the reader says "not-bill", unless
 * this sender's bills were brought back twice; and always once the person set two of this sender's aside by hand.
 * "unsure" is a bill.
 */
function asideFor(read: unknown, learned: Learned | null, now: number): Bill["aside"] {
  const r = read as { kind?: string; sort?: string } | undefined;
  const sort = typeof r?.sort === "string" && /^[a-z]{1,20}$/.test(r.sort) ? r.sort : "other";
  if ((learned?.hand ?? 0) >= 2) return { sort, by: "reader", at: now };
  if (r?.kind === "not-bill" && (learned?.back ?? 0) < 2) return { sort, by: "reader", at: now };
  return null;
}

/** Counts for measuring the reader, with no text: set aside by it, brought back, set aside by hand. */
async function countAside(kit: Kit, who: string | null, field: "reader" | "back" | "hand") {
  const stats = (await kit.store.get<Record<string, number>>("state", "notBills")) ?? {};
  await kit.store.put("state", "notBills", { ...stats, [field]: (stats[field] ?? 0) + 1 } as unknown as Json);
  if (!who || field === "reader") return;
  const l = (await kit.store.get<Learned>("sorting", who)) ?? { back: 0, hand: 0 };
  await kit.store.put("sorting", who, { ...l, [field]: l[field] + 1 } as unknown as Json);
}

/** The facts the reader found in one file, or null when it couldn't read it. */
function factsOf(f: MailEvent["files"][number]): BillFacts | null {
  return factsFrom((f as { read?: unknown }).read);
}

function factsFrom(read: unknown): BillFacts | null {
  const r = read as ({ state?: string } & BillFacts) | undefined;
  if (!r || r.state !== "read") return null;
  const facts: BillFacts = {};
  if (typeof r.amount === "number" && Number.isFinite(r.amount) && r.amount >= 0) facts.amount = r.amount;
  if (typeof r.currency === "string" && /^[A-Z]{3}$/.test(r.currency)) facts.currency = r.currency;
  for (const k of ["date", "due"] as const) if (typeof r[k] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r[k]!)) facts[k] = r[k];
  if (typeof r.number === "string" && r.number.trim()) facts.number = r.number.trim().slice(0, 40);
  if (Array.isArray(r.gstins)) facts.gstins = r.gstins.filter((g) => typeof g === "string" && /^\d{2}[A-Z0-9]{13}$/.test(g)).slice(0, 4);
  if (typeof r.seller === "string" && r.seller.trim()) facts.seller = r.seller.replace(/\s+/g, " ").trim().slice(0, 80);
  if (typeof (r as { site?: unknown }).site === "string" && /^[a-z0-9.-]{3,253}\.[a-z]{2,}$/i.test((r as { site: string }).site)) facts.site = (r as { site: string }).site.toLowerCase();
  return facts;
}

/** The seller's name as jev may see it: letters and spaces only, 60 characters at most (z-research-bot). */
const lettersOnly = (s: string) => s.replace(/[^\p{L}\s]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);

/**
 * Where a mailed bill goes, first that fits (z-research-bot, 2026-11-27): a GST number on it that is exactly one
 * folder's; the folder the last bill from this proven sender went to (never for a forward); the seller's name against
 * folder names, in our own code. Null when none fits; jev is asked after, as a guess.
 */
function folderFor(
  books: { id: string; book: Book }[],
  all: { data: Bill }[],
  e: MailEvent | null,
  facts: BillFacts | null,
  labels: Map<string, string> = new Map(),
): { book: string; how: How } | null {
  const has = (id: string | null | undefined) => !!id && books.some((b) => b.id === id);
  // 1. The +label it was sent to, once the person has filed one of its bills (owner, 2026-11-27).
  const label = e?.label?.toLowerCase();
  if (label && has(labels.get(label))) return { book: labels.get(label)!, how: "label" };
  // 2. The Gmail account a forward came through, when every bill filed from it so far went to one folder (3 at least), shown as a guess.
  if (e && e.from.kind === "mailbox") {
    const went = new Set(all.filter((r) => r.data.source === "mail" && r.data.mail?.from === e.from.address && r.data.book && r.data.tagged?.how !== "guess").map((r) => r.data.book));
    const count = all.filter((r) => r.data.source === "mail" && r.data.mail?.from === e.from.address && r.data.book).length;
    if (went.size === 1 && count >= 3) {
      const only = [...went][0];
      if (has(only)) return { book: only!, how: "mailbox" };
    }
  }
  const gst = new Set(facts?.gstins ?? []);
  const byGst = books.filter((b) => b.book.gst && gst.has(b.book.gst));
  if (byGst.length === 1) return { book: byGst[0].id, how: "gstin" };
  if (e && e.from.kind !== "mailbox") {
    const earlier = all.filter((r) => r.data.source === "mail" && r.data.mail?.from === e.from.address && r.data.book).sort((a, b) => b.data.at - a.data.at)[0];
    if (earlier?.data.book && books.some((b) => b.id === earlier.data.book)) return { book: earlier.data.book, how: "sender" };
  }
  if (facts?.seller) {
    const read = readWords(facts.seller, books.map((b) => ({ id: b.id, name: b.book.name })));
    if (read.book) return { book: read.book, how: "seller" };
  }
  return null;
}

/** What a bill offers a statement line: its amount and date, and the names it goes by. */
function forMatch(kit: Kit, id: string, b: Bill): BillForMatch {
  // The person's own day, not UTC's: a bill mailed in India before 5:30am belongs to that day (z-research-bot,
  // docs/timezones-research.md section 14). The folder's name is not the seller's, so it is not one of the names.
  const day = b.billDate ?? kit.time.day(b.mail?.sent ?? b.at);
  const names = [b.mail?.forwarded, b.mail?.kind !== "mailbox" ? b.mail?.domain : null, b.facts?.site, b.facts?.seller, b.name].filter((x): x is string => !!x);
  return { id, amount: b.amount, currency: b.currency ?? null, date: day, due: b.facts?.due ?? null, names, aside: !!b.aside };
}

/** A payment as listed. One list is read per call and changed in step with the store: Convex caps what a call may read. */
type Row = { key: string; data: Line };

/**
 * One call may write about 4,000 rows, so statements are worked through in parts (kit.soon, SDK 1.50.0): this many
 * payments added, changed or removed in a call, and this many bills matched, each of which writes a few rows more.
 */
const PART = 1000;
const MATCHES = 150;

/** A large statement's payments still to be added, checked and masked, in records of PART. */
interface Rest {
  statement: string;
  lines: Line[];
}

/**
 * Statements still being added or matched, and the line WhatsApp was promised about them. Kept until it is said, so a
 * chain that stopped half way still says it when the daily schedule picks it up, and never twice.
 */
interface Promised {
  tell: "kept" | "held" | null;
  ids: string[];
  kept: number;
  /** Payments left out as the same as ones kept. */
  left?: number;
}

/**
 * Payments set aside from a file because they look the same as ones already kept, in records of PART: shown on the
 * page, to keep after all or let go, and let go after ASIDE_DAYS. `statement` is the file's, or null when nothing else of it was kept.
 */
interface Alike {
  batch: string;
  statement: string | null;
  source: Statement["source"];
  name: string | null;
  at: number;
  lines: Line[];
}

/** What BillKeeper carries on with. */
type Soon = { kind: "rest"; promise: string } | { kind: "tidy" } | { kind: "remove"; id: string } | { kind: "quiet"; ids: string[] } | { kind: "quietPayee"; word: string } | { kind: "forget"; word: string } | { kind: "payouts"; ids: string[]; name: string | null; role: Role };
const soon = (kit: Kit, s: Soon) => kit.soon(s as unknown as Json);

/** Keeps a line and the list in step. */
async function putLine(kit: Kit, row: Row, data: Line) {
  row.data = data;
  await kit.store.put("lines", row.key, data as unknown as Json);
}

/**
 * Ties statement lines to bills where Zelfred is sure (statements.ts, `sureOf`): the line has one such bill, and the
 * bill has no other such line. A tied bill in no folder goes to the statement's folder, when the person named one.
 * Run after a statement comes and whenever a bill gets its amount, so a new invoice finds its unpaid line.
 */
async function autoMatch(kit: Kit, given?: Kept): Promise<"done" | "more" | "waiting"> {
  const all = given ?? (await keptSoFar(kit));
  // Half a statement would make an amount that comes twice look unique: the last part matches for everyone (addRest).
  if (all.more) return "waiting";
  const lines = all.have;
  if (!lines.length) return "done";
  const own = (kit.person.currency ?? "INR") as string;
  const books = new Map((await allBooks(kit)).map((b) => [b.id, b.book]));
  const tied = new Set(lines.map((l) => l.data.bill).filter(Boolean));
  const bills = (await kit.store.list<Bill>("bills")).filter((r) => !tied.has(r.key) && r.data.amount !== null && !r.data.aside).map((r) => ({ r, m: forMatch(kit, r.key, r.data) }));
  // Worked in date order, one to one: a spend takes one bill, a bill one spend.
  const open = lines.filter((l) => !l.data.bill && !l.data.quiet).sort((a, b) => (a.data.date < b.data.date ? -1 : 1));
  const sure = new Map<string, string[]>();
  const pick = new Map<string, string>();
  const byName = new Set<string>();
  // A tie made alone needs the same amount, to the rupee, so only those bills are looked at: every payment against every
  // bill runs past Convex's one second at about 10,000 payments.
  const rupees = (currency: string, amount: number) => `${currency} ${Math.round(amount)}`;
  const byAmount = new Map<string, typeof bills>();
  for (const b of bills) {
    const k = rupees(b.m.currency ?? own, b.m.amount!);
    byAmount.set(k, [...(byAmount.get(k) ?? []), b]);
  }
  const paise = (amount: number) => Math.round(amount * 100);
  const sameAmount = new Map<number, number[]>();
  for (const o of open) {
    const days = sameAmount.get(paise(o.data.amount));
    if (days) days.push(Date.parse(o.data.date));
    else sameAmount.set(paise(o.data.amount), [Date.parse(o.data.date)]);
  }
  for (const l of open) {
    const near = [...new Set([...(byAmount.get(rupees(l.data.currency ?? "INR", l.data.amount)) ?? []), ...(l.data.fx ? (byAmount.get(rupees(l.data.fx.currency, l.data.fx.amount)) ?? []) : [])])];
    if (!near.length) continue;
    const fits = near
      .map((b) => {
        const f = fit(l.data, b.m, own);
        if (!f) return null;
        // An amount with no name counts only when it is not round and seen once among the spends around the bill.
        const unique =
          notRound(l.data.amount) &&
          (sameAmount.get(paise(l.data.amount)) ?? []).filter((d) => Math.abs(d - Date.parse(b.m.date)) <= 45 * 86_400_000).length === 1;
        if (!sureOf(f, unique)) return null;
        if (f.named) byName.add(l.key);
        return b;
      })
      .filter((b): b is (typeof bills)[number] => !!b);
    if (fits.length !== 1) continue;
    pick.set(l.key, fits[0].r.key);
    sure.set(fits[0].r.key, [...(sure.get(fits[0].r.key) ?? []), l.key]);
  }
  const statements = new Map((await kit.store.list<Statement>("statements")).map((r) => [r.key, r.data]));
  const byKey = new Map(lines.map((l) => [l.key, l]));
  let made = 0;
  for (const [lineId, billId] of pick) {
    if ((sure.get(billId) ?? []).length !== 1) continue;
    if (++made > MATCHES) return "more";
    const row = byKey.get(lineId)!;
    const l = row.data;
    const by = byName.has(lineId) ? "name" : "amount";
    // A new tie is a new question for the Makers, whatever was said of the one before it.
    const { checked: _checked, ...rest } = l;
    await putLine(kit, row, { ...rest, bill: billId, how: "auto", auto: { rule: RULE, by } });
    kit.count(`tie-by-${by}`);
    // Only a bill in no folder is filed by its account: a GST number, a label or the person's own choice wins.
    const book = statements.get(l.statement)?.book;
    const bill = bills.find((b) => b.r.key === billId)!.r.data;
    if (book && !bill.book && books.has(book)) await file(kit, billId, book, "statement", null);
  }
  return "done";
}

/** A bill changed or a payment opened: matched now, or carried on with in a moment. */
async function match(kit: Kit) {
  if ((await autoMatch(kit)) === "more") soon(kit, { kind: "tidy" });
}

/**
 * Matching to its end, then the skips: a payment still waiting for its bill must not be skipped first (z-research-bot).
 * True when all of it is done; else the caller carries on with it.
 */
async function settle(kit: Kit, all: Kept): Promise<boolean> {
  return (await autoMatch(kit, all)) === "done" && (await skipSome(kit, all));
}

/** Every payment kept, and the keys of those still waiting to be added; `room` is what this call may still add, `more` that parts of a statement wait. */
interface Kept {
  have: Row[];
  seen: Set<string>;
  room: number;
  more: boolean;
  /** Payments kept but still waiting to be added, and the statements, so a file is compared with all there is. */
  coming: Line[];
  statements: { key: string; data: Statement }[];
}

async function keptSoFar(kit: Kit): Promise<Kept> {
  const every = await kit.store.list<Statement>("statements");
  const going = new Set(every.filter((s) => s.data.removing).map((s) => s.key));
  const have = (await kit.store.list<Line>("lines")).filter((r) => !going.has(r.data.statement)).map((r) => ({ key: r.key, data: r.data }));
  const rest = (await kit.store.list<Rest>("rest")).filter((r) => !going.has(r.data.statement)).flatMap((r) => r.data.lines);
  // Left out and not decided on yet: the same file again brings them no second time.
  const alike = (await kit.store.list<Alike>("alike")).flatMap((r) => r.data.lines);
  return {
    have,
    seen: new Set([...have.map((l) => l.data.key), ...rest.map((l) => l.key), ...alike.map((l) => l.key)].filter((k): k is string => !!k)),
    room: PART,
    more: rest.length > 0,
    coming: rest,
    statements: every.filter((s) => !s.data.removing).map((s) => ({ key: s.key, data: s.data })),
  };
}

/** Statements to finish in a moment, with the line owed about them. */
async function promise(kit: Kit, p: Promised) {
  const id = kit.id();
  await kit.store.put("promised", id, p as unknown as Json);
  soon(kit, { kind: "rest", promise: id });
}

/**
 * Which of a file's new payments to keep. Compared with each account kept so far. Every one found to be this file's own
 * counts (months added one by one share no days, so they are apart until a longer file joins them): the payments that
 * agree by date and amount are set aside. What is left is compared with the accounts that can't be told, by date, amount
 * and text. Accounts that are surely others are left out of it.
 */
function sift(all: Kept, file: Line[], fresh: Line[]) {
  const groupOf = groupsOf(all.statements);
  const groups = new Map<string, { first: string; days: Days; lines: Line[] }>();
  for (const s of all.statements) {
    const g = groups.get(groupOf.get(s.key)!) ?? { first: s.key, days: [], lines: [] };
    const [from, to] = [s.data.first ?? s.data.from, s.data.last ?? s.data.to];
    if (from && to) g.days.push({ from, to });
    groups.set(groupOf.get(s.key)!, g);
  }
  for (const l of [...all.have.map((r) => r.data), ...all.coming]) groups.get(groupOf.get(l.statement) ?? "")?.lines.push(l);
  const accounts: string[] = [];
  const own: Line[] = [];
  const unsure: Line[] = [];
  for (const g of groups.values()) {
    const { verdict } = compareFiles(file, g.lines, g.days);
    if (verdict === "same") accounts.push(g.first);
    if (verdict !== "different") for (const l of g.lines) (verdict === "same" ? own : unsure).push(l);
  }
  const isNew = new Set(fresh);
  const repeats = file.filter((l) => !isNew.has(l));
  const a = leaveOut(fresh, repeats, own, true);
  const b = leaveOut(a.keep, repeats, unsure, false);
  return { accounts, keep: b.keep, alike: [...a.alike, ...b.alike] };
}

/** Payments of these statements that still want a bill. */
const openOf = (lines: Row[], ids: Set<string>) => lines.filter((l) => ids.has(l.data.statement) && !l.data.bill && !l.data.quiet && !l.data.kind).length;

/**
 * Keeps a statement's payments, from the page or from WhatsApp: each row checked and masked again here, repeats (by the
 * key made from the raw row) kept once, then matched. Null when the file had no payments at all.
 */
async function keepStatement(kit: Kit, source: Statement["source"], rawName: unknown, rows: unknown[], kept?: Kept) {
  const id = kit.id();
  // Every payment kept so far, read once: the new ones join it, and matching and skipping work on it.
  const all0 = kept ?? (await keptSoFar(kit));
  const { have, seen } = all0;
  const all = rows.slice(0, 5000).map((r) => lineOf(r, id)).filter((l): l is Line => !!l);
  if (!all.length) return null;
  const fresh = all.filter((l) => !l.key || !seen.has(l.key));
  if (!fresh.length) return { id: null, kept: 0, again: all.length, left: 0, open: 0, more: false };
  const { accounts, keep: lines, alike } = sift(all0, all, fresh);
  for (const l of fresh) if (l.key) seen.add(l.key);
  const again = all.length - fresh.length;
  // A bank export is often named with the account number: masked like a line.
  const name = typeof rawName === "string" ? mask(rawName).slice(0, 80) || null : null;
  const aside = { batch: id, statement: lines.length ? id : null, source, name, at: kit.now };
  for (let i = 0; i < alike.length; i += PART) await kit.store.put("alike", `${id}-${i / PART}`, { ...aside, lines: alike.slice(i, i + PART) } satisfies Alike as unknown as Json);
  if (!lines.length) return { id: null, kept: 0, again, left: alike.length, open: 0, more: false };
  const dates = lines.map((l) => l.date).sort();
  const days = all.map((l) => l.date).sort();
  const st: Statement = { v: 1, source, name, at: kit.now, by: kit.person.id ?? null, book: null, from: dates[0], to: dates[dates.length - 1], count: lines.length, first: days[0], last: days[days.length - 1], ...(accounts.length ? { accounts } : {}) };
  all0.statements.push({ key: id, data: st });
  // What fits in this call is added now; the rest waits in parts, and matching with it (onSoon).
  const now = lines.slice(0, Math.max(0, all0.room));
  const later = lines.slice(now.length);
  all0.room -= now.length;
  await kit.store.put("statements", id, st as unknown as Json);
  for (const l of now) {
    const row = { key: kit.id(), data: l };
    have.push(row);
    await putLine(kit, row, l);
  }
  for (let i = 0; i < later.length; i += PART) await kit.store.put("rest", `${id}-${String(i / PART).padStart(3, "0")}`, { statement: id, lines: later.slice(i, i + PART) } satisfies Rest as unknown as Json);
  if (later.length) all0.more = true;
  for (const l of later) all0.coming.push(l);
  // Several statements at once (a yes to what was held) are matched together, by the caller.
  const more = !kept && !(await settle(kit, all0));
  if (more) await promise(kit, { tell: source === "whatsapp" ? "kept" : null, ids: [id], kept: lines.length, left: alike.length });
  return { id, kept: lines.length, again, left: alike.length, open: openOf(have, new Set([id])), more };
}

/**
 * What Zelfred skips without being asked (the owner, 2026-12-03: "when i click on no bill needed do you learn that
 * pattern? ... salaries are a clear skip"): salaries paid, and payees the person said need no bill. Only open spends
 * no bill was matched to, and never one the person said needs a bill. Their descriptions stay, so the page can show
 * what was skipped and why, and each can be undone.
 */
async function applySkips(kit: Kit, given?: Kept) {
  const all = given ?? (await keptSoFar(kit));
  // While a statement is half added nothing is matched yet, so nothing is skipped: its last part does both.
  if (!all.more && !(await skipSome(kit, all))) soon(kit, { kind: "tidy" });
}

/** What one call can do of the skips; false when there is more. */
async function skipSome(kit: Kit, all: Kept): Promise<boolean> {
  const rules = (await kit.store.list<Skip>("skips")).map((r) => r.data);
  let left = PART;
  for (const row of all.have) {
    if (left <= 0) return false;
    const l = row.data;
    if (l.bill || l.kind || l.want) continue;
    // A payee marked as a payout takes their lines from anywhere: open, skipped as salary or as needing no bill.
    const rule = rules.find((r) => names(l.text, r.word));
    // A reimbursement stays open for its bill, and one marked as a payout before this rule goes back.
    if (REIMBURSEMENT.test(l.text)) {
      if (l.skip?.why === "payout" || l.skip?.why === "salary") {
        await putLine(kit, row, { ...l, quiet: false, skip: null });
        left--;
      }
      continue;
    }
    if (rule?.as === "payout") {
      if (l.skip?.why === "payout" && l.skip.word === rule.word && l.skip.name === rule.name && l.skip.role === rule.role) continue;
      if (l.quiet && !l.skip) continue;
      await putLine(kit, row, { ...l, quiet: true, skip: { why: "payout", word: rule.word, name: rule.name ?? null, role: rule.role ?? null } });
      left--;
      continue;
    }
    if (l.quiet) continue;
    if (SALARY.test(l.text) || rule) left--;
    if (SALARY.test(l.text)) await putLine(kit, row, { ...l, quiet: true, skip: { why: "salary", word: null } });
    else if (rule) await putLine(kit, row, { ...l, quiet: true, skip: { why: "payee", word: rule.word } });
  }
  return true;
}

/**
 * Off (the owner, 2026-12-03: "turn this memory off for now using a flag. I'll reenable it if i come across a use case
 * for this. for now i'll use mark as payout"). Off, "No bill needed" quiets only what was picked and nothing is
 * remembered. Payouts and salaries are not this flag's.
 */
export const LEARN_SKIPS = false;

/** A payee the person said needs no bill, remembered by its word alone. */
async function learnSkip(kit: Kit, word: string | null) {
  if (!LEARN_SKIPS || !word || !/^[a-z]{4,40}$/.test(word)) return;
  if (!(await kit.store.get("skips", word))) await kit.store.put("skips", word, { word, at: kit.now } satisfies Skip as unknown as Json);
}

/**
 * A statement sent in WhatsApp before the person's yes: its masked payments held (never the file) until they answer,
 * dropped on a no or after 7 days unanswered. In parts of 1,000 rows, each its own record.
 */
interface Held {
  batch: string;
  at: number;
  name: string | null;
  rows: unknown[];
}
const HELD_DAYS = 7;
const HELD_MAX = 5;
/** Payments held in all: what one yes can keep in one go. */
const HELD_ROWS = 10_000;

async function hold(kit: Kit, name: string | null, rows: unknown[]) {
  const batch = kit.id();
  for (let i = 0; i < rows.length; i += 1000) await kit.store.put("held", `${batch}-${i / 1000}`, { batch, at: kit.now, name, rows: rows.slice(i, i + 1000) } as unknown as Json);
}

async function dropHeld(kit: Kit) {
  for (const r of await kit.store.list<Held>("held")) await kit.store.delete("held", r.key);
}

/** The person's day the first held statement came, when the question was asked; null with nothing held. */
async function heldSince(kit: Kit) {
  const held = await kit.store.list<Held>("held");
  return held.length ? kit.time.day(Math.min(...held.map((r) => r.data.at))) : null;
}

/** The person said yes: every held statement kept, in the order sent. */
async function keepHeld(kit: Kit, tell = true) {
  const parts = (await kit.store.list<Held>("held")).sort((a, b) => a.data.at - b.data.at || (a.key < b.key ? -1 : 1));
  const batches = new Map<string, { name: string | null; rows: unknown[] }>();
  for (const p of parts) {
    const b = batches.get(p.data.batch) ?? { name: p.data.name, rows: [] };
    b.rows.push(...p.data.rows);
    batches.set(p.data.batch, b);
  }
  let kept = 0;
  let left = 0;
  let found = false;
  const ids = new Set<string>();
  const all = await keptSoFar(kit);
  for (const b of batches.values()) {
    const r = await keepStatement(kit, "whatsapp", b.name, b.rows, all);
    if (!r) continue;
    found = true;
    kept += r.kept;
    left += r.left;
    if (r.id) ids.add(r.id);
  }
  await dropHeld(kit);
  if (!found) return null;
  // Nothing new in any of them: nothing to finish, and the caller says so.
  if (!ids.size) return { kept, left, open: 0, more: false };
  if (!(await settle(kit, all))) {
    await promise(kit, { tell: tell ? "held" : null, ids: [...ids], kept, left });
    return { kept, left, open: 0, more: true };
  }
  return { kept, left, open: openOf(all.have, ids), more: false };
}

/** "No bill needed" for these payments, what one call can do of them; the rest in a moment. Returns how many in all. */
async function quietSome(kit: Kit, all: Row[], ids: string[]): Promise<number> {
  const picked = new Set(ids);
  const todo = all.filter((r) => picked.has(r.key) && !r.data.bill && !r.data.quiet);
  for (const row of todo.slice(0, PART)) await putLine(kit, row, { ...row.data, quiet: true, skip: null, text: "" });
  if (todo.length > PART) soon(kit, { kind: "quiet", ids: todo.slice(PART).map((r) => r.key) });
  return todo.length;
}

async function quietNamed(kit: Kit, word: string) {
  const todo = (await kit.store.list<Line>("lines")).filter((r) => !r.data.bill && !r.data.quiet && names(r.data.text, word));
  for (const row of todo.slice(0, PART)) await putLine(kit, row, { ...row.data, quiet: true, text: "" });
  if (todo.length > PART) soon(kit, { kind: "quietPayee", word });
}

/** Payments with no payee's word to go by, each marked as a payout by itself. */
async function payoutSome(kit: Kit, all: Row[], ids: string[], name: string | null, role: Role) {
  const byKey = new Map(all.map((r) => [r.key, r]));
  for (const id of ids.slice(0, PART)) {
    const row = byKey.get(id);
    if (row && !row.data.bill) await putLine(kit, row, { ...row.data, quiet: true, skip: { why: "payout", word: null, name, role } });
  }
  if (ids.length > PART) soon(kit, { kind: "payouts", ids: ids.slice(PART), name, role });
}

/** A payee forgotten: the payments skipped for them open again. */
async function openAgain(kit: Kit, word: string) {
  const all = await keptSoFar(kit);
  const todo = all.have.filter((r) => (r.data.skip?.why === "payee" || r.data.skip?.why === "payout") && r.data.skip.word === word);
  for (const row of todo.slice(0, PART)) await putLine(kit, row, { ...row.data, quiet: false, skip: null });
  if (todo.length > PART) return soon(kit, { kind: "forget", word });
  if (!all.more && !(await settle(kit, all))) soon(kit, { kind: "tidy" });
}

/** A removed statement's payments, deleted in parts, its matches undone; then the statement itself. */
async function removeSome(kit: Kit, id: string) {
  for (const r of await kit.store.list<Rest>("rest", { prefix: `${id}-` })) await kit.store.delete("rest", r.key);
  for (const r of await kit.store.list<Alike>("alike")) if (r.data.statement === id) await kit.store.delete("alike", r.key);
  const mine = (await kit.store.list<Line>("lines")).filter((r) => r.data.statement === id);
  let matches = 0;
  for (const { key, data } of mine.slice(0, PART)) {
    if (data.bill && ++matches > MATCHES) break;
    // Its matches undone: a bill it filed goes back to no folder; the bill itself stays.
    const bill = data.bill ? await kit.store.get<Bill>("bills", data.bill) : null;
    if (bill && data.bill && bill.tagged?.how === "statement") await file(kit, data.bill, null, "statement", kit.person.id ?? null);
    await kit.store.delete("lines", key);
  }
  if (mine.length > PART || matches > MATCHES) return soon(kit, { kind: "remove", id });
  await kit.store.delete("statements", id);
  // Others on their way out (a switch turned off with "remove them too") go next.
  const next = (await kit.store.list<Statement>("statements")).find((r) => r.data.removing);
  if (next) soon(kit, { kind: "remove", id: next.key });
}

/** No payments found in a file sent in WhatsApp: nothing is kept, so the person's message is left where it is. */
function notFound(kit: Kit) {
  kit.leave();
  kit.send(copy.statementEmpty());
}

/** Every statement that came this way, removed with its payments; its bills stay. */
async function removeFrom(kit: Kit, way: "page" | "whatsapp") {
  const going = (await kit.store.list<Statement>("statements")).filter((r) => r.data.source === way && !r.data.removing);
  for (const r of going) await kit.store.put("statements", r.key, { ...r.data, removing: true } as unknown as Json);
  if (going.length) soon(kit, { kind: "remove", id: going[0].key });
}

/** Payments kept by way in, and those waiting for a yes. From the page's own lists: each payment is read once a load. */
async function countsByWay(kit: Kit, statements: { key: string; data: Statement }[], lines: Row[]) {
  const from = new Map(statements.map((r) => [r.key, r.data.source]));
  const n = { page: 0, whatsapp: 0, held: 0 };
  for (const l of lines) {
    const way = from.get(l.data.statement);
    if (way === "page" || way === "whatsapp") n[way]++;
  }
  for (const h of await kit.store.list<Held>("held")) n.held += h.data.rows.length;
  return n;
}

/** The next part of a large statement; after the last, matching, and the line WhatsApp was promised. */
async function addRest(kit: Kit, s: Extract<Soon, { kind: "rest" }>) {
  const owed = await kit.store.get<Promised>("promised", s.promise);
  if (!owed) return;
  // Whichever statement's part is next: nothing is matched until none wait.
  const parts = await kit.store.list<Rest>("rest");
  if (parts.length) {
    const st = await kit.store.get<Statement>("statements", parts[0].data.statement);
    if (st && !st.removing) for (const l of parts[0].data.lines) await kit.store.put("lines", kit.id(), l as unknown as Json);
    await kit.store.delete("rest", parts[0].key);
    return soon(kit, s);
  }
  const all = await keptSoFar(kit);
  if (!(await settle(kit, all))) return soon(kit, s);
  await kit.store.delete("promised", s.promise);
  // Removed meanwhile: nothing left to say.
  const here = new Set((await kit.store.list<Statement>("statements")).filter((r) => !r.data.removing).map((r) => r.key));
  if (!owed.ids.some((id) => here.has(id))) return;
  const open = openOf(all.have, new Set(owed.ids));
  if (owed.tell === "kept") kit.send(copy.statementKept({ count: owed.kept, open, left: owed.left ?? 0, deleting: true }));
  if (owed.tell === "held") kit.send(copy.statementKeptHeld({ count: owed.kept, open, left: owed.left ?? 0 }));
}

/** Payments left out as the same as ones kept, by file: how many, and the first 20. */
async function alikeView(kit: Kit) {
  const out = new Map<string, { id: string; name: string | null; count: number; until: number; lines: { date: string; text: string; amount: number; currency: string | null }[] }>();
  for (const r of await kit.store.list<Alike>("alike")) {
    const a = out.get(r.data.batch) ?? { id: r.data.batch, name: r.data.name, count: 0, until: r.data.at + ASIDE_DAYS * 86_400_000, lines: [] };
    a.count += r.data.lines.length;
    for (const l of r.data.lines.slice(0, 20 - a.lines.length)) a.lines.push({ date: l.date, text: l.text, amount: l.amount, currency: l.currency });
    out.set(r.data.batch, a);
  }
  return [...out.values()];
}

/** The 3 bills most likely paid by this spend, best first: what the page offers, and how `tieLine` knows what it offered. */
function suggest(l: Line, free: BillForMatch[], own: string) {
  if (l.quiet || l.kind) return [];
  return free
    .map((b) => ({ id: b.id, f: fit(l, b, own) }))
    .filter((x) => x.f)
    .sort((x, y) => y.f!.score - x.f!.score)
    .slice(0, 3)
    .map((x) => ({ id: x.id, diff: x.f!.exact ? 0 : x.f!.diff, converted: x.f!.converted }));
}

/** The Makers' check of ties Zelfred made alone (docs/billkeeper-statements-research.md, A5), for one set of rules. */
interface Checks {
  rule: number;
  right: number;
  wrong: number;
  /** Right ones since the last wrong one: what has to reach 50 before anyone else uses this. */
  run: number;
}
const checksNow = async (kit: Kit): Promise<Checks> => {
  const c = await kit.store.get<Checks>("state", "checks");
  return c?.rule === RULE ? c : { rule: RULE, right: 0, wrong: 0, run: 0 };
};

/** A tie that says something about today's rules: made by them, or an older one they would still make. */
function checkable(kit: Kit, l: Line, bill: BillForMatch | null, own: string): boolean {
  if (l.how !== "auto" || !l.bill || l.checked || !bill) return false;
  if (l.auto?.rule === RULE) return true;
  const f = fit(l, bill, own);
  return !!f && sureOf(f, notRound(l.amount));
}

/** A tie made alone that a person undid or moved was wrong, wherever they did it and whatever was said of it before. */
async function tieWasWrong(kit: Kit, l: Line) {
  if (l.how !== "auto" || !l.bill) return;
  const b = await kit.store.get<Bill>("bills", l.bill);
  const { checked, ...unchecked } = l;
  if (!checkable(kit, unchecked, b && forMatch(kit, l.bill, b), (kit.person.currency ?? "INR") as string)) return;
  const c = await checksNow(kit);
  await kit.store.put("state", "checks", { rule: RULE, right: Math.max(0, c.right - (checked ? 1 : 0)), wrong: c.wrong + 1, run: 0 } satisfies Checks as unknown as Json);
}

/** The statements and their lines for the page: each open debit line with up to 3 bills that could be the one. */
async function statementsView(kit: Kit, bills: { key: string; data: Bill }[]) {
  const statements = (await kit.store.list<Statement>("statements")).filter((s) => !s.data.removing);
  if (!statements.length) return { statements: [], lines: [], skips: [], alike: await alikeView(kit), statementCounts: await countsByWay(kit, [], []) };
  const here = new Set(statements.map((s) => s.key));
  const own = (kit.person.currency ?? "INR") as string;
  const books = new Map((await allBooks(kit)).map((b) => [b.id, b.book]));
  const lines = (await kit.store.list<Line>("lines")).filter((l) => here.has(l.data.statement));
  const tied = new Set(lines.map((l) => l.data.bill).filter(Boolean));
  const free = bills.filter((r) => !tied.has(r.key) && r.data.amount !== null && !r.data.aside).map((r) => forMatch(kit, r.key, r.data));
  const matchable = new Map(bills.filter((r) => tied.has(r.key)).map((r) => [r.key, forMatch(kit, r.key, r.data)]));
  return {
    /** How many payments came each way and how many wait for a yes: what the switch in Settings is about. */
    statementCounts: await countsByWay(kit, statements, lines),
    statements: statements.map((r) => ({ id: r.key, ...r.data })),
    lines: lines
      .sort((a, b) => (a.data.date < b.data.date ? 1 : a.data.date > b.data.date ? -1 : 0))
      .slice(0, 3000)
      .map((r) => ({
        id: r.key,
        ...r.data,
        maybe: r.data.bill ? [] : suggest(r.data, free, own),
      })),
    alike: await alikeView(kit),
    /** For the Makers: ties to say right or wrong to, newest first, and the count so far. */
    check: {
      ...(await checksNow(kit)),
      ids: lines.filter((l) => l.data.how === "auto" && checkable(kit, l.data, matchable.get(l.data.bill ?? "") ?? null, own)).slice(0, 200).map((l) => l.key),
    },
    /** Payees skipped on their own, as the person taught (BillKeeper 1.19.0). */
    skips: (await kit.store.list<Skip>("skips")).map((r) => ({ word: r.data.word, as: r.data.as ?? null, name: r.data.name ?? null, role: r.data.role ?? null })).sort((a, b) => (a.word < b.word ? -1 : 1)),
  };
}

/** The seller's name jev may see: letters only, and none from a PDF that looks like a statement (the privacy page). */
function sellerForJev(read: unknown, facts: { seller?: string } | null | undefined): string {
  return (read as { statement?: unknown } | null | undefined)?.statement || !facts?.seller ? "" : lettersOnly(facts.seller);
}

/** jev picks a folder from the seller's name alone, as a guess. The only place a bill's words go to it. */
async function guessFolder(kit: Kit, books: { id: string; book: Book }[], words: string, bills: string[]) {
  if (!words || books.length < 2) return;
  await kit.sort(words, Object.fromEntries(books.map((b) => [b.id, lettersOnly(b.book.name) || "folder"])), { kind: "guess", bills } as unknown as Json, { after: 0 });
}

async function keepMail(kit: Kit, e: MailEvent): Promise<"took" | "not-for-me"> {
  if (!e.files.length) return "not-for-me";
  const all = await kit.store.list<Bill>("bills");
  if (all.some((r) => r.data.mail?.id === e.id)) return "took";
  const books = await allBooks(kit);
  const labels = new Map((await kit.store.list<{ book: string }>("labels")).map((r) => [r.key, r.data.book]));
  // Each PDF is its own bill, so each is filed on its own; "2 of 3" keeps them together on the page. A receipt for
  // the same amount and number joins its invoice as a second file.
  const items = e.files.map((f) => ({
    f,
    name: typeof (f as { name?: unknown }).name === "string" ? ((f as { name?: string }).name ?? "").slice(0, 120) || null : null,
    facts: factsOf(f),
  }));
  const groups = joinReceipts(items);
  const n = groups.length;
  const ids: string[] = [];
  const unfiled: { id: string; seller: string }[] = [];
  const asked: string[] = [];
  // A forward's original sender, as Zelfred read it: a name for the bill, never a reason to trust it.
  const fd = e.from.kind === "mailbox" ? (e as { forwarded?: { domain?: unknown } }).forwarded?.domain : undefined;
  const forwarded = typeof fd === "string" && /^[a-z0-9.-]{3,253}$/i.test(fd) ? fd.toLowerCase() : null;
  const learned = await kit.store.get<Learned>("sorting", (forwarded ?? e.from.domain).toLowerCase());
  for (let i = 0; i < n; i++) {
    const { f, name, facts } = groups[i].main;
    const aside = asideFor((f as { read?: unknown }).read, learned, kit.now);
    const to = aside ? null : folderFor(books, all, e, facts, labels);
    const bill: Bill = {
      v: 1,
      source: "mail",
      files: [{ id: f.id, type: f.type, size: f.size }, ...groups[i].receipts.map((r) => ({ id: r.f.id, type: r.f.type, size: r.f.size, role: "receipt" as const }))],
      mail: { from: e.from.address, domain: e.from.domain, label: e.label, id: e.id, kind: e.from.kind, part: i + 1, of: n, name, forwarded, sent: typeof e.sent === "number" && Number.isFinite(e.sent) ? e.sent : null, msg: typeof e.messageId === "string" ? e.messageId.slice(0, 200) || null : null },
      by: null,
      at: e.at,
      state: to ? "filed" : "to-tag",
      book: to?.book ?? null,
      tagged: to ? { how: to.how, by: null, at: kit.now } : null,
      // What the bill says, kept as the bill's own until the person changes it.
      amount: facts?.amount ?? null,
      currency: facts?.amount !== undefined ? (facts?.currency ?? (facts?.gstins?.length ? "INR" : null)) : null,
      billDate: facts?.date ?? null,
      note: null,
      facts,
      aside,
      batch: n > 1 ? `mail:${e.id}` : null,
      history: [
        { at: kit.now, what: "came" },
        ...(to ? [{ at: kit.now, what: "filed" as const, how: to.how, book: to.book, by: null }] : []),
        ...(aside ? [{ at: kit.now, what: "aside" as const }] : []),
      ],
    };
    // Sorted by arrival, the mail's own order kept within it.
    const bid = kit.id();
    ids.push(bid);
    await kit.store.put("bills", bid, bill as unknown as Json, e.at + i);
    if (aside) await countAside(kit, null, "reader");
    else asked.push(bid);
    const seller = sellerForJev((f as { read?: unknown }).read, facts);
    if (!to && !aside && seller) unfiled.push({ id: bid, seller });
  }
  // Last, and only when nothing else fitted: jev picks a folder from the seller's name alone, as a guess.
  if (unfiled.length) await guessFolder(kit, books, unfiled[0].seller, unfiled.map((u) => u.id));
  // Nothing set aside is asked about: no note question for a ticket.
  if (asked.length) await noteQuestion(kit, e, asked);
  await match(kit);
  return "took";
}

/** A photo in the group: a bill. Its caption may say whose it is, how much, and a note. */
async function keepPhoto(kit: Kit, photo: Photo | { id: string; type: string; size: number; name?: string }, text: string, sender: Sender | undefined) {
  const books = await allBooks(kit);
  const read = text ? readWords(text, books.map((b) => ({ id: b.id, name: b.book.name }))) : null;
  const id = kit.id();
  const by = senderOf(sender);
  const bill: Bill = {
    v: 1,
    source: "whatsapp",
    files: [{ id: photo.id, type: photo.type, ...(photo.type === "application/pdf" ? { size: photo.size } : {}) }],
    // A PDF's own name, as WhatsApp gave it: a small line under the title, never the title.
    ...(typeof (photo as { name?: unknown }).name === "string" ? { fileName: ((photo as { name: string }).name).slice(0, 120) || null } : {}),
    by,
    at: kit.now,
    state: "to-tag",
    book: null,
    tagged: null,
    amount: read?.amount ?? null,
    currency: read?.amount != null ? read.currency : null,
    billDate: null,
    ...wordsOf(read?.note ?? null),
    batch: await batchFor(kit),
    history: [{ at: kit.now, what: "came", by }],
  };
  await kit.store.put("bills", id, bill as unknown as Json, kit.now);
  kit.mark(billRef(id));
  kit.react(KEPT);

  const firstTime = !(await kit.store.get("state", "taught"));
  if (firstTime) {
    await kit.store.put("state", "taught", 1);
    if (!books.length) {
      await kit.store.put("state", "asking", { bill: id });
      kit.send(copy.firstKeptAsk());
      return;
    }
    kit.send(copy.firstKept({ books: lines(books.filter((b) => b.book.emoji)) }));
  }

  if (!read) return;
  const filed = read.book ? await file(kit, id, read.book, "caption", by, { react: true }) : null;
  if (read.books.length > 1) askWhich(kit, id, books.filter((b) => read.books.includes(b.id)));
  // The first time a caption is read, say what was understood: the amount has no other receipt in WhatsApp.
  if ((filed || read.amount !== null) && !(await kit.store.get("state", "understood"))) {
    await kit.store.put("state", "understood", 1);
    const book = filed?.book ? (books.find((b) => b.id === filed.book)?.book ?? null) : null;
    kit.send(copy.understood({ emoji: book?.emoji ?? null, book: book?.name ?? null, amount: read.amount !== null ? money(read.amount, read.currency ?? kit.person.currency ?? null) : null }));
  }
}

/** Their answer to "whose bill is this": the first book, and the bill filed there. */
async function firstBook(kit: Kit, billId: string | null, text: string, by: string | null): Promise<boolean> {
  const name = cleanName(text);
  if (!name) return false;
  await kit.store.delete("state", "asking");
  const books = await allBooks(kit);
  const same = books.find((b) => b.book.name.toLowerCase() === name.toLowerCase());
  const made = same ?? (await makeBook(kit, name));
  if (billId) await file(kit, billId, made.id, "first", by);
  if (same) kit.send(copy.sameName({ emoji: same.book.emoji, name: same.book.name }));
  else kit.send(copy.firstBook({ emoji: made.book.emoji ?? KEPT, name: made.book.name }));
  return true;
}

/** A reply to a bill: a book's name files it, a number is its amount, the rest is a note. */
async function onReply(kit: Kit, id: string, text: string, sender: Sender | undefined) {
  const bill = await kit.store.get<Bill>("bills", id);
  if (!bill) return kit.send(copy.gone());
  const by = senderOf(sender);
  const books = await allBooks(kit);
  const read = readWords(text, books.map((b) => ({ id: b.id, name: b.book.name })));
  // No books yet: a reply with words names the first one.
  if (!books.length && read.amount === null) {
    if (await firstBook(kit, id, text, by)) return;
    return kit.unsure(copy.unsure());
  }

  let next = bill;
  if (read.amount !== null || read.note) {
    const words = wordsOf(read.note);
    next = withEvent({ ...bill, amount: read.amount ?? bill.amount, currency: read.amount !== null ? read.currency : (bill.currency ?? null), name: words.name ?? bill.name ?? null, note: words.note ?? bill.note }, { at: kit.now, what: "changed", how: "reply", by });
    await kit.store.put("bills", id, next as unknown as Json);
  }
  if (read.book) await file(kit, id, read.book, "reply", by);
  else if (read.books.length > 1) askWhich(kit, id, books.filter((b) => read.books.includes(b.id)));
  else if (read.amount === null && !next.book) {
    // Words that name no book, on a bill not yet filed: ask which.
    if (books.length === 1) await file(kit, id, books[0].id, "reply", by);
    else askWhich(kit, id, books);
  }
  kit.react(KEPT);
}

async function listBooks(kit: Kit) {
  const books = await allBooks(kit);
  if (!books.length) return kit.send(copy.noBooks());
  const withEmoji = books.filter((b) => b.book.emoji);
  kit.send(copy.books({ books: lines(withEmoji), more: books.length - withEmoji.length }));
}

/** A bill as the page sees it. */
function shown(id: string, b: Bill) {
  return {
    id,
    source: b.source,
    from: b.mail?.from ?? null,
    mail: b.mail ? { domain: b.mail.domain, label: b.mail.label, kind: b.mail.kind ?? null, part: b.mail.part ?? 1, of: b.mail.of ?? b.files.length, name: b.mail.name ?? null, forwarded: b.mail.forwarded ?? null, sent: b.mail.sent ?? null } : null,
    asked: b.asked ?? null,
    noteBy: b.noteBy ?? null,
    files: b.files,
    at: b.at,
    state: b.state,
    book: b.book,
    tagged: b.tagged,
    amount: b.amount,
    currency: b.currency ?? null,
    facts: b.facts ?? null,
    fileName: b.fileName ?? null,
    reading: b.reading ?? null,
    aside: b.aside ?? null,
    unread: b.unread ?? null,
    // Built here so the page never holds the Message-ID as a value of its own (SDK 1.36.0's rule).
    gmail: b.mail?.msg ? `https://mail.google.com/mail/u/0/#search/rfc822msgid:${encodeURIComponent(b.mail.msg)}` : null,
    billDate: b.billDate,
    note: b.note,
    name: b.name ?? null,
    batch: b.batch,
    history: b.history,
  };
}

async function removeBill(kit: Kit, id: string, untie = true) {
  const bill = await kit.store.get<Bill>("bills", id);
  if (!bill) return;
  for (const f of bill.files) await kit.files.remove(f.id);
  await kit.store.delete("bills", id);
  // A statement line tied to this bill is untied, never left pointing at nothing (z-research-bot).
  if (untie) for (const { key, data } of await kit.store.list<Line>("lines")) if (data.bill === id) await kit.store.put("lines", key, { ...data, bill: null, how: null } as unknown as Json);
}

/** An emoji the page offers for a book, checked: one emoji, never a "done" one, not another book's. */
function checkEmoji(raw: unknown, books: { id: string; book: Book }[], self: string | null): string | null {
  if (raw === null || raw === "") return null;
  const e = typeof raw === "string" ? oneEmoji(raw) : null;
  if (!e) throw new Error("A folder's mark is one emoji.");
  if (NEVER_A_BOOK.some((n) => bare(n) === e)) throw new Error(`${e} means done in Zelfred, so it can't be a folder's mark. Pick another.`);
  const other = books.find((b) => b.id !== self && b.book.emoji && bare(b.book.emoji) === e);
  if (other) throw new Error(`${e} is already ${other.book.name}'s.`);
  const others = books.filter((b) => b.id !== self && b.book.emoji).length;
  if (others >= EMOJI_BOOKS) throw new Error("Seven folders have an emoji already. Take one off first.");
  return (raw as string).trim();
}

const kindOf = (raw: unknown): Kind => (raw === "person" ? "person" : "business");

function amountOf(raw: unknown): number | null {
  if (raw === null || raw === "" || raw === undefined) return null;
  const n = typeof raw === "number" ? raw : Number(String(raw).replace(/[₹,\s]/g, ""));
  if (!Number.isFinite(n) || n < 0 || n >= 1e10) throw new Error("An amount is a number, like 1200 or 450.50.");
  return Math.round(n * 100) / 100;
}

function dateOf(raw: unknown): string | null {
  if (raw === null || raw === "" || raw === undefined) return null;
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new Error("A date is like 2026-11-26.");
  return raw;
}

/** A note as typed on the page: lines kept, spaces tidied, at most MAX_NOTE. */
const noteOf = (raw: unknown): string | null =>
  typeof raw === "string" ? raw.replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_NOTE) || null : null;
/** A name: one line, at most MAX_NAME. */
const nameOf = (raw: unknown): string | null => (typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, MAX_NAME) || null : null);
/** A caption's or a reply's leftover words: short ones name the bill, longer ones are its note. */
function wordsOf(text: string | null): { name: string | null; note: string | null } {
  if (!text) return { name: null, note: null };
  return text.length <= MAX_NAME ? { name: text, note: null } : { name: null, note: text.slice(0, MAX_NOTE) };
}

export default definePlugin({
  id: "invoice-holder",
  version: "1.19.3",
  sdk: "1",
  name: "BillKeeper",
  icon: "📑",
  tagline: "Every bill in one place, sorted by whose it is.",
  description:
    "Send a photo of any bill to its WhatsApp group and it is kept. React with an emoji to file it under one of your businesses or a person, or reply with the name. Every bill, by month and by business, is on your page. Once a week you hear how many wait for a folder, and on the 1st how the month went.",
  groupName: copy.groupName(),
  price: 0,
  // Tier 2: it stores a photo for every bill.
  tier: 2,
  // "sort": jev picks a mailed bill's folder from its seller's name, only when nothing else fits (since 1.7.0).
  permissions: ["photos", "mail", "sort", "statements"],
  // Being tried out first: only people Zelfred allows can add it.
  unlisted: true,
  listing: {
    title: "Invoice and Bill Organiser for Small Businesses | Zelfred",
    description: "Photograph a bill, send it to a WhatsApp chat, and tap an emoji to file it under the right business. Every invoice sorted by month and by business.",
    h1: "Keep every bill, sorted by business",
  },
  // How well payments are matched, in counts alone (kit.count): never a name, an amount or a date.
  counts: ["tie-by-name", "tie-by-amount", "tie-undone", "tie-moved", "offer-1-taken", "offer-2-taken", "offer-3-taken", "tied-by-hand", "check-right", "check-wrong"],
  schedules: [
    { id: "waiting", hour: REMIND_HOUR },
    { id: "month", hour: MONTH_HOUR },
    // Old mailed bills with no company to name them by are read again, a few a day (since 1.10.0).
    { id: "catchup", hour: 3 },
    // A spend with no bill and nothing done goes 18 months after its date (z-research-bot; the owner may change it).
    { id: "statements", hour: 4 },
    // Statements held for an answer: the last-chance line on the 6th day.
    { id: "held", hour: REMIND_HOUR },
  ],
  // Zelfred's 8pm line when the day's mail lines were held back past the cap (og-copy-bot's words, SDK 1.34.0).
  mailSummary: { one: MAIL_SUMMARY_ONE, many: MAIL_SUMMARY_MANY },
  welcome: copy.welcome(),
  help: copy.help(),

  async onMessage(event, kit) {
    // A statement sent in the group (SDK 1.42.0): read by Zelfred, masked payments only, the file never here.
    if (event.statement?.problem === "other") {
      // Said once a day: someone sending a dozen papers needs telling once. Words sent with it are read below.
      if ((await kit.store.get<string>("state", "otherFile")) !== kit.today) {
        await kit.store.put("state", "otherFile", kit.today);
        kit.send(copy.otherFile());
      }
      if (!event.text.trim()) return;
    } else if (event.statement) {
      const st = event.statement;
      if (st.problem === "photo-missing") return kit.send(copy.photoMissing());
      if (st.problem === "photo-too-big") return kit.send(copy.photoTooBig());
      if (st.problem === "pdf-missing") return kit.send(copy.pdfMissing());
      if (st.problem === "pdf-too-big") return kit.send(copy.pdfTooBig());
      if (st.problem === "locked") return kit.send(copy.statementLocked());
      if (st.problem === "too-big") return kit.send(copy.statementTooBig());
      if (st.problem === "missing") return kit.send(copy.statementMissing());
      if (st.ask) {
        // They said no before: the file was not read; one short line, not the whole question again.
        if ((await kit.consents.get("whatsapp"))?.answer === "no") return kit.send(copy.statementsStillNo());
        // Nothing to ask about when the file had no payments.
        if (!st.rows.length) return notFound(kit);
        // Read and held until the one question is answered: never sent again (the owner, 2026-12-03).
        const parts = await kit.store.list<Held>("held");
        const held = new Set(parts.map((r) => r.data.batch));
        // At most 5 statements wait on one answer (z-research-bot), and no more payments than one yes can keep. This one
        // isn't kept, so its message stays: the person sends it again after answering.
        if (held.size >= HELD_MAX || parts.reduce((n, r) => n + r.data.rows.length, 0) + st.rows.length > HELD_ROWS) {
          kit.leave();
          return kit.send(copy.statementsAnswerFirst({ count: held.size }));
        }
        const waiting = held.size > 0;
        await hold(kit, st.name, st.rows);
        if (waiting) return kit.send(copy.statementsHeldToo({ deleting: st.deleting }));
        // Zelfred asks, in its own words, and writes the answer down (SDK 1.50.0): it comes to onConsent.
        kit.consents.ask(copy.statementsAsk({ count: st.rows.length, deleting: st.deleting }));
        return;
      }
      const r = await keepStatement(kit, "whatsapp", event.statement.name, event.statement.rows);
      if (!r) return notFound(kit);
      if (!r.kept && r.left) return kit.send(copy.statementAlike({ count: r.left, deleting: event.statement.deleting }));
      if (!r.kept) return kit.send(copy.statementAgain({ deleting: event.statement.deleting }));
      if (r.more) return;
      return kit.send(copy.statementKept({ count: r.kept, open: r.open, left: r.left, deleting: event.statement.deleting }));
    }
    const text = event.text.trim().replace(/\s+/g, " ");
    // A PDF sent in the group (SDK 1.41.0) is a bill like a photo; Zelfred reads it right after and answers onFileRead.
    const pdfs = (event as { files?: { id: string; type: string; size: number; name?: string }[] }).files ?? [];
    if (event.photos?.length || pdfs.length) {
      // A photo closes the window for a plain-line note.
      await kit.store.delete("state", "noteOpen");
      for (const photo of event.photos ?? []) await keepPhoto(kit, photo, text, event.sender);
      for (const f of pdfs) await keepPhoto(kit, f, text, event.sender);
      return;
    }
    if (!text) return;
    if (isNoteRef(event.quotedRef)) return takeNote(kit, event.quotedRef.bills, text, "reply", senderOf(event.sender));
    if (isBillRef(event.quotedRef)) return onReply(kit, event.quotedRef.id, text, event.sender);
    if (text.toLowerCase() === BOOKS || text.toLowerCase() === BOOKS_TOO) return listBooks(kit);

    // The first book's name, asked for after the first bill.
    const asking = await kit.store.get<{ bill: string }>("state", "asking");
    if (asking) {
      if ((await allBooks(kit)).length) await kit.store.delete("state", "asking");
      else if (!oneEmoji(text) && (await firstBook(kit, asking.bill, text, senderOf(event.sender)))) return;
    }
    // Straight after a note question, the next plain line is its note, while it is the one open question.
    const open = await kit.store.get<{ bills?: string[]; at: number }>("state", "noteOpen");
    if (open?.bills && kit.now - open.at <= NOTE_WINDOW_MS) return takeNote(kit, open.bills, text, "now", senderOf(event.sender));
    kit.unsure(copy.unsure());
  },

  /**
   * A reaction on a bill's message: a book's emoji files it there, the last one counts, and
   * taking it off unfiles a bill a reaction had filed. Done-marks and unknown emoji change nothing.
   */
  async onReaction(event, kit) {
    // On a note question: a folder's emoji files its bills; a done mark means no note.
    if (isNoteRef(event.ref)) {
      const by = senderOf(event.sender);
      const e = event.emoji ? bare(event.emoji) : null;
      if (e && NEVER_A_BOOK.some((n) => bare(n) === e)) {
        const open = await kit.store.get<{ bills?: string[] }>("state", "noteOpen");
        if (open?.bills?.join() === event.ref.bills.join()) await kit.store.delete("state", "noteOpen");
        return;
      }
      const book = e ? (await allBooks(kit)).find((b) => b.book.emoji && bare(b.book.emoji) === e) : null;
      for (const id of event.ref.bills) {
        const bill = await kit.store.get<Bill>("bills", id);
        if (!bill) continue;
        if (!e) {
          if (bill.tagged?.how === "reaction") await file(kit, id, null, "reaction", by);
        } else if (book && bill.book !== book.id) await file(kit, id, book.id, "reaction", by);
      }
      return;
    }
    if (!isBillRef(event.ref)) return;
    const bill = await kit.store.get<Bill>("bills", event.ref.id);
    if (!bill) return;
    const by = senderOf(event.sender);
    if (!event.emoji) {
      if (bill.tagged?.how === "reaction") await file(kit, event.ref.id, null, "reaction", by);
      return;
    }
    const e = bare(event.emoji);
    if (NEVER_A_BOOK.some((n) => bare(n) === e)) return;
    const book = (await allBooks(kit)).find((b) => b.book.emoji && bare(b.book.emoji) === e);
    if (!book || bill.book === book.id) return;
    await file(kit, event.ref.id, book.id, "reaction", by);
  },

  /** Their bill's photo was deleted in WhatsApp: the bill stays on the page, and they are told so. */
  /** A bill that came to the person's Zelfred mail address (SDK 1.33.0). */
  async onMail(event, kit) {
    return await keepMail(kit, event);
  },

  /**
   * 1.13.0: a mail's receipt kept as its own bill joins its invoice, when both have the same amount and number and the
   * receipt carries nothing of the person's own (no name, no note, no other folder). Its file moves; nothing is lost.
   */
  async onUpgrade(from, kit) {
    const [maj, min] = from.split(".").map(Number);
    if (maj > 1 || (maj === 1 && min >= 13)) return;
    const mailed = (await kit.store.list<Bill>("bills")).filter((r) => r.data.source === "mail" && r.data.mail?.id && r.data.files.length === 1);
    const byMail = new Map<string, typeof mailed>();
    for (const r of mailed) byMail.set(r.data.mail!.id, [...(byMail.get(r.data.mail!.id) ?? []), r]);
    for (const rows of byMail.values()) {
      if (rows.length < 2) continue;
      const groups = joinReceipts(rows.map((r) => ({ r, name: r.data.mail?.name ?? null, facts: r.data.facts ?? null })));
      let part = 0;
      for (const g of groups) {
        part++;
        const keep = g.receipts.filter(({ r }) => !r.data.name && !r.data.note && (!r.data.book || r.data.book === g.main.r.data.book));
        const main = g.main.r.data;
        const files = [...main.files, ...keep.map(({ r }) => ({ ...r.data.files[0], role: "receipt" as const }))];
        await kit.store.put("bills", g.main.r.key, { ...main, files, mail: { ...main.mail!, part, of: groups.length } } as unknown as Json);
        for (const { r } of keep) await kit.store.delete("bills", r.key);
      }
    }
  },

  async onDeleted(event, kit) {
    if (!isBillRef(event.ref)) return;
    if (!(await kit.store.get("bills", event.ref.id))) return;
    kit.send(copy.keptAfterDelete());
  },

  async onSchedule(event, kit) {
    if (event.id === "waiting") {
      if (weekday(kit.today) !== REMIND_DAY) return;
      if ((await kit.store.get<string>("state", "weekly")) === kit.today) return;
      const count = (await kit.store.list<Bill>("bills")).filter((b) => b.data.state === "to-tag" && !b.data.aside).length;
      if (!count) return;
      await kit.store.put("state", "weekly", kit.today);
      return kit.send(copy.waiting({ count }));
    }
    if (event.id === "statements") {
      // Set aside as the same as kept ones, and not asked for in the days we said: let go.
      for (const r of await kit.store.list<Alike>("alike")) if (kit.now - r.data.at >= ASIDE_DAYS * 86_400_000) await kit.store.delete("alike", r.key);
      // Work in parts that stopped half way (a deploy, a fault) is picked up again, so nothing waits for ever.
      for (const r of (await kit.store.list<Promised>("promised")).slice(0, 5)) soon(kit, { kind: "rest", promise: r.key });
      for (const r of (await kit.store.list<Statement>("statements")).filter((x) => x.data.removing).slice(0, 5)) soon(kit, { kind: "remove", id: r.key });
      // Off until the day-before warning exists (the owner: "delete it one at a time after warning the user a day ahead";
      // nothing removed silently). The 18 months are the owner's; the warning's words go through z-copy-bot.
      // What is dropped here is only what was never kept: a statement's payments held for a yes that didn't come.
      // The clock runs from the question (the first statement held): all of the 7th day to answer, dropped the
      // morning after, with the question.
      const first = await heldSince(kit);
      if (first && kit.today > kit.time.shiftDay(first, HELD_DAYS)) {
        await dropHeld(kit);
        kit.consents.close();
      }
      return;
    }
    if (event.id === "held") {
      // The owner, 2026-12-03: "remind on 6th day that it is their last chance". Once per question.
      const first = await heldSince(kit);
      if (!first || kit.today < kit.time.shiftDay(first, HELD_DAYS - 1)) return;
      if ((await kit.store.get<string>("state", "heldReminded")) === first) return;
      await kit.store.put("state", "heldReminded", first);
      const count = new Set((await kit.store.list<Held>("held")).map((r) => r.data.batch)).size;
      return kit.send(copy.statementsLastChance({ count }));
    }
    if (event.id === "catchup") {
      // Zelfred does this, not the person: bills forwarded before Zelfred could tell the company are read again for
      // the domain the PDF prints. 15 a day, leaving the person 5 of the 20 for their own "Read again". Silent.
      const todo = (await kit.store.list<Bill>("bills"))
        .filter(({ data: b }) => b.source === "mail" && !b.reading && !b.caught && !b.mail?.forwarded && !b.facts?.site && (b.mail?.kind === "mailbox" || !b.mail))
        // At most 10 a day, and none once 10 reads are spent, so the person's own "Read again" always has some.
        .slice(0, Math.max(0, CATCHUP_SHARE - (await readsToday(kit))));
      for (const { key, data } of todo) {
        const pdf = data.files.find((f) => f.type === "application/pdf");
        if (!pdf) continue;
        try {
          await kit.files.read(pdf.id, { kind: "reread", bill: key } as unknown as Json);
          await countRead(kit);
          await kit.store.put("bills", key, { ...data, reading: kit.now, caught: kit.now } as unknown as Json);
        } catch {
          await kit.store.put("bills", key, { ...data, caught: kit.now } as unknown as Json);
        }
      }
      return;
    }
    if (event.id === "month") {
      if (!kit.today.endsWith("-01")) return;
      const month = monthBefore(kit.today);
      if ((await kit.store.get<string>("state", "month")) === month) return;
      const bills = (await kit.store.list<Bill>("bills")).filter((b) => !b.data.aside && kit.time.day(b.data.at).startsWith(month));
      if (!bills.length) return;
      await kit.store.put("state", "month", month);
      const priced = bills.filter((b) => b.data.amount !== null);
      // Rupees and dollars are never added into one sum: one figure per currency, the person's own first.
      const own = (kit.person.currency ?? "INR") as string;
      const sums = new Map<string, number>();
      for (const b of priced) {
        const c = b.data.currency ?? own;
        sums.set(c, (sums.get(c) ?? 0) + (b.data.amount ?? 0));
      }
      const order = [...sums.keys()].sort((a, b) => (a === own ? -1 : b === own ? 1 : a < b ? -1 : 1));
      const sum = order.map((c) => money(Math.round(sums.get(c)! * 100) / 100, c)).join(" and ");
      const [y, m] = month.split("-").map(Number);
      return kit.send(copy.month({ month: `${MONTHS[m - 1]} ${y}`, count: bills.length, priced: priced.length, sum: priced.length ? sum : null }));
    }
  },

  /** "Read again" answered: what the bill says, filling only what the person hasn't changed. */
  async onFileRead(event, kit) {
    const ref = event.ref as { kind?: string; bill?: unknown } | null;
    // A PDF sent in the group is read by Zelfred unasked (ref null, SDK 1.41.0): its bill is the one holding the file.
    let billId: string | null = ref && ref.kind === "reread" && typeof ref.bill === "string" ? ref.bill : null;
    if (!billId && ref === null) billId = (await kit.store.list<Bill>("bills")).find((r) => r.data.source === "whatsapp" && r.data.files.some((f) => f.id === event.fileId))?.key ?? null;
    if (!billId) return;
    const bill = await kit.store.get<Bill>("bills", billId);
    if (!bill || !bill.files.some((f) => f.id === event.fileId)) return;
    const facts = factsFrom(event.read);
    const next: Bill = { ...bill, reading: null };
    // A reader older than SDK 1.37 says no kind: the catch-up didn't really get its try, so it may try again.
    const st = (event.read as { state?: string } | null)?.state;
    // Only a real reading by an older reader earns another try; a failure never does (it spent the day's reads).
    if (bill.caught && st === "read" && !(event.read as { kind?: unknown } | null)?.kind) next.caught = null;
    if (!facts) {
      // Past the day's cap Zelfred answers "limit" without reading (SDK 1.40.0): what the bill said before stays,
      // and the page says to try tomorrow, not that it can't be read.
      const limit = st === "limit";
      next.unread = limit ? "limit" : st === "locked" || st === "picture" ? st : "failed";
      return void (await kit.store.put("bills", billId, next as unknown as Json));
    }
    const before = bill.facts ?? {};
    // A field is the person's once they changed it from what the bill said (or gave it with no reading).
    const mine = <T>(now: T | null | undefined, said: T | undefined) => now !== null && now !== undefined && now !== said;
    if (!mine(bill.amount, before.amount) && facts.amount !== undefined) {
      next.amount = facts.amount;
      // A GST number means an Indian bill: rupees, when the reader found no sign (Printo.in showed as dollars).
      next.currency = facts.currency ?? (facts.gstins?.length ? "INR" : null);
    }
    if (!mine(bill.billDate, before.date) && facts.date) next.billDate = facts.date;
    next.facts = facts;
    next.unread = null;
    // Re-sorted by the reading, unless the person set it aside or brought it back themselves.
    const chosen = bill.aside?.by === "person" || bill.history.some((h) => h.what === "back");
    if (!chosen) {
      const learned = whoOf(bill) ? await kit.store.get<Learned>("sorting", whoOf(bill)!) : null;
      next.aside = asideFor(event.read, learned, kit.now);
    }
    next.history = [...bill.history, { at: kit.now, what: "read" }];
    await kit.store.put("bills", billId, next as unknown as Json);
    await match(kit);
    if ((await kit.store.get<Bill>("bills", billId))?.book || next.aside) return;
    const books = await allBooks(kit);
    const to = folderFor(books, [], null, facts);
    if (to) return void (await file(kit, billId, to.book, to.how, null));
    await guessFolder(kit, books, sellerForJev(event.read, facts), [billId]);
  },

  /** Large statements, worked through in parts. Each part leaves less to do. */
  async onSoon(event, kit) {
    const s = event.ref as unknown as Soon;
    if (s.kind === "rest") return addRest(kit, s);
    if (s.kind === "remove") return removeSome(kit, s.id);
    if (s.kind === "quietPayee") return quietNamed(kit, s.word);
    if (s.kind === "forget") return openAgain(kit, s.word);
    if (s.kind === "quiet") return void (await quietSome(kit, await kit.store.list<Line>("lines"), s.ids));
    if (s.kind === "payouts") return payoutSome(kit, await kit.store.list<Line>("lines"), s.ids, s.name, s.role);
    const all = await keptSoFar(kit);
    if (!all.more && !(await settle(kit, all))) soon(kit, s);
  },

  /** jev's pick for a mailed bill nothing else could place. Filed only if still unfiled, marked as a guess. */
  async onSorted(event, kit) {
    const ref = event.ref as { kind?: string; bills?: unknown } | null;
    if (!ref || ref.kind !== "guess" || !Array.isArray(ref.bills) || !event.choice) return;
    if (!(await kit.store.get("books", event.choice))) return;
    for (const id of ref.bills) {
      if (typeof id !== "string") continue;
      const bill = await kit.store.get<Bill>("bills", id);
      if (bill && !bill.book) await file(kit, id, event.choice, "guess", null);
    }
  },

  /** The person's yes or no to statements, by poll or on the page. Zelfred has written it down already. */
  async onConsent(event, kit) {
    const polled = event.from === "poll";
    if (event.answer === "no") {
      if (event.way === "whatsapp") await dropHeld(kit);
      // What was set aside is not yet kept, so a no lets it go, whatever happens to the rest.
      for (const r of await kit.store.list<Alike>("alike")) if (r.data.source === event.way) await kit.store.delete("alike", r.key);
      if (event.kept === "remove") await removeFrom(kit, event.way);
      // Changed on the page, the page shows it: nothing is said in WhatsApp.
      if (polled) kit.send(copy.statementsNo());
      return;
    }
    if (event.way !== "whatsapp") return;
    const r = await keepHeld(kit, polled);
    if (!polled) return;
    if (!r) return kit.send(copy.statementsGone());
    if (!r.kept && r.left) return kit.send(copy.statementAlikeHeld({ count: r.left }));
    if (!r.kept) return kit.send(copy.statementAgainHeld());
    // A large one is still being added: the line with its counts follows when it is done.
    if (r.more) return;
    return kit.send(copy.statementKeptHeld({ count: r.kept, open: r.open, left: r.left }));
  },

  async onAnswer(event, kit) {
    if (!isWhichRef(event.ref)) return;
    kit.close(event.ref as unknown as Json);
    const bookId = event.ref.books[event.choice];
    if (!bookId) return;
    await file(kit, event.ref.bill, bookId, "poll", senderOf(event.sender));
  },

  web: {
    lockable: true,
    async load(kit, args) {
      const books = await allBooks(kit);
      const bills = (await kit.store.list<Bill>("bills")).reverse();
      const limit = Math.min(2000, Math.max(1, Number(args.limit) || 2000));
      const counts = new Map<string, number>();
      for (const { data } of bills) if (data.book && !data.aside) counts.set(data.book, (counts.get(data.book) ?? 0) + 1);
      return {
        currency: kit.person.currency,
        emojiBooks: EMOJI_BOOKS,
        suggest: nextEmoji(books),
        books: books.map(({ id, book }) => ({ id, ...book, count: counts.get(id) ?? 0 })),
        toTag: bills.filter((b) => b.data.state === "to-tag" && !b.data.aside).length,
        notBills: bills.filter((b) => b.data.aside).length,
        // Which +label files to which folder by itself, learnt from the person's own filing.
        labels: (await kit.store.list<{ book: string }>("labels")).map((r) => ({ label: r.key, book: r.data.book })),
        ...(await statementsView(kit, bills)),
        // Per sender, whether a note is asked for when their bill comes: "auto", "yes" or "no".
        senders: Object.fromEntries((await kit.store.list<SenderPref>("senders")).map((r) => [r.key, r.data.ask])),
        total: bills.length,
        bills: bills.slice(0, limit).map((b) => shown(b.key, b.data)),
      } as unknown as Json;
    },
    actions: {
      /** File bills under a book, or take them out with `book: null`. Shows in WhatsApp too. */
      async tag(kit, args) {
        const ids = Array.isArray(args.ids) ? args.ids.filter((x): x is string => typeof x === "string") : [String(args.id ?? "")];
        const book = typeof args.book === "string" && args.book ? args.book : null;
        if (book && !(await kit.store.get("books", book))) throw new Error("That folder isn't here any more.");
        for (const id of ids) await file(kit, id, book, "page", kit.person.id ?? null);
      },
      /**
       * Start afresh (the owner, 2026-11-28: "clean my list. I want to start using it for production"): every bill and
       * its file is deleted; folders, their GST numbers and the +label ties stay. The page asks first; `sure` must be
       * the exact word, so no stray call can empty the list.
       */
      async removeAll(kit, args) {
        if (args.sure !== "remove all bills") throw new Error("Not removed: the page must ask first.");
        for (const { key } of await kit.store.list<Bill>("bills")) await removeBill(kit, key, false);
        for (const { key, data } of await kit.store.list<Line>("lines")) if (data.bill) await kit.store.put("lines", key, { ...data, bill: null, how: null } as unknown as Json);
        for (const k of ["noteOpen", "notBills", "weekly", "month"]) await kit.store.delete("state", k);
      },
      /** A statement read from a CSV on the page: its lines are kept (masked, checked here) and tied to bills. */
      async addStatement(kit, args) {
        // The person's yes, once, at the first upload, kept by Zelfred with its date and words (the owner, 2026-11-30:
        // "yes, if they agree to it. ask once when they upload. record the consent").
        if ((await kit.consents.get("page"))?.answer !== "yes") throw new Error("Not kept: the page must ask first.");
        const r = await keepStatement(kit, "page", args.name, Array.isArray(args.rows) ? args.rows : []);
        if (!r) throw new Error("I couldn't find any payments in that file.");
        return { id: r.id, kept: r.kept, again: r.again, left: r.left } as unknown as Json;
      },
      /** Payments left out as the same as ones kept: the person says they are their own, so they are kept too. */
      async keepAlike(kit, args) {
        const parts = (await kit.store.list<Alike>("alike")).filter((r) => r.data.batch === args.id);
        if (!parts.length) return;
        const a = parts[0].data;
        const lines = parts.flatMap((r) => r.data.lines);
        const was = a.statement ? await kit.store.get<Statement>("statements", a.statement) : null;
        const id = was && !was.removing ? a.statement! : kit.id();
        const days = [...lines.map((l) => l.date), ...(was && !was.removing ? [was.from, was.to] : [])].filter((d): d is string => !!d).sort();
        const [from, to] = [days[0], days[days.length - 1]];
        // Kept after all, so it is not of the accounts it was taken for.
        const { accounts: _accounts, ...st } = was && !was.removing ? was : ({ v: 1, source: a.source, name: a.name, at: kit.now, by: kit.person.id ?? null, book: null, count: 0, from, to, first: from, last: to } as Statement);
        await kit.store.put("statements", id, { ...st, from, to, count: st.count + lines.length } as unknown as Json);
        for (const r of parts) {
          await kit.store.put("rest", `${id}-again-${r.key}`, { statement: id, lines: r.data.lines.map((l) => ({ ...l, statement: id })) } satisfies Rest as unknown as Json);
          await kit.store.delete("alike", r.key);
        }
        await promise(kit, { tell: null, ids: [id], kept: lines.length });
      },
      /** They are the same: let go. */
      async dropAlike(kit, args) {
        for (const r of await kit.store.list<Alike>("alike")) if (r.data.batch === args.id) await kit.store.delete("alike", r.key);
      },
      /** Which folder a statement's account belongs to: its tied bills in no folder go there. */
      async setStatementBook(kit, args) {
        const id = String(args.id ?? "");
        const st = await kit.store.get<Statement>("statements", id);
        if (!st) throw new Error("That statement isn't here any more.");
        const book = typeof args.book === "string" && args.book ? args.book : null;
        if (book && !(await kit.store.get("books", book))) throw new Error("That folder isn't here any more.");
        await kit.store.put("statements", id, { ...st, book } as unknown as Json);
        if (!book) return;
        for (const { data: l } of await kit.store.list<Line>("lines")) {
          if (l.statement !== id || !l.bill) continue;
          const bill = await kit.store.get<Bill>("bills", l.bill);
          if (bill && !bill.book) await file(kit, l.bill, book, "statement", kit.person.id ?? null);
        }
      },
      /** The person ties a line to a bill, or unties it (bill null). */
      async tieLine(kit, args) {
        const id = String(args.line ?? "");
        const l = await kit.store.get<Line>("lines", id);
        if (!l) throw new Error("That line isn't here any more.");
        const bill = typeof args.bill === "string" && args.bill ? args.bill : null;
        if (bill && !(await kit.store.get("bills", bill))) throw new Error("That bill isn't here any more.");
        const lines = bill ? (await keptSoFar(kit)).have : [];
        // Counted for the Makers: what became of a tie made alone, and whether the right bill was offered. The place is
        // worked out here, as the page showed it, never taken from the page.
        if (l.bill && l.how === "auto" && l.bill !== bill) {
          kit.count(bill ? "tie-moved" : "tie-undone");
          await tieWasWrong(kit, l);
        }
        if (bill && !l.bill) {
          const tied = new Set(lines.map((r) => r.data.bill).filter(Boolean));
          const free = (await kit.store.list<Bill>("bills")).filter((r) => !tied.has(r.key) && r.data.amount !== null && !r.data.aside).map((r) => forMatch(kit, r.key, r.data));
          const at = suggest(l, free, (kit.person.currency ?? "INR") as string).findIndex((x) => x.id === bill);
          kit.count(at < 0 ? "tied-by-hand" : `offer-${at + 1}-taken`);
        }
        for (const o of lines) {
          if (o.key === id || o.data.bill !== bill) continue;
          // Its bill was another payment's all along.
          if (o.data.how === "auto") kit.count("tie-undone");
          await tieWasWrong(kit, o.data);
          await kit.store.put("lines", o.key, refuse(o.data) as unknown as Json);
        }
        // A match undone, or moved to another bill, is never made again by Zelfred; tying it by hand takes that back.
        const was = l.bill && l.bill !== bill ? refuse(l) : l;
        const not = (was.not ?? []).filter((b) => b !== bill);
        await kit.store.put("lines", id, { ...was, bill, how: bill ? "person" : null, quiet: bill ? false : l.quiet, not } as unknown as Json);
        const st = await kit.store.get<Statement>("statements", l.statement);
        const b = bill ? await kit.store.get<Bill>("bills", bill) : null;
        if (bill && b && !b.book && st?.book) await file(kit, bill, st.book, "statement", kit.person.id ?? null);
      },
      /** A Maker says a tie made alone is right or wrong. Wrong undoes it for good, and the run starts again. */
      async checkTie(kit, args) {
        const id = String(args.line ?? "");
        const l = await kit.store.get<Line>("lines", id);
        const b = l?.bill ? await kit.store.get<Bill>("bills", l.bill) : null;
        if (!l || !b || !checkable(kit, l, forMatch(kit, l.bill!, b), (kit.person.currency ?? "INR") as string)) return;
        const right = args.right === true;
        const c = await checksNow(kit);
        await kit.store.put("state", "checks", { rule: RULE, right: c.right + (right ? 1 : 0), wrong: c.wrong + (right ? 0 : 1), run: right ? c.run + 1 : 0 } satisfies Checks as unknown as Json);
        await kit.store.put("lines", id, (right ? { ...l, checked: "right" } : refuse(l)) as unknown as Json);
        kit.count(right ? "check-right" : "check-wrong");
      },
      /** "No bill needed" for a line (a transfer, a fee), or undo that. */
      async quietLine(kit, args) {
        const id = String(args.line ?? "");
        const l = await kit.store.get<Line>("lines", id);
        if (!l) throw new Error("That line isn't here any more.");
        // "No bill needed" drops the description at once: only the date and amount stay (z-research-bot). Its payee is
        // remembered first, so their next payments skip on their own (BillKeeper 1.19.0).
        if (args.quiet !== false) {
          if (l.bill && l.how === "auto") kit.count("tie-undone");
          await learnSkip(kit, payeeWord(l.text));
          await kit.store.put("lines", id, { ...l, quiet: true, skip: null, text: "", bill: null, how: null } as unknown as Json);
          return applySkips(kit);
        }
        // "Needs a bill": back to open, and never skipped again by Zelfred.
        await kit.store.put("lines", id, { ...l, quiet: false, skip: null, want: true } as unknown as Json);
        await match(kit);
      },
      /**
       * "Mark as payout" (the owner, 2026-12-03): the payee's name as the person gave it, and whether an employee or a
       * consultant. Every spend to them, now and in later statements, shows under Payouts.
       */
      async markPayout(kit, args) {
        // One payment, or many picked on the page (the owner, 2026-12-03): one name and role for all of them, each
        // payee's word remembered, so a person the bank spells two ways is one payee.
        const ids = Array.isArray(args.lines) ? args.lines.filter((x): x is string => typeof x === "string").slice(0, 5000) : [String(args.line ?? "")];
        const given = typeof args.word === "string" && /^[a-z]{4,40}$/.test(args.word) ? args.word : null;
        const name = typeof args.name === "string" ? args.name.replace(/\s+/g, " ").trim().slice(0, 60) || null : null;
        const role: Role = args.role === "employee" || args.role === "consultant" ? args.role : null;
        const words = new Set<string>();
        let unnamed = 0;
        const all = await keptSoFar(kit);
        const byKey = new Map(all.have.map((r) => [r.key, r]));
        const alone: string[] = [];
        for (const id of ids) {
          const row = byKey.get(id);
          const l = row?.data;
          if (!row || !l || l.bill) continue;
          const word = (ids.length === 1 ? given : null) ?? l.skip?.word ?? payeeWord(l.text);
          if (word) words.add(word);
          // Picked with the rest, a reimbursement still isn't a payout: its payee is remembered, the line stays open.
          else if (REIMBURSEMENT.test(l.text)) continue;
          else {
            // No word to know them by: this payment alone is the payout.
            alone.push(id);
            unnamed++;
          }
        }
        if (!words.size && !unnamed) throw new Error("I can't tell who this was paid to.");
        await payoutSome(kit, all.have, alone, name, role);
        for (const word of words) await kit.store.put("skips", word, { word, at: kit.now, as: "payout", name, role } satisfies Skip as unknown as Json);
        await applySkips(kit, all);
      },
      /** Stop skipping a payee: forgotten, and its skipped spends open again. */
      async forgetSkip(kit, args) {
        const word = String(args.word ?? "");
        await kit.store.delete("skips", word);
        await openAgain(kit, word);
      },
      /** "No bill needed" for every open spend whose description has this word (one payee: a person, a landlord). */
      async quietPayee(kit, args) {
        const word = typeof args.word === "string" ? args.word.toLowerCase().trim() : "";
        if (word.length < 4 || !/^[a-z]+$/.test(word)) throw new Error("That name is too short to go by.");
        // Whole words only, so "ravi" never takes "ravindra"; the page shows the count and asks first.
        await quietNamed(kit, word);
        await learnSkip(kit, word);
      },
      /**
       * "No bill needed" for many at once, picked on the page by a filter or as similar recipients (the owner: "allow me
       * to filter and bulk tag"). The page shows the count and asks first: their descriptions are deleted for good.
       */
      async quietLines(kit, args) {
        const ids = Array.isArray(args.ids) ? args.ids.filter((x): x is string => typeof x === "string").slice(0, 5000) : [];
        const all = await keptSoFar(kit);
        const n = await quietSome(kit, all.have, ids);
        // Picked as recipients like one payee: that payee is remembered. A sweep by amount or search teaches nothing.
        if (typeof args.word === "string") await learnSkip(kit, args.word.toLowerCase());
        await applySkips(kit, all);
        return { n } as unknown as Json;
      },
      /** Take the bank's tag off a line ("this is a real payment"), so it shows and matches like any other. */
      async untagLine(kit, args) {
        const id = String(args.line ?? "");
        const l = await kit.store.get<Line>("lines", id);
        if (!l) throw new Error("That line isn't here any more.");
        await kit.store.put("lines", id, { ...l, kind: null } as unknown as Json);
        await match(kit);
      },
      /** Remove a statement and all its lines; its bills stay. The page asks first. */
      async removeStatement(kit, args) {
        const id = String(args.id ?? "");
        const st = await kit.store.get<Statement>("statements", id);
        if (!st) return;
        // Gone from the page at once, whatever its size; its payments go in parts.
        await kit.store.put("statements", id, { ...st, removing: true } as unknown as Json);
        await removeSome(kit, id);
      },
      /** Stop filing a +label's bills by itself. */
      async unlinkLabel(kit, args) {
        await kit.store.delete("labels", String(args.label ?? "").toLowerCase());
      },
      /** "Not a bill": set aside by hand. Counted, and twice for one sender sets that sender's aside from then on. */
      async setAside(kit, args) {
        const ids = Array.isArray(args.ids) ? args.ids.filter((x): x is string => typeof x === "string") : [String(args.id ?? "")];
        for (const id of ids) {
          const bill = await kit.store.get<Bill>("bills", id);
          if (!bill || bill.aside) continue;
          await kit.store.put("bills", id, { ...bill, aside: { sort: "other", by: "person", at: kit.now }, history: [...bill.history, { at: kit.now, what: "aside", by: kit.person.id ?? null }] } as unknown as Json);
          await countAside(kit, whoOf(bill), "hand");
        }
      },
      /** "It's a bill": back from "Not bills". Counted when the reader had set it aside; twice for one sender stops that. */
      async bringBack(kit, args) {
        const id = String(args.id ?? "");
        const bill = await kit.store.get<Bill>("bills", id);
        if (!bill?.aside) return;
        await kit.store.put("bills", id, { ...bill, aside: null, history: [...bill.history, { at: kit.now, what: "back", by: kit.person.id ?? null }] } as unknown as Json);
        // Every move by hand is counted, both ways (the owner: "I just want the boss to do less work"); only a reader's
        // mistake teaches the sender rule.
        await countAside(kit, bill.aside.by === "reader" ? whoOf(bill) : null, "back");
      },
      /** "Read again": Zelfred's bill reader reads this bill's PDF once more; the answer comes to onFileRead. */
      async reread(kit, args) {
        const id = String(args.id ?? "");
        const bill = await kit.store.get<Bill>("bills", id);
        if (!bill) throw new Error("That bill isn't here any more.");
        const pdf = bill.files.find((f) => f.type === "application/pdf");
        if (!pdf) throw new Error("Only a PDF can be read.");
        if (bill.reading && kit.now - bill.reading < 2 * 60_000) return;
        try {
          await kit.files.read(pdf.id, { kind: "reread", bill: id } as unknown as Json);
          await countRead(kit);
        } catch {
          // Zelfred reads only PDFs that came by mail or were uploaded on the page.
          await kit.store.put("bills", id, { ...bill, reading: null, unread: "failed" } as unknown as Json);
          return;
        }
        await kit.store.put("bills", id, { ...bill, reading: kit.now } as unknown as Json);
      },
      /** Change a bill's amount, date or note. Leave a field out to keep it. */
      async edit(kit, args) {
        const id = String(args.id ?? "");
        const bill = await kit.store.get<Bill>("bills", id);
        if (!bill) throw new Error("That bill isn't here any more.");
        const next: Bill = { ...bill };
        if ("amount" in args) next.amount = amountOf(args.amount);
        if ("currency" in args) next.currency = CURRENCIES.includes(args.currency as Currency) ? (args.currency as Currency) : null;
        if ("billDate" in args) next.billDate = dateOf(args.billDate);
        if ("note" in args) next.note = noteOf(args.note);
        if ("name" in args) next.name = nameOf(args.name);
        await kit.store.put("bills", id, withEvent(next, { at: kit.now, what: "changed", how: "page", by: kit.person.id ?? null }) as unknown as Json);
        await match(kit);
      },
      /** Bills added on the page: one per picture, the pictures added together in one batch. */
      async add(kit, args) {
        const photos = (Array.isArray(args.photos) ? args.photos : [args.photo]).filter((x): x is string => typeof x === "string");
        const found: { id: string; type: string }[] = [];
        for (const p of photos) {
          const f = await kit.files.get(p);
          if (f) found.push({ id: p, type: f.type });
        }
        if (!found.length) throw new Error("Add a picture of the bill first.");
        const book = typeof args.book === "string" && args.book && (await kit.store.get("books", args.book)) ? args.book : null;
        const amount = found.length === 1 ? amountOf(args.amount) : null;
        const currency = amount !== null && CURRENCIES.includes(args.currency as Currency) ? (args.currency as Currency) : null;
        const billDate = dateOf(args.billDate);
        const note = noteOf(args.note);
        const name = nameOf(args.name);
        const batch = found.length > 1 ? kit.id() : null;
        const by = kit.person.id ?? null;
        const ids: string[] = [];
        for (const f of found) {
          const id = kit.id();
          const history: BillEvent[] = [{ at: kit.now, what: "came", how: "page", by }];
          if (book) history.push({ at: kit.now, what: "filed", how: "page", book, by });
          const bill: Bill = {
            v: 1,
            source: "page",
            files: [f],
            by,
            at: kit.now,
            state: book ? "filed" : "to-tag",
            book,
            tagged: book ? { how: "page", by, at: kit.now } : null,
            amount,
            currency,
            billDate,
            note,
            name,
            batch,
            history,
          };
          await kit.store.put("bills", id, bill as unknown as Json, kit.now);
          ids.push(id);
        }
        return { ids };
      },
      /** Whether to ask for a note when this sender's bill comes: "auto" (the routine rules), "yes" or "no". */
      async setSenderAsk(kit, args) {
        const from = typeof args.from === "string" ? args.from.trim().toLowerCase().slice(0, 200) : "";
        if (!from) throw new Error("That sender isn't known.");
        const ask = args.ask === "yes" || args.ask === "no" ? args.ask : "auto";
        if (ask === "auto") await kit.store.delete("senders", from);
        else await kit.store.put("senders", from, { ask } as unknown as Json);
      },
      /** Remove a bill and its pictures. The page asks first. */
      async remove(kit, args) {
        await removeBill(kit, String(args.id ?? ""));
      },
      async addBook(kit, args) {
        const name = typeof args.name === "string" ? cleanName(args.name) : null;
        if (!name) throw new Error("A folder needs a name.");
        const books = await allBooks(kit);
        if (books.some((b) => b.book.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is a folder called ${name} already.`);
        const emoji = "emoji" in args ? checkEmoji(args.emoji, books, null) : undefined;
        if (args.gst && !cleanGst(args.gst)) throw new Error("A GST number has 15 letters and digits.");
        const made = await makeBook(kit, name, kindOf(args.kind), cleanGst(args.gst), emoji);
        return { id: made.id };
      },
      /** Change a book. `emoji: null` takes its emoji off. A new emoji changes the mark on its bills in WhatsApp. */
      async editBook(kit, args) {
        const id = String(args.id ?? "");
        const book = await kit.store.get<Book>("books", id);
        if (!book) throw new Error("That folder isn't here any more.");
        const books = await allBooks(kit);
        const next: Book = { ...book };
        if (typeof args.name === "string") {
          const name = cleanName(args.name);
          if (!name) throw new Error("A folder needs a name.");
          if (books.some((b) => b.id !== id && b.book.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is a folder called ${name} already.`);
          next.name = name;
        }
        if ("kind" in args) next.kind = kindOf(args.kind);
        if ("gst" in args) {
          if (args.gst && !cleanGst(args.gst)) throw new Error("A GST number has 15 letters and digits.");
          next.gst = cleanGst(args.gst);
        }
        if ("emoji" in args) next.emoji = checkEmoji(args.emoji, books, id);
        await kit.store.put("books", id, next as unknown as Json);
        if (next.emoji !== book.emoji) {
          for (const { key, data } of await kit.store.list<Bill>("bills")) if (data.book === id && data.source === "whatsapp") kit.reactTo(billRef(key), markOf(next));
        }
      },
      /** Remove a book. Its bills stay, unfiled. The page asks first. */
      async removeBook(kit, args) {
        const id = String(args.id ?? "");
        if (!(await kit.store.get("books", id))) return;
        for (const { key, data } of await kit.store.list<Bill>("bills")) if (data.book === id) await file(kit, key, null, "page", kit.person.id ?? null);
        await kit.store.delete("books", id);
      },
    },
  },
});
