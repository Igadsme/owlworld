# Implementation progress

## 5.0

The plan, with what counts as done, is in [OWLWorld_5_IMPLEMENTATION_PLAN.md](../OWLWorld_5_IMPLEMENTATION_PLAN.md).

| Milestone              | State                                                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0 Audit               | Done. 4.0 was complete on `main`; its pictures are the baseline                                                                                         |
| M3 People and movement | 44 people made by artists, any head on any outfit, recorded movement for standing, talking, and gestures. [How it works](CHARACTER_PIPELINE.md)         |
| M1 Rendering           | Reflections, steady edges, measured exposure, contact shadows, motion blur, new light and leaves. [How it works](GRAPHICS_ARCHITECTURE.md)              |
| M2 Campus              | 96 of 142 fronts read off photographs, sources recorded, kerbs, [other sites](OTHER_SITES.md) judged. 44 fronts are still invented for want of pictures |
| M4 Interiors           | Scanned furniture and equipment, readable screens, glass walls, lift cabins, usable bins and fountains. [Every room counted](INTERIOR_COVERAGE.md)      |
| M5 Weather and sound   | Falling leaves, gusts, rainbow, overheard conversations, air conditioning, clothing. Nobody has judged the sound by ear                                 |
| M6 Vehicles            | New shuttle and pickup, doors, getting in and out, indicators. [How it works](VEHICLE_SYSTEM.md)                                                        |
| M7 Campus life         | A year with exams, graduation, breaks, and summer. Friends walk together, lines move, lessons have a class. [How it works](NPC_SIMULATION.md)           |
| M8 to M13              | Not started                                                                                                                                             |

## 4.0

| Part                       | State                                                                                                           |
| -------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Baseline                   | Done: 3.0 installed, tested, built, and started from a clean checkout                                           |
| Asset pipeline             | Lawn, trees, clouds, and materials from Poly Haven scans (CC0), checked by the asset registry                   |
| Landmarks and housing      | 21 landmarks and 7 groups of residences redrawn from photographs. [Which, and how well](BUILDING_COVERAGE.md)   |
| Other exteriors            | 62 of 142 fronts are still invented for want of a picture. [How to help](PHOTOGRAMMETRY_PIPELINE.md)            |
| Light, sky, grounds        | Done                                                                                                            |
| Movement                   | Recorded walk, jog, run, laugh, and sitting down. [How it works](ANIMATION_SYSTEM.md)                           |
| Hair, eyes, cloth          | Done: 26 styles grown on the head, long ones swing. Cloth does not swing. [How it works](CHARACTER_PIPELINE.md) |
| Character creator, clothes | Saved outfits, light, close-ups, and four new kinds of clothes                                                  |
| Vehicles                   | New sedan and SUV with cabins and drivers. The shuttle keeps its 3.0 body. [How it works](VEHICLE_SYSTEM.md)    |
| Interiors                  | Lamp and window light, finishes by building and use, things on tables. Every layout is still invented           |
| Crowds                     | 412 people who answer waves and horns. [How it works](NPC_SIMULATION.md)                                        |
| Sound                      | Recorded footsteps, doors, weather, and birds. Not judged by ear. [How it works](AUDIO_ARCHITECTURE.md)         |
| Camera, screen             | Driver's view, three amounts of interface, and a size for it                                                    |
| Speed                      | Far fewer draw calls. [Measured](PERFORMANCE_REPORT.md) without a graphics card                                 |
| Server                     | 200 simulated players in one world passed for 40 seconds. The limit stays 50. Still one process                 |
| Security                   | [Reviewed](SECURITY.md) by the author, not independently                                                        |
| Private beta               | Invitations, consent, and feedback work. No beta has run. [Guide](PRIVATE_BETA.md)                              |
| Report                     | [The 30 points, and the decision](history/REPORT_4_0.md)                                                        |
| Speed on real hardware     | UNVERIFIED: `npm run performance` on a computer with a graphics card                                            |

## 3.0

