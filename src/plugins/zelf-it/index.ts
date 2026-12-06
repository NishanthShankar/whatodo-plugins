import { definePlugin, type GuestGroup, type Json, type Kit } from "../../sdk";
import * as copy from "./copy";
import { LIMITS, LIMIT_LIST, NOTICE, TAP } from "./limits";
import { masked } from "./mask";

/**
 * zelf-it: a person's coding agent sends a line to one of their WhatsApp groups through
 * Zelfred when the person says "zelf it to X" in a task. A sending bot: nothing said in
 * WhatsApp starts an agent.
 *
 * The brief is docs/zelf-it-v1-brief.md and the design docs/zelf-it-design.md (whatodo repo).
 * Built so far, in the design's order: machines, a line to the person's own group, the label,
 * the limits, the outcome of a call (step 1); groups the person handed over, their names,
 * never guessing one, the one tap, the notice to a group, and pause (step 3); questions, as a
 * poll or in words, for the owner or for the group (step 4); reading a group (step 5).
 *
 * How a call travels. A hook answers its caller nothing, so the laptop makes each call's id,
 * posts to its machine's hook (signed; Zelfred checks the signature), and reads the outcome
 * by that id through the read path (`api.get.result`). The same id is done once.
 *
 * Groups. The person's own group is the install's main group. Every other destination is a
 * group the person made and handed to zelf-it (`onGroup`). A plugin can't see who is in a
 * group, so every such group is treated as having members: the first line from a machine
 * waits for the owner's tap, and a lower daily limit holds.
 *
 * Storage
 *   machines/<machineId>            Machine, sort = made. Its hook's key is "m-<machineId>".
 *   groups/<groupKey>               Group, sort = name. The key is the platform's for that group.
 *   people/<groupKey>:<senderId>    1 once that person was told what the group is.
 *   calls/<callId>                  Call: the outcome of one call. sort = at. Gone after 24 hours.
 *                                   A "context" call holds what the machine read, until the machine
 *                                   says it has it (op "got") or an hour has passed.
 *                                   A "folded" call is settled when a later try of its line was sent
 *                                   (that try names it as `was`) or the group was told it was not.
 *   taps/<callId>                   Tap: a first line held until its owner taps. The only place a
 *                                   line's text is kept, and only until the tap or 24 hours. sort = at
 *   said/<groupKey>:<time>:<id>     Said: one message someone wrote in a group that was told. sort = at.
 *                                   Marked, so deleting the message in WhatsApp removes it here.
 *                                   Gone after 48 hours, or beyond the newest 200 of its group.
 *   days/<day>:r:<groupKey>         times that group was read that day. sort = day
 *   days/<day>:rm:<machineId>       times that machine read groups that day. sort = day
 *   days/<day>:lines                lines sent that day by this person. sort = day
 *   days/<day>:urgent               urgent lines that day. sort = day
 *   days/<day>:m:<machineId>        lines that day from one machine. sort = day
 *   days/<day>:g:<groupKey>         lines that day into one group. sort = day
 *   days/<day>:over                 1 once the own group was told the day's limit was reached. sort = day
 *   days/<day>:gover:<groupKey>     1 once that group was told its day's limit was reached. sort = day
 *   days/<day>:told:<groupKey>      new people told in that group that day. sort = day
 *   asks/<callId>                   Ask: a question that is still open, with the answers so far.
 *                                   sort = when it ends. Gone the moment it closes: what was answered
 *                                   moves into the call's outcome, and is cleared once the machine has it.
 *   days/<day>:asks                 questions asked that day by this person. sort = day
 *   days/<day>:askover              1 once the own group was told the day's questions are used up. sort = day
 *   days/<day>:made                 groups made from the page that day. sort = day
 *   state/taught                    1 once the first line was explained in words
 */

interface Machine {
  name: string;
  made: number;
  /** When it last sent a line; null: never. */
  used: number | null;
  /** When it sent its lines of the last minute, oldest first. Missing on machines from before 0.3.1: `used` stands in. */
  recent?: number[];
  paused: boolean;
  /**
   * Whether the page finished setting it up: its hook has a signing secret and its read key
   * exists. Until then nothing it posts is sent, because a hook without a secret takes
   * requests from anyone who learns its address, and the plugin can't see whether a request
   * was signed.
   */
  ready: boolean;
  /** The id of its read key, as the page knows it, so the page can remove the key with the machine. */
  keyId: string | null;
}

interface Group {
  /** The group's own name, without Zelfred's ending. */
  name: string;
  /**
   * Its identifier: a name the person gave it on the page, which means this group and no other
   * ("design-review", or "lakshmi" for the group of two with her). Null: none. Kept as `short`.
   */
  short: string | null;
  /** The people the person said are in it, by the names they call them. A plugin can't see who is in a group, so these are the person's word. */
  members?: string[];
  /**
   * A short note on the group, the person's own words: often who is in it, often what it is for
   * ("Gayathri and Nishanth, release notes"). Any whole word of it finds the group. Groups from
   * before 0.7.0 have `members` instead, read as this note. Not the WhatsApp group's description.
   */
  about?: string;
  /** 1 when zelf-it made it from the page, and did not take a group the person already had. */
  made?: 1;
  paused: boolean;
  /** Who paused it, as they are known in the group. */
  pausedBy: string | null;
  /**
   * Which telling of what this is the group has had, in words (`NOTICE`); 0: none yet. Nothing
   * goes there, and nothing said there is taken, before it has had the current one.
   */
  told: number;
  /** When zelf-it last put a line here. `context` hands over what was said since. */
  lastLine?: number;
  /** Machines whose owner answered "Not now", each with the time until which its lines here are refused without asking. */
  refused?: Record<string, number>;
  /** The machines its owner allowed to send here, by one tap each. */
  allowed: string[];
  /** Guests the group was told of, by their ids: each is said once. */
  guestsTold?: string[];
}

/** A line handed to Zelfred for someone else's group, until its outcome comes back. Key: the call's id. */
interface GuestCall {
  at: number;
  machine: string;
  group: string;
}

/** The ref of the tick list that asks which groups of others this person's agents may send to. */
interface OfferRef {
  offer: string;
}
const isOfferRef = (ref: Json | null): ref is Json & OfferRef => typeof ref === "object" && ref !== null && !Array.isArray(ref) && typeof (ref as { offer?: unknown }).offer === "string";

type State = "guestask" | "guestnoread" | "guestgone" | "guestover" | "guestsover" | "groupfull" | "notmade" | "asked" | "answered" | "noanswer" | "askover" | "asktoomany" | "badask" | "readover" | "context" | "got" | "own" | "notallowed" | "none" | "sent" | "folded" | "over" | "paused" | "notready" | "stale" | "empty" | "nogroup" | "unknown" | "tap" | "tapwaiting" | "taprefused" | "tapnone" | "grouppaused" | "groupover" | "groupgone";

interface Call {
  at: number;
  machine: string;
  state: State;
  /** What the agent is told. */
  say: string;
  /** For "folded": the seconds until this machine's next line can go. The package sends it again then. */
  wait?: number;
  /** For "context": the group that was read. Its text is cleared once the machine has it, or after an hour. */
  read?: string;
  /** For "folded": 1 once a later try of the same line was sent, or the group was told it was not. */
  settled?: 1;
}

/** A question as a machine asked it, checked and with keys hidden. */
interface Question {
  question: string;
  /** The choices of a poll; null: a plain question, answered in words. */
  options: string[] | null;
  /** Whose answer ends it: the agent's owner alone, or the group. */
  whose: "owner" | "group";
  /** For the group: how many people's answers end it. */
  votes: number;
  /** How long it stays open at most. */
  ms: number;
}

interface Answer {
  /** Who, as the group knows them: one answer a person. */
  id: string;
  name: string | null;
  owner: boolean;
  text: string;
  at: number;
}

/** A question that is open. */
interface Ask extends Question {
  at: number;
  machine: string;
  /** The group it was asked in; null: the person's own. */
  group: string | null;
  groupName: string;
  endAt: number;
  answers: Answer[];
}

/** The ref of a question's poll or message. */
interface AskRef {
  ask: string;
}
const isAskRef = (ref: Json | null): ref is Json & AskRef => typeof ref === "object" && ref !== null && !Array.isArray(ref) && typeof (ref as { ask?: unknown }).ask === "string";

/** A line held for its owner's tap. */
interface Tap {
  at: number;
  machine: string;
  group: string;
  parts: string[];
  leftOut: boolean;
  hidden: number;
  urgent: boolean;
  /** Set when what is held is a question and not a line. `parts` is empty then. */
  ask?: Question;
  /** Set when the line is for a group of someone else's, sent as their guest. `group` is "" then. */
  guest?: { ref: string; name: string; owner: string | null };
}

/** One message someone wrote in a group, kept for `context`. */
interface Said {
  at: number;
  /** The writer's name in the group, as Zelfred knows it. */
  name: string | null;
  /** Whether the writer is the person whose install this is: the agent's owner. */
  owner: boolean;
  text: string;
}

/** The ref a kept message is marked with, so its deletion is heard. */
interface SaidRef {
  said: string;
}
const isSaidRef = (ref: Json | null): ref is Json & SaidRef => typeof ref === "object" && ref !== null && !Array.isArray(ref) && typeof (ref as { said?: unknown }).said === "string";

