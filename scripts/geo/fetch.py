"""Downloads the licensed source data for both campuses and trims it to what the game uses.

Vectors: Overture Maps Foundation (OpenStreetMap, Microsoft, USGS lidar heights), ODbL 1.0.
Terrain: USGS 3D Elevation Program, 1 m bare-earth lidar model, public domain.

Run it only to refresh the data:  pip install -r scripts/geo/requirements.txt
                                  python scripts/geo/fetch.py
The result in data/geo/source is checked in, so nobody else needs Python or the network.
"""

import json
import os
from pathlib import Path

import numpy as np
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as pafs
import rasterio
from pyproj import Transformer
from rasterio.windows import from_bounds
from shapely import wkb
from shapely.geometry import box, mapping

HERE = Path(__file__).parent
OUT = HERE.parent.parent / "data" / "geo" / "source"
CONFIG = json.loads((HERE / "campuses.json").read_text())
MARGIN = 70
CELL = 4

LAYERS = [
    ("buildings", "building"),
    ("transportation", "segment"),
    ("base", "land_use"),
    ("base", "land"),
    ("base", "infrastructure"),
    ("base", "water"),
]
KEEP = ("class", "subtype", "subclass", "height", "num_floors", "roof_shape", "road_surface")
SKIP_LAND_USE = {"golf", "protected", "military", "residential", "developed", "religious"}
SKIP_CLASSES = {"power_line", "cable", "minor_line", "motorway_junction", "land"}


def frame(campus):
    o = campus["origin"]
    return (
        f"+proj=tmerc +lat_0={o['lat']} +lon_0={o['lon']} +k=1 +datum=WGS84 +units=m +no_defs"
    )


def geographic_bounds(campus, margin):
    """Bounding box in degrees around a game rectangle (x east, z south)."""
    back = Transformer.from_crs(frame(campus), 4326, always_xy=True)
    b = campus["bounds"]
    corners = [
        back.transform(x, -z)
        for x in (b["minX"] - margin, b["maxX"] + margin)
        for z in (b["minZ"] - margin, b["maxZ"] + margin)
    ]
    lon, lat = zip(*corners)
    return min(lon), min(lat), max(lon), max(lat)


def rounded(value):
    if isinstance(value, float):
        return round(value, 7)
    if isinstance(value, (list, tuple)):
        return [rounded(item) for item in value]
    return value


def layer(filesystem, theme, kind, bounds):
    data = ds.dataset(
        f"overturemaps-us-west-2/release/{CONFIG['release']}/theme={theme}/type={kind}/",
        filesystem=filesystem,
        format="parquet",
    )
    west, south, east, north = bounds
    field = pc.field
    rows = data.to_table(
        filter=(field("bbox", "xmin") < east)
        & (field("bbox", "xmax") > west)
        & (field("bbox", "ymin") < north)
        & (field("bbox", "ymax") > south)
    ).to_pylist()
    window = box(*bounds)
    features = []
    for row in rows:
        if kind == "land_use" and row.get("subtype") in SKIP_LAND_USE:
            continue
        if row.get("class") in SKIP_CLASSES:
            continue
        if row.get("is_underground"):
            continue
        geometry = wkb.loads(row["geometry"])
        if kind != "building" and row.get("class") != "university":
            geometry = geometry.intersection(window)
        elif kind == "building" and not window.contains(geometry.centroid):
            continue
        if geometry.is_empty:
            continue
        properties = {"layer": kind}
        for key in KEEP:
            value = row.get(key)
            if value is not None and not isinstance(value, (list, dict)):
                properties[key] = round(value, 2) if isinstance(value, float) else value
        name = (row.get("names") or {}).get("primary")
        if name:
            properties["name"] = name
        flags = [f for rule in (row.get("road_flags") or []) for f in (rule.get("values") or [])]
        if flags:
            properties["flags"] = sorted(set(flags))
        sources = row.get("sources") or []
        properties["source"] = sources[0]["dataset"] if sources else "unknown"
        if sources and sources[0].get("record_id"):
            properties["record"] = sources[0]["record_id"].split("@")[0]
        features.append(
            {
                "type": "Feature",
                "id": row["id"],
                "properties": properties,
                "geometry": rounded(mapping(geometry)),
            }
        )
    features.sort(key=lambda feature: feature["id"])
    return features


