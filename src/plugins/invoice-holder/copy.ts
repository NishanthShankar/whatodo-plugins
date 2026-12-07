/**
 * Everything InvoiceHolder puts on WhatsApp: its welcome and help, every reply and every
 * reaction. index.ts decides what to say; this file decides how.
 *
 * A message is a list of wordings (see src/copy.ts) and one is picked each time. A message
 * takes its data and returns the whole text.
 *
 * Read by og-copy-bot on 2026-11-26, the 1.1.0 lines too. "Folder" is its pick for what people see (the code says
 * "book"); the owner has not picked the word yet.
 */
import { fixed, msg } from "../../sdk";

// ── Words the parser in index.ts reads back ──

/** The platform's own word: it sends this plugin's help. */
export const HELP = fixed("help");
/** Lists the books and their emoji, since the group's description can't hold them yet. */
export const BOOKS = fixed("folders");
/** The same, in the brief's first word for it. */
export const BOOKS_TOO = fixed("books");
/** Zelfred's 8pm summary for mail lines held back past the cap: no sender, only the count and where to look (og-copy-bot). */
export const MAIL_SUMMARY_ONE = "1 more bill came by mail today. It is on your page, where you can add a note.";
export const MAIL_SUMMARY_MANY = "{n} more bills came by mail today. They are on your page, where you can add a note to each.";
/** Answers that mean "no note", understood without being taught. Compared after lower-casing and trimming end marks. */
export const NO_NOTE = ["no", "nope", "none", "nothing", "no note", "no notes", "skip", "-", "nah", "no thanks", "not now", "na"];

// ── Reactions ──

/** On a bill that is kept and not yet filed. */
export const KEPT = fixed("👍");
/** BillKeeper's page, opened on Statements (the owner, 2026-12-03: "add the link"). */
const PAGE = "app.zelfred.com/plugins/invoice-holder";
export const STATEMENTS_PAGE = "app.zelfred.com/plugins/invoice-holder?view=statements";
/** How long payments that look the same as kept ones are set aside for the person to look at. */
export const ASIDE_DAYS = 30;
const leftOut = (n: number) =>
  !n ? "" : n === 1 ? ` 1 more looks the same as one I already have, so I set it aside on your page for ${ASIDE_DAYS} days.` : ` ${n} more look the same as ones I already have, so I set them aside on your page for ${ASIDE_DAYS} days.`;
/** Nothing new in a file, though nothing had the same key: all of it set aside. */
const allAside = (n: number, where: string) =>
  `${n === 1 ? `The payment in ${where}` : `Every payment in ${where}`} looks the same as one I already have, so I set ${n === 1 ? "it" : "them"} aside for ${ASIDE_DAYS} days.`;
const notTheSame = (n: number) => (n === 1 ? "If it is not the same, you can keep it too, on your page: " : "If they are not the same, you can keep them too, on your page: ") + STATEMENTS_PAGE;

/** The two answers to the yes for statements sent in WhatsApp, in this order (the vote is read by its place). */

/**
 * Emoji that never stand for a book: they mean "done" everywhere in Zelfred, and ❌ will mean
 * "don't send" once bills go to accountants.
 */
export const NEVER_A_BOOK = ["👍", "✅", "👌", "🙏", "❌", "✔", "☑", "✖", "🗑", "🚫"];

/**
 * The emoji a new book is given, in order: different in shape, not only in colour, so they
 * read at reaction size and for colour blind eyes.
 */
export const BOOK_EMOJI = ["🏢", "🏠", "🛒", "🚗", "🩺", "🎓", "🌱", "🔧", "📦", "🎨", "⚓", "🍳"];

export interface BookLine {
  emoji: string | null;
  name: string;
}

const bookList = (books: BookLine[]) => books.map((b) => `${b.emoji ?? "·"} ${b.name}`).join("\n");

