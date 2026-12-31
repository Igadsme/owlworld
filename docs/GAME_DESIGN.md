# Game design

## Idea

A campus you visit, not a level you beat. Ten minutes should be enough to run into someone, help somebody, and see something pretty. Nothing is lost by leaving.

## The loop

Pick a campus, meet Rowan on the Kennesaw plaza, and take the orientation tour. The tour teaches walking, prompts, buildings, and the map. After that, quests, events, and people each point to a new part of campus. Finishing things gives experience and feathers; feathers buy clothes and food; clothes and emotes are how you show up for others.

## The place

One unit is one metre. The two campuses are Kennesaw State University's real Kennesaw and Marietta campuses in Georgia, one shuttle ride apart here. You arrive on a small plaza by the student center at Kennesaw, or by the globe at Marietta. Buildings you can enter have a prompt at the door. [BUILDING_COVERAGE.md](BUILDING_COVERAGE.md) lists them.

A day lasts 48 minutes, a week seven of those days, and a season eight. Everyone sees the same time, weather, and events, computed from the clock.

| Event           | Where                      | What                            |
| --------------- | -------------------------- | ------------------------------- |
| Sunrise Stretch | Campus Green, Kennesaw     | Join the morning class          |
| Midday Market   | Campus Green plaza         | Stalls and bunting              |
| Pickup Game     | Marietta pitch             | Kick the ball into a goal       |
| Sunset Sessions | Legacy Gazebo, Kennesaw    | A band, lights, and an audience |
| Stargazing Club | New Alumni Field, Marietta | A telescope and blankets        |

These happen every day. Others have days of their own: a career fair, a study circle, open gym, film night, a morning ramble, robot night, and a hackathon. Exam weeks bring a late breakfast in Kennesaw and coffee in the Marietta library, breaks a lantern evening, and graduation day a ceremony on each campus. The calendar on the phone lists them and says what part of the year it is.

## Things to do

- **Getting around.** Shuttles, bicycles, scooters, carts, and cars ([VEHICLE_SYSTEM.md](VEHICLE_SYSTEM.md)).
- **The phone.** `Y` opens maps, messages, a camera, friends, a calendar, shuttle times, the forecast, and settings. Every app does something, and nothing needs the phone that the panels do not offer too.
- **Classes and clubs.** Six invented courses and four clubs. A class counts when you sit in its building while it is on; three finish a course. Clubs double what their meetings give.
- **Gatherings.** Call people together where you stand for ten minutes: study, a picnic, music, a game, a picture, a walk.
- **Balls.** Take a basketball in a gym, or the beach ball outdoors, with `E`. Press `E` again to throw it. Facing a basket within ten metres is a shot: standing still and close by it nearly always goes in, far away or running it seldom does.
- **Quests.** 18, from the tour to finding all 12 golden feathers. Steps react to what you do anywhere, so order is mostly yours.
- **Minigames.** A pop quiz, a pattern to repeat at a lab computer, and a rhythm workout. All are playable with the keyboard, and the server scores them.
- **Sitting, eating, emotes, the wardrobe, and lost property** are small on purpose.

## People

412 students and staff follow timetables: classes, meals, work, rest, sleep. Weekends differ from weekdays and rain from sun. They remember you, and each has a temper of their own ([NPC_SIMULATION.md](NPC_SIMULATION.md)). They walk real routes, use real chairs, and stay within a few minutes' walk, because distances are real and an hour lasts two minutes. 12 are named and have dialogue that depends on time and on your quests. They are computed from the clock, so every player sees the same person in the same place without network traffic.

## Being together

You see names, chat bubbles, and who is talking. Text chat carries 28 metres. Voice is full volume within 3 metres and silent at 22. Everyone can be muted, turned down, blocked, or reported from their profile. Visitors with a guest pass can chat locally but cannot send friend requests or private messages until they add an email.

## Look and sound

Brick, precast, and glass among trees, lit by a real sky: the aim is a believable university, not a toy. Low settings keep the same shapes with simpler light. The interface is dark glass at the edges of the screen, and its buttons step aside while you walk or talk. In a conversation the camera moves to your shoulder. Sound is partly recorded and partly synthesised, and comes from where it happens: birds, crickets, rain, engines, footsteps by surface, a bell on the hour.

## Comfort

Keyboard-only play, large text, reduced motion, camera sensitivity and inversion, separate volumes, lightning without flashes when motion is reduced, no timers outside minigames, and no penalties.
