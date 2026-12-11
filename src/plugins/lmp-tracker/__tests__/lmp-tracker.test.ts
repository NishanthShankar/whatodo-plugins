import { describe, expect, it } from "vitest";
import lmp from "..";
import { createTestKit } from "../../../testing";

// 2026-11-16 is a Monday.
const T = (o = {}) => createTestKit({ today: "2026-11-16", hour: 9, ...o });
type Kit = ReturnType<typeof T>;
const lmps = (t: Kit) => Object.keys(t.dump()).filter((k) => k.startsWith("periods/")).map((k) => k.slice(8)).sort();
const last = (t: Kit) => t.sent.at(-1)!.text;
const pregnant = (t: Kit) => t.dump()["pregnancy/current"];

describe("sending an LMP", () => {
  it("the first LMP is confirmed in words; after that a clear LMP only gets a 👍", async () => {
    const t = T({ today: "2026-10-19" });
    await t.message(lmp, "LMP oct 12");
    expect(lmps(t)).toEqual(["2026-10-12"]);
    // The confirmation and nothing else: no question about the 🩸 (3.2).
    expect(t.sent.map((s) => s.text)).toEqual(["🩸 Got it: your period started *Mon 12 Oct*. From next time you'll just get a 👍."]);
    expect(t.reactions).toEqual([]);
    t.setToday("2026-11-09");
    await t.message(lmp, "LMP today");
    t.setToday("2026-12-08");
    await t.message(lmp, "lmp 7 dec");
    expect(lmps(t)).toEqual(["2026-10-12", "2026-11-09", "2026-12-07"]);
    expect(t.reactions).toEqual(["👍", "👍"]);
    expect(t.sent).toHaveLength(1);
  });

  it("no date means the day of the message", async () => {
    for (const text of ["lmp", "LMP", "today", "now", "lmp now", "periods came", "came", "period", "got my period", "Period started", "it's here"]) {
      const t = T();
      await t.message(lmp, text);
      expect(lmps(t), text).toEqual(["2026-11-16"]);
    }
  });

  it("a date on its own, or after the word period, is the day it started", async () => {
    for (const [text, day] of [["yesterday", "2026-11-15"], ["9 nov", "2026-11-09"], ["3 days ago", "2026-11-13"], ["period 9 nov", "2026-11-09"], ["periods yesterday", "2026-11-15"]] as const) {
      const t = T();
      await t.message(lmp, text);
      expect(lmps(t), text).toEqual([day]);
    }
    // Things that aren't dates still go to the intent model.
    const t = T();
    await t.message(lmp, "what is this");
    expect(lmps(t)).toEqual([]);
    expect(t.unsures).toHaveLength(1);
  });

  it("says so when a date changes an LMP already recorded", async () => {
    const t = T();
    await t.message(lmp, "lmp 9 nov");
    await t.message(lmp, "lmp"); // a week later: the same period, moved
    expect(lmps(t)).toEqual(["2026-11-16"]);
    expect(last(t)).toBe("🩸 Changed: your last period started *Mon 16 Nov* (it was Mon 9 Nov).");
    await t.message(lmp, "lmp today"); // the same date again: nothing to say
    expect(t.sent).toHaveLength(2);
  });

  it("reads the ways people write it", async () => {
    const cases: [string, string][] = [
      ["lmp 9/11", "2026-11-09"],
      ["LMP: 9th Nov", "2026-11-09"],
      ["my lmp was on 9 nov", "2026-11-09"],
      ["lmp yesterday", "2026-11-15"],
      ["Period started today", "2026-11-16"],
      ["periods came 2 days ago", "2026-11-14"],
      ["came yesterday", "2026-11-15"],
      ["it came on 4th", "2026-11-04"],
      ["started on the 20th", "2026-10-20"],
    ];
    for (const [text, day] of cases) {
      const t = T();
      await t.message(lmp, text);
      expect(lmps(t), text).toEqual([day]);
    }
  });

  it("refuses future dates and unreadable ones, in words", async () => {
    const t = T();
    await t.message(lmp, "lmp 2026-12-01");
    await t.message(lmp, "lmp blorp");
    expect(t.sent.map((s) => s.text)).toEqual([expect.stringContaining("future"), expect.stringContaining("couldn't read")]);
    expect(lmps(t)).toEqual([]);
  });

  it("an older date is kept in the history but the LMP stays the latest", async () => {
    const t = T();
    await t.message(lmp, "lmp 9 nov");
    await t.message(lmp, "lmp 12 oct");
    expect(lmps(t)).toEqual(["2026-10-12", "2026-11-09"]);
    expect(last(t)).toBe("🩸 Recorded *Mon 12 Oct*. Your latest period is still the one that started Mon 9 Nov.");
  });

  it("doesn't want the end of a period", async () => {
    const t = T();
    await t.message(lmp, "period ended");
    expect(last(t)).toContain("only need the day your period starts");
  });
});

