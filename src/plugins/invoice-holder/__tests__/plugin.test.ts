import { describe, expect, it } from "vitest";
import plugin, { type Bill, type Book, LEARN_SKIPS, weekday } from "..";
import type { Json, MailRead } from "../../../sdk";
import { createTestKit, mail, photo } from "../../../testing";
import { type BillForMatch, fit, type Line, lineOf, RULE, sureOf } from "../statements";
import { readWords } from "../words";

type T = ReturnType<typeof createTestKit>;

const send = (t: T, id: string, caption = "") => t.message(plugin, caption, null, null, undefined, undefined, { photos: [photo(id)] });
const bills = (t: T) =>
  Object.entries(t.dump())
    .filter(([k]) => k.startsWith("bills/"))
    .map(([k, v]) => ({ id: k.slice(6), ...(v as unknown as Bill) }));
const books = (t: T) =>
  Object.entries(t.dump())
    .filter(([k]) => k.startsWith("books/"))
    .map(([k, v]) => ({ id: k.slice(6), ...(v as unknown as Book) }))
    .sort((a, b) => a.order - b.order);
const billOf = (t: T, file: string) => bills(t).find((b) => b.files[0].id === file)!;
const refOf = (t: T, file: string) => ({ kind: "bill", id: billOf(t, file).id });

/** A person who has sent their first bill and named it Acme (🏢), and made Home (🏠) on the page. */
async function settled() {
  const t = createTestKit();
  await send(t, "p0");
  await t.message(plugin, "Acme");
  await t.act(plugin, "addBook", { name: "Home", kind: "person" });
  return t;
}

describe("invoice-holder: a bill arrives", () => {
  it("1. a photo with no caption is kept with a 👍 and no words, after the first time", async () => {
    const t = await settled();
    const before = t.sent.length;
    await send(t, "p1");
    expect(t.sent.length).toBe(before);
    expect(t.reactions.at(-1)).toBe("👍");
    expect(billOf(t, "p1")).toMatchObject({ state: "to-tag", book: null, source: "whatsapp" });
    expect(billOf(t, "p1").by).toBeTruthy();
  });

  it("2. the first photo ever gets the first-time line and the question, once", async () => {
    const t = createTestKit();
    await send(t, "p1");
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0].text).toContain("Whose bill is this?");
    await t.message(plugin, "Acme Traders");
    expect(books(t)).toMatchObject([{ name: "Acme Traders", emoji: "🏢", kind: "business" }]);
    expect(billOf(t, "p1")).toMatchObject({ state: "filed", book: books(t)[0].id });
    expect(t.reactTos.at(-1)).toEqual({ ref: refOf(t, "p1"), emoji: "🏢" });
    const after = t.sent.length;
    await send(t, "p2");
    await send(t, "p3");
    expect(t.sent.length).toBe(after);
  });

  it("the first-book question can also be answered by replying to the bill", async () => {
    const t = createTestKit();
    await send(t, "p1");
    await t.message(plugin, "Mum", refOf(t, "p1"));
    expect(books(t)).toMatchObject([{ name: "Mum" }]);
    expect(billOf(t, "p1").state).toBe("filed");
  });

  it("books made on the page before the first photo are shown instead of asked for", async () => {
    const t = createTestKit();
    await t.act(plugin, "addBook", { name: "Acme" });
    await send(t, "p1");
    expect(t.sent[0].text).toContain("🏢 Acme");
    expect(t.sent[0].text).not.toContain("Whose");
  });

  it("8. three photos sent together make three bills in one batch, and only the captioned one is filed", async () => {
    const t = await settled();
    await send(t, "a", "acme 450");
    await send(t, "b");
    await send(t, "c");
    const [a, b, c] = ["a", "b", "c"].map((f) => billOf(t, f));
    expect([a.state, b.state, c.state]).toEqual(["filed", "to-tag", "to-tag"]);
    expect(a.amount).toBe(450);
    expect(new Set([a.batch, b.batch, c.batch]).size).toBe(1);
    t.setHour(23);
    await send(t, "d");
    expect(billOf(t, "d").batch).not.toBe(a.batch);
  });
});

describe("invoice-holder: filing", () => {
  it("3. a reaction with a book's emoji files the bill and my mark becomes that emoji", async () => {
    const t = await settled();
    await send(t, "p1");
    await t.react(plugin, "🏠", refOf(t, "p1"));
    expect(billOf(t, "p1")).toMatchObject({ state: "filed", tagged: { how: "reaction" } });
    expect(t.reactTos.at(-1)).toEqual({ ref: refOf(t, "p1"), emoji: "🏠" });
  });

  it("4. changing the reaction moves the bill; removing it unfiles it", async () => {
    const t = await settled();
    await send(t, "p1");
    const [acme, home] = books(t);
    await t.react(plugin, "🏢", refOf(t, "p1"));
    expect(billOf(t, "p1").book).toBe(acme.id);
    await t.react(plugin, "🏠", refOf(t, "p1"));
    expect(billOf(t, "p1").book).toBe(home.id);
    await t.react(plugin, null, refOf(t, "p1"));
    expect(billOf(t, "p1")).toMatchObject({ state: "to-tag", book: null });
    expect(t.reactTos.at(-1)).toEqual({ ref: refOf(t, "p1"), emoji: "👍" });
  });

  it("a skin tone or the picture mark on the emoji counts as the same book", async () => {
    const t = createTestKit();
    await t.act(plugin, "addBook", { name: "Ravi", kind: "person", emoji: "👨" });
    await send(t, "p1");
    await t.react(plugin, "👨🏽", refOf(t, "p1"));
    expect(billOf(t, "p1").state).toBe("filed");
  });

  it("5. 👍, ✅, 👌, 🙏 and ❌ file nothing, and an emoji no book has changes nothing", async () => {
    const t = await settled();
    await send(t, "p1");
    for (const e of ["👍", "✅", "👌", "🙏", "❌", "🦄"]) await t.react(plugin, e, refOf(t, "p1"));
    expect(billOf(t, "p1").state).toBe("to-tag");
  });

  it("removing a reaction from a bill filed another way leaves it filed", async () => {
    const t = await settled();
    await send(t, "p1", "acme");
    await t.react(plugin, null, refOf(t, "p1"));
    expect(billOf(t, "p1").state).toBe("filed");
  });

  it("6. a caption with a book's name files it, a number in it is the amount, a number alone files nothing", async () => {
    const t = await settled();
    await send(t, "p1", "acme uber 450");
    expect(billOf(t, "p1")).toMatchObject({ state: "filed", amount: 450, name: "uber", note: null, tagged: { how: "caption" } });
    expect(t.reactions.at(-1)).toBe("🏢");
    expect(t.sent.at(-1)!.text).toContain("Read from your caption");
    const after = t.sent.length;
    await send(t, "p2", "1200");
    expect(billOf(t, "p2")).toMatchObject({ state: "to-tag", amount: 1200 });
    expect(t.sent.length).toBe(after);
  });

  it("7. a reply with a book's name files it; a reply that fits two books gets one poll", async () => {
    const t = await settled();
    await t.act(plugin, "addBook", { name: "Acme Retail" });
    await send(t, "p1");
    await t.message(plugin, "home", refOf(t, "p1"));
    expect(billOf(t, "p1")).toMatchObject({ state: "filed", tagged: { how: "reply" } });
    await send(t, "p2");
    await t.message(plugin, "acme", refOf(t, "p2"));
    expect(t.asked).toHaveLength(0);
    // "acme" is the whole name of Acme, so it wins over a part of Acme Retail.
    expect(billOf(t, "p2").book).toBe(books(t).find((b) => b.name === "Acme")!.id);
    await t.act(plugin, "addBook", { name: "Acme Foods" });
    await send(t, "p3");
    await t.message(plugin, "retail foods", refOf(t, "p3"));
    expect(t.asked).toHaveLength(1);
    expect(t.asked[0].options).toEqual(["🛒 Acme Retail", "🚗 Acme Foods"]);
    await t.answer(plugin, t.asked[0].ref, 1);
    expect(billOf(t, "p3")).toMatchObject({ state: "filed", tagged: { how: "poll" } });
  });

  it("a reply that names no book asks which, and keeps the words as the name", async () => {
    const t = await settled();
    await send(t, "p1");
    await t.message(plugin, "diesel", refOf(t, "p1"));
    expect(billOf(t, "p1").name).toBe("diesel");
    expect(t.asked).toHaveLength(1);
  });

  it("a reply with an amount sets it without asking", async () => {
    const t = await settled();
    await send(t, "p1");
    await t.message(plugin, "₹1,250.50", refOf(t, "p1"));
    expect(billOf(t, "p1").amount).toBe(1250.5);
    expect(t.asked).toHaveLength(0);
  });

  it("a reply to a bill that was removed says so", async () => {
    const t = await settled();
    await send(t, "p1");
    const ref = refOf(t, "p1");
    await t.act(plugin, "remove", { id: ref.id });
    await t.message(plugin, "acme", ref);
    expect(t.sent.at(-1)!.text).toContain("isn't here");
  });

  it("10. a tap on the page files the bill and shows as my mark in WhatsApp", async () => {
    const t = await settled();
    await send(t, "p1");
    const [, home] = books(t);
    await t.act(plugin, "tag", { ids: [billOf(t, "p1").id], book: home.id });
    expect(t.reactTos.at(-1)).toEqual({ ref: refOf(t, "p1"), emoji: "🏠" });
    const page = (await t.load(plugin)) as any;
    expect(page.bills.find((b: any) => b.id === billOf(t, "p1").id).book).toBe(home.id);
    expect(page.books.find((b: any) => b.id === home.id).count).toBe(1);
  });
});

describe("invoice-holder: the page", () => {
  it("11. the load counts bills to tag and keeps a missing amount as null", async () => {
    const t = await settled();
    await send(t, "p1", "450");
    await send(t, "p2");
    const page = (await t.load(plugin)) as any;
    expect(page.total).toBe(3);
    expect(page.toTag).toBe(2);
    expect(page.bills.map((b: any) => b.amount).sort()).toEqual([450, null, null]);
  });

  it("12. removing a bill deletes its picture", async () => {
    const t = await settled();
    await send(t, "p1");
    await t.act(plugin, "remove", { id: billOf(t, "p1").id });
    expect(bills(t).some((b) => b.files[0].id === "p1")).toBe(false);
    expect(t.removedFiles).toContain("p1");
  });

  it("adds bills from the page, several at once in one batch", async () => {
    const t = await settled();
    t.addFile("w1");
    t.addFile("w2");
    const { ids } = (await t.act(plugin, "add", { photos: ["w1", "w2", "nope"] })) as any;
    expect(ids).toHaveLength(2);
    const added = bills(t).filter((b) => b.source === "page");
    expect(added).toHaveLength(2);
    expect(added[0].batch).toBe(added[1].batch);
    await expect(t.act(plugin, "add", { photo: "nope" })).rejects.toThrow("picture");
  });

  it("edits a bill's amount, date and note, and refuses nonsense", async () => {
    const t = await settled();
    await send(t, "p1");
    const id = billOf(t, "p1").id;
    await t.act(plugin, "edit", { id, amount: "1,200", billDate: "2026-11-02", note: " rent " });
    expect(billOf(t, "p1")).toMatchObject({ amount: 1200, billDate: "2026-11-02", note: "rent" });
    await t.act(plugin, "edit", { id, amount: null });
    expect(billOf(t, "p1").amount).toBeNull();
    await expect(t.act(plugin, "edit", { id, amount: "lots" })).rejects.toThrow();
    await expect(t.act(plugin, "edit", { id, billDate: "2nd Nov" })).rejects.toThrow();
    await expect(t.act(plugin, "edit", { id: "gone" })).rejects.toThrow();
  });

  it("14. an eighth book can be made on the page and has no emoji in WhatsApp", async () => {
    const t = createTestKit();
    for (const n of ["A1", "B1", "C1", "D1", "E1", "F1", "G1", "H1"]) await t.act(plugin, "addBook", { name: n });
    const all = books(t);
    expect(all.filter((b) => b.emoji)).toHaveLength(7);
    expect(all.find((b) => b.name === "H1")!.emoji).toBeNull();
    await expect(t.act(plugin, "editBook", { id: all.find((b) => b.name === "H1")!.id, emoji: "🦄" })).rejects.toThrow("Seven");
  });

  it("book emoji are checked: never a done-mark, never another book's", async () => {
    const t = await settled();
    const [acme, home] = books(t);
    await expect(t.act(plugin, "editBook", { id: acme.id, emoji: "✅" })).rejects.toThrow("done");
    await expect(t.act(plugin, "editBook", { id: acme.id, emoji: "🏠" })).rejects.toThrow("Home");
    await expect(t.act(plugin, "editBook", { id: acme.id, emoji: "ab" })).rejects.toThrow();
    await expect(t.act(plugin, "addBook", { name: "acme" })).rejects.toThrow("already");
    await expect(t.act(plugin, "addBook", { name: "X", gst: "123" })).rejects.toThrow("GST");
    await t.act(plugin, "editBook", { id: home.id, gst: "29abcde1234f1z5", kind: "business" });
    expect(books(t)[1]).toMatchObject({ gst: "29ABCDE1234F1Z5", kind: "business" });
  });

  it("a new emoji for a book changes the mark on its bills in WhatsApp", async () => {
    const t = await settled();
    const [acme] = books(t);
    await t.act(plugin, "editBook", { id: acme.id, emoji: "🦄" });
    expect(t.reactTos.at(-1)).toEqual({ ref: refOf(t, "p0"), emoji: "🦄" });
  });

  it("removing a book leaves its bills, unfiled", async () => {
    const t = await settled();
    const [acme] = books(t);
    await t.act(plugin, "removeBook", { id: acme.id });
    expect(books(t)).toHaveLength(1);
    expect(billOf(t, "p0")).toMatchObject({ state: "to-tag", book: null });
  });
});

describe("invoice-holder: other messages", () => {
  it("books lists the books with their emoji", async () => {
    const t = await settled();
    await t.message(plugin, "books");
    expect(t.sent.at(-1)!.text).toContain("🏢 Acme");
    expect(t.sent.at(-1)!.text).toContain("🏠 Home");
  });

  it("anything else goes to the intent model with a plain fallback", async () => {
    const t = await settled();
    await t.message(plugin, "hello there");
    expect(t.unsures).toHaveLength(1);
  });

  it("help sends the help", async () => {
    const t = createTestKit();
    await t.message(plugin, "help");
    expect(t.sent[0].text).toBe(plugin.help);
  });

  it("a stale or foreign ref changes nothing", async () => {
    const t = await settled();
    await t.react(plugin, "🏢", { kind: "bill", id: "nope" });
    await t.react(plugin, "🏢", { something: "else" });
    expect(bills(t)).toHaveLength(1);
  });
});

