# Changelog

## [1.7.3] - 2026-12-11

### Changed

- Help's example for keeping two numbers at once is "flat 402 parking 17".

## [1.7.2] - 2026-12-06

### Changed

- Help and the group's description show how to count (gym 1, gym 2, gym 3, then gym alone adds 1). Help says a date like car insurance is told a week before and on the day, and its example for taking one out is "remove weight 89.5". The group's description says "from me", not "from Zelfred", for groups made from now on.

## [1.7.1] - 2026-12-06

### Fixed

- A date's message is no longer lost when 9 in the morning of its day never comes for the person (a move far east, or Zelfred down past its 3 hour catch up). Missed by up to 2 days, it goes late with an apology, naming its date, never "Today"; a missed week-ahead notice says the date is less than a week away. A date kept after its morning had passed (by when it was kept, not the day it was put under) is owed nothing (docs/timezones-research.md, section 15).

### Data

- None. The same `told:` rows mark what was sent.

## [1.7.0] - 2026-12-06

### Added

- Teaching in three tiers (the owner, 2026-11-27; `lessons.ts`). Elementary, on the first launch, in words: the welcome and the first keep's line. Primary, a picture card each, by an action or by days passing, whichever is earlier: a number can change (the first ask, or day 2), dates (the third keep, or day 3), who can see this (the fourth keep, or day 5), the graph (a second value under one word on a later day, or day 7), reactions (the sixth keep, or day 10). One card a day at most; a lesson already learnt by doing is dropped. To someone who has not answered since the last lesson the days stretch to 2, 5 and 10, and after 3 with no answer nothing more is sent. Secondary, only when they do the thing: the first count by name says once how to start again ("gym 0").
- A word that asks for quiet ("stop", "ok i know", "skip", "silence", "shut up", "enough" and the like) ends the teaching, days and all, with a 👍 and no words. Never in a message with a number, and never over a word that names something kept.
- The group's description lists what to send and what the reactions mean (`groupInfo`, SDK 1.49.0), for groups made from now on.

### Changed

- The welcome's example is the car number, and help's first example is "weight 90" (the owner, 2026-12-06: "I dont want amma ring size 14. move it to weight 90"). Help also names a date and counting.
- The graph line on a second value ("they make a graph now") is now the graph card, after the 👍.
- Needs SDK 1.49.0.


## [1.6.0] - 2026-12-06

### Security

- Showing a hidden value whole (a card number, a PIN) now takes the person's lock: their passkey, passphrase or recovery key, the same one across Zelfred. The page's `reveal` action is named in `web.locked`, so Zelfred refuses it without a fresh signature from that lock. Needs SDK 1.48.0.

## [1.5.0] - 2026-11-27

### Changed

- When NumberKeeper can't do something it says sorry, lightly, and never hands the work back (voice 10, the owner, 2026-11-26).
- A photo sent with no number and nothing kept just now is kept, and NumberKeeper asks "What number is it?". The photo goes with the next number sent within the hour, so it is never sent twice. After an hour it is let go.
- One name holding 2,000 values has its own line. Before, it got the line for 300 different things.
- On the page, a full name is named, with what to do.
- Counts are written in digits: "2 kept at once", "by its last 4 digits", "4 photos" (voice 11).

### Data

- New `state` row "photos": photos waiting for their number. Removed with everything else.

## [1.4.0] - 2026-11-27

### Changed

- The name people see is NumberKeeper (the owner, 2026-11-27), of the Keeper family. The id stays `digits-store`, and "digits" still lists everything. New groups are called "🔢 NumberKeeper".

### Data

- None.

## [1.3.0] - 2026-11-26

### Changed

- "remove weight 72.4" takes out that one value. Before, it was kept as a new label called "remove weight".
- A hidden value (a card number, a PIN) is marked 🔒 on the person's message every time. The words explaining it come with the first one only (the owner, 2026-11-26).

### Data

- `state/hiddenTaught`: 1 once a hidden value was explained in words.

## [1.2.0] - 2026-11-26

### Changed

- The first five minutes, in og-copy-bot's words as picked by the owner: a new welcome with a dry last line, "today or next year" in the first keep, "kept today" in every answer, the page named for everything kept, and "It will still be here next year." under the very first answer, once.

### Data

- `state/recalled`: 1 once the first answer was given.

## [1.1.0] - 2026-11-26

### Added

- Counting up by name. A label seen added to one at a time twice in a row (12, 13, 14) counts from then on: its name alone ("gym", "gym today") adds one and says the new count. "gym?", "gym count", "get gym" and "show gym" give the count. Any other bare label gives its number back, as before. The page can turn counting off for a label, and it stays off.

### Data

- `labels` may carry `counter` (true, or false when turned off on the page). Labels without it work as before.

## [1.0.0] - 2026-11-26

### Added

- Any number with a word for what it is, kept with its day: typed as people type them (5'6", 120/80, 1.5 lakh, 10k, MH 12 AB 1234, 12/03/1990), several in one message, a number alone when there is one label or once its word follows.
- Asking for one back: the latest and the first, every label that fits, the history, the list. Our own matching first; the sorting model only when that finds nothing, hearing labels and each value's shape, never a value.
- Correcting and taking out: a reply with the right number, undo, ❌, deleting the message, removing a label after asking.
- Card numbers and PINs locked: kept whole, shown masked. Aadhaar numbers kept with an offer to delete the message.
- Dates said back in words, and reminded: birthdays every year on the day, other dates still to come a week before and on the day.
- Two names for one person asked about once, and remembered.
- Photos kept with a value.
- A page: every label with a graph, every value to correct or remove, add on any day, remove everything.

### Data

- `labels`, `entries` and `state`, as in the README.
