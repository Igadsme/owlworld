# Sound

Footsteps, doors, dishes, turning pages, rain, birds, and crickets are recordings under CC0. Wind, water, traffic, engines, crowds, thunder, bells, music, and what the game itself says are made in the browser as they play. The code is in `src/game/audio`.

## Recordings

`scripts/assets/sounds.py` (`npm run assets:sounds`) downloads nine sources from OpenGameArt, checks their checksums, and writes 0.9 MB to `public/assets/sounds`: 45 short clips in one file with an index of where each starts, and three loops. Every clip starts at its first loud moment and has the same loudness. A loop carries half a second of its own start after its end, so it turns without a gap whatever an MP3 reader puts in front.

`recordings.ts` fetches them after the first click. Until they arrive, or if they never do, the engine makes those sounds too, so nothing is ever silent. Two takes never follow each other twice, and every step is a little faster or slower than the last. Floors without a recording of their own borrow one: tile is quicker stone, asphalt is duller stone with grit, and carpet and rubber are wood with the high notes taken away.

The birds were recorded in a public park. Everything below 2.4 kHz is removed, which takes away traffic and any speech that might be in the distance.

## Where sounds are

`acoustics.ts` places a sound around the listener's head. A `Spot` is one point in space: a panner that filters sound the way ears do, some plain left and right so that two speakers are enough to tell a side, and a low-pass filter in front. Distance and walls decide two things in `pathOf`: how loud the sound stays and how much of the high notes is left. Voices, vehicles, footsteps, and room sounds all use it, so a voice behind you sounds behind you.

A wall is tested with the same ray against the same collision shapes that the game uses for sight.

## Rooms

`spaceAt` works out how long an echo lasts with Sabine's formula, from the real width, length, height, floor, and furnishing of the room somebody stands in. A gym rings for about two seconds and a carpeted library hardly at all. `Reverb` keeps up to four echoes and fades from one to the next at a door. There is no echo outdoors.

## Layers

| Layer     | What it follows                                                                                                                       |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Ambience  | Wind, birds, insects, rain, traffic, and air conditioning, mixed by `ambienceMix`                                                     |
| Crowd     | How many people are near                                                                                                              |
| Talk      | People in conversation within 22 m, each from where they are. A voice, two resonances, no words                                       |
| Air       | The ceiling of the room somebody stands in, by its use: `airflow`                                                                     |
| Leaves    | Season and wind, outdoors                                                                                                             |
| Rooms     | Plates, keys, pages, a ball, weights, chalk, or machines, and only when somebody is there                                             |
| Footsteps | Seven surfaces, plus wet ground and snow. Heel and sole are two sounds, sleeves and dry leaves are heard with them. Others carry 15 m |
| Vehicles  | Up to six at once within 75 m. Pitch follows gears and pull, and drops as the vehicle passes                                          |
| Voice     | Other players. See [VOICE_CHAT.md](VOICE_CHAT.md)                                                                                     |
| Thunder   | Later than the lightning, by the distance                                                                                             |

`ambienceMix`, `engineTone`, `spaceAt`, `pathOf`, and `around` are pure functions, and `tests/unit/client/audio.test.ts` checks them.

## Limits

- One wall counts the same as five. Sound does not bend around corners or come through an open door from the side.
- The echo is that of the listener's room, also for sounds from the next one.
- Tests check the numbers and that every node is freed. Nobody has judged the mix on headphones yet: UNVERIFIED.
