/**
 * Ellipsoidal transverse Mercator centred on a campus, scale 1 (Snyder 1987, equations 8-9 to 8-13).
 * One unit is one metre: x points east and z points south. At campus size the error is under a
 * millimetre.
 */
export interface Geographic {
  lat: number;
  lon: number;
}

const A = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const EP2 = E2 / (1 - E2);
const RAD = Math.PI / 180;

function meridian(lat: number): number {
  const e4 = E2 * E2;
  const e6 = e4 * E2;
  return (
    A *
    ((1 - E2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * lat -
      ((3 * E2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * lat) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * lat) -
      ((35 * e6) / 3072) * Math.sin(6 * lat))
  );
}

export function toLocal(origin: Geographic, point: Geographic): [number, number] {
  const lat = point.lat * RAD;
  const sin = Math.sin(lat);
  const cos = Math.cos(lat);
  const n = A / Math.sqrt(1 - E2 * sin * sin);
  const t = Math.tan(lat) ** 2;
  const c = EP2 * cos * cos;
  const a = (point.lon - origin.lon) * RAD * cos;
  const x = n * (a + ((1 - t + c) * a ** 3) / 6);
  const y =
    meridian(lat) -
    meridian(origin.lat * RAD) +
    n * Math.tan(lat) * ((a * a) / 2 + ((5 - t + 9 * c + 4 * c * c) * a ** 4) / 24);
  return [x, -y];
}

export function toGeographic(origin: Geographic, x: number, z: number): Geographic {
  let lat = origin.lat - z / 110_900;
  let lon = origin.lon + x / (111_320 * Math.cos(origin.lat * RAD));
  // Newton steps against the forward projection; three are enough for a tenth of a millimetre.
  for (let i = 0; i < 4; i += 1) {
    const [px, pz] = toLocal(origin, { lat, lon });
    lat -= (z - pz) / 110_900;
    lon += (x - px) / (111_320 * Math.cos(lat * RAD));
  }
  return { lat, lon };
}
