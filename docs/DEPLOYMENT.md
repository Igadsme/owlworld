# Deployment

One machine with Docker runs everything: Caddy for HTTPS, the game, PostgreSQL, a voice relay, and daily backups. Two CPU cores, 2 GB of memory, and 20 GB of disk hold 150 players comfortably.

Nothing here has been deployed publicly. Doing so needs the owner's decision on a host, domain, and mail provider.

## First deployment

1. Point your domain's `A` record at the machine. Open TCP 80 and 443, UDP 443, TCP and UDP 3478, and UDP 49160 to 51999.
2. Get the code and settings:

   ```sh
   git clone https://github.com/Igadsme/owlworld.git && cd owlworld
   cp deploy/.env.example deploy/.env && chmod 600 deploy/.env
   ```

3. Fill in every blank in `deploy/.env`. The file says how to generate each secret.
4. Deploy: `deploy/scripts/deploy.sh`. Caddy obtains the certificate on the first visit.
5. Register in the game, then make yourself an administrator:

   ```sh
   cd deploy && docker compose exec game node server/dist/main.js grant you@example.com admin
   ```

## Try it first: staging

The same stack on your own machine, with a private certificate and a mail catcher. It listens only on `localhost`.

```sh
ENV_FILE=staging.env COMPOSE_FILES="compose.yml compose.staging.yml" STATE_FILE=.deployed-staging deploy/scripts/deploy.sh
```

Open https://localhost:8443 and accept the certificate. Mail arrives at http://localhost:8025. Remove it with
`docker compose -f deploy/compose.yml -f deploy/compose.staging.yml --env-file deploy/staging.env down -v`.

`npm run verify:infra` does all this automatically and checks the result.

## Updating and going back

`git pull && deploy/scripts/deploy.sh` builds, takes a backup, switches, and waits for the health check. If the new version does not become healthy, the script returns to the previous one and exits with an error. Players see "Reconnecting" for a few seconds.

`deploy/scripts/deploy.sh --rollback` returns to the previous version later on.

Migrations run at startup, in a transaction, under a lock. They only move forward, so each one must keep working with the previous release: add first, remove a release later. If a migration damaged data, restore the backup taken just before the switch.

## Backups

The backup container writes a verified dump a day and keeps 14 days.

```sh
deploy/scripts/backup.sh ~/owlworld-backups         # now, with a copy on the host
deploy/scripts/restore.sh                           # lists what there is
deploy/scripts/restore.sh latest --yes              # replaces the live database
```

Restoring saves the current state first, in a file ending in `-before-restore.dump` that `latest` skips, and runs in one transaction. **Copy backups to another machine**; the volume dies with the disk. Practise a restore before you need one.

## Watching it

| Address    | Answers                                                      | Public                             |
| ---------- | ------------------------------------------------------------ | ---------------------------------- |
| `/healthz` | The process is alive                                         | Yes                                |
| `/readyz`  | The database answers too                                     | Yes                                |
| `/metrics` | Prometheus text, with `Authorization: Bearer $METRICS_TOKEN` | No, only inside the Docker network |

Worth an alert: `/readyz` failing for a minute, `owlworld_tick_ms` above 15, `owlworld_event_loop_p99_ms` above 100, memory above 1 GB, `owlworld_messages_rejected_total` climbing quickly, and no new backup for 26 hours. The campus office in the game shows the same numbers, live sessions, and recent errors.

Logs are JSON: `docker compose logs -f game`. Docker rotates them.

## Settings

`deploy/.env.example` covers a normal installation. The server also reads:

| Variable                     | Default | Meaning                                                                           |
| ---------------------------- | ------- | --------------------------------------------------------------------------------- |
| `ALLOWED_ORIGINS`            |         | Extra origins that may use the API, separated by commas                           |
| `TRUST_PROXY`                | 0       | Proxies in front. Must be exact, or players can fake addresses                    |
| `REQUIRE_EMAIL_VERIFICATION` | true    | In production                                                                     |
| `ALLOW_GUESTS`               | true    | Visitor passes                                                                    |
| `INVITE_ONLY`                | false   | New accounts need a code, and guests are off. See [Private beta](PRIVATE_BETA.md) |
| `SESSION_DAYS`               | 14      | Days without a visit before signing in again                                      |
| `MAX_CONNECTIONS_PER_IP`     | 12      | Raise it for a school or office behind one address                                |
| `DATABASE_POOL`              | 10      | Connections to PostgreSQL                                                         |
| `LOG_LEVEL`                  | info    |                                                                                   |

## Using something other than Caddy

Forward everything to port 8787, pass `Upgrade` and `Connection` for `/ws`, replace rather than append `X-Forwarded-For`, allow idle connections for at least 60 seconds, and set `TRUST_PROXY=1`. For nginx:

```nginx
location / {
  proxy_pass http://127.0.0.1:8787;
  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection $connection_upgrade;   # map $http_upgrade: default upgrade, '' close
  proxy_set_header X-Forwarded-For $remote_addr;
  proxy_read_timeout 75s;
}
```

Browsers allow microphones only over HTTPS, so voice needs it.

## Voice relay

`coturn` passes voice on for players whose networks refuse direct connections. It uses `TURN_SECRET` to check credentials that the game server signs for a limited time. `PUBLIC_IP` must be the machine's public address. `VOICE_RELAY_ONLY=true`, the default here, sends all voice through it, so players never learn each other's internet address. See [VOICE_CHAT.md](VOICE_CHAT.md#the-relay).

## Solo-only preview

The client also works as a static site: `npm run build` and serve `dist/`. `vercel.json` is ready for that. Without a server the game offers solo play only.
