/**
 * Everything zelf-it can say, captured exactly: in WhatsApp, and to the agent on the laptop.
 * A change here is a change people (or their agents) see.
 */
import { describe, expect, it } from "vitest";
import zelfIt from "..";
import * as copy from "../copy";
import { LIMIT_LIST } from "../limits";

describe("zelf-it copy", () => {
  it("what it says about itself", () => {
    expect({ welcome: zelfIt.welcome, help: zelfIt.help, groupName: zelfIt.groupName, tagline: zelfIt.tagline, description: zelfIt.description }).toMatchSnapshot();
  });

  it("lines in WhatsApp", () => {
    const label = copy.label({ person: "Meera", machine: "laptop" });
    expect({
      label,
      labelNoName: copy.label({ person: null, machine: "laptop" }),
      line: copy.line({ label, text: "Build done.", part: 1, parts: 1 }),
      part: copy.line({ label, text: "Build done.", part: 2, parts: 4 }),
      restLeftOut: copy.restLeftOut(),
      firstLine: copy.firstLine(),
      folded: copy.folded({ n: 4, machine: "laptop", perMinute: 3 }),
      overToday: copy.overToday({ limit: 30 }),
      unknown: copy.unknown(),
      tapQuestion: copy.tapQuestion({ machine: "laptop", group: "Harbor Support" }),
      tapIntro: copy.tapIntro({ machine: "laptop", group: "Harbor Support", start: "Deploy finished, 3 pages changed" }),
      tapOptions: [copy.ALLOW, copy.NOT_NOW],
      tapAllowed: copy.tapAllowed({ machine: "laptop", group: "Harbor Support" }),
      tapRefused: copy.tapRefused({ machine: "laptop", group: "Harbor Support", minutes: 60 }),
      tapTooLate: copy.tapTooLate({ why: "Not sent. Lines to Harbor Support are paused." }),
      groupTold: copy.groupTold({ person: "Meera" }),
      groupToldNoName: copy.groupTold({ person: null }),
      personTold: copy.personTold({ person: "Meera" }),
      groupOverToday: copy.groupOverToday({ limit: 10, group: "Harbor Support" }),
      askIntro: copy.askIntro({ label }),
      askPlainOwn: copy.askPlain({ label, question: "Ship it today or Monday?", own: true }),
      askPlainGroup: copy.askPlain({ label, question: "Ship it today or Monday?", own: false }),
      askEndedPoll: copy.askEnded({ poll: true, answered: true, start: "Ship it today or Monday?" }),
      askEndedPlain: copy.askEnded({ poll: false, answered: true, start: "Which branch?" }),
      askEndedNoAnswer: copy.askEnded({ poll: true, answered: false, start: "Ship it today or Monday?" }),
      guestOffer: copy.guestOffer(),
      guestOfferOne: copy.guestOfferOne({ group: "Thrinish", owner: "Meera" }),
      guestOption: copy.guestOption({ group: "Thrinish", owner: "Meera" }),
      guestJoined: copy.guestJoined({ guest: "Lakshmi" }),
      guestAddedOwner: copy.guestAddedOwner({ guest: "Lakshmi", group: "Harbor Support" }),
      guestRemoved: copy.guestRemoved({ group: "Thrinish", owner: "Meera" }),
      voteIn: copy.voteIn({ group: "Harbor Support", answered: true, start: "Ship it today or Monday?" }),
      voteInNoAnswer: copy.voteIn({ group: "Harbor Support", answered: false, start: "Ship it today or Monday?" }),
      askLate: copy.askLate(),
      askWhich: copy.askWhich({ n: 2 }),
      asksOverToday: copy.asksOverToday({ limit: 20 }),
      gotReaction: copy.GOT,
      pauseWord: copy.PAUSE,
      pausedReaction: copy.PAUSED,
    }).toMatchSnapshot();
  });

  it("what the agent is told", () => {
    expect({
      sent: copy.say.sent({ to: "zelf-it", parts: 1, leftOut: false }),
      sentParts: copy.say.sent({ to: "zelf-it", parts: 5, leftOut: true }),
      urgentCounted: copy.say.urgentCounted({ left: 2 }),
      urgentUsedUp: copy.say.urgentUsedUp(),
      groupFull: copy.say.groupFull({ group: "Harbor Support", limit: 60 }),
      guestsOver: copy.say.guestsOver({ group: "Harbor Support", limit: 40 }),
      guestNoAsk: copy.say.guestNoAsk({ group: "Thrinish", owner: "Meera" }),
      guestNoRead: copy.say.guestNoRead({ group: "Thrinish", owner: "Meera" }),
      guestGone: copy.say.guestGone(),
      folded: copy.say.folded({ seconds: 42, perMinute: 3 }),
      hidden: copy.say.hidden({ n: 2 }),
      hiddenOne: copy.say.hidden({ n: 1 }),
      notReady: copy.say.notReady(),
      over: copy.say.over({ limit: 30 }),
      paused: copy.say.paused(),
      stale: copy.say.stale(),
      empty: copy.say.empty(),
      noGroup: copy.say.noGroup({ to: "ravi", groups: ["zelf-it"] }),
      tap: copy.say.tap({ group: "Harbor Support" }),
      tapWaiting: copy.say.tapWaiting({ group: "Harbor Support" }),
      tapRefused: copy.say.tapRefused({ group: "Harbor Support", minutes: 42 }),
      tapNone: copy.say.tapNone({ group: "Harbor Support" }),
      groupPaused: copy.say.groupPaused({ group: "Harbor Support", by: "Asha" }),
      groupPausedNoName: copy.say.groupPaused({ group: "Harbor Support" }),
      groupOver: copy.say.groupOver({ group: "Harbor Support", limit: 10 }),
      groupGone: copy.say.groupGone({ group: "Harbor Support" }),
      contextHead: copy.say.contextHead({ group: "Harbor Support", n: 2 }),
      contextHeadOne: copy.say.contextHead({ group: "Harbor Support", n: 1 }),
      contextOlderLeftOut: copy.say.contextOlderLeftOut({ limit: 200 }),
      contextOnlyTwoDays: copy.say.contextOnlyTwoDays(),
      contextNone: copy.say.contextNone({ group: "Harbor Support" }),
      contextLineMember: copy.say.contextLine({ name: "Asha", owner: false, ago: "5 min ago", text: "the launch moved" }),
      contextLineOwner: copy.say.contextLine({ name: "Meera", owner: true, ago: "just now", text: "ok" }),
      contextOver: copy.say.contextOver({ limit: 50 }),
      contextOwn: copy.say.contextOwn(),
      contextNotAllowed: copy.say.contextNotAllowed({ group: "Harbor Support" }),
      contextPaused: copy.say.contextPaused({ group: "Harbor Support", by: "Asha" }),
      contextFetched: copy.say.contextFetched(),
      got: copy.say.got(),
      notMade: copy.say.notMade({ group: "Project" }),
      asked: copy.say.asked({ group: "Harbor Support" }),
      answersOwner: copy.say.answers({ group: "Harbor Support", start: "Ship it today or Monday?", whose: "owner", answers: [{ name: "Asha", owner: false, text: "Monday" }, { name: "Meera", owner: true, text: "Today" }] }),
      answersGroup: copy.say.answers({ group: "Harbor Support", start: "Ship it today or Monday?", whose: "group", answers: [{ name: "Asha", owner: false, text: "Monday" }] }),
      answersNoOwner: copy.say.answers({ group: "Harbor Support", start: "Ship it today or Monday?", whose: "owner", answers: [{ name: "Asha", owner: false, text: "Monday" }] }),
      noAnswer: copy.say.noAnswer({ group: "Harbor Support", start: "Ship it today or Monday?" }),
      askPaused: copy.say.askPaused({ group: "Harbor Support" }),
      answerFetched: copy.say.answerFetched(),
      askEmpty: copy.say.askEmpty(),
      askOneOption: copy.say.askOneOption(),
      askOptionLong: copy.say.askOptionLong(),
      askSameOption: copy.say.askSameOption(),
      askLong: copy.say.askLong({ max: 255 }),
      askTooMany: copy.say.askTooMany({ max: 3 }),
      askOver: copy.say.askOver({ limit: 20 }),
      unknownOp: copy.say.unknownOp(),
      waiting: copy.say.waiting(),
    }).toMatchSnapshot();
  });

  it("errors on the page, and the limits under Info", () => {
    expect({
      nameNeeded: copy.errors.nameNeeded(),
      nameTaken: copy.errors.nameTaken({ name: "laptop" }),
      tooMany: copy.errors.tooMany({ max: 5 }),
      madeToday: copy.errors.madeToday({ max: 2 }),
      looksUsedUp: copy.errors.looksUsedUp({ max: 3 }),
      noSuchMachine: copy.errors.noSuchMachine(),
      keyNeeded: copy.errors.keyNeeded(),
      noSuchGroup: copy.errors.noSuchGroup(),
      shortTaken: copy.errors.shortTaken({ short: "lakshmi" }),
      limits: LIMIT_LIST,
    }).toMatchSnapshot();
  });
});
