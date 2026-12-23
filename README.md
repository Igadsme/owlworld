# OwlWorld

OwlWorld is an original, desktop-first browser campus exploration prototype built for Milestone 1. It is a stylized campus-inspired district, not an official or geographically accurate reconstruction of Kennesaw State University.

## Status

Milestone 1.2 final verification is complete. The deterministic unit suite, seven-scenario Chromium gameplay suite, and independent WebGL diagnostic pass. Release readiness remains BLOCKED for documented security, cross-browser, and hardware-acceptance gates. See the [release readiness report](docs/testing/M1_RELEASE_READINESS.md).

## Stack

React, TypeScript, Vite, Three.js, React Three Fiber, Drei, Rapier, Zustand, Vitest, React Testing Library, Playwright, ESLint, Prettier, and GitHub Actions.

## Run

```sh
npm ci
npm run dev
```

Open the local Vite URL. Enter Campus to play. Use WASD to move, Shift to sprint, Space to jump, mouse to orbit, Escape to pause, and R to reset.

## Commands

`npm run build`, `npm run preview`, `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm run test`, `npm run test:coverage`, `npm run test:e2e`, and `npm run check`.

For deterministic browser verification, `npm run test:e2e` uses Chromium with SwiftShader when the system Chromium is present. Set `PLAYWRIGHT_EXECUTABLE_PATH` to use another Chromium binary. The test-only `?test=1` URL enables a teleport hook used by collision regression tests; it is not enabled on normal URLs.

## Architecture and limits

See [ARCHITECTURE.md](ARCHITECTURE.md), [SETUP](docs/development/SETUP.md), and [M1 acceptance report](docs/testing/M1_ACCEPTANCE_REPORT.md). The prototype uses procedural geometry, lightweight animation, simplified colliders, and no paid services. It has no multiplayer, authentication, NPCs, interiors, audio, or mobile gameplay support.
