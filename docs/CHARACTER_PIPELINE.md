# People

Everyone in the game, players and crowd, is one morphing body dressed at run time. There are no stored characters, only shapes, clothes, and hair that combine.

## Where it comes from

The body, its shapes, skins, and clothes are MakeHuman data under CC0, taken from the npm package `ara3d-data`. Hair and eyes are our own. Walking, running, laughing, and sitting down come from recordings of real people; see [ANIMATION_SYSTEM.md](ANIMATION_SYSTEM.md).

```sh
npm run assets:fetch                              # downloads the pinned package into .cache
pip install -r scripts/assets/requirements.txt
npm run assets:people                             # writes public/assets/people.bin and people.webp
```

`scripts/assets/people.py` does the picking and packing:

- reduces each piece to three levels of detail, keeping the edge where head and body meet
- fits 32 bones to the body and gives every vertex up to four of them; the game adds four more for brows and mouth corners, and one that long hair hangs from
- packs skins, cloth, hair, eyes, and brows into one 4096 px picture
- paints eyes, and locks of straight, wavy, curly, coiled, and braided hair strand by strand (`strands.py`)
- repaints shoe pictures and shirt prints, so no brand mark ships, and paints over skin that clothes always cover

## Hair

`src/game/character/groom.ts` grows hair on each head when a person is built. A style in `STYLES` says how it is combed, how long it is, and how far it stands off. From evenly spread roots a card then grows piece by piece: it follows the comb, bends under its own weight, and is held off the skull, the face, and the shoulders. Braids, locs, and cornrows are cords along the same kind of path, and coiled hair is a cushion with loose coils in its outline. Nothing is stored, so hair fits every face and hat.

To add a style, name it in `HAIR_STYLES` in `shared/core/appearance.ts`, give it an entry in `STYLES`, and run `npm run npcs`.

## Looking at people

```sh
npm run studio -- out.png sheet.json
```

photographs any number of figures in chosen clothes, poses, and moments against a plain background, in a few seconds. The sheet's format is in `scripts/studio.ts`.

## Files

| File                                | What it does                                                                                  |
| ----------------------------------- | --------------------------------------------------------------------------------------------- |
| `public/assets/people.bin`          | gzip of `OWLP`, a header length, a JSON header, and typed arrays (body, shapes, parts, bones) |
| `src/game/character/library.ts`     | Reads that file                                                                               |
| `src/game/character/shape.ts`       | Turns a look into body shape, finds the joints, and stands the body straight                  |
| `src/game/character/build.ts`       | Fits clothes, tints, and joins everything into one skinned mesh per level                     |
| `src/game/character/accessories.ts` | Hats, glasses, bags, hoods, and sandals, modelled to the measured body                        |
| `src/game/character/groom.ts`       | Grows hair                                                                                    |
| `src/game/character/material.ts`    | One material for skin, hair, eyes, and cloth                                                  |
| `src/game/character/poses.ts`       | All movement ([how](ANIMATION_SYSTEM.md))                                                     |
| `src/game/scene/CharacterView.ts`   | One person in the scene; lookalikes share their mesh                                          |

## Movement

See [ANIMATION_SYSTEM.md](ANIMATION_SYSTEM.md).

## Cost

About 25,000 triangles close up, 10,000 at middle distance, and 4,000 far away, in one draw call each. Assembling a new look took 15 to 40 ms on the cloud machine; at most one stranger is assembled per frame. Speed on a real graphics card is UNVERIFIED.

## Adding something

- **Something worn on the wrist, or a pocket:** model it in `Dresser` in `accessories.ts`. It binds to one bone and is left out of the lowest level.
- **Clothes from the package:** add it to the tables in `people.py`, name it in `shared/core/appearance.ts`, and map it in `build.ts`.
- **An accessory:** add a method in `accessories.ts`. Measure the body, never assume its size.
- **A pose:** add a clip in `poses.ts`.

`tests/unit/client/people.test.ts` checks every option on real data: finite vertices, soles on the ground, whole weights, level sizes, and foot sliding.

## Honest limits

These people are believable at play distance. They are not scanned or hand-sculpted, and up close cloth does not fold as people move, and lips follow the sound of a voice without forming words. Studio quality would need commissioned or licensed models.
