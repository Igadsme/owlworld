# Testing

| Layer       | Command                    | Uses                                                                          |
| ----------- | -------------------------- | ----------------------------------------------------------------------------- |
| Unit        | `npm test`                 | Vitest and jsdom. Game rules, client engine, voice, audio, and every screen   |
| Integration | `npm run test:integration` | The real server on a throwaway PostgreSQL, over real HTTP and WebSockets      |
| Coverage    | `npm run test:coverage`    | Both of the above. Fails under 90% statements, functions, lines, 80% branches |
| Browser     | `npm run test:e2e`         | Playwright against the test build, and against the real production bundle     |
| Load        | `npm run test:load`        | Simulated players over real sockets against the production bundle             |
| Security    | `npm run test:security`    | Audit, authorization, abuse limits, hostile input                             |
| Deployment  | `npm run verify:infra`     | The staging stack in Docker                                                   |

Tests that need PostgreSQL start their own; see [Development setup](DEVELOPMENT_SETUP.md).

## Browser tests

`PLAYWRIGHT_BROWSER` picks `chromium` (default), `firefox`, `webkit`, or `all`. All three play the whole game: solo and online, menus, accounts, chat, friends, and accessibility checks. Two things differ. The memory test and the release checks run only in Chromium, because the first reads Chromium's heap counters and the second looks at the built files. The voice test, tagged `@microphone`, does not run in WebKit, which has no WebRTC on Linux. Each project launches its own engine, and Chromium's path and flags stay in the Chromium project.

On Linux without a graphics card, run Firefox as `PLAYWRIGHT_BROWSER=firefox xvfb-run --auto-servernum npm run test:e2e`; it has no WebGL when headless. It also needs a sound device for the voice test. PulseAudio with `module-null-sink` is enough.

To repeat one test: `npx playwright test account --project chromium -g "forgotten"`. After changing client code run `npm run build:e2e` first.

Two servers start by themselves. Port 4173 serves the test build with a throwaway database and a clock set to mid-morning. Port 4174 runs `server/dist/main.js` in production mode with the production client.

### The required scenarios

| #   | Scenario                               | Where                                                     |
| --- | -------------------------------------- | --------------------------------------------------------- |
| 1   | Create an account                      | `account`: a newcomer signs up                            |
| 2   | Log in                                 | `account`: logging out and in                             |
| 3   | Create and customise a character       | `account`: a newcomer signs up                            |
| 4   | Enter campus                           | `account`, `compatibility`                                |
| 5   | Walk, run, jump, collide               | `gameplay`: movement and camera                           |
| 6   | Enter and leave a building             | `gameplay`: enters a building                             |
| 7   | Interact with an object                | `gameplay`: sits down, opens a door                       |
| 8   | Complete an activity                   | `gameplay`: plays a minigame; `account`: finishes a quest |
| 9   | Save progress                          | `account`: a newcomer signs up                            |
| 10  | Reload keeps progress                  | `account`: a newcomer signs up                            |
| 11  | Two sessions in one world              | `multiplayer`: two players                                |
| 12  | Seeing each other move                 | `multiplayer`: two players                                |
| 13  | Text chat                              | `multiplayer`: two players                                |
| 14  | Friend request sent and accepted       | `multiplayer`: friend request                             |
| 15  | Voice signaling and mute, fake devices | `voice`: opt-in; the very sound                           |
| 16  | Proximity volume                       | `voice`: the very sound; unit: `social`, `voice`          |
| 17  | Blocking prevents communication        | `multiplayer`: friend request                             |
| 18  | Invalid network messages rejected      | `multiplayer`: malformed and dishonest messages           |
| 19  | Reconnecting                           | `multiplayer`: two players                                |
| 20  | Settings persist                       | `gameplay`, `account`: settings follow the account        |
| 21  | No admin access without the role       | `account`: only staff                                     |
| 22  | Rendering failure is handled           | `gameplay`: failure handling                              |
| 23  | Unsupported browser message            | `gameplay`: failure handling                              |
| 24  | Production has no test controls        | `release`                                                 |
| 25  | Full flow without console errors       | `account`, `release`                                      |

`accessibility` checks every screen against WCAG 2.2 AA rules with axe, plays from the keyboard alone, and checks reduced motion and 200% zoom. `memory` tours five interiors four times and checks that nothing piles up: after 15 more visits to buildings on both campuses the page heap went from 42.1 to 43.2 MB, with 945 geometries and 43 textures before and after.

## Load

`npm run test:load` starts the bundled server and connects 50 players who walk, turn, jump, chat, and use voice signaling. It fails when a budget is missed. Options go after `--`: `npx tsx tests/load/run.ts --players 150 --worlds 3 --seconds 600`.

Measured on 31 December 2026 with 4.0, for 40 seconds, on a shared 4-core cloud machine that also ran the simulated players, so a real network will add its own delay:

|                               | 50 players    | 100 players   | 200 players   | Budget  |
| ----------------------------- | ------------- | ------------- | ------------- | ------- |
| Connections dropped           | 0             | 0             | 0             | 0       |
| Messages refused              | 0             | 0             | 0             | 0       |
| Server tick, 95th percentile  | 1.7 ms        | 3.7 ms        | 7.6 ms        | 12 ms   |
| Round trip, 95th percentile   | 1.1 ms        | 2.8 ms        | 10.4 ms       | 100 ms  |
| Gap between snapshots, 99th   | 69 ms         | 69 ms         | 70 ms         | 150 ms  |
| Longest gap between snapshots | 74 ms         | 76 ms         | 79 ms         |         |
| Longest single tick           | 8.2 ms        | 6.8 ms        | 14.6 ms       |         |
| Processor, share of one core  | 7%            | 11%           | 25%           |         |
| Server memory, start to end   | 226 to 239 MB | 230 to 250 MB | 252 to 317 MB | +80 MB  |
| Download per player           | 8.4 KB/s      | 11.3 KB/s     | 13.2 KB/s     | 40 KB/s |
| Everyone reconnecting at once | 0.09 s        | 0.19 s        | 0.44 s        | 5 s     |

All players were in one world. **A world still holds 50 by default** (`WORLD_CAPACITY`). 200 passed too, but only for 40 seconds. Nobody has tried even 50 real people, or what a browser on a real graphics card makes of 100 in one view. More players are better spread over several worlds. The last long run, 150 players in three worlds for ten minutes, was made with 1.0.

This run found a fault: the server stood still for about 1.5 seconds when the first player joined, because placing people who were walking indoors laid out every building they were in. That height is now worked out only when somebody asks for it, which saves memory too.

Voice audio itself is not part of this test; it goes between browsers. `npm run verify:voice` sends real sound through a real relay; it needs `turnserver` installed (`apt install coturn`, `brew install coturn`).

## What software rendering can and cannot tell

These machines draw with SwiftShader on the CPU. Tests there prove that the game renders, behaves, and does not leak. They say nothing about frame rate on a graphics card. Use the [hardware checklist](HARDWARE_ACCEPTANCE_CHECKLIST.md) for that.
