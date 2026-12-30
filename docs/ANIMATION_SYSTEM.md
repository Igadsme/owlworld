# Movement and faces

All movement is made in code and works on every body. There is no motion capture, because bodies differ in every length and a recorded step would slide on most of them.

## From a clip to bones

| Step                   | Where                   | What happens                                                                                        |
| ---------------------- | ----------------------- | --------------------------------------------------------------------------------------------------- |
| 1. Clip                | `character/poses.ts`    | Writes joint angles for a moment in time. Walking and running follow joint curves of healthy adults |
| 2. Hold the feet       | `poses.ts`, `holdFeet`  | A foot that carries weight moves back exactly as fast as the body moves on                          |
| 3. Blend               | `poses.ts`, `Animator`  | Crossfades from wherever the body was, never from a fixed pose                                      |
| 4. Momentum            | `Animator.carry`        | Leans into speeding up, slowing down, and bends. Hips turn towards the real direction of travel     |
| 5. Face                | `character/face.ts`     | Mood of the clip, plus feelings, plus speech                                                        |
| 6. Turning on the spot | `CharacterView.pivot`   | Feet stay where they stand. When a leg is twisted by 24 degrees that foot takes a small step        |
| 7. Ground              | `poses.ts`, `plantFeet` | Legs bend to reach steps, slopes, pedals, and the floor in front of a chair                         |
| 8. Hands               | `character/reach.ts`    | Two-bone reach brings a hand to a point in the world: another hand, an ear, the lips                |

Steps 6 and 8 are skipped for people who are far away.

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

`tests/unit/client/people.test.ts` measures foot sliding, planted feet while turning, leaning, skin that follows the face bones, and hands that meet for people of different heights. `tests/unit/gestures.test.ts` tries gestures from far away, on blocked and busy players, and in floods.

## Limits

- Cloth and hair do not swing.
- Fingers curl but do not wrap round exact shapes.
- Clips are written by hand, so they are plainer than motion capture.
