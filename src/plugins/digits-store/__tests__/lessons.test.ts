import { describe, expect, it } from "vitest";
import digits from "..";
import { createTestKit } from "../../../testing";
import { copy } from "../copy";
import { isMute } from "../lessons";

const DAY0 = "2026-12-01";
const fresh = () => createTestKit({ today: DAY0, hour: 10 });
type T = ReturnType<typeof fresh>;
const day = (n: number) => `2026-12-${String(1 + n).padStart(2, "0")}`;
const cards = (t: T) => t.sent.filter((s) => s.card).map((s) => s.card);
/** The morning on day n after the first keep. */
async function morning(t: T, n: number) {
  t.setToday(day(n));
  await t.schedule(digits, "lessons");
}

describe("the first launch", () => {
  it("welcomes in words, with the car number and no picture", () => {
    expect(digits.welcome).toContain("car MH 12 AB 1234");
    expect(digits.cards).toEqual(["update", "dates", "who", "graph", "reactions"]);
  });
  it("puts what to send and what the reactions mean in the group's description", () => {
    expect(digits.groupInfo).toContain("car MH 12 AB 1234");
    expect(digits.groupInfo).toContain("❌ from you on a message: taken out");
    expect(digits.groupInfo).toContain("gym 0 starts again");
    // Zelfred adds lines of its own and cuts ours to keep the whole under 512: 342 is left while unlisted, 293 once listed.
    expect(digits.groupInfo!.length).toBeLessThanOrEqual(342);
  });
  it("has weight 90 as help's first example", () => {
    expect(digits.help).toContain("• _weight 90_: kept");
    expect(digits.help).not.toContain("Amma");
  });
});

describe("primary lessons set off by what the person does", () => {
  it("teaches that a number can change the first time they ask for one", async () => {
    const t = fresh();
    await t.message(digits, "car MH 12 AB 1234");
    await t.message(digits, "car?");
    expect(t.sent.at(-1)).toMatchObject({ card: "update", text: copy.lessonUpdate({ word: "car" }) });
  });

  it("teaches dates on the third keep, who can see on the fourth, reactions on the sixth, one card a day", async () => {
    const t = fresh();
    await t.message(digits, "car MH 12 AB 1234");
    await t.message(digits, "weight 72.4");
    await t.message(digits, "Papa shoe size 9");
    expect(cards(t)).toEqual(["dates"]);
    // The fourth keep the same day: a card already went today, so it waits.
    await t.message(digits, "gas number 45120098");
    expect(cards(t)).toEqual(["dates"]);
    await morning(t, 1);
    expect(cards(t)).toEqual(["dates"]);
    // Day 2: the first lesson not done is "a number can change".
    await morning(t, 2);
    expect(cards(t)).toEqual(["dates", "update"]);
    t.setToday(day(3));
    await t.message(digits, "flat 4B");
    await t.message(digits, "locker 12");
    expect(cards(t)).toEqual(["dates", "update", "reactions"]);
  });

  it("drops a lesson the person already learnt by doing it", async () => {
    const t = fresh();
    await t.message(digits, "car insurance 3 June");
    await t.message(digits, "weight 72.4");
    await t.message(digits, "Papa shoe size 9");
    expect(cards(t)).not.toContain("dates");
  });

  it("counts after gym 1, gym 2, gym 3, as help and the group's description say", async () => {
    const t = fresh();
    for (const m of ["gym 1", "gym 2", "gym 3", "gym"]) await t.message(digits, m);
    expect(t.sent.filter((s) => !s.card).at(-1)!.text).toBe('*Gym*: 4 now. To start again, send "gym 0".');
  });

  it("says, once, how to start a count again", async () => {
    const t = fresh();
    for (const m of ["gym 12", "gym 13", "gym 14", "gym"]) await t.message(digits, m);
    expect(t.sent.filter((s) => !s.card).at(-1)!.text).toBe('*Gym*: 15 now. To start again, send "gym 0".');
    await t.message(digits, "gym");
    expect(t.sent.filter((s) => !s.card).at(-1)!.text).toBe("*Gym*: 16 now.");
    await t.message(digits, "gym 0");
    await t.message(digits, "gym");
    expect(t.sent.filter((s) => !s.card).at(-1)!.text).toBe("*Gym*: 1 now.");
  });
});

describe("primary lessons by the clock", () => {
  it("come on day 2, 3, 5, 7 and 10 to someone who keeps answering", async () => {
    const t = fresh();
    await t.message(digits, "car MH 12 AB 1234");
    const got: Record<number, string | undefined> = {};
    for (let n = 1; n <= 12; n++) {
      const before = cards(t).length;
      await morning(t, n);
      if (cards(t).length > before) {
        got[n] = cards(t).at(-1);
        await t.message(digits, "car?"); // they answer, so they stay active
      }
    }
    expect(got).toEqual({ 2: "update", 3: "dates", 5: "who", 7: "graph", 10: "reactions" });
    // By the clock, with one value, the graph is the example and says what to send.
    expect(t.sent.find((s) => s.card === "graph")!.text).toBe(copy.lessonGraphAhead());
  });

  it("slow down to day 2, 5 and 10 for someone quiet, and stop after 3 with no answer", async () => {
    const t = fresh();
    await t.message(digits, "car MH 12 AB 1234");
    const got: Record<number, string | undefined> = {};
    for (let n = 1; n <= 30; n++) {
      const before = cards(t).length;
      await morning(t, n);
      if (cards(t).length > before) got[n] = cards(t).at(-1);
    }
    expect(got).toEqual({ 2: "update", 5: "dates", 10: "who" });
  });

  it("start again when someone quiet writes", async () => {
    const t = fresh();
    await t.message(digits, "car MH 12 AB 1234");
    for (let n = 1; n <= 12; n++) await morning(t, n);
    expect(cards(t)).toEqual(["update", "dates", "who"]);
    await t.message(digits, "weight 72.4");
    await morning(t, 13);
    expect(cards(t)).toEqual(["update", "dates", "who", "graph"]);
  });

  it("send nothing to someone who never kept a number", async () => {
    const t = fresh();
    for (let n = 1; n <= 12; n++) await morning(t, n);
    expect(t.sent).toEqual([]);
  });
});

describe("a word that asks for quiet", () => {
  it("ends the teaching, days and all, with a 👍 and no words", async () => {
    const t = fresh();
    await t.message(digits, "car MH 12 AB 1234");
    const said = t.sent.length;
    await t.message(digits, "ok enough");
    expect(t.sent.length).toBe(said);
    expect(t.reactions.at(-1)).toBe("👍");
    for (let n = 1; n <= 12; n++) await morning(t, n);
    for (const m of ["weight 72.4", "Papa shoe size 9", "gas 4512", "car?"]) await t.message(digits, m);
    expect(cards(t)).toEqual([]);
    // What they ask is still answered.
    expect(t.sent.at(-1)!.text).toContain("MH 12 AB 1234");
  });

  it("is read by meaning, never in a message with a number, and never over something kept", async () => {
    for (const w of ["stop", "okay i know", "skip", "silence", "shut up", "enough", "Stop it please", "ok I know", "no more tips", "that's enough!"]) expect(isMute(w)).toBe(true);
    for (const w of ["skip 200", "stop 3", "car?", "weight", "what is my car number"]) expect(isMute(w)).toBe(false);
    const t = fresh();
    for (const m of ["skip 10", "skip 11", "skip 12", "skip"]) await t.message(digits, m);
    // "skip" names a count they keep: it adds one.
    expect(t.sent.filter((s) => !s.card).at(-1)!.text).toContain("*Skip*: 13 now.");
  });
});
