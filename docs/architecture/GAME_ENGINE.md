# Game engine foundation

R3F owns the Three.js render loop and scene graph. Rapier owns the player rigid body, capsule collider, gravity, and fixed floor/boundaries. Input is DOM-event based and cleared on blur. Player movement uses camera-relative normalized vectors and delta-time scaling. Zustand stores lifecycle and settings; high-frequency player data stays in refs and is reported to the HUD.
