/* The 3D garage: plain WebGL2, no library and nothing to download. Cars, states and progress are a function of
   the replay time, so pausing, scrubbing and any playback speed always show the same scene.
   garage.js remains the simple renderer for low graphics or when WebGL2 is unavailable. */
const DECK = 18, WALL = 3, BAY_W = 3, ROW_Z = 5.9, LANE_Z = 0, ARRIVE = .06, LEAVE = .05;
const PAINTS = [[.93, .94, .94], [.60, .64, .66], [.20, .24, .27], [.24, .36, .47], [.80, .77, .70], [.34, .40, .42], [.74, .79, .80], [.10, .13, .15]];
const STATE_RGB = { Charging: [.02, .66, .53], Waiting: [.90, .58, .14], Complete: [.42, .66, .58], Short: [.80, .32, .24] };
const paintOf = id => PAINTS[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % PAINTS.length];
const stateKey = state => state.includes('unmet') ? 'Short' : state.includes('complete') ? 'Complete' : state;
const bayPlace = slot => ({ x: -13.5 + 1.5 + BAY_W * (slot % 9), z: slot < 9 ? -ROW_Z : ROW_Z, yaw: slot < 9 ? 0 : Math.PI });

/* Where a car is at a given time. Arriving: drive past the bay, then reverse in. Leaving: pull out and drive off. */
function carPose(car, time, slot) {
  const home = bayPlace(slot), ease = t => t * t * (3 - 2 * t);
  if (time >= car.arr && time < car.dep) return { ...home, roll: 0, parked: true };
  const arc = (t, from, to) => {
    const a = (1 - t) ** 2, b = 2 * t * (1 - t), c = t * t, corner = [home.x, LANE_Z];
    return { x: a * from[0] + b * corner[0] + c * to[0], z: a * from[1] + b * corner[1] + c * to[1], dx: 2 * (1 - t) * (corner[0] - from[0]) + 2 * t * (to[0] - corner[0]), dz: 2 * (1 - t) * (corner[1] - from[1]) + 2 * t * (to[1] - corner[1]) };
  };
  const turn = Math.max(home.x - 5, -15.2);
  if (time >= car.arr - ARRIVE && time < car.arr) {
    const t = (time - car.arr + ARRIVE) / ARRIVE;
    if (t < .5) { const x = 18 + (turn - 18) * ease(t * 2); return { x, z: LANE_Z, yaw: -Math.PI / 2, roll: (18 - x) / .345 }; }
    const p = arc(ease(t * 2 - 1), [turn, LANE_Z], [home.x, home.z]);
    return { x: p.x, z: p.z, yaw: Math.atan2(-p.dx, -p.dz), roll: -t * 30 };
  }
  if (time >= car.dep && time < car.dep + LEAVE) {
    const t = (time - car.dep) / LEAVE;
    if (t < .55) { const p = arc(ease(t / .55), [home.x, home.z], [turn, LANE_Z]); return { x: p.x, z: p.z, yaw: Math.atan2(p.dx, p.dz), roll: t * 40 }; }
    const u = (t - .55) / .45;
    return { x: turn + (-19 - turn) * u * u, z: LANE_Z, yaw: -Math.PI / 2, roll: 22 + u * 60 };
  }
  return null;
}

/* ---------- Matrices, column major ---------- */
const M4 = {
  mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  },
  persp(fov, aspect, n, f) { const s = 1 / Math.tan(fov / 2); return new Float32Array([s / aspect, 0, 0, 0, 0, s, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]); },
  ortho(w, h, n, f) { return new Float32Array([1 / w, 0, 0, 0, 0, 1 / h, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1]); },
  look(eye, at) {
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], unit = v => { const l = Math.hypot(...v); return v.map(c => c / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const z = unit(sub(eye, at)), x = unit(cross(Math.abs(z[1]) > .999 ? [0, 0, -1] : [0, 1, 0], z)), y = cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  },
  place(x, z, yaw, flip = 1) { const c = Math.cos(yaw), s = Math.sin(yaw); return new Float32Array([c, 0, -s, 0, 0, flip, 0, 0, s, 0, c, 0, x, 0, z, 1]); },
  invert(m) {
    const a = Array.from(m), o = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    for (let i = 0; i < 4; i++) {
      let p = i;
      for (let r = i + 1; r < 4; r++) if (Math.abs(a[i * 4 + r]) > Math.abs(a[i * 4 + p])) p = r;
      for (let c = 0; c < 4; c++) { [a[c * 4 + i], a[c * 4 + p]] = [a[c * 4 + p], a[c * 4 + i]]; [o[c * 4 + i], o[c * 4 + p]] = [o[c * 4 + p], o[c * 4 + i]]; }
      const d = a[i * 4 + i];
      for (let c = 0; c < 4; c++) { a[c * 4 + i] /= d; o[c * 4 + i] /= d; }
      for (let r = 0; r < 4; r++) if (r !== i) { const k = a[i * 4 + r]; for (let c = 0; c < 4; c++) { a[c * 4 + r] -= k * a[c * 4 + i]; o[c * 4 + r] -= k * o[c * 4 + i]; } }
    }
    return o;
  }
};