describe("invoice-holder: reading captions", () => {
  const B = [
    { id: "a", name: "Acme Foods" },
    { id: "r", name: "Acme Retail" },
    { id: "h", name: "Home" },
  ];
  it.each([
    ["acme foods uber 450", "a", [], 450, "uber"],
    ["acme 450", null, ["a", "r"], 450, "acme"],
    ["home rs 1,200 electricity", "h", [], 1200, "electricity"],
    ["acme inv 4471 2100", null, ["a", "r"], null, "acme inv 4471 2100"],
    ["home 12 nov 450", "h", [], null, "12 nov 450"],
    ["₹99.50", null, [], 99.5, null],
    ["payment for homework", null, [], null, "payment for homework"],
    ["450/- home", "h", [], 450, null],
  ])("%s", (text, book, books, amount, note) => {
    const { currency: _, ...rest } = readWords(text, B);
    expect(rest).toEqual({ book, books, amount, note });
  });
});

describe("invoice-holder: 1.1.0", () => {
  it("knows the day of the week", () => {
    expect(weekday("2026-11-29")).toBe(0);
    expect(weekday("2026-11-26")).toBe(4);
    expect(weekday("2027-01-01")).toBe(5);
    expect(weekday("2024-02-29")).toBe(4);
  });

  it("a deleted photo keeps its bill, and says so", async () => {
    const t = await settled();
    await send(t, "p1");
    await t.deleted(plugin, refOf(t, "p1"));
    expect(billOf(t, "p1")).toBeTruthy();
    expect(t.sent.at(-1)!.text).toContain("still kept on your page");
  });

  it("a deleted message whose bill was already removed says nothing", async () => {
    const t = await settled();
    await send(t, "p1");
    const ref = refOf(t, "p1");
    await t.act(plugin, "remove", { id: ref.id });
    const before = t.sent.length;
    await t.deleted(plugin, ref);
    expect(t.sent.length).toBe(before);
  });

  it("on Sunday, says how many bills wait for a folder, once, and nothing when none wait", async () => {
    const t = await settled();
    await send(t, "p1");
    await send(t, "p2");
    t.setToday("2026-11-28");
    let before = t.sent.length;
    await t.schedule(plugin, "waiting");
    expect(t.sent.length).toBe(before);
    t.setToday("2026-11-29");
    await t.schedule(plugin, "waiting");
    expect(t.sent.at(-1)!.text).toBe("2 bills have no folder yet. They are kept either way.\n\nTo file one, react to it with a folder's emoji, or use your page.");
    before = t.sent.length;
    await t.schedule(plugin, "waiting");
    expect(t.sent.length).toBe(before);
    for (const f of ["p1", "p2"]) await t.react(plugin, "🏠", refOf(t, f));
    t.setToday("2026-12-06");
    await t.schedule(plugin, "waiting");
    expect(t.sent.length).toBe(before);
  });

  it("on the 1st, says how the month before went, once", async () => {
    const t = createTestKit({ today: "2026-11-10" });
    await send(t, "p0");
    await t.message(plugin, "Acme");
    await send(t, "p1", "acme 450");
    await send(t, "p2", "rs 1,200");
    t.setToday("2026-11-30");
    let before = t.sent.length;
    await t.schedule(plugin, "month");
    expect(t.sent.length).toBe(before);
    t.setToday("2026-12-01");
    await t.schedule(plugin, "month");
    expect(t.sent.at(-1)!.text).toBe("November 2026: 3 bills. 2 have an amount: ₹1,650. All 3 are on your page.");
    before = t.sent.length;
    await t.schedule(plugin, "month");
    expect(t.sent.length).toBe(before);
    t.setToday("2027-01-01");
    await t.schedule(plugin, "month");
    expect(t.sent.length).toBe(before);
  });
});

describe("invoice-holder: a bill by mail", () => {
  it("keeps a mail's PDF as a bill waiting for a folder, with its sender, and says only the note question (1.4.0)", async () => {
    const t = await settled();
    const before = t.sent.length;
    expect(await t.mail(plugin, mail({ id: "m1", label: "hdfc", files: [{ id: "f1", type: "application/pdf", size: 9000 }] }))).toBe("took");
    expect(t.sent.slice(before).map((s) => (s.ref as any)?.kind)).toEqual(["note"]);
    expect(billOf(t, "f1")).toMatchObject({ source: "mail", state: "to-tag", book: null, mail: { from: "billing@example.com", domain: "example.com", label: "hdfc", id: "m1" } });
    const page = (await t.load(plugin)) as any;
    expect(JSON.stringify(page)).toContain("billing@example.com");
  });

  it("files a bill from a sender whose last bill was filed into the same folder", async () => {
    const t = await settled();
    await t.mail(plugin, mail({ id: "m1", files: [{ id: "f1", type: "application/pdf", size: 9000 }] }));
    const acme = books(t).find((b) => b.name === "Acme")!;
    await t.act(plugin, "tag", { id: billOf(t, "f1").id, book: acme.id });
    await t.mail(plugin, mail({ id: "m2", files: [{ id: "f2", type: "application/pdf", size: 9000 }] }));
    expect(billOf(t, "f2")).toMatchObject({ state: "filed", book: acme.id, tagged: { how: "sender" } });
  });

  it("does not take a mail with no PDF, and keeps one mail once", async () => {
    const t = await settled();
    expect(await t.mail(plugin, mail({ id: "m1", files: [] }))).toBe("not-for-me");
    expect(await t.mail(plugin, mail({ id: "m2" }))).toBe("took");
    expect(await t.mail(plugin, mail({ id: "m2" }))).toBe("took");
    expect(bills(t).filter((b) => b.source === "mail")).toHaveLength(1);
  });
});

describe("invoice-holder: 1.2.1", () => {
  it("a flag, a keycap or a tagged flag can be a folder's emoji, and files by reaction", async () => {
    const t = createTestKit();
    await t.act(plugin, "addBook", { name: "Eetaa Inc", emoji: "🇺🇸" });
    await t.act(plugin, "addBook", { name: "Home", emoji: "1️⃣" });
    await t.act(plugin, "addBook", { name: "London", emoji: "🏴󠁧󠁢󠁥󠁮󠁧󠁿" });
    expect(books(t).map((b) => b.emoji)).toEqual(["🇺🇸", "1️⃣", "🏴󠁧󠁢󠁥󠁮󠁧󠁿"]);
    await send(t, "p1");
    await t.react(plugin, "🇺🇸", refOf(t, "p1"));
    expect(billOf(t, "p1").book).toBe(books(t)[0].id);
    await expect(t.act(plugin, "addBook", { name: "Two", emoji: "🇺🇸🇮🇳" })).rejects.toThrow("one emoji");
  });
});

describe("invoice-holder: 1.3.0", () => {
  const pdf = (id: string) => ({ id, type: "application/pdf" as const, size: 9000 });

  it("each PDF of a mail is its own bill, marked which of how many", async () => {
    const t = createTestKit();
    expect(await t.mail(plugin, mail({ id: "m1", files: [pdf("f1"), pdf("f2"), pdf("f3")] }))).toBe("took");
    const got = bills(t).filter((b) => b.source === "mail").sort((a, b) => (a.mail!.part ?? 0) - (b.mail!.part ?? 0));
    expect(got.map((b) => [b.files[0].id, b.mail!.part, b.mail!.of])).toEqual([["f1", 1, 3], ["f2", 2, 3], ["f3", 3, 3]]);
    expect(new Set(got.map((b) => b.batch)).size).toBe(1);
    expect(await t.mail(plugin, mail({ id: "m1", files: [pdf("f1")] }))).toBe("took");
    expect(bills(t).filter((b) => b.source === "mail")).toHaveLength(3);
    const page = (await t.load(plugin)) as any;
    expect(page.bills[0].mail).toMatchObject({ kind: "company", of: 3 });
  });

  it("a forward is never filed by sender; a company's next bill is", async () => {
    const t = createTestKit();
    await t.act(plugin, "addBook", { name: "Acme" });
    const acme = books(t)[0].id;
    const me = { address: "me@gmail.com", domain: "gmail.com", kind: "mailbox" as const };
    await t.mail(plugin, mail({ id: "a1", from: me, files: [pdf("a1")] }));
    await t.act(plugin, "tag", { ids: [billOf(t, "a1").id], book: acme });
    await t.mail(plugin, mail({ id: "a2", from: me, files: [pdf("a2")] }));
    expect(billOf(t, "a2")).toMatchObject({ state: "to-tag", mail: { kind: "mailbox" } });
    await t.mail(plugin, mail({ id: "c1", files: [pdf("c1")] }));
    await t.act(plugin, "tag", { ids: [billOf(t, "c1").id], book: acme });
    await t.mail(plugin, mail({ id: "c2", files: [pdf("c2")] }));
    expect(billOf(t, "c2")).toMatchObject({ state: "filed", book: acme, tagged: { how: "sender" } });
  });
});

describe("invoice-holder: 1.4.0, a note asked for when a bill comes by mail", () => {
  const pdf = (id: string) => ({ id, type: "application/pdf" as const, size: 9000 });
  const monid = { address: "billing@monid.com", domain: "monid.com", kind: "company" as const };
  const fresh = (t: T, id: string, files = [pdf(`${id}-f`)], from: { address: string; domain: string; kind: "company" | "mailbox" } = monid, extra = {}) => t.mail(plugin, mail({ id, at: t.kit.now, from, files, ...extra }));
  const question = (t: T) => t.sent.filter((s) => (s.ref as any)?.kind === "note");
  const ofMail = (t: T, id: string) => bills(t).filter((b) => b.mail?.id === id);
  const kit10 = () => createTestKit({ today: "2026-11-27", hour: 10 });

  it("1, 15. a company's bill: one message naming the sender; long the first time, short after", async () => {
    const t = kit10();
    await fresh(t, "m1");
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0].text).toContain("Monid");
    expect(t.sent[0].text).not.toContain("monid.com");
    expect(t.sent[0].text).toContain("Sorry, I can't read a bill yet");
    expect(t.sent[0].text).toContain("Embarrassing, for a butler.");
    t.setHour(11);
    await fresh(t, "m2");
    expect(t.sent[1].text).toBe("A bill from Monid came by mail. What is it for?");
  });

  it("2, 3. a plain line within 10 minutes is the whole note, never read for a folder or an amount", async () => {
    const t = kit10();
    await t.act(plugin, "addBook", { name: "Acme" });
    await fresh(t, "m1");
    await t.message(plugin, "3 licences for Acme");
    expect(ofMail(t, "m1")[0]).toMatchObject({ note: "3 licences for Acme", amount: null, state: "to-tag", noteBy: "now" });
    expect(t.sent.at(-1)!.text).toContain("Noted on the bill");
    t.setHour(11);
    await fresh(t, "m2");
    await t.message(plugin, "Video generation credits");
    expect(ofMail(t, "m2")[0].note).toBe("Video generation credits");
    expect(t.reactions.at(-1)).toBe("👍");
  });

  it("4, 5. a reply to the question later sets the note, and a second reply replaces it", async () => {
    const t = kit10();
    await fresh(t, "m1");
    const q = question(t)[0].ref;
    await t.message(plugin, "", null, null, undefined, undefined, { photos: [photo("p1")] });
    t.setHour(12);
    await t.message(plugin, "credits", q);
    await t.message(plugin, "credits for the demo", q);
    const b = ofMail(t, "m1")[0];
    expect(b.note).toBe("credits for the demo");
    expect(b.history.filter((h) => h.what === "changed")).toHaveLength(2);
  });

  it("6. no means no note, and the next plain line is not a note", async () => {
    const t = kit10();
    await fresh(t, "m1");
    await t.message(plugin, "No.");
    expect(ofMail(t, "m1")[0]).toMatchObject({ note: null, noteBy: "no" });
    expect(t.reactions.at(-1)).toBe("👍");
    await t.message(plugin, "lunch");
    expect(ofMail(t, "m1")[0].note).toBeNull();
    expect(t.unsures).toHaveLength(1);
  });

  it("7. a folder's emoji on the question files the bill; taking it off unfiles it", async () => {
    const t = kit10();
    await t.act(plugin, "addBook", { name: "Acme" });
    await fresh(t, "m1");
    const q = question(t)[0].ref;
    await t.react(plugin, "🏢", q);
    expect(ofMail(t, "m1")[0]).toMatchObject({ state: "filed", tagged: { how: "reaction" } });
    await t.react(plugin, null, q);
    expect(ofMail(t, "m1")[0].state).toBe("to-tag");
  });

  it("8. a mail with three PDFs: one question, and the note goes on all three", async () => {
    const t = kit10();
    await fresh(t, "m1", [pdf("a"), pdf("b"), pdf("c")]);
    expect(question(t)).toHaveLength(1);
    await t.message(plugin, "team laptops");
    expect(ofMail(t, "m1").map((b) => b.note)).toEqual(["team laptops", "team laptops", "team laptops"]);
  });

  it("9. two questions open at once: a plain line goes to neither; a reply goes to the one replied to", async () => {
    const t = kit10();
    await fresh(t, "m1");
    await fresh(t, "m2", [pdf("m2-f")], { address: "x@airtel.in", domain: "airtel.in", kind: "company" });
    await t.message(plugin, "which one?");
    expect([ofMail(t, "m1")[0].note, ofMail(t, "m2")[0].note]).toEqual([null, null]);
    await t.message(plugin, "broadband", question(t)[1].ref);
    expect(ofMail(t, "m2")[0].note).toBe("broadband");
  });

  it("10. three monthly bills with no notes, then a fourth: no question", async () => {
    const t = kit10();
    for (const [i, day] of ["2026-08-27", "2026-09-27", "2026-10-27"].entries()) {
      t.setToday(day);
      await fresh(t, `m${i}`);
      await t.message(plugin, "no");
    }
    t.setToday("2026-11-27");
    const before = question(t).length;
    await fresh(t, "m4");
    expect(question(t).length).toBe(before);
  });

  it("11. two questions left with no note stop the asking; a note on the page starts it again", async () => {
    const t = kit10();
    await fresh(t, "m1");
    t.setHour(12);
    await fresh(t, "m2");
    t.setHour(14);
    await fresh(t, "m3");
    expect(question(t)).toHaveLength(2);
    await t.act(plugin, "edit", { id: ofMail(t, "m2")[0].id, note: "renewal" });
    t.setHour(16);
    await fresh(t, "m4");
    expect(question(t)).toHaveLength(3);
  });

  it("12, 13, 14. never for old mail, never when the platform says no lines are left, never at night", async () => {
    const t = kit10();
    await t.mail(plugin, mail({ id: "old", at: t.kit.now - 3 * 3600_000, from: monid, files: [pdf("o")] }));
    await fresh(t, "capped", [pdf("c")], monid, { lines: 0 });
    t.setHour(3);
    await fresh(t, "night");
    expect(question(t)).toHaveLength(0);
    expect(bills(t).filter((b) => b.source === "mail")).toHaveLength(3);
  });

  it("a forward is always asked about, by what it is, not who sent it", async () => {
    const t = kit10();
    await t.act(plugin, "setSenderAsk", { from: "me@gmail.com", ask: "no" });
    await fresh(t, "m1", [pdf("f")], { address: "me@gmail.com", domain: "gmail.com", kind: "mailbox" });
    expect(question(t)[0].text).toContain("The bill you forwarded");
  });

  it("the page can stop or force the question for a sender", async () => {
    const t = kit10();
    await t.act(plugin, "setSenderAsk", { from: "Billing@Monid.com", ask: "no" });
    await fresh(t, "m1");
    expect(question(t)).toHaveLength(0);
    await t.act(plugin, "setSenderAsk", { from: "billing@monid.com", ask: "auto" });
    t.setHour(12);
    await fresh(t, "m2");
    expect(question(t)).toHaveLength(1);
    expect(((await t.load(plugin)) as any).senders).toEqual({});
  });
});

