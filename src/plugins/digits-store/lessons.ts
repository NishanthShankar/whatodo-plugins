import type { Json, Kit } from "../../sdk";
import { copy } from "./copy";

/**
 * How NumberKeeper teaches a new person, in three tiers (the owner, 2026-11-27):
 *
 * - Elementary: on the first launch, as few as possible, in words. Here: send a number with a word
 *   (the welcome), and ask for it by that word (the first keep's line, which also says what a 👍 means).
 * - Primary: everyone gets these over time, as a picture card with a caption that stands alone, set off by
 *   an action or by days passing, whichever is earlier ("3rd input or x days later whichever is earlier").
 * - Secondary: learnt only by doing, never sent unasked (a hidden PIN, counting and "gym 0", photos...).
 *   Those are lines in index.ts, said when the person does the thing.
 *
 * The days (the owner, 2026-11-27): to someone active, lesson days 2, 3 and 5 are day 2, 3 and 5 after the
 * first number kept. To someone who has not answered since the last lesson they stretch to day 2, 5 and 10,
 * and after 3 lessons with no answer nothing more is sent: "we've probably lost them we dont want to nag".
 * A word that sounds like muting ends the teaching in this app, days and all (the owner, 2026-11-27).
 *
 * Not the owner's word, the builder's (docs/teaching-framework.md in the Zelfred repo has the list): which
 * lesson is which day after the first three; that an "answer" is any message or reaction from the person;
 * that days count from the first number kept; one card a day at most; a lesson already learnt by doing is
 * dropped, except "who can see this".
 *
 * Storage: state key "teach", data Teach.
 */

export const LESSONS = ["update", "dates", "who", "graph", "reactions"] as const;
export type Lesson = (typeof LESSONS)[number];

/** The day after the first keep each lesson comes by the clock, to someone active. */
export const ACTIVE_DAY: Record<Lesson, number> = { update: 2, dates: 3, who: 5, graph: 7, reactions: 10 };
/** The same to someone who has not answered since the last lesson. Null: never by the clock to them. */
export const QUIET_DAY: Record<Lesson, number | null> = { update: 2, dates: 5, who: 10, graph: null, reactions: null };
/** After this many lessons with no answer, no more. */
export const QUIET_STOP = 3;
/** The keep (the message that kept something, counted from 1) that sets each lesson off. Update and the graph have actions of their own. */
export const ON_KEEP: Partial<Record<Lesson, number>> = { dates: 3, who: 4, reactions: 6 };

export interface Teach {
  /** Messages that kept something. */
  keeps: number;
  /** Lessons sent, or dropped because the person already did the thing. */
  done: Lesson[];
  /** The day the last card went, so no more than one a day. */
  lastDay: string | null;
  /** Lessons sent since the person last wrote or reacted. */
  unanswered: number;
  /** They asked for quiet: nothing more is taught. */
  muted?: boolean;
}

const empty = (): Teach => ({ keeps: 0, done: [], lastDay: null, unanswered: 0 });
export const teachOf = async (kit: Kit): Promise<Teach> => ({ ...empty(), ...((await kit.store.get<Teach>("state", "teach")) ?? {}) });
const save = (kit: Kit, t: Teach) => kit.store.put("state", "teach", t as unknown as Json);

/**
 * Words that ask for quiet: "stop", "ok i know", "skip", "silence", "shut up", "enough" (the owner's six)
 * and the same said other ways. Read only when the message has no digit and names nothing kept.
 */
const MUTE =
  /^(?:(?:ok(?:ay)?|k|alright|fine|yes|yeah|please|pls|now)[\s,]+)*(?:stop(?: it| that| this| now| teaching(?: me)?| the (?:tips|lessons|cards)| sending (?:these|tips|cards|lessons))?|skip(?: it| this| that| these)?|silence|shut ?up|enough(?: now| already| of this)?|that'?s enough|i know(?: (?:it|that|already|how))?|i get it|i got it|got it already|mute|be quiet|quiet|no more(?: (?:tips|lessons|cards|of this))?|don'?t teach me)(?:[\s,]+(?:please|pls|now|already|thanks|thank you))*[.!🙏]*$/i;
export const isMute = (text: string) => !/\d/.test(text) && MUTE.test(text.toLowerCase().replace(/\s+/g, " ").trim());

/** They asked for quiet: the teaching ends here. Their message gets a 👍 and no words. */
export async function mute(kit: Kit): Promise<void> {
  const t = await teachOf(kit);
  await save(kit, { ...t, muted: true });
}

/** They wrote or reacted: they are active again. */
export async function heard(kit: Kit): Promise<void> {
  const t = await teachOf(kit);
  if (t.unanswered) await save(kit, { ...t, unanswered: 0 });
}

/** Send one lesson's card now: the caption says it whole, so it reads the same with no picture. */
function send(kit: Kit, l: Lesson, word: string | null, earned: { name: string; count: number } | null): void {
  if (l === "update") return kit.send(copy.lessonUpdate({ word }), { card: "update" });
  if (l === "dates") return kit.send(copy.lessonDates(), { card: "dates" });
  if (l === "who") return kit.send(copy.lessonWho(), { card: "who" });
  if (l === "graph") return kit.send(earned ? copy.lessonGraph(earned) : copy.lessonGraphAhead(), { card: "graph" });
  return kit.send(copy.lessonReactions(), { card: "reactions" });
}

/**
 * A lesson the person's action has just earned. Sent unless it was learnt by doing, taught, muted, or a
 * card already went today: then it waits for its day. Returns whether it went.
 */
export async function earn(kit: Kit, l: Lesson, word: string | null, earned: { name: string; count: number } | null = null): Promise<boolean> {
  const t = await teachOf(kit);
  if (t.muted || t.done.includes(l) || t.lastDay === kit.today) return false;
  send(kit, l, word, earned);
  // An earned lesson answers something they just did, so it is not one they left unanswered.
  await save(kit, { ...t, done: [...t.done, l], lastDay: kit.today, unanswered: 0 });
  return true;
}

/** A message kept something: count it, and send the lesson its count sets off, if one does. */
export async function kept(kit: Kit, word: string | null): Promise<void> {
  const t = await teachOf(kit);
  const keeps = t.keeps + 1;
  await save(kit, { ...t, keeps });
  for (const l of LESSONS) if (ON_KEEP[l] === keeps) await earn(kit, l, word);
}

/**
 * The person already did what a lesson teaches (sent a second value, a date, a ❌), so it is dropped.
 * "Who can see this" is never learnt this way.
 */
export async function learned(kit: Kit, l: Exclude<Lesson, "who">): Promise<void> {
  const t = await teachOf(kit);
  if (!t.done.includes(l)) await save(kit, { ...t, done: [...t.done, l] });
}

/**
 * The morning's lesson by the clock, if one is due: the first lesson not yet done, on its day after the
 * first keep, or on its later day when the last lesson had no answer.
 */
export async function morning(kit: Kit, firstDay: string | null, word: string | null, graph: { name: string; count: number } | null): Promise<void> {
  if (!firstDay) return;
  const t = await teachOf(kit);
  if (t.muted || t.unanswered >= QUIET_STOP || t.lastDay === kit.today) return;
  const l = LESSONS.find((x) => !t.done.includes(x));
  if (!l) return;
  const after = t.unanswered ? QUIET_DAY[l] : ACTIVE_DAY[l];
  if (after === null || kit.time.shiftDay(firstDay, after) > kit.today) return;
  send(kit, l, word, l === "graph" ? graph : null);
  await save(kit, { ...t, done: [...t.done, l], lastDay: kit.today, unanswered: t.unanswered + 1 });
}