describe("asking for the last LMP", () => {
  it("answers in many phrasings without changing anything", async () => {
    for (const q of ["when was my last lmp?", "last lmp", "LMP?", "my lmp", "what is my LMP", "When did my periods start?", "status"]) {
      const t = T();
      await t.message(lmp, "lmp 9 nov");
      await t.message(lmp, q);
      expect(last(t), q).toBe("🩸 Your last period started *Mon 9 Nov* (7 days ago).\nNext one is due around *Mon 7 Dec* (4 weeks).");
      expect(lmps(t), q).toEqual(["2026-11-09"]);
    }
  });

  it("says when there's none, and when the next one was due", async () => {
    const t = T();
    await t.message(lmp, "last lmp");
    expect(last(t)).toContain("I don't have a period date from you yet");
    await t.message(lmp, "lmp 1 oct");
    await t.message(lmp, "last lmp");
    expect(last(t)).toContain("Next one was due around *Thu 29 Oct*");
  });
});

describe("reminders at 4, 5 and 6 weeks", () => {
  it("reminds when due and once more a week later, each once, then stays quiet: never a word about a test", async () => {
    const t = T({ today: "2026-10-19" });
    await t.message(lmp, "lmp today");
    const base = t.sent.length;
    t.setToday("2026-11-15"); // day 27
    await t.schedule(lmp, "daily");
    expect(t.sent).toHaveLength(base);

    t.setToday("2026-11-16"); // 4 weeks
    await t.schedule(lmp, "daily");
    await t.schedule(lmp, "daily");
    expect(t.sent).toHaveLength(base + 1);
    expect(last(t)).toContain("Your period is due around now. Your last one started *Mon 19 Oct*, 4 weeks ago.");

    t.setToday("2026-11-20");
    await t.schedule(lmp, "daily");
    expect(t.sent).toHaveLength(base + 1);

    t.setToday("2026-11-23"); // 5 weeks
    await t.schedule(lmp, "daily");
    expect(last(t)).toContain("It's been 5 weeks since your last period");

    for (const day of ["2026-11-30", "2026-12-01", "2026-12-07", "2027-01-15"]) {
      t.setToday(day);
      await t.schedule(lmp, "daily");
    }
    expect(t.sent).toHaveLength(base + 2);
    expect(t.sent.some((m) => /pregnan|test/i.test(m.text))).toBe(false);
  });

  it("the happy case: she sends the next LMP and the reminders start over from it", async () => {
    const t = T({ today: "2026-11-16" });
    await t.message(lmp, "lmp 19 oct");
    await t.schedule(lmp, "daily"); // "due" for 19 Oct
    await t.message(lmp, "lmp today");
    const n = t.sent.length;
    t.setToday("2026-11-23");
    await t.schedule(lmp, "daily");
    expect(t.sent).toHaveLength(n);
    t.setToday("2026-12-14"); // 4 weeks after 16 Nov
    await t.schedule(lmp, "daily");
    expect(last(t)).toContain("Your last one started *Mon 16 Nov*, 4 weeks ago");
  });

  it("a plain yes after a reminder means it started today, quoted or not", async () => {
    const quoted = T({ today: "2026-11-16" });
    await quoted.message(lmp, "lmp 19 oct");
    await quoted.schedule(lmp, "daily");
    await quoted.message(lmp, "yes", quoted.sent.at(-1)!.ref);
    expect(lmps(quoted)).toEqual(["2026-10-19", "2026-11-16"]);

    const typed = T({ today: "2026-11-16" });
    await typed.message(lmp, "lmp 19 oct");
    await typed.schedule(lmp, "daily");
    await typed.message(lmp, "Yes");
    expect(lmps(typed)).toEqual(["2026-10-19", "2026-11-16"]);
    expect(typed.reactions.at(-1)).toBe("👍");

    const notYet = T({ today: "2026-11-16" });
    await notYet.message(lmp, "lmp 19 oct");
    await notYet.schedule(lmp, "daily");
    await notYet.message(lmp, "not yet");
    expect(lmps(notYet)).toEqual(["2026-10-19"]);
    expect(last(notYet)).toContain("OK. Send _period_ when your period starts");
  });

  it("a yes with no reminder waiting isn't guessed at", async () => {
    const t = T();
    await t.message(lmp, "lmp 9 nov");
    t.setToday("2026-11-25"); // nothing is waiting for an answer
    await t.message(lmp, "yes");
    expect(lmps(t)).toEqual(["2026-11-09"]);
    expect(t.unsures).toHaveLength(1);
  });

  it("a date in the answer, or ✅ on the reminder, logs it too", async () => {
    const r = T({ today: "2026-11-23" });
    await r.message(lmp, "lmp 19 oct");
    await r.schedule(lmp, "daily");
    await r.message(lmp, "started 2 days ago", r.sent.at(-1)!.ref);
    expect(lmps(r)).toEqual(["2026-10-19", "2026-11-21"]);

    const e = T({ today: "2026-11-16" });
    await e.message(lmp, "lmp 19 oct");
    await e.schedule(lmp, "daily");
    await e.react(lmp, "✅", e.sent.at(-1)!.ref);
    expect(lmps(e)).toEqual(["2026-10-19", "2026-11-16"]);
    await e.react(lmp, null, e.sent.at(-1)!.ref);
    expect(lmps(e)).toEqual(["2026-10-19"]);
    await e.react(lmp, "✅", { other: true });
    expect(lmps(e)).toEqual(["2026-10-19"]);
  });

  it("reminders off stays quiet; reminder time changes the hour", async () => {
    const t = T({ today: "2026-11-16" });
    await t.message(lmp, "lmp 19 oct");
    await t.message(lmp, "reminders off");
    const n = t.sent.length;
    await t.schedule(lmp, "daily");
    expect(t.sent).toHaveLength(n);
    await t.message(lmp, "reminder time 8pm");
    expect(t.kit.settings.reminderHour).toBe(20);
  });

  it("still answers replies to 1.x and 2.x reminders", async () => {
    for (const kind of ["period-check", "period-soon", "period-late"]) {
      const t = T();
      await t.message(lmp, "lmp 19 oct");
      await t.message(lmp, "yes", { kind, date: "2026-11-15" });
      expect(lmps(t), kind).toEqual(["2026-10-19", "2026-11-16"]);
    }
  });
});

