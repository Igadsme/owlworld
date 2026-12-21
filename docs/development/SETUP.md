# Development setup

Requirements: Node.js 20+ and npm 10+. From the repository root:

```sh
npm ci
npm run dev
```

Production verification uses `npm run build` followed by `npm run preview`. Run `npm run check` for local quality checks. Browser smoke tests are `npm run test:e2e`; a fresh machine may need `npx playwright install --with-deps chromium`.
