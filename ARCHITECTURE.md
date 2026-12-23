# OwlWorld architecture

`src/stores/gameStore.ts` owns lifecycle and persisted settings. `src/game/input` owns DOM input and focus cleanup. `src/game/math` contains deterministic movement helpers. `src/game/world` contains procedural campus geometry. `src/game/player` contains the Rapier-backed player and procedural avatar. `src/components/ui` contains accessible menus, settings, controls, and HUD.

The world uses Y-up coordinates with one unit approximately equal to one metre. X/Z are horizontal. The player is a kinematic Rapier rigid body with a capsule collider, driven by deterministic controller math; scenery uses lightweight procedural meshes and fixed building/boundary colliders. A future GLTF adapter can replace the procedural avatar without changing input/state contracts.
