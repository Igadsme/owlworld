# Changelog

## 5.0.0, in the making

- **People made by artists.** 44 people from Microsoft's Rocketbox library replace the generated ones, with any head on any outfit and recorded movement for standing, talking, and gestures.
- **Light.** Floors, wet streets, and glass reflect what is around them, edges stay steady while you move, the picture adapts to bright and dark like an eye, and things that touch the ground throw a small dark shade. Motion blur is a setting, off by default in reduced motion.
- **Trees.** Fuller crowns whose leaves are darker inside.
- **19 more fronts drawn from photographs**, among them the Architecture Building, Design I and II, Crawford Lab, the Shore Innovation Center, the Hornet Hub, The Summit II, Clendenin, and Mathematics & Statistics. That makes 96 of 142. [REFERENCES.md](docs/REFERENCES.md) lists every picture looked at, with its date and rights.
- **Heights put right.** The Summit II has five storeys instead of one, and the Hornet Hub one instead of three.
- **Kerbs** stand along roads and car parks, and leave gaps where people cross.
- [OTHER_SITES.md](docs/OTHER_SITES.md) says what it would take to add KSU Center, the Sports and Entertainment Park, Town Point, Chastain Pointe, and Paulding.
- **Rooms worth a look.** Twenty more scanned models stand indoors: bistro and lounge chairs, lab stools, microscopes and glassware, a drill press and a vice, plants, cakes, extinguishers, and fire alarms. Screens show readable timetables, code, and maps. Corridors have an oak rail, meeting rooms and labs glass walls, and lifts a cabin with doors that slide. Bins, water fountains, and televisions can be used.
- [INTERIOR_COVERAGE.md](docs/INTERIOR_COVERAGE.md) counts every room of all 115 open buildings.
- **Autumn leaves and spring petals** tumble down around you, thicker when the wind picks up. Wind comes in gusts, and a rainbow stands opposite a low sun after a shower.
- **More to hear.** Conversations of the people around you, without words; air from the ceiling, louder in a laboratory than among books; sleeves and trouser legs; leaves in the trees and under your feet; and the lift's chime.
- **A new shuttle**, modelled in Blender: a low electric bus with rows of seats, rails, a driver's place, and ceiling lights that come on at night.
- **A pickup truck** in the traffic and in the car parks, to drive like the other cars.
- **Doors open.** People walk to their door, get in, and sit down, and walk along the aisle of the shuttle. The car waits until the door is shut. Indicators blink on the side you turn to.
- **The campus has a year.** Exam weeks fill the libraries, graduation puts students in square caps on the terraces with their friends around them, breaks empty the paths, and summer is quiet. There are five new events, and the phone and the event board say what time of the year it is.
- **Friends and lines.** Friends spend the day side by side, strangers keep right on the paths, and the lines at the counters move up as people are served. Lessons fill a room instead of scattering over the building.
- The event board no longer shows weekly events on the wrong day.
- `npm run fronts` photographs single buildings in a few seconds.

## 4.0.0