def terrain(campus):
    """Averages the 1 m model onto the game's 4 m grid, in centimetres above sea level."""
    b = campus["bounds"]
    columns = int((b["maxX"] - b["minX"] + 2 * MARGIN) // CELL) + 1
    rows = int((b["maxZ"] - b["minZ"] + 2 * MARGIN) // CELL) + 1
    x = b["minX"] - MARGIN + np.arange(columns) * CELL
    z = b["minZ"] - MARGIN + np.arange(rows) * CELL
    gx, gz = np.meshgrid(x, z)
    ux, uy = Transformer.from_crs(frame(campus), 26916, always_xy=True).transform(gx, -gz)
    left, right = ux.min() - 4, ux.max() + 4
    bottom, top = uy.min() - 4, uy.max() + 4
    heights = np.full(gx.shape, np.nan)
    for tile_x in range(int(left // 10000), int(right // 10000) + 1):
        for tile_y in range(int(bottom // 10000) + 1, int(top // 10000) + 2):
            name = f"USGS_1M_16_x{tile_x}y{tile_y}_{CONFIG['dem']}.tif"
            url = (
                "/vsicurl/https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/"
                f"{CONFIG['dem']}/TIFF/{name}"
            )
            with rasterio.open(url) as source:
                sb = source.bounds
                l, r = max(left, sb.left), min(right, sb.right)
                lo, hi = max(bottom, sb.bottom), min(top, sb.top)
                if l >= r or lo >= hi:
                    continue
                window = from_bounds(l, lo, r, hi, source.transform).round_offsets().round_lengths()
                grid = source.read(1, window=window).astype(float)
                grid[grid < -1000] = np.nan
                inverse = ~source.window_transform(window)
                columns_f, rows_f = inverse * (ux, uy)
                inside = (
                    (columns_f >= 1)
                    & (rows_f >= 1)
                    & (columns_f < grid.shape[1] - 1)
                    & (rows_f < grid.shape[0] - 1)
                )
                ci, ri = columns_f[inside].astype(int), rows_f[inside].astype(int)
                stack = [grid[ri + dr, ci + dc] for dr in (-1, 0, 1) for dc in (-1, 0, 1)]
                heights[inside] = np.where(
                    np.isnan(heights[inside]), np.nanmean(stack, axis=0), heights[inside]
                )
    if np.isnan(heights).any():
        raise SystemExit(f"{campus['id']}: {int(np.isnan(heights).sum())} terrain samples missing")
    return {
        "cell": CELL,
        "minX": b["minX"] - MARGIN,
        "minZ": b["minZ"] - MARGIN,
        "columns": columns,
        "rows": rows,
        "centimetres": np.rint(heights * 100).astype(int).ravel().tolist(),
    }


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    filesystem = pafs.S3FileSystem(
        anonymous=True, region="us-west-2", **({"proxy_options": proxy} if proxy else {})
    )
    for campus in CONFIG["campuses"]:
        bounds = geographic_bounds(campus, MARGIN)
        features = [f for theme, kind in LAYERS for f in layer(filesystem, theme, kind, bounds)]
        lines = ",\n".join(json.dumps(f, separators=(",", ":")) for f in features)
        (OUT / f"{campus['id']}.geojson").write_text(
            '{"type":"FeatureCollection","features":[\n' + lines + "\n]}\n"
        )
        (OUT / f"{campus['id']}.terrain.json").write_text(
            json.dumps(terrain(campus), separators=(",", ":")) + "\n"
        )
        print(campus["id"], len(features), "features")


if __name__ == "__main__":
    main()