describe("invoice-holder: 1.5.0, a name apart from the note", () => {
  it("a long caption is the note, a short one the name; the page sets either, and a note keeps its lines", async () => {
    const t = createTestKit();
    const long = "credits for the video campaign, split across the three client projects we are running this quarter";
    await send(t, "p1", long);
    expect(billOf(t, "p1")).toMatchObject({ name: null, note: long });
    await t.act(plugin, "edit", { id: billOf(t, "p1").id, name: "  Video   credits ", note: "line one\n\n\n\nline   two" });
    expect(billOf(t, "p1")).toMatchObject({ name: "Video credits", note: "line one\n\nline two" });
    await t.act(plugin, "edit", { id: billOf(t, "p1").id, name: "x".repeat(90) });
    expect(billOf(t, "p1").name).toHaveLength(60);
    const page = (await t.load(plugin)) as any;
    expect(page.bills[0].name).toHaveLength(60);
  });

  it("the answer to the note question is the note, however short, never the name", async () => {
    const t = createTestKit({ today: "2026-11-27", hour: 10 });
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, files: [{ id: "f", type: "application/pdf", size: 9 }] }));
    await t.message(plugin, "credits");
    const b = bills(t).find((x) => x.mail?.id === "m1")!;
    expect(b.note).toBe("credits");
    expect(b.name ?? null).toBeNull();
  });
});

describe("invoice-holder: 1.6.0, an amount in rupees or dollars", () => {
  const B = [{ id: "m", name: "Monid" }];
  it.each([
    ["monid $52.50", 52.5, "USD"],
    ["monid usd 52", 52, "USD"],
    ["monid 52 dollars", 52, "USD"],
    ["monid ₹450", 450, "INR"],
    ["monid rs 1,200", 1200, "INR"],
    ["monid 450/-", 450, "INR"],
    ["monid 450", 450, null],
  ])("%s", (text, amount, currency) => {
    expect(readWords(text, B)).toMatchObject({ book: "m", amount, currency });
  });

  it("a caption's dollars stay dollars; the page can change a bill's currency", async () => {
    const t = createTestKit();
    await send(t, "p1", "$52.50");
    expect(billOf(t, "p1")).toMatchObject({ amount: 52.5, currency: "USD" });
    await t.act(plugin, "edit", { id: billOf(t, "p1").id, currency: "INR" });
    expect(billOf(t, "p1").currency).toBe("INR");
    await t.act(plugin, "edit", { id: billOf(t, "p1").id, currency: "EUR" });
    expect(billOf(t, "p1").currency).toBeNull();
    expect(((await t.load(plugin)) as any).bills[0].currency).toBeNull();
  });

  it("the month's line never adds rupees and dollars together", async () => {
    const t = createTestKit({ today: "2026-11-10" });
    await send(t, "p0");
    await t.message(plugin, "Acme");
    await send(t, "p1", "acme 450");
    await send(t, "p2", "$52.50");
    t.setToday("2026-12-01");
    await t.schedule(plugin, "month");
    expect(t.sent.at(-1)!.text).toBe("November 2026: 3 bills. 2 have an amount: ₹450 and $52.50. All 3 are on your page.");
  });
});

describe("invoice-holder: 1.7.0, what the bill says", () => {
  const monid = { address: "billing@monid.com", domain: "monid.com", kind: "company" as const };
  const pdf = (id: string, read?: Partial<MailRead>) => ({ id, type: "application/pdf" as const, size: 9000, ...(read ? { read: { state: "read", ...read } as MailRead } : {}) });
  const kit = () => createTestKit({ today: "2026-11-27", hour: 10 });
  const bill = (t: T, mailId: string) => bills(t).find((b) => b.mail?.id === mailId)!;

  it("keeps what the reader found as the bill's amount, currency and date, and the rest as facts", async () => {
    const t = kit();
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: monid, files: [pdf("f1", { state: "read", amount: 52.5, currency: "USD", date: "2026-11-26", due: "2026-12-10", number: "MON-1184", gstins: ["29ABCDE1234F1Z5"], seller: "Monid Technologies Pvt Ltd" })] }));
    expect(bill(t, "m1")).toMatchObject({ amount: 52.5, currency: "USD", billDate: "2026-11-26", facts: { number: "MON-1184", due: "2026-12-10", seller: "Monid Technologies Pvt Ltd" } });
    await t.mail(plugin, mail({ id: "m2", at: t.kit.now, from: monid, files: [pdf("f2", { state: "locked" })] }));
    expect(bill(t, "m2")).toMatchObject({ amount: null, facts: null });
  });

  it("files by a GST number that is exactly one folder's, before anything else", async () => {
    const t = kit();
    await t.act(plugin, "addBook", { name: "NVerse", gst: "29ABCDE1234F1Z5" });
    await t.act(plugin, "addBook", { name: "Home", kind: "person" });
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: monid, files: [pdf("f1", { state: "read", gstins: ["29abcde1234f1z5".toUpperCase()] })] }));
    expect(bill(t, "m1")).toMatchObject({ state: "filed", tagged: { how: "gstin" } });
    expect(t.sorts).toHaveLength(0);
  });

  it("then by the seller's name against folder names, in our own code", async () => {
    const t = kit();
    await t.act(plugin, "addBook", { name: "Monid" });
    await t.act(plugin, "addBook", { name: "Home" });
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: monid, files: [pdf("f1", { state: "read", seller: "Monid Technologies Pvt Ltd" })] }));
    expect(bill(t, "m1")).toMatchObject({ state: "filed", tagged: { how: "seller" } });
    expect(t.sorts).toHaveLength(0);
  });

  it("only then asks jev, with the seller's letters alone, and files it as a guess if still unfiled", async () => {
    const t = kit();
    await t.act(plugin, "addBook", { name: "NVerse" });
    await t.act(plugin, "addBook", { name: "Uyir Healthcare" });
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: monid, files: [pdf("f1", { state: "read", amount: 900, seller: "Apollo Pharmacy 24x7 GSTIN 29XYZ" })] }));
    expect(bill(t, "m1").state).toBe("to-tag");
    expect(t.sorts).toHaveLength(1);
    expect(t.sorts[0].text).toBe("Apollo Pharmacy x GSTIN XYZ");
    expect(t.sorts[0].text).not.toMatch(/\d/);
    expect(Object.values(t.sorts[0].choices)).toEqual(["NVerse", "Uyir Healthcare"]);
    const uyir = books(t).find((b) => b.name === "Uyir Healthcare")!.id;
    await t.sorted(plugin, "Apollo Pharmacy x GSTIN XYZ", uyir);
    expect(bill(t, "m1")).toMatchObject({ state: "filed", book: uyir, tagged: { how: "guess" } });
  });

  it("a guess never moves a bill the person filed meanwhile, and no answer changes nothing", async () => {
    const t = kit();
    await t.act(plugin, "addBook", { name: "NVerse" });
    await t.act(plugin, "addBook", { name: "Home" });
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: monid, files: [pdf("f1", { state: "read", seller: "Apollo Pharmacy" })] }));
    const [nverse, home] = books(t);
    await t.act(plugin, "tag", { ids: [bill(t, "m1").id], book: home.id });
    await t.sorted(plugin, "Apollo Pharmacy", nverse.id);
    expect(bill(t, "m1")).toMatchObject({ book: home.id, tagged: { how: "page" } });
  });

  it("no jev without a seller, or with fewer than two folders", async () => {
    const t = kit();
    await t.act(plugin, "addBook", { name: "NVerse" });
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: monid, files: [pdf("f1", { state: "read", seller: "Apollo Pharmacy" })] }));
    await t.act(plugin, "addBook", { name: "Home" });
    await t.mail(plugin, mail({ id: "m2", at: t.kit.now, from: { ...monid, address: "x@y.com" }, files: [pdf("f2", { state: "read", amount: 5 })] }));
    expect(t.sorts).toHaveLength(0);
  });

  it("no jev for a PDF that looks like a statement", async () => {
    const t = kit();
    await t.act(plugin, "addBook", { name: "NVerse" });
    await t.act(plugin, "addBook", { name: "Home" });
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: monid, files: [pdf("f1", { state: "read", amount: 900, seller: "Example Bank", statement: true })] }));
    expect(bill(t, "m1").state).toBe("to-tag");
    expect(t.sorts).toHaveLength(0);
  });
});

describe("invoice-holder: 1.8.0, read again", () => {
  const monid = { address: "billing@monid.com", domain: "monid.com", kind: "company" as const };
  const kit = () => createTestKit({ today: "2026-11-27", hour: 10 });
  const read = (r: Partial<MailRead>) => ({ state: "read", ...r }) as MailRead;
  const only = (t: T) => bills(t)[0];

  it("reads a bill's PDF again and fills what the person hasn't changed, marked as what the bill says", async () => {
    const t = kit();
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: monid, files: [{ id: "f1", type: "application/pdf", size: 9000 }] }));
    await t.act(plugin, "edit", { id: only(t).id, billDate: "2026-11-01" });
    await t.act(plugin, "reread", { id: only(t).id });
    expect(t.fileReads).toEqual([{ id: "f1", ref: { kind: "reread", bill: only(t).id } }]);
    expect(only(t).reading).toBeTruthy();
    await t.fileRead(plugin, "f1", read({ amount: 1180, currency: "INR", date: "2026-11-20", number: "INV-9" }));
    expect(only(t)).toMatchObject({ amount: 1180, currency: "INR", billDate: "2026-11-01", reading: null, unread: null, facts: { number: "INV-9" } });
  });

  it("replaces what an earlier reading said, but never what the person typed", async () => {
    const t = kit();
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: monid, files: [{ id: "f1", type: "application/pdf", size: 9000, read: read({ amount: 10, date: "2026-11-02" }) }] }));
    await t.act(plugin, "edit", { id: only(t).id, amount: 25 });
    await t.act(plugin, "reread", { id: only(t).id });
    await t.fileRead(plugin, "f1", read({ amount: 99, date: "2026-11-03" }));
    expect(only(t)).toMatchObject({ amount: 25, billDate: "2026-11-03" });
  });

  it("says why when it can't read it, and files an unfiled bill by what it found", async () => {
    const t = kit();
    await t.act(plugin, "addBook", { name: "Apollo" });
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: { ...monid, kind: "mailbox" }, files: [{ id: "f1", type: "application/pdf", size: 9000 }] }));
    await t.act(plugin, "reread", { id: only(t).id });
    await t.fileRead(plugin, "f1", { state: "locked" } as MailRead);
    expect(only(t)).toMatchObject({ unread: "locked", reading: null, state: "to-tag" });
    await t.act(plugin, "reread", { id: only(t).id });
    await t.fileRead(plugin, "f1", read({ seller: "Apollo Pharmacy" }));
    expect(only(t)).toMatchObject({ unread: null, state: "filed", tagged: { how: "seller" } });
  });

  it("only PDFs, and the Gmail link only from the mail's own Message-ID", async () => {
    const t = kit();
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: monid, messageId: "abc@mail.monid.com", files: [{ id: "f1", type: "application/pdf", size: 9000 }] }));
    const page = await t.load(plugin);
    expect((page as { bills: { gmail: string | null }[] }).bills[0].gmail).toBe("https://mail.google.com/mail/u/0/#search/rfc822msgid:abc%40mail.monid.com");
    await t.act(plugin, "add", { files: [{ id: "p1", type: "image/jpeg" }] }).catch(() => {});
    const photo = bills(t).find((b) => b.source !== "mail");
    if (photo) await expect(t.act(plugin, "reread", { id: photo.id })).rejects.toThrow(/PDF/);
  });
});

