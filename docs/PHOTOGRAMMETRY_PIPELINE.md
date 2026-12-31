# From photographs to a building

How a set of photographs of a real building becomes a better model in OwlWorld. Nobody has delivered such a set yet, so **steps 3 to 6 have not been run on real photographs (UNVERIFIED)**. Today every front is drawn by hand from published pictures that were only looked at. [BUILDING_COVERAGE.md](BUILDING_COVERAGE.md) says which.

There are two ways to use photographs, and the first is worth more for less work:

1. **As a reference.** Eight good pictures are enough to replace an invented front with a true one.
2. **As a scan.** 60 to 200 overlapping pictures give a measured shape. Worth it only for landmarks with curves or ornament that the drawing tools cannot follow.

## 1. Before going out

- Stand only where any visitor may stand. No drones: flying over a campus needs permission from the university and clearance for the airspace.
- Outside only. No interiors, no residence windows, no security equipment, and nothing behind a fence.
- Ask before setting up a tripod or lights.
- Pick a bright, overcast day. Early on a weekend there are few people and cars.
- Whoever takes the pictures must agree, in writing, that OwlWorld may use them. Note the name for the credit, the date, and the building.

## 2. Taking the pictures

**For a reference (eight to twelve pictures):**

1. Each side of the building, straight on, from far enough to show the ground and the roof line.
2. Each corner, at 45 degrees.
3. The main entrance, from ten metres and from three.
4. One window and the wall around it, straight on.
5. One close picture of each wall material.
6. Something of known size in one picture, such as a metre stick against the wall. A door also does: write down its height.

**For a scan, in addition:**

- Walk around the building in steps of about three metres, camera level, with 70 to 80 percent overlap between neighbours. Then walk around again, closer.
- Lock focus, exposure, and zoom. Do not use the wide-angle lens of a phone or any filter.
- Glass, water, and moving trees do not scan. They are drawn by hand afterwards.
- Measure two distances on the ground between points that can be seen in several pictures.

## 3. Cleaning

- Copy the originals to a private place. **Never put photographs into this repository.**
- Remove the location and camera data: `exiftool -all= -overwrite_original *.jpg`.
- Mask or delete people, faces, number plates, and anything seen through a window. A picture that cannot be cleaned is not used.
- Mask signs with the university's marks. They are not drawn in the game.

## 4. Rebuilding the shape (scan only)

Free tools that run on one computer: [COLMAP](https://colmap.github.io) for camera positions and points, and [OpenMVS](https://github.com/cdcseacave/openMVS) or COLMAP's own dense step for the surface. The dense step of COLMAP needs an NVIDIA graphics card.

```
colmap automatic_reconstructor --workspace_path scan --image_path scan/images
```

Expect a shape with holes at glass and trees, millions of triangles, and no scale.

## 5. Making it fit the game (scan only)

In Blender:

1. Scale it with the two measured distances, turn it to north, and lay it on the mapped footprint in `shared/world/data`. If the outline is off by more than half a metre, find out which of the two is wrong before going on.
2. Build a clean model over the scan. The scan itself is never shipped: it is heavy, full of holes, and has shadows baked into its colours.
3. Use the game's own wall materials. A new material needs an even, shadowless picture that repeats without a seam.
4. Keep to the budget: 15,000 triangles close up and 1,500 far away.

## 6. Bringing it in

1. Turn what was learned into a design in `src/game/world/designs.ts`: walls, windows, volumes, and colours. Parts that only one building has go into `src/game/world/monuments.ts`.
2. Set `evidence: 'photograph'` and say in `known` what was read off the pictures, which sides were seen, and what is still a guess.
3. Add the photographer and the date to [ASSET_LICENSES.md](ASSET_LICENSES.md).
4. Run `npm run geo:report`, photograph the building with `npm run acceptance -- kennesaw/<id>`, and compare the two by eye.
5. Ask somebody who knows the building. Only then may the last line of the shares table in the coverage page count it.

## What would help most

These well-known buildings still have an invented front, so eight pictures of any of them would show at once: University Hall, the Mathematics & Statistics Building, Pilcher, Willingham Hall, the Music Building, and the Wilson Building in Kennesaw. In Marietta: the Architecture Building, the Recreation and Wellness Center, the Mathematics Building, the Crawford Lab Building, and the Administration Building.
