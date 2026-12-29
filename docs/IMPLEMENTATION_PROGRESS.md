# Implementation progress

Updated 29 December 2026 for 1.0.0. Whether to launch is a separate question, answered in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md).

## Milestones

| #   | Milestone                     | State                           | Evidence                                                                     |
| --- | ----------------------------- | ------------------------------- | ---------------------------------------------------------------------------- |
| 0   | Audit and stabilise           | Complete                        | Baseline repeated: 22 unit and 9 Chromium tests passed, 0 audit findings     |
| 1   | Engine foundation             | Complete                        | `controller`, `movement`, `input`, `motion` tests; `gameplay` in the browser |
| 2   | Campus                        | Complete                        | `world` tests check that nothing overlaps and every door can be reached      |
| 3   | Characters                    | Complete                        | `stage` tests every clip; creator covered by `ui` and `account`              |
| 4   | Interiors                     | Complete                        | `world`, `stage`, `gameplay`                                                 |
| 5   | Accounts and storage          | Complete                        | `auth`, `world` integration tests                                            |
| 6   | Multiplayer                   | Complete                        | `worldSim`, `motion`, `world`, `multiplayer`, load test                      |
| 7   | Voice                         | Complete                        | `voice`, `social`, `multiplayer` with fake microphones                       |
| 8   | Social                        | Complete                        | `social` integration tests, `multiplayer`                                    |
| 9   | NPCs                          | Complete                        | `npc` walks every route of every person and looks for walls                  |
| 10  | Activities                    | Complete                        | `quests`, `worldSim`, `gameplay`                                             |
| 11  | Time, weather, sound          | Complete                        | `npc`, `audio`, `stage`                                                      |
| 12  | Map and navigation            | Complete                        | `world`, `ui`                                                                |
| 13  | Interface                     | Complete                        | `ui`, `accessibility`                                                        |
| 14  | Performance                   | Complete, real GPUs unverified  | `rendering`, `motion`, `memory`, load test                                   |
| 15  | Security                      | Complete                        | [SECURITY.md](SECURITY.md), `security`, `auth`, `admin`                      |
| 16  | Administration and monitoring | Complete                        | `admin`, `ui`, `account`                                                     |
| 17  | Deployment                    | Complete, not deployed publicly | `verify:infra`                                                               |

## Results for 1.0.0

| Check                   | Result                                                                                                                      |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Unit and integration    | 274 of 274 pass                                                                                                             |
| Coverage                | 86.3% statements, 76.7% branches, 81.7% functions, 88.1% lines. The gate is 80/70/80/80; the 90/80/90/90 aim is not reached |
| Browser tests, Chromium | 35 of 35 pass, locally and in CI                                                                                            |
| Firefox and WebKit      | 3 of 3 compatibility tests pass in each, in CI on Linux                                                                     |
| Load                    | [Testing](TESTING.md#load)                                                                                                  |
| Client memory           | 13.6 to 14.0 MB of page heap over 18 building visits                                                                        |
| Deployment stack        | 12 of 12 checks pass, image 258 MB                                                                                          |
| `npm audit`             | 0 vulnerabilities                                                                                                           |

Coverage is lowest in drawing code, such as event decorations and map art, which the browser tests run but do not count.

## Known limitations

- Real graphics cards, Safari on a Mac, and voice between two home networks have not been tried. The cloud machines have none of them.
- One server process. A deploy interrupts play for a few seconds.
- Desktop only: small screens can read the menus, but there are no touch controls.
- English only.
- Five of the thirteen buildings have no interior.

## Decisions

See [adr](adr). Smaller ones: guests cannot use friends or private messages, so throwaway identities cannot be used to harass; local chat is not stored; the campus day is 48 minutes, so that people who play at the same hour every day see different times.

## Next

[ROADMAP.md](../ROADMAP.md).