- **Landmarks and housing drawn from photographs.** 21 landmarks and seven groups of residences on both campuses are rebuilt from pictures of the real buildings, in volumes of their own height.
- **Grounds.** Lawns, trees, clouds, brick, and pavement are new, made from CC0 photographs and scans, with softer colours in the final picture. A brick walk circles Campus Green. Leaves between the camera and you open up.
- **People move like people.** Walking, jogging, running, laughing, and sitting down follow recordings of real people, and everybody has a walk of their own.
- **Hair.** Hair grows lock by lock on each head, and long hair swings when its owner runs, turns, or stops. Eight new styles: short coils, high top, beach waves, long curls, puffs, box braids, twists, and cornrows.
- **Faces and clothes.** New eyes, brows, and lashes, softer folds, and calmer colours.
- **New clothes.** A fitted tee, a raglan shirt, leggings, and denim shorts.
- **Character creator.** Keep up to 12 outfits under a name, look at yourself in studio, noon, evening, or night light, and step close to the face.
- **Cars.** The sedan and the SUV are modelled anew in Blender, with real windows, lamps, door lines, alloy wheels, and paint that mirrors the sky. Every vehicle stands in its own soft shade.
- **Shadows reach further ahead.** The shadow map now covers what the camera looks at, not what lies behind it. Low sun no longer shines through buildings.
- **Rooms with light of their own.** Lamps throw pools, corners grow dark, and daylight falls in from the windows and follows the hour. Walls differ by building and by use: painted, oak, brick, tile, or a coloured band. Chairs take the colour of their building. Laptops, notebooks, cups, and trays lie on tables, pictures and notice boards hang on bare walls, and labs, workshops, whiteboards, and prints are drawn anew.
- **Inside the cars.** Seats, a dashboard, a wheel that turns, and clear windows. Drivers sit in the traffic, and `O` lets you drive from your own eyes.
- **Fuller campuses.** 412 people instead of 262. They wave back, clap along, and look round when somebody honks.
- **Recorded sounds.** Footsteps on stone, grass, wood, gravel, and snow, doors, dishes, pages, rain, birds, and crickets are real recordings under CC0.
- **Your own screen.** `U` switches between everything, only what matters, and nothing but the campus. A slider sets the size.
- **Faster drawing.** Distant buildings and the ground are drawn in a few large pieces. Campus Green on High takes 364 draw calls instead of 932, with the same picture.
- The server no longer freezes for 1.5 seconds when the first player joins.
- **Private tests.** `INVITE_ONLY=true` asks new players for an invitation code and their agreement. Everyone can send feedback and fault reports from the menu, and staff read them in the campus office. See [PRIVATE_BETA.md](docs/PRIVATE_BETA.md).
- `npm run studio` photographs people for review, and `npm run film` records one visit without a cut.

## 3.0.0

- **Landmark buildings.** 26 buildings have their own front: Kennesaw Hall's glass drum, the gate and round tower of the Carmichael Student Center, Burruss's stepped tower, and more. [BUILDING_COVERAGE.md](docs/BUILDING_COVERAGE.md) says for each whether it follows a photograph, a published text, or only its type. Kennesaw is tan brick, as in the photographs, and Marietta red.
- **Rooms behind every window**, with ceiling lights, furniture, and blinds, lit after dark.
- **Light effects.** Shaded corners, glow around bright spots, haze, sunbeams, and lens blur, with their own setting. Photo mode has background blur, brightness, and five films.
- **Fuller trees and lawns.** More than twice the leaves, light through the crowns, three kinds of grass, and worn edges along paths.
- **People up close.** Pores, strands, coils, natural hairlines, weave, and folds.
- **Raised lecture halls** in 57 rooms. Dining halls are split into areas.
- The Carmichael Student Center opens onto Campus Green, and the Academic Learning Center has five floors.
- **Things that move.** Shuttles run a route with six or eight stops on each campus, and cars, traffic lights, and stop signs fill the roads. Drive a car or a cart, or ride a bicycle or a scooter. See [VEHICLE_SYSTEM.md](docs/VEHICLE_SYSTEM.md).
- **Shuttle times.** The map shows stops, shuttles, and when the next one comes.
- **Weather and seasons.** Storms with thunder that follows the lightning, fog, and snow. Four seasons change leaves, lawns, and the length of the day. People open umbrellas in the rain.
- A new quest, Getting Around, and a new achievement.
- **Movement.** Feet stay where they stand while the body turns, and people lean into bends and into speeding up.
- **Faces.** Smiles, frowns, raised brows, and squints. Mouths follow the sound of a voice in voice chat; nothing is recorded.
- **Gestures for two.** Offer a handshake, a high five, a fist bump, or a hug to somebody close by. It only happens when they accept.
- People on campus make calls, drink coffee, read, and write. See [ANIMATION_SYSTEM.md](docs/ANIMATION_SYSTEM.md).
- **Balls to play with.** Pick up a basketball in a gym, or the beach ball on either campus, and throw it. Facing a basket, you shoot. The server works out where it goes and who scored.
- **Rooms with something in them.** Food halls have serving stations, cafés a counter with a menu board, and labs, studios, workshops, and gyms the equipment for their subject. Water fountains, vending machines, and recycling stand where you expect them, and lifts show their floor.
- **Every other building.** Residences have sloped roofs, porches, and balconies. Halls have a tall glass entrance, a stone base, and rain pipes. Parking decks show the cars and lights inside.
- **Streets.** Kerbs cast an edge, drains and manholes sit in the road, old asphalt is cracked, crossings end at the pavement, and the bays nearest a door are kept for people who need them. Parked cars have the same rounded bodies as moving ones.
- **About the real building.** The map tells what public map data says about each building, and separately what the game made up.
- About 950 rooms that should have been open were locked by mistake since 2.0. They are open now.
- **A phone.** Press `Y` for maps, messages, a camera with a gallery, friends, a calendar with reminders, shuttle times, the forecast, and settings. Pictures stay in the browser and are never uploaded.
- **Selfies and group pictures.** Hold the camera at arm's length, or call everyone close by together with a countdown.
- **Classes and clubs.** Sign up for one of six invented courses and take a seat while it is on, or join a club for double feathers at its meetings.
- **A week with its own days.** Career fair, film night, hackathon, open gym, and other events on their days. Weekends have no classes.
- **Gatherings.** Call a study group, picnic, game, or walk where you stand, for everyone or only your group.
- **People who know you.** 262 people wait in line, stand with friends, and go indoors when it rains. They remember your name, and tell you the way. See [NPC_SIMULATION.md](docs/NPC_SIMULATION.md).
- **Sound with a place.** Voices, steps, and engines come from where they are, walls dull them, and rooms echo by their size and furnishing. Footsteps differ on seven surfaces, in the wet, and in snow. See [AUDIO_ARCHITECTURE.md](docs/AUDIO_ARCHITECTURE.md).
- **Camera.** It moves to your shoulder for a conversation, gives a little on landing, and widens with speed. "Reduce motion" turns all of that off.
- **More photo mode.** Other light and weather, camera moves, a path through up to six views, tilt, lines in thirds, and 4K pictures.
- **A clearer screen.** A compass with your goal and friends, slimmer buttons that step aside while you walk or talk, and more in the pause menu. Settings has a switch for each.
- Asking to get off a second too early, while the vehicle is still rolling, now works as soon as it is slow.
- Two quests, First Class and Join In, and three achievements.
- The server spent up to 60 ms every half second on doors while somebody was indoors. It now takes about 1 ms.
- **More to wear.** A fade haircut, cargo trousers, short and long dresses, watches, and bracelets.
- **Asset registry.** `assets/registry.json` lists every shipped picture and model with its source, licence, size, and detail levels. `npm run assets:check` fails when a file is missing, changed, unlicensed, or too big.

