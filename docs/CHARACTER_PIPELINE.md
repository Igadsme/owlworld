# People

44 people made by artists: 22 women and 22 men, between about 20 and 70 years old. Each has a sculpted head and photographed skin, hair, and clothes. Any head can wear any outfit of the same cut, in its own colours or in dye, on a body of any height and build.

## Where they come from

The [Microsoft Rocketbox Avatar Library](https://github.com/microsoft/Microsoft-Rocketbox), under the MIT licence. Our scripts take 44 of its adults, leave out uniforms and costumes, and paint over every print, logo, and brand mark.

```sh
git clone --filter=blob:none https://github.com/microsoft/microsoft-rocketbox <folder>
pip install -r scripts/assets/requirements.txt
python scripts/assets/avatars.py <folder>      # bones, shapes, and pictures, into .cache
python scripts/assets/avatar_paint.py          # masks: what is skin, hair, cloth, iris
npm run assets:avatars                         # detail levels, compression, into public/assets
npm run assets:portraits                       # the pictures in the character creator
npm run assets:registry
```

| Step              | What it does                                                                                                                                                                           |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `avatars.py`      | Reads the artist's file in Blender. Joins finger and spine bones into our 37. Keeps 15 shapes of the face                                                                              |
| `avatar_paint.py` | Works out from colour and position which part of a picture is skin, hair, top, trousers, shoes, or iris, so that each can be dyed by itself. Adds a strip of neck skin to every outfit |
| `avatars.ts`      | Splits head and outfit, makes three levels of detail, and packs shapes with meshopt and pictures as KTX2, plus a small WebP for simple graphics                                        |
| `basis.ts`        | Copies the KTX2 unpacker from three.js without its two uses of `new Function`, which our security policy forbids                                                                       |

One person takes at most 1.9 MB, and all take 62 MB on disk. The game downloads a person when somebody who looks like them comes near, and lets go of them later.

## A look

`shared/core/appearance.ts` holds it: `person` is the head, `outfit` is whose clothes, and `keep` lists the parts that keep their photographed colours. Looks from before 5.0 have neither. `likeness` in `shared/core/people.ts` picks the same nearest person for them every time, so nobody loses a character and the crowd stays the same for every player.

## Files

| File                                   | What it does                                                                             |
| -------------------------------------- | ---------------------------------------------------------------------------------------- |
| `public/assets/avatars`                | One mesh and ten pictures a person, `index.json`, and two sheets of portraits            |
| `src/game/character/avatars.ts`        | Fetches, shares, and lets go of people. Puts any head on any outfit, whatever the height |
| `src/game/character/avatarMaterial.ts` | Skin, hair, eyes, and dye                                                                |
| `src/game/character/shape.ts`          | Turns height and build into bones                                                        |
| `src/game/character/accessories.ts`    | Hats, glasses, bags, watches, and headphones, modelled to the measured body              |
| `src/game/character/wear.ts`           | Mesh and material for those                                                              |
| `src/game/scene/CharacterView.ts`      | One person in the scene                                                                  |

How they move is in [ANIMATION_SYSTEM.md](ANIMATION_SYSTEM.md).

## Looking at people

```sh
npm run studio -- out.png sheet.json
```

photographs any number of figures in chosen clothes, poses, and moments against a plain background in a few seconds. The sheet's format is in `scripts/studio.ts`.

## Cost

On average 7,900 triangles close up, 3,300 at middle distance, and 1,060 far away, against 25,000, 10,000, and 4,000 in 4.0. A person takes two draw calls, or three with a bag, hat, or glasses; 4.0 took one. Pictures stay compressed on the graphics card. Speed on a real graphics card is UNVERIFIED.

## Adding something

- **Another person:** add the name to `avatars.py`, run the steps above, add a card to `shared/core/people.ts`, and run `npm run npcs`.
- **An accessory:** add a method in `accessories.ts`. Measure the body, never assume its size.

`tests/unit/client/people.test.ts` checks every person on the real files.

## Honest limits

- The library is from 2020 and was made for real-time crowds. Faces hold up at conversation distance. They are below the heroes of a current big-budget game, which come from scans with many times the detail.
- Hair is modelled with the head, so it cannot be changed apart from the face. A new hairstyle means choosing another head.
- An outfit is one piece: top and trousers can be dyed apart, but not swapped apart.
- Clothes have photographed and sculpted folds, which do not change as people move.
- Everybody is an adult without a visible disability. The library has nobody else in everyday clothes.
