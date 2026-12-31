# Private beta

How to let a small invited group play and tell you what is wrong. **No beta has run.** Nothing is deployed, nobody has been invited, and there is no feedback from testers yet.

## What the game does for it

| Need             | How it works                                                                                                                                                                                                                                                   |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Invitation codes | With `INVITE_ONLY=true` new accounts need a code, and guests are off. A code admits 1 to 100 people for 1 to 90 days. The server keeps only its hash, so it is shown once. Admins make and withdraw codes in the campus office, under Invitations              |
| Consent          | Sign-up lists what the test is, what is stored, and that the player is 18 or older. Nobody gets in without ticking it. The server records which text each person agreed to, and when. The text is in `shared/protocol/beta.ts`                                 |
| First steps      | A note leads each newcomer to Rowan on the plaza, who gives the orientation quest                                                                                                                                                                              |
| Feedback, faults | "Send feedback" is in the main menu and the pause menu. It can attach the place, graphics level, frame rate, window size, graphics card, and browser. The player sees exactly that list and can leave it out. Moderators read it in the office, under Feedback |
| Version          | At the foot of the menu, in every feedback entry, and at `/healthz`                                                                                                                                                                                            |
| Leaving          | Players download or delete everything about themselves under Account and privacy. Deleting also removes their feedback                                                                                                                                         |
| Moderation       | Block, mute, and report for players. Mute, suspend, ban, and kick for staff, all in the audit log                                                                                                                                                              |

The notes at sign-up are a plain description written by the developer, not legal advice. Have the responsible person approve them before anyone is invited. Change `version` there whenever the meaning changes.

## Running one

This needs decisions that only the owner can make: a machine, a domain, a mail provider, and who answers reports.

1. Follow [Deployment](DEPLOYMENT.md), with `INVITE_ONLY=true` in `deploy/.env`.
2. Make the first code on the server, sign up with it, and make yourself an admin:

   ```sh
   cd deploy
   docker compose exec game node server/dist/main.js invite "Owner"
   docker compose exec game node server/dist/main.js grant you@example.com admin
   ```

3. Make one code for each tester in the campus office, and send each their link. One code each means you can withdraw one without touching the others.
4. Keep the group at 50 or fewer at the same time until more has been tried with real people.

To try all this on your own computer first, stop the game if it runs, then:

```sh
npm run build
npm run server -- invite "Me"
INVITE_ONLY=true npm run server
```

## Before the first invitation

| Check                                                                                               | State                    |
| --------------------------------------------------------------------------------------------------- | ------------------------ |
| The owner has signed off the look, with the [pictures](VISUAL_ACCEPTANCE.md)                        | OPEN, needs the owner    |
| Frame rate on two ordinary laptops, with the [hardware checklist](HARDWARE_ACCEPTANCE_CHECKLIST.md) | UNVERIFIED, needs people |
| Voice between two homes, and one person on a phone hotspot                                          | UNVERIFIED, needs people |
| Host, domain, and mail chosen, and staging deployed there                                           | BLOCKED, needs the owner |
| One backup restored on that machine                                                                 | BLOCKED until deployed   |
| Someone reads reports every day of the test                                                         | OPEN, needs the owner    |
| The notes at sign-up approved                                                                       | OPEN, needs the owner    |
| Invitations, consent, and feedback work, and hostile use is refused                                 | PASS, `beta.test.ts`     |

## What to ask testers

Give people a task and watch, rather than asking whether they like it.

1. Sign up with the link and reach the campus. Where did you hesitate?
2. Find the library without help. Then find a room on its second floor.
3. Walk past a building you know. What is wrong with it?
4. Drive to the edge of the campus and take the shuttle to Marietta.
5. Meet somebody, talk by voice, and walk apart. Could you hear them fade?
6. Play for half an hour. Did it slow down?
7. What would bring you back tomorrow?

Decide beforehand what ends the test early: somebody harmed or harassed without an answer within a day, lost progress for more than one person, or voice reaching anyone it should not.