## 2.0.0

- **Two real campuses.** The invented campus is gone. Kennesaw and Marietta follow the real footprints, heights, streets, walks, and ground, from OpenStreetMap, Overture Maps, and USGS data. Choose one when you start and take the shuttle to the other.
- **115 interiors** with up to six storeys, stairs, and lifts. Layouts are invented to suit each building.
- **New look.** Lit brick, precast, and glass, leafy trees, terrain, soft shadows, a sky that lights the scene, and windows you can see the campus through. Low, Medium, High, and Ultra settings.
- **New map** for each campus with search, streets, parking, routes with walking times, and floor plans.
- Characters saved in the old campus start again at the Kennesaw plaza with everything they own. Quests and people moved to real places.
- Positions of other players are sent to the nearest 3 cm, because the campuses are up to 1.6 km long.
- **Realistic people.** Bodies, faces, skin, hair, and clothes with natural proportions, 16 faces, two ages, and three frames to choose from. Feet stay planted, legs bend on steps, and people blink, glance, and look at whoever is near. Saved characters keep their clothes and get a neutral frame to change.
- **Voice you can hear.** You can listen without a microphone, a microphone that fails says why, and broken connections keep trying instead of giving up silently. Settings has a voice check for the microphone, speakers, network, and everyone near you. A public server sends all voice through its relay, so players do not see each other's internet address. See [VOICE_CHAT.md](docs/VOICE_CHAT.md).
- `npm run server -- --lan` lets other computers on your network join over HTTPS, which the microphone needs.
- The campus opens about twice as fast on slow computers, and the first visit picks graphics that suit the machine.
- **Camera and controls.** First person, a photo mode with a free camera, your own keys for every action, and game controllers.
- **New interface.** Dark, quiet panels in place of the cartoon look, on every screen.
- **Sound.** Traffic and shuttles by distance, and rooms that sound like their size and use.
- **A busier campus.** 212 people with timetables who study, eat, exercise, talk in groups, and use their phones.
- Rooms have paintings, notice boards, and varied equipment. Nights are readable and rain can be seen.
- `npm run performance` measures frame rate on your own computer, and `npm run acceptance` takes 30 review pictures from fixed places. See [VISUAL_ACCEPTANCE.md](docs/VISUAL_ACCEPTANCE.md) and [PERFORMANCE_REPORT.md](docs/PERFORMANCE_REPORT.md).

