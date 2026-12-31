# Assets and licences

## Map data

| Data                                      | Source                                                 | Licence                   |
| ----------------------------------------- | ------------------------------------------------------ | ------------------------- |
| Footprints, names, roads, walks, land use | © OpenStreetMap contributors, Overture Maps Foundation | Open Database License 1.0 |
| Ground height                             | U.S. Geological Survey, 3D Elevation Program           | Public domain             |
| Some building names and numbers           | Kennesaw State University parking maps, August 2026    | Facts only, no artwork    |

The campus files in `data/geo/source` and `shared/world/data` are a derived database and are offered under the same Open Database License. See [GEOSPATIAL_PIPELINE.md](GEOSPATIAL_PIPELINE.md).

## Models and pictures from other people

| Asset                                                    | Made from                                                                                                                  | Licence |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------- |
| `public/assets/furniture.glb`, `public/assets/furniture` | Poly Haven models from the npm package `fitout-assets` 1.2.0                                                               | CC0 1.0 |
| `public/assets/people.bin`, `public/assets/people.webp`  | MakeHuman body, skins, and clothes from the npm package `ara3d-data` 1.4.0, adapted by `scripts/assets/people.py`          | CC0 1.0 |
| Interior and wall pictures in `public/assets/textures`   | Poly Haven materials from the same package, adapted by `scripts/assets/textures.py`                                        | CC0 1.0 |
| `public/assets/trees.glb`, leaf and bark pictures        | Generated with `@dgreenheck/ez-tree` 1.1.0 by Daniel Greenheck and its bundled pictures                                    | MIT     |
| Brick, tan brick, and asphalt pictures                   | Poly Haven materials `red_brick`, `brick_wall_09`, `worn_asphalt`, adapted by `scripts/assets/photographs.py`              | CC0 1.0 |
| `public/assets/clouds.webp`                              | Poly Haven sky `kloofendal_48d_partly_cloudy_puresky`, turned into cover and brightness by `scripts/assets/photographs.py` | CC0 1.0 |

Poly Haven artists whose work is in the packages we draw from: James Ray Cock, Kirill Sannikov, Patrik Pangerl, Vibrant Nordic, Kuutti Siitonen, Ethan Place, John Malcolm, Serhii Khromov, Rico Cilliers, Rob Tuytel, Dimitrios Savva, Amal Kumar, Charlotte Baglioni, Jenelle van Heerden, Sergej Majboroda, Caspian Fortune, Ulan Cabanilla, Fran Calvente, Flo Tasser, Amin, and colormass.

MakeHuman data was released by Data Collection AB, Joel Palmius, and Jonas Hauquier. Clothes from its community packs are by Margaret Toigo, Elvaerwyn, culturalibre, RehmanPolanski, aethelraed, mindfront, and wdg. Hair and eyes are drawn by `scripts/assets/strands.py` and `people.py`.

`src/game/character/motion.json` holds recorded human motion, turned into angles for our bones by `scripts/assets/motion.ts`. The recordings are from the CMU Graphics Lab Motion Capture Database, as cut and looped in the npm package `ara3d` 0.34.0 (MIT, Joshua Olatunde). CMU allows use in any product and asks that the motion is not sold by itself. The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.

`scripts/assets/sources.json` pins the package versions and `scripts/assets/integrity.json` their checksums. `npm run assets:fetch` downloads them, and `scripts/assets/polyhaven.json` pins the Poly Haven files by checksum; the finished files are checked in, so playing and building need no download.

## Recorded sounds

All from [OpenGameArt](https://opengameart.org), all CC0 1.0, cut by `scripts/assets/sounds.py`, which pins them by checksum. The licence was read on each page on 31 December 2026.

| Sound                   | Page under `opengameart.org/content/`                 | Recorded or published by         |
| ----------------------- | ----------------------------------------------------- | -------------------------------- |
| Steps on stone, grass   | `fantozzis-footsteps-grasssand-stone`                 | Fantozzi (Freesound)             |
| Steps on wood, pages    | `50-rpg-sound-effects`                                | Kenney Vleugels                  |
| Steps on gravel, leaves | `different-steps-on-wood-stone-leaves-gravel-and-mud` | TinyWorlds                       |
| Steps in snow           | `42-snow-and-gravel-footsteps`                        | Corsica_S, cut by Iwan Gabovitch |
| Doors                   | `door-open-door-close-set`                            | Iwan Gabovitch (qubodup)         |
| Dishes                  | `100-cc0-sfx`                                         | rubberduck                       |
| Rain                    | `rain-loopable`                                       | Ylmir                            |
| Birds                   | `park-ambiences`                                      | Thimras                          |
| Crickets                | `crickets-ambient-noise-loopable`                     | Wolfgang_                        |

## Made for this project

| Asset                                                            | Where                                                |
| ---------------------------------------------------------------- | ---------------------------------------------------- |
| Buildings, rooms, ground, sky                                    | Built in `src/game/world` and `src/game/render`      |
| Movement, hats, glasses, bags, and other accessories             | `src/game/character`                                 |
| `public/assets/cars.glb`                                         | `npm run assets:cars`, from `scripts/assets/cars.py` |
| `public/assets/props.glb`                                        | `npm run assets`, from `assets/props.ts`             |
| Lawn pictures: 95,000 blades grown and lit in Blender            | `scripts/assets/lawn.py`                             |
| Stone, metal panel, precast, siding, shingle, and water pictures | `scripts/assets/textures.py`                         |
| Music, engines, wind, bells, and all sounds not listed above     | Synthesised in `src/game/audio`                      |
| `public/assets/menu.webp`, pictures in `docs/images`             | Taken in the game                                    |
| Paintings on walls                                               | Drawn in `src/game/world`                            |
| Icons, owl mark, map drawing                                     | `src/ui`                                             |

`assets/registry.json` lists every file with its checksum, licence, size, and detail levels. `npm run assets:registry` writes it, and `npm run assets:check` compares it with the files.

Photographs on Wikimedia Commons (CC BY 3.0 by Thejerm, CC BY-SA 4.0 by Larry Felton Johnson of the Cobb County Courier, and one in the public domain) were looked at to design building fronts. None is copied, traced, or shipped. The same goes for photographs on kennesaw.edu and campus.kennesaw.edu, which belong to the university.

## Fonts and libraries

| Asset                         | Source                                        | Licence           |
| ----------------------------- | --------------------------------------------- | ----------------- |
| Bricolage Grotesque           | Mathieu Triay, through `@fontsource-variable` | SIL Open Font 1.1 |
| Figtree                       | Erik Kennedy, through `@fontsource-variable`  | SIL Open Font 1.1 |
| three.js, React, Zustand, zod | npm                                           | MIT               |

Nothing was taken from other games. Building names are used as facts to say where you are. No university logo, seal, mascot, typeface, photograph, or floor plan is used, and Kennesaw State University does not make, endorse, or sponsor OwlWorld.

Licence texts for bundled server packages are written to `server/dist/main.js.LEGAL.txt` by the build.
