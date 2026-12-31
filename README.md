# OwlWorld

A multiplayer 3D university campus you walk around in a browser. Make a character, meet people, talk to them by voice when you stand close, go inside more than a hundred buildings, take the shuttle between campuses, and catch the sunset concert.

![A campus shuttle, a cyclist, and Kennesaw Campus in the morning](docs/images/acceptance/road.jpg)

OwlWorld follows the real geography of Kennesaw State University's Kennesaw and Marietta campuses, built from OpenStreetMap, Overture Maps, and USGS data. Buildings stand where they really stand, at their real size; their rooms are our own invention. It is not made, endorsed, or sponsored by the university and uses none of its logos or artwork.

## Play it on your computer

You need [Node.js](https://nodejs.org) 22.12 or newer. Nothing else: the server brings its own development database.

```sh
npm ci
npm run build
npm run server
```

Then open http://localhost:8787. To change the code and see it at once, use the [development setup](docs/DEVELOPMENT_SETUP.md) instead.

`npm run seed` adds four ready-made accounts, one of each role. Open a second browser or a private window to be two people at once. `npm run server -- --lan` lets other computers on your network join, with voice; it prints the address to open. Without the server the game still runs as solo play.

| Key              | Does                    | Key   | Does            |
| ---------------- | ----------------------- | ----- | --------------- |
| `W` `A` `S` `D`  | Walk                    | `M`   | Map             |
| `Shift`          | Run                     | `J`   | Journal         |
| `Space`          | Jump                    | `B`   | Backpack        |
| Drag, or `Q` `C` | Look around             | `P`   | People          |
| `O`              | First person            | `K`   | Photo mode      |
| `E`              | Do what the prompt says | `G`   | Emotes          |
| `Enter`          | Chat                    | `Esc` | Close, or pause |
| `Y`              | Phone                   | `N`   | Horn or bell    |
| `U`              | Show less on screen     | `H`   | Other shoulder  |

Every key can be changed in the game under Settings, Controls. A game controller works too.

## What is in it

- Two campuses with 142 named buildings, real streets, walks, and hills. 115 buildings can be entered, up to six storeys with stairs and lifts
- A day that lasts 48 minutes, four seasons, storms, fog, and snow, and a week with its own events, classes, and clubs
- Shuttles with stops and times, traffic, and bicycles, scooters, carts, and cars to drive
- 18 quests, 15 achievements, 3 minigames, a match ball, collectibles, a shop, food, and a wardrobe
- 412 students and staff with timetables who queue, shelter from the rain, and remember you, 12 of them with a name and something to say
- A phone with maps, messages, camera, calendar, shuttle times, and more
- Basketballs to shoot, gestures for two, selfies, and a photo mode with 4K pictures
- A map of both campuses with search, routes, walking times, and floor plans
- Accounts or guest passes, up to three characters each, and progress that follows you between computers
- Shared worlds for 50 people each, with friends, groups, private messages, blocking, reporting, and moderation
- Voice chat between people standing near each other, with or without a microphone of your own. It is off until you turn it on and is never recorded. [How it works, and what to do when it does not](docs/VOICE_CHAT.md)
- Keyboard-only play, large text, reduced motion, and WCAG AA contrast on every screen

![Inside the library](docs/images/acceptance/library-reading.jpg)

## Commands

| Command                    | What it does                                                                |
| -------------------------- | --------------------------------------------------------------------------- |
| `npm run check`            | Formatting, lint, types, unit tests, and the production build               |
| `npm run verify:start`     | Starts the built game as described above and checks that it answers         |
| `npm test`                 | Unit tests                                                                  |
| `npm run test:integration` | Server tests on a throwaway PostgreSQL                                      |
| `npm run test:coverage`    | Both of the above with coverage thresholds                                  |
| `npm run test:e2e`         | Browser tests. `PLAYWRIGHT_BROWSER=firefox`, `webkit`, or `all` for others  |
| `npm run test:load`        | 50 simulated players against the built server                               |
| `npm run test:security`    | Dependency audit and the authorization, abuse, and hostile input tests      |
| `npm run verify:infra`     | Runs the deployment stack in Docker, including backup, restore, rollback    |
| `npm run assets`           | Rebuilds the compressed 3D props from code                                  |
| `npm run geo`              | Rebuilds the campus files from the map data                                 |
| `npm run npcs`             | Works out everyone's day and walks again after the campus or a room changes |
| `npm run geo:report`       | Rewrites the building inventory and coverage lists                          |
| `npm run performance`      | Measures frame rate in the Chrome on your computer and prints a table       |
| `npm run acceptance`       | Takes the review pictures from fixed places                                 |
| `npm run demo`             | Films short pieces of play, frame by frame                                  |
| `npm run film`             | Films one visit of more than five minutes without a cut                     |
| `npm run studio`           | Photographs people against a plain background                               |
| `npm run screenshots`      | Retakes the pictures in `docs/images`                                       |

## Read more

- [Architecture](ARCHITECTURE.md) and [multiplayer design](docs/MULTIPLAYER_ARCHITECTURE.md)
- [Development setup](docs/DEVELOPMENT_SETUP.md), [testing](docs/TESTING.md), and [contributing rules](CLAUDE.md)
- [Game design](docs/GAME_DESIGN.md)
- [Where the campuses come from](docs/GEOSPATIAL_PIPELINE.md), the [building inventory](docs/CAMPUS_INVENTORY.md), and [what is finished](docs/BUILDING_COVERAGE.md)
- [People](docs/CHARACTER_PIPELINE.md), [graphics](docs/GRAPHICS_ARCHITECTURE.md), and [measured performance](docs/PERFORMANCE_REPORT.md)
- [Picture review](docs/VISUAL_ACCEPTANCE.md) with known differences from the real campuses
- [Sound](docs/AUDIO_ARCHITECTURE.md), [people of the campus](docs/NPC_SIMULATION.md), [animation](docs/ANIMATION_SYSTEM.md), and [vehicles](docs/VEHICLE_SYSTEM.md)
- [Security and threat model](docs/SECURITY.md)
- [Deployment and operations](docs/DEPLOYMENT.md), and [running a private beta](docs/PRIVATE_BETA.md)
- [Production readiness](docs/PRODUCTION_READINESS.md), [progress](docs/IMPLEMENTATION_PROGRESS.md), [roadmap](ROADMAP.md), and [changelog](CHANGELOG.md)
- [Assets and licences](docs/ASSET_LICENSES.md), and [how they are made](docs/ASSET_PIPELINE.md)
- [How to photograph a building for the game](docs/PHOTOGRAMMETRY_PIPELINE.md)