describe("learning her cycle", () => {
  it("one late month doesn't move the reminders", async () => {
    const t = T({ today: "2026-10-19" });
    await t.message(lmp, "lmp 14 sep");
    await t.message(lmp, "lmp today"); // 35 days after
    await t.message(lmp, "last lmp");
    expect(last(t)).toContain("Next one is due around *Mon 16 Nov* (4 weeks)");
  });

  it("periods that keep coming at 5 weeks get reminded at 5 and 6 weeks, and nothing at 7", async () => {
    const t = T({ today: "2026-10-19" });
    for (const d of ["2026-08-10", "2026-09-14"]) await t.message(lmp, `lmp ${d}`);
    await t.message(lmp, "lmp today"); // the second 35-day cycle in a row
    await t.message(lmp, "last lmp");
    expect(last(t)).toContain("Next one is due around *Mon 23 Nov* (your periods come about every 35 days)");
    const reminders = () => t.sent.filter((s) => /lmp-(due|upt)/.test(JSON.stringify(s.ref))).length;
    t.setToday("2026-11-16"); // 4 weeks: too early for her
    await t.schedule(lmp, "daily");
    expect(reminders()).toBe(0);
    t.setToday("2026-11-23"); // 5 weeks
    await t.schedule(lmp, "daily");
    expect(last(t)).toContain("Your period is due around now. Your last one started *Mon 19 Oct*, 5 weeks ago.");
    t.setToday("2026-11-30"); // 6 weeks
    await t.schedule(lmp, "daily");
    expect(last(t)).toContain("It's been 6 weeks since your last period");
    t.setToday("2026-12-07"); // 7 weeks: 3.1 suggested a test here; now nothing
    await t.schedule(lmp, "daily");
    expect(reminders()).toBe(2);
  });

  it("one odd month among regular ones is ignored, and so is a month she didn't send", async () => {
    const t = T({ today: "2026-11-16" });
    // 28, 28, 40, then a 57-day gap (a month not sent).
    for (const d of ["2026-04-01", "2026-04-29", "2026-05-27", "2026-07-06", "2026-09-01"]) await t.message(lmp, `lmp ${d}`);
    await t.message(lmp, "history");
    expect(last(t)).toContain("Your periods usually come about every 28 days.");
  });

  it("the second reminder waits for her: none comes in the week past her longest recent cycle either", async () => {
    const t = T({ today: "2026-07-06" });
    for (const d of ["2026-04-01", "2026-04-29", "2026-05-27"]) await t.message(lmp, `lmp ${d}`);
    await t.message(lmp, "lmp today"); // a 40-day cycle; usual is still 28
    t.setToday("2026-08-17");
    await t.schedule(lmp, "daily");
    expect(last(t)).toContain("If it has started, send the day");
    const n = t.sent.length;
    t.setToday("2026-08-22"); // 47 days
    await t.schedule(lmp, "daily");
    expect(t.sent).toHaveLength(n);
  });
});

