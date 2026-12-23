# Cloud workflow

Use the existing `/workspace/owlworld` checkout in Codex Cloud. Run `npm ci`, then `npm run dev -- --host 0.0.0.0` for development or `npm run build && npm run preview -- --host 0.0.0.0` for production verification. Do not install Unity or Unreal, commit generated builds, or store credentials. Future environments should preserve the checkout and rerun `npm ci` from its root.