Also since 1.0:

- `npm run server` serves the built game at http://localhost:8787 without any settings. It used to answer "Not found".
- Starting or building with a Node.js version that is too old says so.
- A restore started in the same second as its backup could overwrite that backup with the current database. Backups now never replace each other, and `restore.sh latest` ignores the safety copies that restores make.
- If the moving backdrop behind the menu cannot load, the menu shows its still picture instead of an error screen.
- Tests cover 92.9% of statements, and the gate rose from 80/70/80/80 to 90/80/90/90 (statements, branches, functions, lines).
- Firefox and WebKit play the whole game in CI instead of three compatibility tests.

## 1.0.0

The prototype became a complete multiplayer game. Highlights:

- **Campus.** 13 buildings, 9 outdoor areas, and 8 interiors, all generated by code. Day and night, weather, five daily events, a day of sound.
- **People.** 75 NPCs with timetables and dialogue. A character creator with thousands of combinations and a walking, dancing, sitting rig.
- **Things to do.** 14 quests, 10 achievements, three minigames, a ball to kick, collectibles, shops, food, a wardrobe, a map with routes.
- **Together.** Accounts, guest passes, shared worlds, text chat, friends, groups, private messages, proximity voice, blocking, reporting, and a moderation office.
- **Server.** An authoritative Node.js server with PostgreSQL, migrations, metrics, rate limits, and a single-file production bundle.
- **Operations.** Docker image, Compose stack with HTTPS and a voice relay, daily backups, restore, and rollback, all covered by `npm run verify:infra`.

Changed since the prototype:

- React Three Fiber, Drei, and Rapier were replaced by three.js used directly and a small shared collision core ([ADR 1](docs/adr/0001-shared-deterministic-simulation.md)). The game's JavaScript went from 3.4 MB to under 1.4 MB.
- The `?test=1` teleport hook is gone. Test controls now exist only in a separate build.
- The browser tests start the right engine for each browser. Firefox and WebKit runs used to receive Chromium's executable path and arguments.

Fixed in the final review:

- Two requests could stop the server: a malformed upgrade request from anyone, and a broken frame from a signed-in player whose connection had just been refused.
- Moderators could lift or shorten a ban. Only admins can now.
- Changing a character's look from another tab while it was in a world put the old look back.
- Deleting an account deleted the group it owned. The group now passes to another member.

## M1.3 — Security remediation and release preparation

Upgraded Vitest, coverage/UI packages, and jsdom to remove all audited vulnerabilities. Added an explicit input regression test, independent browser CI matrix, full dependency audit, static Vercel configuration, deployment instructions, and updated release-readiness evidence. No deployment, tag, or pull request was created.

## 0.1.1 — Milestone 1.1 stabilization

Added deterministic player collision and movement state handling, pause/restart cleanup, camera orbit input, WebGL fallback detection, building and boundary colliders, a lazy-loaded gameplay chunk, full Chromium gameplay acceptance coverage, and updated verification documentation. No release tag was created.

## 0.1.0 release verification

M1.2 final verification added an independent WebGL diagnostic, a Mac hardware acceptance checklist, and a release-readiness report. Internal release remains blocked pending security, cross-browser, and hardware evidence; no tag or publication was performed.

## 0.1.0 — Milestone 1

Initialized the React, TypeScript, Vite, Three.js, R3F, Rapier, Zustand, Vitest, and Playwright foundation, with a procedural campus prototype, player controls, menus, settings, tests, and documentation.
