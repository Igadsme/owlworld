# OwlWorld 2.0: engineering report

30 December 2026.

**Decision: CONDITIONAL GO.** 2.0 is ready to play on your own computers, on a staging site, and with an invited group. It is not ready for the public until somebody has checked frame rate on real computers, Safari, and voice between two homes, and an owner has settled hosting, moderation, and a privacy notice.

## 1. What was built

- Both real campuses in one world, joined by a shuttle, in place of the invented one
- 115 buildings to walk into, up to six storeys, with stairs and lifts
- Realistic people, 212 of them with timetables, who study, eat, exercise, talk in groups, and use their phones
- Voice rebuilt, with a check screen
- Maps with search, routes, walking times, floor plans, and spoken-style directions
- First person, photo mode, controllers, and your own keys
- A new interface on every screen, and sound that follows distance, traffic, weather, and room
- Low, Medium, High, and Ultra graphics

## 2. The campuses

| Campus   | Named buildings | Open inside | Other structures | Neighbours drawn for context | Road segments | Walks |
| -------- | --------------- | ----------- | ---------------- | ---------------------------- | ------------- | ----- |
| Kennesaw | 86              | 69          | 11               | 94                           | 368           | 539   |
| Marietta | 56              | 46          | 9                | 82                           | 335           | 300   |

Every building is listed in the [inventory](../CAMPUS_INVENTORY.md). KSU Center, the Sports and Entertainment Park, Town Point, Chastain Pointe, and Paulding are not in the game.

## 3. Geographic accuracy

Measured against the map data the campuses are made from, over the named buildings:

- Building centres moved 2 cm at the median and 9 cm at most.
- Footprint areas changed 0.1% at the median and 1.9% at most.
- Ground height matches the elevation data, which was averaged onto a 4 m grid.
- 62 of 142 building heights are the source's own. 80 are worked out from the number of floors, because the source had none or one too low.

The sources' own errors are not included. Nobody has surveyed the campuses for this.

## 4. Outsides

All 142 named buildings have their real footprint and place. 141 have been looked at in the game. Materials, windows, and doors are chosen by building type and were not compared with photographs, so brick is more common than in reality. [Coverage](../BUILDING_COVERAGE.md) has a row for each.

## 5. Insides

115 buildings can be entered. A test walks from each front door to every room, seat, and counter. The main room of each was looked at. **Every room layout is invented.** Private rooms, laboratories, police, and plant buildings stay closed.

## 6. People

Bodies, faces, skin, hair, and clothes come from the CC0 MakeHuman data. There are 16 faces, two ages, three frames, five builds, and ten skin tones. Movement is our own, and feet stay planted. Up close, hair is simple and cloth does not fold. [Pipeline and limits](../CHARACTER_PIPELINE.md).

## 7. Graphics

Physically based materials, sky lighting, soft shadows, terrain, generated trees, wet ground, lit nights, and windows that show the campus. [How it works](../GRAPHICS_ARCHITECTURE.md).

## 8. Voice: what was wrong

- Without a working microphone, voice never started, so you heard nobody.
- On another computer, browsers hide the microphone from plain `http` addresses.
- After a quick reconnect, the server placed no new call.
- A failed connection was given up without a word.

All four are fixed. [Details](../VOICE_CHAT.md).

## 9. Voice: what was proven

One browser played a 440 Hz tone as its microphone and a second browser measured 440 Hz coming out of its speakers: louder on the correct side, and fainter with distance. This passes in Chromium and Firefox. The same passed through a real relay with every other route blocked. **Not proven:** real headsets, Safari, and two home networks.

## 10. Playing together

Two browsers see each other move, chat, become friends, block, and reconnect. With 50 simulated players in one world:

| Measure                              | Result   | Limit   |
| ------------------------------------ | -------- | ------- |
| Server step, 95th percentile         | 0.8 ms   | 12 ms   |
| Round trip, 95th percentile          | 0.8 ms   | 100 ms  |
| Gap between updates, 99th percentile | 68 ms    | 150 ms  |
| Download for each player             | 5.1 KB/s | 40 KB/s |
| Everyone reconnecting                | 0.06 s   | 5 s     |
| Dropped connections                  | 0        | 0       |

The players ran on the same machine as the server, so a real network adds its own delay.

## 11. Tests

| Check                      | Result                                                                                  |
| -------------------------- | --------------------------------------------------------------------------------------- |
| Unit and integration       | 406 of 406 pass                                                                         |
| Coverage                   | 92.7% statements, 84.7% branches, 90.6% functions, 94.3% lines. The gate is 90/80/90/90 |
| Formatting, lint, types    | Pass, with 4 lint warnings about hot reload in development                              |
| Load and security          | Pass. `npm audit` finds nothing                                                         |
| Browsers, deployment stack | Run on GitHub for each pull request, and required before merging                        |

WebKit on Linux is close to Safari but is not Safari. No test was skipped and no limit was lowered.

## 12. Pictures

[30 pictures](../VISUAL_ACCEPTANCE.md) from fixed places, with what was found and a before and after. A person still has to sign them off.

## 13. Performance

**Speed on a real computer is not known.** The machine used has no graphics card. What was measured: the game's own code takes 3 to 10 ms of a 16.7 ms frame, and the heaviest view draws 0.85 million triangles in 799 calls. Run `npm run performance` to get the real numbers. [Report](../PERFORMANCE_REPORT.md).

## 14. Licences

Map data is under the Open Database License, ground height is public domain, and models and pictures are CC0 or MIT. There are no university marks, photographs, floor plans, or assets from other games. [Full list](../ASSET_LICENSES.md).

## 15. What is still missing

- Fronts of buildings modelled one by one from the real thing
- Scanned faces, strand hair, and cloth that moves
- Lecture halls with raised rows, and more people in large halls
- Phones, tablets, and languages other than English
- More than one server process. A deploy interrupts play for a few seconds

## 16. Running it

On your computer: `npm ci`, `npm run build`, `npm run server`, then open http://localhost:8787. For friends on the same network, use `npm run server -- --lan`. For a public server, follow [Deployment](../DEPLOYMENT.md). Nothing has been deployed.

## 17. Where the work is

`main` in the repository, in three pull requests: [6](https://github.com/Igadsme/owlworld/pull/6) campuses and graphics, [7](https://github.com/Igadsme/owlworld/pull/7) people, rooms, directions, and voice, and [8](https://github.com/Igadsme/owlworld/pull/8) everything else. The version is 2.0.0.

## 18. Decision

CONDITIONAL GO. Before the public comes in:

1. Do the [hardware checklist](../HARDWARE_ACCEPTANCE_CHECKLIST.md) on a Mac and a Windows laptop.
2. Try voice between two homes, once through the relay.
3. Have a person sign off the pictures.
4. Choose a host, domain, and mail provider, and restore a backup there.
5. Decide who answers reports, and publish a privacy notice with a minimum age.
