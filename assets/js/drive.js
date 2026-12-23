/* Traelyx — synthetic drive generator.
 *
 * Builds one deterministic, fully-derived demo drive for the landing page.
 * Everything (speed, longitudinal/lateral acceleration, events) is computed
 * from a route polyline + a speed profile, the same way the app's pipeline
 * derives telemetry instead of faking numbers. No randomness at runtime.
 *
 * Pure module: no three.js dependency, so it also runs in Node for testing.
 */

/* ---------- small helpers ---------- */

function catmullRomClosed(pts, samplesPerSeg) {
  // Centripetal-ish Catmull-Rom over a closed loop, returns {x, z} samples.
  const n = pts.length;
  const out = [];
  const spseg = samplesPerSeg;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let s = 0; s < spseg; s++) {
      const t = s / spseg;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const z =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      out.push({ x, z });
    }
  }
  return out;
}

function polylineLength(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) {
    L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  }
  return L;
}

/** Resample a closed polyline to n points evenly spaced by arc length. */
function resampleClosed(pts, n) {
  const closed = pts.concat([pts[0]]);
  let L = polylineLength(closed);
  const ds = L / n;
  const out = [];
  let seg = 0;
  let segStart = 0;
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const target = i * ds;
    while (seg < closed.length - 2 && acc + dist(closed[seg], closed[seg + 1]) < target) {
      acc += dist(closed[seg], closed[seg + 1]);
      seg++;
    }
    const a = closed[seg];
    const b = closed[seg + 1];
    const d = dist(a, b) || 1e-9;
    const f = Math.min(1, Math.max(0, (target - acc) / d));
    out.push({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f });
  }
  return { points: out, length: L, ds };
}

