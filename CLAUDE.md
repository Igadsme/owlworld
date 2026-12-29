# OwlWorld engineering guide

Read [ARCHITECTURE.md](ARCHITECTURE.md) before changing code, and [docs/IMPLEMENTATION_PROGRESS.md](docs/IMPLEMENTATION_PROGRESS.md) for the current state.

## Rules

- Strict TypeScript. No `any`, no `@ts-ignore`, no skipped tests, no lowered coverage thresholds.
- Game rules go in `shared/` and must stay deterministic: no `Date.now()`, `Math.random()`, DOM, or Node APIs there. Pass time and seeds in.
- The server decides outcomes. A client message says what the player wants, never what happened. Every new message needs a schema, a limit, a reach check, and a test that abuses it.
- Per-frame state stays in the engine, not in React or the store.
- Test controls belong in `src/testing` or `tests/`. They must never be reachable in `npm run build`; `tests/e2e/release.spec.ts` checks.
- Never edit an applied migration. Add the next numbered file, and keep it compatible with the previous release so rollback works.
- No official university names, marks, or designs, and no assets copied from other games. Record anything third-party in [docs/ASSET_LICENSES.md](docs/ASSET_LICENSES.md).
- No secrets, databases, builds, or browser downloads in Git.
- Interface text is plain and specific. Colours, type, and spacing come from the variables at the top of `src/styles.css`.

## Before review

`npm run check`, `npm run test:coverage`, and `npm run test:e2e`. Run `npm run test:load` after touching the simulation or gateway, and `npm run verify:infra` after touching `Dockerfile` or `deploy/`.

Report only what you saw. A check that could not run is BLOCKED or UNVERIFIED, with the command that would settle it. Software rendering says nothing about real GPU speed.
