# Graphics

OwlWorld draws with three.js 0.171 on WebGL 2. This page says how a frame is made, what each quality level changes, and why the renderer was kept.

## New in 5.0

- **Reflections of what is on screen** on wet ground, puddles, and polished floors, at the highest light effects.
- **Edges settle over time.** The camera shakes by less than a pixel and sixteen pictures are averaged, so leaves, wires, and reflections stop crawling.
- **Exposure measures itself**, like an eye getting used to the light: sunlit concrete keeps its texture and rooms are not washed out.
- **Contact shadows** where shoes, benches, and stones meet the ground.
- **Night sight.** In very dim light colours fade towards blue.
- **Motion blur**, off unless chosen, and never with reduced motion.
- **Falling leaves** in autumn and petals in spring: up to 900 small blades in one draw call, moved by the graphics card, around whoever looks (`leaffall.ts`).
- **Gusts and rainbows.** Wind rises and falls, and a bow stands 42 degrees from the point opposite a low sun after rain.
- **Rooms** have scanned equipment (`objects.glb`, loaded at the first door), a canvas of 18 readable screens, and small things placed by `decor.ts`.
- Leaves have shade and variety inside the crown and a truer green.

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

| Pass    | What it does                                                                                              | Setting |
| ------- | --------------------------------------------------------------------------------------------------------- | ------- |
| Corners | Ambient occlusion at half size from the depth buffer, and contact shadows, blurred without crossing edges | On      |
| Mirror  | Follows reflected rays through the depth buffer at half size, then blurs them                             | High    |
| Beams   | Sunbeams, marched from the depth buffer towards the sun                                                   | High    |
| Compose | Puts light, corners, reflections, and haze together                                                       | On      |
| Steady  | Averages with earlier pictures, moved to where they belong now and clipped to what surrounds each pixel   | High    |
| Drag    | Motion blur along the way the camera moved                                                                | Chosen  |
| Bloom   | A chain of smaller and smaller copies                                                                     | On      |
| Lens    | Blur around a focus distance, in photo mode and while talking                                             | On      |
| Meter   | One pixel that remembers how bright things have been                                                      | On      |
| Finish  | Exposure, night sight, grading, Khronos Neutral tone mapping, a slight vignette, and dither               | On      |

The programs are in `render/passes.ts`. A shiny material says how much it mirrors by writing one plus that share into the alpha channel (`mirrored` in `render/materials.ts`). Leaves and hair use the range below one for coverage. Anything drawn with added light must use `GLOWING`, or it would count as a mirror.

The Light effects setting turns all of this off (Low), on (Medium), or on with everything (High and Ultra). With it off, the browser smooths edges itself and nothing extra is drawn.

Limits: a reflection can only show what is on the screen, and nothing that moves is tracked for the steady pass, only the camera, so fast movers are a little softer than still things.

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

Decided again for 5.0, with a measurement: [ADR 5](adr/0005-webgl-renderer.md). We stay on WebGL 2.

## Checks

- `npm run acceptance` takes the same pictures from the same places. [VISUAL_ACCEPTANCE.md](VISUAL_ACCEPTANCE.md) records what a look at them found.
- `gameplay.spec.ts` keeps one frame on Low under 500 draw calls and 800,000 triangles.

## Light in rooms

`src/game/world/roomlight.ts` works out one small map for each floor when it is built, with half a metre to a cell: how much of the lamps and of the windows reaches a spot, how deep in a corner it lies, and how high the ceiling is. Walls and doors keep light inside its room. `src/game/render/indoors.ts` adds the lookup to every standard material, so walls, furniture, and people share the same light. It costs one texture read for each pixel and nothing else per frame. Low quality does not use it.

The map knows nothing of open doors or of people, and sunlight makes no sharp patches on the floor.