export const copy = {
  groupName: msg(["📑 BillKeeper"]),

  // ── What the plugin says about itself ──
  welcome: msg([
    "📑 You've added *BillKeeper*.\n\nSend me a photo of a bill and it is kept, sorted by whose it is: your business, your home, anyone you pay for.\n\nSend _help_ for more.",
  ]),
  help: msg([
    [
      "*BillKeeper*",
      "",
      "Send a photo of a bill and I keep it.",
      "React to it with a folder's emoji to file it there. Change the reaction to move it. Take the reaction off and the bill is in no folder.",
      "Or reply to it with the folder's name. A caption can say whose it is and how much.",
      "",
      `_${BOOKS}_ shows your folders and their emoji`,
      "",
      "Every bill, by month and by folder, is on your page, where you can also make and change folders.",
    ].join("\n"),
  ]),

  // ── The first time ──
  /** The first bill ever, and no book yet: what happened, and whose it is. */
  firstKeptAsk: msg(["Kept. From now on a 👍 from me means a bill is kept.\n\nWhose bill is this? Your business, your home, or a person."]),
  /** The first bill ever, when books were already made on the page. */
  firstKept: msg<{ books: BookLine[] }>([({ books }) => `Kept. From now on a 👍 from me means a bill is kept. React with a folder's emoji to file it:\n\n${bookList(books)}`]),
  /** The first book, made from their answer. */
  firstBook: msg<{ emoji: string; name: string }>([({ emoji, name }) => `*${name}* is ${emoji} from now on. That bill is filed there, and any bill you react to with ${emoji} goes there too.\n\nMore folders, and other emoji, on your page.`]),
  /** The first time a caption filed a bill or gave its amount: what was understood. */
  understood: msg<{ emoji: string | null; book: string | null; amount: string | null }>([
    ({ emoji, book, amount }) => {
      const parts = [book ? `filed under ${emoji ? `${emoji} ` : ""}${book}` : null, amount ? `for ${amount}` : null].filter(Boolean).join(", ");
      return `Read from your caption: ${parts}. If I read it wrong, change it on your page.`;
    },
  ]),

  // ── Answers ──
  /** A reply named two books, or none: which one. */
  whichBook: msg(["Which folder is this bill for?"]),
  // Statements sent in WhatsApp (docs/billkeeper-statements-paths.md). The first file is read and held, and the yes
  // asked once with its own words: the owner, 2026-12-03, "users share a statement with zelfred only for him to
  // remember it", so no sending it again.
  statementsAsk: msg<{ count: number; deleting: boolean }>([
    ({ count, deleting }) =>
      `I've read ${count} ${count === 1 ? "payment" : "payments"} from this statement${deleting ? ", and I'm deleting it from this chat" : ""}.${deleting ? "" : " Please delete your message yourself."}`,
  ]),
  statementsHeldToo: msg<{ deleting: boolean }>([
    ({ deleting }) => `I've read this one too${deleting ? ", and I'm deleting it from this chat" : ""}. Your one answer to the question above covers every statement waiting.${deleting ? "" : " Please delete your message yourself."}`,
  ]),
  statementsAnswerFirst: msg<{ count: number }>([
    ({ count }) => `I'm already holding ${count} ${count === 1 ? "statement" : "statements"} for your answer, so I took nothing from this one and left it in this chat. Please answer the question above. If it's a yes, send this one again after.`,
  ]),
  /** Sent on the 6th day. All of the 7th is still theirs, so they go "after tomorrow". */
  statementsLastChance: msg<{ count: number }>([
    ({ count }) =>
      `Last chance: I'm still holding the payments from ${count === 1 ? "the statement" : `${count} statements`} you sent, and I'll drop them after tomorrow. To have me keep them, say yes to the question above. If you can't find it, turn on "Statements sent in WhatsApp" in Settings on your page: ${PAGE}`,
  ]),
  statementsNo: msg(["Understood. I've dropped those payments and won't read statements sent here. You can change that on your page, in Settings."]),
  statementsGone: msg(["Thank you. The payments I was holding are gone, so send that statement again and I'll keep its payments."]),
  statementAgainHeld: msg(["Thank you. I already had every payment in that statement."]),
  statementKeptHeld: msg<{ count: number; open: number; left: number }>([
    ({ count, open, left }) => `Thank you. Kept ${count} ${count === 1 ? "payment" : "payments"}${open ? `; ${open} ${open === 1 ? "has" : "have"} no bill yet` : ", each with its bill or needing none"}.${leftOut(left)} See them${left ? " all" : ""}: ${STATEMENTS_PAGE}`,
  ]),
  statementsStillNo: msg(["You asked me not to read statements sent here, so I haven't. You can change that on your page, in Settings."]),
  /** Nothing had the same key, but every payment looks like one already kept: shown on the page. */
  statementAlike: msg<{ count: number; deleting: boolean }>([
    ({ count, deleting }) => `${allAside(count, "that file")} ${deleting ? "I'm deleting the file from this chat." : "Please delete your message yourself."} ${notTheSame(count)}`,
  ]),
  statementAlikeHeld: msg<{ count: number }>([({ count }) => `Thank you. ${allAside(count, "what you sent")} ${notTheSame(count)}`]),
  statementAgain: msg<{ deleting: boolean }>([
    ({ deleting }) => `I had every payment in that file already. ${deleting ? "I'm deleting the file from this chat." : "Please delete your message yourself."}`,
  ]),
  statementKept: msg<{ count: number; open: number; left: number; deleting: boolean }>([
    ({ count, open, left, deleting }) =>
      `Kept ${count} ${count === 1 ? "payment" : "payments"}${open ? `; ${open} ${open === 1 ? "has" : "have"} no bill yet` : ", each with its bill or needing none"}.${leftOut(left)} ${deleting ? "I'm deleting the file from this chat." : "Please delete your message yourself."} See them${left ? " all" : ""}: ${STATEMENTS_PAGE}`,
  ]),
  /** A document that is neither a bill's PDF nor a statement I read. At most once a day. */
  otherFile: msg(["Sorry, I can't read that kind of file, so I left it in this chat. I can read a bill as a photo or a PDF, and a statement as a CSV or Excel file."]),
  /** A bill's PDF that could not be kept: said, so nobody thinks it was. */
  pdfMissing: msg(["Sorry, that PDF didn't reach me, so I don't have it. Please send it again."]),
  photoMissing: msg(["Sorry, that photo didn't reach me, so I don't have it. Please send it again."]),
  photoTooBig: msg(["Sorry, that photo is too big for me, so I haven't kept it. I can take one of up to 8 MB."]),
  pdfTooBig: msg(["Sorry, that PDF is too big for me, so I haven't kept it. I can take one of up to 8 MB, or a photo of the bill."]),
  statementLocked: msg([
    `Sorry, I can't open an Excel file that is locked with a password, so I left it in this chat. If your bank also gives the statement as a PDF, add that on your page and type its password there: ${STATEMENTS_PAGE}. Or send me a copy of this one without the password.`,
  ]),
  statementTooBig: msg(["Sorry, that file is too big for me, so I left it in this chat. A month or two at a time I can manage."]),
  statementMissing: msg([`Sorry, that file didn't reach me. Please send it again, or add it on your page: ${STATEMENTS_PAGE}`]),
  /** Nothing was kept, and it may be a good statement I couldn't read: its message stays (kit.leave). */
  statementEmpty: msg(["Sorry, I couldn't find any payments in that file, so I left it in this chat."]),
  /** The person sent "books". */
  books: msg<{ books: BookLine[]; more: number }>([
    ({ books, more }) => `Your folders:\n\n${bookList(books)}${more ? `\n\n${more} more on your page, without an emoji.` : ""}`,
  ]),
  noBooks: msg(["No folders yet. Send a photo of a bill and tell me whose it is, or make one on your page."]),
  /** A reply to a bill that is gone. */
  gone: msg(["That bill isn't here any more."]),
  /** The person deleted a bill's photo in WhatsApp: it stays on the page (the owner, 2026-11-26). */
  keptAfterDelete: msg(["Your message is gone, but the bill is still kept on your page. I don't remove a bill because its message was deleted, so one is never lost by a slip. To remove it, do it on your page."]),
  /** Once a week, when bills wait for a folder (the owner, 2026-11-26). */
  waiting: msg<{ count: number }>([
    ({ count }) =>
      count === 1
        ? "1 bill has no folder yet. It is kept either way.\n\nTo file it, react to it with a folder's emoji, or use your page."
        : `${count} bills have no folder yet. They are kept either way.\n\nTo file one, react to it with a folder's emoji, or use your page.`,
  ]),
  /** On the first of the month, the month before (the owner, 2026-11-26). */
  month: msg<{ month: string; count: number; priced: number; sum: string | null }>([
    ({ month, count, priced, sum }) =>
      `${month}: ${count === 1 ? "1 bill" : `${count} bills`}. ${priced === 0 ? "None has an amount yet." : priced === count ? `Together ${sum}.` : `${priced} ${priced === 1 ? "has" : "have"} an amount: ${sum}. All ${count} are on your page.`}`,
  ]),
  // ── Asking for a note when a bill comes by mail (docs/invoice-holder-note-ask-brief.md). Read by og-copy-bot, 2026-11-27. ──
  /** The first time ever: the apology for not reading the bill, said once (voice 10), the question, and that answering is optional. */
  noteAskFirst: msg<{ who: string | null; count: number }>([
    ({ who, count }) =>
      `${who ? `${count > 1 ? `${count} bills` : "A bill"} from ${who} came by mail and ${count > 1 ? "are" : "is"} kept.` : `The ${count > 1 ? "bills" : "bill"} you forwarded ${count > 1 ? "are" : "is"} kept.`} Sorry, I can't read a bill yet. Embarrassing, for a butler.\n\n${count > 1 ? "What are they for?" : "What is it for?"}\n\nI keep your answer with the bill as its note.`,
  ]),
  /** After the first time: one short plain line. One answer goes on every bill of the mail. */
  noteAsk: msg<{ who: string | null; count: number }>([
    ({ who, count }) =>
      `${who ? `${count > 1 ? `${count} bills` : "A bill"} from ${who} came by mail.` : `The ${count > 1 ? "bills" : "bill"} you forwarded ${count > 1 ? "are" : "is"} kept.`} ${count > 1 ? "What are they for?" : "What is it for?"}`,
  ]),
  /** The first note taken, in words once; after that a 👍. */
  noteTaught: msg(["Noted on the bill. Reply to my question again to change it."]),
  /** Anything else typed. */
  unsure: msg(["I keep photos of bills here. Send one, or _help_ to see what else I can do."]),
  /** The name they gave is already a book's. */
  sameName: msg<{ emoji: string | null; name: string }>([({ emoji, name }) => `${emoji ? `${emoji} ` : ""}*${name}* is already a folder. That bill is filed there.`]),
};

/** An amount the way it is said back: ₹1,200 or ₹450.50. */
export function money(n: number, currency: string | null): string {
  const sign = !currency || currency === "INR" ? "₹" : currency === "USD" ? "$" : `${currency} `;
  const whole = Number.isInteger(n);
  return `${sign}${n.toLocaleString("en-IN", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}
