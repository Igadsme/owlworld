# Performance report

Measured on 31 December 2026.

**No frame rate below describes a real computer.** The only machine available had no graphics card, so its processor drew every pixel. The goals of 60 frames a second on High and 30 on Low are **UNVERIFIED**. To settle them, run this on a real computer with Chrome installed and paste the table here:

```sh
npm ci
npm run performance low medium high ultra
```

It opens Chrome, plays by itself for a few minutes, and prints the table below with the name of the graphics card.

## What was measured

Version 4.0.0 on Linux, Intel Xeon 2.3 GHz, 4 threads, SwiftShader (drawing on the processor), Chromium, 1440 by 810 pixels, noon, clear weather.

| Quality | Place          | Scene ready | Average FPS | Worst picture | Script a frame | Draw calls | Triangles | Page memory |
| ------- | -------------- | ----------- | ----------- | ------------- | -------------- | ---------- | --------- | ----------- |
| Low     | Campus Green   | 4.2 s       | 3           | 343 ms        | 6.3 ms         | 157        | 0.39 M    | 100 MB      |
| Low     | Student center | 2.2 s       | 11          | 98 ms         | 3.5 ms         | 90         | 0.53 M    | 72 MB       |
| Low     | Library        | 1.3 s       | 9           | 117 ms        | 3.0 ms         | 93         | 0.63 M    | 84 MB       |
| Low     | Marietta       | 2.2 s       | 4           | 266 ms        | 4.5 ms         | 172        | 0.30 M    | 76 MB       |
| Medium  | Campus Green   | 12.0 s      | 1           | 1535 ms       | 9.8 ms         | 287        | 0.79 M    | 87 MB       |
| Medium  | Student center | 11.7 s      | 2           | 625 ms        | 6.9 ms         | 191        | 0.85 M    | 111 MB      |
| Medium  | Library        | 9.8 s       | 1           | 841 ms        | 7.1 ms         | 180        | 1.30 M    | 99 MB       |
| Medium  | Marietta       | 9.5 s       | 1           | 1230 ms       | 9.8 ms         | 336        | 0.72 M    | 68 MB       |
| High    | Campus Green   | 13.3 s      | 1           | 1917 ms       | 24.5 ms        | 350        | 1.20 M    | 121 MB      |
| High    | Student center | 15.9 s      | 2           | 668 ms        | 6.7 ms         | 216        | 0.94 M    | 122 MB      |
| High    | Library        | 13.8 s      | 1           | 820 ms        | 6.0 ms         | 180        | 1.32 M    | 99 MB       |
| High    | Marietta       | 8.9 s       | 1           | 1400 ms       | 11.7 ms        | 334        | 0.96 M    | 89 MB       |
| Ultra   | Campus Green   | 14.4 s      | 1           | 2393 ms       | 45.9 ms        | 514        | 1.98 M    | 100 MB      |
| Ultra   | Student center | 25.6 s      | 2           | 749 ms        | 9.4 ms         | 221        | 1.13 M    | 111 MB      |
| Ultra   | Library        | 17.4 s      | 1           | 1155 ms       | 6.1 ms         | 180        | 1.36 M    | 119 MB      |
| Ultra   | Marietta       | 11.2 s      | 1           | 2716 ms       | 15.2 ms        | 392        | 1.38 M    | 71 MB       |

- **Scene ready** on the first row of a level is a page reload to standing on campus. On the other rows it is the change of place.
- **Script a frame** divides all script work by the pictures drawn. At one picture a second every picture also catches up on a quarter second of play, and work that happens once, such as building a tree nearby, falls on very few pictures. The figures for Medium and above are therefore upper bounds, and jump about.

## 3.0 and 4.0

Draw calls, the orders a frame gives to the graphics card:

| Place          | Low, 3.0 | Low, 4.0 | High, 3.0 | High, 4.0 |
| -------------- | -------- | -------- | --------- | --------- |
| Campus Green   | 418      | 157      | 932       | 350       |
| Student center | 77       | 90       | 205       | 216       |
| Library        | 84       | 93       | 171       | 180       |
| Marietta       | 251      | 172      | 384       | 334       |

- The two campuses gained most, because distant buildings and the ground are now drawn in a few large batches. The picture is the same. On the Green, before that change, 4.0 took 977 calls on High and 29 ms of script, and now 350 and 25 ms.
- Rooms take a few more calls than in 3.0, for lamps, laptops, books, and trays.
- Triangles on High hardly changed (1.2 million on the Green), although there are more people and fuller trees. Ultra draws more than before, 2.0 million on the Green.
- A place takes 9 to 26 seconds to be ready on Medium and above here, because the processor also draws. Low takes 1 to 4 seconds.

## Server and network

From [TESTING.md](TESTING.md#load): with 50 simulated players in one world a server step takes 1.7 ms and a round trip 1.1 ms at the 95th percentile, and each player downloads 8.4 KB a second. With 200 players it is 7.6 ms, 10.4 ms, and 13.2 KB.

## Not measured

Graphics card load and memory, frame rate on any Mac or Windows computer, battery use, and loading over a slow connection.
