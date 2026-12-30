# Graphics

OwlWorld draws with three.js 0.171 on WebGL 2. This page says how a frame is made, what each quality level changes, and why the renderer was kept.

## From map to picture

1. **Ground.** The height grid of the campus becomes a mesh cut along the edges of streets, walks, lots, and lawns, so a kerb is a real edge and not a blurry picture (`world/ground.ts`).
2. **Buildings.** Each real footprint is raised to its real height, then given storeys, window bays, bands, an entrance, and a roof that suit its type (`world/buildings.ts`). Two versions exist: a full one for nearby and a plain one for far away. The full one is built a few milliseconds at a time as you come closer.
3. **Trees and street furniture.** Placed by the map build and drawn as instances with two levels of detail. Far trees are flat pictures taken of the real models when the game starts (`world/instances.ts`).
4. **Rooms.** Built floor by floor when you go in, and freed when you leave (`world/interior.ts`). Windows show a picture of the campus taken from where you stand (`world/outside.ts`).
5. **People.** One skinned mesh each, three levels of detail, one shared picture atlas ([CHARACTER_PIPELINE.md](CHARACTER_PIPELINE.md)).

## Light and materials

- Colour, relief, and roughness pictures drive physically based materials on Medium and above. Low uses a cheaper material with the same colours.
- The sun and sky follow the campus clock and weather. The sky is photographed into an environment map that lights everything and shows in the glass.
- Sun shadows follow the player. Soft discs sit under people where real shadows are off.
- Tone mapping is ACES filmic with a fixed exposure. Medium and above smooth edges in hardware.
- There is no bloom, ambient occlusion pass, or mirror reflection. Corners are darkened when geometry is built, and glass reflects the sky and not the building opposite.

## Quality levels

| Setting                 | Low    | Medium          | High        | Ultra        |
| ----------------------- | ------ | --------------- | ----------- | ------------ |
| Materials               | Simple | Physical        | Physical    | Physical     |
| Shadows                 | Off    | 42 m around you | 72 m, finer | 110 m, finer |
| People drawn in a crowd | 12     | 24              | 44          | 44           |
| Resolution              | 75%    | 100%            | 100%        | 100%         |
| Automatic resolution    | On     | On              | On          | Off          |

Grass, tree distance, and building detail distance grow with each level too. Every row can also be changed alone in Settings, together with the frame limit. The first visit picks a level from the graphics card, and a browser that draws without one gets Low and a still menu picture.

## Memory

A scene owns what it creates and frees it on the way out. `tests/e2e/memory.spec.ts` tours both campuses and fails if geometry, textures, or page memory pile up. Lookalikes share one body. The browser can take the graphics context away at any time; the game waits, rebuilds, and carries on.

## Why not another engine, or WebGPU

Processor time is not the limit: a frame takes about 4 ms of script on Low ([PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md)). The weak points of the picture are the variety of the building models and the lack of measurements on real graphics cards, and a new renderer fixes neither. WebGPU is worth another look when a measurement on real hardware shows that draw calls are the limit.

## Checks

- `npm run acceptance` takes the same pictures from the same places. [VISUAL_ACCEPTANCE.md](VISUAL_ACCEPTANCE.md) records what a look at them found.
- `gameplay.spec.ts` keeps one frame on Low under 500 draw calls and 800,000 triangles.
