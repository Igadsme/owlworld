# Production readiness

**Decision for 4.0.0: CONDITIONAL GO.** The software is ready for a private staging site and a small invited group. [Private beta](PRIVATE_BETA.md) says how to run that and what has to be settled first. Open it to the public only after the conditions below are met.

The [engineering report](history/REPORT_4_0.md) explains what was built and measured.

## Gates

| Gate                                                  | State              | Evidence                                                                                                            |
| ----------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Unit and integration tests                            | PASS               | [Results](IMPLEMENTATION_PROGRESS.md#latest-checks)                                                                 |
| Coverage of 90/90/90/80                               | PASS               | [Results](IMPLEMENTATION_PROGRESS.md#latest-checks)                                                                 |
| All 25 browser scenarios in Chromium                  | PASS               | [Scenario table](TESTING.md#the-required-scenarios)                                                                 |
| The whole game in Firefox and WebKit                  | PASS               | The `e2e` jobs of every pull request, on Linux. WebKit there is close to Safari but is not Safari, and has no voice |
| 50 players in one world, and 100 and 200 as a trial   | PASS               | [Load results](TESTING.md#load)                                                                                     |
| Accessibility rules                                   | PASS               | `accessibility.spec.ts`. No person using a screen reader has tried it                                               |
| Known vulnerabilities in dependencies                 | PASS               | `npm audit` finds none                                                                                              |
| No test controls in the production build              | PASS               | `release.spec.ts`                                                                                                   |
| Deployment, HTTPS, backup, restore, rollback          | PASS, locally      | `npm run verify:infra` with a self-signed certificate                                                               |
| Look of both campuses, people, and rooms              | REVIEWED BY CLAUDE | [Pictures and marks](VISUAL_ACCEPTANCE.md). A person still has to sign them off                                     |
| Frame rate on real graphics cards                     | UNVERIFIED         | [Hardware checklist](HARDWARE_ACCEPTANCE_CHECKLIST.md)                                                              |
| Safari on a Mac                                       | UNVERIFIED         | [Hardware checklist](HARDWARE_ACCEPTANCE_CHECKLIST.md)                                                              |
| Voice across two real networks, and through the relay | UNVERIFIED         | [Hardware checklist](HARDWARE_ACCEPTANCE_CHECKLIST.md)                                                              |
| Public domain, certificate, and email                 | BLOCKED            | Needs a server, a domain, and a mail provider. [Deployment](DEPLOYMENT.md)                                          |
| Independent security test                             | NOT DONE           | [Security](SECURITY.md) describes the internal review                                                               |
| Invitations, consent, and feedback for a private test | PASS               | `beta.test.ts`. No beta has run, and nobody has been invited                                                        |

## Before opening to the public

1. Complete the hardware checklist on at least one Mac and one Windows laptop with integrated graphics.
2. Deploy staging on the real server and domain, send a real sign-up email, and restore one backup there.
3. Decide who answers player reports and how fast. The tools exist; they need people.
4. Have a lawyer or the responsible organisation approve a privacy notice and terms, including a minimum age. Voice and chat between strangers make this necessary.
5. Copy backups to a second place. The stack keeps them on the same server.
6. Point an alert at `/readyz` and the metrics listed in [Deployment](DEPLOYMENT.md).

## Accepted for 4.0

- A deploy interrupts play for a few seconds, because one process holds the worlds.
- Voice goes through the relay on a public server, so players do not see each other's internet address. On a home network it goes directly.
- A determined cheater can automate their own movement. They cannot move faster than the rules, act out of reach, or grant themselves anything.
