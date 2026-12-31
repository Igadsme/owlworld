# People of the campus

412 people live on the two campuses: 12 with a name, a story, and written conversations, and a crowd of 240 in Kennesaw and 160 in Marietta. Nobody is simulated step by step. Where someone is and what they do is worked out from the world clock alone, so the server, every player, and solo play agree without sending a single message about it.

## Answering back

People near a player wave back, clap along, or laugh when the player does, after a moment and for a moment. One in four is too shy. A horn turns heads within 24 metres. This is `src/game/scene/reactions.ts`: it runs on each screen, changes nothing in the world, and follows from who the people are, so everyone sees much the same.

## A day

`npm run npcs` runs `shared/npc/roster.ts` and saves the result in `shared/npc/data/roster.json`. A person's day is a list of slots: a place, an hour, and what they do there.

- **Classes, meals, work, free time, sleep.** Students go to class, lecturers teach, staff look after buildings. Before 4:30 PM nearly half of a student's blocks are classes.
- **Days of the week.** Saturday and Sunday have no classes. Clubs, the career fair, film night, and other weekly events draw their own visitors on their own days.
- **The year.** It has 32 campus days, and `shared/env/calendar.ts` says what each is: classes, exam days, graduation, holiday breaks, or the summer term. The dates are the game's own and not those of any real university. In exam week students sit exams, and more than half again as many people study. On graduation day the graduates sit on the terraces in square caps, and stand together for pictures with whoever came to watch. Half the students leave for the summer and nearly everybody for the breaks. Clubs pause outside term time; what happens daily always happens, because quests count on it.
- **Friends.** Every fourth student shares the day of the one before: the seat beside them, the next place in the line, the same walk at the same time. On paths, friends walk side by side and strangers keep right, so people pass each other.
- **Lessons.** People pick the room that already has the most in it, so a class has listeners and not one person in an empty room.
- **Weather.** Places outdoors have a second choice indoors, taken when that part of the day is wet. Everyone knows the forecast, so they leave in time.
- **Seats.** A seat is promised to one person at a time. A test walks a whole year and finds no two people on one chair.
- **Groups and queues.** Friends with matching free time stand together in twos and threes. Whoever is hungry joins the end of a line, everybody closes up when the first is served, and who finds it full goes straight to a table. People wait at shuttle stops.
- **Punctual walks.** Every walk uses a real route measured beforehand. Late people hurry, and nobody leaves before they can arrive.

The file names every place once and stores walks as whole centimetres between corners (`shared/npc/pack.ts`). It holds twice as many walks as in 4.0 and is smaller. A walk is unfolded when somebody first takes it.

After a change to rooms, seats, schedules, or path finding, run `npm run npcs` again.

`npcPose` in `shared/npc/routine.ts` turns a person and a moment into a place, a direction, and an activity. The server works out everybody once for each moment that a rule asks about, and shares the answer between doors, traffic, and conversations.

## Talking

Named people have written conversations in `shared/npc/dialogue.ts`. The crowd talks about what they are doing, the weather, and what is on.

- **Temper.** Everyone is cheerful, dry, shy, or earnest, and stays that way.
- **Memory.** A person introduces themselves once. From the second day on they know the player's name, and after four days they greet a friend. The player's own progress holds this as one number per person, so it is saved with the character and works in solo play.
- **Clubs.** Members of the same club bring it up.
- **Directions.** Anyone in the crowd can say the way to the library, food, the student center, and the gym: a compass direction, minutes on foot, and a neighbouring building. The place then appears on the player's map. Directions start at the front door for somebody indoors.

## Fresh words from a service

This is optional and off. The game is complete without it, and no service is included.

An operator can set `NPC_LINES_URL` (and `NPC_LINES_TOKEN`, sent as a bearer token) to a service of their own that rewords what the crowd says first. The server sends:

```json
{
  "temper": "dry",
  "title": "Biology major",
  "activity": "relaxing",
  "place": "Campus Green",
  "hour": 12,
  "weather": "clear",
  "scripted": "This is the best seat on campus and I am not moving."
}
```

and expects `{ "line": "…" }` with at most 240 characters. Nothing about the player is sent: no name, no id, no chat. The written line is used when the service is slow (1.2 seconds), busy (8 at a time), down, or answers with links, markup, or line breaks. The answer cannot change choices, quests, or rewards. In production the address must use HTTPS.

## Limits

- People do not react to what players do, apart from stepping aside, looking, talking, and joining a gesture.
- Schedules repeat from week to week within a part of the year.
- In the summer and on graduation day some places in a line stay empty, because the plans of those who left are not filled by others.
- The crowd says a few lines per activity. A long stay will hear them again.