describe("invoice-holder: 1.9.0, not bills", () => {
  const mmt = { address: "noreply@makemytrip.com", domain: "makemytrip.com", kind: "company" as const };
  const kit = () => createTestKit({ today: "2026-11-27", hour: 10 });
  const pdf = (id: string, read: Partial<MailRead>) => ({ id, type: "application/pdf" as const, size: 9000, read: { state: "read", ...read } as MailRead });
  const byMail = (t: T, id: string) => bills(t).find((b) => b.mail?.id === id)!;

  it("sets a not-bill aside: unfiled, no note question, out of the counts; unsure stays a bill", async () => {
    const t = kit();
    await t.act(plugin, "addBook", { name: "Travel" });
    await t.act(plugin, "addBook", { name: "Home" });
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: mmt, files: [pdf("f1", { kind: "not-bill", sort: "ticket", seller: "MakeMyTrip" })] }));
    expect(byMail(t, "m1")).toMatchObject({ aside: { sort: "ticket", by: "reader" }, book: null });
    expect(t.sorts).toHaveLength(0);
    expect(t.sent.join("\n")).not.toMatch(/What is it for/);
    const page = (await t.load(plugin)) as { toTag: number; notBills: number };
    expect(page).toMatchObject({ toTag: 0, notBills: 1 });
    await t.mail(plugin, mail({ id: "m2", at: t.kit.now, from: { ...mmt, address: "x@y.com", domain: "y.com" }, files: [pdf("f2", { kind: "unsure" })] }));
    expect(byMail(t, "m2").aside ?? null).toBeNull();
  });

  it("brought back twice from one sender stops setting theirs aside", async () => {
    const t = kit();
    for (const id of ["m1", "m2"]) {
      await t.mail(plugin, mail({ id, at: t.kit.now, from: mmt, files: [pdf(`f${id}`, { kind: "not-bill", sort: "ticket" })] }));
      await t.act(plugin, "bringBack", { id: byMail(t, id).id });
      expect(byMail(t, id).aside).toBeNull();
    }
    await t.mail(plugin, mail({ id: "m3", at: t.kit.now, from: mmt, files: [pdf("f3", { kind: "not-bill", sort: "ticket" })] }));
    expect(byMail(t, "m3").aside).toBeNull();
  });

  it("set aside by hand twice sets that sender's aside from then on, by the forward's original domain", async () => {
    const t = kit();
    const me = { address: "me@gmail.com", domain: "gmail.com", kind: "mailbox" as const };
    for (const id of ["m1", "m2"]) {
      await t.mail(plugin, mail({ id, at: t.kit.now, from: me, forwarded: { domain: "Zerodha.com" }, files: [pdf(`f${id}`, { kind: "bill" })] }));
      await t.act(plugin, "setAside", { ids: [byMail(t, id).id] });
    }
    expect(byMail(t, "m1").mail?.forwarded).toBe("zerodha.com");
    await t.mail(plugin, mail({ id: "m3", at: t.kit.now, from: me, forwarded: { domain: "zerodha.com" }, files: [pdf("f3", { kind: "bill" })] }));
    expect(byMail(t, "m3").aside).toMatchObject({ by: "reader" });
    await t.mail(plugin, mail({ id: "m4", at: t.kit.now, from: me, forwarded: { domain: "airtel.com" }, files: [pdf("f4", { kind: "bill" })] }));
    expect(byMail(t, "m4").aside ?? null).toBeNull();
  });

  it("read again re-sorts, unless the person chose", async () => {
    const t = kit();
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: mmt, files: [{ id: "f1", type: "application/pdf", size: 9000 }] }));
    await t.act(plugin, "reread", { id: byMail(t, "m1").id });
    await t.fileRead(plugin, "f1", { state: "read", kind: "not-bill", sort: "ticket" } as MailRead);
    expect(byMail(t, "m1").aside).toMatchObject({ sort: "ticket" });
    await t.act(plugin, "bringBack", { id: byMail(t, "m1").id });
    await t.act(plugin, "reread", { id: byMail(t, "m1").id });
    await t.fileRead(plugin, "f1", { state: "read", kind: "not-bill", sort: "ticket" } as MailRead);
    expect(byMail(t, "m1").aside).toBeNull();
  });
});

describe("invoice-holder: 1.10.0, old forwards named by their PDF", () => {
  const me = { address: "me@gmail.com", domain: "gmail.com", kind: "mailbox" as const };
  const kit = () => createTestKit({ today: "2026-11-27", hour: 10 });
  const byMail = (t: T, id: string) => bills(t).find((b) => b.mail?.id === id)!;

  it("keeps the site the reader found", async () => {
    const t = kit();
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: me, files: [{ id: "f1", type: "application/pdf", size: 9000, read: { state: "read", site: "Airtel.in" } as MailRead }] }));
    expect(byMail(t, "m1").facts?.site).toBe("airtel.in");
  });

  it("reads old unnamed forwards again once, 10 a day (1.14.0), silently", async () => {
    const t = kit();
    for (let i = 0; i < 17; i++) await t.mail(plugin, mail({ id: `m${i}`, at: t.kit.now, from: me, files: [{ id: `f${i}`, type: "application/pdf", size: 9000 }] }));
    const sent = t.sent.length;
    await t.schedule(plugin, "catchup");
    expect(t.fileReads).toHaveLength(10);
    expect(t.sent.length).toBe(sent);
    // The day's share is spent: no more today.
    await t.schedule(plugin, "catchup");
    expect(t.fileReads).toHaveLength(10);
  });
});

describe("invoice-holder: 1.10.1, the catch-up waits for the new reader", () => {
  it("tries again when the reading had no kind", async () => {
    const t = createTestKit({ today: "2026-11-27", hour: 10 });
    const me = { address: "me@gmail.com", domain: "gmail.com", kind: "mailbox" as const };
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: me, files: [{ id: "f1", type: "application/pdf", size: 9000 }] }));
    await t.schedule(plugin, "catchup");
    await t.fileRead(plugin, "f1", { state: "read" } as MailRead);
    await t.schedule(plugin, "catchup");
    expect(t.fileReads).toHaveLength(1);
    await t.fileRead(plugin, "f1", { state: "read", kind: "bill", site: "monid.com" } as MailRead);
    await t.schedule(plugin, "catchup");
    expect(t.fileReads).toHaveLength(0);
  });
});

describe("invoice-holder: 1.11.0, filed by the address it came through", () => {
  const me = { address: "me@gmail.com", domain: "gmail.com", kind: "mailbox" as const };
  const pdf = (id: string) => ({ id, type: "application/pdf" as const, size: 9000 });
  const kit = () => createTestKit({ today: "2026-11-27", hour: 10 });
  const byMail = (t: T, id: string) => bills(t).find((b) => b.mail?.id === id)!;

  it("a +label's bill filed by hand ties the label; the next goes there unasked, and Stop undoes it", async () => {
    const t = kit();
    await t.act(plugin, "addBook", { name: "NVerse" });
    await t.act(plugin, "addBook", { name: "Home" });
    const [nverse] = books(t);
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: me, label: "nverse", files: [pdf("f1")] }));
    expect(byMail(t, "m1").state).toBe("to-tag");
    await t.act(plugin, "tag", { ids: [byMail(t, "m1").id], book: nverse.id });
    await t.mail(plugin, mail({ id: "m2", at: t.kit.now, from: me, label: "NVerse", files: [pdf("f2")] }));
    expect(byMail(t, "m2")).toMatchObject({ book: nverse.id, tagged: { how: "label" } });
    await t.act(plugin, "unlinkLabel", { label: "nverse" });
    // No longer by its label (the Gmail account it came through may still place it).
    await t.mail(plugin, mail({ id: "m3", at: t.kit.now, from: { ...me, address: "other@gmail.com" }, label: "nverse", files: [pdf("f3")] }));
    expect(byMail(t, "m3").book).toBeNull();
  });

  it("a Gmail account whose filed bills all went to one folder files the next there", async () => {
    const t = kit();
    await t.act(plugin, "addBook", { name: "Uyir" });
    await t.act(plugin, "addBook", { name: "Home" });
    const [uyir] = books(t);
    const work = { ...me, address: "work@uyir.in", domain: "uyir.in" };
    for (const id of ["m1", "m2"]) {
      await t.mail(plugin, mail({ id, at: t.kit.now, from: work, files: [pdf(`f${id}`)] }));
      await t.act(plugin, "tag", { ids: [byMail(t, id).id], book: uyir.id });
    }
    // 2 aren't enough since 1.12.0: one personal Gmail carries many folders' bills.
    await t.mail(plugin, mail({ id: "m3", at: t.kit.now, from: work, files: [pdf("f3")] }));
    expect(byMail(t, "m3").book).toBeNull();
    await t.act(plugin, "tag", { ids: [byMail(t, "m3").id], book: uyir.id });
    await t.mail(plugin, mail({ id: "m4", at: t.kit.now, from: work, files: [pdf("f4")] }));
    expect(byMail(t, "m4")).toMatchObject({ book: uyir.id, tagged: { how: "mailbox" } });
  });
});

describe("invoice-holder: 1.12.0, when it was sent, and rupees for GST bills", () => {
  it("keeps the mail's sent time, and a GST bill with no currency read is in rupees", async () => {
    const t = createTestKit({ today: "2026-11-27", hour: 10 });
    const me = { address: "me@gmail.com", domain: "gmail.com", kind: "mailbox" as const };
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, sent: t.kit.now - 40 * 86400000, from: me, files: [{ id: "f1", type: "application/pdf", size: 9000, read: { state: "read", amount: 29372, gstins: ["29ABCDE1234F1Z5"] } as MailRead }] }));
    const b = bills(t).find((x) => x.mail?.id === "m1")!;
    expect(b.mail?.sent).toBe(t.kit.now - 40 * 86400000);
    expect(b).toMatchObject({ amount: 29372, currency: "INR" });
  });
});

describe("invoice-holder: 1.13.0, an invoice and its receipt are one bill", () => {
  const stripe = { address: "invoice@stripe.com", domain: "stripe.com", kind: "company" as const };
  const pdf = (id: string, name: string, read: Partial<MailRead>) => ({ id, type: "application/pdf" as const, size: 9000, name, read: { state: "read", ...read } as MailRead });

  it("joins a receipt with the same amount and number to its invoice; different numbers stay apart", async () => {
    const t = createTestKit({ today: "2026-11-27", hour: 10 });
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: stripe, files: [pdf("r", "Receipt-2194.pdf", { amount: 31.5, number: "2194-1234" }), pdf("i", "Invoice-2194.pdf", { amount: 31.5, number: "21941234" })] }));
    const one = bills(t).filter((b) => b.mail?.id === "m1");
    expect(one).toHaveLength(1);
    expect(one[0].files.map((f) => [f.id, f.role ?? null])).toEqual([["i", null], ["r", "receipt"]]);
    expect(one[0].mail).toMatchObject({ part: 1, of: 1 });
    await t.mail(plugin, mail({ id: "m2", at: t.kit.now, from: stripe, files: [pdf("a", "A.pdf", { amount: 10, number: "1" }), pdf("b", "B.pdf", { amount: 10, number: "2" })] }));
    expect(bills(t).filter((b) => b.mail?.id === "m2")).toHaveLength(2);
  });
});

describe("invoice-holder: 1.13.0 upgrade", () => {
  it("joins a receipt kept apart before, and leaves one the person named", async () => {
    const t = createTestKit({ today: "2026-11-27", hour: 10 });
    const mk = (id: string, mailId: string, part: number, name: string, extra: Partial<Bill> = {}) =>
      ({ v: 1, source: "mail", files: [{ id: `f${id}`, type: "application/pdf", size: 9 }], mail: { from: "a@stripe.com", domain: "stripe.com", label: "", id: mailId, kind: "company", part, of: 2, name }, by: null, at: t.kit.now, state: "to-tag", book: null, tagged: null, amount: 31.5, billDate: null, note: null, facts: { amount: 31.5, number: "X1" }, batch: `mail:${mailId}`, history: [], ...extra }) as unknown as Json;
    await t.kit.store.put("bills", "i1", mk("i1", "m1", 1, "Invoice.pdf"));
    await t.kit.store.put("bills", "r1", mk("r1", "m1", 2, "Receipt.pdf"));
    await t.kit.store.put("bills", "i2", mk("i2", "m2", 1, "Invoice.pdf"));
    await t.kit.store.put("bills", "r2", mk("r2", "m2", 2, "Receipt.pdf", { name: "Kept apart" } as Partial<Bill>));
    await t.upgrade(plugin, "1.12.0");
    expect(bills(t).filter((b) => b.mail?.id === "m1")).toHaveLength(1);
    expect(bills(t).find((b) => b.mail?.id === "m1")!.files).toHaveLength(2);
    expect(bills(t).filter((b) => b.mail?.id === "m2")).toHaveLength(2);
  });
});

describe("invoice-holder: 1.14.0, the day's reads", () => {
  it("a limit answer says so and keeps what the bill said", async () => {
    const t = createTestKit({ today: "2026-11-27", hour: 10 });
    const me = { address: "me@gmail.com", domain: "gmail.com", kind: "mailbox" as const };
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: me, files: [{ id: "f1", type: "application/pdf", size: 9000, read: { state: "read", amount: 5 } as MailRead }] }));
    const id = bills(t)[0].id;
    await t.kit.store.put("state", "reads", { day: new Date(t.kit.now).toISOString().slice(0, 10), n: 20 } as unknown as Json);
    await t.act(plugin, "reread", { id });
    await t.fileRead(plugin, "f1", { state: "limit" } as unknown as MailRead);
    expect(bills(t)[0]).toMatchObject({ unread: "limit", amount: 5 });
  });
});

describe("invoice-holder: 1.15.0, start afresh", () => {
  it("removes every bill and its file, keeps folders, and refuses without the word", async () => {
    const t = createTestKit({ today: "2026-11-28", hour: 10 });
    await t.act(plugin, "addBook", { name: "NVerse" });
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: { address: "a@b.com", domain: "b.com", kind: "company" }, files: [{ id: "f1", type: "application/pdf", size: 9 }] }));
    await expect(t.act(plugin, "removeAll", {})).rejects.toThrow(/ask first/);
    expect(bills(t)).toHaveLength(1);
    await t.act(plugin, "removeAll", { sure: "remove all bills" });
    expect(bills(t)).toHaveLength(0);
    expect(books(t)).toHaveLength(1);
  });
});

describe("invoice-holder: 1.16.0, a PDF sent in the group", () => {
  it("is kept as a bill with its name, its caption read, then filled by Zelfred's reading", async () => {
    const t = createTestKit({ today: "2026-11-28", hour: 10 });
    await t.act(plugin, "addBook", { name: "NVerse", gst: "29ABCDE1234F1Z5" });
    await t.message(plugin, "", null, null, undefined, undefined, { files: [{ id: "p1", type: "application/pdf", size: 5000, name: "Invoice-77.pdf" }] });
    const b = bills(t)[0];
    expect(b).toMatchObject({ source: "whatsapp", fileName: "Invoice-77.pdf", files: [{ id: "p1", type: "application/pdf", size: 5000 }] });
    await t.fileRead(plugin, "p1", { state: "read", amount: 1180, currency: "INR", date: "2026-11-20", gstins: ["29ABCDE1234F1Z5"], kind: "bill" } as MailRead);
    expect(bills(t)[0]).toMatchObject({ amount: 1180, billDate: "2026-11-20", state: "filed", tagged: { how: "gstin" } });
  });
});

