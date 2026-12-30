# OwlWorld 3.0: engineering report

30 December 2026.

## 1. Summary

**Decision: CONDITIONAL GO**, as for 2.0. 3.0 is ready to play on your own computers, on a staging site, and with an invited group. It is not ready for the public.

3.0 looks and moves clearly better than 2.0, and there is far more to do. It is still built by code from licensed parts, and it is still below a big studio's game. Four things could not be checked here and need a person: speed on a real graphics card, Safari, voice between two homes, and whether the look is good enough.

## 2. 2.0 and 3.0

|                   | 2.0                                | 3.0                                                                                      |
| ----------------- | ---------------------------------- | ---------------------------------------------------------------------------------------- |
| Landmark fronts   | By building type                   | 26 with their own design, 13 of them from photographs                                    |
| Other fronts      | Flat boxes with bands of windows   | Sloped roofs, porches, balconies, tall entrances, rooms behind glass, open parking decks |
| Light             | Direct to the screen               | HDR with shaded corners, glow, haze, sunbeams, lens blur                                 |
| Streets           | Empty                              | Shuttles, cars, signals, kerbs, drains, cracks                                           |
| Vehicles to drive | None                               | Car, SUV, cart, bicycle, scooter                                                         |
| Weather           | Clear and rain                     | Storm, fog, snow, puddles, umbrellas, four seasons                                       |
| Faces             | Blink and glance                   | Expressions, and mouths that follow a voice                                              |
| People on campus  | 212                                | 262, who queue, shelter, stand with friends, and remember you                            |
| Gestures for two  | None                               | Handshake, high five, fist bump, hug                                                     |
| Rooms             | Furniture by type                  | Raised lecture halls, food halls, cafés, labs by subject, studios, workshops, gyms       |
| Student life      | Six daily events                   | A week of events, courses, clubs, gatherings, balls to throw                             |
| Phone             | None                               | Eight working apps                                                                       |
| Sound             | Louder or quieter with distance    | From its place, dulled by walls, echoing by room                                         |
| Camera            | Third and first person, photo mode | Conversation camera, camera paths, selfies, group pictures, 4K                           |