/* ---------- Geometry. Tag = [part, u, v, extra] tells the shader which material a point belongs to ---------- */
const PART = { body: 0, cabin: 1, wheel: 2, dark: 3, trim: 4, charger: 10, light: 11, cable: 20, wall: 30 };
// Monotone cubic through control points: smooth body lines without overshoot.
function spline(points) {
  const n = points.length, s = range(n - 1).map(i => (points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0])), m = points.map((_, i) => i === 0 ? s[0] : i === n - 1 ? s[n - 2] : s[i - 1] * s[i] <= 0 ? 0 : 2 / (1 / s[i - 1] + 1 / s[i]));
  return x => {
    let i = 0;
    while (i < n - 2 && x > points[i + 1][0]) i++;
    const [x0, y0] = points[i], [x1, y1] = points[i + 1], h = x1 - x0, t = clamp((x - x0) / h, 0, 1), t2 = t * t, t3 = t2 * t;
    return y0 * (2 * t3 - 3 * t2 + 1) + h * m[i] * (t3 - 2 * t2 + t) + y1 * (3 * t2 - 2 * t3) + h * m[i + 1] * (t3 - t2);
  };
}
function shape() {
  const v = [], idx = [];
  return {
    v, idx,
    // A sheet of rows × columns with smooth normals. `closed` joins the last column to the first.
    sheet(rows, tag, { closed = false, flip = false } = {}) {
      const R = rows.length, C = rows[0].length, first = v.length / 10, at = (r, c) => rows[clamp(r, 0, R - 1)][closed ? (c + C) % C : clamp(c, 0, C - 1)];
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        const a = at(r - 1, c), b = at(r + 1, c), d = at(r, c - 1), e = at(r, c + 1), u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [e[0] - d[0], e[1] - d[1], e[2] - d[2]];
        let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const l = Math.hypot(...n) || 1, k = flip ? -1 : 1;
        n = n.map(q => k * q / l);
        const p = at(r, c), t = tag(r, c, p);
        v.push(p[0], p[1], p[2], n[0], n[1], n[2], t[0], t[1] ?? 0, t[2] ?? 0, t[3] ?? 0);
      }
      for (let r = 0; r < R - 1; r++) for (let c = 0; c < (closed ? C : C - 1); c++) {
        const a = first + r * C + c, b = first + r * C + (c + 1) % C, d = a + C, e = b + C;
        flip ? idx.push(a, b, d, b, e, d) : idx.push(a, d, b, b, d, e);
      }
    },
    face(points, n, tag) {
      const first = v.length / 10;
      for (const p of points) v.push(...p, ...n, tag[0], tag[1] ?? 0, tag[2] ?? 0, tag[3] ?? 0);
      for (let i = 2; i < points.length; i++) idx.push(first, first + i - 1, first + i);
    },
    box(x0, x1, y0, y1, z0, z1, tag) {
      this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], tag);
      this.face([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], tag);
      this.face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], tag);
      this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], tag);
      this.face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], tag);
    }
  };
}
// Car space: nose toward +z, up +y, 4.9 m long. The side of the body rises over each wheel, so arches are real openings.
function carShape() {
  const s = shape(), axles = [-1.45, 1.47], arch = .405, hub = .345,
    wide = spline([[-2.45, .66], [-2.38, .80], [-2.15, .895], [-1.45, .955], [-.6, .93], [.4, .925], [1.45, .945], [1.95, .895], [2.22, .79], [2.38, .64], [2.46, .46]]),
    tall = spline([[-2.45, .78], [-2.39, .92], [-2.2, .975], [-1.6, .985], [-.9, .955], [0, .925], [.9, .90], [1.4, .855], [1.9, .765], [2.2, .675], [2.38, .585], [2.46, .50]]),
    low = spline([[-2.45, .46], [-2.37, .34], [-2.05, .22], [-1.6, .175], [1.6, .175], [2.1, .19], [2.36, .25], [2.46, .34]]),
    side = spline([[0, .845], [.018, .895], [.05, .935], [.1, .962], [.18, .984], [.33, 1], [.5, .992], [.65, .965], [.8, .925]]),
    zs = new Set(range(43).map(i => +(.005 - 2.455 * Math.cos(Math.PI * i / 42)).toFixed(4)));
  for (const a of axles) for (const d of [.406, .4049, .396, .375, .335, .28, .21, .14, .07, 0]) { zs.add(+(a - d).toFixed(4)); zs.add(+(a + d).toFixed(4)); }
  const stations = [...zs].sort((a, b) => a - b), rings = stations.map(z => {
    const w = wide(z), h = tall(z);
    let b = low(z);
    for (const a of axles) if (Math.abs(z - a) < arch) b = Math.max(b, hub + Math.sqrt(arch * arch - (z - a) ** 2));
    const edge = w * side(h - b), right = [[edge * .72, b], [edge * .985, b + .003]];
    for (const f of [.07, .2, .38, .56, .72, .84, .93, 1]) { const y = b + (h - b) * f; right.push([w * side(h - y), y]); }
    right.push([w * .62, h + .021], [w * .32, h + .034]);
    return [[0, b, z], ...right.map(([x, y]) => [x, y, z]), [0, h + .038, z], ...right.reverse().map(([x, y]) => [-x, y, z])];
  });
  s.sheet(rings, () => [PART.body], { closed: true, flip: true });
  for (const [ring, n] of [[rings[0], -1], [rings.at(-1), 1]]) { const pts = n > 0 ? ring : [...ring].reverse(); s.face(pts, [0, 0, n], [PART.body]); }
  const roof = spline([[-2.22, .985], [-2.0, 1.06], [-1.7, 1.175], [-1.3, 1.305], [-.9, 1.385], [-.45, 1.405], [-.05, 1.365], [.25, 1.28], [.6, 1.12], [.95, .945], [1.1, .885]]),
    foot = spline([[-2.22, .60], [-1.6, .765], [-1, .82], [0, .835], [.6, .815], [1.1, .72]]), top = spline([[-2.22, .44], [-1.5, .53], [-.9, .565], [0, .57], [.6, .575], [1.1, .59]]),
    us = [-1, -.86, -.72, -.58, -.46, -.42, -.36, -.27, -.14, 0, .14, .27, .36, .42, .46, .58, .72, .86, 1], cabin = range(41).map(i => -2.22 + 3.32 * i / 40);
  s.sheet(cabin.map(z => us.map(u => {
    const a = Math.abs(u), base = tall(z) + .004, r = Math.max(roof(z), base + .002), t = (1 - a) / .58, k = a / .42;
    const x = a >= .42 ? foot(z) + (top(z) - foot(z)) * t + .028 * Math.sin(Math.PI * t) : top(z) * k, y = a >= .42 ? base + (r - .052 - base) * t : r - .052 * k ** 2.3,
      bow = .17 * (1 - (x / .85) ** 2) * clamp(z / .9, 0, 1) - .10 * (1 - (x / .75) ** 2) * clamp((-z - 1.2) / 1, 0, 1);
    return [Math.sign(u) * x, y, z + bow];
  })), (r, c) => [PART.cabin, us[c], cabin[r]]);
  for (const x of [-1, 1]) for (const z of axles) {
    const profile = [[.118, 0], [.112, .10], [.104, .205], [.118, .232], [.128, .25], [.124, .315], [.095, .343], [-.095, .343], [-.12, .31], [-.12, 0]];
    s.sheet(profile.map(([d, r]) => range(30).map(i => { const a = i / 30 * Math.PI * 2; return [x * (.80 + d), hub + r * Math.cos(a), z + r * Math.sin(a)]; })), (r, c) => [PART.wheel, profile[r][1], c / 30 * Math.PI * 2, x * z], { closed: true, flip: x < 0 });
    // Door mirrors share the loop because they come in the same left and right pair.
    if (z > 0) s.sheet(range(7).map(i => { const a = Math.PI * i / 6; return range(10).map(j => { const b = j / 10 * Math.PI * 2; return [x * (.985 + .115 * Math.cos(a)), 1.0 + .062 * Math.sin(a) * Math.cos(b), .70 + .05 * Math.sin(a) * Math.sin(b)]; }); }), () => [PART.trim], { closed: true, flip: x < 0 });
  }
  s.box(-.66, .66, .2, .6, -2.2, 1.95, [PART.dark]);
  return s;
}
const CHARGER = { x: 1.12, z: -2.80 }, PORT = [.945, .79, -1.80];
function chargerShape() {
  const s = shape(), outline = range(28).map(i => { const a = i / 28 * Math.PI * 2, c = Math.cos(a), d = Math.sin(a), e = .32; return [Math.sign(c) * Math.abs(c) ** e, Math.sign(d) * Math.abs(d) ** e]; }),
    ring = (k, y) => outline.map(([a, b]) => [CHARGER.x + a * .215 * k, y, CHARGER.z + b * .15 * k]);
  s.sheet([ring(1.06, 0), ring(1.06, .05), ring(1, .06), ring(1, .5), ring(1, 1), ring(1, 1.5), ring(.985, 1.53), ring(.95, 1.548)], (r, c, p) => [PART.charger, p[0] - CHARGER.x, p[1]], { closed: true });
  s.sheet([ring(.95, 1.548), ring(.955, 1.585), ring(.93, 1.60), ring(0, 1.606)], () => [PART.light], { closed: true });
  return s;
}
function tube(points, radius) {
  const s = shape(), P = t => { const k = 1 - t; return [0, 1, 2].map(i => k ** 3 * points[0][i] + 3 * k * k * t * points[1][i] + 3 * k * t * t * points[2][i] + t ** 3 * points[3][i]); }, n = 30;
  s.sheet(range(n + 1).map(i => {
    const t = i / n, a = P(Math.max(0, t - .01)), b = P(Math.min(1, t + .01)), c = P(t), d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d), f = d.map(v => v / l), side = Math.abs(f[1]) > .97 ? [1, 0, 0] : [f[2], 0, -f[0]], q = Math.hypot(...side), u = side.map(v => v / q), w = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]];
    return range(8).map(j => { const r = j / 8 * Math.PI * 2, x = radius * Math.cos(r), y = radius * Math.sin(r); return [c[0] + u[0] * x + w[0] * y, c[1] + u[1] * x + w[1] * y, c[2] + u[2] * x + w[2] * y]; });
  }), r => [PART.cable, r / n], { closed: true, flip: true });
  return s;
}

