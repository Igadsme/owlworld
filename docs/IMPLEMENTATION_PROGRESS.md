# Implementation progress

Updated 30 December 2026. OwlWorld 1.0 is finished; its record is in [history/PROGRESS_1_0.md](history/PROGRESS_1_0.md). This page tracks 2.0. Whether to launch is answered in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md).

## Milestones

| #   | Milestone               | State                | What is there, and what is not                                                                                                                                                                                                                                                        |
| --- | ----------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | Audit and foundation    | Complete             | Zones for two campuses, new protocol version, save migration, shuttle                                                                                                                                                                                                                 |
| M2  | Geography               | Complete             | Real footprints, heights, streets, walks, and ground. [Pipeline](GEOSPATIAL_PIPELINE.md), [inventory](CAMPUS_INVENTORY.md)                                                                                                                                                            |
| M3  | Graphics and exteriors  | In place             | Lit materials, terrain, trees, sky, shadows, four quality levels. Exteriors not yet compared with the real buildings one by one                                                                                                                                                       |
| M4  | People                  | In place             | Realistic morphing bodies, faces, hair, and clothes, with planted feet and glances. [Pipeline](CHARACTER_PIPELINE.md) and its limits                                                                                                                                                  |
| M5  | Interiors               | In place             | 115 generated, every room reached by a test. Only a handful looked at by eye                                                                                                                                                                                                          |
| M6  | Maps and navigation     | In place             | Map per campus, search, routes, walking times, floor plans. Directions need a review pass                                                                                                                                                                                             |
| M7  | Voice                   | Done, one check open | Rebuilt: listening without a microphone, links that recover, a voice check screen, relay-only mode. A tone sent by one browser is measured in the other, directly and through coturn. Real headsets, Safari, and two home networks are UNVERIFIED. See [VOICE_CHAT.md](VOICE_CHAT.md) |
| M8  | Campus life, interface  | Not started          |                                                                                                                                                                                                                                                                                       |
| M9  | Performance, acceptance | Not started          | No measurement on a real graphics card                                                                                                                                                                                                                                                |
| M10 | Release                 | Not started          |                                                                                                                                                                                                                                                                                       |

## Latest checks

| Check                   | Result on 30 December 2026                                                                     |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| Unit and integration    | 336 of 336 pass                                                                                |
| Coverage                | 92.4% statements, 84.3% branches, 90.3% functions, 94.0% lines. The gate is 90/80/90/90        |
| Browser tests, Chromium | 33 of 33 gameplay, account, multiplayer, accessibility, memory, and release tests pass locally |
| Firefox and WebKit      | Run in CI                                                                                      |
| Load, 50 players        | All budgets met: tick 0.9 ms and round trip 0.8 ms at the 95th percentile, 5.9 KB/s a player   |
| Client memory           | Level at 53 MB of page heap over 20 building visits on two campuses                            |

## Problems found and fixed while moving to the real campuses

- Furniture lost its pictures on a real server, because the security policy blocked the way models unpack them. Only the browser test against the production server showed it.
- Water asked for a picture that did not exist and had no ripples.
- Outer walls of interiors faced the wrong way and drew black.
- Furniture blocked aisles in classrooms and labs. A test now walks to everything that can be used.
- The crowd spent hours walking, because distances are real. People now stay near one part of campus.

## Known limitations

- Real graphics cards, Safari on a Mac, and voice between two home networks have not been tried. The cloud machines have none of them.
- One server process. A deploy interrupts play for a few seconds.
- Desktop only, English only.
- KSU Center, the Sports and Entertainment Park, Town Point, Chastain Pointe, and Paulding are not in the game.

## Next

M5: look through the interiors by eye. Then M6, the map and directions.
