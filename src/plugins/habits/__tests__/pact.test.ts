import { describe, expect, it } from "vitest";
import { createTestKit } from "../../../testing";
import habits from "../index";
import { samePoll } from "../pact";

type T = ReturnType<typeof createTestKit>;
const P = "gym-buddies";
const avni = { id: "avni", name: "Avni Rao", owner: false, profile: false };
const ravi = { id: "ravi", name: "Ravi", owner: false, profile: true };

async function pact(t: T) {
  await t.message(habits, "new pact Gym Buddies");
  await t.message(habits, "add gym", null, P);
  t.sent.length = 0;
  t.reactions.length = 0;
}
const checkin = (t: T) => t.asked.filter((a) => (a.ref as { habitId?: string })?.habitId).at(-1)!;
const offer = (t: T, id: string) => t.asked.find((a) => (a.ref as { offer?: string })?.offer === id);
const web = async (t: T) => ((await t.load(habits)) as unknown as { groups: { key: string; name: string; closed: boolean; habits: { name: string; together: number; people: { id: string; name: string | null; streak: number }[] }[] }[] }).groups;

describe("a group the person already had", () => {
  it("becomes a habit group with its own name, and stops when they choose something else", async () => {
    const t = createTestKit({ hour: 20 });
    await t.group(habits, "joined", "x-fam", "Family");
    expect(t.sent.at(-1)).toMatchObject({ group: "x-fam" });
    expect(t.sent.at(-1)!.text).toContain("keeping habits in this group");
    await t.message(habits, "add walk", avni, "x-fam");
    expect((await web(t))[0]).toMatchObject({ key: "x-fam", name: "Family", closed: false, habits: [{ name: "Walk" }] });
    await t.message(habits, "pacts");
    expect(t.sent.at(-1)!.text).toContain("*Family*: 1 habit");
    await t.group(habits, "left", "x-fam", "Family");
    expect((await web(t)).find((g) => g.key === "x-fam")).toMatchObject({ closed: true });
    await t.schedule(habits, "checkin");
    expect(t.asked.filter((a) => a.group === "x-fam")).toHaveLength(0);
  });

  it("can be closed by its name", async () => {
    const t = createTestKit();
    await t.group(habits, "joined", "x-fam", "Family");
    await t.message(habits, "close group family");
    expect(t.sent.at(-1)!.text).toContain("*Family* is closed");
    expect(t.groups.has("x-fam")).toBe(false);
  });
});

