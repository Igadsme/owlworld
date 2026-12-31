"""Cuts and packs the recorded sounds: footsteps, doors, dishes, pages, rain, birds, and crickets.

    pip install numpy py7zr
    npm run assets:sounds

Needs ffmpeg. Everything comes from OpenGameArt under CC0 and lands in public/assets/sounds:

    clips.mp3 and clips.json   short sounds one after another, and where each of them starts
    rain.mp3, birds.mp3, crickets.mp3   loops, which carry a little of their start past their end

People may be talking far off in any outdoor recording, so the birds keep nothing below 2.4 kHz.
"""
import hashlib
import io
import json
import os
import subprocess
import sys
import urllib.request
import zipfile

import numpy as np
import py7zr

RATE = 44100
FILES = "https://opengameart.org/sites/default/files/"
CACHE = sys.argv[1] if len(sys.argv) > 1 else ".cache/sounds"
OUT = "public/assets/sounds"

# Archive or file, and the page that states its author and licence.
SOURCES = {
    "fantozzi": "Fantozzi-footsteps.7z",  # /content/fantozzis-footsteps-grasssand-stone
    "steps": "%5Bkdd%5DDifferentSteps_0.zip",  # /content/different-steps-on-wood-stone-leaves-gravel-and-mud
    "kenney": "RPGsounds_Kenney.zip",  # /content/50-rpg-sound-effects
    "snow": "corsica_s-walking_in_snow.7z",  # /content/42-snow-and-gravel-footsteps
    "doors": "qubodup-DoorSet.7z",  # /content/door-open-door-close-set
    "things": "100-CC0-SFX_0.zip",  # /content/100-cc0-sfx
    "rain": "Rain%20OGG.zip",  # /content/rain-loopable
    "birds": "park_ambience_birds.wav",  # /content/park-ambiences
    "crickets": "crickets_1.mp3",  # /content/crickets-ambient-noise-loopable
}

CHECKSUMS = {
    "fantozzi": "415d360e0911c1c1c5355ee94023b772e6f4044f59b9b580610e7dbffd1840fd",
    "steps": "987d072b7deaa65177e005ddd8185f2351be7c9a76cd7575dea560549c39b33b",
    "kenney": "3ae398ad63e293f9c450bda22d5d81c3af69c74df66fc1400f33c012c0bbc231",
    "snow": "206306b51f8eeedf82043d6628174ec8ff9b16230dffb5192a5c74688e62abd4",
    "doors": "88502c82451a646fa4bc1b9021a26bbd3441b2850a613784a05336067b11a25d",
    "things": "a5c135878c132f1c59cca54e60061c296cd0ac27ad031ca2c41b8cd5cab3c706",
    "rain": "e68f3e1c77493cf43bec84cebff5043bff6be9ce16d59b24caa988cd460aa75b",
    "birds": "82911a81e92c8e04dee9c2eb551bad3a9c826472e85b398cb3cb4d1674b05e66",
    "crickets": "5b5bd1f744087888c5623543c3ff80be9c2ce106093993e7c8a8492b0280b2c0",
}

SNOW = "Corsica_S-Walking_on_snow_covered_gravel_"
# Clips by name: the archive, its files, and the longest that one may last.
CLIPS = {
    "stone": ("fantozzi", [f"Fantozzi-Stone{s}{n}.ogg" for n in (1, 2, 3) for s in "LR"], 0.34),
    "grass": ("fantozzi", [f"Fantozzi-Sand{s}{n}.ogg" for n in (1, 2, 3) for s in "LR"], 0.38),
    "wood": ("kenney", [f"footstep0{n}.ogg" for n in range(8)], 0.3),
    "snow": ("snow", [f"{SNOW}{n:02d}.flac" for n in (2, 4, 6, 8, 10, 12)], 0.45),
    "gravel": ("steps", ["gravel.ogg", "leaves01.ogg", "leaves02.ogg"], 0.45),
    "open": ("doors", [f"qubodup-DoorOpen0{n}.ogg" for n in (1, 3, 5)], 0.9),
    "close": ("doors", [f"qubodup-DoorClose0{n}.ogg" for n in (1, 3, 5)], 0.9),
    "plates": ("things", [f"dishes_0{n}.ogg" for n in range(1, 5)], 0.7),
    "pages": ("kenney", ["bookFlip1.ogg", "bookFlip2.ogg", "bookFlip3.ogg"], 0.7),
}
# Loops: archive, file inside it, seconds in, seconds long, filter.
LOOPS = {
    "rain": ("rain", "3.ogg", 4, 24, "highpass=f=90"),
    "birds": ("birds", None, 40, 34, "highpass=f=2400:p=2,highpass=f=2400:p=2,lowpass=f=11000"),
    "crickets": ("crickets", None, 0.4, 9.5, "highpass=f=1200"),
}
# Seconds of a loop's start that are heard again after its end, so that both ends can overlap.
TAIL = 0.5


