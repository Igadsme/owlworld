# OwlWorld v0.1.0 M1 release readiness

Verification date: 2026-12-23. This report covers M1.3 security remediation, CI preparation, and static-preview preparation. No release tag, public deployment, or publication was performed.

## Decision summary

Overall status: **BLOCKED**. Application implementation, automated tests, and dependency security acceptance now pass. Hardware acceptance, Safari, Firefox/WebKit execution in this cloud instance, and remote GitHub Actions results remain unverified because of environment/owner-action limits. Milestone 2 should not begin until those gates are completed or explicitly waived.

## A. Implementation acceptance — PASS

- Existing M1.2 gameplay and the 25-point acceptance matrix are preserved.
- No Milestone 2 systems were added.
- The independent WebGL diagnostic remains in `tests/e2e/webgl-diagnostic.spec.ts`.
- Vercel/static-host configuration is in `vercel.json` and [DEPLOYMENT.md](../development/DEPLOYMENT.md).
- No backend, paid service, hardcoded secret, or large local asset was introduced.

## B. Automated test acceptance — PASS

| Command                 | Result                                                                                                   |
| ----------------------- | -------------------------------------------------------------------------------------------------------- |
| `npm ci`                | PASS with workspace-local npm cache; plain managed-image cache path required the explicit cache override |
| `npm run format:check`  | PASS                                                                                                     |
| `npm run lint`          | PASS                                                                                                     |
| `npm run typecheck`     | PASS                                                                                                     |
| `npm run test`          | PASS — 22 tests in 5 files                                                                               |
| `npm run test:coverage` | PASS — 91.89% statements, 95.91% lines, 97.22% functions, 72.83% branches                                |
| `npm run build`         | PASS                                                                                                     |
| `npm run test:e2e`      | PASS — 8 Chromium tests: 7 gameplay scenarios plus WebGL diagnostic                                      |
| `npm run check`         | PASS                                                                                                     |
| production preview      | PASS — Vite served the built application and Chromium initialized real WebGL gameplay                    |

The coverage thresholds remain 80% statements, 80% lines, 80% functions, and 70% branches. The Vitest 5 upgrade required one additional meaningful input-control regression test; no exclusions or thresholds were weakened.

## C. Security acceptance — PASS

Controlled remediation upgraded:

| Dependency            | Before | After  | Reason                                                            |
| --------------------- | ------ | ------ | ----------------------------------------------------------------- |
| `vitest`              | 2.1.9  | 5.1.2  | Removes vulnerable Vitest, Vite, tinypool, and mock-server chains |
| `@vitest/coverage-v8` | 2.1.9  | 5.1.2  | Matching coverage provider required by Vitest 5                   |
| `@vitest/ui`          | 2.1.9  | 5.1.2  | Matching UI package required by Vitest 5                          |
| `jsdom`               | 25.0.1 | 31.3.0 | Removes vulnerable parse5 chain                                   |

`npm audit --audit-level=high` exits 0 with **0 vulnerabilities**. `npm audit --omit=dev --audit-level=high` also exits 0 with **0 production vulnerabilities**. The remediation was applied with explicit package versions, not `npm audit fix --force`.

The previous findings were development-only: Vitest/mockers/UI, nested Vite/esbuild, glob/minimatch/test-exclude, tinypool, and jsdom/parse5. They were not shipped in the production bundle. The resolved lockfile now deduplicates Vitest’s Vite/jsdom dependencies and contains no unresolved high or critical audit findings.

## D. Browser compatibility — BLOCKED

- Chromium: PASS — 8 local E2E tests with the installed `/usr/bin/chromium`.
- Firefox: BLOCKED locally. `npx playwright install firefox` returned HTTP 403 `Domain forbidden` from the permitted Playwright download endpoints; no executable is installed.
- WebKit: BLOCKED locally. `npx playwright install webkit` returned the same HTTP 403; no executable is installed.
- Safari: UNVERIFIED in Linux cloud; owner Mac testing is required.
- CI is configured with independent Firefox and WebKit matrix jobs using a deterministic initialization/pause compatibility smoke; Chromium continues to run the complete gameplay suite.

## E. Hardware acceptance — BLOCKED

The default Chromium launch and explicit SwiftShader launch both returned WebGL2 with the same renderer:

`ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) ...), SwiftShader driver)`

Both paths compiled the diagnostic shader, completed an attached framebuffer, returned `[64,128,191,255]`, and reported no context loss. This environment exposes SwiftShader for both paths; it does not provide evidence of hardware acceleration. Use [HARDWARE_ACCEPTANCE_CHECKLIST.md](HARDWARE_ACCEPTANCE_CHECKLIST.md) on the owner’s Mac for Chrome/Safari renderer, console, FPS, movement, collision, and stability evidence.

## F. Remote CI acceptance — BLOCKED

`.github/workflows/ci.yml` now runs clean install, formatting, lint, typecheck, unit tests, coverage, build, full dependency audit, and independent Chromium/Firefox/WebKit E2E jobs. Each E2E job installs its own browser and uploads `playwright-report` and `test-results` on success or failure. No `continue-on-error` is used.

Pull request [#2](https://github.com/Igadsme/owlworld/pull/2) was created against `work`. Actual run `51232821276` produced:

- `verify`: PASS — clean install, formatting, lint, typecheck, 22 tests, coverage, build, and full audit.
- `e2e (chromium)`: PASS — full Chromium gameplay suite.
- `e2e (webkit)`: FAIL — compatibility smoke failed; GitHub’s log-download endpoint returned HTTP 403 when failure logs were requested, so the underlying browser error is not claimed.
- `e2e (firefox)`: CANCELED after not completing within the observed run window.

The run was canceled to avoid leaving a hanging owner-controlled job. The PR is open and unmerged. The remote workflow is therefore not a release pass; owner follow-up is required for WebKit failure diagnosis and Firefox completion.

## G. Preview/deployment acceptance — BLOCKED

The static deployment configuration is ready and documented. No Vercel or equivalent deployment was created because publishing requires owner authorization. Follow [DEPLOYMENT.md](../development/DEPLOYMENT.md), keep the preview private/access-controlled, and complete the Mac checklist against the resulting HTTPS URL.

## Bundle measurements

- Initial JS: 234.26 kB / 73.15 kB gzip
- Lazy gameplay chunk: 3,152.49 kB / 1,080.25 kB gzip
- CSS: 5.03 kB / 1.83 kB gzip

## Final recommendation

Do not tag or publish v0.1.0 yet. Security remediation is complete and local application acceptance passes. The remaining owner actions are WebKit failure diagnosis, a completed Firefox CI run, Safari/Mac hardware/FPS/console acceptance, and authorized private preview deployment. M2 should not begin until those actions are completed or formally waived.
