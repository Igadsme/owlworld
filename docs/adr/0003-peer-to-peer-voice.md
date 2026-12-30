# 3. Voice goes directly between players

**Status:** accepted

People hear at most eight neighbours at a time. A mesh of WebRTC connections handles that without a media server, keeps audio off our machines, and makes "voice is never recorded" true by construction.

The server decides who may connect, using distance, zone, blocks, mutes, and privacy settings, and relays only the connection setup. A TURN relay helps when networks block direct traffic; it forwards encrypted packets it cannot read.

**Consequences.** Direct connections reveal IP addresses to the people you talk to, so public deployments send everything through the relay (`VOICE_RELAY_ONLY`). Without it the game says so before voice is turned on. Voice is opt-in either way. Rooms with dozens of simultaneous speakers would need a selective forwarding unit instead.