/* ---------- Shaders ---------- */
const GLSL_COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DShadow;
const vec3 L = vec3(-.40, .84, .365);
vec3 lin(vec3 c) { return c * c; }
// A studio ceiling with long soft lamps. Paint and glass reflect it, which is what makes the shapes readable.
vec3 env(vec3 r) {
  float up = r.y;
  vec3 c = mix(vec3(.44, .50, .49), vec3(.80, .86, .85), smoothstep(-.7, .0, up));
  c = mix(c, mix(vec3(.62, .70, .70), vec3(.93, .98, .97), smoothstep(.0, .55, up)), smoothstep(-.03, .05, up));
  c *= 1. - .38 * smoothstep(.20, .0, abs(up - .04));
  if (up > .04) { vec2 q = r.xz / up; float lamp = smoothstep(.19, .10, abs(fract(q.x * .42 + .5) - .5)) * smoothstep(3.6, 2.4, abs(q.y)); c += lamp * 1.15; }
  return c;
}
float shadowAt(sampler2DShadow map, vec4 p) {
  vec3 q = p.xyz / p.w * .5 + .5; float s = 0., t = 1. / float(textureSize(map, 0).x);
  if (q.x < 0. || q.x > 1. || q.y < 0. || q.y > 1.) return 1.;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) s += texture(map, vec3(q.xy + vec2(x, y) * t * 1.25, q.z));
  return s / 9.;
}
vec4 finish(vec3 c, float a) { c = c / (1. + max(c - .82, 0.) * .55); return vec4(sqrt(clamp(c, 0., 1.)) * a, a); }
`;
const VERT = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec4 aTag;
uniform mat4 uModel, uCam, uSun; out vec3 vPos, vLocal, vNor; out vec4 vTag, vSun;
void main() { vec4 w = uModel * vec4(aPos, 1.); vPos = w.xyz; vLocal = aPos; vNor = mat3(uModel) * aNor; vTag = aTag; vSun = uSun * vec4(w.xyz + vNor * .035, 1.); gl_Position = uCam * w; }`;
const FRAG_DEPTH = `#version 300 es
precision mediump float; void main() {}`;
const FRAG = GLSL_COMMON + `
in vec3 vPos, vLocal, vNor; in vec4 vTag, vSun; out vec4 color;
uniform vec3 uEye, uPaint, uGlow; uniform vec4 uMode; // flow, connected, time, wheel roll
uniform sampler2DShadow uShadow; uniform sampler2D uSign; uniform float uShade;
float aa(float edge, float v) { float w = fwidth(v) * .8 + 1e-5; return smoothstep(edge - w, edge + w, v); }
float band(float a, float b, float v) { return aa(a, v) * (1. - aa(b, v)); }
float seam(float at, float v) { float w = fwidth(v); return (1. - smoothstep(.004, .004 + w * 1.4, abs(v - at))) * clamp(.011 / w, 0., 1.); }
void main() {
  vec3 n = normalize(vNor), v = normalize(uEye - vPos), p = vLocal, base = lin(uPaint), glow = vec3(0.);
  if (dot(n, v) < 0. && vTag.x < 9.) n = -n;
  float part = floor(vTag.x + .5), gloss = .5, coat = 1., metal = .35, ax = abs(p.x), nz = vNor.y;
  if (part == 0.) {
    float dark = 1. - aa(.268, p.y);
    dark = max(dark, aa(2.24, p.z) * band(.275, .415, p.y) * (1. - aa(.56, ax)));
    dark = max(dark, (1. - aa(-2.26, p.z)) * (1. - aa(.44, p.y)));
    float sides = aa(.80, ax) * band(.31, tall(1.), p.y);
    float lamp = aa(1.93, p.z) * aa(.44, ax) * band(.602, .666, p.y + (p.z - 2.12) * .13 - (ax - .6) * .08);
    float tail = (1. - aa(-2.335, p.z)) * band(.812, .858, p.y);
    float lines = max(seam(.86, p.z), max(seam(-.30, p.z), seam(-1.12, p.z))) * aa(.80, ax) * band(.33, .885, p.y);
    float handle = aa(.86, ax) * band(.782, .800, p.y) * max(band(-.19, -.02, p.z), band(-1.03, -.86, p.z));
    base = mix(base, base * .22, lines * .8); base = mix(base, vec3(.020, .026, .028), max(dark, handle * .7));
    metal *= 1. - dark; coat *= 1. - dark * .75;
    float port = length(vec2(p.z + 1.80, p.y - .79));
    if (p.x > .6) { float ring = 1. - smoothstep(.012, .03, abs(port - .075)); base = mix(base, vec3(.02), 1. - aa(.07, port)); glow += uGlow * ring * uMode.y * 1.3; }
    base = mix(base, vec3(.03), max(lamp, tail)); glow += vec3(1.05, 1.08, 1.06) * lamp + vec3(.78, .05, .035) * tail;
  } else if (part == 1.) {
    float a = abs(vTag.y), z = vTag.z, pillar = mix(.05, 1.02, clamp((a - .36) / .64, 0., 1.));
    float front = aa(pillar + .035, z) * (1. - aa(1.01, z));
    float sideGlass = band(.45, .955, a) * (1. - aa(pillar - .055, z)) * aa(-1.72 + (a - .45) * .55, z);
    float back = (1. - aa(.38 , a)) * band(-2.05, -1.02, z);
    float glass = max(max(front, sideGlass), back), post = band(.45, .955, a) * band(-.335, -.275, z);
    base = mix(base, vec3(.012, .018, .021), glass); metal *= 1. - glass; gloss = mix(.5, 1., glass);
    base = mix(base, vec3(.004), post * glass * .8);
    float rim = band(.42, .45, a) + band(.955, .985, a); base = mix(base, vec3(.02), rim * (1. - glass) * .5);
  } else if (part == 2.) {
    float r = vTag.y, a = vTag.z * sign(vTag.w) - uMode.w, spoke = abs(fract(a / 6.2831853 * 5.) - .5) * 2.;
    float rimMask = 1. - aa(.236, r), arm = aa(.60 - r * .9, spoke);
    vec3 alloy = vec3(.42, .46, .47);
    base = mix(vec3(.012, .014, .015), mix(vec3(.02), alloy, max(max(arm, aa(.212, r)), 1. - aa(.055, r))), rimMask);
    metal = rimMask * .5; coat = rimMask * .5;
  } else if (part == 3.) { base = vec3(.010, .012, .013); coat = 0.; metal = 0.; }
  else if (part == 4.) { base = mix(base, vec3(.02), .0); }
  else if (part == 10.) {
    base = lin(vec3(.955, .97, .965)); metal = 0.; coat = .7;
    float face = step(.5, vNor.z) , u = vTag.y, y = vTag.z, screen = band(-.135, .135, u) * band(.52, 1.30, y) * face;
    base = mix(base, vec3(.018, .03, .032), screen);
    float ledge = band(-.135, .135, u) * band(1.365, 1.395, y) * face, bar = band(-.09, .09, u) * band(.60, .625, y) * face;
    vec2 q = vec2(u, y - 1.02) / .085; float bolt = step(abs(q.x + q.y * .38) + abs(q.y) * .38, .42) * step(abs(q.y), 1.) * face;
    glow += uGlow * (ledge * 1.25 + bar * .8 + bolt * .9);
  } else if (part == 11.) { base = uGlow * .5; glow += uGlow * .75; metal = 0.; coat = .3; }
  else if (part == 20.) {
    base = vec3(.02, .035, .035); metal = 0.; coat = .5;
    float f = fract(vTag.y * 2.2 - uMode.z * .9), pulse = smoothstep(.0, .12, f) * smoothstep(.62, .12, f);
    glow += uGlow * uMode.x * (.32 + 1.5 * pulse);
  } else if (part == 30.) {
    base = lin(vec3(.925, .945, .94)); metal = 0.; coat = .12;
    if (vNor.z > .5) { vec4 s = texture(uSign, vec2(vTag.y, vTag.z)); base = mix(base, s.rgb / max(s.a, .001) * s.rgb / max(s.a, .001), s.a); glow += vec3(.05, .62, .50) * band(2.90, 2.94, p.y) * .75; }
  }
  float ndl = max(dot(n, L), 0.), ndv = max(dot(n, v), 0.), sun = ndl > 0. ? shadowAt(uShadow, vSun) * ndl : 0.;
  vec3 h = normalize(L + v), sky = mix(vec3(.40, .44, .43), vec3(.70, .75, .74), n.y * .5 + .5);
  float under = part < 9. ? smoothstep(-.05, .55, p.y) * .75 + .25 : 1.;
  vec3 c = base * (sky * under + vec3(1.05, 1.02, .97) * sun * .92);
  float f = .045 + .955 * pow(1. - ndv, 5.);
  vec3 mirror = env(reflect(-v, n)) * under;
  c = mix(c, mirror, clamp(f * coat * mix(.75, 1.25, gloss), 0., .92));
  c += base * mirror * metal * .55 + vec3(1.) * pow(max(dot(n, h), 0.), 260.) * sun * coat * 1.6 + base * pow(max(dot(n, h), 0.), 26.) * sun * metal * .5;
  float fade = 1. - smoothstep(14.6, 17.2, abs(vPos.x));
  color = finish(c * uShade + glow, fade);
}`.replace('tall(1.)', '.90');
const VERT_FLOOR = `#version 300 es
layout(location=0) in vec3 aPos; uniform mat4 uCam, uSun; out vec3 vPos; out vec4 vSun; out vec4 vClip;
void main() { vPos = aPos; vSun = uSun * vec4(aPos, 1.); gl_Position = vClip = uCam * vec4(aPos, 1.); }`;
const FRAG_FLOOR = GLSL_COMMON + `
in vec3 vPos; in vec4 vSun, vClip; out vec4 color;
uniform vec3 uEye; uniform vec4 uTint[18], uBay[18], uMove[4]; uniform vec2 uFeed; uniform float uTime, uMirror; uniform int uCount;
uniform sampler2D uLabels, uReflect; uniform sampler2DShadow uShadow;
float box(vec2 p, vec2 b, float r) { vec2 d = abs(p) - b + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
float aa(float edge, float v) { float w = fwidth(v) * .8 + 1e-5; return smoothstep(edge - w, edge + w, v); }
void main() {
  vec2 p = vPos.xz; float az = abs(p.y), gx = (p.x + 13.5) / 3.; vec3 glow = vec3(0.);
  vec3 c = lin(vec3(.835, .868, .862)); float shade = 1.;
  vec2 tile = abs(fract(p / 4.5 + vec2(.5, .25)) - .5) * 4.5; c *= 1. - .05 * (1. - smoothstep(.0, .035, min(tile.x, tile.y)));
  float lane = 1. - aa(3.18, az); c = mix(c, lin(vec3(.80, .838, .832)), lane * .7);
  bool inside = gx >= 0. && gx < 9. && az > 3.0 && az < 8.62; int i = int(floor(gx)) + (p.y > 0. ? 9 : 0);
  if (inside && i < uCount) {
    vec2 q = vec2((fract(gx) - .5) * 3., az - 5.9); vec4 t = uTint[i], b = uBay[i];
    float d = box(q, vec2(1.30, 2.56), .16);
    c = mix(c, t.rgb * t.rgb, t.a * .30 * (1. - smoothstep(-1.1, .02, d) * .35) * (1. - aa(.0, d)));
    glow += t.rgb * t.rgb * t.a * .20 * (1. - smoothstep(.0, .22, abs(d)));
    vec2 g = q - vec2(0., -2.40); float track = 1. - aa(0., box(g, vec2(1.12, .085), .085));
    if (b.y > .5) { c = mix(c, vec3(.62, .68, .67), track * .85); float full = 1. - aa(0., box(g + vec2(1.12 * (1. - b.x), 0.), vec2(max(1.12 * b.x, .02), .085), .085)); c = mix(c, t.rgb * t.rgb * .92, full); glow += t.rgb * t.rgb * full * .20; }
    float ring = 1. - smoothstep(.025, .055 + fwidth(d), abs(d + .03)); c = mix(c, vec3(.0, .23, .20), ring * max(b.z, b.w * .45)); glow += vec3(.0, .30, .25) * b.z * (1. - smoothstep(.0, .30, abs(d))) * .35;
    float under = 1. - smoothstep(-.42, .40, box(q, vec2(.94, 2.38), .35)); shade *= 1. - .62 * under * step(.5, b.y) * step(b.y, 1.5);
  }
  if (gx > -.02 && gx < 9.02 && az > 3.2 && az < 8.62) { float s = abs(fract(gx + .5) - .5) * 3.; c = mix(c, vec3(.96), 1. - aa(.045, s)); }
  for (int k = 0; k < 4; k++) if (uMove[k].z != 0. || uMove[k].w != 0.) { vec2 r = p - uMove[k].xy, q = vec2(r.x * uMove[k].w - r.y * uMove[k].z, r.x * uMove[k].z + r.y * uMove[k].w); shade *= 1. - .62 * (1. - smoothstep(-.42, .40, box(q, vec2(.94, 2.38), .35))); }
  // A portrait has no bays and therefore no floor text either.
  vec2 uv = vec2((p.x + 14.) / 28., (p.y + 10.) / 20.); if (uCount > 0 && uv.x > 0. && uv.x < 1. && uv.y > 0. && uv.y < 1.) { vec4 s = texture(uLabels, vec2(uv.x, uv.y * .9140625)); c = mix(c, s.rgb / max(s.a, .001) * s.rgb / max(s.a, .001), s.a); }
  float feed = p.y < 0. ? uFeed.x : uFeed.y, wire = 1. - aa(.028, abs(az - 9.12));
  if (p.x > -13.9 && p.x < 13.9) { c = mix(c, vec3(.55, .62, .61), wire * .9); if (p.x < feed) { float f = fract(p.x * .42 - uTime * .55), run = smoothstep(.0, .2, f) * smoothstep(.75, .2, f); glow += vec3(.02, .52, .42) * (1. - smoothstep(.0, .11, abs(az - 9.12))) * (.35 + 1.1 * run); } }
  float sun = shadowAt(uShadow, vSun); vec3 v = normalize(uEye - vPos);
  c *= (vec3(.60, .64, .635) + vec3(.44, .425, .405) * sun) * shade;
  if (uMirror > .5) {
    vec2 s = vClip.xy / vClip.w * .5 + .5; vec4 r = textureLod(uReflect, s, 1.2) * .5 + textureLod(uReflect, s + vec2(.0, .004), 2.4) * .5;
    float f = .13 + .62 * pow(1. - max(v.y, 0.), 3.); c = mix(c, r.rgb * r.rgb, r.a * f * .8);
  }
  float fade = 1. - smoothstep(.0, 6.2, length(max(abs(p) - vec2(13.9, 9.2), 0.)));
  color = finish(c + glow, fade * fade);
}`;

