# OwlWorld 5.0 implementation plan

Written 31 December 2026, after auditing version 4.0 on `main` (`bfd2eef`). State per milestone is kept in [docs/IMPLEMENTATION_PROGRESS.md](docs/IMPLEMENTATION_PROGRESS.md).

## What the audit found

4.0 is complete on `main`: pull requests 11, 12, and 13 are merged with every check green. Its own report is in [docs/history/REPORT_4_0.md](docs/history/REPORT_4_0.md). Pull request 2 is left over from version 1 and holds nothing that is still needed.

| Area                | Weakness in 4.0                                                                                                                                      | Milestone |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| People              | One morphing body. Faces look alike and doll-like, cloth has no folds, hair is a stack of cards. Most gestures are drawn by hand and look mechanical | M3        |
| Light               | Pale concrete burns out in the sun, the sky is too blue, nights are too dark                                                                         | M1        |
| Rendering           | No reflections of what is on screen, no smoothing over time, no motion blur, pictures not compressed on the graphics card                            | M1, M10   |
| Trees and grounds   | Leaves are large, flat, and yellowish. Kerbs are drawn, not raised                                                                                   | M1, M2    |
| Buildings           | 62 of 142 fronts are invented. Five other KSU sites are missing                                                                                      | M2        |
| Interiors           | All 115 layouts are invented and share furniture                                                                                                     | M4        |
| Vehicles            | The shuttle has its 3.0 body, there is no pickup truck, car doors do not open                                                                        | M6        |
| Campus life         | No exam weeks, holidays, or graduation                                                                                                               | M7        |
| Voice               | No group channels. Never tried by people on real headsets                                                                                            | M8        |
| Interface           | The interface covers too much of the picture                                                                                                         | M9        |
| Server              | One process                                                                                                                                          | M11       |
| Cannot be seen here | Speed on a real graphics card, Safari on a Mac, voice between two homes. The development machine has none of them                                    | all       |

The 4.0 pictures are the baseline for every comparison. They were taken with `npm run acceptance` at fixed places, angles, sizes, and settings, so the same command takes the matching 5.0 picture.

## Rules for every milestone

- Working systems stay. Accounts, saves, quests, and the network protocol keep working, or are migrated with a test.
- A milestone is done when its criteria below are met, its tests pass, its pictures were looked at, its documents are current, and CI is green.
- Coverage limits stay at 90/80/90/90. No test is skipped, disabled, or mocked away to pass.
- Nothing is bought, hosted, or deployed. No force-pushes.
- What could not be tried is listed as UNVERIFIED with the command that would settle it.

## Milestones

| #   | What                       | Done when                                                                                                                                                                                                                                                                               |
| --- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0  | Audit, baseline, this plan | Tests, coverage, and pictures of 4.0 are on record                                                                                                                                                                                                                                      |
| M3  | People and movement        | At least 40 people made by artists, with their own faces and clothes. Any head fits any outfit of its cut. Standing, talking, waving, sitting, and walking are recorded from real people. Speech moves the lips by sound. Feet slide less than 2 cm a step. Old saves keep their owners |
| M1  | Rendering                  | WebGPU is compared with WebGL 2 and the decision is written down. Sunlit concrete keeps its texture. Floors and wet ground reflect what is on screen at High and above. Edges are smoothed over time at High and above. Motion blur can be chosen. Leaves are smaller and greener       |
| M2  | Campus                     | Every building has an entry with source, date, accuracy, and licence. Every invented front with a public picture is redrawn. Kerbs are raised. The five other sites are each judged feasible or not, in writing                                                                         |
| M4  | Interiors                  | Libraries, dining halls, labs, lecture halls, gyms, and cafés each get their own furniture, equipment, and light. Vending machines, screens, and bins do something. Rooms in use have people in them                                                                                    |
| M5  | Weather, light, sound      | Sunrise, storm, fog, snow, and dusk are looked at. Falling leaves in autumn. Air conditioning, distant talk, and clothing can be heard                                                                                                                                                  |
| M6  | Vehicles                   | A new shuttle body with an interior, and a pickup truck. Doors open and people get in and out of them. Indicators work. The server still decides everything                                                                                                                             |
| M7  | Campus life                | The calendar has exam weeks, holidays, and graduation, and the crowd follows it. Queues form. Far people cost less than near ones, measured                                                                                                                                             |
| M8  | Voice and social           | Group voice and private calls, tried between separate browsers directly and through a forced relay. Every new message has a schema, a limit, and a test that abuses it                                                                                                                  |
| M9  | Interface and cameras      | In play, the interface covers less than half the area it covers in 4.0, measured from pictures. Everything works by keyboard and controller and passes WCAG AA checks                                                                                                                   |
| M10 | Streaming and speed        | Surfaces are compressed on the graphics card. Draw calls and triangles at the seven measured places do not exceed 4.0 by more than 20 percent at Low and Medium. No memory growth over ten changes of building                                                                          |
| M11 | Security and scale         | Review of all sixteen areas in the brief. Load tests with 50, 100, and 200 players. The advertised limit only moves with evidence                                                                                                                                                       |
| M12 | Regression                 | All suites in Chromium, Firefox, and WebKit, load, relay, migrations, and the deployment stack                                                                                                                                                                                          |
| M13 | Pictures, film, report     | Matched 4.0 and 5.0 pictures with a score for each category and its weaknesses, a film, the changelog, and the final report                                                                                                                                                             |

M3 comes first because the brief calls the people the weakest part, and because every other picture has people in it.

## Performance targets

| Computer                                     | Preset | Target                             |
| -------------------------------------------- | ------ | ---------------------------------- |
| Windows computer with a gaming graphics card | Ultra  | 60 frames a second                 |
| Apple Silicon MacBook                        | High   | 60 frames a second                 |
| Windows computer with integrated graphics    | Medium | 30 frames a second, 60 if possible |
| Older or very weak computer                  | Low    | 30 frames a second                 |

These are targets, not results. `npm run performance low medium high ultra` measures them on a real computer.
