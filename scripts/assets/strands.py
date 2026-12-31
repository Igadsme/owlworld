"""Pictures of locks of hair, painted strand by strand. Nothing here comes from a photograph.

Every picture holds four locks side by side, from the root at the top to the tip at the bottom, as
grey values with an alpha channel. The game grows cards of hair out of a head and puts these on them.
"""

import numpy as np

LOCKS = 4


def lock(size, strands, path, tips, thick, seed, shine=0.0):
    """One lock. `path(t, i, rng)` says where strand `i` is across the lock, and how lit it is."""
    w, h = size
    rng = np.random.default_rng(seed)
    grey = np.zeros((h, w), np.float32)
    alpha = np.zeros((h, w), np.float32)
    t = np.linspace(0, 1, h, dtype=np.float32)
    columns = np.arange(w, dtype=np.float32)[None, :]
    for i in range(strands):
        # Later strands lie on top of earlier ones and catch more light.
        front = i / strands
        x, lit = path(t, i, rng)
        end = tips(rng)
        width = thick * rng.uniform(0.7, 1.25) * np.clip((end - t) / 0.22, 0, 1) ** 0.6
        cover = np.clip(width[:, None] + 0.5 - np.abs(columns - x[:, None] * w), 0, 1)
        tone = (0.38 + 0.45 * front + rng.normal(0, 0.09)) * lit
        tone = tone + shine * np.exp(-(((t - rng.normal(0.3, 0.04)) / 0.1) ** 2))
        grey = grey * (1 - cover) + tone[:, None] * cover
        alpha = alpha + cover * (1 - alpha)
    return grey, alpha


def picture(size, make):
    """Four locks next to each other, each with a clear edge so that they never bleed together."""
    w, h = size
    grey = np.zeros((h, w), np.float32)
    alpha = np.zeros((h, w), np.float32)
    each = w // LOCKS
    for k in range(LOCKS):
        g, a = make(k, (each, h))
        grey[:, k * each : (k + 1) * each] = g
        alpha[:, k * each : (k + 1) * each] = a
    solid = alpha > 0.02
    # Transparent pixels take the average tone: smaller copies must not pick up black edges.
    mean = float((grey * alpha).sum() / alpha.sum())
    grey = np.where(solid, grey / np.maximum(alpha, 0.02), mean)
    return np.clip(grey * (0.62 / mean), 0.05, 1), alpha


def spread(rng, wisp):
    """A strand's place across the lock: crowded in the middle, a few at the edges."""
    return 0.5 + np.clip(rng.normal(0, 0.24), -0.44, 0.44)


def straight(k, size):
    def path(t, i, rng):
        root = spread(rng, k)
        gather = rng.uniform(0.5, 0.95)
        drift = rng.normal(0, 0.05)
        x = 0.5 + (root - 0.5) * (1 + (gather - 1) * t) + drift * t**2
        return np.clip(x, 0.03, 0.97), np.ones_like(t)

    return lock(size, [190, 130, 80, 34][k], path, lambda r: r.uniform(0.72, 1.0), 0.75, 11 + k)


def wavy(k, size):
    def path(t, i, rng):
        root = spread(rng, k)
        phase = rng.normal(0, 0.45)
        turn = t * np.pi * 2 * 2.4 + phase
        x = 0.5 + (root - 0.5) * 0.78 + 0.1 * np.sin(turn) * np.clip(t * 5, 0, 1)
        return np.clip(x, 0.03, 0.97), 0.82 + 0.3 * np.cos(turn)

    return lock(size, [150, 100, 62, 30][k], path, lambda r: r.uniform(0.75, 1.0), 0.75, 31 + k)


def curls(k, size):
    """Ringlets: strands that run round a tube, bright in front and dark behind."""
    count = [3, 3, 2, 2][k]

    def path(t, i, rng):
        ring = i % count
        centre = (ring + 0.5) / count + 0.04 * np.sin(t * 5 + ring * 2 + k)
        turns = 5.2 + ring * 0.7
        phase = ring * 2.1 + rng.normal(0, 0.55)
        turn = t * np.pi * 2 * turns + phase
        radius = (0.36 / count) * (1 + rng.normal(0, 0.12)) * np.clip(0.35 + t * 4, 0, 1)
        return np.clip(centre + radius * np.sin(turn), 0.02, 0.98), 0.78 + 0.42 * np.cos(turn)

    return lock(size, [105, 90, 60, 36][k], path, lambda r: r.uniform(0.82, 1.0), 0.8, 51 + k)