/* ---------- Engine ---------- */
function garage3d(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  if (!gl) return null;
  const SHADOW = 2048, compile = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'Shader did not compile');
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'Shader did not link');
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const name = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  };
  const upload = s => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(s.v), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(s.idx), gl.STATIC_DRAW);
    [[3, 0], [3, 12], [4, 24]].forEach(([n, at], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 40, at); });
    gl.bindVertexArray(null);
    return { vao, n: s.idx.length };
  };
  let main, depth, floor, mesh, shadowTex, shadowBuffer, labels, mirror, labelKey = '';
  function build() {
    main = compile(VERT, FRAG);
    depth = compile(VERT, FRAG_DEPTH);
    floor = compile(VERT_FLOOR, FRAG_FLOOR);
    const wall = shape(), ground = shape(), rest = tube([[CHARGER.x + .20, 1.12, CHARGER.z + .04], [CHARGER.x + .42, .22, CHARGER.z + .06], [CHARGER.x + .34, .10, CHARGER.z + .10], [CHARGER.x + .215, .80, CHARGER.z + .08]], .026),
      line = tube([[CHARGER.x + .20, 1.12, CHARGER.z + .04], [CHARGER.x + .46, .05, CHARGER.z + .22], [PORT[0] + .62, .02, PORT[2] - .05], PORT], .030);
    wall.box(-14, 14, 0, WALL, -9.95, -9.62, [PART.wall]);
    // The sign fills the upper part of the wall, above the chargers.
    for (let i = 0; i < 4; i++) { wall.v[i * 10 + 7] = (wall.v[i * 10] + 14) / 28; wall.v[i * 10 + 8] = 1 - .0859375 * (wall.v[i * 10 + 1] - WALL + 1.88) / 1.88; }
    ground.face([[-22, 0, -17], [-22, 0, 17], [22, 0, 17], [22, 0, -17]], [0, 1, 0], [0]);
    mesh = { car: upload(carShape()), charger: upload(chargerShape()), line: upload(line), rest: upload(rest), wall: upload(wall), floor: upload(ground) };
    shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, shadowTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    shadowBuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    labels = gl.createTexture();
    mirror = null;
    labelKey = '';
  }
  // Bay numbers, driving direction and the wall sign, drawn once per deck.
  function paintLabels(deck, count) {
    const key = deck + '/' + count;
    if (key === labelKey) return;
    labelKey = key;
    const c = document.createElement('canvas'), k = 2048 / 28;
    c.width = 2048;
    c.height = 2048 * .78125;
    const g = c.getContext('2d'), rows = c.height * .9140625, X = x => (x + 14) * k, Z = z => (z + 10) / 20 * rows;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let i = 0; i < DECK && deck * DECK + i < count; i++) {
      const { x } = bayPlace(i);
      g.font = '600 ' + .62 * k + 'px "Segoe UI Variable Display", "Segoe UI", sans-serif';
      g.fillStyle = 'rgba(62,92,92,.86)';
      g.fillText(String(deck * DECK + i + 1).padStart(2, '0'), X(x), Z(i < 9 ? -2.62 : 9.62));
    }
    g.fillStyle = 'rgba(255,255,255,.85)';
    for (const x of [-10.5, -4.5, 1.5, 7.5]) {
      g.fillRect(X(x), Z(-.045), 1.5 * k, .09 * rows / 20);
      g.beginPath(); g.moveTo(X(x - .5), Z(0)); g.lineTo(X(x + .02), Z(-.26)); g.lineTo(X(x + .02), Z(.26)); g.fill();
    }
    const y = rows + (c.height - rows) * .56;
    g.textAlign = 'left';
    g.font = '700 ' + .72 * k + 'px "Segoe UI Variable Display", "Segoe UI", sans-serif';
    g.fillStyle = '#23454a';
    g.fillText('Caltech Garage 01', X(-13.2), y);
    g.font = '600 ' + .54 * k + 'px "Segoe UI Variable Display", "Segoe UI", sans-serif';
    g.fillStyle = '#00796c';
    g.fillText('Bays ' + (deck * DECK + 1) + ' to ' + Math.min(count, deck * DECK + DECK), X(-6.3), y + 1);
    gl.bindTexture(gl.TEXTURE_2D, labels);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  }
  function mirrorTarget(w, h) {
    if (mirror?.w === w && mirror.h === h) return mirror;
    if (mirror) { gl.deleteTexture(mirror.tex); gl.deleteRenderbuffer(mirror.rb); gl.deleteFramebuffer(mirror.fb); }
    const tex = gl.createTexture(), rb = gl.createRenderbuffer(), fb = gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(w, h))) + 1, gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    gl.activeTexture(gl.TEXTURE0);
    return mirror = { tex, rb, fb, w, h };
  }

  /* Camera: an orbit around a target, always in front of the back wall. `left`, `right`, `top` and `bottom` are the
     pixels covered by the controls, the inspector and the counters. The picture is centred in what is left. */
  const FOV = .46, home = { az: -.27, el: .53, zoom: 1, x: 0, y: .2, z: .1 };
  let cam = { ...home, left: 0, right: 0, top: 0, bottom: 0, dist: 40 }, goal = { ...cam }, W = 1, Hh = 1, matrix, eye, inverse, lastStep = 0, level = 2, slow = 0, frames = 0, lost = false;
  const viewOf = (c, ratio, fov = FOV) => {
    const d = c.dist / c.zoom, e = [c.x + d * Math.sin(c.az) * Math.cos(c.el), c.y + d * Math.sin(c.el), c.z + d * Math.cos(c.az) * Math.cos(c.el)], p = M4.persp(fov, ratio, .5, 160);
    p[8] = ((c.right ?? 0) - (c.left ?? 0)) / W;
    p[9] = ((c.top ?? 0) - (c.bottom ?? 0)) / Hh;
    return { eye: e, m: M4.mul(p, M4.look(e, [c.x, c.y, c.z])) };
  };
  const project = (m, x, y, z) => { const w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, w]; };
  // The closest distance from which the whole deck fits into the free part of the canvas.
  function fit({ left, right, top, bottom }) {
    let near = 12, far = 200;
    for (let i = 0; i < 24; i++) {
      const dist = (near + far) / 2, { m } = viewOf({ ...home, left, right, top, bottom, dist }, W / Hh);
      const all = [[-13.6, 0, 9.7], [13.6, 0, 9.7], [-13.6, 0, -8.8], [13.6, 0, -8.8], [-13.6, WALL, -9.6], [13.6, WALL, -9.6]].every(p => {
        const [x, y] = project(m, ...p);
        return x > -.99 + 2 * left / W && x < .99 - 2 * right / W && y > -.99 + 2 * bottom / Hh && y < .99 - 2 * top / Hh;
      });
      if (all) far = dist; else near = dist;
    }
    return far;
  }
  function drawObjects(program, scene, cam4, flip) {
    const { p, u } = program, full = program === main, model = (x, z, yaw) => flip ? M4.mul(M4.place(0, 0, 0, -1), M4.place(x, z, yaw)) : M4.place(x, z, yaw);
    gl.useProgram(p);
    gl.uniformMatrix4fv(u.uCam, false, cam4);
    const go = (part, matrix4, paint, glow, mode) => {
      gl.uniformMatrix4fv(u.uModel, false, matrix4);
      if (full) {
        gl.uniform3fv(u.uPaint, paint ?? [.9, .9, .9]);
        gl.uniform3fv(u.uGlow, glow ?? [0, 0, 0]);
        gl.uniform4fv(u.uMode, mode ?? [0, 0, 0, 0]);
      }
      gl.bindVertexArray(part.vao);
      gl.drawElements(gl.TRIANGLES, part.n, gl.UNSIGNED_SHORT, 0);
    };
    if (full) {
      gl.uniformMatrix4fv(u.uSun, false, scene.sun);
      gl.uniform3fv(u.uEye, flip ? [scene.eye[0], -scene.eye[1], scene.eye[2]] : scene.eye);
      gl.uniform1f(u.uShade, 1);
      gl.uniform1i(u.uShadow, 0);
      gl.uniform1i(u.uSign, 1);
    }
    if (scene.wall && full) go(mesh.wall, model(0, 0, 0));
    for (const slot of scene.slots) {
      const at = bayPlace(slot.i), m = model(at.x, at.z, at.yaw), glow = slot.glow ?? [.45, .60, .57];
      go(mesh.charger, m, null, glow.map(c => c * (slot.glow ? 1 : .4)));
      go(slot.plugged ? mesh.line : mesh.rest, m, null, glow, [slot.flow ? 1 : 0, 0, scene.pulse, 0]);
    }
    for (const c of scene.cars) go(mesh.car, model(c.x, c.z, c.yaw), c.paint, c.glow, [0, c.parked ? 1 : 0, scene.pulse, c.roll]);
    gl.bindVertexArray(null);
  }
  function passes(scene, view, w, h, reflect) {
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    // 1. Shadows
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBuffer);
    gl.viewport(0, 0, SHADOW, SHADOW);
    gl.colorMask(false, false, false, false);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(2, 4);
    drawObjects(depth, scene, scene.sun, false);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.colorMask(true, true, true, true);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, labels);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, shadowTex);
    gl.clearColor(0, 0, 0, 0);
    // 2. Mirror image for the polished floor
    if (reflect) {
      const t = mirrorTarget(Math.max(2, w >> 1), Math.max(2, h >> 1));
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
      gl.viewport(0, 0, t.w, t.h);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.frontFace(gl.CW);
      drawObjects(main, scene, view.m, true);
      gl.frontFace(gl.CCW);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.activeTexture(gl.TEXTURE0);
    }
    // 3. The picture itself
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const { p, u } = floor;
    gl.useProgram(p);
    gl.uniformMatrix4fv(u.uCam, false, view.m);
    gl.uniformMatrix4fv(u.uSun, false, scene.sun);
    gl.uniform3fv(u.uEye, view.eye);
    gl.uniform4fv(u.uTint, scene.tint);
    gl.uniform4fv(u.uBay, scene.bay);
    gl.uniform4fv(u.uMove, scene.move);
    gl.uniform2fv(u.uFeed, scene.feed);
    gl.uniform1f(u.uTime, scene.pulse);
    gl.uniform1f(u.uMirror, reflect ? 1 : 0);
    gl.uniform1i(u.uCount, scene.count);
    gl.uniform1i(u.uShadow, 0);
    gl.uniform1i(u.uLabels, 1);
    gl.uniform1i(u.uReflect, 2);
    gl.bindVertexArray(mesh.floor.vao);
    gl.drawElements(gl.TRIANGLES, mesh.floor.n, gl.UNSIGNED_SHORT, 0);
    drawObjects(main, scene, view.m, false);
  }
  const sunFor = (x, z, half) => { const L = [-.40, .84, .365], d = 30; return M4.mul(M4.ortho(half, half, 1, 62), M4.look([x + L[0] * d, L[1] * d, z + L[2] * d], [x, 0, z])); };
  const flat = rows => new Float32Array(rows.flat());

  build();
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; api.onLost?.(); });
  canvas.addEventListener('webglcontextrestored', () => { build(); lost = false; api.onRestored?.(); });

  let last = null;
  const api = {
    canvas, onLost: null, onRestored: null,
    get lost() { return lost; },
    get camera() { return { ...goal }; },
    get moving() { return Object.keys(goal).some(k => Math.abs(goal[k] - cam[k]) > .0008); },
    get quality() { return level; },
    size() {
      const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(devicePixelRatio || 1, level === 2 ? 2 : level === 1 ? 1.25 : 1);
      if (!w || !h) return false;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      if (W !== w || Hh !== h) { W = w; Hh = h; goal.dist = cam.dist = fit(goal); }
      return true;
    },
    // Tell the camera how much of the canvas is covered on each side.
    room(sides) {
      if (!api.size() || Object.keys(sides).every(k => goal[k] === sides[k])) return;
      Object.assign(goal, sides);
      goal.dist = fit(goal);
    },
    // Move the camera a little closer to its goal. Returns true while it is still travelling.
    step(now, instant) {
      const k = instant ? 1 : 1 - Math.exp(-Math.min(60, now - lastStep) / 95);
      lastStep = now;
      for (const key in goal) cam[key] += (goal[key] - cam[key]) * k;
      if (!api.moving) cam = { ...goal };
      return api.moving;
    },
    orbit(da, de) { goal.az = clamp(goal.az + da, -1.25, 1.25); goal.el = clamp(goal.el + de, .16, 1.45); },
    zoom(k) { goal.zoom = clamp(goal.zoom * k, .85, 6.5); if (goal.zoom <= 1.02) Object.assign(goal, { x: home.x, y: home.y, z: home.z }); },
    get zoomed() { return goal.zoom > 1.6; },
    view(name, bay) {
      if (name === 'deck') Object.assign(goal, home);
      else if (name === 'top') Object.assign(goal, home, { az: 0, el: 1.42, z: .5, zoom: .93 });
      else { const p = bayPlace(bay % DECK); Object.assign(goal, { az: bay % DECK < 9 ? .50 : -.55, el: .30, zoom: 4.6, x: p.x + .2, y: .62, z: p.z + (bay % DECK < 9 ? .4 : -.2) }); }
    },
    aim(bay) { if (goal.zoom > 1.6) { const p = bayPlace(bay % DECK); goal.x = p.x; goal.z = p.z; } },
    draw({ time, pulse, deck, count, cars, selected, hover, motion }) {
      if (lost || !api.size()) return false;
      paintLabels(deck, count);
      const slots = range(Math.min(DECK, count - deck * DECK)).map(i => ({ i, glow: null, plugged: false, flow: false })), tint = range(DECK).map(() => [0, 0, 0, 0]), bay = range(DECK).map(i => [0, 0, deck * DECK + i === selected ? 1 : 0, deck * DECK + i === hover ? 1 : 0]), out = [], move = [], feed = [-99, -99];
      for (const c of cars) {
        if (Math.floor(c.bay / DECK) !== deck) continue;
        const i = c.bay % DECK, pose = carPose(c, time, i);
        if (!pose || (!motion && !pose.parked)) continue;
        const key = stateKey(c.s.state), glow = STATE_RGB[key] ?? null;
        if (pose.parked) {
          // Records can overlap on one station. Show one car and let the inspector list the others.
          if (slots[i].plugged && !c.preferred) continue;
          if (slots[i].plugged) out.splice(out.findIndex(o => o.slot === i), 1);
          Object.assign(slots[i], { glow, plugged: true, flow: key === 'Charging' });
          tint[i] = [...glow, 1];
          bay[i][0] = c.s.progress / 100;
          bay[i][1] = 1;
          if (key === 'Charging') feed[i < 9 ? 0 : 1] = Math.max(feed[i < 9 ? 0 : 1], bayPlace(i).x + (i < 9 ? 1.12 : -1.12));
        } else if (move.length < 4) move.push([pose.x, pose.z, Math.sin(pose.yaw), Math.cos(pose.yaw)]);
        out.push({ ...pose, slot: i, id: c.id, bay: c.bay, paint: paintOf(c.id), glow: glow ?? [0, 0, 0] });
      }
      while (move.length < 4) move.push([0, 0, 0, 0]);
      const view = viewOf(cam, W / Hh);
      matrix = view.m;
      eye = view.eye;
      inverse = null;
      last = out;
      passes({ slots, cars: out, tint: flat(tint), bay: flat(bay), move: flat(move), feed, count: slots.length, pulse, sun: sunFor(0, 0, 17.5), eye, wall: true }, view, canvas.width, canvas.height, level === 2);
      return true;
    },
    // A portrait of one car. It borrows the same context, so it must run just before the next draw().
    portrait(target, id, state, pulse) {
      if (lost) return;
      const w = target.clientWidth, h = target.clientHeight, d = Math.min(devicePixelRatio || 1, 2), pw = Math.round(w * d), ph = Math.round(h * d);
      if (!w || !h) return;
      if (canvas.width < pw || canvas.height < ph) return;
      // The studio is bay 5 of the deck: x = 0 in the back row, with every other bay left out.
      const key = stateKey(state), glow = STATE_RGB[key] ?? [.4, .5, .5], z = bayPlace(4).z, view = viewOf({ az: .62, el: .20, x: .28, y: .56, z: z - .22, dist: 12.6, zoom: 1 }, w / h, .34);
      passes({
        slots: [{ i: 4, glow, plugged: state !== 'Upcoming', flow: key === 'Charging' }], cars: [{ x: 0, z, yaw: 0, roll: 0, parked: true, paint: paintOf(id), glow }],
        tint: new Float32Array(72), bay: new Float32Array(72), move: flat([[0, z, 0, 1], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]), feed: [-99, -99], count: 0, pulse, sun: sunFor(0, z, 5), eye: view.eye, wall: false
      }, view, pw, ph, false);
      target.width = pw;
      target.height = ph;
      target.getContext('2d').drawImage(canvas, 0, canvas.height - ph, pw, ph, 0, 0, pw, ph);
    },
    // Screen position above a bay, in CSS pixels.
    anchor(bay, y = 1.62) {
      if (!matrix) return null;
      const p = bayPlace(bay % DECK), [x, v, w] = project(matrix, p.x, y, p.z);
      return { x: (x * .5 + .5) * W, y: (.5 - v * .5) * Hh, depth: w, visible: w > 0 && Math.abs(x) < 1.02 && Math.abs(v) < 1.02 };
    },
    pick(px, py, deck, count) {
      if (!matrix) return undefined;
      inverse ??= M4.invert(matrix);
      const at = z => { const x = px / W * 2 - 1, y = 1 - py / Hh * 2, w = inverse[3] * x + inverse[7] * y + inverse[11] * z + inverse[15]; return [0, 1, 2].map(i => (inverse[i] * x + inverse[4 + i] * y + inverse[8 + i] * z + inverse[12 + i]) / w); }, a = at(-1), b = at(1), d = b.map((v, i) => v - a[i]);
      let best, near = Infinity;
      for (const c of last ?? []) if (c.parked) {
        const lo = [c.x - 1, 0, c.z - 2.45], hi = [c.x + 1, 1.42, c.z + 2.45];
        let t0 = 0, t1 = 1;
        for (let i = 0; i < 3; i++) { const u = (lo[i] - a[i]) / d[i], v = (hi[i] - a[i]) / d[i]; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); }
        if (t0 <= t1 && t0 < near) { near = t0; best = c.bay; }
      }
      if (best !== undefined) return best;
      const t = -a[1] / d[1], x = a[0] + d[0] * t, z = a[2] + d[2] * t, col = Math.floor((x + 13.5) / BAY_W), slot = col + (z > 0 ? 9 : 0);
      return t > 0 && t < 1 && col >= 0 && col < 9 && Math.abs(z) > 3.1 && Math.abs(z) < 9.2 && deck * DECK + slot < count ? deck * DECK + slot : undefined;
    },
    // Step quality down when a computer cannot keep up during continuous playback.
    watch(ms) {
      frames++;
      if (ms > 45) slow++;
      if (frames < 40) return false;
      const drop = slow > 24 && level > 0;
      if (drop) level--;
      frames = slow = 0;
      return drop;
    }
  };
  return api;
}