describe("reminders paused: only ever because she said she is pregnant", () => {
  const said = (t: Kit) => t.sent.map((m) => m.text).join("\n");

  it("she writes pregnant: reminders stop with one quiet line, and nothing about weeks or a due date", async () => {
    const t = T({ today: "2026-10-03" });
    await t.message(lmp, "LMP today");
    t.setToday("2026-11-14");
    await t.message(lmp, "I'm pregnant");
    expect(pregnant(t)).toEqual({ since: "2026-11-14" });
    expect(last(t)).toBe("Noted. I've stopped the reminders.");
    expect(lmps(t)).toEqual(["2026-10-03"]);
    const n = t.sent.length;
    for (const day of ["2026-11-21", "2026-12-12", "2027-03-01", "2027-07-10"]) {
      t.setToday(day);
      await t.schedule(lmp, "daily");
    }
    expect(t.sent).toHaveLength(n);
    // Asked when her last period was: that, and that reminders are paused. Weeks only when she asks for them.
    t.setToday("2026-12-12");
    await t.message(lmp, "when was my last lmp?");
    expect(last(t)).toBe("🩸 Your last period started *Sat 3 Oct* (70 days ago).\nReminders are paused.\n\nIf a new period started today, react ✅ to this message.");
    await t.message(lmp, "how far along");
    expect(last(t)).toContain("You're about *10 weeks* along, due around *Sat 10 Jul 2027*.");
  });

  it("a new period while paused: a 👍, reminders back on, nothing said", async () => {
    for (const text of ["lmp today", "periods came", "got my period yesterday", "LMP 18 dec", "18 dec"]) {
      const t = T();
      await t.message(lmp, "lmp 3 oct");
      await t.message(lmp, "pregnant");
      const n = t.sent.length;
      t.setToday("2026-12-20");
      await t.message(lmp, text);
      expect(pregnant(t), text).toBeUndefined();
      expect(lmps(t), text).toHaveLength(2);
      expect(t.sent, text).toHaveLength(n);
      expect(t.reactions.at(-1), text).toBe("👍");
    }
    const t = T();
    await t.message(lmp, "lmp 3 oct");
    await t.message(lmp, "pregnant");
    t.setToday("2026-12-20");
    await t.message(lmp, "lmp today");
    t.setToday("2027-01-17");
    await t.schedule(lmp, "daily");
    expect(last(t)).toContain("Your period is due around now. Your last one started *Sun 20 Dec 2026*, 4 weeks ago.");
  });

  it("a bare lmp while paused asks nothing: it shows the last period, and a ✅ on that records a new one today", async () => {
    const t = T();
    await t.message(lmp, "lmp 3 oct");
    await t.message(lmp, "pregnant");
    t.setToday("2026-12-20");
    await t.message(lmp, "lmp");
    expect(last(t)).toBe("🩸 Your last period started *Sat 3 Oct* (78 days ago).\nReminders are paused.\n\nIf a new period started today, react ✅ to this message.");
    expect(said(t)).not.toMatch(/Reply _/);
    expect(lmps(t)).toEqual(["2026-10-03"]);
    const ref = t.sent.at(-1)!.ref;
    expect(ref).toEqual({ kind: "lmp-last", date: "2026-10-03" });
    await t.react(lmp, "✅", ref);
    expect(lmps(t)).toEqual(["2026-10-03", "2026-12-20"]);
    expect(pregnant(t)).toBeUndefined();
    expect(t.reactions.at(-1)).toBe("👍");
  });

  it("a ✅ on the last period shown, taken back, stops the reminders again", async () => {
    const t = T();
    await t.message(lmp, "lmp 3 oct");
    await t.message(lmp, "pregnant");
    t.setToday("2026-12-20");
    await t.message(lmp, "lmp");
    const ref = t.sent.at(-1)!.ref;
    await t.react(lmp, "✅", ref);
    expect(pregnant(t)).toBeUndefined();
    await t.react(lmp, null, ref);
    expect(lmps(t)).toEqual(["2026-10-03"]);
    expect(pregnant(t)).toEqual({ since: "2026-11-16" });
    const n = t.sent.length;
    for (const day of ["2026-12-27", "2027-01-17", "2027-01-24"]) {
      t.setToday(day);
      await t.schedule(lmp, "daily");
    }
    expect(t.sent).toHaveLength(n);
  });

  it("a ✅ on the last period shown never moves a period that has only just started", async () => {
    const t = T();
    await t.message(lmp, "lmp 12 nov");
    await t.message(lmp, "pregnant");
    await t.message(lmp, "lmp");
    expect(last(t)).not.toContain("react ✅");
    await t.react(lmp, "✅", t.sent.at(-1)!.ref);
    expect(lmps(t)).toEqual(["2026-11-12"]);
  });

  it("people version 2 marked as pregnant hear nothing and nothing is switched; their next date starts the reminders", async () => {
    const t = T({ today: "2026-11-14" });
    await t.kit.store.put("periods", "2026-10-03", { start: "2026-10-03" }, "2026-10-03");
    await t.kit.store.put("pregnancy", "current", { since: "2026-10-03" });
    await lmp.onUpgrade!("3.1.4", t.kit);
    for (const day of ["2026-11-14", "2026-12-01"]) {
      t.setToday(day);
      await t.schedule(lmp, "daily");
    }
    expect(t.sent).toEqual([]);
    expect(pregnant(t)).toEqual({ since: "2026-10-03" });
    // Asked, they get no weeks, even if they ask how far along: they never told us.
    await t.message(lmp, "how far along");
    expect(said(t)).not.toMatch(/along|due around/);
    await t.message(lmp, "Lmp");
    expect(said(t)).not.toMatch(/pregnan|Reply _/i);
    t.setToday("2026-12-10");
    await t.message(lmp, "2");
    await t.message(lmp, "period today");
    expect(pregnant(t)).toBeUndefined();
    expect(said(t)).not.toMatch(/pregnan/i);
  });

  it("not pregnant brings the reminders back with a 👍; fixing the date by a few days keeps them paused", async () => {
    const t = T();
    await t.message(lmp, "lmp 3 oct");
    await t.message(lmp, "pregnant");
    await t.message(lmp, "lmp 5 oct");
    expect(pregnant(t)).toEqual({ since: "2026-11-16" });
    expect(last(t)).toBe("🩸 Changed: your last period started *Mon 5 Oct* (it was Sat 3 Oct).");
    const n = t.sent.length;
    await t.message(lmp, "not pregnant");
    expect(pregnant(t)).toBeUndefined();
    expect(t.sent).toHaveLength(n);
    expect(t.reactions.at(-1)).toBe("👍");
  });

  it("saying it before any period date pauses too, and still says only the one line", async () => {
    const t = T();
    await t.message(lmp, "I'm pregnant");
    expect(last(t)).toBe("Noted. I've stopped the reminders.");
  });

  it("there is no 'pregnant lmp <date>' or 'due date' command", async () => {
    const t = T();
    await t.message(lmp, "pregnant lmp 3 oct");
    await t.message(lmp, "due date 10 jul");
    expect(t.unsures).toHaveLength(2);
    expect(pregnant(t)).toBeUndefined();
    expect(lmps(t)).toEqual([]);
  });

  it("a reply to 3.1's test line is still read: yes pauses quietly, no just says OK", async () => {
    const yes = T({ today: "2026-11-30" });
    await yes.message(lmp, "lmp 19 oct");
    await yes.message(lmp, "positive", { kind: "lmp-upt", date: "2026-10-19" });
    expect(last(yes)).toBe("Noted. I've stopped the reminders.");
    const no = T({ today: "2026-11-30" });
    await no.message(lmp, "lmp 19 oct");
    await no.message(lmp, "negative", { kind: "lmp-upt", date: "2026-10-19" });
    expect(pregnant(no)).toBeUndefined();
    expect(last(no)).toContain("OK. Send _period_ when your period starts");
    await no.react(lmp, "✅", { kind: "lmp-upt", date: "2026-10-19" });
    expect(lmps(no)).toEqual(["2026-10-19"]);
  });

  it("an answer to 3.1's 'see or record' question is still read when quoted", async () => {
    const t = T();
    await t.message(lmp, "lmp 3 oct");
    await t.message(lmp, "pregnant");
    t.setToday("2026-12-20");
    await t.message(lmp, "record", { kind: "lmp-ask", date: "2026-12-18" });
    expect(lmps(t)).toEqual(["2026-10-03", "2026-12-18"]);
    expect(pregnant(t)).toBeUndefined();
  });

  it("is forgotten on its own after 42 weeks if she never comes back, and nothing is sent then or after", async () => {
    const t = T();
    await t.message(lmp, "lmp 3 oct");
    await t.message(lmp, "pregnant");
    const n = t.sent.length;
    for (const day of ["2027-07-25", "2027-07-26", "2027-08-01", "2027-08-08", "2027-09-01", "2028-01-01"]) {
      t.setToday(day);
      await t.schedule(lmp, "daily");
    }
    expect(pregnant(t)).toBeUndefined();
    expect(t.sent).toHaveLength(n);
  });

  it("upgrading from 2.x moves an LMP kept only in the pregnancy record into the LMPs, once, and says nothing", async () => {
    const t = T({ today: "2026-11-14" });
    await t.kit.store.put("periods", "2026-08-01", { start: "2026-08-01", end: "2026-08-05" }, "2026-08-01");
    await t.kit.store.put("pregnancy", "current", { lmp: "2026-10-03", since: "2026-11-10" });
    await lmp.onUpgrade!("2.0.0", t.kit);
    await lmp.onUpgrade!("2.0.0", t.kit);
    expect(lmps(t)).toEqual(["2026-08-01", "2026-10-03"]);
    expect(pregnant(t)).toEqual({ since: "2026-11-10" });
    expect(t.sent).toEqual([]);
  });
});

