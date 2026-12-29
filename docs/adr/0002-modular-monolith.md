# 2. One server process and PostgreSQL

**Status:** accepted

HTTP, WebSockets, and world simulation run in one Node.js process with PostgreSQL behind it. There is no Redis, queue, or separate realtime service.

The target is 50 players per world. Measured cost for that is about 6% of one CPU core, so splitting services would add operations work and failure modes without buying anything.

**Consequences.** Deployment is one container. Live state is in memory, so a restart drops connections for a few seconds; players are saved first and reconnect by themselves. Growing past one machine means moving `Bus` to a network transport and routing players to the process that holds their world.
