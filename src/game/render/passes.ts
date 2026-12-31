/** The programs behind `Pipeline`: each reads the pictures before it and draws the next. */

export const VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const DEPTH = `
uniform sampler2D tDepth;
uniform mat4 uUnproject;
uniform vec2 uClip;
uniform float uTurn;
/** Metres in front of the camera. */
float metres(float depth) {
  float z = depth * 2.0 - 1.0;
  return 2.0 * uClip.x * uClip.y / (uClip.y + uClip.x - z * (uClip.y - uClip.x));
}
vec3 viewAt(vec2 uv) {
  float depth = texture2D(tDepth, uv).x;
  vec4 p = uUnproject * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
float hash12(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}`;

export const OCCLUSION = `
varying vec2 vUv;
uniform vec2 uTexel;
uniform float uReach;
uniform vec3 uSun;
uniform float uTouch;
uniform mat4 uProject;
${DEPTH}
void main() {
  float raw = texture2D(tDepth, vUv).x;
  if (raw >= 0.99999) { gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0); return; }
  vec3 p = viewAt(vUv);
  // The nearer neighbour on each side gives a clean direction at silhouettes.
  vec3 r = viewAt(vUv + vec2(uTexel.x, 0.0)) - p;
  vec3 l = p - viewAt(vUv - vec2(uTexel.x, 0.0));
  vec3 u = viewAt(vUv + vec2(0.0, uTexel.y)) - p;
  vec3 d = p - viewAt(vUv - vec2(0.0, uTexel.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  // Search a fixed distance in the world, but never more than a slice of the screen.
  float radius = clamp(uReach / -p.z, uTexel.y * 3.0, 0.16);
  float reach = radius * -p.z;
  float turn = hash12(gl_FragCoord.xy + uTurn * 5.0) * 6.2831853;
  float jitter = hash12(gl_FragCoord.yx + 17.0 + uTurn * 3.0);
  float dark = 0.0;
  float aspect = uTexel.x / uTexel.y;
  for (int i = 0; i < SAMPLES; i++) {
    float t = (float(i) + jitter) / float(SAMPLES);
    float a = turn + float(i) * 2.3999632;
    vec2 at = vUv + vec2(cos(a) * aspect, sin(a)) * radius * (0.04 + t * t * 0.96);
    vec3 v = viewAt(at) - p;
    float far = length(v);
    float bias = 0.03 + -p.z * 0.0012;
    float hit = max(0.0, dot(v, n) - bias) / (far + 1e-4);
    dark += hit * smoothstep(1.6, 0.35, far / max(reach, 1e-3));
  }
  float open = clamp(1.0 - dark * 2.1 / float(SAMPLES), 0.0, 1.0);
  // Far away a pixel covers more than the search, so the effect bows out.
  open = mix(open, 1.0, smoothstep(60.0, 160.0, -p.z));
  // Small things meet the ground in shade that the shadow map is too coarse to draw.
  float sunny = 1.0;
  if (uTouch > 0.0 && -p.z < 26.0 && dot(n, uSun) > 0.08) {
    float longest = 0.05 - p.z * 0.028;
    vec3 from = p + n * (0.006 - p.z * 0.0016);
    for (int i = 0; i < 8; i++) {
      vec3 at = from + uSun * longest * (float(i) + 0.2 + jitter * 0.8) / 8.0;
      vec4 clip = uProject * vec4(at, 1.0);
      vec2 where = clip.xy / clip.w * 0.5 + 0.5;
      float gap = viewAt(where).z - at.z;
      if (gap > 0.004 - p.z * 0.0012 && gap < 0.05 - p.z * 0.02) { sunny = float(i) / 10.0; break; }
    }
    sunny = mix(sunny, 1.0, smoothstep(14.0, 26.0, -p.z));
  }
  gl_FragColor = vec4(open, clamp(-p.z / 200.0, 0.0, 1.0), sunny, 1.0);
}`;