| Part                         | State                                                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Audit, baseline pictures     | Done                                                                                                                |
| Rendering                    | HDR pipeline done. No screen-space reflections, motion blur, or temporal smoothing                                  |
| Asset registry               | Done                                                                                                                |
| Landmark exteriors           | 26 designed. Marietta fronts are invented for want of references                                                    |
| Other exteriors              | Done by type: roofs, porches, balconies, entrances, parking decks. None follows a reference                         |
| Streets                      | Done: kerbs, drains, crossings, kept bays. Kerbs are drawn, not raised                                              |
| Trees, lawns                 | Done, with four seasons                                                                                             |
| People: skin, hair, cloth    | Done, with faces, gestures for two, and planted feet                                                                |
| Interiors                    | Done: raised lecture halls, food halls, cafés, labs by subject, studios, workshops, gyms. Every layout is invented  |
| Vehicles                     | Done: shuttles, traffic, lights, and five things to drive. [How it works](VEHICLE_SYSTEM.md)                        |
| Weather                      | Done: storms, fog, snow, puddles, umbrellas, day length                                                             |
| Campus life                  | Done: weekly events, classes, clubs, gatherings, and people who remember. [How it works](NPC_SIMULATION.md)         |
| Phone                        | Done: eight working apps                                                                                            |
| Sound                        | Done: placed in space, echoes by room, engines, footsteps. [How it works](AUDIO_ARCHITECTURE.md). Not judged by ear |
| Camera, interface            | Done: conversation camera, camera paths, 4K pictures, compass, clear view, pause menu                               |
| Balls                        | Done: basketballs and beach balls, decided by the server                                                            |
| Facts about buildings        | Done: map data and inventions are shown apart. No live data from the university                                     |
| Performance on real hardware | UNVERIFIED: `npm run performance` on a computer with a graphics card                                                |

Everything below describes 2.0.

Updated 30 December 2026. OwlWorld 1.0 is finished; its record is in [history/PROGRESS_1_0.md](history/PROGRESS_1_0.md). This page tracks 2.0. Whether to launch is answered in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md).

## Milestones

| #   | Milestone               | State                | What is there, and what is not                                                                                                                                                    |
| --- | ----------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | Audit and foundation    | Complete             | Zones for two campuses, new protocol version, save migration, shuttle                                                                                                             |
| M2  | Geography               | Complete             | Real footprints, heights, streets, walks, and ground. [Pipeline](GEOSPATIAL_PIPELINE.md), [inventory and accuracy](CAMPUS_INVENTORY.md)                                           |
| M3  | Graphics and exteriors  | Complete             | Lit materials, terrain, trees, sky, shadows, four quality levels. 160 of 162 exteriors looked at in the game, none against photographs. [How it works](GRAPHICS_ARCHITECTURE.md)  |
| M4  | People                  | Complete             | Realistic morphing bodies, faces, hair, and clothes. [Pipeline](CHARACTER_PIPELINE.md) and its limits                                                                             |
| M5  | Interiors               | Complete             | 115 generated. Every room is reached by a test and every main room has been looked at                                                                                             |
| M6  | Maps and navigation     | Complete             | Map per campus, search, routes, walking times, floor plans                                                                                                                        |
| M7  | Voice                   | Done, one check open | A tone sent by one browser is measured in the other, directly and through coturn. Real headsets, Safari, and two home networks are UNVERIFIED. See [VOICE_CHAT.md](VOICE_CHAT.md) |
| M8  | Campus life, interface  | Complete             | First person, photo mode, controllers, own keys, new interface, sound by distance and room, 212 people. Real controllers are UNVERIFIED                                           |
| M9  | Performance, acceptance | Done, one check open | [Measured](PERFORMANCE_REPORT.md) without a graphics card, and [30 pictures reviewed](VISUAL_ACCEPTANCE.md). Frame rate on a real computer is UNVERIFIED                          |
| M10 | Release                 | Complete             | Version 2.0.0, documents, and the [decision](PRODUCTION_READINESS.md)                                                                                                             |

## Latest checks

| Check                     | Result on 31 December 2026, version 4.0.0                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------- |
| Unit and integration      | 594 of 594 pass                                                                                   |
| Coverage                  | 93.6% statements, 86.0% branches, 91.3% functions, 95.1% lines. The gate is 90/80/90/90           |
| Browser tests             | 42 scenarios in Chromium, and the whole game in Firefox and WebKit, in CI on every pull request   |
| Load, 50 players          | All budgets met: tick 1.7 ms and round trip 1.1 ms at the 95th percentile, 8.4 KB/s a player      |
| Load, 100 and 200 players | All budgets met in one world: tick 3.7 and 7.6 ms, round trip 2.8 and 10.4 ms. The limit stays 50 |
| Deployment stack          | Runs in CI. BLOCKED on the development machine, which has no Docker: `npm run verify:infra`       |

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

Try it on real computers with the [hardware checklist](HARDWARE_ACCEPTANCE_CHECKLIST.md). Later work is in the [roadmap](../ROADMAP.md).
