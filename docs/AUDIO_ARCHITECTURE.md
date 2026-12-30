# Sound

Everything heard is made in the browser as it plays. There are no recordings, so there is nothing to download or license. The code is in `src/game/audio`.

## Where sounds are

`acoustics.ts` places a sound around the listener's head. A `Spot` is one point in space: a panner that filters sound the way ears do, some plain left and right so that two speakers are enough to tell a side, and a low-pass filter in front. Distance and walls decide two things in `pathOf`: how loud the sound stays and how much of the high notes is left. Voices, vehicles, footsteps, and room sounds all use it, so a voice behind you sounds behind you.

A wall is tested with the same ray against the same collision shapes that the game uses for sight.

## Rooms

`spaceAt` works out how long an echo lasts with Sabine's formula, from the real width, length, height, floor, and furnishing of the room somebody stands in. A gym rings for about two seconds and a carpeted library hardly at all. `Reverb` keeps up to four echoes and fades from one to the next at a door. There is no echo outdoors.

## Layers

| Layer     | What it follows                                                                              |
| --------- | -------------------------------------------------------------------------------------------- |
| Ambience  | Wind, birds, insects, rain, traffic, and air conditioning, mixed by `ambienceMix`            |
| Crowd     | How many people are near                                                                     |
| Rooms     | Plates, keys, pages, a ball, weights, chalk, or machines, and only when somebody is there    |
| Footsteps | Seven surfaces, plus wet ground and snow. Heel and sole are two sounds. Others carry 15 m    |
| Vehicles  | Up to six at once within 75 m. Pitch follows gears and pull, and drops as the vehicle passes |
| Voice     | Other players. See [VOICE_CHAT.md](VOICE_CHAT.md)                                            |
| Thunder   | Later than the lightning, by the distance                                                    |

`ambienceMix`, `engineTone`, `spaceAt`, `pathOf`, and `around` are pure functions, and `tests/unit/client/audio.test.ts` checks them.

## Limits

- One wall counts the same as five. Sound does not bend around corners or come through an open door from the side.
- The echo is that of the listener's room, also for sounds from the next one.
- Tests check the numbers and that every node is freed. Nobody has judged the mix on headphones yet: UNVERIFIED.
