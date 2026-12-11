import { describe, expect, it } from "vitest";
import habits from "..";
import { createTestKit } from "../../../testing";

const habitRows = (t: ReturnType<typeof createTestKit>) =>
  Object.entries(t.dump())
    .filter(([k]) => k.startsWith("habits/"))
    .map(([k, v]) => ({ id: k.slice(7), ...(v as { name: string; days: number[] | null; hour: number | null; archived: boolean }) }));

describe("habits", () => {
  it("adds, logs, and shows streaks", async () => {
    const t = createTestKit();
    await t.message(habits, "add meditate");
    await t.message(habits, "done meditate");
    expect(t.reactions).toEqual(["👍", "✅"]);
    await t.message(habits, "habits");
    expect(t.sent.at(-1)!.text).toContain("*Meditate*  🔥 1");
    expect(t.sent.at(-1)!.text).toContain("🟩");
  });

  it("quick log is off by default: a bare habit name is not logged", async () => {
    const t = createTestKit();
    await t.message(habits, "add meditate");
    await t.message(habits, "meditate");
    expect(t.reactions).toEqual(["👍"]);
    expect(t.unsures).toHaveLength(1);
    expect(((await t.load(habits)) as { quickLog: boolean }).quickLog).toBe(false);
  });

  it("with simple messages on, the check-in is just the habit's name", async () => {
    const t = createTestKit({ hour: 20 });
    await t.message(habits, "add Read");
    await t.message(habits, "simple on");
    expect(t.kit.settings.quickLog).toBe(true);
    await t.schedule(habits, "checkin");
    expect(t.asked[0].question).toBe("Read  🔥 0");
    await t.message(habits, "simple off");
    expect(t.kit.settings.quickLog).toBe(false);
  });

  it("with quick log on, a message that is only a habit's name logs it", async () => {
    const t = createTestKit();
    await t.message(habits, "add go to the gym");
    await t.message(habits, "quick log on");
    expect(t.kit.settings.quickLog).toBe(true);
    await t.message(habits, "Go to  the Gym!");
    expect(t.reactions).toEqual(["👍", "👍", "✅"]);
    const page = (await t.load(habits)) as { quickLog: boolean; habits: { streak: number }[] };
    expect(page.quickLog).toBe(true);
    expect(page.habits[0].streak).toBe(1);
    // Only the exact name: part of it, or a sentence, goes on as before.
    await t.message(habits, "gym");
    expect(t.unsures).toHaveLength(1);
    await t.message(habits, "quick log off");
    await t.message(habits, "go to the gym");
    expect(t.unsures).toHaveLength(2);
    expect(t.sent).toHaveLength(0);
  });

  it("does not add the same habit twice", async () => {
    const t = createTestKit();
    await t.message(habits, "add read");
    await t.message(habits, "add Read");
    expect(Object.keys(t.dump()).filter((k) => k.startsWith("habits/"))).toHaveLength(1);
  });

  it("checks in and logs from a reaction, and undoes when it's removed", async () => {
    const t = createTestKit({ hour: 20 });
    await t.message(habits, "add read");
    await t.schedule(habits, "checkin");
    expect(t.asked).toHaveLength(1);
    expect(t.asked[0]).toMatchObject({ question: "🌱 Did you Read today?  🔥 0", options: ["Yes", "No"], keep: true });
    await t.react(habits, "👍", t.asked[0].ref);
    expect(((await t.load(habits)) as { habits: { streak: number }[] }).habits[0].streak).toBe(1);
    await t.react(habits, null, t.asked[0].ref);
    expect(((await t.load(habits)) as { habits: { streak: number }[] }).habits[0].streak).toBe(0);
  });

  it("acknowledges every reaction with a 👍 and takes it back when theirs is removed", async () => {
    const t = createTestKit({ hour: 20 });
    await t.message(habits, "add read");
    await t.schedule(habits, "checkin");
    await t.react(habits, "✅", t.asked[0].ref);
    await t.react(habits, "❌", t.asked[0].ref);
    await t.react(habits, "😅", t.asked[0].ref);
    await t.react(habits, null, t.asked[0].ref);
    expect(t.reactions).toEqual(["👍", "👍", "👍", "👍", ""]);
  });

  it("❌ means didn't do it: no streak, and the day is closed", async () => {
    const t = createTestKit({ hour: 20 });
    await t.message(habits, "add read");
    await t.schedule(habits, "checkin");
    await t.react(habits, "✅", t.asked[0].ref);
    await t.react(habits, "❌", t.asked[0].ref);
    const load = async () => ((await t.load(habits)) as { habits: { streak: number; total: number }[] }).habits[0];
    expect(await load()).toMatchObject({ streak: 0, total: 0 });
    const ref = t.asked[0].ref as { habitId: string; day: string };
    expect(t.dump()).toHaveProperty([`missed/${ref.habitId}:${ref.day}`]);
    // Not asked again that day.
    await t.schedule(habits, "checkin");
    expect(t.asked).toHaveLength(1);
    // Removing the ❌ reopens the day.
    await t.react(habits, null, t.asked[0].ref);
    expect(t.dump()).not.toHaveProperty([`missed/${ref.habitId}:${ref.day}`]);
    // Logging it later still counts.
    await t.react(habits, "❌", t.asked[0].ref);
    await t.message(habits, "done read");
    expect(await load()).toMatchObject({ streak: 1, total: 1 });
  });

  it("a no reply closes the day too", async () => {
    const t = createTestKit({ hour: 20 });
    await t.message(habits, "add read");
    await t.schedule(habits, "checkin");
    await t.message(habits, "no", t.asked[0].ref);
    await t.schedule(habits, "checkin");
    expect(t.asked).toHaveLength(1);
  });

  it("adds a habit for some days only and asks only on those days", async () => {
    // createTestKit's today is fixed; find its weekday and pick days around it.
    const t = createTestKit({ hour: 20 });
    const wd = new Date(`${t.kit.today}T00:00:00Z`).getUTCDay();
    const names = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
    await t.message(habits, `add gym on ${names[(wd + 1) % 7]} and ${names[(wd + 3) % 7]} at 9pm`);
    await t.message(habits, "add read");
    await t.schedule(habits, "checkin");
    expect(t.asked.map((x) => x.question.match(/Did you (.+?) today/)![1])).toEqual(["Read"]);
    // The day after is one of gym's days: both are due, so they go out as one list to tick.
    await t.message(habits, `days gym ${names[(wd + 1) % 7]}`);
    t.setToday(new Date(Date.parse(`${t.kit.today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10));
    await t.schedule(habits, "checkin");
    expect(t.asked.at(-1)!.multiple).toBe(true);
    expect([...t.asked.at(-1)!.options].sort()).toEqual(["Gym  🔥 0", "Read  🔥 0"]);
    await t.message(habits, "habits");
    expect(t.sent.at(-1)!.text).toMatch(/\*Gym\*.*🌙  📅 (Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/m);
  });

  it("parses days in add and days commands", async () => {
    const t = createTestKit();
    await t.message(habits, "add gym every mon, wed & fri");
    await t.message(habits, "add walk at 7am on weekdays");
    await t.message(habits, "add call mom");
    const rows = () => Object.values(t.dump()).filter((v) => typeof v === "object" && v && "name" in v) as { name: string; days: number[] | null; hour: number | null }[];
    expect(rows().map((r) => [r.name, r.days, r.hour])).toEqual([
      ["Gym", [1, 3, 5], null],
      ["Walk", [1, 2, 3, 4, 5], 7],
      ["Call mom", null, null],
    ]);
    await t.message(habits, "days gym every day");
    await t.message(habits, "days walk weekends");
    expect(rows().map((r) => r.days)).toEqual([null, [0, 6], null]);
    await t.message(habits, "days gym someday");
    expect(t.sent.at(-1)!.text).toContain("days gym mon wed fri");
  });

  it("days off don't break a streak", async () => {
    const t = createTestKit({ hour: 20 });
    await t.message(habits, "add gym");
    const id = Object.keys(t.dump()).find((k) => k.startsWith("habits/"))!.slice(7);
    const today = t.kit.today;
    const day = (n: number) => t.kit.time.shiftDay(today, n);
    const wd = (n: number) => new Date(`${day(n)}T00:00:00Z`).getUTCDay();
    // Due today and 2 days ago; yesterday is off.
    await t.load(habits); // make sure web works before patching
    await t.act(habits, "setHabitDays", { id, days: [wd(0), wd(-2), wd(-4)] });
    await t.act(habits, "setDay", { id, day: day(-4), done: true });
    await t.act(habits, "setDay", { id, day: day(-2), done: true });
    await t.act(habits, "setDay", { id, day: day(0), done: true });
    const h = ((await t.load(habits)) as { habits: { streak: number; best: number; days: number[] }[] }).habits[0];
    expect(h.streak).toBe(3);
    expect(h.best).toBe(3);
    await t.act(habits, "setDay", { id, day: day(-2), done: false });
    expect(((await t.load(habits)) as { habits: { streak: number }[] }).habits[0].streak).toBe(1);
  });

  it("skips habits already done today", async () => {
    const t = createTestKit({ hour: 20 });
    await t.message(habits, "add read");
    await t.message(habits, "done read");
    await t.schedule(habits, "checkin");
    expect(t.asked).toHaveLength(0);
  });

  it("logs from a yes/no reply to a check-in", async () => {
    const t = createTestKit({ hour: 20 });
    await t.message(habits, "add read");
    await t.schedule(habits, "checkin");
    await t.message(habits, "yes", t.asked[0].ref);
    expect(t.reactions.at(-1)).toBe("✅");
    await t.message(habits, "no", t.asked[0].ref);
    expect(((await t.load(habits)) as { habits: { streak: number }[] }).habits[0].streak).toBe(0);
  });

  it("asks about morning habits at 6am and the rest at 8pm, and at no hour outside their window", async () => {
    const t = createTestKit();
    await t.message(habits, "add meditate at 7am");
    await t.message(habits, "add read");
    const asked = () => t.asked.map((s) => s.question.match(/Did you (.+?) today/)![1]);
    // Each check-in may go up to 3 hours after its hour (6 to 9, 20 to 23); never before it.
    for (const hour of [5, 10, 12, 19]) {
      t.setHour(hour);
      await t.schedule(habits, "checkin");
    }
    expect(asked()).toEqual([]);
    t.setHour(6);
    await t.schedule(habits, "checkin");
    expect(asked()).toEqual(["Meditate"]);
    t.setHour(20);
    await t.schedule(habits, "checkin");
    expect(asked()).toEqual(["Meditate", "Read"]);
    await t.message(habits, "time read morning");
    await t.message(habits, "time meditate default");
    const page = (await t.load(habits)) as { habits: { name: string; hour: number | null }[] };
    expect(page.habits.map((h) => [h.name, h.hour])).toEqual([["Meditate", null], ["Read", 6]]);
    await t.message(habits, "habits");
    expect(t.sent.at(-1)!.text).toContain("*Read*  🌅");
    await t.message(habits, "time read evening");
    await t.message(habits, "add stretch in the morning");
    expect(((await t.load(habits)) as typeof page).habits.map((h) => [h.name, h.hour]).sort()).toEqual([["Meditate", null], ["Read", 20], ["Stretch", 6]]);
  });

  it("puts every habit of a check-in in one poll, and a tick logs it", async () => {
    const t = createTestKit({ hour: 20 });
    for (const name of ["meditate", "read", "gym"]) await t.message(habits, `add ${name}`);
    await t.message(habits, "done gym");
    t.reactions.length = 0;
    await t.schedule(habits, "checkin");
    // One poll. Gym is done already, so it isn't on it.
    expect(t.asked).toHaveLength(1);
    const q = t.asked[0];
    expect(q).toMatchObject({ question: "🌱 Evening habits. Tick the ones you did today.", options: ["Meditate  🔥 0", "Read  🔥 0"], multiple: true, keep: true, group: null });
    const [meditate, read, gym] = habitRows(t);
    const logged = () => Object.keys(t.dump()).filter((k) => k.startsWith("logs/")).sort();
    await t.answer(habits, q.ref, [0, 1]);
    expect(t.reactions).toEqual(["👍"]);
    expect(logged()).toEqual([`logs/${gym.id}:${t.kit.today}`, `logs/${meditate.id}:${t.kit.today}`, `logs/${read.id}:${t.kit.today}`].sort());
    // Taking a tick back is no answer for that habit. Nothing is marked as missed, and no second 👍.
    await t.answer(habits, q.ref, [1]);
    expect(logged()).not.toContain(`logs/${meditate.id}:${t.kit.today}`);
    expect(Object.keys(t.dump()).filter((k) => k.startsWith("missed/"))).toEqual([]);
    expect(t.reactions).toEqual(["👍"]);
    expect(t.sent).toEqual([]);
    // A habit logged another way isn't undone by a tick on a different one.
    await t.message(habits, "done meditate");
    await t.answer(habits, q.ref, []);
    expect(logged()).toEqual([`logs/${gym.id}:${t.kit.today}`, `logs/${meditate.id}:${t.kit.today}`].sort());
  });

  it("closes a check-in's poll when the next day's goes out, and sends it once a day", async () => {
    const t = createTestKit({ today: "2026-11-14", hour: 20 });
    await t.message(habits, "add meditate");
    await t.message(habits, "add read");
    await t.schedule(habits, "checkin");
    await t.schedule(habits, "checkin");
    expect(t.asked).toHaveLength(1);
    // The morning check-in has nothing in it, and leaves the evening poll alone.
    t.setToday("2026-11-15");
    t.setHour(6);
    await t.schedule(habits, "checkin");
    expect(t.asked[0].open).toBe(true);
    await t.answer(habits, t.asked[0].ref, [0]);
    expect(Object.keys(t.dump()).filter((k) => k.startsWith("logs/"))).toEqual([`logs/${habitRows(t)[0].id}:2026-11-14`]);
    t.setHour(20);
    await t.schedule(habits, "checkin");
    expect(t.asked.map((a) => a.open)).toEqual([false, true]);
  });

  it("in good time: a poll takes ticks for a week, and a late tick counts for its own day", async () => {
    const t = createTestKit({ today: "2026-11-14", hour: 20 });
    await t.message(habits, "add meditate");
    await t.message(habits, "add read");
    await t.message(habits, "In good time.");
    expect(t.kit.settings.lateTicks).toBe(true);
    expect(((await t.load(habits)) as { lateTicks: boolean }).lateTicks).toBe(true);
    const evening = async (day: string) => {
      t.setToday(day);
      t.setHour(20);
      await t.schedule(habits, "checkin");
    };
    await t.schedule(habits, "checkin");
    for (const d of ["15", "16", "17", "18", "19", "20", "21"]) await evening(`2026-11-${d}`);
    // Each names its day, as several are open at once.
    expect(t.asked[0].question).toBe("🌱 Evening habits, Sat 14 Nov. Tick the ones you did.");
    // The 14th's poll is still open a week on, with every one after it.
    expect(t.asked.map((a) => a.open)).toEqual(Array(8).fill(true));
    // Ticked late, on the 21st: both days logged, and the streak runs unbroken.
    await t.answer(habits, t.asked[0].ref, [0, 1]);
    await t.answer(habits, t.asked[1].ref, [0, 1]);
    const id = habitRows(t)[0].id;
    expect(Object.keys(t.dump()).filter((k) => k.startsWith(`logs/${id}:`))).toEqual([`logs/${id}:2026-11-14`, `logs/${id}:2026-11-15`]);
    // The next day the 14th's poll closes; the 15th's stays.
    await evening("2026-11-22");
    expect(t.asked.map((a) => a.open)).toEqual([false, ...Array(8).fill(true)]);
  });

  it("on the dot, the default, closes every earlier poll at the next check-in", async () => {
    const t = createTestKit({ today: "2026-11-14", hour: 20 });
    await t.message(habits, "add meditate");
    await t.message(habits, "add read");
    expect(((await t.load(habits)) as { lateTicks: boolean }).lateTicks).toBe(false);
    await t.message(habits, "in good time");
    await t.schedule(habits, "checkin");
    t.setToday("2026-11-15");
    await t.schedule(habits, "checkin");
    expect(t.asked.map((a) => a.open)).toEqual([true, true]);
    await t.message(habits, "on the dot");
    expect(t.kit.settings.lateTicks).toBe(false);
    t.setToday("2026-11-16");
    await t.schedule(habits, "checkin");
    expect(t.asked.map((a) => a.open)).toEqual([false, false, true]);
    // And from the page.
    await t.act(habits, "setLateTicks", { on: true });
    expect(t.kit.settings.lateTicks).toBe(true);
  });

  it("moves a check-in to the hour its person usually answers, once that is seen on five days", async () => {
    const t = createTestKit({ today: "2026-11-01", hour: 20 });
    await t.message(habits, "add meditate");
    await t.message(habits, "add read");
    const sentAt: number[] = [];
    const day = async (n: number, answerAt: number | null) => {
      t.setToday(`2026-11-${String(n).padStart(2, "0")}`);
      for (let hour = 18; hour <= 23; hour++) {
        t.setHour(hour);
        const before = t.asked.length;
        await t.schedule(habits, "checkin");
        if (t.asked.length > before) sentAt.push(hour);
        if (hour === answerAt) await t.answer(habits, t.asked.at(-1)!.ref, [0]);
      }
    };
    // Four days answered at 10pm: not enough yet, it still comes at 8pm.
    for (let n = 1; n <= 4; n++) await day(n, 22);
    await day(5, 22);
    expect(sentAt).toEqual([20, 20, 20, 20, 20]);
    // From the sixth day it comes at 10pm. An answer at 11pm is outside the evening and isn't learned from.
    await day(6, 23);
    await day(7, 22);
    expect(sentAt.slice(5)).toEqual([22, 22]);
    await t.message(habits, "habits");
    expect(t.sent.at(-1)!.text).toContain("at 10pm about evening ones");
    // With a friend taking part it is everyone's poll, and goes back to the set hour.
    await t.message(habits, "join meditate", null, null, { id: "avni", name: "Avni", owner: false, profile: true });
    await day(8, null);
    expect(sentAt.at(-1)).toBe(20);
  });

  it("splits more than twelve habits over polls of even size", async () => {
    const t = createTestKit({ hour: 20 });
    for (let i = 1; i <= 13; i++) await t.message(habits, `add habit ${i}`);
    await t.schedule(habits, "checkin");
    expect(t.asked.map((a) => [a.question, a.options.length])).toEqual([
      ["🌱 Evening habits. Tick the ones you did today. (1 of 2)", 7],
      ["🌱 Evening habits. Tick the ones you did today. (2 of 2)", 6],
    ]);
    await t.answer(habits, t.asked[1].ref, [0]);
    const ticked = habitRows(t).find((h) => `${h.name}  🔥 0` === t.asked[1].options[0])!;
    expect(Object.keys(t.dump()).filter((k) => k.startsWith("logs/"))).toEqual([`logs/${ticked.id}:${t.kit.today}`]);
  });

  it("changes and turns off the default time", async () => {
    const t = createTestKit();
    await t.message(habits, "time 10pm");
    expect(t.kit.settings.checkinHour).toBe(22);
    await t.message(habits, "time off");
    expect(t.kit.settings.checkinHour).toBe(null);
    await t.message(habits, "add read");
    t.setHour(21);
    await t.schedule(habits, "checkin");
    expect(t.asked).toHaveLength(0);
  });

  it("web actions: create, setDay, rename, archive, refuses future days", async () => {
    const t = createTestKit();
    const id = (await t.act(habits, "create", { name: "walk" })) as string;
    await t.act(habits, "setDay", { id, day: "2026-11-14", done: true });
    await t.act(habits, "setDay", { id, day: "2026-11-15", done: true });
    await t.act(habits, "rename", { id, name: "evening walk" });
    const page = (await t.load(habits)) as { habits: { name: string; streak: number; best: number }[] };
    expect(page.habits[0]).toMatchObject({ name: "Evening walk", streak: 2, best: 2 });
    await expect(t.act(habits, "setDay", { id, day: "2026-11-16", done: true })).rejects.toThrow();
    await t.act(habits, "archive", { id });
    const after = (await t.load(habits)) as { habits: unknown[] };
    expect(after.habits).toHaveLength(0);
  });

  it("help answers in words; unknown messages go to Zelfred with a help fallback", async () => {
    const t = createTestKit();
    await t.message(habits, "help");
    expect(t.sent[0].text).toBe(habits.help);
    await t.message(habits, "what is this");
    expect(t.sent).toHaveLength(1);
    expect(t.unsures[0]).toContain("help");
  });

  it("upgrading from 1.0.0 keeps existing habits working", async () => {
    const t = createTestKit({ hour: 20 });
    await t.kit.store.put("habits", "old1", { name: "Stretch", createdDay: "2026-11-01", archived: false }, 1);
    await t.upgrade(habits, "1.0.0");
    await t.schedule(habits, "checkin");
    expect(t.asked[0].question).toContain("Stretch");
  });
});

describe("habits: unclear messages", () => {
  it("hands what it can't read to Zelfred with a fallback, instead of answering", async () => {
    const t = createTestKit();
    await t.message(habits, "I want to start going to the gym on mondays and thursdays");
    expect(t.sent).toHaveLength(0);
    expect(t.unsures).toEqual(["I didn't get that. Send _help_ to see what I can do."]);
  });

  it.each([
    ["I want to start going to the gym on mondays and thursdays", "Gym", [1, 4], null],
    ["can you track reading every day at 10pm", "Reading", null, 22],
    ["start a habit of meditation in the morning at 7", "Meditation", null, 7],
    ["I'd like to run on weekends", "Run", [0, 6], null],
    ["new habit: drink 8 glasses of water", "Drink 8 glasses of water", null, null],
    ["yoga tue, thu and sat at 6:30am", "Yoga", [2, 4, 6], 6],
    ["can you also track reading every day at 10pm", "Reading", null, 22],
    ["and just add stretching on weekdays", "Stretching", [1, 2, 3, 4, 5], null],
  ])("add_habit: %s", async (text, name, days, hour) => {
    const t = createTestKit();
    await t.intent(habits, text, "add_habit");
    expect(habitRows(t).map((h) => [h.name, h.days, h.hour])).toEqual([[name, days, hour]]);
    expect(t.reactions).toEqual(["👍"]);
  });

  it("asks for a name when there is none", async () => {
    const t = createTestKit();
    await t.intent(habits, "I want to start a new habit", "add_habit");
    expect(habitRows(t)).toHaveLength(0);
    expect(t.sent.at(-1)!.text).toContain("What should I call it?");
  });

  it("acts on one habit, by the model's target or by name in the text", async () => {
    const t = createTestKit({ hour: 20 });
    await t.message(habits, "add gym");
    await t.message(habits, "add read");
    const [gym, read] = habitRows(t);
    expect(await t.targets(habits)).toEqual({ [gym.id]: "Gym", [read.id]: "Read" });

    await t.intent(habits, "finished my workout", "log_done", gym.id);
    expect(t.reactions.at(-1)).toBe("✅");
    expect(t.dump()).toHaveProperty([`logs/${gym.id}:${t.kit.today}`]);

    await t.intent(habits, "oops I didn't actually do gym", "undo_done");
    expect(t.dump()).not.toHaveProperty([`logs/${gym.id}:${t.kit.today}`]);

    await t.intent(habits, "skipped reading today", "missed", read.id);
    expect(t.dump()).toHaveProperty([`missed/${read.id}:${t.kit.today}`]);

    await t.intent(habits, "move gym to tuesdays and fridays", "set_days", gym.id);
    await t.intent(habits, "remind me about read at 8 in the morning... 8am", "set_time", read.id);
    expect(habitRows(t).map((h) => [h.name, h.days, h.hour])).toEqual([
      ["Gym", [2, 5], null],
      ["Read", null, 8],
    ]);

    await t.intent(habits, "I'm done with the gym thing, stop asking", "remove_habit", gym.id);
    expect(habitRows(t)[0].archived).toBe(true);
  });

  it("asks which habit or which days when the text doesn't say", async () => {
    const t = createTestKit();
    await t.message(habits, "add gym");
    await t.message(habits, "add read");
    await t.intent(habits, "I did it", "log_done");
    expect(t.sent.at(-1)!.text).toBe("Which habit? Send _habits_ to see them.");
    const [gym] = habitRows(t);
    await t.intent(habits, "change the days for gym", "set_days", gym.id);
    expect(t.sent.at(-1)!.text).toContain("days gym mon wed fri");
  });

  it("default time, list and help", async () => {
    const t = createTestKit();
    await t.intent(habits, "please check in with me at 8pm instead", "default_time");
    expect(t.kit.settings.checkinHour).toBe(20);
    await t.intent(habits, "stop the nightly messages", "default_time");
    expect(t.kit.settings.checkinHour).toBe(null);
    await t.intent(habits, "how am I doing", "list");
    expect(t.sent.at(-1)!.text).toContain("No habits yet");
    await t.intent(habits, "what can you do", "help");
    expect(t.sent.at(-1)!.text).toContain("*Habits*");
  });
});

describe("check-in polls", () => {
  const streakOf = async (t: ReturnType<typeof createTestKit>) => ((await t.load(habits)) as { habits: { streak: number }[] }).habits[0].streak;

  it("logs Yes and No from the poll, and the answer can be changed while it stays", async () => {
    const t = createTestKit({ hour: 20 });
    await t.message(habits, "add read");
    t.reactions.length = 0;
    await t.schedule(habits, "checkin");
    const ref = t.asked[0].ref as { habitId: string; day: string };
    await t.answer(habits, ref, 0);
    expect(await streakOf(t)).toBe(1);
    expect(t.reactions).toEqual(["👍"]);
    await t.answer(habits, ref, 1);
    expect(await streakOf(t)).toBe(0);
    expect(t.dump()).toHaveProperty([`missed/${ref.habitId}:${ref.day}`]);
    await t.answer(habits, ref, 0);
    expect(await streakOf(t)).toBe(1);
    // One 👍 for the first answer; changes are quiet. No confirm line: the poll shows it.
    expect(t.reactions).toEqual(["👍"]);
    expect(t.sent).toEqual([]);
    expect(t.asked[0].open).toBe(true);
  });

  it("shows the streak in the question", async () => {
    const t = createTestKit({ today: "2026-11-14", hour: 20 });
    await t.message(habits, "add read");
    await t.message(habits, "done read");
    t.setToday("2026-11-15");
    await t.schedule(habits, "checkin");
    expect(t.asked[0].question).toBe("🌱 Did you Read today?  🔥 1");
    await t.message(habits, "simple on");
    t.setToday("2026-11-16");
    await t.message(habits, "done read");
    t.setToday("2026-11-17");
    await t.schedule(habits, "checkin");
    expect(t.asked.at(-1)!.question).toBe("Read  🔥 1");
  });

  it("closes a habit's earlier check-in when its next one goes out", async () => {
    const t = createTestKit({ today: "2026-11-14", hour: 20 });
    await t.message(habits, "add read");
    await t.schedule(habits, "checkin");
    const first = t.asked[0].ref;
    t.setToday("2026-11-15");
    await t.schedule(habits, "checkin");
    expect(t.asked.map((a) => a.open)).toEqual([false, true]);
    await expect(t.answer(habits, first, 0)).rejects.toThrow(/no open question/);
    await t.answer(habits, t.asked[1].ref, 0);
    expect(Object.keys(t.dump()).filter((k) => k.startsWith("logs/"))).toEqual([`logs/${(first as { habitId: string }).habitId}:2026-11-15`]);
  });

  it("with delete polls on, the answer settles it and a line says what was chosen", async () => {
    const t = createTestKit({ hour: 20 });
    await t.message(habits, "add read");
    await t.message(habits, "delete polls on");
    expect(t.kit.settings.deletePolls).toBe(true);
    expect(((await t.load(habits)) as { deletePolls: boolean }).deletePolls).toBe(true);
    t.reactions.length = 0;
    await t.schedule(habits, "checkin");
    expect(t.asked[0].keep).toBe(false);
    await t.answer(habits, t.asked[0].ref, 0);
    expect(t.sent.at(-1)!.text).toBe("*Read*: Yes");
    expect(t.asked[0].open).toBe(false);
    expect(t.reactions).toEqual([]);
    expect(await streakOf(t)).toBe(1);
    await t.message(habits, "delete polls off");
    expect(t.kit.settings.deletePolls).toBe(false);
    await t.act(habits, "setDeletePolls", { on: true });
    expect(t.kit.settings.deletePolls).toBe(true);
  });

  it("ignores an answer whose ref isn't a check-in's", async () => {
    const t = createTestKit({ hour: 20 });
    await t.message(habits, "add read");
    t.kit.ask("Other?", ["Yes", "No"], { ref: { other: 1 } });
    await t.answer(habits, { other: 1 }, 0);
    expect(await streakOf(t)).toBe(0);
  });
});

describe("a check-in missed by a clock change", () => {
  // The test kit cannot move the person's zone between two events, so these tests move the
  // local hour and day by hand: what a flight east or west does to the clock the plugin reads.
  it("goes up to 3 hours after its hour, the same day, and only once in that window", async () => {
    const t = createTestKit({ hour: 5 });
    await t.message(habits, "add read");
    await t.schedule(habits, "checkin");
    expect(t.asked).toHaveLength(0);
    // Flying east: the clock jumps from 19 past 20, and the first tick of the day is at 22.
    t.setHour(22);
    await t.schedule(habits, "checkin");
    expect(t.asked).toHaveLength(1);
    t.setHour(23);
    await t.schedule(habits, "checkin");
    expect(t.asked).toHaveLength(1);
  });

  it("is sent at hour+2 but not at hour+4", async () => {
    // 8pm plus 2.
    const late = createTestKit({ hour: 22 });
    await late.message(habits, "add read");
    await late.schedule(habits, "checkin");
    expect(late.asked).toHaveLength(1);
    // 6am plus 4: the morning window has closed.
    const later = createTestKit({ hour: 10 });
    await later.message(habits, "add stretch in the morning");
    await later.schedule(habits, "checkin");
    expect(later.asked).toHaveLength(0);
  });

  it("goes once a day even when the clock goes back over its hour", async () => {
    const t = createTestKit({ hour: 20 });
    await t.message(habits, "add read");
    await t.schedule(habits, "checkin");
    // Flying west: 21 becomes 18, and 20 comes round again the same day.
    for (const hour of [21, 18, 20, 21]) {
      t.setHour(hour);
      await t.schedule(habits, "checkin");
    }
    expect(t.asked).toHaveLength(1);
  });

  it("sends nothing while the day it was last sent is ahead of today", async () => {
    const t = createTestKit({ today: "2026-11-16", hour: 6 });
    await t.message(habits, "add stretch in the morning");
    await t.schedule(habits, "checkin");
    expect(t.asked).toHaveLength(1);
    // Flying west over midnight: the next morning's check-in went, then the date goes back.
    t.setToday("2026-11-15");
    for (const hour of [6, 7, 8, 9]) {
      t.setHour(hour);
      await t.schedule(habits, "checkin");
    }
    expect(t.asked).toHaveLength(1);
    t.setToday("2026-11-17");
    t.setHour(6);
    await t.schedule(habits, "checkin");
    expect(t.asked).toHaveLength(2);
  });
});
