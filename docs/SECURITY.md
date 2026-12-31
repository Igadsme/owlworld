# Security

Report a vulnerability privately to the repository owner through GitHub's security advisories, not in a public issue.

## What is protected

Accounts and email addresses, private and group messages, voice, progress, moderation powers, and the server's availability.

## Threat model

| Threat                            | Defence                                                                                                                                                                        | Checked by                                                 |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| Stolen database                   | Passwords use scrypt (64 MB, 2 passes) with a salt each; session and email tokens are stored only as SHA-256 hashes                                                            | `auth.test.ts`                                             |
| Password guessing                 | 8 failures per account in 15 minutes, 12 sign-in requests per address a minute, common and personal passwords refused, hashing capped at 4 at once so a flood queues           | `auth.test.ts`, `security.test.ts`                         |
| Finding out who has an account    | Same answer and similar timing for unknown emails; sign-up and reset always look successful when email confirmation is on                                                      | `auth.test.ts`                                             |
| Session theft                     | `HttpOnly`, `Secure`, `SameSite=Lax`, `__Host-` cookie; password changes and resets end other sessions; sessions last 14 days of inactivity and 90 days at most                | `auth.test.ts`, `verify:infra`                             |
| Forged requests from other sites  | `Origin` must match on every change and on the WebSocket                                                                                                                       | `auth.test.ts`, `world.test.ts`, `verify:infra`            |
| Script injection                  | React escapes text, no raw HTML, control characters stripped, and a content security policy without inline or evaluated scripts                                                | `security.test.ts`, `release.spec.ts`                      |
| SQL injection                     | Parameterised queries only                                                                                                                                                     | `auth.test.ts`, `admin.test.ts`                            |
| Acting on someone else's data     | Every query is scoped to the session's account; ids from the client are never trusted as identity                                                                              | `auth.test.ts`, `social.test.ts`                           |
| Gaining staff powers              | The role is read from the database on each request and changes reach live connections at once; staff cannot act on equal or higher roles; every action is in the audit log     | `admin.test.ts`                                            |
| Cheating                          | The server simulates movement and scores; messages carry intentions; reach, price, seat, and timing are checked                                                                | `world.test.ts`, `worldSim.test.ts`, `multiplayer.spec.ts` |
| Hostile socket traffic            | 16 KB messages, schemas on every message, token buckets, 25 violations and you are out, 12 connections per address, slow readers dropped                                       | `world.test.ts`, `security.test.ts`                        |
| Harassment                        | Block, mute, report with the reported person's recent public lines, privacy settings, moderator mute, suspend, ban, kick, chat rate limits and repeat detection, a word filter | `social.test.ts`, `admin.test.ts`                          |
| Dishonest play with balls         | The message says only "take or throw". The server checks reach and timing, aims, and decides what went in                                                                      | `looseBalls.test.ts`                                       |
| Farming rewards by standing about | Classes, events, and gatherings pay once a campus day, by the server's clock and position; the day is saved with the character, so leaving and returning gains nothing         | `studentLife.test.ts`                                      |
| A hostile line service            | Off by default; HTTPS in production, no redirects, 1.2 seconds, 8 at a time, 240 characters, no links or markup, word filter, and no say over choices or rewards               | `lines.test.ts`                                            |
| Eavesdropping on voice            | Server approves each pair; WebRTC encrypts end to end; the relay cannot decrypt; nothing is recorded                                                                           | `social.test.ts`, `voice.spec.ts`                          |
| Relay abuse                       | Expiring signed credentials, private address ranges refused, quotas                                                                                                            | `social.test.ts`, `verify:infra`                           |
| Secrets in logs                   | Cookies and authorisation headers redacted; query strings, which can hold one-time tokens, are not logged by the server or the proxy                                           | Reviewed in `app.ts` and `deploy/Caddyfile`                |
| Strangers in a private test       | Codes of 12 characters, stored as hashes, used up in one statement; one answer for wrong, used, expired, and withdrawn codes; only admins make them                            | `beta.test.ts`                                             |
| Abuse of the feedback form        | Signed-in players only, 10 an hour, 2,000 characters, a fixed list of details; shown as plain text, to staff only                                                              | `beta.test.ts`                                             |
| Unsafe configuration              | Production refuses to start without a database, HTTPS address, mail, and strong relay secret, or with relaxed limits                                                           | `admin.test.ts`                                            |
| Test controls in production       | Compiled out; server test routes exist only in the test runner                                                                                                                 | `release.spec.ts`                                          |
| Vulnerable dependencies           | Lockfile, `npm audit` in CI, and a runtime image that holds Node, one bundle, and no package manager                                                                           | CI, `verify:infra`                                         |

