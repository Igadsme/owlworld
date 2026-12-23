# OwlWorld hardware acceptance checklist

This checklist is for a human tester using the deployed or preview application. It does not require Unity, Unreal, or another game engine. Record the browser version, operating system, GPU, display size, graphics setting, and date for each run.

| Check                     | Manual procedure                                                                                                                   | Expected result                                                                             | Status     |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------- |
| Chrome/Chromium rendering | Open the application in current Chrome/Chromium. Open DevTools Console and WebGL diagnostics if available.                         | Menu appears; entering campus shows the 3D campus and character; no WebGL or shader errors. | UNVERIFIED |
| Safari rendering          | Open the same URL in current Safari on macOS.                                                                                      | Menu and gameplay initialize; no blank/black canvas or WebGL errors.                        | UNVERIFIED |
| Character movement        | Click Enter Campus, click the canvas, hold W, A, and D individually.                                                               | Character moves forward and laterally; releasing keys stops movement.                       | UNVERIFIED |
| Jumping and landing       | Press Space once while grounded; observe ascent and landing. Press Space again while airborne.                                     | Player rises, lands at the spawn height, and cannot double jump.                            | UNVERIFIED |
| Collisions                | Walk and sprint into a building from several directions, including while jumping.                                                  | Player cannot pass through the building and does not become stuck.                          | UNVERIFIED |
| Camera controls           | Drag with the mouse while the canvas is focused; test up/down and around a building.                                               | Camera orbits smoothly, pitch remains usable, and the player stays visible.                 | UNVERIFIED |
| Graphics settings         | Change Low, Medium, and High in Settings, close/reopen Settings, then reload.                                                      | Rendering quality visibly changes where supported and the selected setting persists.        | UNVERIFIED |
| Extended stability        | Play, pause/resume, restart, return to menu, and re-enter for at least 20 minutes. Monitor DevTools memory/listeners if available. | No progressive slowdown, duplicate characters, stuck input, or page errors.                 | UNVERIFIED |
| FPS measurement           | In Chrome DevTools Performance, record 30–60 seconds during movement and a courtyard turn. Repeat at Low and High.                 | Record average and 1% low FPS with GPU/OS details; no target is claimed until measured.     | UNVERIFIED |
| Browser console           | Keep Console open through startup, gameplay, pause, restart, and reload.                                                           | No unexpected errors, context-loss errors, shader compile errors, or repeated warnings.     | UNVERIFIED |

## Owner Mac procedure

1. Run `npm ci`, `npm run build`, and `npm run preview -- --host 0.0.0.0` on the owner’s Mac, or open the deployed preview URL.
2. Record the Mac model, macOS version, Chrome version, Safari version, GPU, and display resolution.
3. Complete every row above in Chrome and Safari; leave any row that was not run as `UNVERIFIED`.
4. In Chrome, use DevTools → Console and Performance. In Safari, enable Develop → Show JavaScript Console and use the Rendering/WebGL diagnostics available for that release.
5. Attach screenshots of the menu, spawn, courtyard, pause menu, settings at Low/High, and the FPS recordings.
6. Report context renderer/vendor, context-loss state, console errors, average FPS, and 1% low FPS. A hardware result must not be inferred from SwiftShader or from a non-Mac cloud run.

Expected release evidence is a completed table with PASS/FAIL per row, not an assumption that a desktop browser behaves like the cloud test browser.
