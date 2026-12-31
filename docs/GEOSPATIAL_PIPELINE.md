# Geospatial pipeline

How the two Kennesaw State University campuses get from public map data into the game. Nothing here is endorsed by the university.

```
Overture Maps (S3)  ─┐  scripts/geo/fetch.py         data/geo/source/*.geojson, *.terrain.json
USGS 1 m elevation  ─┘  (needs Python, network) ───▶ checked in, so builds need no network
                                                         │
data/geo/curation.json, names and corrections ───────────┤  npm run geo
                                                         ▼
                                       shared/world/data/{kennesaw,marietta}.json
                                                         │
          ┌──────────────┬───────────────┬───────────────┼──────────────┐
       3D scene       collision       walking grid      map         inventory docs
```

One set of files feeds everything, so the map cannot show a path the game lacks.

## Sources

| Data                                          | Source                                                      | Licence                            |
| --------------------------------------------- | ----------------------------------------------------------- | ---------------------------------- |
| Footprints, names, heights, floors            | Overture Maps, release `2026-12-16.0`, mostly OpenStreetMap | ODbL 1.0                           |
| Roads, walks, steps, land use, water, trees   | Overture Maps, from OpenStreetMap                           | ODbL 1.0                           |
| Ground height                                 | USGS 3DEP 1 m elevation model, Georgia Statewide 2018       | Public domain                      |
| Building names and numbers missing from those | Kennesaw State University parking maps, August 2026         | Facts only. No map artwork is used |
| Styles, purposes, corrected heights           | Our own judgement, listed in `data/geo/curation.json`       | Part of this project               |

The files in `data/geo/source` and `shared/world/data` are a derived database under ODbL. The credit line is shown on the map, in the credits, and in [ASSET_LICENSES.md](ASSET_LICENSES.md).

We do not use Google, Bing, or Apple maps, satellite pictures, the university's map artwork, or floor plans.

## Coordinates

Each campus has its own flat frame in metres: x points east, z points south, y up. The origins are 34.0382, -84.5828 (Kennesaw) and 33.9378, -84.5205 (Marietta). `shared/world/geo.ts` converts both ways. Height 0 is the lowest ground on each campus.

## Steps

1. `scripts/geo/fetch.py` reads only the parts of the Overture files that touch each campus and clips them. It averages the elevation tiles onto a 4 m grid. Install `scripts/geo/requirements.txt` first. Run it only to take a newer map release.
2. `npm run geo` cleans and thins outlines, joins the hand-written facts by Overture id, puts doors on the side facing the nearest walk, trims footprints that overlap roads or each other (marked `adjusted`), places trees, lamps, benches, parking bays, and signs by rule, and packs the ground.
3. `npm run geo:check` fails when the checked-in files do not match their source.
4. `npm run geo:report` writes the [inventory](CAMPUS_INVENTORY.md) and [coverage](BUILDING_COVERAGE.md).

## Known differences from the real place

- The map data has few single trees. Most trees are placed by rule along walks, on lawns, and in the mapped woods.
- Colours, window patterns, and entrances of 96 of the 142 named buildings are read off public photographs, listed in [REFERENCES.md](REFERENCES.md). The others are inferred from the building's type. `npm run fronts` photographs any building on its own to compare it with a picture of the real one.
- 52 Kennesaw and 28 Marietta named buildings have a height worked out from their floors, because the source had none or one too low for that many floors. Outlines were trimmed by no more than 2% of their area to keep walks and roads passable. The [inventory](CAMPUS_INVENTORY.md#how-close-it-is-to-the-map-data) measures both.
- Lamps, benches, bins, and planters are placed by rule. Signs are plain and carry no university marks.
- The shuttle joins the campuses with a short ride. The road between them is not modelled.
- Road names come from the map data. Bus routes are not modelled; only one shuttle stop per campus is.
