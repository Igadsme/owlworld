# The university's other sites

Whether KSU Center, the Sports and Entertainment Park, Town Point, Chastain Pointe, and the Paulding site can join the game. Nothing here is built yet.

Positions come from the same Overture Maps release as the campuses (`2026-12-16.0`). They are metres east and south of the Kennesaw origin. The Kennesaw map ends 338 m east and 744 m south.

| Site                                                   | Position             | Outside the map by           | In the map data                      | Pictures we may look at       | Verdict                                                        |
| ------------------------------------------------------ | -------------------- | ---------------------------- | ------------------------------------ | ----------------------------- | -------------------------------------------------------------- |
| Town Point, 3391 Town Point Dr                         | 131 E, 902 S         | 160 m                        | Outline, height 10.9 m, 4 floors     | Front, on kennesaw.edu        | Feasible. Grow the Kennesaw map south                          |
| Chastain Pointe, 1200 Chastain Rd                      | 212 W, 1086 S        | 340 m                        | Outlines of an office park           | One corner, on kennesaw.edu   | Feasible, same step                                            |
| KSU Center, 3333 Busbee Dr                             | 795 E, 791 S         | 460 m                        | Outline, height 6.2 m, 2 floors      | One, on kennesaw.edu          | Feasible as part of an eastern map                             |
| Sports and Entertainment Park, 3200 George Busbee Pkwy | 1400 E, 1028 S       | 1.1 km, across Interstate 75 | Stadium, track, and pitches          | From the air, on kennesaw.edu | Feasible as an eastern map with KSU Center, reached by shuttle |
| Paulding, 25 Courthouse Square, Dallas                 | 23.9 km W, 12.7 km S | 27 km                        | One leased building in a town square | None found                    | Not worth a map. It is one address in somebody else's town     |

## What it would take

1. **South.** Grow the Kennesaw bounds to about 1,200 m south. That adds roughly 0.3 square kilometres, mostly offices, hotels, and car parks that are not the university's. The map file grows by about a quarter by area. Everything else in the pipeline stays the same.
2. **East.** A third outdoor map for KSU Center and the park, about 1.4 by 0.7 km, with its own stop for the shuttle. The game already loads one campus at a time, so the cost while playing is one more map to choose from, not more on screen. It needs a stadium with raked seats for some thousands, which no part of the game draws yet.
3. **Elevation.** The checked-in ground model stops at the present bounds. `scripts/geo/fetch.py` can fetch the rest from the same public source.

## Why it is not in 5.0

The two campuses hold all the teaching buildings the game uses, and 44 of their own fronts are still invented. Finishing those, and the rooms inside, does more for the game than four more sites on the edge. South first, then east, is the order we would take.
