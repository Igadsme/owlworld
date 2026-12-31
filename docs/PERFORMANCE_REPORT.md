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
| Low     | Campus Green   | 4.0 s       | 3           | 344 ms        | 8.7 ms         | 164        | 0.42 M    | 125 MB      |
| Low     | Student center | 2.4 s       | 10          | 135 ms        | 5.2 ms         | 102        | 0.58 M    | 117 MB      |
| Low     | Library        | 1.5 s       | 9           | 135 ms        | 3.9 ms         | 106        | 0.66 M    | 53 MB       |
| Low     | Marietta       | 2.0 s       | 4           | 302 ms        | 6.4 ms         | 176        | 0.32 M    | 61 MB       |
| Medium  | Campus Green   | 11.6 s      | 1           | 1500 ms       | 11.0 ms        | 313        | 0.88 M    | 78 MB       |
| Medium  | Student center | 11.8 s      | 2           | 648 ms        | 7.2 ms         | 222        | 0.98 M    | 83 MB       |
| Medium  | Library        | 9.7 s       | 1           | 881 ms        | 13.1 ms        | 242        | 1.62 M    | 71 MB       |
| Medium  | Marietta       | 7.7 s       | 1           | 1205 ms       | 8.5 ms         | 312        | 0.67 M    | 90 MB       |
| High    | Campus Green   | 13.7 s      | 1           | 1990 ms       | 25.6 ms        | 364        | 1.23 M    | 51 MB       |
| High    | Student center | 17.0 s      | 2           | 708 ms        | 7.8 ms         | 246        | 1.05 M    | 82 MB       |
| High    | Library        | 14.6 s      | 1           | 1035 ms       | 9.0 ms         | 239        | 1.56 M    | 86 MB       |
| High    | Marietta       | 9.1 s       | 1           | 2005 ms       | 9.0 ms         | 334        | 0.96 M    | 81 MB       |
| Ultra   | Campus Green   | 15.2 s      | 1           | 2260 ms       | 17.7 ms        | 540        | 2.11 M    | 53 MB       |
| Ultra   | Student center | 23.9 s      | 2           | 803 ms        | 9.4 ms         | 251        | 1.28 M    | 121 MB      |
| Ultra   | Library        | 17.6 s      | 0           | 8958 ms       | 54.9 ms        | 228        | 1.55 M    | 71 MB       |
| Ultra   | Marietta       | 10.3 s      | 1           | 1644 ms       | 20.0 ms        | 401        | 1.36 M    | 64 MB       |

- **Scene ready** on the first row of a level is a page reload to standing on campus. On the other rows it is the change of place.
- **Script a frame** divides all script work by the pictures drawn. At one picture a second every picture also catches up on a quarter second of play, and work that happens once, such as building a tree nearby, falls on very few pictures. The figures for Medium and above are therefore upper bounds, and jump about.
- One picture in the library on Ultra took 9 seconds. In the run before it the slowest took 1.2 seconds, so this is probably the machine and not the game, but the cause was not looked for.

## 3.0 and 4.0

Draw calls, the orders a frame gives to the graphics card:

| Place          | Low, 3.0 | Low, 4.0 | High, 3.0 | High, 4.0 |
| -------------- | -------- | -------- | --------- | --------- |
| Campus Green   | 418      | 164      | 932       | 364       |
| Student center | 77       | 102      | 205       | 246       |
| Library        | 84       | 106      | 171       | 239       |
| Marietta       | 251      | 176      | 384       | 334       |

- The two campuses gained most, because distant buildings and the ground are now drawn in a few large batches. The picture is the same. On the Green, before that change, 4.0 took 977 calls on High and 29 ms of script, and now 364 and 26 ms.
- Rooms take more calls than in 3.0, up to 40% in the library on High, for lamps, laptops, books, trays, and the pictures on the walls.
- Triangles on High hardly changed (1.2 million on the Green), although there are more people and fuller trees. Ultra draws more than before, 2.1 million on the Green.
- A place takes 8 to 24 seconds to be ready on Medium and above here, because the processor also draws. Low takes 1 to 4 seconds.

## Server and network

From [TESTING.md](TESTING.md#load): with 50 simulated players in one world a server step takes 1.7 ms and a round trip 1.1 ms at the 95th percentile, and each player downloads 8.4 KB a second. With 200 players it is 7.6 ms, 10.4 ms, and 13.2 KB.

## Not measured

Graphics card load and memory, frame rate on any Mac or Windows computer, battery use, and loading over a slow connection.