describe("invoice-holder: 1.17.0, statements", () => {
  const airtel = { address: "bills@airtel.in", domain: "airtel.in", kind: "company" as const };
  const kit = () => createTestKit({ today: "2026-11-30", hour: 10 });
  const pdf = (id: string, read: Partial<MailRead>) => ({ id, type: "application/pdf" as const, size: 9, read: { state: "read", kind: "bill", ...read } as MailRead });
  const lines = (t: T) =>
    Object.entries(t.dump())
      .filter(([k]) => k.startsWith("lines/"))
      .map(([k, v]) => ({ key: k.slice(6), data: v as unknown as { bill: string | null; how: string | null; text: string; quiet: boolean } }));

  it("keeps masked lines, ties the sure one, and files it by the statement's folder", async () => {
    const t = kit();
    await t.act(plugin, "addBook", { name: "Home" });
    const [home] = books(t);
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: airtel, files: [pdf("f1", { amount: 1180, currency: "INR", date: "2026-11-05" })] }));
    await t.consent(plugin, "page", "yes");
    const res = (await t.act(plugin, "addStatement", { name: "HDFC Nov.csv", rows: [
      { date: "2026-11-07", text: "UPI-AIRTEL-PAYMENTS-482910384756-REF", amount: 1180, dir: "debit" },
      { date: "2026-11-09", text: "SWIGGY BANGALORE", amount: 450, dir: "debit" },
      { date: "2026-11-10", text: "SALARY", amount: 90000, dir: "credit" },
      { date: "bad", text: "x", amount: 1, dir: "debit" },
    ] })) as { id: string };
    const ls = lines(t);
    // Credits are never taken (z-research-bot): the salary isn't kept.
    expect(ls).toHaveLength(2);
    expect(ls.find((l) => l.data.text.includes("AIRTEL"))!.data).toMatchObject({ how: "auto", text: "UPI-AIRTEL-PAYMENTS-••••-REF" });
    expect(bills(t)[0].book).toBeNull();
    await t.act(plugin, "setStatementBook", { id: res.id, book: home.id });
    expect(bills(t)[0]).toMatchObject({ book: home.id, tagged: { how: "statement" } });
  });

  it("a new invoice finds its unpaid line, and two equal candidates are left for the person", async () => {
    const t = kit();
    await t.consent(plugin, "page", "yes");
    await t.act(plugin, "addStatement", { rows: [
      { date: "2026-11-20", text: "POS MONID TECH", amount: 999, dir: "debit" },
      { date: "2026-11-21", text: "POS SOMETHING", amount: 250, dir: "debit" },
      { date: "2026-11-21", text: "POS OTHER", amount: 250, dir: "debit" },
    ] });
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: { address: "x@monid.com", domain: "monid.com", kind: "company" }, files: [pdf("f1", { amount: 999, date: "2026-11-19" })] }));
    expect(lines(t).find((l) => l.data.text.includes("MONID"))!.data.how).toBe("auto");
    await t.mail(plugin, mail({ id: "m2", at: t.kit.now, from: { address: "y@z.com", domain: "z.com", kind: "company" }, files: [pdf("f2", { amount: 250, date: "2026-11-21" })] }));
    expect(lines(t).filter((l) => l.data.bill).length).toBe(1);
    const page = (await t.load(plugin)) as { lines: { text: string; maybe: string[] }[] };
    expect(page.lines.find((l) => l.text === "POS SOMETHING")!.maybe).toHaveLength(1);
  });

  it("the person ties, unties and quiets lines; removing a statement keeps its bills", async () => {
    const t = kit();
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: airtel, files: [pdf("f1", { amount: 300, date: "2026-11-01" })] }));
    await t.consent(plugin, "page", "yes");
    const { id } = (await t.act(plugin, "addStatement", { rows: [{ date: "2026-11-25", text: "TRANSFER", amount: 300, dir: "debit" }] })) as { id: string };
    const [l] = lines(t);
    await t.act(plugin, "tieLine", { line: l.key, bill: bills(t)[0].id });
    expect(lines(t)[0].data).toMatchObject({ how: "person" });
    await t.act(plugin, "quietLine", { line: l.key });
    expect(lines(t)[0].data).toMatchObject({ quiet: true, bill: null });
    await t.act(plugin, "removeStatement", { id });
    expect(lines(t)).toHaveLength(0);
    expect(bills(t)).toHaveLength(1);
  });
});

describe("invoice-holder: 1.17.0, statements to z-research-bot's review", () => {
  const kit = () => createTestKit({ today: "2026-11-30", hour: 10 });
  const lines = (t: T) =>
    Object.entries(t.dump())
      .filter(([k]) => k.startsWith("lines/"))
      .map(([k, v]) => ({ key: k.slice(6), data: v as unknown as { bill: string | null; how: string | null; text: string; kind: string | null; quiet: boolean } }));
  const pdf = (id: string, read: Partial<MailRead>) => ({ id, type: "application/pdf" as const, size: 9, read: { state: "read", kind: "bill", ...read } as MailRead });

  it("masks spaced numbers and emails, tags the bank's own lines, and keeps a repeated row once", async () => {
    const t = kit();
    const key = "a".repeat(64);
    await t.consent(plugin, "page", "yes");
    await t.act(plugin, "addStatement", { rows: [
      { date: "2026-11-02", text: "NEFT TO 1234 5678 9012 ravi.k@okhdfc payee@example.com", amount: 500, dir: "debit", key },
      { date: "2026-11-03", text: "ANNUAL FEE IGST", amount: 118, dir: "debit" },
    ] });
    await t.consent(plugin, "page", "yes");
    await t.act(plugin, "addStatement", { rows: [{ date: "2026-11-02", text: "again", amount: 500, dir: "debit", key }] });
    const ls = lines(t);
    expect(ls).toHaveLength(2);
    const first = ls.find((l) => l.data.text.startsWith("NEFT"))!.data.text;
    expect(first).not.toMatch(/\d{4} \d{4}/);
    expect(first).toContain("••••@example.com");
    expect(ls.find((l) => l.data.text.includes("FEE"))!.data.kind).toBe("fee");
  });

  it("Rs 499 never auto-ties a Rs 500 bill, a round amount with no name stays a suggestion, a monthly bill takes the near month", async () => {
    const t = kit();
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: { address: "a@b.com", domain: "b.com", kind: "company" }, files: [pdf("f1", { amount: 500, date: "2026-11-10" })] }));
    await t.consent(plugin, "page", "yes");
    await t.act(plugin, "addStatement", { rows: [{ date: "2026-11-10", text: "POS SHOP", amount: 499, dir: "debit" }, { date: "2026-11-11", text: "POS OTHER", amount: 500, dir: "debit" }] });
    expect(lines(t).every((l) => !l.data.bill)).toBe(true);
  });

  it("a dollar bill is only ever a suggestion against rupees", async () => {
    const t = kit();
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: { address: "a@anthropic.com", domain: "anthropic.com", kind: "company" }, files: [pdf("f1", { amount: 240, currency: "USD", date: "2026-11-07" })] }));
    await t.consent(plugin, "page", "yes");
    await t.act(plugin, "addStatement", { rows: [{ date: "2026-11-07", text: "ANTHROPIC SAN FRANCISCO", amount: 21120, dir: "debit" }] });
    expect(lines(t)[0].data.bill).toBeNull();
    const page = (await t.load(plugin)) as { lines: { maybe: { converted: boolean }[] }[] };
    expect(page.lines[0].maybe[0]).toMatchObject({ converted: true });
  });
});

describe("invoice-holder: 1.17.0, statements after the second review", () => {
  const kit = () => createTestKit({ today: "2026-11-30", hour: 10 });
  const lines = (t: T) =>
    Object.entries(t.dump())
      .filter(([k]) => k.startsWith("lines/"))
      .map(([k, v]) => ({ key: k.slice(6), data: v as unknown as { bill: string | null; kind: string | null; quiet: boolean; text: string } }));
  const pdf = (id: string, read: Partial<MailRead>) => ({ id, type: "application/pdf" as const, size: 9, read: { state: "read", kind: "bill", ...read } as MailRead });

  it("asks first: no lines kept without the person's yes, which an app can't give itself, nor after a no", async () => {
    const t = kit();
    await expect(t.act(plugin, "addStatement", { rows: [{ date: "2026-11-02", text: "X", amount: 5, dir: "debit" }] })).rejects.toThrow(/ask first/);
    // What a page says about a yes is nothing: only Zelfred's record counts.
    await expect(t.act(plugin, "addStatement", { consent: "I agree", rows: [{ date: "2026-11-02", text: "X", amount: 5, dir: "debit" }] })).rejects.toThrow(/ask first/);
    await t.consent(plugin, "page", "no");
    await expect(t.act(plugin, "addStatement", { rows: [{ date: "2026-11-02", text: "X", amount: 5, dir: "debit" }] })).rejects.toThrow(/ask first/);
    await t.consent(plugin, "page", "yes");
    await t.act(plugin, "addStatement", { name: "Acct 123456789012", rows: [{ date: "2026-11-02", text: "X", amount: 5, dir: "debit" }] });
    const dump = t.dump();
    expect(Object.entries(dump).find(([k]) => k.startsWith("statements/"))![1]).toMatchObject({ name: "Acct ••••" });
  });

  it("an autopay to a seller with a bill is matched, and a removed bill's line is untied", async () => {
    const t = kit();
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: { address: "a@netflix.com", domain: "netflix.com", kind: "company" }, files: [pdf("f1", { amount: 649, date: "2026-11-05" })] }));
    await t.consent(plugin, "page", "yes");
    await t.act(plugin, "addStatement", { rows: [{ date: "2026-11-05", text: "UPI AUTOPAY NETFLIX", amount: 649, dir: "debit" }] });
    expect(lines(t)[0].data.bill).toBeTruthy();
    await t.act(plugin, "remove", { id: bills(t)[0].id });
    expect(lines(t)[0].data.bill).toBeNull();
  });

  it("never needed for a payee takes whole words only", async () => {
    const t = kit();
    await t.consent(plugin, "page", "yes");
    await t.act(plugin, "addStatement", { rows: [
      { date: "2026-11-02", text: "UPI RAVI KUMAR", amount: 500, dir: "debit" },
      { date: "2026-11-03", text: "UPI RAVINDRA", amount: 700, dir: "debit" },
    ] });
    await t.act(plugin, "quietPayee", { word: "ravi" });
    expect(lines(t).filter((l) => l.data.quiet)).toHaveLength(1);
  });
});

describe("invoice-holder: 1.17.0, bulk no bill", () => {
  it("marks the picked lines, skips tied ones, deletes their text", async () => {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    await t.consent(plugin, "page", "yes");
    await t.act(plugin, "addStatement", { rows: [
      { date: "2026-11-02", text: "UPI CHAI", amount: 20, dir: "debit" },
      { date: "2026-11-03", text: "UPI SNACK", amount: 40, dir: "debit" },
    ] });
    const ids = Object.keys(t.dump()).filter((k) => k.startsWith("lines/")).map((k) => k.slice(6));
    const r = (await t.act(plugin, "quietLines", { ids: [...ids, "nope"] })) as { n: number };
    expect(r.n).toBe(2);
    expect(Object.entries(t.dump()).filter(([k]) => k.startsWith("lines/")).every(([, v]) => (v as { quiet: boolean; text: string }).quiet && (v as { text: string }).text === "")).toBe(true);
  });
});

