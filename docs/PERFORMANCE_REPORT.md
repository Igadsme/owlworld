# Performance report

Measured on 30 December 2026.

**No frame rate below describes a real computer.** The only machine available had no graphics card, so its processor drew every pixel. The goals of 60 frames a second on High and 30 on Low are **UNVERIFIED**. To settle them, run this on a real computer with Chrome installed and paste the table here:

```sh
npm ci
npm run performance low medium high ultra
```

It opens Chrome, plays by itself for a few minutes, and prints the table below with the name of the graphics card.

## What was measured

Version 3.0.0 on Linux, Intel Xeon 2.1 GHz, 4 threads, SwiftShader (drawing on the processor), Chromium, 1440 by 810 pixels, noon, clear weather.

| Quality | Place          | Scene ready | Average FPS | Script a frame | Draw calls | Triangles | Page memory |
| ------- | -------------- | ----------- | ----------- | -------------- | ---------- | --------- | ----------- |
| Low     | Campus Green   | 5.1 s       | 3           | 19.4 ms        | 418        | 0.43 M    | 68 MB       |
| Low     | Student center | 2.3 s       | 10          | 4.9 ms         | 77         | 0.43 M    | 75 MB       |
| Low     | Library        | 1.5 s       | 8           | 4.8 ms         | 84         | 0.59 M    | 78 MB       |
| Low     | Marietta       | 2.7 s       | 4           | 6.3 ms         | 251        | 0.34 M    | 120 MB      |
| Medium  | Campus Green   | 12.7 s      | 1           | 15.3 ms        | 733        | 0.76 M    | 74 MB       |
| Medium  | Student center | 12.0 s      | 2           | 10.1 ms        | 178        | 0.74 M    | 82 MB       |
| Medium  | Library        | 11.9 s      | 1           | 7.3 ms         | 167        | 1.24 M    | 88 MB       |
| Medium  | Marietta       | 7.5 s       | 1           | 21.3 ms        | 365        | 0.60 M    | 88 MB       |
| High    | Campus Green   | 14.8 s      | 1           | 45.6 ms        | 932        | 1.23 M    | 80 MB       |
| High    | Student center | 14.8 s      | 1           | 10.3 ms        | 205        | 0.87 M    | 115 MB      |
| High    | Library        | 16.3 s      | 1           | 6.8 ms         | 171        | 1.27 M    | 63 MB       |
| High    | Marietta       | 7.9 s       | 1           | 46.3 ms        | 384        | 0.82 M    | 80 MB       |
| Ultra   | Campus Green   | 17.7 s      | 1           | 47.8 ms        | 1002       | 1.72 M    | 76 MB       |
| Ultra   | Student center | 20.0 s      | 1           | 7.4 ms         | 186        | 0.90 M    | 80 MB       |
| Ultra   | Library        | 17.1 s      | 1           | 7.2 ms         | 164        | 1.26 M    | 97 MB       |
| Ultra   | Marietta       | 9.5 s       | 1           | 11.6 ms        | 416        | 1.00 M    | 73 MB       |

- **Scene ready** on the first row of a level is a page reload to standing on campus. On the other rows it is the change of place.
- **Script a frame** divides all script work by the pictures drawn. At one picture a second every picture also catches up on a quarter second of play, and work that happens once, such as building a tree nearby, falls on very few pictures. The figures for Medium and above are therefore upper bounds, and jump about.
- A profile of the Green on High, over 28 pictures, shows **13 ms** for the game's own code in each: 10 ms preparing the drawing, and the rest traffic, people, and movement.

## What it does tell

- The game's own code fits in a 60 FPS frame (16.7 ms) on this slow processor, with less room to spare than 2.0 had.
- The Green is the heaviest view. On High it draws 1.2 million triangles in 930 calls, against 0.55 million in 790 in 2.0. The richer fronts, trees, vehicles, and people cost that. It is modest for a desktop graphics card, and may be too much for an old laptop, which should use Low (0.43 million).
- The full download is about 15 MB. Afterwards the browser keeps it.

## Server and network

From [TESTING.md](TESTING.md#load): with 50 simulated players in one world a server step takes 1.5 ms and a round trip 1.1 ms at the 95th percentile, and each player downloads 8.3 KB a second. With 100 players it is 3.4 ms, 3.0 ms, and 11.3 KB.

## Not measured

Graphics card load and memory, frame rate on any Mac or Windows computer, battery use, and loading over a slow connection.