/** Smooths the speckle of the search without smearing it across edges in depth. */
export const SMOOTH = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uStep;
void main() {
  vec3 mid = texture2D(tMap, vUv).rgb;
  vec2 sum = mid.rb;
  float weight = 1.0;
  for (int i = 1; i <= 3; i++) {
    for (int s = -1; s <= 1; s += 2) {
      vec3 there = texture2D(tMap, vUv + uStep * float(i * s)).rgb;
      float w = exp(-abs(there.g - mid.g) * 260.0 / (0.08 + mid.g * 2.0)) * (1.0 - float(i) * 0.22);
      sum += there.rb * w;
      weight += w;
    }
  }
  gl_FragColor = vec4(sum.x / weight, mid.g, sum.y / weight, 1.0);
}`;

export const SHRINK = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uTexel;
uniform float uFirst;
vec3 at(vec2 o) { return min(texture2D(tMap, vUv + o * uTexel).rgb, vec3(24.0)); }
void main() {
  vec3 c = at(vec2(0.0)) * 0.25;
  c += (at(vec2(-1.0)) + at(vec2(1.0)) + at(vec2(-1.0, 1.0)) + at(vec2(1.0, -1.0))) * 0.125;
  c += (at(vec2(-2.0, 0.0)) + at(vec2(2.0, 0.0)) + at(vec2(0.0, 2.0)) + at(vec2(0.0, -2.0))) * 0.0625;
  if (uFirst > 0.5) {
    float bright = max(c.r, max(c.g, c.b));
    c *= smoothstep(1.1, 3.2, bright);
  }
  gl_FragColor = vec4(c, 1.0);
}`;

export const GROW = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform sampler2D tAdd;
uniform vec2 uTexel;
vec3 at(vec2 o) { return texture2D(tMap, vUv + o * uTexel).rgb; }
void main() {
  vec3 c = at(vec2(0.0)) * 0.25;
  c += (at(vec2(-1.0, 0.0)) + at(vec2(1.0, 0.0)) + at(vec2(0.0, 1.0)) + at(vec2(0.0, -1.0))) * 0.125;
  c += (at(vec2(-1.0)) + at(vec2(1.0)) + at(vec2(-1.0, 1.0)) + at(vec2(1.0, -1.0))) * 0.0625;
  gl_FragColor = vec4(c * 0.72 + texture2D(tAdd, vUv).rgb, 1.0);
}`;

/** Rays through gaps in the leaves: sky that is visible, smeared away from the sun. */
export const SHAFTS = `
varying vec2 vUv;
uniform sampler2D tDepth;
uniform vec2 uSunAt;
uniform float uAspect;
float hash12(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec2 way = (uSunAt - vUv) * 0.72;
  float jitter = hash12(gl_FragCoord.xy);
  float light = 0.0;
  for (int i = 0; i < 28; i++) {
    float t = (float(i) + jitter) / 28.0;
    vec2 at = vUv + way * t;
    vec2 off = (uSunAt - at) * vec2(uAspect, 1.0);
    float sky = step(0.99999, texture2D(tDepth, clamp(at, 0.0, 1.0)).x);
    light += sky * exp(-dot(off, off) * 14.0) * (1.0 - t * 0.35);
  }
  gl_FragColor = vec4(vec3(light / 28.0), 1.0);
}`;

export const LENS = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform float uFocus;
uniform float uAperture;
uniform float uAspect;
${DEPTH}
float blur(float z) { return clamp(abs(1.0 / uFocus - 1.0 / z) * uAperture * 0.05, 0.0, 0.022); }
void main() {
  float here = blur(metres(texture2D(tDepth, vUv).x));
  vec3 sum = texture2D(tMap, vUv).rgb;
  float weight = 1.0;
  float turn = hash12(gl_FragCoord.xy) * 6.2831853;
  for (int i = 1; i < 56; i++) {
    float r = sqrt(float(i) / 56.0) * 0.022;
    float a = turn + float(i) * 2.3999632;
    vec2 at = vUv + vec2(cos(a) / uAspect, sin(a)) * r;
    float there = blur(metres(texture2D(tDepth, at).x));
    // A blurred thing spreads over its neighbours; a sharp one never does.
    float w = smoothstep(r - 0.002, r + 0.002, max(there, min(here, there + 0.004)));
    vec3 c = min(texture2D(tMap, at).rgb, vec3(12.0));
    w *= 1.0 + dot(c, vec3(0.15));
    sum += c * w;
    weight += w;
  }
  gl_FragColor = vec4(sum / weight, 1.0);
}`;

/**
 * Reflections of what is in the picture. A shiny surface leaves one plus its share of mirrored
 * light in the alpha channel; the ray is followed through the depth buffer. What it does not find,
 * such as the sky or anything off the screen, stays as the environment map drew it.
 */