describe("invoice-holder: 1.18.0, a statement sent in WhatsApp", () => {
  const kit = () => createTestKit({ today: "2026-11-30", hour: 10 });
  const row = (date: string, text: string, amount: number) => ({ date, text, amount, dir: "debit" as const, key: (date + text).padEnd(64, "0").replace(/[^0-9a-f]/g, "0").slice(0, 64) });

  it("the first statement is read and held, one question asked, kept on the yes with its words, never sent again", async () => {
    const t = kit();
    await t.message(plugin, "", null, null, undefined, undefined, { statement: { ask: true, name: "HDFC ••••", rows: [row("2026-11-02", "UPI SHOP", 120), row("2026-11-03", "UPI CAFE", 80)], deleting: true } });
    expect(t.asked.at(-1)!.intro).toMatch(/read 2 payments from this statement, and I'm deleting it from this chat/);
    expect(t.asked.at(-1)!.options).toEqual(["Yes, keep them", "No"]);
    expect(Object.keys(t.dump()).some((k) => k.startsWith("lines/"))).toBe(false);
    // A second one before the answer is held too, with no second question.
    const asks = t.asked.length;
    await t.message(plugin, "", null, null, undefined, undefined, { statement: { ask: true, name: null, rows: [row("2026-11-04", "UPI BOOKS", 300)], deleting: true } });
    expect(t.asked.length).toBe(asks);
    expect(t.sent.at(-1)!.text).toMatch(/covers every statement waiting/);
    await t.answer(plugin, t.asked.at(-1)!.ref, 0);
    expect(Object.keys(t.dump()).filter((k) => k.startsWith("lines/"))).toHaveLength(3);
    expect(Object.keys(t.dump()).some((k) => k.startsWith("held/"))).toBe(false);
    expect(t.sent.at(-1)!.text).toMatch(/Kept 3 payments; 3 have no bill yet\./);
    expect(t.sent.at(-1)!.text).not.toMatch(/again/);
  });

  it("a no drops what was held; unanswered, it goes after 7 days", async () => {
    const t = kit();
    await t.message(plugin, "", null, null, undefined, undefined, { statement: { ask: true, name: null, rows: [row("2026-11-02", "UPI SHOP", 120)], deleting: true } });
    await t.answer(plugin, t.asked.at(-1)!.ref, 1);
    expect(Object.keys(t.dump()).some((k) => k.startsWith("held/") || k.startsWith("lines/"))).toBe(false);
    expect(t.sent.at(-1)!.text).toMatch(/dropped those payments/);

    const u = kit();
    await u.message(plugin, "", null, null, undefined, undefined, { statement: { ask: true, name: null, rows: [row("2026-11-02", "UPI SHOP", 120)], deleting: true } });
    await u.schedule(plugin, "statements");
    await u.schedule(plugin, "held");
    expect(Object.keys(u.dump()).some((k) => k.startsWith("held/"))).toBe(true);
    const sent = u.sent.length;
    // The 6th day: one last-chance line, not repeated.
    u.setToday("2026-12-06");
    await u.schedule(plugin, "held");
    await u.schedule(plugin, "held");
    expect(u.sent.length).toBe(sent + 1);
    expect(u.sent.at(-1)!.text).toMatch(/Last chance.*after tomorrow/);
    // The 7th day is still theirs.
    u.setToday("2026-12-07");
    await u.schedule(plugin, "statements");
    expect(Object.keys(u.dump()).some((k) => k.startsWith("held/"))).toBe(true);
    u.setToday("2026-12-08");
    await u.schedule(plugin, "statements");
    expect(Object.keys(u.dump()).some((k) => k.startsWith("held/"))).toBe(false);
    expect(u.asked.at(-1)!.open).toBe(false);
  });

  it("holds at most 5 statements for one answer", async () => {
    const t = kit();
    for (let i = 0; i < 6; i++) await t.message(plugin, "", null, null, undefined, undefined, { statement: { ask: true, name: null, rows: [row(`2026-11-0${i + 1}`, "UPI SHOP", 120 + i)], deleting: true } });
    expect(t.asked).toHaveLength(1);
    expect(new Set(Object.values(t.dump()).filter((v) => (v as { batch?: string })?.batch).map((v) => (v as { batch: string }).batch)).size).toBe(5);
    expect(t.sent.at(-1)!.text).toMatch(/already holding 5 statements.*left it in this chat/);
    // Only the one not kept stays in the chat.
    expect(t.left.count).toBe(1);
  });

  it("a file with no payments asks nothing", async () => {
    const t = kit();
    await t.message(plugin, "", null, null, undefined, undefined, { statement: { ask: true, name: null, rows: [], deleting: true } });
    expect(t.asked).toHaveLength(0);
    expect(t.sent.at(-1)!.text).toMatch(/couldn't find any payments.*left it in this chat/);
    expect(t.left.count).toBe(1);
  });

  it("keeps the payments, says how many and that the file is being deleted; one with none stays in the chat", async () => {
    const t = kit();
    await t.message(plugin, "", null, null, undefined, undefined, { statement: { ask: false, name: "HDFC ••••", rows: [row("2026-11-02", "UPI SHOP", 120), row("2026-11-03", "UPI CAFE", 80)], deleting: true } });
    expect(Object.keys(t.dump()).filter((k) => k.startsWith("lines/"))).toHaveLength(2);
    expect(t.sent.at(-1)!.text).toMatch(/Kept 2 payments; 2 have no bill yet\. I'm deleting the file from this chat\./);
    await t.message(plugin, "", null, null, undefined, undefined, { statement: { ask: false, name: null, rows: [], deleting: false } });
    expect(t.sent.at(-1)!.text).toMatch(/couldn't find any payments.*left it in this chat/);
    expect(t.left.count).toBe(1);
  });
});

describe("invoice-holder: 1.18.0, whose yes", () => {
  it("another member's vote changes nothing; a no is remembered", async () => {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    await t.message(plugin, "", null, null, undefined, undefined, { statement: { ask: true, name: null, rows: [{ date: "2026-11-02", text: "UPI SHOP", amount: 120, dir: "debit", key: "a".repeat(64) }], deleting: true } });
    const ref = t.asked.at(-1)!.ref;
    // Another member's vote never reaches an app without "members" (convex/asks.ts, ownerFor): the kit refuses it too.
    await expect(t.answer(plugin, ref, 0, { id: "friend", owner: false })).rejects.toThrow(/members/);
    expect(await t.kit.consents.get("whatsapp")).toBeNull();
    await t.answer(plugin, ref, 1);
    await t.message(plugin, "", null, null, undefined, undefined, { statement: { ask: true, name: null, rows: [], deleting: false } });
    expect(t.sent.at(-1)!.text).toMatch(/asked me not to read/);
  });
});

describe("invoice-holder: 1.18.2, a statement's money", () => {
  it("is rupees unless it says otherwise, whatever the person's own currency", async () => {
    const { fit } = await import("../statements");
    const line = { v: 1, statement: "s", date: "2026-11-05", text: "UPI-AIRTEL", amount: 1180, dir: "debit", currency: null, fx: null, key: null, kind: null, bill: null, how: null, quiet: false } as const;
    const bill = { id: "b", amount: 1180, currency: "INR", date: "2026-11-04", due: null, names: ["airtel.in"], aside: false };
    expect(fit({ ...line }, bill, "USD")).toMatchObject({ exact: true, named: true });
    expect(fit({ ...line }, { ...bill, currency: "USD", amount: 13 }, "USD")).toMatchObject({ converted: true });
  });
});

describe("invoice-holder: 1.19.0, skips learnt switched off", () => {
  it("No bill needed remembers nothing while LEARN_SKIPS is off", async () => {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    await t.consent(plugin, "page", "yes");
    await t.act(plugin, "addStatement", { rows: [{ date: "2026-11-01", text: "UPI-RAVIKUMAR", amount: 500, dir: "debit" }, { date: "2026-11-02", text: "UPI-RAVIKUMAR", amount: 700, dir: "debit" }] });
    const id = Object.keys(t.dump()).find((k) => k.startsWith("lines/"))!.slice(6);
    await t.act(plugin, "quietLine", { line: id });
    await t.act(plugin, "quietPayee", { word: "ravikumar" });
    expect(Object.keys(t.dump()).some((k) => k.startsWith("skips/"))).toBe(false);
  });
});

describe.skipIf(!LEARN_SKIPS)("invoice-holder: 1.19.0, skips learnt", () => {
  const kit = () => createTestKit({ today: "2026-11-30", hour: 10 });
  const lines = (t: ReturnType<typeof kit>) =>
    Object.entries(t.dump())
      .filter(([k]) => k.startsWith("lines/"))
      .map(([k, v]) => ({ id: k.slice(6), ...(v as { text: string; quiet: boolean; skip?: { why: string; word: string | null } | null; date: string }) }));
  const add = (t: ReturnType<typeof kit>, rows: { date: string; text: string; amount: number }[]) =>
    t.consent(plugin, "page", "yes").then(() => t.act(plugin, "addStatement", { rows: rows.map((r) => ({ ...r, dir: "debit" })) }));

  it("salaries paid skip on their own, kept to read, and can be opened again for good", async () => {
    const t = kit();
    await add(t, [
      { date: "2026-11-01", text: "NEFT DR-SALARY NOV-ASHA", amount: 25000 },
      { date: "2026-11-02", text: "UPI-AIRTEL", amount: 499 },
    ]);
    const sal = lines(t).find((l) => l.text.includes("SALARY"))!;
    expect(sal).toMatchObject({ quiet: true, skip: { why: "salary", word: null } });
    expect(lines(t).find((l) => l.text.includes("AIRTEL"))!.quiet).toBe(false);
    await t.act(plugin, "quietLine", { line: sal.id, quiet: false });
    await add(t, [{ date: "2026-11-03", text: "UPI-SWIGGY", amount: 300 }]);
    expect(lines(t).find((l) => l.id === sal.id)).toMatchObject({ quiet: false, skip: null });
  });

  it("No bill needed teaches the payee: their next payments skip, and Stop skipping undoes it", async () => {
    const t = kit();
    await add(t, [
      { date: "2026-11-01", text: "UPI-RAVIKUMAR-OKAXIS", amount: 500 },
      { date: "2026-11-02", text: "UPI-RAVIKUMAR-OKAXIS", amount: 700 },
      { date: "2026-11-02", text: "UPI-RAVINDRA-OKAXIS", amount: 900 },
    ]);
    const first = lines(t).find((l) => l.date === "2026-11-01")!;
    await t.act(plugin, "quietLine", { line: first.id });
    expect(t.dump()["skips/ravikumar"]).toBeTruthy();
    // The other open one from the same payee skips too, its description kept; a different payee doesn't.
    expect(lines(t).find((l) => l.text.includes("RAVIKUMAR") && l.date === "2026-11-02")).toMatchObject({ quiet: true, skip: { why: "payee", word: "ravikumar" } });
    expect(lines(t).find((l) => l.text.includes("RAVINDRA"))!.quiet).toBe(false);
    await add(t, [{ date: "2026-11-20", text: "UPI-RAVIKUMAR-OKAXIS", amount: 300 }]);
    expect(lines(t).find((l) => l.date === "2026-11-20")!.skip?.why).toBe("payee");
    expect(((await t.load(plugin)) as { skips: { word: string }[] }).skips.map((x) => x.word)).toEqual(["ravikumar"]);
    await t.act(plugin, "forgetSkip", { word: "ravikumar" });
    expect(t.dump()["skips/ravikumar"]).toBeUndefined();
    expect(lines(t).filter((l) => l.skip?.why === "payee")).toHaveLength(0);
  });

  it("a bulk pick by amount teaches nothing; picked as recipients like one payee, it does", async () => {
    const t = kit();
    await add(t, [
      { date: "2026-11-01", text: "UPI-CHAIWALA", amount: 20 },
      { date: "2026-11-02", text: "UPI-MEERA", amount: 50 },
    ]);
    const ids = lines(t).map((l) => l.id);
    await t.act(plugin, "quietLines", { ids: [ids[0]] });
    expect(Object.keys(t.dump()).some((k) => k.startsWith("skips/"))).toBe(false);
    await t.act(plugin, "quietLines", { ids: [ids[1]], word: "meera" });
    expect(t.dump()["skips/meera"]).toBeTruthy();
  });
});

describe("invoice-holder: 1.19.0, payouts", () => {
  it("Mark as payout names the person and their role; their payments, now and later, are payouts", async () => {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    const add = (rows: { date: string; text: string; amount: number }[]) => t.consent(plugin, "page", "yes").then(() => t.act(plugin, "addStatement", { rows: rows.map((r) => ({ ...r, dir: "debit" })) }));
    await add([
      { date: "2026-11-01", text: "NEFT DR-HDFC0001-PRIYA SALARY", amount: 40000 },
      { date: "2026-11-05", text: "IMPS-PRIYA-DESIGN", amount: 5000 },
      { date: "2026-11-06", text: "UPI-AIRTEL", amount: 499 },
    ]);
    const ls = () => Object.entries(t.dump()).filter(([k]) => k.startsWith("lines/")).map(([k, v]) => ({ id: k.slice(6), ...(v as { text: string; quiet: boolean; skip?: { why: string; name?: string; role?: string } | null }) }));
    const imps = ls().find((l) => l.text.startsWith("IMPS"))!;
    await t.act(plugin, "markPayout", { line: imps.id, name: "Priya Nair", role: "consultant" });
    const priya = ls().filter((l) => l.text.includes("PRIYA"));
    expect(priya).toHaveLength(2);
    expect(priya.every((l) => l.skip?.why === "payout" && l.skip.name === "Priya Nair" && l.skip.role === "consultant" && l.text)).toBe(true);
    expect(ls().find((l) => l.text.includes("AIRTEL"))!.quiet).toBe(false);
    // Naming a salary line goes by the person, not the word "salary".
    await add([{ date: "2026-11-07", text: "NEFT DR-SALARY NOV-ASHA", amount: 30000 }]);
    await t.act(plugin, "markPayout", { line: ls().find((l) => l.text.includes("ASHA"))!.id, name: "Asha", role: "employee" });
    expect(t.dump()["skips/asha"]).toBeTruthy();
    await add([{ date: "2026-12-01", text: "IMPS-PRIYA-DEC", amount: 5000 }]);
    expect(ls().find((l) => l.text === "IMPS-PRIYA-DEC")!.skip).toMatchObject({ why: "payout", name: "Priya Nair" });
    expect(((await t.load(plugin)) as { skips: { word: string; as: string; name: string; role: string }[] }).skips).toEqual([
      { word: "asha", as: "payout", name: "Asha", role: "employee" },
      { word: "priya", as: "payout", name: "Priya Nair", role: "consultant" },
    ]);
  });
});

describe("invoice-holder: 1.19.1, payouts picked together", () => {
  it("one name and role for many picked, every spelling remembered", async () => {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    await t.consent(plugin, "page", "yes");
    await t.act(plugin, "addStatement", { rows: [
      { date: "2026-11-01", text: "UPI-RAVIKUMAR-OKAXIS", amount: 500, dir: "debit" },
      { date: "2026-11-02", text: "IMPS-RAVI KUMAR S", amount: 700, dir: "debit" },
      { date: "2026-11-03", text: "UPI-AIRTEL", amount: 499, dir: "debit" },
    ] });
    const ls = () => Object.entries(t.dump()).filter(([k]) => k.startsWith("lines/")).map(([k, v]) => ({ id: k.slice(6), ...(v as { text: string; skip?: { why: string; name?: string } | null }) }));
    const picked = ls().filter((l) => !l.text.includes("AIRTEL")).map((l) => l.id);
    await t.act(plugin, "markPayout", { lines: picked, name: "Ravi Kumar", role: "employee" });
    expect(ls().filter((l) => l.skip?.why === "payout" && l.skip.name === "Ravi Kumar")).toHaveLength(2);
    expect(t.dump()["skips/ravikumar"]).toBeTruthy();
    expect(t.dump()["skips/ravi"]).toBeTruthy();
    expect(ls().find((l) => l.text.includes("AIRTEL"))!.skip ?? null).toBeNull();
  });
});

describe("invoice-holder: 1.19.3, reimbursements", () => {
  it("a reimbursement to a payout's payee stays open for its bill, whatever the spelling", async () => {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    await t.consent(plugin, "page", "yes");
    await t.act(plugin, "addStatement", { rows: [
      { date: "2026-11-01", text: "IMPS-PRIYA-NOV", amount: 40000, dir: "debit" },
      { date: "2026-11-05", text: "IMPS-PRIYA-REIMBURESMENT", amount: 1800, dir: "debit" },
      { date: "2026-11-06", text: "NEFT SALARY PRIYA REIMB TRAVEL", amount: 900, dir: "debit" },
    ] });
    const ls = () => Object.entries(t.dump()).filter(([k]) => k.startsWith("lines/")).map(([k, v]) => ({ id: k.slice(6), ...(v as { text: string; quiet: boolean; skip?: { why: string } | null }) }));
    // Picked all together: the reimbursements stay out.
    await t.act(plugin, "markPayout", { lines: ls().map((l) => l.id), name: "Priya", role: "employee" });
    expect(ls().find((l) => l.text === "IMPS-PRIYA-NOV")!.skip?.why).toBe("payout");
    for (const l of ls().filter((l) => /REIMB/.test(l.text))) expect(l).toMatchObject({ quiet: false });
    await t.consent(plugin, "page", "yes");
    await t.act(plugin, "addStatement", { rows: [{ date: "2026-12-02", text: "UPI-PRIYA-EXPENSE CLAIM", amount: 250, dir: "debit" }] });
    expect(ls().find((l) => l.text.includes("CLAIM"))!.quiet).toBe(false);
  });
});

describe("invoice-holder: 1.20.0, faults found by z-research-bot", () => {
  const key = (n: number) => n.toString(16).padStart(64, "0");
  const pay = (n: number, date: string, text: string, amount: number) => ({ date, text, amount, dir: "debit" as const, key: key(n) });
  type L = { bill: string | null; how: string | null; not?: string[] };
  const linesOf = (t: ReturnType<typeof createTestKit>) => Object.entries(t.dump()).filter(([k]) => k.startsWith("lines/")).map(([k, v]) => ({ id: k.slice(6), ...(v as unknown as L) }));

  async function matched() {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    await t.message(plugin, "1179.82 airtel", null, null, undefined, undefined, { photos: [photo("p1")] });
    const bill = Object.keys(t.dump()).find((k) => k.startsWith("bills/"))!.slice(6);
    await t.consent(plugin, "page", "yes");
    await t.act(plugin, "addStatement", { name: "HDFC", rows: [pay(1, "2026-11-30", "UPI AIRTEL", 1179.82)] });
    return { t, bill };
  }

  it("a match undone is not made again by the next statement, nor suggested; by hand it can be", async () => {
    const { t, bill } = await matched();
    const line = linesOf(t)[0];
    expect(line).toMatchObject({ bill, how: "auto" });
    await t.act(plugin, "tieLine", { line: line.id, bill: null });
    await t.act(plugin, "addStatement", { name: "HDFC", rows: [pay(2, "2026-11-29", "UPI CAFE", 80)] });
    expect(linesOf(t).find((l) => l.id === line.id)).toMatchObject({ bill: null, not: [bill] });
    const page = (await t.load(plugin)) as unknown as { lines: { id: string; maybe: { id: string }[] }[] };
    expect(page.lines.find((l) => l.id === line.id)!.maybe).toEqual([]);
    await t.act(plugin, "tieLine", { line: line.id, bill });
    expect(linesOf(t).find((l) => l.id === line.id)).toMatchObject({ bill, how: "person", not: [] });
  });

  it("holds no more payments than one yes can keep, and leaves the file it didn't keep in the chat", async () => {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    const many = (from: number) => Array.from({ length: 5000 }, (_, i) => pay(from + i, "2026-11-02", "UPI SHOP", 100 + i));
    for (const from of [0, 5000, 10_000]) await t.message(plugin, "", null, null, undefined, undefined, { statement: { ask: true, name: null, rows: many(from), deleting: true } });
    expect(t.left.count).toBe(1);
    expect(t.sent.at(-1)!.text).toMatch(/already holding 2 statements/);
  });

  const many = (from: number, n: number) => Array.from({ length: n }, (_, i) => pay(from + i, "2026-11-02", "UPI SHOP", 100 + from + i));

  it("a large statement is added in parts; WhatsApp hears the counts once, when it is done", async () => {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    await t.message(plugin, "", null, null, undefined, undefined, { statement: { ask: false, name: null, rows: many(0, 2500), deleting: true } });
    expect(linesOf(t)).toHaveLength(1000);
    expect(t.sent).toHaveLength(0);
    // The same file sent again while the first is still being added: nothing twice.
    await t.message(plugin, "", null, null, undefined, undefined, { statement: { ask: false, name: null, rows: many(0, 2500), deleting: true } });
    expect(t.sent.at(-1)!.text).toMatch(/had every payment/);
    await t.soon(plugin);
    expect(linesOf(t)).toHaveLength(2500);
    expect(Object.keys(t.dump()).some((k) => k.startsWith("rest/"))).toBe(false);
    expect(t.sent.filter((m) => /Kept 2500 payments; 2500 have no bill yet/.test(m.text))).toHaveLength(1);
  });

  it("a large statement removed half way leaves nothing, and is off the page at once", async () => {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    await t.consent(plugin, "page", "yes");
    const { id } = (await t.act(plugin, "addStatement", { name: "HDFC", rows: many(0, 3000) })) as { id: string };
    await t.act(plugin, "removeStatement", { id });
    expect(((await t.load(plugin)) as unknown as { statements: unknown[] }).statements).toEqual([]);
    await t.soon(plugin);
    expect(Object.keys(t.dump()).filter((k) => /^(lines|rest|statements)\//.test(k))).toEqual([]);
  });

  it("No bill needed for thousands picked together reaches them all", async () => {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    await t.consent(plugin, "page", "yes");
    await t.act(plugin, "addStatement", { name: "HDFC", rows: many(0, 2500) });
    await t.soon(plugin);
    const r = (await t.act(plugin, "quietLines", { ids: linesOf(t).map((l) => l.id) })) as { n: number };
    await t.soon(plugin);
    expect(r.n).toBe(2500);
    expect(Object.entries(t.dump()).filter(([k, v]) => k.startsWith("lines/") && !(v as { quiet: boolean }).quiet)).toEqual([]);
  });

  it("a statement PDF sent in WhatsApp, or read again, gives jev nothing; a bill's seller still goes", async () => {
    for (const [statement, sorts] of [[true, 0], [undefined, 1]] as const) {
      const t = createTestKit({ today: "2026-11-30", hour: 10 });
      await t.act(plugin, "addBook", { name: "NVerse" });
      await t.act(plugin, "addBook", { name: "Home" });
      await t.message(plugin, "", null, null, undefined, undefined, { files: [{ id: "f1", type: "application/pdf", size: 10, name: "x.pdf" }] });
      await plugin.onFileRead!({ fileId: "f1", ref: null, read: { state: "read", amount: 900, seller: "Example Bank", ...(statement ? { statement } : {}) } }, t.kit);
      expect(t.sorts).toHaveLength(sorts);
    }
  });

  it("200 sure matches from a payout's payee: every one tied, none skipped before its turn, and the line said once", async () => {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    for (let i = 0; i < 200; i++) await t.message(plugin, `${1001 + i}.37 airtel`, null, null, undefined, undefined, { photos: [photo(`p${i}`)] });
    await t.kit.store.put("skips", "airtel", { word: "airtel", at: 1, as: "payout", name: "Airtel", role: null });
    const said = t.sent.length;
    await t.message(plugin, "", null, null, undefined, undefined, { statement: { ask: false, name: null, rows: Array.from({ length: 200 }, (_, i) => pay(i, "2026-11-30", "UPI AIRTEL", 1001 + i + 0.37)), deleting: true } });
    await t.soon(plugin);
    expect(linesOf(t).filter((l) => l.bill)).toHaveLength(200);
    expect(t.sent.slice(said).map((m) => m.text)).toEqual([expect.stringMatching(/Kept 200 payments, each with its bill/)]);
  });

  it("nothing is matched while a statement is half added: an amount that comes twice is never taken as unique", async () => {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    await t.consent(plugin, "page", "yes");
    await t.act(plugin, "addStatement", { name: "H", rows: [pay(90_001, "2026-11-30", "UPI SHOP", 1179.82), ...Array.from({ length: 1500 }, (_, i) => pay(i, "2026-11-02", "UPI X", 20_000 + i)), pay(90_002, "2026-11-29", "UPI OTHER", 1179.82)] });
    await t.message(plugin, "1179.82 airtel", null, null, undefined, undefined, { photos: [photo("p1")] });
    await t.act(plugin, "addStatement", { name: "Small", rows: [pay(90_003, "2026-11-01", "UPI CAFE", 80)] });
    expect(linesOf(t).filter((l) => l.bill)).toHaveLength(0);
    await t.soon(plugin);
    expect(linesOf(t)).toHaveLength(1503);
    expect(linesOf(t).filter((l) => l.bill)).toHaveLength(0);
    expect(Object.keys(t.dump()).filter((k) => /^(rest|promised)\//.test(k))).toEqual([]);
  });

  it("a large statement that stopped half way is finished by the daily schedule, and its line still comes, once", async () => {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    await t.message(plugin, "", null, null, undefined, undefined, { statement: { ask: false, name: null, rows: many(0, 2500), deleting: true } });
    t.soons.length = 0;
    await t.schedule(plugin, "statements");
    await t.schedule(plugin, "statements");
    await t.soon(plugin);
    expect(linesOf(t)).toHaveLength(2500);
    expect(t.sent.filter((m) => /Kept 2500 payments/.test(m.text))).toHaveLength(1);
  });
});

describe("invoice-holder: statements switched off and on, on the page", () => {
  const pay = (n: number) => ({ date: "2026-11-02", text: `UPI SHOP${n}`, amount: 100 + n, dir: "debit" as const, key: n.toString(16).padStart(64, "0") });
  const send = (t: ReturnType<typeof createTestKit>, from: number, n: number, ask: boolean) => t.message(plugin, "", null, null, undefined, undefined, { statement: { ask, name: null, rows: Array.from({ length: n }, (_, i) => pay(from + i)), deleting: true } });
  const counts = async (t: ReturnType<typeof createTestKit>) => ((await t.load(plugin)) as unknown as { statementCounts: unknown }).statementCounts;

  it("off while payments wait for the answer: they are dropped, the poll closed, and WhatsApp hears nothing", async () => {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    await send(t, 0, 3, true);
    expect(await counts(t)).toEqual({ page: 0, whatsapp: 0, held: 3 });
    const said = t.sent.length;
    await t.consent(plugin, "whatsapp", "no");
    expect(await counts(t)).toEqual({ page: 0, whatsapp: 0, held: 0 });
    expect(t.asked.at(-1)!.open).toBe(false);
    expect(t.sent).toHaveLength(said);
  });

  it("on while payments wait: they are kept, the poll closed, and WhatsApp hears nothing, however many", async () => {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    await send(t, 0, 1500, true);
    const said = t.sent.length;
    await t.consent(plugin, "whatsapp", "yes");
    await t.soon(plugin);
    expect(await counts(t)).toEqual({ page: 0, whatsapp: 1500, held: 0 });
    expect(t.asked.at(-1)!.open).toBe(false);
    expect(t.sent).toHaveLength(said);
  });

  it("off keeps what is kept, or removes what came that way alone", async () => {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    await t.consent(plugin, "page", "yes");
    await t.act(plugin, "addStatement", { name: "P", rows: [pay(9000), pay(9001)] });
    await t.consent(plugin, "whatsapp", "yes");
    await send(t, 0, 1200, false);
    await t.soon(plugin);
    await send(t, 5000, 2, false);
    await t.consent(plugin, "whatsapp", "no", { kept: "keep" });
    expect(await counts(t)).toEqual({ page: 2, whatsapp: 1202, held: 0 });
    await t.consent(plugin, "whatsapp", "no", { kept: "remove" });
    expect(await counts(t)).toEqual({ page: 2, whatsapp: 0, held: 0 });
    await t.soon(plugin);
    expect(Object.keys(t.dump()).filter((k) => k.startsWith("lines/"))).toHaveLength(2);
    expect(Object.keys(t.dump()).filter((k) => k.startsWith("statements/"))).toHaveLength(1);
  });

  it("a page load reads each payment once", async () => {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    await t.consent(plugin, "page", "yes");
    await t.act(plugin, "addStatement", { name: "H", rows: Array.from({ length: 300 }, (_, i) => pay(i)) });
    const list = t.kit.store.list;
    let read = 0;
    t.kit.store.list = (async (c: string, o?: object) => {
      const got = await list(c, o);
      if (c === "lines") read += got.length;
      return got;
    }) as typeof list;
    expect(await counts(t)).toEqual({ page: 300, whatsapp: 0, held: 0 });
    expect(read).toBe(300);
  });
});

describe("invoice-holder: files I can't read", () => {
  it("says why, keeps nothing and asks nothing; another kind of file is mentioned once a day", async () => {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    const send = (problem: "other" | "locked" | "too-big" | "missing" | "pdf-missing" | "pdf-too-big") => t.message(plugin, "", null, null, undefined, undefined, { statement: { ask: true, name: null, rows: [], deleting: false, problem } });
    for (const [problem, said] of [["pdf-missing", /PDF didn't reach me/], ["pdf-too-big", /PDF is too big/], ["locked", /locked with a password/], ["too-big", /too big/], ["missing", /didn't reach me/], ["other", /can't read that kind of file/]] as const) {
      await send(problem);
      expect(t.sent.at(-1)!.text).toMatch(said);
    }
    const n = t.sent.length;
    await send("other");
    expect(t.sent).toHaveLength(n);
    t.setToday("2026-12-01");
    await send("other");
    expect(t.sent).toHaveLength(n + 1);
    // Words sent with it are an ordinary message: "folders" lists them.
    await t.message(plugin, "folders", null, null, undefined, undefined, { statement: { ask: true, name: null, rows: [], deleting: false, problem: "other" } });
    expect(t.sent.at(-1)!.text).toMatch(/folders/i);
    expect(t.asked).toHaveLength(0);
    expect(Object.keys(t.dump()).filter((k) => !k.startsWith("state/"))).toEqual([]);
  });
});

describe("invoice-holder: how well payments are matched", () => {
  const pdf = (id: string, read: Partial<MailRead>) => ({ id, type: "application/pdf" as const, size: 9000, read: { state: "read" as const, ...read } });
  const pay = (n: number, text: string, amount: number, date = "2026-11-30") => ({ date, text, amount, dir: "debit" as const, key: n.toString(16).padStart(64, "0") });
  type T = ReturnType<typeof createTestKit>;
  type Page = { lines: { id: string; bill: string | null; amount: number; maybe: { id: string }[] }[]; check: { ids: string[]; right: number; wrong: number; run: number } };
  const page = async (t: T) => (await t.load(plugin)) as unknown as Page;
  const bill = (t: T, n: number, words: string) => t.message(plugin, words, null, null, undefined, undefined, { photos: [photo(`p${n}`)] });
  const add = (t: T, rows: ReturnType<typeof pay>[]) => t.act(plugin, "addStatement", { name: "H", rows });
  async function start() {
    const t = createTestKit({ today: "2026-11-30", hour: 10 });
    await t.consent(plugin, "page", "yes");
    return t;
  }

  it("a name counts only from the start of a word", async () => {
    const t = await start();
    await t.mail(plugin, mail({ id: "m1", at: t.kit.now, from: { address: "a@mart.com", domain: "mart.com", kind: "company" }, files: [pdf("f1", { amount: 500, date: "2026-11-30" })] }));
    await add(t, [pay(1, "UPI SMARTWORKS", 500)]);
    expect((await page(t)).lines[0].bill).toBeNull();
    await add(t, [pay(2, "UPI MARTKORAMANGALA", 500)]);
    expect((await page(t)).lines.filter((l) => l.bill)).toHaveLength(1);
    expect(t.counted).toEqual({ "tie-by-name": 1 });
  });

  it("a Maker's right and wrong are counted; a wrong one is undone for good and starts the run again", async () => {
    const t = await start();
    for (const [n, a] of [[1, 1179.82], [2, 943.37], [3, 611.19]] as const) await bill(t, n, `${a} shop`);
    await add(t, [pay(1, "X", 1179.82), pay(2, "Y", 943.37), pay(3, "Z", 611.19)]);
    const first = (await page(t)).check;
    expect(first).toMatchObject({ right: 0, wrong: 0, run: 0 });
    expect(first.ids).toHaveLength(3);
    await t.act(plugin, "checkTie", { line: first.ids[0], right: true });
    // A second press says nothing new.
    await t.act(plugin, "checkTie", { line: first.ids[0], right: true });
    expect((await page(t)).check).toMatchObject({ right: 1, wrong: 0, run: 1 });
    await t.act(plugin, "checkTie", { line: first.ids[1], right: false });
    await add(t, [pay(4, "W", 12.34)]);
    const p = await page(t);
    expect(p.check).toMatchObject({ right: 1, wrong: 1, run: 0, ids: [first.ids[2]] });
    expect(p.lines.find((l) => l.id === first.ids[1])!.bill).toBeNull();
    expect(t.counted).toEqual({ "tie-by-amount": 3, "check-right": 1, "check-wrong": 1 });
  });

  it("counts what was offered and taken, what wasn't, and ties undone or moved; removing a statement is no undo", async () => {
    const t = await start();
    await bill(t, 1, "500 one");
    await bill(t, 2, "777.31 two");
    const { id } = (await add(t, [pay(1, "SHOP", 500), pay(2, "OTHER", 777.31), pay(3, "FAR", 90)])) as { id: string };
    const p = await page(t);
    const [round, auto, far] = [500, 777.31, 90].map((a) => p.lines.find((l) => l.amount === a)!);
    const one = round.maybe[0].id;
    await t.act(plugin, "tieLine", { line: round.id, bill: one });
    expect(t.counted).toMatchObject({ "offer-1-taken": 1 });
    await t.act(plugin, "tieLine", { line: far.id, bill: one });
    expect(t.counted).toMatchObject({ "tied-by-hand": 1 });
    const two = auto.bill!;
    await t.act(plugin, "tieLine", { line: auto.id, bill: one });
    expect(t.counted).toMatchObject({ "tie-moved": 1 });
    expect(two).not.toBe(one);
    await t.act(plugin, "removeStatement", { id });
    await t.soon(plugin);
    expect(t.counted["tie-undone"]).toBeUndefined();
  });

  it("a match undone in the list, or whose bill went to another payment, is a wrong one, even if marked right before", async () => {
    const t = await start();
    for (const [n, a] of [[1, 1179.82], [2, 943.37], [3, 611.19]] as const) await bill(t, n, `${a} shop`);
    await add(t, [pay(1, "X", 1179.82), pay(2, "Y", 943.37), pay(3, "Z", 611.19), pay(4, "W", 12.34)]);
    const p = await page(t);
    const line = (a: number) => p.lines.find((l) => l.amount === a)!;
    for (const a of [1179.82, 943.37]) await t.act(plugin, "checkTie", { line: line(a).id, right: true });
    expect((await page(t)).check).toMatchObject({ right: 2, wrong: 0, run: 2 });
    await t.act(plugin, "tieLine", { line: line(1179.82).id, bill: null });
    expect((await page(t)).check).toMatchObject({ right: 1, wrong: 1, run: 0 });
    await t.act(plugin, "tieLine", { line: line(12.34).id, bill: line(943.37).bill });
    expect((await page(t)).check).toMatchObject({ right: 0, wrong: 2, run: 0 });
    // "No bill needed" says nothing about the match.
    await t.act(plugin, "quietLine", { line: line(611.19).id });
    expect((await page(t)).check).toMatchObject({ right: 0, wrong: 2, run: 0 });
  });

  it("a payment matched again after its bill was removed is asked about again", async () => {
    const t = await start();
    await bill(t, 1, "1179.82 shop");
    await add(t, [pay(1, "X", 1179.82)]);
    const was = (await page(t)).lines[0];
    await t.act(plugin, "checkTie", { line: was.id, right: true });
    expect((await page(t)).check.ids).toEqual([]);
    await t.act(plugin, "remove", { id: was.bill! });
    await bill(t, 2, "1179.82 other");
    await add(t, [pay(2, "Y", 12.34)]);
    const now = await page(t);
    expect(now.lines.find((l) => l.id === was.id)!.bill).not.toBe(was.bill);
    expect(now.check).toMatchObject({ ids: [was.id], right: 1 });
  });

  // Changed one of these on purpose? Raise RULE in statements.ts, so the Makers' count starts again, then change it here.
  it("the rules for a tie made alone", () => {
    const tie = (text: string, amount: number, date: string, b: Partial<BillForMatch> = {}, unique = false, line: Partial<Line> = {}) => {
      const l = { ...lineOf({ date, text, amount, dir: "debit" }, "s")!, ...line };
      const f = fit(l, { id: "b", amount: 1180, currency: "INR", date: "2026-11-10", due: null, names: ["airtel.in"], aside: false, ...b }, "INR");
      return f ? (sureOf(f, unique) ? "sure" : "offer") : "no";
    };
    expect([
      RULE,
      tie("UPI-AIRTEL", 1180, "2026-11-10"),
      tie("BIL/0042AIRTEL", 1180, "2026-11-10"),
      tie("AIRTELPAYMENTS", 1180.4, "2026-11-13"),
      tie("UPI-MYAIRTEL", 1180, "2026-11-10"),
      tie("SHOP", 1180, "2026-11-10", {}, true),
      tie("SHOP", 1180, "2026-11-10"),
      tie("UPI-AIRTEL", 1180, "2026-11-14"),
      tie("UPI-AIRTEL", 1180, "2026-11-30", { due: "2026-11-25" }),
      tie("UPI-AIRTEL", 1180, "2026-12-03", { due: "2026-11-25" }),
      tie("UPI-AIRTEL", 1200, "2026-11-10"),
      tie("UPI-AIRTEL", 1170, "2026-11-10"),
      tie("UPI-AIRTEL", 1180, "2026-12-26"),
      tie("UPI-AIRTEL", 1180, "2026-10-30"),
      tie("UPI-AIRTEL", 9000, "2026-11-10", { amount: 100, currency: "USD" }),
      tie("UPI-AIRTEL", 1180, "2026-11-10", {}, false, { not: ["b"] }),
    ]).toEqual([2, "sure", "sure", "sure", "offer", "sure", "offer", "offer", "sure", "offer", "offer", "no", "no", "no", "offer", "no"]);
  });
});

describe("invoice-holder: one payment from two files", () => {
  let k = 0;
  type P = { date: string; text: string; amount: number; dir: "debit"; key: string };
  const pay = (day: number, text: string, amount: number, month = 11): P => ({ date: `2026-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`, text, amount, dir: "debit", key: (++k).toString(16).padStart(64, "0") });
  /** A month of one account; the same month as another kind of file has other keys and other words. */
  const month = (n: number, month = 11, words = "UPI") => Array.from({ length: 20 }, (_, i) => pay(i + 1, `${words} ${i}`, n + i * 3.1, month));
  type T = ReturnType<typeof createTestKit>;
  const add = async (t: T, rows: P[], name = "F") => (await t.act(plugin, "addStatement", { name, rows })) as { id: string | null; kept: number; again: number; left: number };
  const page = async (t: T) => (await t.load(plugin)) as unknown as { alike: { id: string; count: number; lines: { amount: number }[] }[]; statements: { id: string; count: number }[]; lines: { id: string; amount: number }[] };
  async function start() {
    const t = createTestKit({ today: "2026-12-30", hour: 10 });
    await t.consent(plugin, "page", "yes");
    await t.consent(plugin, "whatsapp", "yes");
    return t;
  }

  it("the same month as another kind of file: only what is new is kept, whatever the words, marked or not", async () => {
    const t = await start();
    await add(t, month(100));
    await t.act(plugin, "quietLine", { line: (await page(t)).lines[0].id });
    expect(await add(t, [...month(100, 11, "POS"), pay(15, "NEW", 7)])).toMatchObject({ kept: 1, left: 20 });
    const p = await page(t);
    expect(p.lines).toHaveLength(21);
    expect(p.alike).toMatchObject([{ count: 20 }]);
  });

  it("another account with a few equal payments: all of it is kept", async () => {
    const t = await start();
    await add(t, month(100));
    const other = month(5000);
    expect(await add(t, [...other, pay(3, "UPI 2", 106.2)])).toMatchObject({ kept: 21, left: 0 });
  });

  it("too few to tell: only the same date, amount and words are left out, one for one", async () => {
    const t = await start();
    await add(t, [pay(1, "CHAI", 20), pay(2, "BUS", 50)]);
    expect(await add(t, [pay(1, "CHAI", 20), pay(1, "CHAI", 20), pay(2, "METRO", 50)])).toMatchObject({ kept: 2, left: 1 });
  });

  it("files of one account join up: a quarter's file is compared with every month of it", async () => {
    const t = await start();
    const [oct, nov] = [month(100, 10), month(300, 11)];
    await add(t, oct);
    // October again and November, from the bank's own export: October is known by its keys.
    expect(await add(t, [...oct, ...nov])).toMatchObject({ kept: 20, again: 20, left: 0 });
    expect(await add(t, [...month(100, 10, "POS"), ...month(300, 11, "POS"), ...month(700, 12, "POS")])).toMatchObject({ kept: 20, left: 40 });
  });

  it("months added one by one, then one file of them all: every month is known, and they are one account from then on", async () => {
    const t = await start();
    for (const m of [9, 10, 11]) await add(t, month(m * 100, m));
    const year = (words: string) => [9, 10, 11].flatMap((m) => month(m * 100, m, words));
    expect(await add(t, [...year("POS"), pay(1, "NEW", 7, 12)])).toMatchObject({ kept: 1, left: 60 });
    expect(await add(t, year("NEFT"))).toMatchObject({ kept: 0, left: 60 });
    // Kept after all: the joins go with it, and the months stand alone again.
    const [a] = (await page(t)).alike.filter((x) => x.count === 60);
    const joined = () => Object.entries(t.dump()).filter(([k, v]) => k.startsWith("statements/") && (v as { accounts?: string[] }).accounts).length;
    expect(joined()).toBe(1);
    await t.act(plugin, "keepAlike", { id: a.id });
    expect(joined()).toBe(0);
  });

  it("a month too small to tell beside one that is known: its payments are found by their words", async () => {
    const t = await start();
    const small = () => [1, 2, 3, 4].map((d) => pay(d, `CHAI ${d}`, 20 + d, 10));
    await add(t, small());
    await add(t, month(100, 11));
    expect(await add(t, [...small(), ...month(100, 11, "POS")])).toMatchObject({ kept: 0, left: 24 });
  });

  it("any no lets go of what was set aside that way, also when the kept payments stay", async () => {
    const t = await start();
    await add(t, month(100));
    await add(t, month(100, 11, "POS"));
    const [a] = (await page(t)).alike;
    await t.consent(plugin, "whatsapp", "no", { kept: "keep" });
    expect((await page(t)).alike).toHaveLength(1);
    await t.consent(plugin, "page", "no", { kept: "keep" });
    await t.act(plugin, "keepAlike", { id: a.id });
    await t.soon(plugin);
    const p = await page(t);
    expect([p.alike.length, p.lines.length]).toEqual([0, 20]);
  });

  it("two equal payments in a file, one of them kept by its key: the other is new", async () => {
    const t = await start();
    const rows = month(100);
    await add(t, rows);
    expect(await add(t, [...rows, pay(1, "UPI 0", 100)])).toMatchObject({ kept: 1, again: 20, left: 0 });
  });

  it("kept after all joins its file, let go is gone, and the same file again brings nothing a second time", async () => {
    const t = await start();
    await add(t, month(100));
    const again = [...month(100, 11, "POS"), pay(15, "NEW", 7)];
    await add(t, again);
    expect(await add(t, again)).toMatchObject({ kept: 0, again: 21, left: 0 });
    const [a] = (await page(t)).alike;
    await t.act(plugin, "keepAlike", { id: a.id });
    // A second press finds nothing left to keep.
    await t.act(plugin, "keepAlike", { id: a.id });
    await t.soon(plugin);
    let p = await page(t);
    expect(p.alike).toEqual([]);
    expect(p.statements.map((x) => x.count).sort()).toEqual([20, 21]);
    expect(p.lines).toHaveLength(41);
    // All of a file left out, then let go.
    const u = await start();
    await add(u, month(100));
    expect(await add(u, month(100, 11, "POS"))).toMatchObject({ id: null, kept: 0, left: 20 });
    await u.act(plugin, "dropAlike", { id: (await page(u)).alike[0].id });
    p = await page(u);
    expect([p.alike.length, p.statements.length, p.lines.length]).toEqual([0, 1, 20]);
  });

  it("WhatsApp checks too, says how many, and turning it off with remove takes them along", async () => {
    const t = await start();
    await add(t, month(100));
    const send = (rows: P[]) => t.message(plugin, "", null, null, undefined, undefined, { statement: { ask: false, name: null, rows, deleting: true } });
    await send([...month(100, 11, "POS"), pay(15, "NEW", 7)]);
    expect(t.sent.at(-1)!.text).toMatch(/Kept 1 payment; 1 has no bill yet\. 20 more look the same as ones I already have, so I set them aside on your page for 30 days\. I'm deleting.*See them all/);
    await send(month(100, 11, "NEFT"));
    expect(t.sent.at(-1)!.text).toMatch(/Every payment in that file looks the same.*set them aside for 30 days.*you can keep them too, on your page/);
    expect((await page(t)).alike).toHaveLength(2);
    await t.consent(plugin, "whatsapp", "no", { kept: "remove" });
    await t.soon(plugin);
    expect((await page(t)).alike).toEqual([]);
    expect((await page(t)).lines).toHaveLength(20);
  });

  it("set aside for 30 days, then let go, and only those", async () => {
    const t = await start();
    await add(t, month(100));
    await add(t, month(100, 11, "POS"));
    t.setToday("2027-01-28");
    await t.schedule(plugin, "statements");
    expect((await page(t)).alike).toHaveLength(1);
    t.setToday("2027-01-30");
    await t.schedule(plugin, "statements");
    const p = await page(t);
    expect([p.alike.length, p.lines.length]).toEqual([0, 20]);
  });

  it("several waiting on one yes are compared with each other, past the first 1,000 too", async () => {
    const t = createTestKit({ today: "2026-12-30", hour: 10 });
    const big = (words: string) => Array.from({ length: 1500 }, (_, i) => pay((i % 28) + 1, `${words} ${i}`, 100 + i));
    for (const rows of [big("UPI"), big("POS")]) await t.message(plugin, "", null, null, undefined, undefined, { statement: { ask: true, name: null, rows, deleting: true } });
    await t.consent(plugin, "whatsapp", "yes", { from: "poll" });
    await t.soon(plugin);
    expect((await page(t)).alike).toMatchObject([{ count: 1500 }]);
    expect(Object.keys(t.dump()).filter((x) => x.startsWith("lines/"))).toHaveLength(1500);
    expect(t.sent.at(-1)!.text).toMatch(/Kept 1500 payments.*1500 more look the same/);
  });
});
