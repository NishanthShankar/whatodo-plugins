# 🌱 Habits

Build habits with two polls a day, morning and evening, and streaks, every day or only on the days you pick. Lives in its own WhatsApp group, "🌱 Habits".

## Commands

Send these in the Habits group.

| Message | What happens |
|---|---|
| `add meditate` | Starts a habit. 👍 |
| `add stretch in the morning` | Starts a habit in the morning check-in. `add read at 10pm` works too: a clock time means morning (before noon) or evening. 👍 |
| `add gym on mon wed fri` | Starts a habit for some days only (also `on weekdays`, `on weekends`). 👍 |
| `days gym tue thu` / `days gym every day` | Changes a habit's days. 👍 |
| `habits` | Lists habits with 🔥 streak, 🌅 or 🌙 when it was put in the morning or the evening by hand, 📅 days and a 14-day 🟩⬜ grid (▫️ = not one of its days). |
| `done meditate` / `undo meditate` | Logs or un-logs today. ✅ / 👍 |
| `stop meditate` | Stops tracking it (its history is kept). 👍 |
| `time morning` / `time evening` / `time off` | Which check-in habits without a mark are in, or stop asking about them. 👍 |
| `time meditate morning` / `time meditate evening` / `time meditate default` | Move one habit to the morning or the evening check-in, or back to the usual one. 👍 |
| `simple on` / `simple off` | Simple messages: when on, the check-in is just the habit's name and its streak, and a message that is only a habit's name (`meditate`, `Gym!`) logs it for today. Off by default. `quick log on` / `quick log off` still work. 👍 |
| `patient` / `punctual` | Patient: each check-in poll takes your ticks for 7 days, so a forgotten day can be ticked later and still counts for its streak. Punctual (the default): a poll closes for you when the next one comes. Anyone can say it in any Habits group, for themselves; the owner's pick is everyone's who never picked, and a pick of one's own stays when the owner changes theirs. 👍 |
| `delete polls on` / `delete polls off` | Whether a check-in poll for one habit (Yes or No) is deleted once you answer it (with a line saying what you chose) or stays so you can change it. A list of several habits always stays. Off by default. 👍 |
| `help` | This list. |

Anything else goes to Zelfred's intent model, so plain sentences work too: "I want to start going to the gym on mondays and thursdays", "finished my workout", "skipped reading today", "move gym to tuesdays", "check in with me at 8pm instead". Intents: `add_habit`, `log_done`, `missed`, `undo_done`, `remove_habit`, `set_days`, `set_time`, `default_time`, `list`, `set_me_up`, `help`; targets are the active habits (id to name). If the text doesn't say which habit, days or time, it asks.

Check-ins: twice a day, at 6am (morning) and 8pm (evening) in the person's own time. Each sends one poll listing the habits of that check-in that are due and not yet done: "🌱 Evening habits. Tick the ones you did today." with one line per habit, like "Read  🔥 5" (with simple messages on the question is just "Evening habits"). A tick logs the habit for that day; taking it back is no answer. More than twelve go out as polls of even size. When only one habit is due it is asked with Yes and No: "🌱 Did you Read today?  🔥 5". When anyone in the group is patient (the owner, or someone who takes part in one of its habits and picked it), each poll stays open for 7 days after its own (so up to 8 per check-in are open at once) and names its day in place of "today": "🌱 Evening habits, Sat 14 Nov. Tick the ones you did.", "🌱 Morning habits, Sat 14 Nov. Tick each one once it's done.", "🌱 Did you Read on Sat 14 Nov?  🔥 5", and with simple messages on "Evening habits, Sat 14 Nov" or "Sat 14 Nov: Read  🔥 5". A punctual person's tick on a poll that is no longer the latest is not counted, and they are told once a day: "Ravi, you're punctual, so Tue 10 Nov closed for you when the next poll came. I haven't counted that tick."

When it goes out: 6am and 8pm to start with. In a group where only its owner answers, each check-in then moves to the hour they usually answer it: the middle one of the hours they first answered on the last seven days, once there are five, kept between 5am and 10am (morning) or 6pm and 10pm (evening). First answers are kept in `answered` (key `<morning|evening>:<day>`, data the hour) for a month. With anyone else taking part, and in groups kept with other people, the hours stay 6am and 8pm.

