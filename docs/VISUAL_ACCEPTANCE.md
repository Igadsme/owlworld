# Visual acceptance

30 pictures taken on 30 December 2026 on High quality, from fixed places, by `npm run acceptance`. Run it again after a visual change and compare: the places, hours, and weather are written in `scripts/acceptance.ts`.

**Who has looked.** Claude looked at every picture and wrote the findings below. No person has signed them off yet, and none was compared with a photograph of the real place. That is a separate check; tick it in the last column.

## Pictures

| Subject                    | Picture                                                                                                                                            | Found                                                                                         | Person |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------ |
| Kennesaw from the air      | [kennesaw-aerial](images/acceptance/kennesaw-aerial.jpg)                                                                                           | Layout reads as the real campus. A pale band shows above the haze, only from this height      |        |
| Marietta from the air      | [marietta-aerial](images/acceptance/marietta-aerial.jpg)                                                                                           | Layout reads as the real campus                                                               |        |
| Campus Green               | [campus-green](images/acceptance/campus-green.jpg)                                                                                                 | Good                                                                                          |        |
| Academic buildings         | [kennesaw-hall](images/acceptance/kennesaw-hall.jpg), [marietta-atrium](images/acceptance/marietta-atrium.jpg)                                     | Shape and size are real. Window pattern and entrances are ours                                |        |
| Dining building            | [the-commons](images/acceptance/the-commons.jpg)                                                                                                   | Good. Asphalt close up looks blotchy                                                          |        |
| Libraries, outside         | [sturgis-library](images/acceptance/sturgis-library.jpg), [marietta-library](images/acceptance/marietta-library.jpg)                               | Trees hide much of both from the path                                                         |        |
| Road                       | [road](images/acceptance/road.jpg)                                                                                                                 | Good. Few cars drive; most are parked                                                         |        |
| Walking path at dusk       | [walking-path](images/acceptance/walking-path.jpg)                                                                                                 | Good                                                                                          |        |
| Character close up         | [character-close](images/acceptance/character-close.jpg)                                                                                           | Natural face and proportions. Hair is a solid shape close up, and skin has little fine detail |        |
| Students on the plaza      | [students](images/acceptance/students.jpg)                                                                                                         | People stand, talk, and use phones in varied clothes                                          |        |
| Outfits                    | [1](images/acceptance/outfit-1.jpg), [2](images/acceptance/outfit-2.jpg), [3](images/acceptance/outfit-3.jpg), [4](images/acceptance/outfit-4.jpg) | Good                                                                                          |        |
| Library, inside            | [library-reading](images/acceptance/library-reading.jpg)                                                                                           | Good                                                                                          |        |
| Classroom and lecture hall | [classroom](images/acceptance/classroom.jpg), [lecture-hall](images/acceptance/lecture-hall.jpg)                                                   | Good. Lecture halls have a flat floor, not raised rows                                        |        |
| Computer lab               | [computer-lab](images/acceptance/computer-lab.jpg)                                                                                                 | Good                                                                                          |        |
| Dining hall                | [dining-hall](images/acceptance/dining-hall.jpg)                                                                                                   | One very large room, thinly filled at lunch: 212 people are spread over 115 buildings         |        |
| Recreation                 | [gym](images/acceptance/gym.jpg), [court](images/acceptance/court.jpg)                                                                             | Good, though plain                                                                            |        |
| Residence common area      | [residence-lounge](images/acceptance/residence-lounge.jpg)                                                                                         | Good                                                                                          |        |
| Night                      | [night](images/acceptance/night.jpg)                                                                                                               | Lit windows, readable paths and people. It was nearly black before this review                |        |
| Rain                       | [rain](images/acceptance/rain.jpg)                                                                                                                 | Rain and grey sky are visible. Grass blades look too dark without sun                         |        |
| Two players                | [multiplayer](images/acceptance/multiplayer.jpg)                                                                                                   | Both see each other, the name, and the message                                                |        |
| Maps                       | [Kennesaw](images/acceptance/map-kennesaw.jpg), [Marietta](images/acceptance/map-marietta.jpg)                                                     | Good                                                                                          |        |
| Voice                      | [voice-settings](images/acceptance/voice-settings.jpg)                                                                                             | Good                                                                                          |        |

Movement cannot be judged from a still picture. Walking, running, stairs, sitting, and phone use were checked frame by frame while they were made, and by the tests in `tests/unit/client`.

## Fixed because of this review

- Night was almost black. Moonlight, sky light, and the pools under lamps are stronger.
- Rain could not be seen. There are more and longer drops under a darker sky.
- Small two-storey stair towers and entrances were drawn as white huts in front of glass buildings.
- Side walls of classrooms, labs, lounges, and the gym were bare, and the gym was a field of identical benches.
- Halls looked abandoned. There are now 212 people instead of 132.

## Known differences from the real campuses

- Materials, window patterns, and doors are chosen by building type. Real buildings vary more; here brick dominates.
- Rooms are invented and never copy a floor plan.
- Most trees, and all lamps, benches, and bins, are placed by rule, not surveyed.
- The university's signs, logos, sculptures, and artwork are left out on purpose.
- The look is realistic but it is not a photograph or a big studio's game. Getting closer would take scanned faces, strand hair, and hand-made models of each building.

## Before and after

|            | 1.0                            | 2.0                                        |
| ---------- | ------------------------------ | ------------------------------------------ |
| Campus     | ![](images/before/campus.jpg)  | ![](images/acceptance/campus-green.jpg)    |
| Library    | ![](images/before/library.jpg) | ![](images/acceptance/library-reading.jpg) |
| Characters | ![](images/before/creator.jpg) | ![](images/acceptance/outfit-1.jpg)        |
| Evening    | ![](images/before/sunset.jpg)  | ![](images/acceptance/walking-path.jpg)    |
