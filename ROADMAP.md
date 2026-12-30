# Roadmap

## Before a public launch

These need a person, a real machine, or an owner's decision. [Production readiness](docs/PRODUCTION_READINESS.md) tracks them.

- Play on real GPUs in Chrome, Firefox, Edge, and Safari with the [hardware checklist](docs/HARDWARE_ACCEPTANCE_CHECKLIST.md), and record frame rates
- Choose a host, domain, and mail provider, and run the deployment there
- Try voice between two home networks through the relay
- Write a privacy policy and community rules, and decide who moderates

## Closer to a big studio's look

Each of these needs an artist, a licence, or a purchase that the owner decides on. Code alone will not get there.

- Hand-made or scanned models for the landmark buildings, starting on the Marietta campus, from photographs the owner may use
- Faces and hair made by a character artist, and cloth that folds
- Motion captured movement in place of our own keyframes
- Recorded sound in place of synthesised sound

## Next

- Screen-space reflections, motion blur, and temporal smoothing. Left out of 3.0 until frame rate on real graphics cards is known
- WebGPU, once the renderer supports our own materials there without a second copy of every shader
- Pictures in KTX2, which would save graphics memory. The encoder is a native program that is not part of the build yet
- Kerbs with a real step, which the walking rules must learn first

- Several server processes: put `Bus` on Redis or PostgreSQL notifications and give each process a set of worlds
- Touch controls and a small-screen layout
- Translations. All interface text is in the components, so it would first need extracting

## Ideas

- Player-hosted events and club rooms
- Seasonal dressing for the campus
- Spectator mode for moderators
