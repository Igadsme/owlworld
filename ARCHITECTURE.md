# Architecture

OwlWorld is one TypeScript code base in three parts. The browser draws and predicts, the server decides, and both run the same simulation code.

```
browser                                   server (one Node.js process)            storage
┌──────────────────────────────┐  HTTPS   ┌────────────────────────────┐
│ React interface  ⇄ Zustand   │ ───────▶ │ Fastify: accounts, social, │ ───▶ PostgreSQL
│ GameClient: predict, smooth  │          │ moderation, static files   │
│ three.js stage   Web Audio   │   WSS    │ Gateway: sockets, limits   │
│ VoiceChat (WebRTC)           │ ◀──────▶ │ WorldInstance × worlds     │
└──────────────┬───────────────┘          └────────────────────────────┘
               │ audio goes directly between players, or through the TURN relay
               ▼
          other players
                    shared/  deterministic rules imported by both sides
```

## Where things live

| Folder              | Holds                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------- |
| `shared/core`       | Maths, movement and collision, appearance, settings                                         |
| `shared/world`      | Both campuses, generated interiors, furniture, and what can be used where                   |
| `data/geo`          | Licensed map data and hand-written corrections that `npm run geo` turns into campus files   |
| `shared/sim`        | `WorldSim`: players, doors, seats, vehicles, balls, classes, quests, minigames, snapshots                   |
| `shared/traffic`    | Lanes, stops, traffic, and driving                                                          |
| `shared/npc`, `nav` | NPC timetables, routes, dialogue, and the walking grid                                      |
| `shared/protocol`   | Message schemas, the binary format, and the HTTP types                                      |
| `server/src`        | HTTP routes, services, realtime gateway, database access, metrics                           |
| `server/migrations` | SQL migrations, applied in order at startup                                                 |
| `src/game`          | The client engine: `client` (prediction), `scene`, `world` (geometry), `character`, `audio` |
| `src/net`           | HTTP, the WebSocket and solo transports, voice                                              |
| `src/ui`            | Every screen, panel, and the HUD                                                            |
| `src/testing`       | Hooks compiled only into the end-to-end build                                               |
| `deploy`            | Compose files, proxy configuration, and operations scripts                                  |

## Rules the design follows

- **One simulation.** `WorldSim` runs on the server for shared worlds and inside the page for solo play. A quest cannot behave differently in the two.
- **The server owns outcomes.** Clients send intentions: key presses, "use that", "buy this". They never send a position, a score, or an amount.
- **High-frequency data stays out of React.** Positions live in the engine and are drawn from there. React renders when something a person reads has changed.
- **One source for each campus.** Scenery, collision, walking routes, and the map all read the same generated file, described in [GEOSPATIAL_PIPELINE.md](docs/GEOSPATIAL_PIPELINE.md).
- **Assets are rebuilt by script.** Buildings and rooms are built in code. Models and pictures come from pinned, licensed packages and are checked in small enough to download quickly.
- **Interfaces at the seams that will move.** `Transport` hides online and solo. `Bus` hides how HTTP services reach live connections, which is the part to replace to run several server processes.

## Client

`GameClient` applies input at 30 steps a second, keeps unacknowledged inputs, and replays them when a server snapshot disagrees. Other players are drawn 125 ms in the past between two snapshots. `Stage` owns the scene graph: one campus is built at a time, an interior is built floor by floor as it comes into view and released on exit. From inside, windows show a picture of the campus taken at that spot. `Viewport` owns the WebGL context, frame pacing, automatic resolution, and recovery when the browser drops the context.

Static geometry is merged per material with baked vertex shading, trees and props are instanced with distance levels, and characters are single skinned meshes shared between lookalikes.

Actions, not keys, drive the game: `shared/core/bindings.ts` maps keys to actions, and a controller feeds the same ones. `CameraRig` follows the player or looks through their eyes. `PhotoRig` flies free within a short distance and never moves the player. More is in [GRAPHICS_ARCHITECTURE.md](docs/GRAPHICS_ARCHITECTURE.md), [CHARACTER_PIPELINE.md](docs/CHARACTER_PIPELINE.md), and [VOICE_CHAT.md](docs/VOICE_CHAT.md).

## Zones

Everybody is in one zone: `kennesaw`, `marietta`, or a building such as `kennesaw/sturgis-library`. Movement, doors, chat, and voice reach only within a zone. Outdoors uses metres from the campus origin; inside, the front door is at the origin and storeys are 4 m apart. The shuttle and the lift are ordinary requests the server checks for reach. `findRoute` joins walking grids through doors, stairs, and lifts, so the map, the guide line, and the crowd agree about the way.

## Server

`createApp` wires Fastify, the services, and the `Gateway`. Services talk to PostgreSQL through Drizzle; race-prone rules such as the character limit, friendships, and group ownership are enforced in transactions or by constraints. The `Gateway` authenticates sockets, applies limits, routes chat and voice signaling, and saves changed players every five seconds, on leaving, and at shutdown.

More detail: [multiplayer](docs/MULTIPLAYER_ARCHITECTURE.md), [security](docs/SECURITY.md), and the decisions in [docs/adr](docs/adr).

## Data model

`users` own `sessions`, `email_tokens`, up to three `characters`, one `player_progress` row, `inventory_items`, and an `activity_log`. People are linked by `friendships`, `blocks`, `groups` with members and invites, `messages`, and `notifications`. Moderation uses `reports` and `audit_log`. Deleting a user removes everything they own through foreign keys. Session and email tokens are stored only as SHA-256 hashes.

## Limits by design

One process serves all worlds, so a restart interrupts everyone for a few seconds; clients reconnect by themselves. The measured cost of 150 players leaves a lot of room, and the path to more is one process per group of worlds with `Bus` on Redis or PostgreSQL notifications.