How the poll behaves (the owner's decisions, 2026-11-18 and 2026-11-21):
- The poll is not deleted when answered, and no line is posted. The answer can be changed as often as you like.
- It closes when the same check-in goes out the next day. The old poll stays in the chat; a change on it is refused.
- With `delete polls on`, the first answer to a one-habit poll settles it: the poll is deleted and `*Read*: Yes` is posted.
- One person per group (no `members` permission), two options, so the list never runs long.
- Typing `yes`, `no`, `1` or `2` as a reply to the poll answers it too.

Check-in messages from before 2.0.0 still work: reacting ✅ 👍 💪 🔥 or ❌ ✖️ ❎ 👎 🚫 to one, or replying `yes` / `no`, logs that day, and every reaction gets a 👍 back.

### More groups, and other people

One install can have several Habits groups. Each is its own WhatsApp group and works the same way, on your own or with other people.

In your main Habits group:

| Message | What happens |
|---|---|
| `new group gym buddies` | Makes another Habits group. |
| `groups` | Lists your Habits groups. |
| `close group gym buddies` | Ends a group and closes its chat. What was logged is kept. |

A group you already have can be a Habits group too: add Zelfred to it, then pick Habits for it in your chat with Zelfred or on the web. It keeps its name and its people. `close group <its name>` stops Habits there without closing the chat.

In any Habits group, from anyone in it:

| Message | What happens |
|---|---|
| `add gym` (also `at 7am`, `on mon wed fri`) | Adds a habit there. You are doing it. 👍 |
| `habits` | Every habit there with everyone's streak, and the together streak. |
| `join gym` | Start doing a habit someone else added. 👍 |
| `leave gym` / `stop gym` | Stop doing it yourself. It goes on for the others, and is stopped altogether once nobody does it. 👍 |
| `done gym` / `undo gym` | Log or un-log your own today. ✅ / 👍 |
| `time gym morning`, `days gym mon wed` | For whoever added the habit, or the person whose group it is. 👍 |
| `set me up` / `hook me up` | Set up my profile and keep my streak (for someone who said Not now). |

How groups behave (the owner's decisions, 2026-11-18):
- No group is special. Any of them can be kept to yourself or shared: add whoever you like, with no step in between. Everyone in a WhatsApp group already sees everything in it, so nothing is explained or hidden.
- Anyone can add a habit. Only its adder, or the person whose group it is, can change when it is asked. Stopping is each person's own: it stops for whoever says it, and the habit ends only when the last person doing it steps out.
- People are optional doers. You do a habit once you add it, answer its poll or send `join`; nobody has to do every habit in a group.
- One poll per check-in for the whole group, kept so it shows who did what. Ticks can change until the next day's poll. Nothing is posted or reacted for an answer once other people take part.
- A habit several people do shows the together streak on its line: "Gym  Together 🔥 4". When it is the only one due, the Yes or No question carries everyone's standing: "🌱 Did you Gym today?  Together 🔥 4 · Avni 🔥 12 · Ravi 🔥 4". The together streak counts days everyone doing the habit said Yes; a person counts from the day they joined and stops counting after a week of silence.
- In the main group your own habits keep everything they had (reactions on old check-ins, simple messages, delete polls when you are alone in a habit). Habits friends add there are listed after yours.
- Everyone who takes part gets a streak, profile or not, shown in the group and on the web. Someone without a Zelfred profile gets one poll on their first answer: "Good start Avni. Let me create an account for you, so you can join the streak race too. Just vote Yes and I'll set it all up." Only their own vote counts: if someone else votes on it, Zelfred says once "I need consent from Avni for this, so only Avni's vote counts here." Yes records their agreement and lets them log in. Not now makes no profile, answers "No problem. Just ask me to set it up for you later if you change your mind.", and they are never asked again.
- A friend who asks for a group of their own is told to log in at app.zelfred.com and add Habits.
- A friend who logs in sees the habits they take part in on the web (`web.loadFor`): their own days and streak, the together streak and everyone's streaks. Nothing else of the owner's.
- Limits: 10 extra groups, 12 habits added per group.

## Schedules

| Id | When | Does |
|---|---|---|
| `checkin` | hourly | Asks about habits whose check-in hour is now. |

## Settings

| Key | Default | Meaning |
|---|---|---|
| `checkinHour` | `21` | Which check-in habits without an hour of their own are in: before noon is morning, else evening. `null`: they are not asked about. |
| `quickLog` | `false` | Simple messages: the check-in is just the habit's name and streak, and a message that is only a habit's name logs it for today. |
| `lateTicks` | `false` | The owner's mode, and everyone's in their groups who never picked one. Patient: a check-in poll takes their ticks for 7 days and a late tick counts for its own day. Off (punctual): a poll takes their ticks until the next one of the same check-in goes out. A person's own pick is `late` on their `people` record. |
| `deletePolls` | `false` | Delete a one-habit check-in poll once it is answered and post what was chosen. Off: the poll stays and the answer can be changed until the next day's check-in. A list of several habits always stays. |

## Data

| Collection | Key | Data | Sort |
|---|---|---|---|
| `habits` | habit id | `{ name, createdDay, archived, hour?, days? }` (`days`: 0 Sun to 6 Sat, unset/null = every day) | created time (ms) |
| `logs` | `<habitId>:<day>` | `1` | day |
| `missed` | `<habitId>:<day>` | `1` | day |
| `asked` | habit id | the day of its latest check-in | that day |
| `pacts` | group key | `{ name, created, closed? }` | created (ms) |
| `phabits` | habit id | `{ pact, name, createdDay, archived, hour?, days?, by }` | created (ms) |
| `pjoins` | `<habitId>:<personId>` | `{ name, since, last? }`: who is doing a habit | none |
| `plogs` / `pmissed` | `<habitId>:<personId>:<day>` | `1` | day |
| `pwait` | `<personId>:<habitId>` | `1`: answered before deciding on a profile | none |
| `people` | person id | `{ name, asked?, profile? }` | none |
| `pasked` | habit id | the day of its latest pact check-in | that day |

## Web page

Lockable. `load({ days? })` returns `{ today, timezone, habitHour, quickLog, deletePolls, lateTicks, habits: [{ id, name, hour, days, createdDay, streak, best, total, doneDays }] }`. Actions: `create`, `rename`, `archive`, `setDay`, `setHabitHour`, `setHabitDays`, `setHour`, `setQuickLog { on }`, `setDeletePolls { on }`, `setLateTicks { on }`, `createPact { name }` and `closePact { key }` (make and end a group), and for the owner's own side of a group habit `groupDay { id, day, done }`, `groupJoin { id, on }`, `groupRename { id, name }`, `groupHour { id, hour }`, `groupDays { id, days }`, `groupStop { id }`. Each group habit in `load` carries `mine: { joined, streak, best, total, doneDays }` and `me` on the owner's entry in `people`; nobody else's days can be changed from the page. `loadFor(sender, { days? })` returns `{ today, groups: [{ key, name, habits: [{ id, name, streak, total, doneDays, together, people: [{ name, me, streak }] }] }] }` for a friend: only habits they take part in. `load` also returns `groups: [{ key, name, closed, habits: [{ id, name, hour, days, together, people: [{ id, name, streak, total, doneDays }] }] }]`.

## Privacy

Permissions: `groups` (more than one Habits group) and `members` (other people in a group are heard).

In any Habits group, everyone in it is heard and can see everything posted there, including each other's answers on the polls. For each person doing a habit it stores the WhatsApp name they show, the days they said Yes or No, and whether they agreed to a Zelfred profile. A person's id here is not a phone number. Someone who says Not now has their answers deleted and nothing further kept.

Your own Habits group works the same way once you add someone to it: they are heard and can see everything posted there, including your check-ins. With nobody else in it, it reads only its own group's messages, its own stored data, the person's time zone and name. Stores habit names and the days they were done. A message it can't read, with its intent descriptions and your habit names, is sent by Zelfred to its intent model (jev) to be classified; Zelfred keeps only the answer, never the text.
