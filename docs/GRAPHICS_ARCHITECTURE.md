# Graphics

OwlWorld draws with three.js 0.171 on WebGL 2. This page says how a frame is made, what each quality level changes, and why the renderer was kept.

## New in 4.0

- **Lawns** are a scanned lawn texture with two rings of blades that share its colour and shading (`world/ground.ts`).
- **Leaves and hair** use alpha to coverage: sharp edges up close, and far away the share of a pixel they cover, so crowns neither shimmer nor turn solid.
- **Clouds** are photographs placed in the sky dome (`world/sky.ts`).
- **Buildings** can be made of several volumes, each with its own height, walls, and windows (`Mass` in `world/designs.ts`).

## From map to picture

1. **Ground.** The height grid of the campus becomes a mesh cut along the edges of streets, walks, lots, and lawns, so a kerb is a real edge and not a blurry picture (`world/ground.ts`).
2. **Buildings.** Each real footprint is raised to its real height (`world/buildings.ts`). What goes on it comes from its design in `world/designs.ts`: bricks, window bays, glass fronts, crowns, and how well each of these is known. Towers, vaults, gates, and other parts that only one building has are in `world/monuments.ts`. Buildings without a design get what suits their type from `world/trimmings.ts`: porches, balconies, rain pipes, tall entrances. `world/roofs.ts` raises a slope from every side of any outline. Two versions exist: a full one for nearby and a plain one for far away. The full one is built a few milliseconds at a time as you come closer.
3. **Trees and street furniture.** Placed by the map build and drawn as instances with two levels of detail. Far trees are flat pictures taken of the real models when the game starts (`world/instances.ts`).
4. **Rooms.** Built floor by floor when you go in, and freed when you leave (`world/interior.ts`). Windows show a picture of the campus taken from where you stand (`world/outside.ts`).
5. **People.** One skinned mesh each, three levels of detail, one shared picture atlas ([CHARACTER_PIPELINE.md](CHARACTER_PIPELINE.md)).

## Light and materials

- Colour, relief, and roughness pictures drive physically based materials on Medium and above. Low uses a cheaper material with the same colours.
- The sun and sky follow the campus clock and weather. The sky is photographed into an environment map that lights everything and shows in the glass.
- Weather and season are functions of the clock (`shared/env/clock.ts`), so they need no messages. A year is 32 campus days. Materials share a few numbers for rain, snow, overcast light, dry grass, and fallen leaves: snow settles on whatever faces the sky, grass sinks into it, and deciduous trees lose their leaves in winter.
- Lightning brightens the sky for a moment and thunder follows after the time sound needs. Reduced motion turns the flash off.
- Sun shadows follow the player. Soft discs sit under people where real shadows are off.
- Windows have rooms behind them. The pane's shader follows the view ray into an invented room and draws its walls, ceiling lights, furniture, and blinds, so one flat quad per window is enough. After dark about six rooms in ten are lit. These rooms are not the rooms you walk into.
- Skin, hair, and cloth share one material. A vertex attribute says which is which, and relief for pores, strands, coils, weave, and folds is worked out from the figure at rest.

## Light effects

`render/pipeline.ts` draws the scene into a half-float buffer with four samples a pixel and develops it in passes:

1. Ambient occlusion at half size from the depth buffer, blurred without crossing edges.
2. Bloom through a chain of smaller and smaller copies.
3. Sunbeams, marched from the depth buffer towards the sun. High only.
4. Lens blur around a focus distance, only in photo mode.
5. Haze, colour grading, Khronos Neutral tone mapping (ACES turned brick orange), a slight vignette, and dither.

The Light effects setting turns this off (Low), on without sunbeams (Medium), or fully on. With it off, the browser smooths edges itself and nothing extra is drawn. Screen-space reflections, motion blur, and temporal smoothing are not implemented.

## Quality levels

| Setting                 | Low    | Medium          | High        | Ultra        |
| ----------------------- | ------ | --------------- | ----------- | ------------ |
| Materials               | Simple | Physical        | Physical    | Physical     |
| Light effects           | Off    | On              | + sunbeams  | + sunbeams   |
| Shadows                 | Off    | 42 m around you | 72 m, finer | 110 m, finer |
| People drawn in a crowd | 12     | 24              | 44          | 44           |
| Resolution              | 75%    | 100%            | 100%        | 100%         |
| Automatic resolution    | On     | On              | On          | Off          |

Grass, tree distance, and building detail distance grow with each level too. Every row can also be changed alone in Settings, together with the frame limit. The first visit picks a level from the graphics card, and a browser that draws without one gets Low and a still menu picture.

## Memory

A scene owns what it creates and frees it on the way out. `tests/e2e/memory.spec.ts` tours both campuses and fails if geometry, textures, or page memory pile up. Lookalikes share one body. The browser can take the graphics context away at any time; the game waits, rebuilds, and carries on.

## Why not another engine, or WebGPU

Processor time is not the limit: a frame takes about 4 ms of script on Low ([PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md)). WebGPU was looked at again for 3.0. three.js supports it through a second renderer with its own shader language, so every patched material and pass here would have to be written twice to keep WebGL as the fallback. Nothing measured so far says that would pay. It is worth another look when a real graphics card shows draw calls are the limit.

## Checks

- `npm run acceptance` takes the same pictures from the same places. [VISUAL_ACCEPTANCE.md](VISUAL_ACCEPTANCE.md) records what a look at them found.
- `gameplay.spec.ts` keeps one frame on Low under 500 draw calls and 800,000 triangles.

## Light in rooms

`src/game/world/roomlight.ts` works out one small map for each floor when it is built, with half a metre to a cell: how much of the lamps and of the windows reaches a spot, how deep in a corner it lies, and how high the ceiling is. Walls and doors keep light inside its room. `src/game/render/indoors.ts` adds the lookup to every standard material, so walls, furniture, and people share the same light. It costs one texture read for each pixel and nothing else per frame. Low quality does not use it.

The map knows nothing of open doors or of people, and sunlight makes no sharp patches on the floor.
