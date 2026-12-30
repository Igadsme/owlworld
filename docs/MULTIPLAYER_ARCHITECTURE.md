# Multiplayer architecture

## Joining

1. The browser logs in over HTTP and holds a session in an `HttpOnly` cookie. It never sees the token.
2. It opens `/ws?world=…&character=…`. Before upgrading, the server checks the `Origin` header, connections per address, the session, account restrictions, that the character belongs to the account, and that the world has room.
3. The server loads progress, puts the player where they last stood, and sends `welcome` with everyone present.

An account is on campus once. A second tab takes over and the first one is told why.

## Movement

Both sides run `stepCharacter` at 30 steps a second.

- **Client to server:** a binary frame with a sequence number and up to 12 inputs: direction, sprint, jump, view angle. About 11 bytes per frame.
- **Server:** queues inputs, allows a small burst for network jitter, and advances each player by at most the time that has really passed. Sending faster does not move anyone faster.
- **Server to client:** 15 snapshots a second in binary: the player's exact state, the last input processed, and everyone within 95 metres in the same zone, at most 60.
- **Prediction:** the client compares the acknowledged state with what it predicted. If they differ it takes the server's state and replays newer inputs, then hides the difference over a few frames.
- **Vehicles** go in the same snapshots, at most 26 of them. Whoever drives predicts with `stepDrive`; passengers follow the server ([VEHICLE_SYSTEM.md](VEHICLE_SYSTEM.md)).
- **Teleports** (doors, respawn, being placed) raise an `epoch`; inputs from an older epoch are ignored.
- **Other players** are drawn 125 ms in the past, between two known positions, so jitter does not show.

A client whose socket backs up skips snapshots. If it stays behind it is disconnected.

## Everything else

Doors, seats, chat, quests, shopping, and minigames are small JSON messages checked against a schema. The server checks that the player is near enough, that a seat is free, that a price is affordable, and that a minigame answer came at a possible time. Results come back as `progress`, `toast`, or `dialogue` messages.

Student life adds three of these messages. `join` signs up for a class or club from a fixed list, at most three courses at a time. `gather` starts or ends a gathering where the player stands: one each, ten seconds between them, gone after ten minutes or when the host walks off. `photo-call` tells people within 12 metres that a picture is coming, once in six seconds. Being somewhere counts only by the server's own clock and position, once a campus day. A gathering for a group, or by somebody blocked, is never sent to anyone else.

NPCs, weather, time, and events use no bandwidth. They are functions of the shared clock, and the client synchronises that clock with ping messages.

## Chat

| Channel | Reaches                                      | Stored                                                                           |
| ------- | -------------------------------------------- | -------------------------------------------------------------------------------- |
| Local   | Players within 28 metres in the same zone    | No. The last lines a player said stay in memory as evidence if they are reported |
| Group   | Members, wherever they are                   | Yes                                                                              |
| Private | One person, subject to their privacy setting | Yes                                                                              |

Blocking works both ways and at once: no chat, voice, requests, names, or bodies.

## Voice

Twice a second the server works out who should hear whom: voice on for both, a microphone on at least one side, same zone, within 26 metres (32 to disconnect, so nobody flickers at the edge), not blocked or muted, privacy allows it, and at most the 8 nearest. It tells each pair to connect and which one starts. Offers, answers, and candidates pass through the server and only between approved pairs.

Sound flows between browsers with WebRTC encryption, directly or through a relay. [VOICE_CHAT.md](VOICE_CHAT.md) has the rest: how links recover, the relay, the voice check, and what is tested.

## Losing the connection

The client retries after 0.5, 1, 2, 4, then every 8 seconds with some randomness, about 40 seconds in all. The world stays on screen meanwhile. On return the server restores position and progress, and voice resumes if it was on. During a deploy the server saves everyone, says it is restarting, and clients come back by themselves.

Progress is saved five seconds after it changes, when leaving, and at shutdown. A crash can lose up to five seconds.

## Solo play

`SoloTransport` runs the same `WorldSim` in the page and saves to the browser. It is what a static host without a server offers, and what players get when the server is down.

## Measured

See [Testing](TESTING.md#load). In short, 50 people walking in one world cost about 1 ms per tick and 6.7 KB/s per player.
