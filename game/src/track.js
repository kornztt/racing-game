// Sunset Coast Grand Prix — the circuit.
// One closed Catmull-Rom loop hugging a coastline: a long beach straight
// on the east, a hairpin at the north-east, an S through the west hills and
// a hook back to the start/finish straight in the south. Everything here is
// geometry: the spline, the sampled centreline, curvature, checkpoints and
// the scenery that sits beside the road. No rendering lives in this file.

export const WORLD_W = 2800;
export const WORLD_H = 1900;
export const ROAD_HALF = 58; // half the drivable asphalt width, in px
export const TOTAL_LAPS = 3;

// Boost pads: glowing chevron bands across the road. Three of them — one
// on the beach straight, one just past the start line, one on the hairpin
// exit — so every screenshot has a pad in frame and every lap has three
// chances to hit one. Each pad is a sample range along the centreline
// (48 samples ≈ 200 px of road); a pad is found by centreline sample, so
// it works for the player and the AI alike.
export const BOOST_PADS = [
  { name: 'beach', center: 431, half: 24 },
  { name: 'start', center: 85, half: 24 },
  { name: 'hairpin', center: 690, half: 24 },
];

// The pad whose sample range contains `index`, or null. Ranges wrap past
// the start line, so the check is done on the loop.
export function padAtSample(index, count) {
  for (const pad of BOOST_PADS) {
    const d = ((index - pad.center) % count + count) % count;
    const back = ((pad.center - index) % count + count) % count;
    if (d <= pad.half || back <= pad.half) return pad;
  }
  return null;
}

// Control points of the loop, clockwise. The east edge (x ~ 2500) runs
// along the beach; the ocean itself is drawn beyond x = 2560.
const CONTROL = [
  [420, 1500], [900, 1560], [1500, 1510], [2100, 1420],
  [2450, 1200], [2500, 850], [2350, 500], [2000, 320],
  [1600, 380], [1300, 600], [1000, 450], [650, 560],
  [420, 860], [350, 1200],
];

const SAMPLES = 1400; // centreline samples around the whole loop
const CHECKPOINTS = 24; // gates a lap must pass, in order

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function sampleLoop() {
  const pts = [];
  const n = CONTROL.length;
  const per = Math.floor(SAMPLES / n);
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL[(i - 1 + n) % n];
    const p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % n];
    const p3 = CONTROL[(i + 2) % n];
    for (let k = 0; k < per; k++) {
      const t = k / per;
      pts.push({
        x: catmullRom(p0[0], p1[0], p2[0], p3[0], t),
        y: catmullRom(p0[1], p1[1], p2[1], p3[1], t),
      });
    }
  }
  // Heading, curvature and distance along the loop for every sample.
  // Angles first, in their own pass: curvature reads the heading 6
  // samples ahead and behind, and reading it in the same pass sees
  // undefined angles and turns every curve into NaN (the old bug — the
  // curbs then drew everywhere instead of only on the bends).
  let total = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[(i - 1 + pts.length) % pts.length];
    const b = pts[(i + 1) % pts.length];
    pts[i].angle = Math.atan2(b.y - a.y, b.x - a.x);
    if (i > 0) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    pts[i].dist = total;
  }
  for (let i = 0; i < pts.length; i++) {
    const ahead = pts[(i + 6) % pts.length];
    const behind = pts[(i - 6 + pts.length) % pts.length];
    const turn = Math.atan2(
      Math.sin(ahead.angle - behind.angle),
      Math.cos(ahead.angle - behind.angle),
    );
    pts[i].curve = turn; // signed bend over a 12-sample window
  }
  const last = Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
  return { pts, length: total + last };
}

