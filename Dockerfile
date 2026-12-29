# syntax=docker/dockerfile:1
# One image runs the whole game: API, WebSockets, and the built web client.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
# Browsers are only needed by tests.
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
# Networks that inspect HTTPS can pass their certificate: --secret id=ca,src=/path/to/ca.pem
RUN --mount=type=secret,id=ca,target=/run/ca.pem \
    if [ -f /run/ca.pem ]; then export NODE_EXTRA_CA_CERTS=/run/ca.pem; fi; \
    npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 STATIC_DIR=/app/dist
WORKDIR /app
# The runtime needs Node alone; package managers would only add things to patch.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn*
COPY --from=build /app/server/dist/main.js /app/server/dist/main.js.map /app/server/dist/main.js.LEGAL.txt server/dist/
COPY --from=build /app/server/migrations server/migrations/
COPY --from=build /app/dist dist/
USER node
EXPOSE 8787
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=10s --timeout=4s --start-period=20s --retries=3 CMD ["node", "server/dist/main.js", "healthcheck"]
ENTRYPOINT ["node", "--enable-source-maps", "server/dist/main.js"]
CMD ["serve"]
