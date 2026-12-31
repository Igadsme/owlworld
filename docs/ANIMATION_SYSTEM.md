# Movement and faces

Walking, jogging, running, laughing, and sitting down follow recordings of real people. Everything else is written in code. Both work on every body, because the feet are placed afterwards for the legs that person has.

## From a recording to a clip

`npm run assets:motion` reads takes from the CMU Motion Capture Database (see [ASSET_LICENSES.md](ASSET_LICENSES.md)) and writes a few dozen frames of each to `src/game/character/motion.json`:

1. Every limb is turned from the way the actor's skeleton rests to the way ours does.
2. Knees and elbows become true hinges: the thigh or upper arm turns until the joint below folds in one direction only.
3. The rest is written as small angles that change smoothly, so clips can be blended.
4. Loops start at the moment the left foot is furthest forward, so a walk and a run can be mixed in step.

In the game `poses.ts` mixes an upright and a slouching walk differently for every person, scales the movement with the length of the steps, and slides from a walk into a jog and a run as speed grows. Somebody who sits down leans forward and lowers themselves; whoever was sitting when first seen does not.

## From a clip to bones

| Step                   | Where                   | What happens                                                                                    |
| ---------------------- | ----------------------- | ----------------------------------------------------------------------------------------------- |
| 1. Clip                | `character/poses.ts`    | Writes joint angles for a moment in time. Recorded movement is mixed in here                    |
| 2. Hold the feet       | `poses.ts`, `holdFeet`  | A foot that carries weight moves back exactly as fast as the body moves on                      |
| 3. Blend               | `poses.ts`, `Animator`  | Crossfades from wherever the body was, never from a fixed pose                                  |
| 4. Momentum            | `Animator.carry`        | Leans into speeding up, slowing down, and bends. Hips turn towards the real direction of travel |
| 5. Face                | `character/face.ts`     | Mood of the clip, plus feelings, plus speech                                                    |
| 6. Turning on the spot | `CharacterView.pivot`   | Feet stay where they stand. When a leg is twisted by 24 degrees that foot takes a small step    |
| 7. Ground              | `poses.ts`, `plantFeet` | Legs bend to reach steps, slopes, pedals, and the floor in front of a chair                     |
| 8. Hands               | `character/reach.ts`    | Two-bone reach brings a hand to a point in the world: another hand, an ear, the lips            |
| 9. Hair                | `character/sway.ts`     | Hair below the ears hangs from a bone of its own that swings late behind the head               |

Steps 6, 8, and 9 are skipped for people who are far away.

## Gestures for two

Handshake, high five, fist bump, and hug. `G` opens the emotes; the buttons work when somebody stands within three metres.

1. The first player sends `gesture` with a kind and a person. The server checks that both are standing, near, on the same floor of the same place, and not blocked, and passes the offer on. One offer a second, and it lapses after 12 seconds.
2. The other player sees a prompt and accepts with the usual key. Whatever was offered is what happens.
3. The server stands both face to face at the right distance, if there is room, and starts the gesture for both in the same tick.
4. Each client works out where the hands meet from the same clock, so palms touch without any further messages.

People of the campus always say yes when they are standing. Only the player who asked sees them join in, for exactly as long as the server says the player is doing it.

## Faces

The people file has a jaw, eyes, and eyelids. We add two brows and two mouth corners when the file is read. Their grip on the skin comes from the shapes that MakeHuman itself uses for grinning and frowning, so it fits every face.

An expression is six numbers: smile, open, wide, brows, doubt, and squint. Clips bring a mood along, people smile at whoever comes close, and eyes narrow in rain and low sun.

**Speech.** While somebody talks in voice chat, their mouth follows the sound that is playing: loudness opens it, and how often the wave crosses zero tells rounded sounds from stretched ones. The last 256 samples are looked at once a frame and dropped. Nothing is recorded, stored, or sent, and it is off whenever voice is off. It is not real lip reading: words cannot be read from it.

## Things in hands

`character/props.ts` has a phone, a cup, a book, and a pen, shared by everybody who holds one. A cup stays upright however the wrist turns.

## Checked by

`tests/unit/client/sway.test.ts` runs, stops, and shakes a head of long hair. `tests/unit/client/people.test.ts` measures foot sliding, planted feet while turning, leaning, skin that follows the face bones, and hands that meet for people of different heights. `tests/unit/gestures.test.ts` tries gestures from far away, on blocked and busy players, and in floods.

## Limits

- Cloth does not swing. Long hair does, as one piece about the head.
- Fingers curl but do not wrap round exact shapes.
- Only walking, running, laughing, and sitting down are recorded. Gestures and work are written by hand, so they are plainer.
- Toes and fingers were not recorded. Toes follow figures from gait studies.