/** How long ago, in plain words. */
function ago(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

/** The ref of the poll that asks to allow a held line. */
interface TapRef {
  tap: string;
}

/** Where a line goes: the person's own group, or one they handed over. */
type Target = { own: true; name: string } | { own: false; key: string; name: string; group: Group };

/** How long a folded line is given to arrive on a later try before the group is told it did not. */
const RESEND_MS = 5 * 60_000;
/** Ids the laptop makes: 128 random bits or more, as lowercase hex or base 36. */
const CALL_ID = /^[a-z0-9]{20,64}$/;
const hookKey = (machineId: string) => `m-${machineId}`;
const cleanName = (v: Json | undefined, max = 20) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** A name as it is compared: lowercase, one space between words, without Zelfred's ending. */
const plain = (name: string) => name.toLowerCase().replace(/\s+/g, " ").trim().replace(/\s+by zelfred$/, "").replace(/^📟\s*/u, "").trim();
const isTapRef = (ref: Json | null): ref is Json & TapRef => typeof ref === "object" && ref !== null && !Array.isArray(ref) && typeof (ref as { tap?: unknown }).tap === "string";

async function count(kit: Kit, what: string): Promise<number> {
  return (await kit.store.get<number>("days", `${kit.today}:${what}`)) ?? 0;
}
async function bump(kit: Kit, what: string): Promise<number> {
  const n = (await count(kit, what)) + 1;
  await kit.store.put("days", `${kit.today}:${what}`, n, kit.today);
  return n;
}

const machines = (kit: Kit) => kit.store.list<Machine>("machines");
const groups = (kit: Kit) => kit.store.list<Group>("groups");
const saveGroup = (kit: Kit, key: string, g: Group) => kit.store.put("groups", key, g as unknown as Json, plain(g.name));
const saveCall = (kit: Kit, id: string, c: Call) => kit.store.put("calls", id, c as unknown as Json, c.at);

/** The parts of a line as the laptop split them: text1 to text5, masked, each cut to one message. */
function partsOf(fields: Record<string, string>): { parts: string[]; hidden: number } {
  const parts: string[] = [];
  let hidden = 0;
  for (let i = 1; i <= LIMITS.parts; i++) {
    const t = (fields[`text${i}`] ?? "").trim();
    if (!t) continue;
    const m = masked(t);
    hidden += m.hidden;
    parts.push(m.text.slice(0, LIMITS.partChars));
  }
  // The package hides keys before it splits and says how many (`hidden`); ours is the second look.
  const told = Number(fields.hidden);
  return { parts, hidden: hidden + (Number.isInteger(told) && told > 0 ? Math.min(told, 99) : 0) };
}

/** Every name a line can be sent to, for the list a refusal returns. */
async function destinations(kit: Kit, scope: (string | null)[] | null = null): Promise<{ name: string; own: boolean; short?: string; members?: string[]; owner?: string }[]> {
  const out: { name: string; own: boolean; short?: string; members?: string[]; owner?: string }[] = [];
  if (!scope || scope.includes(null)) out.push({ name: copy.OWN_GROUP, own: true });
  for (const g of await groups(kit)) if (!scope || scope.includes(g.key)) out.push({ name: g.data.name, own: false, ...(g.data.short ? { short: g.data.short } : {}), ...(aboutOf(g.data) ? { members: [aboutOf(g.data)] } : {}) });
  // Groups of others this person sends to as a guest. A key scoped to some groups sees none of them.
  if (!scope) for (const g of await kit.guests.list()) out.push({ name: g.name, own: false, owner: g.owner ?? "someone else", ...(g.short ? { short: g.short } : {}), ...(g.members?.length ? { members: g.members } : {}) });
  return out;
}
/** How a group is named in a refusal's list: its identifier first, then its name and who is in it. */
const listed = (d: { name: string; short?: string; members?: string[]; owner?: string }) =>
  `${d.short ? (plain(d.short) === plain(d.name) ? d.short : `${d.short} (${d.name})`) : d.name}${d.members?.length ? `: ${d.members.join(", ")}` : ""}${d.owner ? `, ${d.owner}'s group` : ""}`;
/** A group's note: its own words, or the people listed before 0.7.0, as one line. */
const aboutOf = (g: Pick<Group, "about" | "members">) => g.about ?? (g.members ?? []).join(", ");
/** The words of a note as they are compared: lowercase, letters and digits only. */
const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Whether `want` is a whole word of `text`, or whole words in a row ("ravi kumar"). Never part of a word. */
function inNote(text: string, want: string): boolean {
  const words = wordsOf(text);
  const look = wordsOf(want);
  if (!look.length) return false;
  for (let i = 0; i + look.length <= words.length; i++) if (look.every((w, j) => words[i + j] === w)) return true;
  return false;
}
/** A one-line note, cleaned as a name is: WhatsApp's marks out, clipped. */
const cleanAbout = (v: Json | undefined) =>
  (Array.isArray(v) ? v.map(String).join(", ") : typeof v === "string" ? v : "").replace(/[\r\n\t]+/g, " ").replace(/[*_~`]/g, "").replace(/\s+/g, " ").trim().slice(0, LIMITS.aboutChars);
/** A member answers to their whole name and to their first name. */
const answersTo = (member: string, want: string) => plain(member) === want || plain(member).split(" ")[0] === want;


/**
 * The groups of someone else's that `to` names, among those this person may send to as a
 * guest, by the same rules as their own groups: its identifier first, then its name and the
 * people its owner says are in it. Who made a group has nothing to do with it (the Maker,
 * 2026-12-04).
 */
async function guestFits(kit: Kit, to: string): Promise<{ byId: GuestGroup[]; fits: GuestGroup[] }> {
  const want = plain(to);
  if (!want) return { byId: [], fits: [] };
  const all = await kit.guests.list();
  return {
    byId: all.filter((g) => !!g.short && inNote(g.short, want)),
    fits: all.filter((g) => plain(g.name) === want || (g.members ?? []).some((m) => inNote(m, want))),
  };
}

/**
 * Where `to` goes, across the person's own groups and the ones they are a guest in: the one
 * group that fits, never a guess. What someone else typed (another owner's identifier, name or
 * people) never outranks what is the person's own:
 * - own and others' groups both fit: nothing is sent;
 * - only own groups fit: an identifier first (whole or by its whole words, "nishanth-gayathri"
 *   answers to "nishanth"), and exactly one there wins; then a name or a word of the note;
 * - only others' groups fit: exactly one, by any of the three, or nothing (no tiers between owners).
 */
async function resolve(kit: Kit, to: string): Promise<{ own: Target } | { guest: GuestGroup } | null> {
  const want = plain(to);
  if (!want || copy.OWN_GROUP_WORDS.includes(want)) return { own: { own: true, name: copy.OWN_GROUP } };
  const all = await groups(kit);
  const target = (g: { key: string; data: Group }): Target => ({ own: false, key: g.key, name: g.data.name, group: g.data });
  // An identifier fits by its whole words too: "nishanth-gayathri" answers to "nishanth" (the Maker).
  const ownById = all.filter((g) => g.data.short !== null && inNote(g.data.short, want));
  const ownFits = all.filter((g) => plain(g.data.name) === want || inNote(aboutOf(g.data), want));
  const guest = await guestFits(kit, to);
  const guestAny = [...new Map([...guest.byId, ...guest.fits].map((g) => [g.ref, g])).values()];
  if (ownById.length + ownFits.length && guestAny.length) return null;
  if (guestAny.length) return guestAny.length === 1 ? { guest: guestAny[0] } : null;
  if (ownById.length) return ownById.length === 1 ? { own: target(ownById[0]) } : null;
  return ownFits.length === 1 ? { own: target(ownFits[0]) } : null;
}

/** Tell guests' side what else finds a group: its identifier and its people, as the person typed them. */
const describe = (kit: Kit, key: string, g: Pick<Group, "short" | "members" | "about">) => kit.guests.describe(key, { short: g.short, members: aboutOf(g) ? [aboutOf(g)] : [] });

/** Whether a line can reach `target` now. The own group and a handed-over group are there; one made from the page may still be waiting. */
const isMade = async (kit: Kit, target: Target) => target.own || target.group.made !== 1 || (await kit.groups.made(target.key));


/** Whether `id` already means something else: the person's own group, or another group's identifier or name. */
async function identifierTaken(kit: Kit, id: string, except: string | null): Promise<boolean> {
  const want = plain(id);
  return copy.OWN_GROUP_WORDS.includes(want) || (await groups(kit)).some((o) => o.key !== except && (plain(o.data.name) === want || (o.data.short !== null && plain(o.data.short) === want)));
}

/**
 * Put a line in WhatsApp and count it. The caller has checked everything; this only sends.
 * Returns what the agent is told.
 */
/** When the machine's lines of the last minute went, oldest first. */
function lastMinute(kit: Kit, machine: Machine): number[] {
  const times = machine.recent ?? (machine.used === null ? [] : [machine.used]);
  return times.filter((at) => kit.now - at < LIMITS.minuteMs);
}

async function deliver(kit: Kit, machineId: string, machine: Machine, target: Target, line: { parts: string[]; leftOut: boolean; hidden: number; urgent: boolean }): Promise<string> {
  const where = target.own ? {} : { group: target.key };
  if (!target.own) {
    // The group is told once, in words, before anything else arrives there.
    if (!(target.group.told >= NOTICE)) kit.send(copy.groupTold({ person: kit.person.name }), where);
    await saveGroup(kit, target.key, { ...target.group, told: NOTICE, lastLine: kit.now });
  }
  const label = copy.label({ person: kit.person.name, machine: machine.name });
  line.parts.forEach((text, i) => {
    const last = i === line.parts.length - 1;
    kit.send(copy.line({ label, text: last && line.leftOut ? `${text}\n\n${copy.restLeftOut()}` : text, part: i + 1, parts: line.parts.length }), where);
  });
  if (target.own && !(await kit.store.get("state", "taught"))) {
    await kit.store.put("state", "taught", 1);
    kit.send(copy.firstLine());
    // Straight after their first line: the groups of others they are in, once.
    await offerGuests(kit);
  }
  await kit.store.put("machines", machineId, { ...machine, used: kit.now, recent: [...lastMinute(kit, machine), kit.now].slice(-LIMITS.linesPerMinute) } as unknown as Json, machine.made);
  await bump(kit, "lines");
  await bump(kit, `m:${machineId}`);
  if (!target.own) {
    await bump(kit, `g:${target.key}`);
    await bump(kit, `ga:${target.key}`);
  }
  let say = copy.say.sent({ to: target.name, parts: line.parts.length, leftOut: line.leftOut });
  if (line.hidden) say += copy.say.hidden({ n: line.hidden });
  if (line.urgent) {
    const used = await count(kit, "urgent");
    if (used >= LIMITS.urgentPerDay) say += copy.say.urgentUsedUp();
    else {
      await bump(kit, "urgent");
      say += copy.say.urgentCounted({ left: LIMITS.urgentPerDay - used - 1 });
    }
  }
  return say;
}

/**
 * Whether the day's limits leave room for one more line to `target`: null when they do, else
 * the outcome. The group is told once on the day a limit is first met.
 */
async function overLimit(kit: Kit, target: Target, kind: "line" | "ask" = "line"): Promise<{ state: State; say: string } | null> {
  if (kind === "ask" && (await count(kit, "asks")) >= LIMITS.asksPerDay) {
    if (!(await count(kit, "askover"))) {
      await bump(kit, "askover");
      kit.send(copy.asksOverToday({ limit: LIMITS.asksPerDay }));
    }
    return { state: "askover", say: copy.say.askOver({ limit: LIMITS.asksPerDay }) };
  }
  if (kind === "line" && (await count(kit, "lines")) >= LIMITS.linesPerDay) {
    if (!(await count(kit, "over"))) {
      await bump(kit, "over");
      kit.send(copy.overToday({ limit: LIMITS.linesPerDay }));
    }
    return { state: "over", say: copy.say.over({ limit: LIMITS.linesPerDay }) };
  }
  if (!target.own && (await count(kit, `g:${target.key}`)) >= LIMITS.groupLinesPerDay) {
    if (!(await count(kit, `gover:${target.key}`))) {
      await bump(kit, `gover:${target.key}`);
      // To the agent's owner, in their own group: the members can do nothing with it.
      kit.send(copy.groupOverToday({ limit: LIMITS.groupLinesPerDay, group: target.name }));
    }
    return { state: "groupover", say: copy.say.groupOver({ group: target.name, limit: LIMITS.groupLinesPerDay }) };
  }
  if (!target.own && (await count(kit, `ga:${target.key}`)) >= LIMITS.groupLinesPerDayAll) return { state: "groupfull", say: copy.say.groupFull({ group: target.name, limit: LIMITS.groupLinesPerDayAll }) };
  return null;
}

// ── Guests: sending into someone else's group, and taking others' lines into one's own ──

/**
 * A line from this person's machine for a group of someone else's. Their own limits come first
 * (a few a minute, the day's lines); then Zelfred checks the group, the yes and that they are
 * still in it, and the owner's side checks its own. The outcome comes back in `onGuestDone`.
 * Questions and reading are not open to guests yet.
 */
async function sendAsGuest(kit: Kit, id: string, machineId: string, machine: Machine, guest: GuestGroup, f: Record<string, string>, done: (state: State, say: string, wait?: number) => Promise<void>): Promise<void> {
  if (f.op === "ask") return done("guestask", copy.say.guestNoAsk({ group: guest.name, owner: guest.owner }));
  const { parts, hidden } = partsOf(f);
  if (!parts.length) return done("empty", copy.say.empty());
  const minute = lastMinute(kit, machine);
  if (minute.length >= LIMITS.linesPerMinute) {
    const seconds = Math.ceil((LIMITS.minuteMs - (kit.now - minute[minute.length - LIMITS.linesPerMinute])) / 1000);
    const first = CALL_ID.test(f.was ?? "") ? await kit.store.get<Call>("calls", f.was) : null;
    const again = first !== null && first.state === "folded" && first.machine === machineId;
    return saveCall(kit, id, { at: kit.now, machine: machineId, state: "folded", say: copy.say.folded({ seconds, perMinute: LIMITS.linesPerMinute }), wait: seconds, ...(again ? { settled: 1 as const } : {}) });
  }
  const over = await overLimit(kit, { own: true, name: copy.OWN_GROUP });
  if (over) return done(over.state, over.say);
  const line = { parts, leftOut: f.more === "1", hidden, urgent: f.urgent === "1" };
  // The tick let in the machines the person had then. A machine added later asks its owner once, like any first line into a group with members.
  const cleared = (await kit.store.get<string[]>("guesttap", guest.ref)) ?? [];
  if (!cleared.includes(machineId)) {
    const waiting = (await kit.store.list<Tap>("taps")).some((t) => t.data.machine === machineId && t.data.guest?.ref === guest.ref);
    if (waiting) return done("tapwaiting", copy.say.tapWaiting({ group: guest.name }));
    await kit.store.put("taps", id, { at: kit.now, machine: machineId, group: "", ...line, guest: { ref: guest.ref, name: guest.name, owner: guest.owner } } satisfies Tap as unknown as Json, kit.now);
    const where = copy.guestOption({ group: guest.name, owner: guest.owner });
    kit.ask(copy.tapQuestion({ machine: machine.name, group: where }), [copy.ALLOW, copy.NOT_NOW], { ref: { tap: id } satisfies TapRef, intro: copy.tapIntro({ machine: machine.name, group: where, start: parts[0].slice(0, LIMITS.tapPreview) }), confirm: false, keep: TAP.keepPoll, group: null });
    return done("tap", copy.say.tap({ group: guest.name }));
  }
  const was = CALL_ID.test(f.was ?? "") ? await kit.store.get<Call>("calls", f.was) : null;
  if (was && was.state === "folded" && was.machine === machineId && !was.settled) await saveCall(kit, f.was, { ...was, settled: 1 });
  // Its place in the minute is taken now, whatever the outcome, so a looping agent can't flood the door.
  await kit.store.put("machines", machineId, { ...machine, used: kit.now, recent: [...lastMinute(kit, machine), kit.now].slice(-LIMITS.linesPerMinute) } as unknown as Json, machine.made);
  await kit.store.put("guestcalls", id, { at: kit.now, machine: machineId, group: guest.name } satisfies GuestCall as unknown as Json, kit.now);
  await kit.guests.send(guest.ref, { ...line, machine: machine.name }, id);
}

/** The person's answer to whether a later machine of theirs may send to a group of someone else's. */
async function allowGuestTap(kit: Kit, id: string, tap: Tap, guest: { ref: string; name: string; owner: string | null }, yes: boolean, settle: (state: State, say: string) => Promise<void>): Promise<void> {
  const machine = await kit.store.get<Machine>("machines", tap.machine);
  const names = { machine: machine?.name ?? "That machine", group: copy.guestOption({ group: guest.name, owner: guest.owner }) };
  if (!yes) {
    const minutes = Math.round(LIMITS.tapRefusedMs / 60_000);
    kit.send(copy.tapRefused({ ...names, minutes }));
    return settle("taprefused", copy.say.tapRefused({ group: guest.name, minutes }));
  }
  if (!machine) return settle("unknown", copy.say.unknownOp());
  if (!(await kit.guests.list()).some((g) => g.ref === guest.ref)) {
    kit.send(copy.tapTooLate({ why: copy.say.guestGone() }));
    return settle("guestgone", copy.say.guestGone());
  }
  await kit.store.put("guesttap", guest.ref, [...new Set([...((await kit.store.get<string[]>("guesttap", guest.ref)) ?? []), tap.machine])] as unknown as Json, kit.now);
  const stop = machine.paused ? { state: "paused" as State, say: copy.say.paused() } : await overLimit(kit, { own: true, name: copy.OWN_GROUP });
  if (stop) {
    kit.send(copy.tapTooLate({ why: stop.say }));
    return settle(stop.state, stop.say);
  }
  kit.send(copy.tapAllowed(names));
  await kit.store.put("guestcalls", id, { at: kit.now, machine: tap.machine, group: guest.name } satisfies GuestCall as unknown as Json, kit.now);
  // Its outcome comes back in onGuestDone, under the held call's id.
  await kit.guests.send(guest.ref, { parts: tap.parts, leftOut: tap.leftOut, hidden: tap.hidden, urgent: tap.urgent, machine: machine.name }, id);
}

/** Offer this person the groups of others they are in, once each, as one tick list in their own group. */
async function offerGuests(kit: Kit): Promise<number> {
  const offers = (await kit.guests.offers()).slice(0, LIMITS.askOptions);
  if (!offers.length) return 0;
  const id = kit.id();
  await kit.store.put("offers", id, offers.map((o) => o.ref) as unknown as Json, kit.now);
  // Asked once: what is not ticked stays off, and is not asked again.
  for (const o of offers) await kit.guests.answer(o.ref, false);
  // One group is a yes or no (a poll needs two options); more are one tick list.
  if (offers.length === 1) kit.ask(copy.guestOfferOne({ group: offers[0].name, owner: offers[0].owner }), [copy.YES, copy.NO], { ref: { offer: id } satisfies OfferRef, keep: true, confirm: false, group: null });
  else kit.ask(copy.guestOffer(), offers.map((o) => copy.guestOption({ group: o.name, owner: o.owner })), { ref: { offer: id } satisfies OfferRef, multiple: true, keep: true, confirm: false, group: null });
  return offers.length;
}

/**
 * How a guest is labelled: their name, as a member of the group's own lines are. The last digits
 * of their number, which they can't choose, are added only where their name reads like the
 * owner's or another guest's (the Maker: "can you not add the number here"). Names are compared
 * by their skeleton, so a look-alike letter doesn't slip past.
 */
async function guestLabel(kit: Kit, key: string, guest: { id: string; name: string | null; tail: string }, machine: string): Promise<string> {
  const name = guest.name?.trim() || copy.SOMEONE;
  const others = [kit.person.name ?? "", ...(await kit.guests.of(key)).filter((g) => g.id !== guest.id).map((g) => g.name ?? "")];
  // The whole name, or the first name alone: a guest "Meera" reads like an owner "Meera Krishnan".
  // Titles first are passed over ("Dr GP" is GP), and a name of titles alone is compared whole only.
  const first = (n: string) => skeleton(n.trim().split(/\s+/).find((w) => !TITLES.has(skeleton(w))) ?? "");
  const clash = others.some((o) => o && (skeleton(o) === skeleton(name) || (first(o) !== "" && first(o) === first(name))));
  return copy.label({ person: clash ? `${name} (…${guest.tail})` : name, machine });
}

/** Words before a name that are not the name, as `skeleton` reads them. */
const TITLES = new Set(["dr", "mr", "mrs", "ms", "miss", "prof", "sri", "shri", "smt"].map((t) => skeleton(t)));

/**
 * A name reduced to how it reads: accents and marks off, look-alike letters and digits folded to
 * one (Cyrillic and Greek letters that look Latin, 0 and o, 1 and l), spaces and dots out.
 */
function skeleton(name: string): string {
  const fold: Record<string, string> = { а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x", і: "i", ј: "j", ѕ: "s", ԁ: "d", ɡ: "g", ο: "o", ν: "v", α: "a", ι: "i", κ: "k", ρ: "p", τ: "t", υ: "u", χ: "x", "0": "o", "1": "l", "3": "e", "5": "s", "|": "l", ı: "i" };
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split("")
    .map((c) => fold[c] ?? c)
    .join("")
    .replace(/i/g, "l")
    .replace(/rn/g, "m")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

/**
 * What was said in a group since zelf-it's last line there, for one machine. It comes through
 * the machine's own signed hook and not the read path, because a read key belongs to the whole
 * install and can't say which machine asks: only a machine its owner allowed into a group, by
 * the one tap, may read it. A paused or removed machine never gets here.
 */
async function readGroup(kit: Kit, machineId: string, to: string): Promise<{ state: State; say: string; read?: string }> {
  const where = await resolve(kit, to);
  if (where && "guest" in where) return { state: "guestnoread", say: copy.say.guestNoRead({ group: where.guest.name, owner: where.guest.owner }) };
  const target = where ? where.own : null;
  if (!target) return { state: "nogroup", say: copy.say.noGroup({ to, groups: (await destinations(kit)).map(listed) }) };
  if (target.own) return { state: "own", say: copy.say.contextOwn() };
  if (!(await isMade(kit, target))) return { state: "notmade", say: copy.say.notMade({ group: target.name }) };
  // Before the group was told nothing is kept, and before the tap this machine has no leave: one answer for both.
  if (!target.group.allowed.includes(machineId) || !(target.group.told >= NOTICE)) return { state: "notallowed", say: copy.say.contextNotAllowed({ group: target.name }) };
  if (target.group.paused) return { state: "grouppaused", say: copy.say.contextPaused({ group: target.name, by: target.group.pausedBy }) };
  if ((await count(kit, `rm:${machineId}`)) >= LIMITS.readsPerDay) return { state: "readover", say: copy.say.contextOver({ limit: LIMITS.readsPerDay }) };
  await bump(kit, `rm:${machineId}`);
  const oldest = kit.now - LIMITS.contextMs;
  const since = Math.max(target.group.lastLine ?? 0, oldest);
  const all = (await kit.store.list<Said>("said", { prefix: `${target.key}:` })).filter((r) => r.data.at > since);
  await bump(kit, `r:${target.key}`);
  if (!all.length) return { state: "none", say: copy.say.contextNone({ group: target.name }) };
  const rows = all.slice(-LIMITS.contextMessages);
  const lines = rows.map((r) => copy.say.contextLine({ name: r.data.name ?? "Someone", owner: r.data.owner, ago: ago(kit.now - r.data.at), text: r.data.text }));
  const notes = [...(all.length > rows.length ? [copy.say.contextOlderLeftOut({ limit: LIMITS.contextMessages })] : []), ...((target.group.lastLine ?? 0) < oldest ? [copy.say.contextOnlyTwoDays()] : [])];
  return { state: "context", read: target.key, say: [[copy.say.contextHead({ group: target.name, n: rows.length }), ...notes].join(" "), "", ...lines].join("\n") };
}

/** The question a machine posted, checked. A string: why it can't be asked. */
function questionOf(f: Record<string, string>): Question | string {
  const question = masked((f.question ?? "").trim()).text;
  if (!question) return copy.say.askEmpty();
  const options: string[] = [];
  for (let i = 1; i <= LIMITS.askOptions; i++) {
    const o = masked((f[`opt${i}`] ?? "").replace(/\s+/g, " ").trim()).text;
    if (o) options.push(o);
  }
  if (options.length === 1) return copy.say.askOneOption();
  if (options.some((o) => o.length > 100)) return copy.say.askOptionLong();
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return copy.say.askSameOption();
  if (options.length ? question.length > 255 : question.length > LIMITS.partChars) return copy.say.askLong({ max: options.length ? 255 : LIMITS.partChars });
  const votes = Number(f.votes);
  const mins = Number(f.mins);
  return {
    question,
    options: options.length ? options : null,
    whose: f.for === "group" ? "group" : "owner",
    votes: Number.isInteger(votes) && votes >= 1 ? Math.min(votes, LIMITS.askVotes) : 1,
    ms: Number.isFinite(mins) && mins >= 1 ? Math.min(Math.round(mins) * 60_000, LIMITS.askMs) : LIMITS.askMs,
  };
}

const openAsks = (kit: Kit) => kit.store.list<Ask>("asks");

/** Put a question in WhatsApp and count it. The caller has checked everything. */
async function postAsk(kit: Kit, id: string, machineId: string, machine: Machine, target: Target, q: Question): Promise<void> {
  const where = target.own ? {} : { group: target.key };
  if (!target.own) {
    if (!(target.group.told >= NOTICE)) kit.send(copy.groupTold({ person: kit.person.name }), where);
    await saveGroup(kit, target.key, { ...target.group, told: NOTICE, lastLine: kit.now });
  }
  const label = copy.label({ person: kit.person.name, machine: machine.name });
  const ref = { ask: id } satisfies AskRef;
  // The poll stays in the chat when it ends (the Maker, 2026-12-04), so `keep`.
  if (q.options) kit.ask(q.question, q.options, { ref, ...where, keep: true, intro: copy.askIntro({ label }) });
  else kit.send(copy.askPlain({ label, question: q.question, own: target.own }), { ref, ...where });
  const ask: Ask = { ...q, at: kit.now, machine: machineId, group: target.own ? null : target.key, groupName: target.name, endAt: kit.now + q.ms, answers: [] };
  await kit.store.put("asks", id, ask as unknown as Json, ask.endAt);
  await bump(kit, "asks");
  if (!target.own) await bump(kit, `g:${target.key}`);
}

/**
 * A question is over. Its poll stays in the chat and takes no more answers, the group is told
 * it has ended, and what was answered becomes the call's outcome. Nothing that comes after
 * this is handed to any agent.
 */
async function closeAsk(kit: Kit, id: string, ask: Ask, why: "answered" | "time" | "paused" | "gone"): Promise<void> {
  kit.close({ ask: id } satisfies AskRef);
  await kit.store.delete("asks", id);
  // A group sees that it ended. In the person's own group their answer on the poll shows it, so only a question nobody answered is said.
  if (why !== "paused" && why !== "gone" && (ask.group !== null || !ask.answers.length)) kit.send(copy.askEnded({ poll: ask.options !== null, answered: ask.answers.length > 0, start: ask.question.length > LIMITS.askEndedChars ? `${ask.question.slice(0, LIMITS.askEndedChars).trimEnd()}...` : ask.question }), ask.group === null ? {} : { group: ask.group });
  // The owner hears of it in their own group, where they are (SDK 1.45.0: `group: null` is the main group).
  // Not when their own answer ended it: they were there.
  const byOwner = why === "answered" && ask.answers.at(-1)?.owner === true;
  if ((why === "answered" || why === "time") && ask.group !== null && !byOwner) kit.send(copy.voteIn({ group: ask.groupName, answered: ask.answers.length > 0, start: ask.question.length > LIMITS.askEndedChars ? `${ask.question.slice(0, LIMITS.askEndedChars).trimEnd()}...` : ask.question }), { group: null });
  const start = ask.question.slice(0, LIMITS.tapPreview);
  const say = ask.answers.length
    ? copy.say.answers({ group: ask.groupName, start, whose: ask.whose, answers: ask.answers.map((a) => ({ name: a.name ?? "Someone", owner: a.owner, text: a.text })) })
    : why === "paused"
      ? copy.say.askPaused({ group: ask.groupName })
      : why === "gone"
        ? copy.say.groupGone({ group: ask.groupName })
        : copy.say.noAnswer({ group: ask.groupName, start });
  await saveCall(kit, id, { at: kit.now, machine: ask.machine, state: ask.answers.length ? "answered" : "noanswer", say });
}

/**
 * One person's answer to an open question. A later answer from the same person replaces their
 * earlier one, and a vote taken back (no text) removes it.
 *
 * An answer counts until the end has been said. A question's time is checked each hour, so one
 * past its time and not yet closed still takes an answer: nobody was told it ended, and in the
 * person's own group their next message must not be thrown away as a late answer.
 */
async function takeAnswer(kit: Kit, id: string, ask: Ask, who: { id: string; name: string | null; owner: boolean }, text: string): Promise<void> {
  const rest = ask.answers.filter((a) => a.id !== who.id);
  if (!text) return void (await kit.store.put("asks", id, { ...ask, answers: rest } as unknown as Json, ask.endAt));
  const answers = [...rest, { ...who, text: masked(text).text.slice(0, LIMITS.saidChars), at: kit.now }];
  const next = { ...ask, answers };
  // For the owner, only the owner's answer ends it; the others are kept as information.
  const done = ask.whose === "owner" || ask.group === null ? who.owner : answers.length >= ask.votes;
  if (done) return closeAsk(kit, id, next, "answered");
  await kit.store.put("asks", id, next as unknown as Json, ask.endAt);
}

/** Every open question in a group ends: it was paused, or zelf-it left it. */
async function closeAsksIn(kit: Kit, key: string, why: "paused" | "gone"): Promise<void> {
  for (const a of await openAsks(kit)) if (a.data.group === key) await closeAsk(kit, a.key, a.data, why);
}

export default definePlugin({
  id: "zelf-it",
  version: "0.7.1",
  sdk: "1",
  name: "zelf-it",
  icon: "📟",
  tagline: "Your coding agent's results, sent to your WhatsApp when you say so.",
  // Also the WhatsApp description of every group Zelfred makes for it, where Zelfred adds the
  // help line and the page's address after it (512 characters in all). A member can copy the
  // middle lines into their own agent (the Maker, 2026-12-04): it sets up their own zelf-it.
  description:
    'A coding agent\'s results, sent through Zelfred. Each message names the computer it came from.\n\nYour own agent can send you results too. Paste this into Codex or Claude Code:\nSet up zelf-it for me: run "npx -y zelf-it setup" and do what it says.',
  groupName: copy.groupName(),
  price: 0,
  tier: 2,
  unlisted: true,
  permissions: ["hooks", "api", "groups", "members", "guests"],
  listing: {
    title: "zelf-it: Agent Results on WhatsApp | Zelfred",
    description: "Not listed. A private app: a coding agent sends its result to WhatsApp when its owner says so.",
    h1: "zelf-it",
  },
  welcome: copy.welcome(),
  help: copy.help(),
  schedules: [{ id: "tidy", hour: "hourly" }],

  async onMessage(event, kit) {
    const key = event.group ?? null;
    // The person's own group: nothing said in WhatsApp starts an agent, and there is nothing to set from here.
    if (key === null) {
      // The one thing the person's words do here: answer a question a machine asked in words.
      // A message with no words (only a tag) answers nothing.
      if (!event.text.trim()) return;
      const mine = { id: event.sender?.id ?? "owner", name: event.sender?.name ?? kit.person.name, owner: event.sender ? event.sender.owner === true : true };
      if (isAskRef(event.quotedRef)) {
        const ask = await kit.store.get<Ask>("asks", event.quotedRef.ask);
        // An answer after the question ended is not passed on.
        if (!ask) return kit.send(copy.askLate());
        if (ask.options === null) return void (await takeAnswer(kit, event.quotedRef.ask, ask, mine, event.text.trim()), kit.react(copy.GOT));
      }
      const plainOpen = (await openAsks(kit)).filter((a) => a.data.group === null && a.data.options === null);
      // With one question open, the next message is its answer. With several, a reply says which.
      if (plainOpen.length === 1 && !event.quotedRef) return void (await takeAnswer(kit, plainOpen[0].key, plainOpen[0].data, mine, event.text.trim()), kit.react(copy.GOT));
      if (plainOpen.length > 1) return kit.unsure(copy.askWhich({ n: plainOpen.length }));
      return kit.unsure(copy.unknown());
    }
    const group = await kit.store.get<Group>("groups", key);
    // Nothing is taken from a group before it has been told what this is.
    if (!group || !(group.told >= NOTICE)) return;
    const who = event.sender;
    // Any member stops lines to their group with one word. Only its owner turns them back on, on the page.
    // The whole message, exactly that word: "pause the video" is somebody's own talk.
    if (event.text.trim().toLowerCase() === copy.PAUSE) {
      if (!group.paused) {
        await saveGroup(kit, key, { ...group, paused: true, pausedBy: who?.name ?? null });
        await closeAsksIn(kit, key, "paused");
      }
      return kit.react(copy.PAUSED);
    }
    // While a group is paused nothing said there is kept.
    if (group.paused) return;
    // A reply to a question a machine asked in words is its answer, and is not kept as talk.
    if (isAskRef(event.quotedRef)) {
      const ask = await kit.store.get<Ask>("asks", event.quotedRef.ask);
      // A reply after the question ended is not handed to any agent, as an answer or as talk.
      if (!ask) return;
      if (ask.options === null && ask.group === key && who && event.text.trim()) return takeAnswer(kit, event.quotedRef.ask, ask, { id: who.id, name: who.name ?? null, owner: who.owner === true }, event.text.trim());
    }
    // Kept for `context`, and marked (silently) so that deleting it in WhatsApp removes it here.
    // Text only, with anything that looks like a key hidden before it is kept at all.
    const text = masked(event.text.trim()).text.slice(0, LIMITS.saidChars);
    if (text) {
      const saidKey = `${key}:${kit.now.toString(36).padStart(9, "0")}:${kit.id().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8)}`;
      await kit.store.put("said", saidKey, { at: kit.now, name: who?.name ?? null, owner: who?.owner === true, text } satisfies Said as unknown as Json, kit.now);
      kit.mark({ said: saidKey } satisfies SaidRef);
      const all = await kit.store.list<Said>("said", { prefix: `${key}:` });
      for (const old of all.slice(0, Math.max(0, all.length - LIMITS.contextMessages))) await kit.store.delete("said", old.key);
    }
    // A person who writes here for the first time is told once what the group is.
    if (!who || who.owner) return;
    const seen = `${key}:${who.id}`;
    if (await kit.store.get("people", seen)) return;
    // The day's limit first: a person is marked as told only when they were.
    if ((await count(kit, `told:${key}`)) >= LIMITS.toldPerGroupPerDay) return;
    await kit.store.put("people", seen, 1);
    await bump(kit, `told:${key}`);
    kit.send(copy.personTold({ person: kit.person.name }));
  },

  /** A message someone deleted for everyone is not handed to any agent afterwards. */
  async onDeleted(event, kit) {
    if (isSaidRef(event.ref)) await kit.store.delete("said", event.ref.said);
  },

  async onGroup(event, kit) {
    if (event.kind === "joined") {
      const had = await kit.store.get<Group>("groups", event.key);
      // Nothing is said on arrival: the group is told with the first line, and only then.
      return saveGroup(kit, event.key, had ? { ...had, name: event.name } : { name: event.name, short: null, paused: false, pausedBy: null, told: 0, allowed: [] });
    }
    await closeAsksIn(kit, event.key, "gone");
    await kit.store.delete("groups", event.key);
    for (const p of await kit.store.list("people", { prefix: `${event.key}:` })) await kit.store.delete("people", p.key);
    for (const s of await kit.store.list("said", { prefix: `${event.key}:` })) await kit.store.delete("said", s.key);
    // A line still waiting for its tap has nowhere to go.
    for (const t of await kit.store.list<Tap>("taps")) {
      if (t.data.group !== event.key) continue;
      kit.close({ tap: t.key } satisfies TapRef);
      await kit.store.delete("taps", t.key);
      const call = await kit.store.get<Call>("calls", t.key);
      if (call) await saveCall(kit, t.key, { ...call, state: "groupgone", say: copy.say.groupGone({ group: event.name }) });
    }
  },

  async onHook(event, kit) {
    if (!event.key.startsWith("m-")) return;
    const machineId = event.key.slice(2);
    const machine = await kit.store.get<Machine>("machines", machineId);
    if (!machine) return;
    const f = event.fields;
    const id = f.id ?? "";
    // A call with no usable id can't be answered, and one already done is never done twice.
    if (!CALL_ID.test(id) || (await kit.store.get("calls", id))) return;

    const done = (state: State, say: string, wait?: number) => saveCall(kit, id, { at: kit.now, machine: machineId, state, say, ...(wait === undefined ? {} : { wait }) });
    if (!machine.ready) return done("notready", copy.say.notReady());

    // The time is inside the signed body: a request captured on the way can't be sent again later.
    const at = Number(f.at);
    if (!Number.isFinite(at) || Math.abs(kit.now - at) > LIMITS.staleMs) return done("stale", copy.say.stale());
    if (machine.paused) return done("paused", copy.say.paused());
    // The machine has what it asked to read: no copy is kept.
    if (f.op === "got") {
      const of = CALL_ID.test(f.of ?? "") ? await kit.store.get<Call>("calls", f.of) : null;
      if (of && of.machine === machineId && of.state === "context") await saveCall(kit, f.of, { ...of, state: "got", say: copy.say.contextFetched() });
      // Kept after an answer is fetched: nothing.
      if (of && of.machine === machineId && of.state === "answered") await saveCall(kit, f.of, { ...of, state: "got", say: copy.say.answerFetched() });
      return done("got", copy.say.got());
    }
    if (f.op === "context") {
      const out = await readGroup(kit, machineId, (f.to ?? "").trim());
      return saveCall(kit, id, { at: kit.now, machine: machineId, ...out });
    }
    if (f.op !== "send" && f.op !== "ask") return done("unknown", copy.say.unknownOp());

    const to = (f.to ?? "").trim();
    const where = await resolve(kit, to);
    // A group of someone else's this person may send to as a guest.
    if (where && "guest" in where) return sendAsGuest(kit, id, machineId, machine, where.guest, f, done);
    const target = where ? where.own : null;
    if (!target) return done("nogroup", copy.say.noGroup({ to, groups: (await destinations(kit)).map(listed) }));
    // A group made from the page may not be there yet. Until it is, a line for it would land in
    // the person's own group: refused, with nothing held, counted or marked.
    if (!(await isMade(kit, target))) return done("notmade", copy.say.notMade({ group: target.name }));

    /**
     * The one tap: the first line or question from a machine into a group with members waits
     * for its owner. It has to be a tap in WhatsApp, because an agent that was tricked can
     * type but cannot tap. Returns true when the call was settled here.
     */
    const gate = async (held: Omit<Tap, "at" | "machine" | "group">, start: string): Promise<boolean> => {
      if (target.own || target.group.allowed.includes(machineId)) return false;
      // After "Not now" the owner is left alone for a while: a looping agent must not become a string of polls.
      const until = target.group.refused?.[machineId] ?? 0;
      if (until > kit.now) {
        await done("taprefused", copy.say.tapRefused({ group: target.name, minutes: Math.ceil((until - kit.now) / 60_000) }));
        return true;
      }
      const waiting = (await kit.store.list<Tap>("taps")).some((t) => t.data.machine === machineId && t.data.group === target.key);
      // One held line per machine per group. A second is not kept: its owner has not answered yet.
      if (waiting) {
        await done("tapwaiting", copy.say.tapWaiting({ group: target.name }));
        return true;
      }
      await kit.store.put("taps", id, { at: kit.now, machine: machineId, group: target.key, ...held } satisfies Tap as unknown as Json, kit.now);
      kit.ask(copy.tapQuestion({ machine: machine.name, group: target.name }), [copy.ALLOW, copy.NOT_NOW], {
        ref: { tap: id } satisfies TapRef,
        intro: copy.tapIntro({ machine: machine.name, group: target.name, start: start.slice(0, LIMITS.tapPreview) }),
        confirm: false,
        keep: TAP.keepPoll,
      });
      await done("tap", copy.say.tap({ group: target.name }));
      return true;
    };

    if (f.op === "ask") {
      const q = questionOf(f);
      if (typeof q === "string") return done("badask", q);
      if (!target.own && target.group.paused) return done("grouppaused", copy.say.groupPaused({ group: target.name, by: target.group.pausedBy }));
      // Three open at once per machine, the ones waiting for a tap included.
      const open = (await openAsks(kit)).filter((a) => a.data.machine === machineId).length + (await kit.store.list<Tap>("taps")).filter((t) => t.data.machine === machineId && t.data.ask).length;
      if (open >= LIMITS.openAsks) return done("asktoomany", copy.say.askTooMany({ max: LIMITS.openAsks }));
      const over = await overLimit(kit, target, "ask");
      if (over) return done(over.state, over.say);
      if (await gate({ parts: [], leftOut: false, hidden: 0, urgent: false, ask: q }, q.question)) return;
      await postAsk(kit, id, machineId, machine, target, q);
      return done("asked", copy.say.asked({ group: target.name }));
    }
    const { parts, hidden } = partsOf(f);
    if (!parts.length) return done("empty", copy.say.empty());
    if (!target.own && target.group.paused) return done("grouppaused", copy.say.groupPaused({ group: target.name, by: target.group.pausedBy }));

    // A few lines a minute per machine.
    const minute = lastMinute(kit, machine);
    if (minute.length >= LIMITS.linesPerMinute) {
      // Kept as a folded call. The package sends the line again with this call's id as `was`;
      // if no later try lands, the hourly tidy tells the group one line was not sent.
      const seconds = Math.ceil((LIMITS.minuteMs - (kit.now - minute[minute.length - LIMITS.linesPerMinute])) / 1000);
      // A later try that folds again is not a second lost line: its first try stands for the line.
      const first = CALL_ID.test(f.was ?? "") ? await kit.store.get<Call>("calls", f.was) : null;
      const again = first !== null && first.state === "folded" && first.machine === machineId;
      return saveCall(kit, id, { at: kit.now, machine: machineId, state: "folded", say: copy.say.folded({ seconds, perMinute: LIMITS.linesPerMinute }), wait: seconds, ...(again ? { settled: 1 as const } : {}) });
    }
    const over = await overLimit(kit, target);
    if (over) return done(over.state, over.say);

    const line = { parts, leftOut: f.more === "1", hidden, urgent: f.urgent === "1" };
    if (await gate(line, parts[0])) return;

    // A later try of a line that was folded: that line arrived after all.
    const was = CALL_ID.test(f.was ?? "") ? await kit.store.get<Call>("calls", f.was) : null;
    if (was && was.state === "folded" && was.machine === machineId && !was.settled) await saveCall(kit, f.was, { ...was, settled: 1 });
    return done("sent", await deliver(kit, machineId, machine, target, line));
  },

  async onGuestLine(event, kit) {
    const g = await kit.store.get<Group>("groups", event.key);
    if (!g) return { state: "guestgone", say: copy.say.guestGone() };
    if (g.made === 1 && !(await kit.groups.made(event.key))) return { state: "notmade", say: copy.say.notMade({ group: g.name }) };
    if (g.paused) return { state: "grouppaused", say: copy.say.groupPaused({ group: g.name, by: g.pausedBy }) };
    const mine = `gg:${event.key}:${event.guest.id}`;
    if ((await count(kit, mine)) >= LIMITS.groupLinesPerDay) return { state: "guestover", say: copy.say.groupOver({ group: g.name, limit: LIMITS.groupLinesPerDay }) };
    if ((await count(kit, `ga:${event.key}`)) >= LIMITS.groupLinesPerDayAll) return { state: "groupfull", say: copy.say.groupFull({ group: g.name, limit: LIMITS.groupLinesPerDayAll }) };
    // The owner's share is kept: guests together take no more than the rest.
    const guestsMax = LIMITS.groupLinesPerDayAll - LIMITS.ownerReserve;
    if ((await count(kit, `gq:${event.key}`)) >= guestsMax) return { state: "guestsover", say: copy.say.guestsOver({ group: g.name, limit: guestsMax }) };
    const where = { group: event.key };
    // The group is told what this is, and of this guest, before their first line.
    if (!(g.told >= NOTICE)) kit.send(copy.groupTold({ person: kit.person.name }), where);
    const told = g.guestsTold ?? [];
    if (!told.includes(event.guest.id)) kit.send(copy.guestJoined({ guest: event.guest.name?.trim() || copy.SOMEONE }), where);
    // A guest's line does not move the reading mark: that is the owner's last line.
    await saveGroup(kit, event.key, { ...g, told: NOTICE, guestsTold: told.includes(event.guest.id) ? told : [...told, event.guest.id] });
    const label = await guestLabel(kit, event.key, event.guest, event.line.machine);
    const parts = event.line.parts.slice(0, LIMITS.parts);
    parts.forEach((text, i) => {
      const last = i === parts.length - 1;
      kit.send(copy.line({ label, text: last && event.line.leftOut ? `${text}\n\n${copy.restLeftOut()}` : text, part: i + 1, parts: parts.length }), where);
    });
    await bump(kit, mine);
    await bump(kit, `ga:${event.key}`);
    await bump(kit, `gq:${event.key}`);
    let say = copy.say.sent({ to: g.name, parts: parts.length, leftOut: event.line.leftOut });
    if (event.line.hidden) say += copy.say.hidden({ n: event.line.hidden });
    return { state: "sent", say };
  },

  async onGuestDone(event, kit) {
    const gc = CALL_ID.test(event.callId) ? await kit.store.get<GuestCall>("guestcalls", event.callId) : null;
    if (!gc) return;
    await kit.store.delete("guestcalls", event.callId);
    await saveCall(kit, event.callId, { at: kit.now, machine: gc.machine, state: event.state as State, say: event.say });
    if (event.state === "sent") {
      await bump(kit, "lines");
      await bump(kit, `m:${gc.machine}`);
    }
  },

  async onGuest(event, kit) {
    if (event.side === "owner") {
      const g = await kit.store.get<Group>("groups", event.key);
      if (!g) return;
      const name = event.guest.name?.trim() || copy.SOMEONE;
      if (event.change === "added") {
        // The owner is told, not asked; the group hears of them once.
        kit.send(copy.guestAddedOwner({ guest: name, group: g.name }), { group: null });
        const where = { group: event.key };
        if (await isMade(kit, { own: false, key: event.key, name: g.name, group: g })) {
          if (!(g.told >= NOTICE)) kit.send(copy.groupTold({ person: kit.person.name }), where);
          const told = g.guestsTold ?? [];
          if (!told.includes(event.guest.id)) kit.send(copy.guestJoined({ guest: name }), where);
          await saveGroup(kit, event.key, { ...g, told: NOTICE, guestsTold: told.includes(event.guest.id) ? told : [...told, event.guest.id] });
        }
      } else {
        // Gone: if they come back, the group hears of them again.
        await saveGroup(kit, event.key, { ...g, guestsTold: (g.guestsTold ?? []).filter((x) => x !== event.guest.id) });
      }
      return;
    }
    if (event.change === "removed") kit.send(copy.guestRemoved({ group: event.name, owner: event.owner }), { group: null });
  },

  async onAnswer(event, kit) {
    if (isOfferRef(event.ref)) {
      // Only the person whose install this is answers for their agents.
      if (!event.sender?.owner) return;
      const refs = await kit.store.get<string[]>("offers", event.ref.offer);
      if (!refs) return;
      // A yes or no for one group: Yes (0) is its tick.
      const ticked = event.choices ?? [event.choice];
      const now = (await machines(kit)).map((m) => m.key);
      for (const [i, ref] of refs.entries()) {
        await kit.guests.answer(ref, ticked.includes(i));
        // The tick is the one tap for the machines there now.
        if (ticked.includes(i)) await kit.store.put("guesttap", ref, [...new Set([...((await kit.store.get<string[]>("guesttap", ref)) ?? []), ...now])] as unknown as Json, kit.now);
      }
      return;
    }
    if (isAskRef(event.ref)) {
      const ask = await kit.store.get<Ask>("asks", event.ref.ask);
      // An answer after the question ended is ignored.
      if (!ask || (event.group ?? null) !== ask.group) return;
      const s = event.sender;
      // In the person's own group there is nobody else.
      const who = s ? { id: s.id, name: s.name ?? null, owner: s.owner === true } : ask.group === null ? { id: "owner", name: kit.person.name, owner: true } : null;
      if (who) await takeAnswer(kit, event.ref.ask, ask, who, event.option);
      return;
    }
    if (!isTapRef(event.ref)) return;
    // Only the agent's owner allows. Their own group holds nobody else, and this is the second lock.
    if (event.sender && !event.sender.owner) return;
    const id = event.ref.tap;
    const tap = await kit.store.get<Tap>("taps", id);
    if (!tap) return;
    await kit.store.delete("taps", id);
    const call = (await kit.store.get<Call>("calls", id)) ?? { at: kit.now, machine: tap.machine, state: "tap" as State, say: "" };
    const settle = (state: State, say: string) => saveCall(kit, id, { ...call, state, say });
    if (tap.guest) return allowGuestTap(kit, id, tap, tap.guest, event.option === copy.ALLOW, settle);
    const machine = await kit.store.get<Machine>("machines", tap.machine);
    const group = await kit.store.get<Group>("groups", tap.group);
    const names = { machine: machine?.name ?? "That machine", group: group?.name ?? "that group" };

    if (event.option !== copy.ALLOW) {
      const minutes = Math.round(LIMITS.tapRefusedMs / 60_000);
      if (group) await saveGroup(kit, tap.group, { ...group, refused: { ...group.refused, [tap.machine]: kit.now + LIMITS.tapRefusedMs } });
      kit.send(copy.tapRefused({ ...names, minutes }));
      return settle("taprefused", copy.say.tapRefused({ group: names.group, minutes }));
    }
    if (!group) return void (kit.send(copy.tapTooLate({ why: copy.say.groupGone({ group: names.group }) })), await settle("groupgone", copy.say.groupGone({ group: names.group })));
    if (!machine) return void (await settle("unknown", copy.say.unknownOp()));
    // Allowed from now on, whatever becomes of this one line.
    const { [tap.machine]: _was, ...refused } = group.refused ?? {};
    const allowed: Group = { ...group, allowed: [...new Set([...group.allowed, tap.machine])], refused };
    await saveGroup(kit, tap.group, allowed);
    const target: Target = { own: false, key: tap.group, name: group.name, group: allowed };
    const stop = machine.paused ? { state: "paused" as State, say: copy.say.paused() } : allowed.paused ? { state: "grouppaused" as State, say: copy.say.groupPaused({ group: group.name, by: allowed.pausedBy }) } : await overLimit(kit, target, tap.ask ? "ask" : "line");
    if (stop) {
      kit.send(copy.tapTooLate({ why: stop.say }));
      return settle(stop.state, stop.say);
    }
    kit.send(copy.tapAllowed(names));
    if (tap.ask) {
      await postAsk(kit, id, tap.machine, machine, target, tap.ask);
      // Dated now: an open question's outcome must outlive the day the call was made on.
      return saveCall(kit, id, { ...call, at: kit.now, state: "asked", say: copy.say.asked({ group: group.name }) });
    }
    return settle("sent", await deliver(kit, tap.machine, machine, target, tap));
  },

  async onSchedule(_event, kit) {
    // A first line nobody allowed within a day is dropped, and its text with it.
    for (const t of TAP.dropWhenUnanswered ? await kit.store.list<Tap>("taps", { to: kit.now - LIMITS.tapMs }) : []) {
      kit.close({ tap: t.key } satisfies TapRef);
      await kit.store.delete("taps", t.key);
      const group = t.data.guest ? null : await kit.store.get<Group>("groups", t.data.group);
      // Its outcome is kept another day, so the agent can still be told.
      await saveCall(kit, t.key, { at: kit.now, machine: t.data.machine, state: "tapnone", say: copy.say.tapNone({ group: t.data.guest?.name ?? group?.name ?? "that group" }) });
    }
    // A question nobody ended closes at its time. Checked each hour, so its time is "at least":
    // until this says it ended, an answer still counts.
    for (const a of await kit.store.list<Ask>("asks", { to: kit.now })) await closeAsk(kit, a.key, a.data, "time");
    // What people said is kept two days at most.
    for (const s of await kit.store.list("said", { to: kit.now - LIMITS.contextMs })) await kit.store.delete("said", s.key);
    // What a machine read and never said it had: its text goes within the hour.
    for (const c of await kit.store.list<Call>("calls", { to: kit.now - LIMITS.keepContextMs })) {
      if (c.data.state === "context") await saveCall(kit, c.key, { ...c.data, state: "got", say: copy.say.contextFetched() });
    }
    // Outcomes are for the laptop to read once: a day is plenty.
    for (const c of await kit.store.list<Call>("calls", { to: kit.now - LIMITS.keepCallMs })) {
      if (!(await kit.store.get("taps", c.key)) && !(await kit.store.get("asks", c.key))) await kit.store.delete("calls", c.key);
    }
    for (const d of await kit.store.list("days", { to: kit.time.shiftDay(kit.today, -LIMITS.keepDays) })) await kit.store.delete("days", d.key);
    // Folded lines that no later try brought: say so once per machine, an hour at most after the fact.
    const lost = new Map<string, number>();
    for (const c of await kit.store.list<Call>("calls", { to: kit.now - RESEND_MS })) {
      if (c.data.state !== "folded" || c.data.settled) continue;
      lost.set(c.data.machine, (lost.get(c.data.machine) ?? 0) + 1);
      await saveCall(kit, c.key, { ...c.data, settled: 1 });
    }
    for (const [machineId, n] of lost) {
      const m = await kit.store.get<Machine>("machines", machineId);
      if (m) kit.send(copy.folded({ n, machine: m.name, perMinute: LIMITS.linesPerMinute }));
    }
  },

  api: {
    get: {
      result: {
        about: "The outcome of one call from a machine, by the id the machine gave it.",
        params: { id: "The call's id." },
        async run(kit, params) {
          const call = CALL_ID.test(params.id ?? "") ? await kit.store.get<Call>("calls", params.id) : null;
          return call ? { state: call.state, say: call.say, ...(call.wait === undefined ? {} : { wait: call.wait }) } : { state: "waiting", say: copy.say.waiting() };
        },
      },
      groups: {
        about: "The groups this person's machines can send to, by the names they answer to.",
        async run(kit, _params, scope) {
          return { groups: await destinations(kit, scope.groups) };
        },
      },
    },
  },

  web: {
    async load(kit) {
      const list = [];
      for (const m of await machines(kit)) list.push({ id: m.key, name: m.data.name, made: m.data.made, used: m.data.used, paused: m.data.paused, ready: m.data.ready === true, keyId: m.data.keyId ?? null, linesToday: await count(kit, `m:${m.key}`) });
      const groupList = [];
      for (const g of await groups(kit)) groupList.push({ key: g.key, name: g.data.name, short: g.data.short, about: aboutOf(g.data), made: g.data.made === 1, paused: g.data.paused, pausedBy: g.data.pausedBy, told: g.data.told >= NOTICE, allowed: g.data.allowed, linesToday: await count(kit, `g:${g.key}`), readsToday: await count(kit, `r:${g.key}`), guests: (await kit.guests.of(g.key)).map((x) => ({ id: x.id, name: x.name ?? copy.SOMEONE, at: x.at })), guestLinesToday: await count(kit, `gq:${g.key}`) });
      const waiting = (await kit.store.list<Tap>("taps")).map((t) => ({ id: t.key, machine: t.data.machine, group: t.data.group, ...(t.data.guest ? { guestGroup: t.data.guest.name } : {}), at: t.data.at, ask: t.data.ask !== undefined }));
      // Open questions, without their words.
      const asking = (await openAsks(kit)).map((a) => ({ id: a.key, machine: a.data.machine, group: a.data.group, at: a.data.at, endAt: a.data.endAt, answers: a.data.answers.length }));
      const asGuest = (await kit.guests.list()).map((g) => ({ ref: g.ref, name: g.name, owner: g.owner }));
      return { asGuest, looksLeft: Math.max(0, LIMITS.guestLooksPerDay - (await count(kit, "looks"))), machines: list, groups: groupList, waiting, asking, asksToday: await count(kit, "asks"), maxMachines: LIMITS.machines, linesToday: await count(kit, "lines"), limits: LIMIT_LIST };
    },
    actions: {
      /** Takes a guest off one of this person's groups. They are not offered it again. The page asks first. */
      async removeGuest(kit, { key, guest }) {
        const g = await kit.store.get<Group>("groups", String(key));
        if (!g) throw new Error(copy.errors.noSuchGroup());
        await kit.guests.remove(String(key), String(guest));
        await saveGroup(kit, String(key), { ...g, guestsTold: (g.guestsTold ?? []).filter((x) => x !== String(guest)) });
        return { ok: true };
      },
      /** Stops this person's agents sending to a group of someone else's. */
      async stopGuest(kit, { ref }) {
        await kit.guests.answer(String(ref), false);
        return { ok: true };
      },
      /** Looks again for groups of others this person is in, a few times a day, and asks about any new ones. */
      async lookAgain(kit) {
        if ((await count(kit, "looks")) >= LIMITS.guestLooksPerDay) throw new Error(copy.errors.looksUsedUp({ max: LIMITS.guestLooksPerDay }));
        await bump(kit, "looks");
        return { offered: await offerGuests(kit) };
      },
      /**
       * A new machine and its hook, not ready yet. The page then sets the hook's secret, makes
       * the machine's read key, and only then calls `readyMachine`.
       */
      async addMachine(kit, { name }) {
        const clean = cleanName(name);
        if (!clean) throw new Error(copy.errors.nameNeeded());
        const all = await machines(kit);
        if (all.length >= LIMITS.machines) throw new Error(copy.errors.tooMany({ max: LIMITS.machines }));
        if (all.some((m) => m.data.name.toLowerCase() === clean.toLowerCase())) throw new Error(copy.errors.nameTaken({ name: clean }));
        const id = kit.id().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16);
        await kit.store.put("machines", id, { name: clean, made: kit.now, used: null, paused: false, ready: false, keyId: null } satisfies Machine as unknown as Json, kit.now);
        return { id, hookKey: hookKey(id), hook: await kit.hooks.url(hookKey(id)) };
      },
      /** The page says the hook's secret is set and the read key exists (`keyId`: the key's id on the page). */
      async readyMachine(kit, { id, keyId }) {
        const m = await kit.store.get<Machine>("machines", String(id));
        if (!m) throw new Error(copy.errors.noSuchMachine());
        if (typeof keyId !== "string" || !keyId) throw new Error(copy.errors.keyNeeded());
        await kit.store.put("machines", String(id), { ...m, ready: true, keyId } as unknown as Json, m.made);
      },
      async renameMachine(kit, { id, name }) {
        const clean = cleanName(name);
        if (!clean) throw new Error(copy.errors.nameNeeded());
        const m = await kit.store.get<Machine>("machines", String(id));
        if (!m) throw new Error(copy.errors.noSuchMachine());
        if ((await machines(kit)).some((o) => o.key !== String(id) && o.data.name.toLowerCase() === clean.toLowerCase())) throw new Error(copy.errors.nameTaken({ name: clean }));
        await kit.store.put("machines", String(id), { ...m, name: clean } as unknown as Json, m.made);
      },
      async pauseMachine(kit, { id, paused }) {
        const m = await kit.store.get<Machine>("machines", String(id));
        if (!m) throw new Error(copy.errors.noSuchMachine());
        await kit.store.put("machines", String(id), { ...m, paused: paused !== false } as unknown as Json, m.made);
      },
      /**
       * The hook's address stops working at once. The page removes the machine's read key
       * FIRST (it is `keyId` in `load`), then calls this, so a key never outlives its machine.
       */
      async removeMachine(kit, { id }) {
        const m = await kit.store.get<Machine>("machines", String(id));
        if (!m) throw new Error(copy.errors.noSuchMachine());
        await kit.hooks.remove(hookKey(String(id)));
        await kit.store.delete("machines", String(id));
        // It is allowed nowhere any more, and nothing of its waits for a tap.
        for (const g of await groups(kit)) if (g.data.allowed.includes(String(id))) await saveGroup(kit, g.key, { ...g.data, allowed: g.data.allowed.filter((a) => a !== String(id)) });
        for (const t of await kit.store.list<Tap>("taps")) {
          if (t.data.machine !== String(id)) continue;
          kit.close({ tap: t.key } satisfies TapRef);
          await kit.store.delete("taps", t.key);
        }
        // Its open questions end with it, and nobody is left to read the answers.
        for (const a of await openAsks(kit)) {
          if (a.data.machine !== String(id)) continue;
          kit.close({ ask: a.key } satisfies AskRef);
          await kit.store.delete("asks", a.key);
          await kit.store.delete("calls", a.key);
        }
      },
      /**
       * The short name a group answers to ("lakshmi" for the group of two with her). Empty
       * takes it away. A name that already means another group is refused: a name must never
       * mean two.
       */
      async nameGroup(kit, { key, short }) {
        const g = await kit.store.get<Group>("groups", String(key));
        if (!g) throw new Error(copy.errors.noSuchGroup());
        const clean = cleanName(short, 30);
        if (clean && (await identifierTaken(kit, clean, String(key)))) throw new Error(copy.errors.shortTaken({ short: clean }));
        await saveGroup(kit, String(key), { ...g, short: clean || null });
        await describe(kit, String(key), { ...g, short: clean || null });
      },
      /** Who is in a group, by the names the person calls them. "tell asha" finds the one group Asha is in. */
      async setAbout(kit, { key, about }) {
        const g = await kit.store.get<Group>("groups", String(key));
        if (!g) throw new Error(copy.errors.noSuchGroup());
        const note = cleanAbout(about);
        const { members: _old, ...rest } = g;
        await saveGroup(kit, String(key), { ...rest, about: note });
        await describe(kit, String(key), { ...rest, about: note });
      },
      /**
       * A new WhatsApp group, made by Zelfred with the person in it, for an agent to send to. Its
       * name is what WhatsApp shows; its identifier means this group and no other; its members
       * are who the person says it is for. Zelfred adds nobody: the person adds them in WhatsApp.
       */
      async createGroup(kit, { name, identifier, about, members }) {
        const clean = cleanName(name, 25);
        if (!clean) throw new Error(copy.errors.groupNameNeeded());
        const id = cleanName(identifier, 30);
        if (!id) throw new Error(copy.errors.identifierNeeded());
        if (await identifierTaken(kit, id, null)) throw new Error(copy.errors.shortTaken({ short: id }));
        const note = cleanAbout(about ?? members);
        const all = await groups(kit);
        if (all.filter((g) => g.data.made === 1).length >= LIMITS.madeGroups) throw new Error(copy.errors.tooManyGroups({ max: LIMITS.madeGroups }));
        if ((await count(kit, "made")) >= LIMITS.madeGroupsPerDay) throw new Error(copy.errors.madeToday({ max: LIMITS.madeGroupsPerDay }));
        const base = `z-${plain(id).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 28) || "group"}`;
        const key = all.some((g) => g.key === base) ? `${base}-${kit.id().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 6)}` : base;
        // Locked: its description carries a line people paste into their agents, so only the person and I may change it (the Maker, 2026-12-04).
        await kit.groups.open(key, { name: clean, hello: copy.madeHello({ members: [] }), lockInfo: true });
        await saveGroup(kit, key, { name: clean, short: id, about: note, paused: false, pausedBy: null, told: 0, allowed: [], made: 1 });
        await describe(kit, key, { short: id, about: note });
        await bump(kit, "made");
        return { key };
      },
      /**
       * A new name for a group zelf-it made, as WhatsApp shows it. Members can't rename it there
       * (its info is locked), so this is where it is done. A group the person handed over is
       * theirs to name in WhatsApp.
       */
      async renameGroup(kit, { key, name }) {
        const g = await kit.store.get<Group>("groups", String(key));
        if (!g || g.made !== 1) throw new Error(copy.errors.noSuchGroup());
        const clean = cleanName(name, 25);
        if (!clean) throw new Error(copy.errors.groupNameNeeded());
        await kit.groups.rename(String(key), clean);
        await saveGroup(kit, String(key), { ...g, name: clean });
      },
      /** Stop using a group zelf-it made. The chat stays on the person's phone; nothing more goes there. */
      async closeGroup(kit, { key }) {
        const g = await kit.store.get<Group>("groups", String(key));
        if (!g || g.made !== 1) throw new Error(copy.errors.noSuchGroup());
        await kit.groups.close(String(key));
        await closeAsksIn(kit, String(key), "gone");
        await kit.store.delete("groups", String(key));
        for (const p of await kit.store.list("people", { prefix: `${key}:` })) await kit.store.delete("people", p.key);
        for (const s of await kit.store.list("said", { prefix: `${key}:` })) await kit.store.delete("said", s.key);
      },
      /** Only the group's owner turns lines back on, here. A member's word paused them. */
      async pauseGroup(kit, { key, paused }) {
        const g = await kit.store.get<Group>("groups", String(key));
        if (!g) throw new Error(copy.errors.noSuchGroup());
        const on = paused !== false;
        await saveGroup(kit, String(key), { ...g, paused: on, pausedBy: on ? (g.paused ? g.pausedBy : kit.person.name) : null });
        if (on) await closeAsksIn(kit, String(key), "paused");
      },
      /** Take back a machine's leave to send to a group: its next line there waits for a tap again. */
      async disallow(kit, { key, machine }) {
        const g = await kit.store.get<Group>("groups", String(key));
        if (!g) throw new Error(copy.errors.noSuchGroup());
        await saveGroup(kit, String(key), { ...g, allowed: g.allowed.filter((a) => a !== String(machine)) });
      },
    },
  },
});
