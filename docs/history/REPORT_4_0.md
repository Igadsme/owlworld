# OwlWorld 4.0: engineering report

31 December 2026.

## 1. Summary

**Decision: CONDITIONAL GO** for a private test with invited people. It is not ready for the public.

4.0 put quality before new features. Twenty-one landmarks and seven groups of residences are redrawn from photographs of the real buildings, people walk with recorded human movement and have hair that grows and swings, rooms have light of their own, and the ground, trees, sky, cars, and sounds are new. The heaviest view needs less than half the draw calls it did.

It still falls short of the goal in ways that code will not fix. 62 of 142 building fronts are invented because no picture could be found, every room is invented, faces and gestures were not made by an artist, and no person has judged the look, the sound, the speed on a real graphics card, or voice between two homes. It does not look like a big studio's game, and this report does not claim it.

## 2. 3.0 and 4.0

|                                | 3.0                     | 4.0                                                                              |
| ------------------------------ | ----------------------- | -------------------------------------------------------------------------------- |
| Fronts read off photographs    | 13 buildings            | 77 of 142 buildings: 21 landmarks, and residences by group                       |
| Marietta fronts from pictures  | 1                       | 28 of 56                                                                         |
| Ground, trees, sky             | Drawn by code           | Scanned lawn, bark, brick, and asphalt, photographed clouds, new crowns          |
| Movement                       | Our own keyframes       | Walk, jog, run, laugh, and sitting down recorded from people                     |
| Hair                           | 18 styles, flat pieces  | 26 styles grown lock by lock. Long hair swings                                   |
| Clothes                        | 8 tops, 9 bottoms       | 10 tops, 11 bottoms, saved outfits                                               |
| Rooms                          | Even light, plain walls | Pools of lamplight, daylight by the hour, finishes by building, things on tables |
| Cars                           | Simple bodies           | New sedan and SUV with cabins, a turning wheel, drivers, and a driver's view     |
| People on campus               | 262                     | 412, who answer waves and horns                                                  |
| Sound                          | All synthesised         | Recorded steps, doors, dishes, rain, birds, crickets                             |
| Screen                         | One layout              | Everything, only what matters, or nothing, at any size                           |
| Draw calls, Campus Green, High | 932                     | 364                                                                              |
| Largest world tried            | 100 simulated players   | 200 simulated players. The limit stays 50                                        |
| Private test                   | Not possible            | Invitation codes, consent, feedback, fault reports                               |