describe("understanding sentences", () => {
  it("hands messages it can't read to intent understanding", async () => {
    const t = T();
    await t.message(lmp, "aaj periods aaye");
    expect(t.unsures).toHaveLength(1);
  });

  it("log_lmp reads a date from the sentence, or uses today", async () => {
    const t = T();
    await t.intent(lmp, "my periods came on 9th nov", "log_lmp");
    expect(lmps(t)).toEqual(["2026-11-09"]);
    const u = T();
    await u.intent(lmp, "aaj periods aaye", "log_lmp");
    expect(lmps(u)).toEqual(["2026-11-16"]);
  });

  it("ask_lmp, pregnant, not_pregnant and undo", async () => {
    const t = T();
    await t.message(lmp, "lmp 9 oct");
    await t.intent(lmp, "kab tha last period", "ask_lmp");
    expect(last(t)).toContain("Your last period started *Fri 9 Oct*");
    await t.intent(lmp, "test came positive today", "pregnant");
    expect(pregnant(t)).toEqual({ since: "2026-11-16" });
    expect(last(t)).toBe("Noted. I've stopped the reminders.");
    expect(lmps(t)).toEqual(["2026-10-09"]);
    await t.intent(lmp, "it was a false alarm", "not_pregnant");
    expect(pregnant(t)).toBeUndefined();
    await t.intent(lmp, "oops remove that", "undo");
    expect(lmps(t)).toEqual([]);
  });
});