export const MIRROR = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uTexel;
uniform mat4 uProject;
${DEPTH}
void main() {
  gl_FragColor = vec4(0.0);
  float share = texture2D(tMap, vUv).a - 1.0;
  if (share < 0.012 || texture2D(tDepth, vUv).x >= 0.99999) return;
  vec3 p = viewAt(vUv);
  vec3 r = viewAt(vUv + vec2(uTexel.x, 0.0)) - p;
  vec3 l = p - viewAt(vUv - vec2(uTexel.x, 0.0));
  vec3 u = viewAt(vUv + vec2(0.0, uTexel.y)) - p;
  vec3 d = p - viewAt(vUv - vec2(0.0, uTexel.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  vec3 way = reflect(normalize(p), n);
  // Rays that come back towards the camera would need the far side of things.
  if (way.z > 0.35) return;
  float reach = min(70.0, way.z > 0.0 ? (-p.z - 0.2) / way.z : 70.0);
  vec4 a = uProject * vec4(p + n * (0.02 - p.z * 0.002), 1.0);
  vec4 b = uProject * vec4(p + way * reach, 1.0);
  if (b.w < 0.05) return;
  vec3 from = vec3(a.xy / a.w * 0.5 + 0.5, 1.0 / a.w);
  vec3 to = vec3(b.xy / b.w * 0.5 + 0.5, 1.0 / b.w);
  // Stops at the edge of the picture, so that no step is wasted.
  vec2 run = to.xy - from.xy;
  vec2 room = (step(vec2(0.0), run) - from.xy) / (sign(run) * max(abs(run), vec2(1e-5)));
  float end = clamp(min(room.x, room.y), 0.0, 1.0);
  float jitter = hash12(gl_FragCoord.xy + uTurn * 17.0);
  float was = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float t = end * (float(i) + jitter) / float(STEPS);
    vec3 at = mix(from, to, t);
    float ray = 1.0 / at.z;
    float gap = ray - metres(texture2D(tDepth, at.xy).x);
    if (gap > 0.0) {
      float near = was;
      float far = t;
      for (int k = 0; k < 5; k++) {
        float half_ = (near + far) * 0.5;
        at = mix(from, to, half_);
        ray = 1.0 / at.z;
        gap = ray - metres(texture2D(tDepth, at.xy).x);
        if (gap > 0.0) far = half_; else near = half_;
      }
      at = mix(from, to, far);
      ray = 1.0 / at.z;
      float depth = texture2D(tDepth, at.xy).x;
      gap = ray - metres(depth);
      if (depth < 0.99999 && gap < 0.15 + ray * 0.035) {
        vec2 rim = smoothstep(vec2(0.0), vec2(0.09), at.xy) * smoothstep(vec2(0.0), vec2(0.09), 1.0 - at.xy);
        float sure = rim.x * rim.y * smoothstep(0.35, 0.0, way.z) * smoothstep(1.0, 0.8, far);
        gl_FragColor = vec4(min(texture2D(tMap, at.xy).rgb, vec3(8.0)) * sure, sure);
        return;
      }
    }
    was = t;
  }
}`;

/** A small round blur, further for what is mirrored. Edges in depth stay. */
export const SOFTEN = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uTexel;
void main() {
  vec4 sum = texture2D(tMap, vUv) * 2.0;
  float weight = 2.0;
  for (int i = 1; i < 13; i++) {
    float a = float(i) * 2.3999632;
    float r = sqrt(float(i)) * 1.1;
    // Rough ground smears reflections up and down more than sideways.
    sum += texture2D(tMap, vUv + vec2(cos(a), sin(a) * 1.8) * r * uTexel);
    weight += 1.0;
  }
  gl_FragColor = sum / weight;
}`;

/** Puts light, corners, reflections, and haze together, still with the full range of light. */
export const COMPOSE = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform sampler2D tOcclusion;
uniform sampler2D tMirror;
uniform sampler2D tShafts;
uniform float uTouch;
uniform float uShine;
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform float uAir;
${DEPTH}
void main() {
  vec4 seen = texture2D(tMap, vUv);
  vec3 color = seen.rgb;
  float depth = texture2D(tDepth, vUv).x;
  vec3 p = viewAt(vUv);
  float away = length(p);
  vec3 open = texture2D(tOcclusion, vUv).rgb;
  // Corners lose light from the sky, not from the sun, so bright spots are left alone.
  float bright = clamp(dot(color, vec3(0.2126, 0.7152, 0.0722)) * 0.5, 0.0, 1.0);
  float shade = mix(open.r, 1.0, bright * 0.55);
  color *= mix(vec3(shade), vec3(1.0), clamp(color * (1.0 - shade) * 0.5, 0.0, 0.35));
  color *= mix(1.0, open.b, uTouch);
  if (depth < 0.99999) {
    vec4 mirrored = texture2D(tMirror, vUv);
    float share = clamp(seen.a - 1.0, 0.0, 1.0);
    color = color * (1.0 - share * mirrored.a) + mirrored.rgb * share;
  }
  if (uAir > 0.0) {
    float facing = max(dot(p / away, uSun), 0.0);
    float haze = depth >= 0.99999 ? 0.0 : 1.0 - exp(-away / 520.0);
    color += uSunColor * uAir * haze * (pow(facing, 6.0) * 0.55 + 0.018);
  }
  if (uShine > 0.0) color += uSunColor * texture2D(tShafts, vUv).r * uShine;
  // Falling leaves draw with no alpha, which tells the next step that they do not hold still.
  gl_FragColor = vec4(color, min(seen.a, 1.0));
}`;

const LUMA = `
float light(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }`;

/**
 * Averages each picture with the ones before it. The camera shakes by less than a pixel, so edges,
 * leaves, and reflections are seen from sixteen places in turn. Where the old picture does not fit
 * the new one any more, because something moved, it is pulled back to what is there now.
 */
export const STEADY = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform sampler2D tOld;
uniform vec2 uTexel;
uniform mat4 uBefore;
uniform float uKeep;
${DEPTH}
${LUMA}
vec3 toY(vec3 c) {
  c /= 1.0 + light(c);
  return vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0.0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25)));
}
vec3 fromY(vec3 c) {
  vec3 rgb = max(vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z), 0.0);
  return rgb / max(1.0 - light(rgb), 1e-3);
}
/** Reads between four pixels without the softness of a plain average. */
vec3 crisp(vec2 uv) {
  vec2 at = uv / uTexel;
  vec2 c = floor(at - 0.5) + 0.5;
  vec2 f = at - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 mid = (c + w2 / w12) * uTexel;
  vec2 low = (c - 1.0) * uTexel;
  vec2 high = (c + 2.0) * uTexel;
  vec4 sum = vec4(texture2D(tOld, mid).rgb, 1.0) * w12.x * w12.y;
  sum += vec4(texture2D(tOld, vec2(mid.x, low.y)).rgb, 1.0) * w12.x * w0.y;
  sum += vec4(texture2D(tOld, vec2(low.x, mid.y)).rgb, 1.0) * w0.x * w12.y;
  sum += vec4(texture2D(tOld, vec2(high.x, mid.y)).rgb, 1.0) * w3.x * w12.y;
  sum += vec4(texture2D(tOld, vec2(mid.x, high.y)).rgb, 1.0) * w12.x * w3.y;
  return max(sum.rgb / sum.w, 0.0);
}
void main() {
  vec4 seen = texture2D(tMap, vUv);
  vec3 now = toY(seen.rgb);
  float keep = uKeep * smoothstep(0.0, 0.9, seen.a);
  vec3 mean = now;
  vec3 square = now * now;
  float nearest = texture2D(tDepth, vUv).x;
  vec2 edge = vUv;
  for (int y = -1; y <= 1; y++)
    for (int x = -1; x <= 1; x++) {
      if (x == 0 && y == 0) continue;
      vec2 at = vUv + vec2(float(x), float(y)) * uTexel;
      vec3 c = toY(texture2D(tMap, at).rgb);
      mean += c;
      square += c * c;
      float z = texture2D(tDepth, at).x;
      if (z < nearest) { nearest = z; edge = at; }
    }
  mean /= 9.0;
  vec3 spread = sqrt(max(square / 9.0 - mean * mean, 0.0)) * 1.15 + 0.001;
  vec4 then = uBefore * vec4(edge * 2.0 - 1.0, nearest * 2.0 - 1.0, 1.0);
  vec2 old = then.xy / then.w * 0.5 + 0.5 + (vUv - edge);
  if (uKeep <= 0.0 || then.w <= 0.0 || any(lessThan(old, vec2(0.0))) || any(greaterThan(old, vec2(1.0)))) {
    gl_FragColor = vec4(fromY(now), 1.0);
    return;
  }
  vec3 was = toY(crisp(old));
  // Clips towards the middle of what surrounds the pixel now.
  vec3 off = was - mean;
  vec3 ratio = abs(off / spread);
  float most = max(ratio.x, max(ratio.y, ratio.z));
  if (most > 1.0) was = mean + off / most;
  gl_FragColor = vec4(fromY(mix(now, was, keep)), 1.0);
}`;

/** Smears the picture along the way the camera moved while the shutter was open. */
export const DRAG = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform mat4 uBefore;
uniform float uOpen;
uniform float uSpare;
${DEPTH}
void main() {
  float depth = texture2D(tDepth, vUv).x;
  vec4 then = uBefore * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec2 way = then.w > 0.0 ? (vUv - (then.xy / then.w * 0.5 + 0.5)) * uOpen : vec2(0.0);
  // Whoever the camera follows moves with it and stays sharp.
  way *= smoothstep(uSpare, uSpare + 1.5, metres(depth));
  float size = length(way);
  way *= min(1.0, 0.028 / max(size, 1e-5));
  vec3 sum = texture2D(tMap, vUv).rgb;
  float weight = 1.0;
  if (size > 0.0008) {
    float jitter = hash12(gl_FragCoord.xy) - 0.5;
    for (int i = -4; i <= 4; i++) {
      if (i == 0) continue;
      vec2 at = vUv + way * (float(i) + jitter) / 8.0;
      float w = step(uSpare, metres(texture2D(tDepth, at).x)) * step(0.0, at.x) * step(at.x, 1.0) * step(0.0, at.y) * step(at.y, 1.0);
      sum += texture2D(tMap, at).rgb * w;
      weight += w;
    }
  }
  gl_FragColor = vec4(sum / weight, 1.0);
}`;

/** Measures how bright the picture is, and gets used to it like an eye does. */
export const METER = `
uniform sampler2D tMap;
uniform sampler2D tOld;
uniform float uPace;
${LUMA}
void main() {
  float sum = 0.0;
  float weight = 0.0;
  for (int y = 0; y < 12; y++)
    for (int x = 0; x < 12; x++) {
      vec2 at = (vec2(float(x), float(y)) + 0.5) / 12.0;
      vec2 off = at - vec2(0.5, 0.45);
      float w = exp(-dot(off, off) * 5.0);
      sum += log(clamp(light(texture2D(tMap, at).rgb), 0.004, 12.0)) * w;
      weight += w;
    }
  float now = sum / weight;
  gl_FragColor = vec4(mix(texture2D(tOld, vec2(0.5)).r, now, uPace), 0.0, 0.0, 1.0);
}`;

/** Develops the picture like a photograph. */
export const FINISH = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform sampler2D tBloom;
uniform sampler2D tMeter;
uniform float uExposure;
uniform float uAdapt;
uniform vec3 uTint;
uniform float uSaturation;
uniform float uLift;
uniform float uTime;
${LUMA}
float hash12(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
void main() {
  vec3 color = texture2D(tMap, vUv).rgb;
  color += texture2D(tBloom, vUv).rgb * 0.055;
  // Half way to an even picture: noon still looks bright and midnight dark.
  float used = clamp(exp((log(0.26) - texture2D(tMeter, vec2(0.5)).r) * uAdapt), 0.58, 1.7);
  color *= uExposure * used;
  // By the light of the moon eyes see little colour, and most of that is blue.
  float dim = light(color);
  color = mix(color, dim * vec3(0.8, 1.0, 1.32), smoothstep(0.11, 0.004, dim) * 0.7);
  color *= uTint;
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  color = gl_FragColor.rgb;
  float grey = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = max(vec3(0.0), mix(vec3(grey), color, uSaturation));
  color = color * (1.0 - uLift) + uLift;
  vec2 edge = vUv - 0.5;
  color *= 1.0 - dot(edge, edge) * 0.26;
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
  // A grain finer than one step of colour keeps skies from showing bands.
  gl_FragColor.rgb += (hash12(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 255.0;
}`;
