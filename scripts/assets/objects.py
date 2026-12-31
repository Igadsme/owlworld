"""Downloads the Poly Haven models (CC0) named in objects.json and shrinks their pictures.

    python scripts/assets/objects.py

The result in .cache/assets/objects is what furniture.ts builds public/assets/objects.glb from.
Checksums of what was downloaded are kept in objects.json.
"""

import hashlib
import io
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

from photographs import fetch
from textures import CACHE

LIST = Path(__file__).with_name("objects.json")
STORE = CACHE / "objects"


def shrink(data, size, quality):
    picture = Image.open(io.BytesIO(data)).convert("RGB")
    picture.thumbnail((size, size), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    picture.save(out, "webp", quality=quality, method=6)
    return out.getvalue()


def take(name, entry):
    folder = STORE / name
    files = json.loads(fetch(f"https://api.polyhaven.com/files/{name}"))["gltf"]["1k"]["gltf"]
    model = json.loads(fetch(files["url"]))
    digest = hashlib.sha256()
    folder.mkdir(parents=True, exist_ok=True)
    colours = {
        model["textures"][material["pbrMetallicRoughness"]["baseColorTexture"]["index"]]["source"]
        for material in model["materials"]
        if "baseColorTexture" in material.get("pbrMetallicRoughness", {})
    }
    size = entry.get("pictures", 512)
    for path, file in sorted(files["include"].items()):
        data = fetch(file["url"])
        digest.update(data)
        target = folder / path
        for i, image in enumerate(model["images"]):
            if image["uri"] != path:
                continue
            colour = i in colours
            data = shrink(data, size if colour else size // 2, 80 if colour else 82)
            target = target.with_suffix(".webp")
            image["uri"] = str(Path(path).with_suffix(".webp"))
            image["mimeType"] = "image/webp"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    for texture in model["textures"]:
        texture["extensions"] = {"EXT_texture_webp": {"source": texture.pop("source")}}
    model["extensionsUsed"] = [*model.get("extensionsUsed", []), "EXT_texture_webp"]
    model["extensionsRequired"] = [*model.get("extensionsRequired", []), "EXT_texture_webp"]
    (folder / "model.gltf").write_text(json.dumps(model))
    if entry.setdefault("sha256", digest.hexdigest()) != digest.hexdigest():
        raise SystemExit(f"{name} does not match its checksum")
    return name


if __name__ == "__main__":
    wanted = json.loads(LIST.read_text())
    with ThreadPoolExecutor(8) as pool:
        for done in pool.map(take, wanted, wanted.values()):
            print(done)
    LIST.write_text(json.dumps(wanted, indent=2) + "\n")