// Deterministic scenery, so the track looks the same every load.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Track {
  constructor() {
    const { pts, length } = sampleLoop();
    this.pts = pts;
    this.length = length;
    this.count = pts.length;
    // Spatial hash so "nearest centreline sample" is a bucket lookup.
    this.cell = 120;
    this.grid = new Map();
    for (let i = 0; i < pts.length; i++) {
      const key = `${Math.floor(pts[i].x / this.cell)},${Math.floor(pts[i].y / this.cell)}`;
      if (!this.grid.has(key)) this.grid.set(key, []);
      this.grid.get(key).push(i);
    }
    // Checkpoint gates: sample indices spread evenly around the loop.
    this.gates = [];
    for (let g = 0; g < CHECKPOINTS; g++) {
      this.gates.push(Math.floor((g * this.count) / CHECKPOINTS));
    }
    this.startIndex = 0; // sample 0 is the start/finish line
    this.scenery = this.buildScenery();
  }

  // Closest centreline sample to (x, y): { index, dist, lateral } where
  // lateral is signed distance off the centreline (positive = left side).
  // `hint` is the sample the caller was at last frame. The loop passes near
  // itself at the S-bends and the start hook, so a plain nearest-sample
  // search snaps across to the other branch, jumps progress backwards and
  // skips checkpoint gates. Searching only near the hint keeps progress
  // continuous; the global search is only a fallback for a fresh placement.
  nearest(x, y, hint = -1) {
    if (hint >= 0) {
      let best = -1;
      let bestD2 = Infinity;
      for (let k = -48; k <= 48; k++) {
        const i = (hint + k + this.count) % this.count;
        const ddx = this.pts[i].x - x;
        const ddy = this.pts[i].y - y;
        const d2 = ddx * ddx + ddy * ddy;
        if (d2 < bestD2) { bestD2 = d2; best = i; }
      }
      if (best >= 0 && bestD2 < 150 * 150) return this.describe(best, x, y, bestD2);
    }
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    let best = -1;
    let bestD2 = Infinity;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = this.grid.get(`${cx + dx},${cy + dy}`);
        if (!bucket) continue;
        for (const i of bucket) {
          const ddx = this.pts[i].x - x;
          const ddy = this.pts[i].y - y;
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 < bestD2) { bestD2 = d2; best = i; }
        }
      }
    }
    if (best < 0) { // far outside the hashed area: fall back to a full scan
      for (let i = 0; i < this.count; i += 4) {
        const ddx = this.pts[i].x - x;
        const ddy = this.pts[i].y - y;
        const d2 = ddx * ddx + ddy * ddy;
        if (d2 < bestD2) { bestD2 = d2; best = i; }
      }
    }
    return this.describe(best, x, y, bestD2);
  }

  describe(index, x, y, bestD2) {
    const p = this.pts[index];
    const nx = Math.cos(p.angle + Math.PI / 2);
    const ny = Math.sin(p.angle + Math.PI / 2);
    return { index, dist: Math.sqrt(bestD2), lateral: (x - p.x) * nx + (y - p.y) * ny };
  }

  // How far along the loop a sample sits, in px from the start line.
  distanceAt(index) { return this.pts[index].dist; }

  // Sharpest bend within the next `aheadPx` of road from sample `index`.
  maxCurveAhead(index, aheadPx) {
    let worst = 0;
    const steps = Math.max(4, Math.floor(aheadPx / (this.length / this.count)));
    for (let k = 0; k < steps; k++) {
      const c = Math.abs(this.pts[(index + k) % this.count].curve);
      if (c > worst) worst = c;
    }
    return worst;
  }

  buildScenery() {
    const rnd = mulberry32(20261203);
    const trees = [];
    const rocks = [];
    const bushes = [];
    // Scatter, keeping clear of the road and of the beach strip.
    for (let i = 0; i < 900; i++) {
      const x = 40 + rnd() * (WORLD_W - 80);
      const y = 40 + rnd() * (WORLD_H - 80);
      if (x > 2480) continue; // beach and ocean stay empty
      const near = this.nearest(x, y);
      if (near.dist < ROAD_HALF + 55) continue;
      const r = rnd();
      if (r < 0.55) trees.push({ x, y, s: 0.8 + rnd() * 0.7, hue: rnd() });
      else if (r < 0.75) rocks.push({ x, y, s: 0.6 + rnd() * 0.9 });
      else bushes.push({ x, y, s: 0.7 + rnd() * 0.8 });
    }
    // Grandstand + flag poles beside the start straight (south side).
    const s0 = this.pts[0];
    // Palm trees down the beach strip: the coast reads as a coast, not a
    // lawn, in the beach-straight frame. They live on the sand (x 2500–
    // 2555), clear of the road and the ocean.
    const palms = [];
    for (let i = 0; i < 26; i++) {
      const y = 60 + rnd() * (WORLD_H - 120);
      const x = 2502 + rnd() * 50;
      palms.push({ x, y, s: 0.8 + rnd() * 0.6, lean: (rnd() - 0.5) * 0.5 });
    }
    // Tyre stacks at the sharpest corners: a dark ring with a white top
    // at the outside edge of the road, so the bends read as racetrack.
    // Pick the sharpest samples, spaced at least 120 samples apart.
    const tireStacks = [];
    const sharp = [];
    for (let i = 0; i < this.count; i += 4) {
      if (Math.abs(this.pts[i].curve) >= 0.16) sharp.push(i);
    }
    const stackIdx = [];
    for (const i of sharp) {
      const tooClose = stackIdx.some((t) => {
        const fwd = ((t - i) % this.count + this.count) % this.count;
        const back = ((i - t) % this.count + this.count) % this.count;
        return fwd < 120 || back < 120;
      });
      if (tooClose) continue;
      stackIdx.push(i);
      const p = this.pts[i];
      const side = this.pts[i].curve > 0 ? -1 : 1;
      const nx = Math.cos(p.angle + Math.PI / 2);
      const ny = Math.sin(p.angle + Math.PI / 2);
      tireStacks.push({ x: p.x + nx * side * (ROAD_HALF + 16), y: p.y + ny * side * (ROAD_HALF + 16) });
      if (tireStacks.length >= 6) break;
    }
    return { trees, rocks, bushes, palms, tireStacks, grandstand: { x: s0.x + 60, y: s0.y + 150 } };
  }
}