def fetch(key: str) -> bytes:
    path = os.path.join(CACHE, key)
    if not os.path.exists(path):
        request = urllib.request.Request(FILES + SOURCES[key], headers={"User-Agent": "ReferenceReader/1.0"})
        with urllib.request.urlopen(request, timeout=300) as answer:
            data = answer.read()
        os.makedirs(CACHE, exist_ok=True)
        with open(path, "wb") as out:
            out.write(data)
    with open(path, "rb") as file:
        data = file.read()
    if hashlib.sha256(data).hexdigest() != CHECKSUMS[key]:
        raise SystemExit(f"{key} does not match its checksum")
    return data


def members(key: str) -> dict[str, bytes]:
    """The files of an archive by their bare name. Nothing is written to disk."""
    data = fetch(key)
    if SOURCES[key].endswith(".zip"):
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            return {n.rsplit("/", 1)[-1]: z.read(n) for n in z.namelist() if "__MACOSX" not in n and not n.endswith("/")}
    with py7zr.SevenZipFile(io.BytesIO(data)) as z:
        store = py7zr.io.BytesIOFactory(64 << 20)
        z.extractall(factory=store)
        found = {}
        for name, held in store.products.items():
            held.seek(0)
            found[name.rsplit("/", 1)[-1]] = held.read()
        return found


def decode(data: bytes, channels: int, chain: str = "anull") -> np.ndarray:
    done = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", "pipe:0", "-af", chain, "-ac", str(channels), "-ar", str(RATE), "-f", "f32le", "pipe:1"],
        input=data, capture_output=True, check=False,
    )
    sound = np.frombuffer(done.stdout, dtype=np.float32).reshape(-1, channels)
    if not len(sound):
        raise SystemExit(done.stderr.decode())
    return sound.copy()


def encode(sound: np.ndarray, name: str, quality: str) -> None:
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", str(sound.shape[1]), "-i", "pipe:0",
         "-map_metadata", "-1", "-fflags", "+bitexact", "-c:a", "libmp3lame", "-b:a", quality, f"{OUT}/{name}.mp3"],
        input=sound.astype(np.float32).tobytes(), check=True,
    )


def trimmed(sound: np.ndarray, longest: float) -> np.ndarray:
    """From just before the first loud moment, faded out, and as loud as every other clip."""
    level = np.abs(sound[:, 0])
    first = max(0, int(np.argmax(level > level.max() * 0.12)) - int(0.004 * RATE))
    clip = sound[first : first + int(longest * RATE)]
    tail = np.abs(clip[:, 0]) > level.max() * 0.012
    clip = clip[: len(clip) - int(np.argmax(tail[::-1]))].copy()
    fade = min(len(clip) // 3, int(0.05 * RATE))
    clip[-fade:] *= np.linspace(1, 0, fade)[:, None]
    loud = np.sqrt(np.mean(clip**2))
    return clip * min(0.13 / loud, 0.92 / np.abs(clip).max())


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    gap = np.zeros((int(0.08 * RATE), 1), dtype=np.float32)
    parts, at, index = [gap], len(gap), {}
    archives: dict[str, dict[str, bytes]] = {}
    for name, (key, files, longest) in CLIPS.items():
        if key not in archives:
            archives[key] = members(key)
        held = archives[key]
        index[name] = []
        for file in files:
            clip = trimmed(decode(held[file], 1), longest)
            index[name].append([round(at / RATE, 4), round(len(clip) / RATE, 4)])
            parts += [clip, gap]
            at += len(clip) + len(gap)
    encode(np.concatenate(parts), "clips", "80k")

    loops = {}
    for name, (key, file, start, length, chain) in LOOPS.items():
        data = members(key)[file] if file else fetch(key)
        sound = decode(data, 2, chain)
        a, n, t = int(start * RATE), int(length * RATE), int(TAIL * RATE)
        body = sound[a : a + n + t].copy()
        assert len(body) == n + t, f"{name} is too short"
        # The end melts into what came before the start, at equal power.
        ramp = np.linspace(0, np.pi / 2, t)[:, None]
        body[:t] = body[:t] * np.sin(ramp) + body[n : n + t] * np.cos(ramp)
        body[n:] = body[:t]
        # Sparse birds keep their peaks; steady noise is set by its loudness.
        gain = min(0.16 / np.sqrt(np.mean(body**2)), 0.95 / np.abs(body).max())
        encode(body * gain, name, "80k")
        loops[name] = length
    with open(f"{OUT}/clips.json", "w") as out:
        json.dump({"clips": index, "loops": loops}, out, separators=(",", ":"))
        out.write("\n")


main()
