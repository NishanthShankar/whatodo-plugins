/**
 * zelf-it's limits. The one place the code reads them from.
 *
 * Their home for people is the table "The limits" in docs/zelf-it-v1-brief.md (whatodo repo).
 * A change is made there and here in the same change. The page shows LIMIT_LIST under Info.
 */

export const LIMITS = {
  /** Lines a day, per sender. One send is one line however many parts it has. */
  linesPerDay: 30,
  /**
   * Lines a day from one person into a group that has members (every group but their own). The
   * Maker, 2026-12-04: "increase group limit to 20 per contact member". Questions count too.
   */
  groupLinesPerDay: 20,
  /** Lines a day into one group from everyone connected to it, once others can be. */
  groupLinesPerDayAll: 60,
  /** Questions a day, per sender. */
  asksPerDay: 20,
  /** Open questions at once, per machine. */
  openAsks: 3,
  /** How long a question stays open at most, and when no end was given. */
  askMs: 24 * 3600_000,
  /** The most answers a group question can be told to wait for. */
  askVotes: 50,
  /** Groups made from the page. Zelfred makes only a few new groups a day, for everyone. */
  madeGroups: 20,
  /**
   * Groups made from the page in one day, per person. Zelfred's own cap is shared by every app
   * and every person (about 5 a day), so one person's page can't use it all. The builder's
   * number, not yet the Maker's.
   */
  madeGroupsPerDay: 2,
  /**
   * Of a group's 60 lines a day, what guests together can never take: the owner's own share.
   * z-research-bot's advice, put to the Maker, not yet ruled.
   */
  ownerReserve: 20,
  /** Times a day the page may look again for groups of others this person is in. */
  guestLooksPerDay: 3,
  /** Characters of a group's note (its own words: who is in it, what it is for). */
  aboutChars: 200,
  /** Characters of a question shown in the line that says it ended. */
  askEndedChars: 60,
  /** Choices in a poll. */
  askOptions: 12,
  /** How long a first line waits for its owner's tap before it is dropped. */
  tapMs: 24 * 3600_000,
  /** After "Not now", lines from that machine to that group are refused this long without asking again. */
  tapRefusedMs: 3600_000,
  /** Characters of a held line shown in the poll that asks to allow it. */
  tapPreview: 80,
  /** Times a day a new person in a group is told what the group is. Zelfred's own lines, not counted against the group's 10. */
  toldPerGroupPerDay: 3,
  /** What `context` hands over at most: this many messages of a group... */
  contextMessages: 200,
  /** ...and none older than this. Older ones are removed. */
  contextMs: 48 * 3600_000,
  /** Times a day one machine may read groups. */
  readsPerDay: 50,
  /** How long what a machine read from a group waits for that machine to fetch it, if the machine never says it has. */
  keepContextMs: 3600_000,
  /** Characters kept of one message someone wrote in a group. */
  saidChars: 2000,
  /** Urgent lines a day, per sender. Counted; urgent changes nothing until Zelfred has quiet hours. */
  urgentPerDay: 3,
  /**
   * Lines a minute per machine; a line past them waits on the laptop until one is a minute old.
   * The Maker, 2026-12-04: 3 a minute (was 1).
   */
  linesPerMinute: 3,
  /** The minute those lines are counted over. */
  minuteMs: 60_000,
  /** Parts in a split result. */
  parts: 5,
  /** Characters of one part. A WhatsApp message holds 4,000 with the label and the part's number. */
  partChars: 3800,
  /** Machines a person can link (a machine needs a read key, and an install has 5). */
  machines: 5,
  /** A request older or newer than this against Zelfred's clock is refused. */
  staleMs: 5 * 60_000,
  /** How long a call's outcome is kept for the laptop to read. */
  keepCallMs: 24 * 3600_000,
  /** How many days of counts are kept. */
  keepDays: 7,
} as const;

/**
 * How the one tap behaves. The Maker ruled that it exists and what it asks; these three points
 * are the builder's defaults until the Maker answers, each one switch.
 */
export const TAP = {
  /** Whether the poll stays in the chat after it is answered. false: it is deleted, so it can't be changed. */
  keepPoll: false,
  /** What happens to a line nobody allowed in `LIMITS.tapMs`: it is dropped and the agent told. */
  dropWhenUnanswered: true,
} as const;
// The third point, whether a typed "allow" counts: Zelfred takes a typed answer to any poll
// (the option's number or its words), and a plugin can't switch that off. It is still the
// owner, on their phone, in WhatsApp, which is what the rule is for.

/**
 * Which telling of a group this is. A group is told once what zelf-it does there; raise this
 * the day what it must be told changes, and every group is told again before its next line.
 */
export const NOTICE = 1;

/** What the page shows under Info: the same rows as the brief's table. */
export const LIMIT_LIST: { what: string; limit: string }[] = [
  { what: "Lines a day, per sender", limit: "30" },
  { what: "Questions a day, per sender", limit: "20" },
  { what: "Open questions at once, per machine", limit: "3" },
  { what: "Lines a minute", limit: "3 per machine. A line past them is held on the laptop and sent when the first of them is a minute old. One that never arrives is counted in one line (\"4 more from laptop\")" },
  { what: "Urgent lines a day, per sender", limit: "3" },
  { what: "Lines a day into a group that has members", limit: "20 from each person connected to it, 60 in all" },
  { what: "Parts in a split result", limit: "5, numbered, the last saying the rest was left out" },
  { what: "Length of one part", limit: "1 WhatsApp message, about 4,000 characters" },
  { what: "Choices in a poll", limit: "12" },
  { what: "Answers a group question can wait for", limit: "50" },
  { what: "A question into a group that has members", limit: "Counts as one of that group's 10 lines a day" },
  { what: "Questions and the 3 lines a minute", limit: "Questions are outside it, and outside the 30 lines a day" },
  { what: "A question's end given in minutes", limit: "At least that long. Checked each hour, and an answer counts until the end is said" },
  { what: "An unanswered question", limit: "Closed after 24 hours" },
  { what: "A group poll with no end given", limit: "Ends at the first vote, or after 24 hours" },
  { what: "What context hands over", limit: "Up to 200 messages or 48 hours since zelf-it's last line" },
  { what: "Reads of groups a day, per machine", limit: "50" },
  { what: "After \"Not now\" on the one tap", limit: "That machine waits 1 hour before it may ask for that group again" },
  { what: "A first line waiting for the one tap", limit: "Dropped after 24 hours" },
  { what: "A new person told what the group is", limit: "Once each, at most 3 people a group a day" },
  { what: "Kept after an answer is fetched", limit: "Nothing but a count" },
  { what: "What was said in a group", limit: "Kept about 2 days. A message deleted in WhatsApp is removed. An edited one stays as first written: Zelfred is not told of edits" },
  { what: "In metrics", limit: "Counts only. Never text, a label or a group's name" },
  { what: "Over a limit", limit: "The command is refused with words, and you get one line that day in your own group" },
  { what: "Machines", limit: "5" },
  { what: "Groups made from the page", limit: "20. A new group can take until the next day: Zelfred makes only a few a day" },
  { what: "Groups made from the page in one day", limit: "2" },
  { what: "Lines a day from guests into one group", limit: "20 from each guest, 40 from all guests together, so the owner always has 20 of the group's 60" },
  { what: "Guests asking or reading", limit: "Not yet: a guest's agent can send lines only" },
  { what: "A group's note", limit: "One line, 200 characters. Any whole word of it finds the group, when no other group has that word" },
];
