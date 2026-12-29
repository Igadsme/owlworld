# 1. One deterministic simulation, shared by client and server

**Status:** accepted

The prototype moved the player with Rapier inside React Three Fiber. Multiplayer with prediction needs the browser and the server to compute identical movement, and to replay it many times per frame.

We wrote a small kinematic controller and collision world (`shared/core`) and run it on both sides at 30 steps a second. The campus is boxes, cylinders, and steps, so a full physics engine was solving problems the game does not have.

**Consequences.** Replaying inputs is cheap and exact, the same code is tested once, and 2 MB of WebAssembly left the download. We maintain our own collision code, and anything beyond walking and one ball would need more of it. R3F and Drei left with Rapier: the engine updates thousands of objects per frame outside React, and the wrapper added cost without helping.