[Side by side pictures](../VISUAL_ACCEPTANCE.md#before-and-after).

## 3. Everything that was added

The [changelog](../../CHANGELOG.md) lists it all, one line each.

## 4. Building exteriors

All 142 named buildings stand on their real footprint. 26 have a front of their own: 13 follow photographs, 5 a published description, and 8 are our invention, which includes every Marietta landmark but one. The other 116 are composed by type. [Every building](../BUILDING_COVERAGE.md) has a row that says which.

## 5. Interiors

115 buildings can be entered. Tests walk from each front door to every open room, seat, and counter. All layouts are invented, and the game says so. Private rooms and sensitive sites stay closed. About 950 rooms that 2.0 locked by mistake are open.

## 6. Geographic accuracy

Unchanged from 2.0, and measured against the map data: building centres moved 2 cm at the median and 9 cm at most, footprint areas changed 0.1% at the median and 1.9% at most. The sources' own errors are not included, and nobody has surveyed the campuses. [Inventory](../CAMPUS_INVENTORY.md).

## 7. Characters

One morphing body with 16 faces, ten skin tones, 18 hairstyles, eight tops, nine bottoms, and things for the head, eyes, back, and wrist. Skin has pores, hair has strands and coils, and cloth has weave. Weak points: the hairline is jagged up close, cloth does not fold as people move, and a dress shows a seam at the waist. [Pipeline](../CHARACTER_PIPELINE.md).

## 8. Animation

All our own keyframes. Feet stay where they stand, hands meet, riders hold the bars, and people lean into bends. Mouths follow the level and tone of a voice without forming words, and nothing is recorded. There is no motion capture. [How it works](../ANIMATION_SYSTEM.md).

## 9. Graphics

WebGL 2 with an HDR pipeline. Screen-space reflections, motion blur, temporal smoothing, WebGPU, and KTX2 pictures were looked at and left out; the [roadmap](../../ROADMAP.md) gives the reason for each. [How it works](../GRAPHICS_ARCHITECTURE.md).

## 10. People of the campus

262 people keep timetables, wait in line, go indoors in the rain, and remember a player's name through that player's own save. What they say is written by us. An operator can connect a service that rewords small talk; it is off, and none is bundled. [How it works](../NPC_SIMULATION.md).

## 11. Transport

Shuttles stop at six Kennesaw and eight Marietta stops, and cars obey signals and stop signs. The server decides every movement of a vehicle. Times and routes are the game's own, and the game says so. [How it works](../VEHICLE_SYSTEM.md).

## 12. Sound and voice

Sound is synthesised in the browser and placed in space. Tests measure it, but **nobody has judged the mix by ear**. Voice is off until a player turns it on, reaches about 20 metres, and is never recorded. One browser hears another's test tone, on the correct side and fainter with distance. **Not proven:** real headsets, Safari, and two home networks.

## 13. Playing together

Two browsers see each other move, chat, shake hands, become friends, block, and reconnect. With simulated players in one world:

| Measure                              | 50 players | 100 players | Limit   |
| ------------------------------------ | ---------- | ----------- | ------- |
| Server step, 95th percentile         | 1.5 ms     | 3.4 ms      | 12 ms   |
| Round trip, 95th percentile          | 1.1 ms     | 3.0 ms      | 100 ms  |
| Gap between updates, 99th percentile | 69 ms      | 70 ms       | 150 ms  |
| Download for each player             | 8.3 KB/s   | 11.3 KB/s   | 40 KB/s |
| Everyone reconnecting                | 0.11 s     | 0.19 s      | 5 s     |
| Dropped connections                  | 0          | 0           | 0       |

The players ran on the same machine as the server, so a real network adds its own delay. The advertised limit stays 50 to a world.

## 14. Phone

Maps, messages, camera with gallery, friends, calendar, shuttle, weather, and settings all work. Pictures and notes stay in the browser.

## 15. Licences

84 shipped files, 10.5 MB, each with its source, licence, and checksum in [the registry](../../assets/registry.json), which CI checks. Models and pictures are CC0 or MIT, map data is under the Open Database License, and ground height is public domain. There are no university marks, photographs, floor plans, or assets from other games. Reference photographs were only looked at. [Full list](../ASSET_LICENSES.md).

## 16. Tests

| Check                    | Result                                                                                  |
| ------------------------ | --------------------------------------------------------------------------------------- |
| Unit and integration     | 545 of 545 pass                                                                         |
| Coverage                 | 93.6% statements, 86.2% branches, 91.1% functions, 95.1% lines. The gate is 90/80/90/90 |
| Browser tests            | 42 of 42 pass in Chromium                                                               |
| Formatting, lint, types  | Pass, with 13 lint warnings about hot reload in development                             |
| Security tests and audit | 48 of 48 pass, no known vulnerabilities                                                 |
| Load                     | Pass with 50 and with 100 players                                                       |
| Assets                   | 84 files, all accounted for                                                             |

The last run found that a change of ours made the server take 6 seconds to start and the page do the same work before its first picture. The server is back to 0.8 seconds.

No test was skipped and no limit was lowered.

## 17. Browsers

All 42 browser tests pass in Chromium. Firefox and WebKit play the whole game in the checks of [pull request 10](https://github.com/Igadsme/owlworld/pull/10), which has to pass before it is merged. WebKit on Linux is close to Safari but is not Safari.

## 18. Security

Every server, protocol, and simulation change was read against the [threat model](../SECURITY.md), and each new message has a test that abuses it. Nothing needed a fix. `npm audit` finds nothing. It was a review by the author, not an independent test.

## 19. Performance

**Speed on a real computer is not known.** The machine used has no graphics card and draws one to ten pictures a second. What was measured: the game's own code takes about 13 ms of a 16.7 ms frame on High on this slow processor, and the heaviest view on High draws 1.2 million triangles in 930 calls, about twice as many triangles as 2.0. Low draws 0.43 million. Run `npm run performance` to get the real numbers. [Report](../PERFORMANCE_REPORT.md).

## 20. Pictures

[83 pictures](../VISUAL_ACCEPTANCE.md) from fixed places, with findings, marks from 0 to 4, and a comparison with 2.0. **No person has signed them off.** Claude's own marks average between 2.4 and 3.0, and no subject reaches 4.

## 21. Known limits

- Marietta fronts, and most fronts in general, do not follow the real buildings
- Kerbs are drawn, not raised, and each kind of tree has few shapes
- Large halls look thinly filled, and rooms are lit evenly
- Our own movement, faces, and sounds, not an artist's
- Desktop and English only
- One server process: a deploy interrupts play for a few seconds
- KSU Center, the Sports and Entertainment Park, Town Point, Chastain Pointe, and Paulding are not in the game

## 22. Running it

```sh
npm ci
npm run build
npm run server
```

Then open http://localhost:8787. For friends on the same network use `npm run server -- --lan`.

## 23. Deploying

Follow [Deployment](../DEPLOYMENT.md): fill in `deploy/.env`, start the Compose stack, and check `/readyz`. Nothing has been deployed.

## 24. Where the work is

In two pull requests: [9](https://github.com/Igadsme/owlworld/pull/9) light, landmarks, trees, and people up close, and [10](https://github.com/Igadsme/owlworld/pull/10) everything else. The version is 3.0.0.

## 25. Decision

**CONDITIONAL GO.** Before the public comes in:

1. Run `npm run performance` and the [hardware checklist](../HARDWARE_ACCEPTANCE_CHECKLIST.md) on a Mac and a Windows laptop.
2. Try voice between two homes, once through the relay, and listen to the sound.
3. Have a person sign off the [pictures](../VISUAL_ACCEPTANCE.md).
4. Choose a host, domain, and mail provider, and restore a backup there.
5. Decide who answers reports, and publish a privacy notice with a minimum age.