[Side by side pictures](../VISUAL_ACCEPTANCE.md#before-and-after) from the same places, on High.

## 3. Problems that were fixed

- 3.0's pull request failed in Chromium and WebKit on GitHub. The causes were a database limit in WebKit's private windows and tests that held keys for a fixed time on slow machines. Both were fixed at the cause, and 3.0 was merged green before 4.0 began.
- The server stood still for 1.5 seconds when the first player joined, because it laid out every building somebody was walking in. The longest step with 50 players is now 8 ms.
- Kennesaw Hall had been given Bagwell's shape. Photographs showed the mistake.
- Brick turned orange in the sun, hair stood on shoulders like a shelf, knees twisted, and crowns of trees hid the player.
- The credits in the game named the wrong origin for sounds and movement.

## 4. Building exteriors

All 142 named buildings stand on their real footprint with a modelled outside, and 141 have been looked at in the game. [Every building](../BUILDING_COVERAGE.md) has its own row.

## 5. Fronts from photographs

| Where the front comes from | Kennesaw | Marietta | Both     |
| -------------------------- | -------- | -------- | -------- |
| Read off photographs       | 49 of 86 | 28 of 56 | 77 (54%) |
| Published text             | 2        | 1        | 3 (2%)   |
| Invented                   | 35       | 27       | 62 (44%) |
| Checked by a person        | 0        | 0        | 0        |

"Read off photographs" means that Claude looked at published pictures, usually of one side, and drew the building's volumes, bricks, and windows by hand. Counts and sizes of windows are ours, and so are the sides that were not in the picture. Nothing was measured or scanned. The [workflow for real photographs](../PHOTOGRAMMETRY_PIPELINE.md) is written and lists the pictures that would help most. Its scanning steps have never been run on a real set.

## 6. Interiors

115 of 142 buildings can be entered (81%). **Every layout is invented** and says so in the game. Finishes, light, and furniture now follow the building and what the room is for. Private rooms and sensitive sites stay closed.

## 7. People

Hair, eyes, brows, lashes, skin, and cloth relief are new, and so are eight hairstyles, two tops, and two bottoms. The editor keeps twelve outfits, has four kinds of light, and steps close to the face. Old characters load unchanged. Cloth does not swing, hoods sit thick around the neck, backpack straps are plain, hands look large, and faces come from one family. [Pipeline](../CHARACTER_PIPELINE.md).

## 8. Movement

Recordings from the CMU Motion Capture Database are fitted to our skeleton for walking, jogging, running, laughing, and sitting down. Feet still stay where they stand. Gestures, sport, work, stairs, and getting into a car are written by hand or missing: nobody opens a car door. [How it works](../ANIMATION_SYSTEM.md).

## 9. Graphics

New in 4.0: softer tone mapping, scanned materials, edges that stay clean on leaves and hair, light worked out for every room, shadows that follow the view, and drawing in large batches. Left out: screen-space reflections, motion blur, temporal smoothing, WebGPU, and KTX2 pictures. [Graphics](../GRAPHICS_ARCHITECTURE.md) gives the reasons.

## 10. People of the campus

412 people keep timetables, sit where they study and eat, wave back, clap along, and look round at a horn. Drivers sit in the traffic. They cost the server nothing between questions, because where they are follows from the clock. Large halls can still look thinly filled. [How it works](../NPC_SIMULATION.md).

## 11. Vehicles

The sedan and the SUV are modelled by us in Blender, because no realistic model with a free licence could be found on the hosts we can reach. They have cabins, a turning wheel, and a view from the driver's seat. Doors do not open, dials and mirrors do not work, and the shuttle keeps its 3.0 body. The server still decides every movement. [Vehicles](../VEHICLE_SYSTEM.md).

## 12. Gameplay

Little was added on purpose. The screen can show less, the driver's view is new, and people react to what players do. Quests, sport, classes, and the phone work as in 3.0 and were not deepened. Player-hosted events and private rooms for groups were not built.

## 13. Sound

Steps on five kinds of ground, doors, dishes, pages, rain, birds, and crickets are recordings under CC0. Engines, wind, thunder, and room tones are still synthesised. Levels are measured by tests. **Nobody has listened to the mix.** [Sound](../AUDIO_ARCHITECTURE.md).

## 14. Voice

Automated tests send a tone from one browser and measure it in the other, on the right side and fainter with distance, directly and through a relay. That is not proof that people can talk. Real microphones, Safari, and two home networks are **UNVERIFIED**. Voice is off until switched on and is never recorded. [Voice](../VOICE_CHAT.md).

## 15. Playing together

Two browsers see each other move, chat, shake hands, become friends, block, and reconnect, in Chromium, Firefox, and WebKit on Linux. No group of real people has played together.

## 16. Licences

92 shipped files, 11.7 MB, each with its source, licence, size, and checksum in [the registry](../../assets/registry.json), which CI checks. Models, pictures, and sounds are CC0 or MIT, movement is from CMU's free database, map data is under the Open Database License, and ground height is public domain. Photographs of the campus were only looked at, and none is in the repository. There are no university marks and nothing from other games. [Full list](../ASSET_LICENSES.md).

## 17. Tests

| Kind                 | Result                                                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Unit and integration | 594 of 594 pass. 94 of them play against the real server on a real PostgreSQL                                                            |
| Browser              | 42 scenarios in Chromium. 39 of them in Firefox and 36 in WebKit. The rest need tools or voice support that those browsers lack on Linux |
| Load                 | 50, 100, and 200 simulated players, all inside the limits                                                                                |
| Deployment           | The Docker stack starts, backs up, restores, and rolls back in CI. It cannot run on the development machine, which has no Docker         |

No test was skipped and no limit was lowered.

## 18. Coverage

93.6% of statements, 86.0% of branches, 91.3% of functions, and 95.1% of lines. The gate is 90/80/90/90, as in 3.0. No source folder is left out.

## 19. Security

Every change to the server, the rules, and the protocol was read against the [threat model](../SECURITY.md). Invitations and feedback have tests that abuse them: guessed codes, a rush for the last use, floods, and people without the role. Nothing is open that needed a fix. One accepted weakness is new: somebody who holds a valid code can test whether an email is registered. **This was a review by the author of the code, not an independent audit.**

## 20. Browsers

GitHub plays the whole game in Chromium, Firefox, and WebKit on Linux on every pull request, and nothing is merged until all pass. WebKit on Linux is close to Safari but is not Safari, which nobody has tried.

## 21. Speed on real hardware

**Not known.** No machine with a graphics card was available, so the targets of 60 frames a second on High and 30 on Low are UNVERIFIED. `npm run performance low medium high ultra` settles it in a few minutes on any computer with Chrome. What could be measured is in the [performance report](../PERFORMANCE_REPORT.md).

## 22. Load

One world, 40 seconds, simulated players on the same machine as the server:

|                              | 50 players | 100 players | 200 players | Limit  |
| ---------------------------- | ---------- | ----------- | ----------- | ------ |
| Server step, 95th percentile | 1.7 ms     | 3.7 ms      | 7.6 ms      | 12 ms  |
| Longest step                 | 8.2 ms     | 6.8 ms      | 14.6 ms     |        |
| Round trip, 95th percentile  | 1.1 ms     | 2.8 ms      | 10.4 ms     | 100 ms |
| Share of one processor core  | 7%         | 11%         | 25%         |        |
| Download for each player     | 8.4 KB/s   | 11.3 KB/s   | 13.2 KB/s   | 40     |
| Everyone reconnecting        | 0.09 s     | 0.19 s      | 0.44 s      | 5 s    |
| Dropped or refused           | 0          | 0           | 0           | 0      |

A world still holds 50 people. Nothing longer than 40 seconds was run with 4.0, and nobody has tried 50 real people.

The server is still one process. Worlds on several machines, rolling updates, and Redis were looked at and left out: one process has room for far more than the 50 people of a first test, and a deploy costs players a few seconds of "Reconnecting".

## 23. Pictures

95 pictures at 1280 by 720 from fixed places are in [Visual acceptance](../VISUAL_ACCEPTANCE.md), with what was found in each, marks from 0 to 4 for eight subjects, and 3.0 beside 4.0. Claude gave the marks. No subject reached 4, and the column for a person is empty.

## 24. Films

Two films were handed to the owner. They are not in the repository, because of their size.

- One visit of 5 minutes and 2 seconds in a single take on High: across Campus Green, a seat in the Sturgis Library, the Carmichael Student Center, and a drive around the Kennesaw Campus. It ends at a crossing, where the script cut a corner and stands nose to nose with another car. `npm run film` makes it again.
- A clip of 29 seconds with five places.

A script holds the same keys as a player. The films are recorded picture by picture on a clock of their own, at 20 pictures a second and 960 by 540, without sound. They show how the game looks and moves and **say nothing about how fast it runs**. The clock is not filmed while a building loads. At the door of the student center somebody of the campus stood in the way, and a few seconds of closing their chat are missing. The films were made before low sun was stopped from shining through buildings, so bright patches lie on the lawn near the end.

## 25. What is left

- 62 invented fronts, and every room invented
- Faces, gestures, and sport without an artist or recordings. Cloth that does not swing
- Kerbs that are drawn, not raised. Car doors that stay shut
- Desktop and English only
- One server process
- Speed, Safari, voice, sound, and look not judged by a person
- KSU Center, the Sports and Entertainment Park, Town Point, Chastain Pointe, and Paulding are not in the game

## 26. Running it

```sh
npm ci
npm run build
npm run server
```

Then open http://localhost:8787. For others on the same network use `npm run server -- --lan`.

## 27. Deploying

Follow [Deployment](../DEPLOYMENT.md). For a private test set `INVITE_ONLY=true` in `deploy/.env`. Two processor cores, 2 GB of memory, and 20 GB of disk are plenty for the first group: with 50 simulated players the game used 7% of one core and 240 MB. CI builds the whole stack on every pull request, with backup, restore, and rollback. **Nothing has been deployed**, and that needs the owner's decision on a host, a domain, and mail.

## 28. Private beta

The game is ready for it and no beta has run. The [guide](../PRIVATE_BETA.md) has the steps, the list to finish before the first invitation, and the questions for testers.

## 29. Where the work is

Pull requests [11](https://github.com/Igadsme/owlworld/pull/11), [12](https://github.com/Igadsme/owlworld/pull/12), and [13](https://github.com/Igadsme/owlworld/pull/13). Each was merged only after all 15 checks passed. The version is 4.0.0.

## 30. Decision

**CONDITIONAL GO** for a private test, once these are done:

1. The owner looks at the [pictures](../VISUAL_ACCEPTANCE.md) and the films and says whether the look is good enough.
2. Two ordinary laptops run `npm run performance`, and one of them opens the game in Safari.
3. Two homes try voice, once through the relay, and somebody listens to the sound.
4. A host, a domain, and mail are chosen, and one backup is restored there.
5. Somebody is named who reads reports every day, and the notes at sign-up are approved.

For the public it is **NO-GO** until the test has run, a privacy notice and terms are approved, and somebody independent has tested the security.
