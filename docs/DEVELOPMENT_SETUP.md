# Development setup

## What you need

- Node.js 22.12 or newer. That is enough to play and to run unit tests.
- PostgreSQL 15 or newer installed locally for integration, browser, and load tests. They start their own throwaway copy from the installed programs and delete it afterwards. Set `PG_BIN` if they cannot find it, or `TEST_DATABASE_URL` to use a running server where you may create databases.
- Playwright browsers for browser tests: `npx playwright install chromium`
- Docker for `npm run verify:infra` only

On a Mac: `brew install node postgresql@17`. About 325 MB of `node_modules` is the largest thing on disk.

## Everyday commands

```sh
npm ci
npm run dev:server   # API and WebSockets on 127.0.0.1:8787, restarts on change
npm run dev          # web client on http://localhost:5173, forwards /api and /ws
npm run seed         # optional: four accounts; the password is printed. Stop dev:server first
```

With no `DATABASE_URL` the server uses PostgreSQL compiled to WebAssembly and keeps its data in `.data/`. Only one process can open it at a time. Delete the folder to start over.

Settings are documented in [.env.example](../.env.example); copy it to `.env` to change any. Mail is written to `.data/mail` until `SMTP_URL` is set.

Make yourself an administrator, with the development server stopped:

```sh
npm run server -- grant you@example.com admin
```

## Useful to know

- Two players on one computer need two browsers, or a normal and a private window, because one account can be on campus once.
- `CLOCK_OFFSET_MS` moves campus time. A campus day is 48 minutes, so one campus hour is 120000.
- `npm run build:e2e` makes the test build with `window.__owlworld` controls. It goes to `dist-e2e` and is never deployed.
- Props are described in `assets/props.ts`. After editing, run `npm run assets`.
- To look at the production build locally: `npm run build`, then `npm run server`, and open http://localhost:8787. `npm run verify:start` checks that this works.

## When something is wrong

| You see                              | Do this                                                                                  |
| ------------------------------------ | ---------------------------------------------------------------------------------------- |
| "No multiplayer server answered"     | Start `npm run dev:server`                                                               |
| "OwlWorld needs Node.js 22.12.0"     | Install the current version from nodejs.org, open a new terminal, and run `npm ci` again |
| "Unexpected origin"                  | Open the exact address in `PUBLIC_URL`; `localhost` and `127.0.0.1` are different        |
| "PostgreSQL was not found" in tests  | Install it, or set `PG_BIN` or `TEST_DATABASE_URL`                                       |
| Low frame rate                       | Check that the browser uses the graphics card; Settings says when it does not            |
| Voice says the microphone is blocked | Allow it in the browser. Outside `localhost`, browsers require HTTPS                     |
