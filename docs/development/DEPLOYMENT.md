# OwlWorld static preview deployment

OwlWorld is a static Vite application. It requires no backend, database, paid service, or runtime secret. Build tooling requires Node.js 22.12 or newer.

## Vercel preview

1. Import `Igadsme/owlworld` into Vercel, or connect the owner’s fork.
2. Use the repository’s `vercel.json` settings: framework `vite`, build command `npm run build`, output directory `dist`.
3. Keep the project private or enable Vercel access protection for preview deployments. Do not publish a public URL without owner authorization.
4. Deploy a preview from the security-remediation branch or pull request. Vercel should build with `npm ci`/the lockfile and serve `dist/index.html` with SPA fallback.
5. Open the generated HTTPS preview in Chrome and Safari on the owner’s Mac and complete [HARDWARE_ACCEPTANCE_CHECKLIST.md](../testing/HARDWARE_ACCEPTANCE_CHECKLIST.md).

## Equivalent static hosts

Any static host with SPA fallback works. Run:

```sh
npm ci
npm run build
```

Upload the contents of `dist/` and configure unknown routes to serve `index.html`. Do not upload `node_modules`, `coverage`, `test-results`, browser caches, or local screenshots. The build contains no application secrets and makes no backend request.

## Local preview

```sh
npm ci
npm run build
npm run preview -- --host 0.0.0.0
```

Use the printed URL from the local machine. A local or Vercel preview is not a substitute for hardware acceptance until the owner records browser, GPU, console, and FPS evidence.