def coils(k, size):
    """Tight coils: every hair springs back on itself, and the outline is a soft fuzz."""

    def path(t, i, rng):
        root = 0.5 + rng.normal(0, 0.19)
        turns = rng.uniform(13, 21)
        turn = t * np.pi * 2 * turns + rng.uniform(0, 7)
        wander = 0.09 * np.sin(t * rng.uniform(3, 9) + rng.uniform(0, 7))
        x = root + wander + 0.055 * np.sin(turn)
        return np.clip(x, 0.02, 0.98), 0.7 + 0.45 * np.cos(turn)

    return lock(size, [170, 120, 80, 40][k], path, lambda r: r.uniform(0.45, 1.0), 0.7, 71 + k)


def braid(size, repeats=6, seed=5):
    """Three strands plaited together, repeating down the picture."""
    w, h = size
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    u, v = x / w, y / h * repeats
    grey = np.zeros((h, w), np.float32)
    height = np.full((h, w), -1.0, np.float32)
    fine = rng.normal(0, 1, (64,))
    for side in (0, 1):
        # Each side is a stack of lobes that slope in towards the middle.
        s = u if side == 0 else 1 - u
        along = v + side * 0.5 - s * 0.95
        cell = along - np.floor(along)
        lobe = np.sin(np.pi * cell) ** 0.55 * np.clip(1.25 - s * 1.5, 0, 1) ** 0.4
        hair = np.interp((cell * 1.6 + s * 0.35) % 1 * 64, np.arange(64), fine)
        tone = lobe * (0.72 + 0.09 * hair) + 0.16 * lobe**4
        grey = np.where(lobe > height, tone, grey)
        height = np.maximum(height, lobe)
    grey = 0.12 + grey
    return np.clip(grey * (0.62 / grey.mean()), 0.05, 1)


def wool(size, seed=13):
    """Tight coils seen from above, with no gaps: what lies under the outer hair of an afro."""
    w, h = size
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    grey = np.full((h, w), 0.22, np.float32)
    for _ in range(1500):
        cx, cy, r = rng.uniform(0, w), rng.uniform(0, h), rng.uniform(3, 8)
        # Wraps round the edges, so that the picture can repeat.
        dx = (x - cx + w / 2) % w - w / 2
        dy = (y - cy + h / 2) % h - h / 2
        box = np.abs(dx) + np.abs(dy) < 14
        ring = np.exp(-(((np.hypot(dx[box], dy[box] * rng.uniform(0.7, 1.4)) - r) / 1.1) ** 2))
        grey[box] = grey[box] * (1 - ring) + ring * rng.uniform(0.35, 0.95)
    return np.clip(grey * (0.62 / grey.mean()), 0.05, 1)


def rope(size, seed=9):
    """A loc: matted hair with a slight twist and an uneven surface."""
    w, h = size
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    grey = np.full((h, w), 0.55, np.float32)
    for _ in range(26):
        a, b = rng.integers(1, 5), rng.integers(2, 26)
        phase = rng.uniform(0, 7)
        grey += 0.055 * np.sin(2 * np.pi * (a * x / w + b * y / h) + phase)
    return np.clip(grey * (0.62 / grey.mean()), 0.2, 1)


def all_pictures():
    out = {
        "hair-straight": picture((512, 512), straight),
        "hair-wavy": picture((512, 512), wavy),
        "hair-curls": picture((512, 512), curls),
        "hair-coils": picture((512, 256), coils),
        "hair-braid": (braid((128, 384)), None),
        "hair-wool": (wool((192, 192)), None),
        "hair-loc": (rope((128, 384)), None),
    }
    return out


if __name__ == "__main__":
    import sys

    from PIL import Image

    sheets = []
    for grey, alpha in all_pictures().values():
        alpha = np.ones_like(grey) if alpha is None else alpha
        shown = grey * alpha + 0.95 * (1 - alpha)
        sheets.append(np.pad(shown, ((0, 512 - len(shown)), (4, 4))))
    Image.fromarray((np.hstack(sheets) * 255).astype(np.uint8)).save(sys.argv[1])
