# OwlWorld v0.1.0 M1 release readiness

Verification date: 2026-12-23. This report covers the existing M1.1 implementation plus the M1.2 verification work. No release tag or publication was performed.

## Decision summary

Overall status: **BLOCKED**. Implementation and automated application checks pass. Hardware acceptance, Firefox/WebKit compatibility, and remote GitHub Actions results remain unverified because of demonstrated environment restrictions. Milestone 2 should **not** begin until those release gates are resolved or explicitly waived by the owner.

## A. Implementation acceptance — PASS

- Existing M1 functionality is preserved: menu/lifecycle, procedural campus, player movement, sprint, jump/landing, collisions, camera, pause/resume, restart, persisted settings, WebGL fallback, and lazy gameplay loading remain implemented.
- No Milestone 2 systems were added.
- The minimal WebGL diagnostic is in `tests/e2e/webgl-diagnostic.spec.ts` and tests both an independent canvas and the OwlWorld canvas.
- The production preview served the built application at `http://127.0.0.1:4173/` during verification and the browser suite loaded the real scene.

## B. Automated test acceptance — PASS

Final local commands and results:

| Command                 | Result                                                                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci`                | PASS with `npm_config_cache=/tmp/owlworld-npm-cache`; plain invocation first failed because the managed image’s `/home/agent/.npm` path was unavailable |
| `npm run format:check`  | PASS                                                                                                                                                    |
| `npm run lint`          | PASS                                                                                                                                                    |
| `npm run typecheck`     | PASS                                                                                                                                                    |
| `npm run test`          | PASS — 21 tests in 5 files                                                                                                                              |
| `npm run test:coverage` | PASS — 96.00% statements, 96.00% lines, 96.77% functions, 74.22% branches                                                                               |
| `npm run build`         | PASS                                                                                                                                                    |
| `npm run test:e2e`      | PASS — 8 tests: 7 gameplay scenarios plus the independent WebGL diagnostic                                                                              |
| `npm run check`         | PASS after the diagnostic correction                                                                                                                    |
| production preview      | PASS — Vite preview served the built app and Playwright initialized real WebGL gameplay                                                                 |

The first version of the diagnostic had an unattached framebuffer and failed as designed. After attaching a 1×1 texture, the corrected diagnostic and the complete 8-test E2E suite passed.

## C. Security acceptance — BLOCKED

`npm audit --audit-level=high` currently exits 1. The current clean install reports 13 vulnerable package nodes, representing 20 advisory records; the earlier M1.1 report’s “11” was an older npm aggregation. `npm audit --omit=dev --audit-level=high` exits 0 with no production findings.

| Affected package/node                | Advisory identifier(s)                                                                                                                                                                      | Severity                  | Dependency/exposure                               | Practical project impact                                                           | Patched version / mitigation                                                                                         |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `@vitest/mocker` via `vitest@2.1.9`  | GHSA-82fw-gwwq-j7x9; GHSA-qxg6-89mg-rqv8                                                                                                                                                    | Moderate                  | Transitive, development only                      | Test mock server/path handling; not shipped in production bundle                   | Fixed only by newer Vitest line; do not expose Vitest UI/server; upgrade in a compatibility-tested dependency change |
| `@vitest/coverage-v8@2.1.9`          | Via `test-exclude`, `vitest`                                                                                                                                                                | Critical aggregate        | Direct, development only                          | Coverage tooling only                                                              | Audit proposes `5.1.2`, a SemVer-major upgrade; no compatible fix applied                                            |
| `@vitest/ui@2.1.9`                   | Via `vitest` / GHSA-5xrq-8626-4rwp                                                                                                                                                          | Critical aggregate        | Direct, development only                          | UI server is not run in CI or production                                           | Do not run UI server on an untrusted network; upgrade Vitest major only after compatibility work                     |
| `esbuild@0.21.5` nested under Vitest | GHSA-67mh-4wv8-2f99                                                                                                                                                                         | Moderate                  | Transitive, development only                      | Affects development server request isolation                                       | Superseded direct Vite esbuild is 0.25.12; nested copy requires Vitest upgrade                                       |
| `glob@10.5.0`                        | GHSA-3g3m-2fjr-6pw4                                                                                                                                                                         | Moderate                  | Transitive through test tooling, development only | Test file traversal only                                                           | Requires dependency-chain update; no safe override applied                                                           |
| `minimatch` nested copies            | GHSA-g3hv-75wg-m249; GHSA-c859-jr93-m5j4                                                                                                                                                    | Moderate                  | Transitive, development only                      | Test/lint glob matching only                                                       | Requires compatible upstream updates; no safe override applied                                                       |
| `jsdom@25.0.1` / `parse5@7.3.0`      | GHSA-wp8c-jm64-5g84                                                                                                                                                                         | High                      | Direct `jsdom` dev dependency, development only   | DOM test parser; no runtime/browser exposure                                       | Audit’s compatible fix is not available in the current chain; forced result proposes `jsdom@31.3.0` major            |
| `tinypool@1.1.1`                     | GHSA-5gmw-xhrv-c9v3; GHSA-85c8-ppgw-ccpr                                                                                                                                                    | Critical                  | Transitive through Vitest, development only       | Test worker options; no production execution                                       | Requires Vitest upgrade; no safe override applied                                                                    |
| `vite@5.4.21` nested under Vitest    | GHSA-4w7w-66w2-5vf9; GHSA-v6wh-96g9-6wx3; GHSA-698v-4r3x-3vcv; GHSA-r825-w8mm-5pxw; GHSA-587h-7wmj-h5pm; GHSA-9jrq-w75r-8gcw; GHSA-rq7h-c2jc-7f22; GHSA-fx2h-pf6j-xcff; GHSA-p4f5-76q4-ffq7 | Moderate through Critical | Transitive, development only                      | Affects a nested Vitest dev server; not the production build’s direct `vite@6.4.6` | Direct Vite is patched at 6.4.6; nested copy requires Vitest upgrade                                                 |
| `vite` / `vitest` UI aggregate       | GHSA-5xrq-8626-4rwp; GHSA-82fw-gwwq-j7x9                                                                                                                                                    | Critical aggregate        | Development only                                  | No UI server is used by release commands                                           | Keep UI server off untrusted networks; major upgrade required                                                        |

`npm audit fix --dry-run` proposed no changes. `npm audit fix --force --dry-run` proposed SemVer-major upgrades to Vitest/coverage/UI 5.1.2 and jsdom 31.3.0. No forced upgrade was applied. This is a documented security blocker, not a hidden finding.

## D. Browser compatibility — BLOCKED

- Chromium: PASS for the existing gameplay suite and the minimal WebGL diagnostic using the installed `/usr/bin/chromium`.
- Firefox: BLOCKED. `npx playwright install firefox` attempted the official download and received HTTP 403 `Domain forbidden` from the allowed Playwright CDN endpoints. No Firefox executable is installed.
- WebKit: BLOCKED. `npx playwright install webkit` received the same HTTP 403 `Domain forbidden` response. No WebKit executable is installed.
- Safari: UNVERIFIED in this Linux cloud environment; use the owner Mac checklist.

## E. Hardware acceptance — BLOCKED

The focused diagnostic ran two Chromium launches:

| Launch                    | WebGL  | Renderer                                                                              | Shader | Framebuffer/pixel            | Context loss |
| ------------------------- | ------ | ------------------------------------------------------------------------------------- | ------ | ---------------------------- | ------------ |
| default Chromium flags    | WebGL2 | `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) ...), SwiftShader driver)` | PASS   | complete; `[64,128,191,255]` | false        |
| `--use-angle=swiftshader` | WebGL2 | same SwiftShader renderer                                                             | PASS   | complete; `[64,128,191,255]` | false        |

Because both paths select SwiftShader, there is no hardware-rendered comparison in this environment. The independent canvas and OwlWorld canvas both pass context, shader, framebuffer, pixel, and context-loss checks. This rules out an application-specific shader/context initialization failure in the available renderer, but it does not prove hardware acceleration. The prior shared desktop black-canvas observation remains an environment/compositor limitation.

Use [HARDWARE_ACCEPTANCE_CHECKLIST.md](HARDWARE_ACCEPTANCE_CHECKLIST.md) on the owner’s Mac for Chrome and Safari, including FPS and console evidence.

## F. Remote CI acceptance — BLOCKED

The workflow at `.github/workflows/ci.yml` runs checkout, Node setup, `npm ci`, formatting, lint, typecheck, unit tests, coverage, build, Chromium installation, and E2E. It fails on command errors because no steps use `continue-on-error`.

No remote GitHub Actions run or pull request was created in this task. The result is source-verified, not remote-CI-verified. A PR requires owner authorization and a pushed branch.

## Bundle measurements

The final build reports:

- Initial JS: 234.26 kB / 73.15 kB gzip
- Gameplay chunk: 3,152.49 kB / 1,080.25 kB gzip
- CSS: 5.03 kB / 1.83 kB gzip

Gameplay remains lazy-loaded; Vite still warns that the gameplay chunk is larger than 500 kB.

## Release recommendation

Do not tag or publish v0.1.0 yet. The implementation is suitable for internal review, but release readiness is **BLOCKED** by unresolved development-tool vulnerabilities, unavailable Firefox/WebKit, and unperformed Mac hardware acceptance. M2 development should not begin until the owner either completes/waives those gates and records the results, or formally changes the release policy.
