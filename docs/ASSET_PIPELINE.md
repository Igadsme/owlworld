# Asset pipeline

How pictures and models get from their source into the game, and how to add one. Licences are in [ASSET_LICENSES.md](ASSET_LICENSES.md).

```
npm packages (CC0, MIT)      our own scripts
        │ assets:fetch             │
        ▼ checked against          ▼
   integrity.json ──▶ scripts/assets/* ──▶ public/assets ──▶ assets/registry.json
                                                │                    │
                                              the game          npm run assets:check
```

## Kinds of asset

| Kind                                              | Made by                                            | Command                      |
| ------------------------------------------------- | -------------------------------------------------- | ---------------------------- |
| Sedan and SUV                                     | `scripts/assets/cars.py`, our own, in Blender      | `npm run assets:cars`        |
| Trees, leaves, bark                               | `scripts/assets/trees.ts`, from ez-tree            | `npm run assets:trees`       |
| Furniture that needs scanned detail               | `scripts/assets/furniture.ts`, from Poly Haven     | `npm run assets:furniture`   |
| Bodies, faces, hair, clothes                      | `scripts/assets/people.py`, from MakeHuman         | see the script's first lines |
| Bricks, stone, asphalt, grass, floors             | `scripts/assets/textures.py`                       | `npm run assets:textures`    |
| Lamps, benches, bins, racks                       | `assets/props.ts`                                  | `npm run assets`             |
| Buildings, rooms, equipment, vehicles, balls, sky | Code in `src/game/world`. Nothing to download      | none                         |
| Sound                                             | Code in `src/game/audio`. There are no sound files | none                         |

Finished files are checked in, so playing and building need no download.

## Adding something

1. Check the licence first. Only CC0, MIT, or our own work goes in. Nothing from another game, no logos, seals, mascots, or photographs of the university.
2. Pin the package and version in `scripts/assets/sources.json`. `npm run assets:fetch` compares it with `integrity.json`.
3. Write or change a script that turns the source into the finished file. A file edited by hand cannot be made again.
4. Give a model that stands outdoors two levels, `name_LOD0` and `name_LOD1`. The second is what most copies use.
5. Run `npm run assets:registry`, then add a row to [ASSET_LICENSES.md](ASSET_LICENSES.md).
6. Look at it in the game with `npm run acceptance [name]`.

## Limits

`npm run assets:check` runs in CI. It fails when a file is missing, changed without the registry, has no licence, is larger than 3.2 MB, has a picture larger than 4096 pixels, or brings all assets over 12 MB. Models are packed with meshopt and pictures as WebP. No picture is unpacked through a `data:` or `blob:` address, because the security policy forbids it.

## Not in the pipeline

Scanned heads, captured movement, strand hair, and hand-made models of single buildings. They need an artist or paid sources, which the owner has not approved.
