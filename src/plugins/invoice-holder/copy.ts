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
export const STATEMENTS_PAGE = "app.zelfred.com/plugins/invoice-holder?view=statements";

/** The two answers to the yes for statements sent in WhatsApp, in this order (the vote is read by its place). */
export const STATEMENTS_YES_OPTION = fixed("Yes, keep them");
export const STATEMENTS_NO_OPTION = fixed("No");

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
  statementsAsk: msg<{ count: number; deleted: boolean }>([
    ({ count, deleted }) =>
      `I've read ${count} ${count === 1 ? "payment" : "payments"} from this statement${deleted ? " and deleted it from this chat" : ""}. Before I keep them, once: I keep only each payment's date, amount and what the bank wrote beside it, with long numbers hidden. That includes the names of people you paid. The file itself is never kept. If you don't answer within 7 days, I drop them.${deleted ? "" : " I couldn't delete your message; please delete it yourself."}`,
  ]),
  statementsAskPoll: msg(["Keep payments from statements sent here?"]),
  statementsHeldToo: msg<{ deleted: boolean }>([
    ({ deleted }) => `I've read this one too${deleted ? " and deleted it from this chat" : ""}. I'll keep both once you answer the question above.${deleted ? "" : " I couldn't delete your message; please delete it yourself."}`,
  ]),
  statementsAnswerFirst: msg<{ deleted: boolean }>([
    ({ deleted }) => `I'm already holding 5 statements for your answer, so I didn't keep this one${deleted ? " and deleted it from this chat" : ""}. Please answer the question above, then send it again.${deleted ? "" : " I couldn't delete your message; please delete it yourself."}`,
  ]),
  statementsLastChance: msg<{ count: number }>([
    ({ count }) => `Last chance: I'm still holding the payments from ${count === 1 ? "the statement" : `${count} statements`} you sent. Answer the question above by tomorrow, or I'll drop them.`,
  ]),
  statementsNo: msg(["Understood. I've dropped those payments and won't read statements sent here. Your page can still take one."]),
  statementsGone: msg(["Thank you. The payments I was holding are gone, so send that statement again and I'll keep it."]),
  statementAgainHeld: msg(["Thank you. I already had every payment in that statement."]),
  statementKeptHeld: msg<{ count: number; open: number }>([
    ({ count, open }) => `Thank you. Kept ${count} ${count === 1 ? "payment" : "payments"}${open ? `; ${open} ${open === 1 ? "has" : "have"} no bill yet` : ", each with its bill or needing none"}. See them: ${STATEMENTS_PAGE}`,
  ]),
  statementsStillNo: msg(["You asked me not to read statements sent here, so I haven't. Your page can still take one."]),
  statementAgain: msg<{ deleted: boolean }>([
    ({ deleted }) => `I had every payment in that file already. ${deleted ? "I deleted it from this chat." : "I couldn't delete your message; please delete it yourself."}`,
  ]),
  statementKept: msg<{ count: number; open: number; deleted: boolean }>([
    ({ count, open, deleted }) =>
      `Kept ${count} ${count === 1 ? "payment" : "payments"}${open ? `; ${open} ${open === 1 ? "has" : "have"} no bill yet` : ", each with its bill or needing none"}. ${deleted ? "I deleted the file from this chat." : "I couldn't delete your message; please delete it yourself."} See them: ${STATEMENTS_PAGE}`,
  ]),
  statementEmpty: msg<{ deleted: boolean }>([
    ({ deleted }) => `Sorry, I couldn't find any payments in that file. ${deleted ? "I deleted it from this chat." : "I couldn't delete your message; please delete it yourself."}`,
  ]),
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