describe("blood or moon", () => {
  it("names the group with 🌙 and asks nothing in the welcome", () => {
    expect(lmp.groupName).toBe("🌙 Period Tracker");
    expect(lmp.welcome).not.toContain("OK");
    expect(lmp.welcome).not.toContain("🌙");
  });

  it("asks nothing after the first period; moon in help is the way to 🌙", async () => {
    const t = T({ today: "2026-10-19" });
    await t.message(lmp, "lmp");
    expect(t.sent).toHaveLength(1);
    expect(lmp.help).toContain("_moon_ and _blood_ choose the picture");
  });

  it("a no to 3.1's 🩸 question is still read when quoted, and a plain no is not taken for it", async () => {
    const t = T({ today: "2026-10-19" });
    await t.message(lmp, "lmp");
    await t.message(lmp, "no");
    expect(t.kit.settings.symbol).toBe("blood");
    await t.message(lmp, "no", { kind: "lmp-symbol", date: "2026-10-19" });
    expect(t.kit.settings.symbol).toBe("moon");
  });

  it("moon swaps every message to 🌙, reminders included; blood swaps back", async () => {
    const t = T({ today: "2026-10-19" });
    await t.message(lmp, "moon");
    expect(last(t)).toBe("🌙 Done. I'll use 🌙 from now on. Send _blood_ to switch back.");
    expect(t.kit.settings.symbol).toBe("moon");
    await t.message(lmp, "lmp");
    expect(last(t)).toBe("🌙 Got it: your period started *Mon 19 Oct*. From next time you'll just get a 👍.");
    expect(t.sent).toHaveLength(2);
    t.setToday("2026-11-16");
    await t.schedule(lmp, "daily");
    expect(last(t)).toMatch(/^🌙 Your period is due around now/);
    expect(t.sent.every((m) => !m.text.includes("🩸"))).toBe(true);
    await t.message(lmp, "blood");
    await t.message(lmp, "last lmp");
    expect(last(t)).toMatch(/^🩸 Your last period started/);
  });
});

describe("basics", () => {
  it("help, history, undo and delete", async () => {
    const t = T();
    await t.message(lmp, "help");
    expect(t.sent[0].text).toBe(lmp.help);
    await t.message(lmp, "history");
    expect(last(t)).toContain("No periods recorded yet");
    for (const d of ["2026-09-21", "2026-10-19"]) await t.message(lmp, `lmp ${d}`);
    await t.message(lmp, "history");
    expect(last(t)).toContain("Mon 21 Sep  ·  28 days to the next");
    await t.message(lmp, "undo");
    expect(lmps(t)).toEqual(["2026-09-21"]);
    await t.message(lmp, "delete lmp 21 sep");
    expect(lmps(t)).toEqual([]);
    await t.message(lmp, "undo");
    expect(last(t)).toBe("Nothing to undo.");
  });
});
