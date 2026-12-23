# OwlWorld engineering guide

Use strict TypeScript, small modules, deterministic gameplay math, and behavioral tests. Keep gameplay math/state in `src/game` and `src/stores`, UI in `src/components`, and avoid secrets, generated builds, browser caches, or large binaries. Run `npm run check` before review. Never claim browser, CI, performance, or visual checks passed unless observed. Milestone 1 is single-player and desktop-first; multiplayer, auth, NPCs, interiors, and payments belong to later milestones.
