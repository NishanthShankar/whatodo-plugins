# 🩸 Period Tracker

Keeps track of your periods on WhatsApp. When your period starts, send `period` or `today`. That's all you do. (`LMP`, short for last menstrual period, works too.) If the next one hasn't come when it usually does, it reminds you, and once more a week later. Then it waits for you. It learns your usual cycle from the dates you send. Lives in its own WhatsApp group, "🌙 Period Tracker".

Reminders are estimates from your own dates, not medical advice. Follow your doctor.

## Commands

Send these in the Period Tracker group. Dates can be `today`, `yesterday`, `3 days ago`, `9 nov`, `nov 9`, `9th Nov`, `9/11`, `9/11/2026` or `2026-11-09` (day first).

| Message | What happens |
|---|---|
| `period` / `periods` / `today` / `now` / `LMP` / `periods came` / `got my period` | Records today as the day your period started. No date means the day you send it. |
| `yesterday` / `9 nov` / `3 days ago` / `period 9 nov` / `LMP nov 9` / `my lmp was 9 nov` / `came on 4th` | Records that day. A date on its own is enough. Only needed when it didn't start today. |
| `last period` / `when was my last period?` / `last lmp` / `lmp?` | When your last period started, how long ago, and when the next one is (or was) due. |
| `history` | Your last 12 periods, the days between them, and how often they usually come. |
| `undo` | Removes the most recent date. 👍 |
| `delete 9 nov` | Removes the date recorded on that day. 👍 |
| `pregnant` | The reminders stop. It says only that. A new period date starts them again. |
| `not pregnant` | The reminders come back. 👍 |
| `moon` / `blood` | Messages start with 🩸; `moon` switches to 🌙 and `blood` back, any time. 👍 |
| `reminders off` / `reminders on` | Period reminders off or on. 👍 |
| `reminder time 8am` | The hour reminders arrive. |
| `help` | This list. |

What you get back: the first date you ever send is confirmed in words ("Got it: your period started Mon 9 Nov. From next time you'll just get a 👍."). After that a clear date only gets a 👍. Words come back only when something needs saying: the date changed one already recorded ("Changed: your last period started Thu 12 Nov (it was Mon 9 Nov)", for a date within 10 days of it), the date is older than your latest one, or it's in the future or unreadable. While the reminders are stopped, a new date starts them again with a 👍.

Answering a reminder: `yes` (or reacting ✅ to it) means your period started today; `started 2 days ago` or `14 nov` gives the day; `not yet` is fine too. You don't have to reply to the message itself: a plain `yes` is read as the answer to the last reminder. While the reminders are stopped, a bare `lmp` shows your last period, and reacting ✅ to that message means a new one started today.

Messages the commands don't cover ("my periods came on 9th nov", "kab tha last period") go to Zelfred's intent understanding: a period starting (the date is read from the sentence, today if there isn't one), asking for the last period, history, stopping or restarting the reminders, undo and help.

## Schedules

| Id | When | Does |
|---|---|---|
| `daily` | once a day at `reminderHour` | Counted from your latest LMP with your usual cycle C (28 days until learned): on day C "your period is due around now", and on day C+7 once more. Each is sent once per LMP (within a week of its day, in case a day is missed), nothing after that, and a new LMP starts over. Nothing is sent while the reminders are stopped. |

## Settings

| Key | Default | Meaning |
|---|---|---|
| `reminderHour` | `9` | Local hour (0-23) for reminders. |
| `cycleLength` | `28` | The cycle assumed until yours is learned. |
| `periodReminders` | `true` | The period reminders. |
| `symbol` | `blood` | The mark on its messages: `blood` (🩸) or `moon` (🌙). |

## How the timing is learned

- **Cycle:** the days between two LMPs. Gaps of 15 to 45 days count; a longer gap is a month you didn't send (or a pregnancy), not a cycle.
- **Usual cycle:** the median of your last 6 cycles, kept between 21 and 45 days. Until 3 cycles are known the missing ones count as 28 days, so one late month doesn't move the reminders but two in a row do. If your periods keep coming every 5 weeks, the reminders come at 5 and 6 weeks.

## Data

| Collection | Key | Data | Sort |
|---|---|---|---|
| `periods` | LMP day | `{ start }` (2.x rows may also have `end`, ignored) | LMP day |
| `pregnancy` | `current` | `{ since }`: the reminders are stopped, since that day. It holds no LMP: the LMP is always your latest in `periods`. (2.x stored `lmp` here; moved into `periods` on upgrade.) | none |
| `pending` | `ask`, `symbol` | `{ day }`: questions 3.1 asked. Neither is asked any more. | none |
| `sent` | `<stage>:<lmp>` (`due`, `again`; `upt` from 3.1), `unpaused:<day>` (a ✅ that restarted the reminders, so taking it back stops them again), and `first-lmp` once the first LMP was confirmed in words; 1.x and 2.x keys are left alone | `1` | LMP day |

## Privacy

Reads only the messages you send in its own group, its own stored data, your time zone and your name. Stores only your period dates, whether the reminders are stopped (and since when), and which reminders it already sent. Nothing leaves Zelfred, except that a message the commands don't understand is passed to Zelfred's intent model to work out what you meant. This is sensitive health data: on the Zelfred website, keep your account behind your PIN.