function dist(a, b) {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

/* ---------- the route ---------- */

// Hand-placed control points (metres), a closed circuit with a long straight,
// a hairpin and a few medium corners. Scaled to hit the target length.
const CONTROL = [
  [0, 0],
  [20, 300],
  [110, 500],      // long straight end
  [420, 600],      // fast right
  [760, 520],
  [900, 300],      // hairpin entry
  [830, 110],
  [610, 40],       // hairpin apex
  [500, 210],
  [330, 250],      // chicane
  [180, 90],
  [290, -140],
  [640, -210],
  [1010, -130],    // long sweeper
  [1180, 120],
  [1100, 400],
  [900, 700],
  [1010, 1000],
  [1400, 1120],    // big carousel
  [1800, 1030],
  [1900, 740],
  [1720, 520],
  [1560, 320],
  [1620, 70],
  [1900, -80],
  [2320, -60],
  [2560, 160],
  [2520, 450],
  [2320, 610],
  [2060, 560],
];

const TARGET_LENGTH = 4400; // metres for the whole lap

/* ---------- speed profile ---------- */

const LAT_ACC_LIMIT = 3.4; // m/s^2 comfortable lateral budget
const MAX_SPEED = 25.0; // m/s (~90 km/h)
const MIN_SPEED = 5.5; // m/s
const ACC_LIMIT = 2.4; // m/s^2 positive
const BRK_LIMIT = 3.6; // m/s^2 negative

/* ---------- main builder ---------- */

export function buildDrive(opts = {}) {
  const N = opts.samples ?? 1500;
  const raw = catmullRomClosed(CONTROL, 24);
  // stretch depth so the circuit reads as a balanced loop rather than a strip
  for (const p of raw) p.z *= 1.62;
  const rawLen = polylineLength(raw.concat([raw[0]]));
  const scale = TARGET_LENGTH / rawLen;
  const scaled = raw.map((p) => ({ x: p.x * scale, z: p.z * scale }));

  const { points, length: L, ds } = resampleClosed(scaled, N);

  // curvature from three consecutive evenly-spaced points (circumradius)
  const kappa = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const a = points[(i - 1 + N) % N];
    const b = points[i];
    const c = points[(i + 1) % N];
    const ab = dist(a, b);
    const bc = dist(b, c);
    const ca = dist(c, a);
    const area = Math.abs((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)) / 2;
    const R = (ab * bc * ca) / (4 * area + 1e-9);
    kappa[i] = 1 / Math.max(R, 1);
  }
  // smoothing: two passes of a 9-tap binomial kernel, then a hard ceiling so a
  // tight apex can't request more lateral load than the speed floor allows
  let k2 = kappa;
  for (let pass = 0; pass < 2; pass++) {
    const tmp = new Float64Array(N);
    const w = [1, 8, 28, 56, 70, 56, 28, 8, 1];
    for (let i = 0; i < N; i++) {
      let acc = 0;
      for (let k = -4; k <= 4; k++) acc += w[k + 4] * k2[(i + k + N) % N];
      tmp[i] = acc / 256;
    }
    k2 = tmp;
  }
  for (let i = 0; i < N; i++) k2[i] = Math.min(k2[i], 0.085);

  // speed ceiling per sample from the lateral budget. The budget itself is
  // modulated smoothly around the lap so every corner has its own commitment
  // instead of all of them saturating at one identical number.
  const v = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const u = i / N;
    const mood =
      0.86 +
      0.09 * Math.sin(2 * Math.PI * (3 * u + 0.11)) +
      0.05 * Math.sin(2 * Math.PI * (7 * u + 0.43));
    const vLat = Math.sqrt((LAT_ACC_LIMIT * mood) / Math.max(k2[i], 1e-4));
    v[i] = Math.max(MIN_SPEED, Math.min(MAX_SPEED, vLat));
  }
  // forward (acceleration) and backward (braking) passes — looped twice for closure
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < N; i++) {
      const prev = v[(i - 1 + N) % N];
      const lim = Math.sqrt(prev * prev + 2 * ACC_LIMIT * ds);
      if (v[i] > lim) v[i] = lim;
    }
    for (let i = N - 1; i >= 0; i--) {
      const next = v[(i + 1) % N];
      const lim = Math.sqrt(next * next + 2 * BRK_LIMIT * ds);
      if (v[i] > lim) v[i] = lim;
    }
  }

  // one binomial pass over the speed profile: real drivers do not ride the
  // friction limit to the decimal, and this turns three identical limit peaks
  // into a natural spread of acceleration/braking extremes
  {
    const w = [1, 4, 6, 4, 1];
    const tmp = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      let acc = 0;
      for (let k = -2; k <= 2; k++) acc += w[k + 2] * v[(i + k + N) % N];
      tmp[i] = acc / 16;
    }
    v.set(tmp);
  }

  // time, longitudinal and lateral acceleration
  let t = 0;
  const S = [];
  for (let i = 0; i < N; i++) {
    const prev = v[(i - 1 + N) % N];
    const ax = (v[i] * v[i] - prev * prev) / (2 * ds);
    const ay = v[i] * v[i] * k2[i];
    S.push({
      i,
      u: i / (N - 1),
      x: points[i].x,
      z: points[i].z,
      v: v[i],
      ax,
      ay,
      kappa: k2[i],
      t,
    });
    t += ds / Math.max(v[i], 1);
  }
  let T = t; // lap time
  // normalised time 0..1 on every sample
  for (const s of S) s.tn = s.t / T;

  // Start the lap on the flattest part of the circuit (longest straight) so
  // the replay's t=0 isn't inside an event window.
  let start = 0;
  for (let i = 0; i < N; i++) if (k2[i] < k2[start]) start = i;
  if (start > 0) {
    const rotated = S.slice(start).concat(S.slice(0, start));
    S.length = 0;
    for (let i = 0; i < N; i++) S.push(rotated[i]);
    let tt = 0;
    for (let i = 0; i < N; i++) {
      S[i].i = i;
      S[i].u = i / (N - 1);
      S[i].t = tt;
      tt += ds / Math.max(S[i].v, 1);
      S[i].confidence = 1 - 0.62 * Math.exp(-0.5 * Math.pow((S[i].u - 0.62) / 0.035, 2));
    }
    for (const s of S) s.tn = s.t / tt;
    T = tt;
  }

  /* ---- confidence channel: GNSS quality dips once (underpass) ---- */
  const dipCenter = 0.62;
  const dipWidth = 0.035;
  for (const s of S) {
    const d = (s.u - dipCenter) / dipWidth;
    s.confidence = 1 - 0.62 * Math.exp(-0.5 * d * d);
  }

  /* ---- events: derived from thresholds, merged into windows ---- */
  const events = [];
  // Detected on a doubled ring so an event straddling the lap seam stays whole;
  // only groups centred in the first lap are kept.
  const windows = (test, minGap = 14) => {
    const doubled = S.concat(S.map((s) => ({ ...s, i: s.i + N })));
    const idx = [];
    for (let i = 0; i < doubled.length; i++) if (test(doubled[i])) idx.push(i);
    const groups = [];
    for (const i of idx) {
      const g = groups[groups.length - 1];
      if (g && i - g[g.length - 1] <= minGap) g.push(i);
      else groups.push([i]);
    }
    return groups.filter((g) => {
      const mid = g[Math.floor(g.length / 2)];
      return mid < N;
    });
  };

  const at = (i) => S[i % N];
  const pickExtreme = (g, key, dir) => {
    let best = g[0];
    for (const i of g) {
      if (dir > 0 ? at(i)[key] > at(best)[key] : at(i)[key] < at(best)[key]) best = i;
    }
    return best;
  };

  const rel = (i) => {
    const j = i % N;
    return { i: j, t: S[j].t, tn: S[j].tn, v: S[j].v, ax: S[j].ax, ay: S[j].ay, confidence: S[j].confidence };
  };

  const candidates = [];
  for (const g of windows((s) => s.ax < -3.0, 40)) {
    if (g.length < 2) continue;
    const r = rel(pickExtreme(g, 'ax', -1));
    candidates.push({
      kind: 'brake',
      ...r,
      peak: r.ax,
      title: 'Hard brake',
      detail: `peak ${r.ax.toFixed(1)} m/s² · ${(r.v * 3.6).toFixed(0)} km/h`,
      severity: Math.abs(r.ax) > 3.35 ? 'critical' : 'caution',
      weight: Math.abs(r.ax) / 3.0,
    });
  }
  for (const g of windows((s) => s.ay > 2.95, 40)) {
    if (g.length < 3) continue;
    const r = rel(pickExtreme(g, 'ay', 1));
    candidates.push({
      kind: 'corner',
      ...r,
      peak: r.ay,
      title: 'High lateral load',
      detail: `${r.ay.toFixed(1)} m/s² lateral · ${(r.v * 3.6).toFixed(0)} km/h`,
      severity: 'caution',
      weight: r.ay / 2.9,
    });
  }
  for (const g of windows((s) => s.ax > 1.9, 40)) {
    if (g.length < 4) continue;
    const r = rel(pickExtreme(g, 'ax', 1));
    candidates.push({
      kind: 'accel',
      ...r,
      peak: r.ax,
      title: 'Rapid acceleration',
      detail: `${r.ax.toFixed(1)} m/s² · ${(r.v * 3.6).toFixed(0)} km/h`,
      severity: 'info',
      weight: r.ax / 2.2,
    });
  }

  // cluster per kind: at most one brake / corner / accel per ~16 s window,
  // keeping the strongest candidate of each family
  const byKind = { brake: [], corner: [], accel: [] };
  for (const c of candidates) byKind[c.kind].push(c);
  for (const kind of Object.keys(byKind)) {
    const list = byKind[kind].sort((a, b) => a.t - b.t);
    const clusters = [];
    for (const c of list) {
      const g = clusters[clusters.length - 1];
      if (g && c.t - g[g.length - 1].t < 16) g.push(c);
      else clusters.push([c]);
    }
    for (const g of clusters) {
      const best = g.reduce((a, b) => (b.weight > a.weight ? b : a));
      events.push(best);
    }
  }
  // a brake and a corner 2 s apart are one moment: keep whichever is stronger
  events.sort((a, b) => a.t - b.t);
  for (let i = events.length - 1; i > 0; i--) {
    const a = events[i - 1];
    const b = events[i];
    if (b.t - a.t < 3.0) {
      if (b.weight > a.weight) events.splice(i - 1, 1);
      else events.splice(i, 1);
    }
  }
  for (const e of events) delete e.weight;

  // confidence event from the dip
  {
    let best = 0;
    for (let i = 0; i < N; i++) if (S[i].confidence < S[best].confidence) best = i;
    events.push({
      kind: 'confidence',
      i: best,
      t: S[best].t,
      tn: S[best].tn,
      peak: S[best].confidence,
      title: 'Reduced telemetry confidence',
      detail: `GNSS quality ${(S[best].confidence * 100).toFixed(0)}% · evidence softened, not invented`,
      severity: 'info',
    });
  }

  events.sort((a, b) => a.t - b.t);

  // give each event a deterministic id / commentary anchor
  events.forEach((e, n) => {
    e.id = n;
    e.label = String(n + 1).padStart(2, '0');
  });

  /* ---- summary stats ---- */
  let vmax = 0;
  let vsum = 0;
  let ayMax = 0;
  let brakeMax = 0;
  for (const s of S) {
    if (s.v > vmax) vmax = s.v;
    vsum += s.v;
    if (Math.abs(s.ay) > ayMax) ayMax = Math.abs(s.ay);
    if (s.ax < brakeMax) brakeMax = s.ax;
  }

  /* ---- elevation: a gentle, deterministic topography so the route is 3D ---- */
  let yMin = Infinity;
  let yMax = -Infinity;
  for (let i = 0; i < N; i++) {
    const u = i / N;
    const y =
      16 * Math.sin(2 * Math.PI * (u * 1.5 + 0.08)) +
      7 * Math.sin(2 * Math.PI * (u * 4.0 + 0.31)) +
      3.2 * Math.sin(2 * Math.PI * (u * 9.0 + 0.62));
    S[i].y = y;
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
  }
  // re-centre elevation around zero
  const yMid = (yMin + yMax) / 2;
  for (let i = 0; i < N; i++) S[i].y -= yMid;

  return {
    samples: S,
    events,
    length: L,
    duration: T,
    stats: {
      vmax,
      vavg: vsum / N,
      ayMax,
      brakeMax,
      eventCount: events.length,
      confidenceMin: Math.min(...S.map((s) => s.confidence)),
    },
    // world-to-scene scale used by both scenes (metres -> scene units)
    scale: 1 / 62,
  };
}