describe("starting a pact", () => {
  it("makes a group for it, and a habit added there belongs to the pact, not the private list", async () => {
    const t = createTestKit({ hour: 20 });
    await t.message(habits, "new pact Gym Buddies");
    expect(t.groups.get(P)).toMatchObject({ name: "🌱 Gym Buddies" });
    expect(t.sent.at(-1)!.text).toContain("called *Gym Buddies*");
    await t.message(habits, "add gym", null, P);
    expect(t.reactions.at(-1)).toBe("👍");
    expect(Object.keys(t.dump()).filter((k) => k.startsWith("habits/"))).toHaveLength(0);
    expect((await web(t))[0]).toMatchObject({ key: P, name: "Gym Buddies", habits: [{ name: "Gym", people: [{ id: "owner" }] }] });
  });

  it("lists and closes pacts, and refuses a second of the same name", async () => {
    const t = createTestKit();
    await t.message(habits, "pacts");
    expect(t.sent.at(-1)!.text).toMatch(/You have one Habits group, this one/);
    await t.message(habits, "new pact Gym Buddies");
    await t.message(habits, "start a pact called gym buddies");
    expect(t.sent.at(-1)!.text).toMatch(/already have a group/);
    await t.message(habits, "pacts");
    expect(t.sent.at(-1)!.text).toContain("*Gym Buddies*: 0 habits");
    await t.message(habits, "close pact gym buddies");
    expect(t.groups.has(P)).toBe(false);
    await t.message(habits, "close group nope");
    expect(t.sent.at(-1)!.text).toMatch(/don't have a group/);
    // The plain word works as well as the old one.
    await t.message(habits, "new group Study");
    expect(t.groups.has("study")).toBe(true);
    await t.message(habits, "groups");
    expect(t.sent.at(-1)!.text).toContain("🌱 *Study*: 0 habits");
  });

  it("a friend can add a habit in the main group, as their own", async () => {
    const t = createTestKit({ hour: 20 });
    await t.message(habits, "add read");
    await t.message(habits, "add yoga at 7am", null, null, ravi);
    expect(t.reactions.at(-1)).toBe("👍");
    // It isn't one of the owner's habits, and the owner isn't doing it.
    expect(Object.keys(t.dump()).filter((k) => k.startsWith("habits/"))).toHaveLength(1);
    const main = (await web(t)).find((g) => g.key === null)!;
    expect(main.habits).toMatchObject([{ name: "Yoga", people: [{ id: "ravi" }] }]);
    await t.message(habits, "habits");
    expect(t.sent.at(-1)!.text).toContain("2. *Yoga*");
    // The owner can take it up, and can stop it; the friend can't touch the owner's own.
    await t.message(habits, "done yoga");
    expect((await web(t)).find((g) => g.key === null)!.habits[0].people.map((p) => p.id).sort()).toEqual(["owner", "ravi"]);
    // "stop" stops it for whoever says it. The friend stopping the owner's habit only steps out of it.
    await t.message(habits, "done read", null, null, ravi);
    await t.message(habits, "stop read", null, null, ravi);
    expect(t.reactions.at(-1)).toBe("👍");
    expect(Object.keys(t.dump()).filter((k) => k.startsWith("habits/"))).toHaveLength(1);
    // Ravi is left doing only the habit he added.
    expect(Object.keys(t.dump()).filter((k) => k.startsWith("pjoins/") && k.endsWith(":ravi"))).toHaveLength(1);
    await t.message(habits, "time read 6am", null, null, ravi);
    expect(t.sent.at(-1)!.text).toBe("*Read* is Test's habit, so only they can change when it's asked.");
    // The owner stops Yoga for themselves; Ravi still does it, so it goes on.
    await t.message(habits, "stop yoga");
    expect((await web(t)).find((g) => g.key === null)!.habits[0].people.map((p) => p.id)).toEqual(["ravi"]);
    // When the last person doing it stops, the habit itself is stopped.
    await t.message(habits, "stop yoga", null, null, ravi);
    expect((await web(t)).find((g) => g.key === null)).toBeUndefined();
    // Adding one that is already there means doing it too.
    await t.message(habits, "add read", null, null, ravi);
    expect(Object.keys(t.dump()).filter((k) => k.startsWith("pjoins/"))).toContain(Object.keys(t.dump()).find((k) => k.startsWith("pjoins/") && k.endsWith(":ravi") && !k.includes("yoga")));
  });

  it("asks about a friend's habit in the main group every day", async () => {
    const t = createTestKit({ hour: 6 });
    await t.message(habits, "add yoga at 7am", null, null, ravi);
    await t.schedule(habits, "checkin");
    const q = t.asked.at(-1)!;
    expect(q).toMatchObject({ question: "🌱 Did you Yoga today?  Ravi 🔥 0", group: null, keep: true });
    await t.answer(habits, q.ref, 0, ravi);
    expect((await web(t))[0].habits[0].people[0].streak).toBe(1);
  });
});

describe("checking in together", () => {
  it("asks once for the whole group with a poll that stays, and posts nothing per answer", async () => {
    const t = createTestKit({ hour: 20 });
    await pact(t);
    await t.schedule(habits, "checkin");
    const q = checkin(t);
    expect(q).toMatchObject({ question: "🌱 Did you Gym today?  Test 🔥 0", options: ["Yes", "No"], group: P, keep: true });
    await t.answer(habits, q.ref, 0);
    await t.answer(habits, q.ref, 0, ravi);
    expect(t.sent).toEqual([]);
    expect(t.reactions).toEqual([]);
    const [gym] = (await web(t))[0].habits;
    expect(gym.people.map((p) => [p.id, p.streak])).toEqual([["ravi", 1], ["owner", 1]]);
    expect(gym.together).toBe(1);
  });

  const days = async (t: T, list: string[]) => {
    for (const day of list) {
      t.setToday(day);
      await t.schedule(habits, "checkin");
    }
    return t.asked.filter((a) => (a.ref as { habitId?: string })?.habitId);
  };
  const ravisDays = (t: T) => Object.keys(t.dump()).filter((k) => k.startsWith("plogs/") && k.includes(":ravi:"));

  it("patient, said by the owner in the group: everyone who never picked follows, and a tick 3 days late counts for its day", async () => {
    const t = createTestKit({ today: "2026-11-10", hour: 20 });
    await pact(t);
    await t.message(habits, "patient", null, P);
    expect(t.kit.settings.lateTicks).toBe(true);
    expect(t.reactions).toEqual(["👍"]);
    const polls = await days(t, ["2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13"]);
    expect(polls.map((a) => a.open)).toEqual([true, true, true, true]);
    // Each names its day, as several are open at once.
    expect(polls[0].question).toBe("🌱 Did you Gym on Tue 10 Nov?  Test 🔥 0");
    await t.answer(habits, polls[0].ref, 0, ravi);
    expect(ravisDays(t)).toEqual([expect.stringMatching(/:ravi:2026-11-10$/)]);
  });

  it("punctual for everyone: an earlier poll closes, and a tick on it never reaches the app", async () => {
    const t = createTestKit({ today: "2026-11-10", hour: 20 });
    await pact(t);
    const polls = await days(t, ["2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13"]);
    expect(polls.map((a) => a.open)).toEqual([false, false, false, true]);
    expect(polls[0].question).toBe("🌱 Did you Gym today?  Test 🔥 0");
    await expect(t.answer(habits, polls[0].ref, 0, ravi)).rejects.toThrow(/no open question/);
    expect(ravisDays(t)).toEqual([]);
  });

  it("each person picks their own: a patient friend keeps the polls open, and the punctual owner's late ticks aren't counted, said once a day", async () => {
    const t = createTestKit({ today: "2026-11-10", hour: 20 });
    await pact(t);
    await t.schedule(habits, "checkin");
    // Ravi takes part, then picks patient: theirs alone, the owner's setting is unchanged.
    await t.answer(habits, checkin(t).ref, 0, ravi);
    await t.message(habits, "Patient", null, P, ravi);
    expect(t.kit.settings.lateTicks).toBe(false);
    expect(t.reactions).toEqual(["👍"]);
    const polls = await days(t, ["2026-11-11", "2026-11-12", "2026-11-13"]);
    expect(polls.map((a) => a.open)).toEqual([true, true, true, true]);
    await t.answer(habits, polls[1].ref, 0, ravi);
    expect(ravisDays(t)).toEqual([expect.stringMatching(/:ravi:2026-11-10$/), expect.stringMatching(/:ravi:2026-11-11$/)]);
    t.sent.length = 0;
    await t.answer(habits, polls[1].ref, 0);
    await t.answer(habits, polls[2].ref, 0);
    expect(Object.keys(t.dump()).filter((k) => k.startsWith("plogs/") && k.includes(":owner:"))).toEqual([]);
    // Once a day, however many earlier polls.
    expect(t.sent.map((m) => m.text)).toEqual(["Test, you're punctual, so Wed 11 Nov closed for you when the next poll came. I haven't counted that tick."]);
    // Today's poll takes the owner's tick as always.
    await t.answer(habits, polls[3].ref, 0);
    expect(t.sent).toHaveLength(1);
    expect(Object.keys(t.dump()).filter((k) => k.startsWith("plogs/") && k.includes(":owner:"))).toEqual([expect.stringMatching(/2026-11-13$/)]);
  });

  it("a patient friend in one group keeps only that group's polls open", async () => {
    const t = createTestKit({ today: "2026-11-10", hour: 20 });
    await pact(t);
    await t.message(habits, "add read");
    await t.schedule(habits, "checkin");
    await t.answer(habits, checkin(t).ref, 0, ravi);
    await t.message(habits, "patient", null, P, ravi);
    t.setToday("2026-11-11");
    await t.schedule(habits, "checkin");
    const own = t.asked.filter((a) => !a.group);
    expect(own.map((a) => a.open)).toEqual([false, true]);
    expect(own[1].question).toBe("🌱 Did you Read today?  🔥 0");
  });

  it("a friend's own pick stays when the owner changes theirs, until the friend changes it", async () => {
    const t = createTestKit({ today: "2026-11-10", hour: 20 });
    await pact(t);
    await t.message(habits, "punctual", null, P, ravi);
    await t.message(habits, "patient", null, P);
    const polls = await days(t, ["2026-11-10", "2026-11-11"]);
    expect(polls.map((a) => a.open)).toEqual([true, true]);
    t.sent.length = 0;
    await t.answer(habits, polls[0].ref, 0, ravi);
    expect(ravisDays(t)).toEqual([]);
    expect(t.sent.map((m) => m.text)).toEqual(["Ravi, you're punctual, so Tue 10 Nov closed for you when the next poll came. I haven't counted that tick."]);
    // The owner going back and forth doesn't move it.
    await t.message(habits, "punctual", null, P);
    await t.message(habits, "patient", null, P);
    await t.answer(habits, polls[0].ref, 1, ravi);
    expect(ravisDays(t)).toEqual([]);
    // Ravi's own word does.
    await t.message(habits, "patient", null, P, ravi);
    await t.answer(habits, polls[0].ref, 0, ravi);
    expect(ravisDays(t)).toEqual([expect.stringMatching(/:ravi:2026-11-10$/)]);
  });

  it("the together streak needs everyone, and a No breaks it", async () => {
    const t = createTestKit({ today: "2026-11-10", hour: 20 });
    await pact(t);
    for (const [day, raviSays] of [["2026-11-10", 0], ["2026-11-11", 0], ["2026-11-12", 1], ["2026-11-13", 0]] as const) {
      t.setToday(day);
      await t.schedule(habits, "checkin");
      await t.answer(habits, checkin(t).ref, 0);
      await t.answer(habits, checkin(t).ref, raviSays, ravi);
    }
    const [gym] = (await web(t))[0].habits;
    expect(gym.together).toBe(1);
    expect(gym.people.find((p) => p.id === "owner")!.streak).toBe(4);
    expect(gym.people.find((p) => p.id === "ravi")!.streak).toBe(1);
    // The next poll carries the standings, so nothing extra is sent.
    t.setToday("2026-11-14");
    await t.schedule(habits, "checkin");
    expect(checkin(t).question).toBe("🌱 Did you Gym today?  Together 🔥 1 · Test 🔥 4 · Ravi 🔥 1");
  });

  it("closes yesterday's poll when today's goes out, and an answer can change until then", async () => {
    const t = createTestKit({ today: "2026-11-10", hour: 20 });
    await pact(t);
    await t.schedule(habits, "checkin");
    const first = checkin(t);
    await t.answer(habits, first.ref, 0);
    await t.answer(habits, first.ref, 1);
    expect((await web(t))[0].habits[0].people[0].streak).toBe(0);
    t.setToday("2026-11-11");
    await t.schedule(habits, "checkin");
    expect(first.open).toBe(false);
    await expect(t.answer(habits, first.ref, 0)).rejects.toThrow(/no open question/);
  });

  it("someone silent for a week stops holding the together streak back", async () => {
    const t = createTestKit({ today: "2026-11-01", hour: 20 });
    await pact(t);
    await t.schedule(habits, "checkin");
    await t.answer(habits, checkin(t).ref, 0);
    await t.answer(habits, checkin(t).ref, 0, ravi);
    for (let d = 2; d <= 12; d++) {
      t.setToday(`2026-11-${String(d).padStart(2, "0")}`);
      await t.schedule(habits, "checkin");
      await t.answer(habits, checkin(t).ref, 0);
    }
    expect((await web(t))[0].habits[0].together).toBeGreaterThanOrEqual(3);
  });

  it("asks nothing for a closed pact or a stopped habit", async () => {
    const t = createTestKit({ hour: 20 });
    await pact(t);
    await t.message(habits, "stop gym", null, P);
    await t.schedule(habits, "checkin");
    expect(t.asked).toHaveLength(0);
  });
});

describe("a friend without a profile", () => {
  it("is counted from their first answer, and offered a profile once", async () => {
    const t = createTestKit({ hour: 20 });
    await pact(t);
    await t.schedule(habits, "checkin");
    await t.answer(habits, checkin(t).ref, 0, avni);
    const o = offer(t, "avni")!;
    expect(o.question).toBe("Good start Avni. Let me create an account for you, so you can join the streak race too. Just vote Yes and I'll set it all up.");
    expect(o).toMatchObject({ intro: null, mention: null });
    expect(o).toMatchObject({ options: ["Yes", "Not now"], group: P, keep: false });
    // Counted already: the streak doesn't wait for the answer.
    expect((await web(t))[0].habits[0].people.find((p) => p.id === "avni")).toMatchObject({ name: "Avni Rao", streak: 1 });
    // Someone else tapping her offer changes nothing, and is told why, once.
    await t.answer(habits, o.ref, 0, ravi);
    expect(t.signedUp).toEqual([]);
    expect(t.sent.at(-1)!.text).toBe("I need consent from Avni for this, so only Avni's vote counts here.");
    const said = t.sent.length;
    await t.answer(habits, o.ref, 1, ravi);
    expect(t.sent.length).toBe(said);
    await t.answer(habits, o.ref, 0, avni);
    expect(t.signedUp).toEqual(["avni"]);
    expect(t.sent.at(-1)!.text).toBe("Avni, you're set up. I'm keeping your streak from here on.");
    expect(o.open).toBe(false);
    // Not asked again.
    await t.answer(habits, checkin(t).ref, 1, avni);
    expect(t.asked.filter((a) => (a.ref as { offer?: string })?.offer === "avni")).toHaveLength(1);
  });

  it("on not now, keeps their streak, makes no profile and never asks again", async () => {
    const t = createTestKit({ today: "2026-11-10", hour: 20 });
    await pact(t);
    await t.schedule(habits, "checkin");
    await t.answer(habits, checkin(t).ref, 0, avni);
    await t.answer(habits, offer(t, "avni")!.ref, 1, avni);
    expect(t.sent.at(-1)!.text).toBe("No problem, Avni. Just ask me to set it up for you later if you change your mind.");
    expect(t.signedUp).toEqual([]);
    t.setToday("2026-11-11");
    await t.schedule(habits, "checkin");
    await t.answer(habits, checkin(t).ref, 0, avni);
    expect(t.asked.filter((a) => (a.ref as { offer?: string })?.offer === "avni")).toHaveLength(1);
    // Still counted, with everyone else.
    expect((await web(t))[0].habits[0].people.find((p) => p.id === "avni")!.streak).toBe(2);
    // "track me" is no longer a way in.
    await t.message(habits, "track me", null, P, avni);
    expect(t.signedUp).toEqual([]);
    // They can ask to be set up later, in a few words or their own.
    await t.message(habits, "Hook me up!", null, P, avni);
    expect(t.signedUp).toEqual(["avni"]);
    expect(t.sent.at(-1)!.text).toBe("Avni, you're set up. I'm keeping your streak from here on.");
  });

  it("understands being asked to set someone up in their own words", async () => {
    const t = createTestKit({ hour: 20 });
    await pact(t);
    await t.intent(habits, "ok can you set it up for me now", "set_me_up", null, 1, avni, P);
    expect(t.signedUp).toEqual(["avni"]);
    // The owner asking in their private group changes nothing.
    await t.intent(habits, "set me up", "set_me_up");
    expect(t.signedUp).toEqual(["avni"]);
  });

  it("someone who already has a profile is counted straight away, with no offer", async () => {
    const t = createTestKit({ hour: 20 });
    await pact(t);
    await t.schedule(habits, "checkin");
    await t.answer(habits, checkin(t).ref, 0, ravi);
    expect(offer(t, "ravi")).toBeUndefined();
    expect((await web(t))[0].habits[0].people.map((p) => p.id)).toContain("ravi");
  });
});

describe("in the pact's group", () => {
  it("anyone can add a habit, and stopping one stops it only for whoever says so", async () => {
    const t = createTestKit();
    await pact(t);
    await t.message(habits, "add study at 7am", null, P, ravi);
    expect((await web(t))[0].habits.map((h) => h.name)).toEqual(["Gym", "Study"]);
    // Ravi joins Gym, then stops: he is out, the owner still does it.
    await t.message(habits, "join gym", null, P, ravi);
    await t.message(habits, "stop gym", null, P, ravi);
    expect((await web(t))[0].habits[0].people.map((p) => p.id)).toEqual(["owner"]);
    // Changing when it is asked stays with whoever added it, or the group's owner.
    await t.message(habits, "time gym 6am", null, P, ravi);
    expect(t.sent.at(-1)!.text).toBe("*Gym* was added by someone else, so only they or Test can change its time.");
    // The only person doing Study stops it: nobody is left, so the habit is stopped.
    await t.message(habits, "stop study", null, P, ravi);
    expect((await web(t))[0].habits.map((h) => h.name)).toEqual(["Gym"]);
  });

  it("join, leave, done and undo are each person's own", async () => {
    const t = createTestKit();
    await pact(t);
    await t.message(habits, "join gym", null, P, ravi);
    await t.message(habits, "done gym", null, P, ravi);
    expect(t.reactions.at(-1)).toBe("✅");
    let people = (await web(t))[0].habits[0].people;
    expect(people.find((p) => p.id === "ravi")!.streak).toBe(1);
    expect(people.find((p) => p.id === "owner")!.streak).toBe(0);
    await t.message(habits, "undo gym", null, P, ravi);
    await t.message(habits, "leave gym", null, P, ravi);
    people = (await web(t))[0].habits[0].people;
    expect(people.map((p) => p.id)).toEqual(["owner"]);
    await t.message(habits, "done yoga", null, P);
    expect(t.sent.at(-1)!.text).toMatch(/can't find "yoga" here/);
  });

  it("shows how everyone stands", async () => {
    const t = createTestKit();
    await pact(t);
    await t.message(habits, "done gym", null, P);
    await t.message(habits, "done gym", null, P, ravi);
    await t.message(habits, "habits", null, P);
    const text = t.sent.at(-1)!.text;
    expect(text).toContain("🌱 *Gym Buddies*");
    expect(text).toContain("1. *Gym*  Together 🔥 1");
    expect(text).toContain("Ravi  🔥 1");
    expect(t.sent.at(-1)!.group).toBe(P);
  });

  it("reads plain sentences there too", async () => {
    const t = createTestKit();
    await pact(t);
    await t.message(habits, "let us all read more", null, P, ravi);
    expect(t.unsures).toHaveLength(1);
    await t.intent(habits, "I want to start reading every day", "add_habit", null, 1, ravi, P);
    expect((await web(t))[0].habits.map((h) => h.name)).toContain("Reading");
    await t.intent(habits, "finished gym", "log_done", null, 1, ravi, P);
    expect((await web(t))[0].habits[0].people.find((p) => p.id === "ravi")!.streak).toBe(1);
    await t.intent(habits, "how are we doing", "list", null, 1, ravi, P);
    expect(t.sent.at(-1)!.text).toContain("*Gym Buddies*");
  });

  it("the web page can start and close a pact", async () => {
    const t = createTestKit();
    await t.act(habits, "createPact", { name: "Study Group" });
    expect(t.groups.has("study-group")).toBe(true);
    await expect(t.act(habits, "createPact", { name: "study group" })).rejects.toThrow(/already have/);
    await t.act(habits, "closePact", { key: "study-group" });
    expect((await web(t))[0].closed).toBe(true);
  });
});

describe("a friend in the private Habits group", () => {
  const streaks = async (t: T) => ((await t.load(habits)) as unknown as { habits: { streak: number }[] }).habits.map((h) => h.streak);

  it("takes part by answering the check-in, with their own streak, and the poll then stays for everyone", async () => {
    const t = createTestKit({ today: "2026-11-10", hour: 20 });
    await t.message(habits, "add read");
    await t.message(habits, "delete polls on");
    await t.schedule(habits, "checkin");
    const q = t.asked[0];
    expect(q.keep).toBe(false);
    await t.answer(habits, q.ref, 0, ravi);
    // The owner's own streak is untouched by a friend's answer.
    expect(await streaks(t)).toEqual([0]);
    t.setToday("2026-11-11");
    await t.message(habits, "done read");
    await t.schedule(habits, "checkin");
    const next = t.asked.at(-1)!;
    // Asked even though the owner already did it, kept even with delete polls on, and it shows everyone.
    expect(next.keep).toBe(true);
    expect(next.question).toBe("🌱 Did you Read today?  Together 🔥 0 · Ravi 🔥 1 · Test 🔥 1");
    await t.answer(habits, next.ref, 0, ravi);
    await t.message(habits, "habits");
    expect(t.sent.at(-1)!.text).toContain("Together 🔥 1");
    expect(t.sent.at(-1)!.text).toContain("Ravi  🔥 2");
  });

  it("is offered a profile on their first answer there too", async () => {
    const t = createTestKit({ hour: 20 });
    await t.message(habits, "add read");
    await t.schedule(habits, "checkin");
    await t.answer(habits, t.asked[0].ref, 0, avni);
    const o = offer(t, "avni")!;
    expect(o.group).toBeNull();
    await t.answer(habits, o.ref, 1, avni);
    expect(t.sent.at(-1)!.text).toMatch(/^No problem, Avni\./);
  });

  it("can log, undo, join, leave and see the list, in a few words or their own", async () => {
    const t = createTestKit();
    await t.message(habits, "add read");
    await t.message(habits, "done read", null, null, ravi);
    expect(t.reactions.at(-1)).toBe("✅");
    await t.message(habits, "habits", null, null, ravi);
    expect(t.sent.at(-1)!.text).toContain("Ravi  🔥 1");
    await t.message(habits, "undo read", null, null, ravi);
    await t.message(habits, "leave read", null, null, ravi);
    await t.message(habits, "habits", null, null, ravi);
    expect(t.sent.at(-1)!.text).not.toContain("Ravi");
    await t.intent(habits, "finished reading for today", "log_done", null, 1, ravi);
    await t.intent(habits, "how are we doing", "list", null, 1, ravi);
    expect(t.sent.at(-1)!.text).toContain("Ravi  🔥 1");
    await t.message(habits, "done swimming", null, null, ravi);
    expect(t.sent.at(-1)!.text).toMatch(/can't find "swimming" here/);
    await t.intent(habits, "I want to start doing yoga", "add_habit", null, 1, ravi);
    await t.message(habits, "habits", null, null, ravi);
    expect(t.sent.at(-1)!.text).toMatch(/\*(Doing yoga|Yoga)\*/);
  });

  it("is told to log in before having a group of their own, here and in a pact", async () => {
    const t = createTestKit();
    await pact(t);
    const want = "To have a group of your own, log in at app.zelfred.com and add Habits there. It takes a minute, and then I'll make it for you.";
    await t.message(habits, "new pact study", null, null, ravi);
    expect(t.sent.at(-1)!.text).toBe(want);
    await t.message(habits, "I want to make my own group", null, P, ravi);
    expect(t.sent.at(-1)!.text).toBe(want);
    expect(t.groups.size).toBe(1);
  });

  it("sees only what they take part in on their own page", async () => {
    const t = createTestKit({ hour: 20 });
    await t.message(habits, "add read");
    await t.message(habits, "add walk");
    await pact(t);
    await t.message(habits, "done read", null, null, ravi);
    await t.message(habits, "done gym", null, P, ravi);
    await t.message(habits, "done gym", null, P);
    const page = (await t.loadFor(habits, ravi)) as unknown as { groups: { key: string | null; name: string; habits: { name: string; streak: number; together: number; people: { name: string | null; me: boolean; streak: number }[] }[] }[] };
    expect(page.groups.map((g) => [g.key, g.name, g.habits.map((h) => h.name)])).toEqual([
      [null, "Test's habits", ["Read"]],
      [P, "Gym Buddies", ["Gym"]],
    ]);
    expect(page.groups[1].habits[0]).toMatchObject({ streak: 1, together: 1 });
    expect(page.groups[1].habits[0].people.find((p) => p.me)).toMatchObject({ name: null, streak: 1 });
    // Someone who takes part in nothing sees nothing.
    expect(((await t.loadFor(habits, avni)) as unknown as { groups: unknown[] }).groups).toEqual([]);
  });
});

describe("the owner's own side of a group habit, on the web", () => {
  type Page = { groups: { key: string | null; habits: { id: string; name: string; hour: number | null; mine: { joined: boolean; streak: number; best: number; total: number; doneDays: string[] }; people: { id: string; me: boolean; streak: number }[] }[] }[] };
  const page = async (t: T) => (await t.load(habits)) as unknown as Page;

  it("shows their own card data, and marks them among everyone", async () => {
    const t = createTestKit({ today: "2026-11-15" });
    await pact(t);
    await t.message(habits, "done gym", null, P, ravi);
    let gym = (await page(t)).groups[0].habits[0];
    expect(gym.mine).toEqual({ joined: true, streak: 0, best: 0, total: 0, doneDays: [] });
    await t.act(habits, "groupDay", { id: gym.id, day: "2026-11-15", done: true });
    await t.act(habits, "groupDay", { id: gym.id, day: "2026-11-14", done: true });
    gym = (await page(t)).groups[0].habits[0];
    expect(gym.mine).toMatchObject({ streak: 2, best: 2, total: 2, doneDays: ["2026-11-14", "2026-11-15"] });
    expect(gym.people.map((p) => [p.id, p.me])).toEqual([["owner", true], ["ravi", false]]);
    await t.act(habits, "groupDay", { id: gym.id, day: "2026-11-15", done: false });
    expect((await page(t)).groups[0].habits[0].mine.streak).toBe(1);
    await expect(t.act(habits, "groupDay", { id: gym.id, day: "2026-11-16", done: true })).rejects.toThrow(/up to today/);
    await expect(t.act(habits, "groupDay", { id: "nope", day: "2026-11-15", done: true })).rejects.toThrow(/No such habit/);
  });

  it("lets them take up a habit a friend added, step out, and change or stop it", async () => {
    const t = createTestKit();
    await pact(t);
    await t.message(habits, "add study", null, P, ravi);
    const study = (await page(t)).groups[0].habits.find((h) => h.name === "Study")!;
    expect(study.mine.joined).toBe(false);
    await t.act(habits, "groupJoin", { id: study.id, on: true });
    expect((await page(t)).groups[0].habits.find((h) => h.name === "Study")!.mine.joined).toBe(true);
    await t.act(habits, "groupJoin", { id: study.id, on: false });
    expect((await page(t)).groups[0].habits.find((h) => h.name === "Study")!.mine.joined).toBe(false);
    await t.act(habits, "groupRename", { id: study.id, name: "study maths" });
    await t.act(habits, "groupHour", { id: study.id, hour: 6 });
    await t.act(habits, "groupDays", { id: study.id, days: [1, 3] });
    expect((await page(t)).groups[0].habits.find((h) => h.id === study.id)).toMatchObject({ name: "Study maths", hour: 6 });
    await expect(t.act(habits, "groupHour", { id: study.id, hour: 30 })).rejects.toThrow(/Pick an hour/);
    // Stop tracking, from the page, stops it for the owner only: Ravi still does it.
    await t.act(habits, "groupJoin", { id: study.id, on: true });
    await t.act(habits, "groupStop", { id: study.id });
    const after = (await page(t)).groups[0].habits.find((h) => h.id === study.id)!;
    expect(after.mine.joined).toBe(false);
    expect(after.people.map((p) => p.id)).toEqual(["ravi"]);
  });

  it("shows everyone on one of the owner's own habits once a friend takes part", async () => {
    const t = createTestKit();
    await t.message(habits, "add read");
    type Own = { habits: { people?: { id: string; me: boolean; streak: number }[]; together?: number }[] };
    expect(((await t.load(habits)) as unknown as Own).habits[0].people).toBeUndefined();
    await t.message(habits, "done read", null, null, ravi);
    await t.message(habits, "done read");
    const own = ((await t.load(habits)) as unknown as Own).habits[0];
    expect(own.together).toBe(1);
    expect(own.people!.map((p) => [p.me, p.streak])).toEqual([[false, 1], [true, 1]]);
  });
});

describe("a pact's check-in and the clock", () => {
  // The test kit cannot move the person's zone; the hour and day are moved by hand instead.
  it("goes up to 3 hours late, once, and not while its last day is ahead of today", async () => {
    const t = createTestKit({ today: "2026-11-16", hour: 19 });
    await pact(t);
    const sent = () => t.asked.filter((a) => a.group === P).length;
    t.setHour(22);
    await t.schedule(habits, "checkin");
    expect(sent()).toBe(1);
    t.setHour(23);
    await t.schedule(habits, "checkin");
    expect(sent()).toBe(1);
    t.setToday("2026-11-15");
    t.setHour(20);
    await t.schedule(habits, "checkin");
    expect(sent()).toBe(1);
  });
});

describe("which poll a tick is on", () => {
  it("matches by its fields, whatever order its keys come back in", () => {
    const sent = { batch: "evening", day: "2026-11-10", group: "", ids: ["h:a"], part: 0, shared: false };
    const back = { shared: false, part: 0, ids: ["h:a"], group: "", day: "2026-11-10", batch: "evening" };
    expect(samePoll(sent, back)).toBe(true);
    expect(samePoll(sent, { ...back, day: "2026-11-11" })).toBe(false);
    expect(samePoll(sent, { ...back, part: 1 })).toBe(false);
    expect(samePoll({ habitId: "x", pact: "p", day: "2026-11-10" }, { day: "2026-11-10", pact: "p", habitId: "x" })).toBe(true);
    expect(samePoll({ habitId: "x", day: "2026-11-10" }, { day: "2026-11-10", habitId: "y" })).toBe(false);
  });
});
