# M1.1 stabilization report

## Executive summary

M1.1 closed the previously reported gameplay gaps: movement now uses deterministic frame-rate-independent controller math, buildings have fixed Rapier colliders, camera orbit and reset are functional, input is detached and focus-safe, restarts remount one session, and gameplay is lazy-loaded. The available automated suite passes. Release acceptance is BLOCKED only where the cloud environment prevents honest verification.

## Issues found and fixes

| Issue                                        | Root cause                                                | Fix                                                                     |
| -------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------- |
| Player could pass through buildings          | no building colliders and direct uncontrolled translation | fixed Rapier building colliders plus deterministic AABB slide collision |
| Diagonal speed was excessive                 | independent axes were not normalized                      | normalized camera-relative input vector                                 |
| Jump state was unstable/double jump possible | no jump edge/grounding state machine                      | grounded jump edge, gravity, landing, and reset state                   |
| Camera did not orbit                         | yaw was never driven by pointer input                     | pointer drag updates yaw/pitch with pitch limits                        |
| Paused input could remain active             | input lifecycle was not tied to scene lifecycle           | clear keys on pause/Escape and detach listeners on cleanup              |
| Restart could retain gameplay systems        | scene was not remounted as a new session                  | `sessionId` key remounts scene and controller resources                 |
| Initial bundle loaded the whole engine       | direct GameScene import                                   | React lazy loading creates a separate gameplay chunk                    |
| WebGL failure was opaque                     | no capability check/fallback                              | capability check, actionable error page, and Canvas fallback            |
| favicon 404 polluted browser errors          | missing public favicon                                    | added small SVG favicon                                                 |

## Complete command results

The final run executed: `npm ci`, `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run test`, `npm run test:coverage`, `npm run build`, `npm run test:e2e`, `npm run check`, `npm audit --omit=dev --audit-level=high`, and `npm audit --audit-level=high`.

Application checks exited 0. Unit/integration total: 22 passed, 0 failed. E2E total: 8 passed, 0 failed, 0 skipped. Coverage: 91.89% statements, 95.91% lines, 97.22% functions, 72.83% branches. Vitest 5.1.2, matching coverage/UI packages, and jsdom 31.3.0 resolve the previous development audit findings; both full and production audits now report 0 vulnerabilities.

## GPU investigation

Headless Chromium with SwiftShader produced a real WebGL2 context, a non-zero canvas, visible campus/character screenshots, and no page errors. The reported renderer was ANGLE SwiftShader. A shared desktop Chromium GPU/compositor run painted the canvas black. Because the same application/build works with software WebGL and has no shader or page errors, the reproducible evidence points to the shared desktop graphics path/infrastructure, not an application shader or camera failure. Hardware acceleration is not claimed. Unsupported contexts now show an actionable fallback.

## Visual QA

The inspected captures covered main menu, gameplay spawn/courtyard, character/buildings, pause, settings, low-quality settings, and a 1440×900 viewport. No black screen, missing character, broken geometry, clipped text, or document overflow was observed under SwiftShader. Captures were stored under `/tmp` during verification and are intentionally not committed.

## Cross-browser and CI

Chromium passed using the local system binary. Firefox and WebKit executables were not present, and Playwright browser downloads were unavailable in this cloud environment, so those checks are BLOCKED. The GitHub Actions workflow includes `npm ci`, formatting, lint, typecheck, coverage, build, Chromium installation, and E2E; no remote GitHub Actions run was observed from this workspace, so CI is source-verified rather than reported as remotely passed.

## Remaining limitations and decision

The project remains a desktop-first procedural prototype: no interiors, NPCs, audio, multiplayer, mobile support, or representative hardware FPS benchmark. Camera obstruction raycasting and detailed animation blending remain future quality work. M1 remains **BLOCKED** only for owner-controlled browser/hardware/remote-CI evidence. Milestone 2 is not approved to begin.
