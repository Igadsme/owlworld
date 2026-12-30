# Voice chat

People who turned voice on hear each other within 22 metres, from the side they stand on, quieter with distance. Voice is opt-in, encrypted, and never recorded or stored.

## Why people could not hear each other in 1.0

Found by reading the 1.0 code. The right-hand column is covered by the tests listed below:

| Cause                                                                                          | What happens now                                                                                         |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Without a microphone, or after refusing it, voice did not start at all, so you heard nobody    | Listening needs no microphone. A microphone that fails leaves you listening, and says why                |
| `npm run server` answers only on the same computer, and browsers hide the microphone on `http` | `npm run server -- --lan` serves the local network over HTTPS                                            |
| After a quick reconnect the server took the new page for the old one, and no call was placed   | Leaving ends the pairing at once, and coming back starts a new call                                      |
| A failed connection was tried three times by one side, then given up without a word            | It is tried for as long as the two stand together, and the screen names the person it cannot reach       |
| Sound was created after a permission prompt, when browsers may no longer allow it              | It starts in the click. If a browser still holds it back, the game says so and the next click starts it  |
| Nothing showed whether voice worked                                                            | **Settings, Voice, Voice check** tests the microphone, speakers, and network, and lists every connection |

Two people behind strict networks (mobile carriers, many offices and universities) still need the relay described below. No code can replace it.

## How it works

1. The player clicks _Turn on_ or _Just listen_. The browser's sound starts in that click.
2. The client asks `GET /api/voice/ice` for STUN and TURN servers with credentials that last an hour, and whether only the relay may be used. If the answer does not come, voice does not start, because going on could reveal an address the server wants kept private.
3. It sends `voice {enabled, mic}`. Twice a second the server pairs people who are in the same zone within 26 metres (32 to part), where at least one has a microphone, nobody is blocked or muted, and both privacy settings allow it, up to the 8 nearest. Each side gets `voice-peers`, and one of the two makes the offer.
4. Offers, answers, and candidates travel as `rtc` messages, only between people the server paired.
5. Every connection carries sound both ways from the start. A microphone that comes, goes, or changes only swaps the track, so nothing is renegotiated.
6. Ten times a second the client sets how loud each voice is, where around you it comes from, and how much a wall dulls it, and checks the links. Voices echo with the room you stand in. See [AUDIO_ARCHITECTURE.md](AUDIO_ARCHITECTURE.md). A broken one first looks for new routes, then starts afresh, waiting up to a minute between tries.

Code: `src/net/voice.ts` (connections), `src/net/microphone.ts` (opening it, and what can go wrong), `src/net/voiceCheck.ts` (the tests a player can run), `src/ui/Voice.tsx` (everything on screen), `shared/social/proximity.ts` (distances), and `voice` in `server/src/realtime/Gateway.ts`.

## Trying it with two computers

On one computer:

```sh
npm run build
npm run server -- --lan
```

It prints an address such as `https://192.168.1.20:8787`. Open that address on both computers, choose _Advanced_, then _Proceed_ at the warning (the certificate is made on your computer), sign in as two different people, walk up to each other, and turn voice on. The certificate stays in `.data/lan`, which Git ignores.

Two windows on one computer work too, at `http://localhost:8787`. Use headphones: the browser removes sound it recognises as its own echo.

## The relay

A relay (TURN server) passes encrypted packets on when two networks refuse to talk directly. It cannot listen in.

| Setting            | Meaning                                                                                |
| ------------------ | -------------------------------------------------------------------------------------- |
| `STUN_URLS`        | Servers that tell a browser its outside address, such as `stun:voice.example.org:3478` |
| `TURN_URLS`        | Relays, such as `turn:voice.example.org:3478?transport=udp`                            |
| `TURN_SECRET`      | Shared with the relay. The game signs a username and password for each player with it  |
| `VOICE_RELAY_ONLY` | `true` sends all voice through the relay, so players never learn each other's address  |

`deploy/compose.yml` runs [coturn](https://github.com/coturn/coturn) next to the game with `VOICE_RELAY_ONLY=true`. That is the recommended setting for a public server, because strangers meet there. The server refuses to start with it on and no relay. Relayed sound costs an estimated 50 kbit/s in and out for each pair and direction.

To run a relay on another machine:

```sh
turnserver -n --listening-port=3478 --min-port=49160 --max-port=51999 \
  --external-ip=YOUR.PUBLIC.IP --realm=voice.example.org \
  --use-auth-secret --static-auth-secret="$TURN_SECRET" \
  --fingerprint --stale-nonce=600 --user-quota=48 --total-quota=2400 \
  --no-multicast-peers --no-cli --no-tls
```

Add the `--denied-peer-ip` lines from `deploy/compose.yml`, or the relay can be used to reach your private network. Open TCP and UDP 3478 and UDP 49160 to 51999. On a cloud machine whose public address is not on its own network card, write `--external-ip=PUBLIC/PRIVATE`; otherwise two relayed players cannot reach each other. Networks that allow only TCP 443 need a relay with TLS on that port and a second address, which is not set up here.

## Why no media server

An SFU (LiveKit, mediasoup) receives each voice once and sends it on, which saves upload when many people talk in one place. It was considered and left out for now:

- At most 8 neighbours are connected. That is an estimated 400 kbit/s up, which home connections carry.
- An SFU decrypts sound on our machine unless a second layer of encryption is added, and "nobody can listen in" would become a promise instead of a fact.
- It is another service to run, scale, and pay for.

It becomes the better choice when more than about ten people should hear each other at once, such as a lecture with a speaker and an audience.

## Tests

| What                                                                                                                                                                    | Where                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| One browser plays a 440 Hz tone as its microphone, another without a microphone measures 440 Hz from its speakers, louder in the right ear, then the left, then fainter | `tests/e2e/voice.spec.ts`, Chromium and Firefox          |
| Both directions work, and come back by themselves after either side loses the server                                                                                    | `tests/e2e/voice.spec.ts`                                |
| The same through a real coturn relay with every other route forbidden                                                                                                   | `npm run verify:voice`                                   |
| Every microphone failure, retries, starting over, credentials that expire                                                                                               | `tests/unit/client/voice.test.ts`, `voicePanel.test.tsx` |
| Pairing, listeners, blocks, moderator mutes, bad messages, coming straight back                                                                                         | `tests/integration/social.test.ts`                       |

**Not tested:** real microphones and headsets, Safari (Playwright's WebKit on Linux has no WebRTC), and two different home networks. The steps are in [HARDWARE_ACCEPTANCE_CHECKLIST.md](HARDWARE_ACCEPTANCE_CHECKLIST.md), and they are UNVERIFIED until somebody does them.
