# Performance report

Measured on 30 December 2026.

**No frame rate below describes a real computer.** The only machine available had no graphics card, so its processor drew every pixel. The goals of 60 frames a second on High and 30 on Low are **UNVERIFIED**. To settle them, run this on a real computer with Chrome installed and paste the table here:

```sh
npm ci
npm run performance low medium high ultra
```

It opens Chrome, plays by itself for a few minutes, and prints the table below with the name of the graphics card.

## What was measured

Linux, Intel Xeon 2.3 GHz, 4 threads, SwiftShader (drawing on the processor), Chromium, 1440 by 810 pixels, noon, clear weather.

| Quality | Place          | Scene ready | Average FPS | Slowest 1% | Script a frame | Draw calls | Triangles | Page memory |
| ------- | -------------- | ----------- | ----------- | ---------- | -------------- | ---------- | --------- | ----------- |
| Low     | Campus Green   | 3.5 s       | 4           | 4          | 4.6 ms         | 336        | 0.28 M    | 96 MB       |
| Low     | Student center | 1.9 s       | 10          | 9          | 3.9 ms         | 110        | 0.72 M    | 63 MB       |
| Low     | Library        | 1.2 s       | 10          | 9          | 2.8 ms         | 62         | 0.56 M    | 58 MB       |
| Low     | Marietta       | 1.8 s       | 5           | 5          | 3.7 ms         | 164        | 0.18 M    | 64 MB       |
| Medium  | Campus Green   | 9.3 s       | 1           | 1          | 9.1 ms         | 584        | 0.38 M    | 129 MB      |
| Medium  | Student center | 10.0 s      | 2           | 2          | 6.0 ms         | 113        | 0.75 M    | 76 MB       |
| Medium  | Library        | 8.6 s       | 2           | 2          | 4.1 ms         | 68         | 0.60 M    | 59 MB       |
| Medium  | Marietta       | 5.8 s       | 1           | 1          | 9.2 ms         | 190        | 0.27 M    | 47 MB       |
| High    | Campus Green   | 10.3 s      | 1           | 1          | 9.6 ms         | 793        | 0.55 M    | 140 MB      |
| High    | Student center | 15.3 s      | 2           | 2          | 7.3 ms         | 114        | 0.75 M    | 104 MB      |
| High    | Library        | 12.2 s      | 2           | 2          | 4.5 ms         | 68         | 0.61 M    | 111 MB      |
| Ultra   | Campus Green   | 11.6 s      | 1           | 1          | 9.2 ms         | 799        | 0.85 M    | 114 MB      |
| Ultra   | Student center | 20.5 s      | 2           | 2          | 7.9 ms         | 117        | 0.81 M    | 89 MB       |
| Ultra   | Library        | 13.8 s      | 2           | 2          | 8.2 ms         | 68         | 0.63 M    | 92 MB       |

Marietta on High and Ultra was not measured: the run was stopped before it got there.

- **Scene ready** on the first row of a level is a page reload to standing on campus. On the other rows it is the change of place, so the Marietta rows are the campus switch.
- **Script a frame** is time spent in the game's own code, without drawing. At one or two frames a second each frame also catches up on up to a quarter second of play, so the Medium, High, and Ultra figures are higher than they would be at full speed.

## What it does tell

- The game's own code fits in a 60 FPS frame (16.7 ms) on this slow processor at every level.
- Draw calls and triangles are modest for a desktop graphics card. The Green on High is the heaviest view measured.
- The full download is about 13 MB, of which 9 MB is models and pictures. Afterwards the browser keeps them.

## Server and network

From [TESTING.md](TESTING.md#load), with 50 simulated players in one world: a server step takes 0.9 ms and a round trip 0.8 ms at the 95th percentile, and each player downloads 5.9 KB a second.

## Not measured

Graphics card load and memory, frame rate on any Mac or Windows computer, battery use, and loading over a slow connection.
