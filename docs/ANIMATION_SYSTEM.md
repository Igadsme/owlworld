# Movement and faces

People walk, stroll, jog, run, stand about, talk, listen, phone, wave, cheer, clap, laugh, shrug, dance, stretch, think, and sit as real people did while they were recorded, women and men apart. Work with tools and touching other people are written in code. Both work on every body, because the feet are placed afterwards for the legs that person has.

## From a recording to a clip

The recordings come with the Microsoft Rocketbox avatars ([licence](ASSET_LICENSES.md)).

```sh
python scripts/assets/recordings.py <rocketbox folder>
npm run assets:motion
```

| File                             | What is in it                                              | When it arrives          |
| -------------------------------- | ---------------------------------------------------------- | ------------------------ |
| `src/game/character/motion.json` | Four walks, two strolls, two runs, and sitting down, twice | With the game            |
| `public/assets/motion.bin`       | 68 things people do on the spot, 1.3 MB                    | A moment after the start |

1. Every limb is turned from the way the actor's skeleton rests to the way ours does.
2. Steps become angles with true hinges at knees and elbows, and start when the left foot is furthest forward, so that a walk and a run can be mixed in step.
3. Everything on the spot stays as turns, so nothing of the recording is lost.

Every person has a walk of their own, mixed from the recordings. Which idle, talk, or laugh somebody does next depends on who they are and the clock, so two people side by side do not move alike. Before `motion.bin` has arrived, drawn poses stand in.

## From a clip to bones

| Step                   | Where                   | What happens                                                                                    |
| ---------------------- | ----------------------- | ----------------------------------------------------------------------------------------------- |
| 1. Clip                | `poses.ts`, `acts.ts`   | Writes joint angles for a moment in time, from a recording where there is one                   |
| 2. Hold the feet       | `poses.ts`, `holdFeet`  | A foot that carries weight moves back exactly as fast as the body moves on                      |
| 3. Blend               | `poses.ts`, `Animator`  | Crossfades from wherever the body was, never from a fixed pose                                  |
| 4. Momentum            | `Animator.carry`        | Leans into speeding up, slowing down, and bends. Hips turn towards the real direction of travel |
| 5. Face                | `face.ts`               | Mood of the clip, plus feelings, plus speech                                                    |
| 6. Turning on the spot | `CharacterView.pivot`   | Feet stay where they stand. When a leg is twisted by 24 degrees that foot takes a small step    |
| 7. Ground              | `poses.ts`, `plantFeet` | Legs bend to reach steps, slopes, pedals, and the floor in front of a chair                     |
| 8. Hands               | `reach.ts`              | Two-bone reach brings a hand to a point in the world: another hand, an ear, the lips            |
| 9. Hair                | `sway.ts`               | Hair below the ears hangs from a bone of its own that swings late behind the head               |

Steps 6, 8, and 9 are skipped for people who are far away.

## Gestures for two

Handshake, high five, fist bump, and hug. `G` opens the emotes; the buttons work when somebody stands within three metres.

1. The first player sends `gesture` with a kind and a person. The server checks that both are standing, near, on the same floor of the same place, and not blocked, and passes the offer on. One offer a second, and it lapses after 12 seconds.
2. The other player sees a prompt and accepts with the usual key. Whatever was offered is what happens.
3. The server stands both face to face at the right distance, if there is room, and starts the gesture for both in the same tick.
4. Each client works out where the hands meet from the same clock, so palms touch without any further messages.

People of the campus always say yes when they are standing. Only the player who asked sees them join in, for exactly as long as the server says the player is doing it.

## Faces

Every head comes with 15 shapes sculpted by the artist: the jaw, four vowels, closed lips, lip on teeth, smile, frown, blink, squint, and brows. The game mixes them from six numbers: smile, open, wide, brows, doubt, and squint. Clips bring a mood along, people smile at whoever comes close, and eyes narrow in rain and low sun. Eyes and lids are bones, so people look at each other.

**Speech.** While somebody talks in voice chat, their mouth follows the sound that is playing: loudness opens it, and how often the wave crosses zero tells rounded vowels from stretched ones. The last 256 samples are looked at once a frame and dropped. Nothing is recorded, stored, or sent, and it is off whenever voice is off. It is informed by sound, not by words: nothing that was said can be read from it.

## Things in hands

`props.ts` has a phone, a cup, a book, and a pen, shared by everybody who holds one. A cup stays upright however the wrist turns.

## Checked by

`tests/unit/client/people.test.ts` measures foot sliding, planted feet while turning, leaning, skin that follows the face, and hands that meet for people of different heights. `tests/unit/client/sway.test.ts` runs, stops, and shakes a head of long hair. `tests/unit/gestures.test.ts` tries gestures from far away, on blocked and busy players, and in floods.

## Limits

- Cloth does not swing. Long hair does, as one piece about the head.
- Four fingers of a hand move together. They curl but do not wrap round exact shapes.
- Studying, reading, working out, playing ball, riding, and gestures for two are drawn by hand, so they are plainer than what was recorded.