## Review for 1.0.0

The whole server, protocol, voice, and deployment were reviewed against the table above and the OWASP Top 10. Found and fixed on the way:

- After a reconnect the interface said voice was off while the microphone was still open. Voice now resumes visibly, and any unasked-for end of a visit releases the microphone.
- The bundled server could not start without development packages installed.
- A server restart left players on an error screen instead of reconnecting.

This was a review by the author of the code, not an independent penetration test.

## Review for 3.0

Every change to the server, the protocol, and the simulation since 2.0 was read against the table above: vehicles, gestures for two, classes, clubs, calendars, remembered people, balls, and the optional line service. Each new message has a schema, a limit, a reach check, and a test that abuses it. Nothing was found that needed a fix.

- A vehicle, a ball, and a seat are taken on the server, so two players cannot both have one.
- The page counts nothing itself: distance driven, classes attended, and baskets come from the simulation.
- The phone's camera and calendar notes never leave the browser.

This too was a review by the author of the code. An independent test is still to do.

## Review for 4.0

Every change to the server, the shared rules, and the protocol since 3.0 was read against the table above. The new surface is small: invitations, consent, feedback, and two settings for the interface.

- Game messages did not change. Waving crowds, honking reactions, drivers, and recorded sounds exist only in the page, so there is nothing there to cheat with.
- Saved outfits stay in the browser. What a player wears is still checked by the server, item by item.
- Without a code, sign-up answers before it looks at names or emails, so a private server tells strangers nothing about who is on it.
- A failed sign-up gives the code back, and six people rushing for the last use get one account between them. Both are tested.
- `npm audit` finds no known vulnerabilities.

This too was a review by the author of the code. An independent test is still to do.

## Known and accepted

- **Somebody holding a valid code can test whether an email is registered**, by seeing whether the code was used up. The code names the person it was made for, and can be withdrawn.
- **Voice can reveal IP addresses** to the people you talk to, as any direct connection does. The deployment avoids that by sending all voice through the relay (`VOICE_RELAY_ONLY=true`). Without it, players are told before turning voice on.
- **Eight wrong passwords lock sign-in for that email for 15 minutes**, so somebody can annoy a person whose email they know. Existing sessions keep working and a password reset is unaffected.
- **With email confirmation off**, sign-up tells whether an email is registered. Production keeps it on by default.
- **Rate limits are kept in memory** and reset on restart.
- **The word filter is simple.** Blocking, reporting, and moderators are the real tools.
- **Styles allow inline attributes**, which the interface uses for positions and progress bars. Scripts do not.
- **No two-factor sign-in**, including for administrators. Give the role to few people, with unique passwords.

## Privacy

Stored: username, email, password hash, characters, progress, friends, groups, private and group messages, reports, feedback with the details the player chose to attach, which notes they agreed to, sign-in times. Not stored: voice, local chat, precise movement, IP addresses in the database. Players can download everything about them and delete their account themselves; deletion is immediate, and backups expire after `BACKUP_KEEP_DAYS`. Unused guest accounts are removed after a week.

Pictures taken in the game and notes in the calendar stay in the player's browser. The server never receives them.

There are no analytics, advertising, or third-party requests. An operator can turn on a service that rewords small talk ([NPC_SIMULATION.md](NPC_SIMULATION.md)); it never hears anything about a player.
