# Changelog

All notable changes to this plugin. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow the rules in `docs/releasing.md`.

## [0.7.1] - 2026-12-04

### Changed
- A guest's lines are labelled with their name alone ("Dr GP's GP Air"), as the Maker asked. The last 4 digits of their number come back only where their name, or their first name, reads like the owner's or another guest's (titles such as Dr, Mr, Mrs, Ms, Miss, Prof, Sri, Shri and Smt passed over, so "Dr GP" is GP), compared by how it reads: accents off, look-alike letters folded (Cyrillic and Greek that look Latin, 0 and o, 1, l and i, rn and m).

## [0.7.0] - 2026-12-04

### Changed
- A group's people list is now a short note, in the person's own words: often who is in it, often what it is for (the Maker: "it will be a description more than who is in... a mini internal description most of the time"). One line, 200 characters at most, WhatsApp's marks taken out. Any whole word of it, or whole words in a row, finds the group; part of a word never does. Exactly one group across one's own and others' groups still decides, as in 0.6.0. A list saved before is read as the note, word for word (the Maker). It is zelf-it's own note, not the WhatsApp group's description.
- An identifier fits by its whole words too: "nishanth-gayathri" answers to "nishanth" (the Maker). Among the person's own groups, exactly one identifier match wins before names and notes; two send nothing. Between one's own and others' groups nothing changes: both fitting send nothing.
- Page action `setAbout` replaces `setMembers`; `createGroup` takes `about`.

## [0.6.0] - 2026-12-04

### Changed
- A guest finds a group of someone else's by its identifier, its name, or a person its owner listed in "Who is in it". Who made a group plays no part (the Maker: "who created has nothing to do with becoming a candidate"), so the owner-name match of 0.5.1 is gone. What another owner typed never outranks the person's own: if their own groups and others' both fit, nothing is sent; only others' fit, exactly one by any of the three sends, with no ranking between owners.
- Each group tells guests' side its identifier and people when they are saved on the page (SDK 1.47.0). Older lists are not shared until saved again: nothing is published without the owner seeing it.

## [0.5.1] - 2026-12-04

### Added
- A guest's agent finds a group of someone else's by its owner too ("send this to nishanth"), when exactly one such group fits.

## [0.5.0] - 2026-12-04

### Added
- Guests (SDK 1.46.0, the "guests" permission). Someone with zelf-it of their own who is in another person's zelf-it group is asked once, in their own group, whether their agents may send there. A tick list for several groups, a yes or no for one. Ticked, their agent's line to that group goes through Zelfred's checks to the owner's side, which posts it under their name and machine. Guests send lines only: no questions, no reading yet.
- The owner is told, not asked, in their own group, and the group hears of each guest once. The page lists each group's guests and can take one off. A guest's page lists the groups it sends to, with a way to stop, and "Look again" (3 a day).
- Limits: 20 lines a day from each guest into a group, and 40 from all guests together, so the owner always has 20 of the group's 60. A guest named like the owner or another guest is labelled with the last 4 digits of their number. A guest's line doesn't move the owner's reading mark.

## [0.4.0] - 2026-12-04

### Added
- When a question in another group ends, the owner is told in their own group ("The vote is in"), unless their own answer ended it. Their agent may have stopped waiting long ago. Needs SDK 1.45.0.
- 2 groups a day made from the page, per person, so one page can't use up the few groups Zelfred makes a day for everyone.

## [0.3.1] - 2026-12-04

### Changed
- 3 lines a minute per machine, up from 1 (the Maker). A line past them waits until the first of them is a minute old.

## [0.3.0] - 2026-12-04

### Changed
- A group made from the page is locked: only its admins (the person and Zelfred) can change its name and description, since its description holds a line people paste into their agents.
- 20 lines a day into a group with members, up from 10 (the Maker: 20 for each person connected to it, 60 in all once others can be).

### Added
- A group made from the page can be renamed on the page.

## [0.2.5] - 2026-12-04

### Fixed
- A password in a link that sits inside another link's address (`?next=https://user:pass@host`) is hidden too.

## [0.2.4] - 2026-12-04

### Changed
- The description of a group Zelfred makes for zelf-it says how a member sets up their own agent, in a line they can copy into Codex or Claude Code. It sets up their own zelf-it.

## [0.2.3] - 2026-12-04

### Fixed
- A password in a link (`https://user:password@host`) is always hidden, however short, and a user name that looks like a key is hidden too. 0.2.2 took them for part of the host and let them through.

## [0.2.2] - 2026-12-04

### Fixed
- A link's host is never hidden as if it were a key: a public file address like `pub-<id>.r2.dev` arrives whole. What follows the host is still checked, so a signature in a link is still hidden.

## [0.2.1] - 2026-12-04

### Fixed
- A line, a question or a read for a group made from the page that is not on WhatsApp yet is refused in words. Before, it went to the person's own group and the agent was told it was sent.

## [0.2.0] - 2026-12-04

### Added
- A group can be made from the page: a name, an identifier that means this group and no other, and who it is for. Zelfred makes the group with the person in it; the person adds the others in WhatsApp.
- A group answers to its identifier, its name, and the people in it ("tell avni"), when exactly one group fits. The people can be named for any group on the page.
- A group made from the page can be stopped there.

## [0.1.0] - 2026-12-03

A preview: it can change between minors.

### Added
- Machines: add, rename, pause and remove one on the page. Each has its own address to post to.
- A machine sends a line to the person's own group. Every line names the machine it came from.
- A long result arrives as up to 5 numbered messages.
- Limits: 30 lines a day, 1 line a minute per machine with the rest counted in one line, 3 urgent a day.
- Text that looks like a key is hidden before a line is sent, and the agent is told how many pieces were hidden.
- A machine sends nothing until the page has set its secret and made its read key.
- Groups the person hands over: found by name or by a short name set on the page, never guessed.
- The one tap: a machine's first line into such a group waits for its owner to allow it in WhatsApp.
- A group is told once what this is, and a new person there once. Anyone there stops lines with `pause`.
- 10 lines a day into a group with other people.
- An agent can read what was said in a group since its last line there: 200 messages or 48 hours at most, each with who said it. A message deleted in WhatsApp is not handed over.
- An agent can ask: a poll or a question in words, for its owner or for the group. The poll stays when it ends, the group is told it ended, and an answer after that is ignored. 20 a day, 3 open at once per machine, 24 hours at most.
- A read endpoint for the outcome of each call, and one for the groups a machine can send to.

### Data
- New collections: `machines`, `groups`, `people`, `calls`, `asks`, `taps`, `said`, `days`, `state`.
