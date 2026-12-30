# People

Everyone in the game, players and crowd, is one morphing body dressed at run time. There are no stored characters, only shapes, clothes, and hair that combine.

## Where it comes from

The body, its shapes, skins, clothes, and hair are MakeHuman data under CC0, taken from the npm package `ara3d-data`. The package also holds motion capture, which we do not use: all movement is our own.

```sh
npm run assets:fetch                              # downloads the pinned package into .cache
pip install -r scripts/assets/requirements.txt
npm run assets:people                             # writes public/assets/people.bin and people.webp
```

`scripts/assets/people.py` does the picking and packing:

- reduces each piece to three levels of detail, keeping the edge where head and body meet
- fits 32 bones to the body and gives every vertex up to four of them
- packs skins, cloth, hair, eyes, and brows into one 4096 px picture
- repaints shoe pictures and shirt prints, so no brand mark ships, and paints over skin that clothes always cover

## Files

| File                                | What it does                                                                                  |
| ----------------------------------- | --------------------------------------------------------------------------------------------- |
| `public/assets/people.bin`          | gzip of `OWLP`, a header length, a JSON header, and typed arrays (body, shapes, parts, bones) |
| `src/game/character/library.ts`     | Reads that file                                                                               |
| `src/game/character/shape.ts`       | Turns a look into body shape, finds the joints, and stands the body straight                  |
| `src/game/character/build.ts`       | Fits clothes and hair, tints, and joins everything into one skinned mesh per level            |
| `src/game/character/accessories.ts` | Hats, glasses, bags, hoods, locs, and sandals, modelled to the measured body                  |
| `src/game/character/material.ts`    | One material for skin, hair, eyes, and cloth                                                  |
| `src/game/character/poses.ts`       | All movement                                                                                  |
| `src/game/scene/CharacterView.ts`   | One person in the scene; lookalikes share their mesh                                          |

## Movement

Walking and running follow joint curves typical of healthy adults. Stride length is measured on each body, and a foot that carries weight is held to the ground, so feet do not slide. On steps and slopes the legs bend to reach the ground under each foot. People blink, glance about, breathe, look at whoever is near, and move their jaw while they speak in voice chat.

## Cost

About 25,000 triangles close up, 10,000 at middle distance, and 4,000 far away, in one draw call each. Assembling a new look took 15 to 40 ms on the cloud machine; at most one stranger is assembled per frame. Speed on a real graphics card is UNVERIFIED.

## Adding something

- **Hair or clothes from the package:** add it to the tables in `people.py`, name it in `shared/core/appearance.ts`, and map it in `build.ts`.
- **An accessory:** add a method in `accessories.ts`. Measure the body, never assume its size.
- **A pose:** add a clip in `poses.ts`.

`tests/unit/client/people.test.ts` checks every option on real data: finite vertices, soles on the ground, whole weights, level sizes, and foot sliding.

## Honest limits

These people are believable at play distance. They are not scanned or hand-sculpted, and up close the hair is simple, cloth does not fold as people move, and lips do not form words. Studio quality would need commissioned or licensed models.