/* ---------- commentary tones (deterministic, non-evidentiary) ---------- */

const LINES = {
  dry: {
    brake: (e) => `Hard brake — ${e.peak.toFixed(1)} m/s² peak deceleration.`,
    corner: (e) => `Lateral load ${e.peak.toFixed(1)} m/s² through the corner.`,
    accel: (e) => `Positive acceleration ${e.peak.toFixed(1)} m/s².`,
    confidence: () => 'GNSS quality dipped. Confidence lowered, values softened.',
    cruise: (s) => `Cruising at ${(s.v * 3.6).toFixed(0)} km/h.`,
  },
  wry: {
    brake: (e) => `Brake pedal met the floor at ${e.peak.toFixed(1)} m/s². Corner had other plans.`,
    corner: (e) => `${e.peak.toFixed(1)} m/s² sideways. Committed, at least.`,
    accel: (e) => `Right foot applied ${e.peak.toFixed(1)} m/s² of optimism.`,
    confidence: () => 'Satellite signal blinked. The maths got humble about it.',
    cruise: (s) => `${(s.v * 3.6).toFixed(0)} km/h and behaving. Suspicious.`,
  },
  silent: null,
};

export function commentaryFor(tone, sample, activeEvent) {
  const lines = LINES[tone];
  if (!lines) return null;
  if (activeEvent) {
    const fn = lines[activeEvent.kind] || lines.cruise;
    return fn(activeEvent);
  }
  return lines.cruise(sample);
}

export const TONES = ['silent', 'dry', 'wry'];
