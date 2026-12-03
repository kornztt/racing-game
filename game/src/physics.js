// Sunset Coast Grand Prix — car physics.
// One arcade model shared by the player and the AI: forward speed along the
// heading, a velocity vector that trails the heading (so fast direction
// changes drift), grip that falls off the road, and circle collisions
// between cars. No rendering, no input mapping here.

import { ROAD_HALF, WORLD_W, WORLD_H, padAtSample } from './track.js';

export const CAR_RADIUS = 17;

// Per-car handling: top speed (px/s), acceleration, grip, cornering.
// Each of the five cars plays differently — the point of the choice.
export const CAR_SPECS = [
  { name: 'EMBER', color: '#e8442e', dark: '#8f1d10', top: 560, accel: 420, grip: 3.8, turn: 3.3 },
  { name: 'AZURE', color: '#2e7fe8', dark: '#123f7d', top: 575, accel: 380, grip: 3.9, turn: 3.5 },
  { name: 'SOLAR', color: '#f2b705', dark: '#8a6500', top: 545, accel: 460, grip: 4.0, turn: 3.5 },
  { name: 'JADE', color: '#1fae6b', dark: '#0a5c34', top: 565, accel: 400, grip: 3.7, turn: 3.2 },
  { name: 'VIOLET', color: '#8b46e8', dark: '#471a86', top: 555, accel: 430, grip: 3.9, turn: 3.4 },
];

// Slipstream: is `me` tucked right behind another car, close enough and
// straight enough to ride its wake? The leader must be 26–130 px ahead,
// inside a narrow cone in front of `me`, travelling roughly the same way.
// Returns the car being drafted, or null. A draft is worth +25% nominal
// top speed — the second half of the pack fight, next to the boost pads.
export function draftBehind(me, others) {
  if (!others) return null;
  const fx = Math.cos(me.angle), fy = Math.sin(me.angle);
  let best = null, bestD = Infinity;
  for (const other of others) {
    if (other === me || other.finished) continue;
    const dx = other.x - me.x, dy = other.y - me.y;
    const d = Math.hypot(dx, dy);
    if (d < 26 || d > 130) continue;
    // The leader must be ahead of us, not beside or behind.
    if ((dx * fx + dy * fy) / d < 0.86) continue;
    // And travelling roughly our way, or the wake is not there to ride.
    const dot = Math.cos(other.angle) * fx + Math.sin(other.angle) * fy;
    if (dot < 0.85) continue;
    if (d < bestD) { bestD = d; best = other; }
  }
  return best;
}

export class Car {
  constructor(specIndex, isPlayer) {
    const spec = CAR_SPECS[specIndex];
    this.spec = spec;
    this.isPlayer = isPlayer;
    this.number = specIndex + 1;
    this.x = 0; this.y = 0; this.angle = 0;
    this.vx = 0; this.vy = 0; // velocity vector
    this.speed = 0; // signed forward speed along the heading
    this.steer = 0; // smoothed steering input, -1..1
    this.offRoad = false;
    this.skidding = false;
    this.drift = 0; // 0..1, how sideways the car is travelling
    this.spin = 0; // seconds of post-collision wobble left
    this.progress = 0; // samples travelled around the loop this lap
    this.lap = 1;
    this.gate = 0; // next checkpoint gate index
    this.lapTimes = [];
    this.raceTime = 0;
    this.finished = false;
    this.finishTime = 0;
    this.bestLap = 0;
    this.collisionFlash = 0;
    this.boost = 0; // seconds of pad boost left
    this.boostCd = 0; // seconds until the next pad can trigger again
    this.draft = 0; // seconds of slipstream left (refreshed while drafting)
    this.draftTarget = null; // the car ahead whose slipstream we ride
    // Unwrapped distance travelled, in samples, since the car was placed.
    // Laps and gates are judged on this, never on a single frame's progress:
    // a car that slides across the infield can jump 200 samples in one
    // frame, and a window check would miss its gate forever.
    this.travel = 0;
    this.lineDist = 0; // samples from the placed spot forward to the line
    this.startProgress = 0;
  }

  placeAt(track, sampleIndex, lateral) {
    const p = track.pts[sampleIndex];
    const nx = Math.cos(p.angle + Math.PI / 2);
    const ny = Math.sin(p.angle + Math.PI / 2);
    this.x = p.x + nx * lateral;
    this.y = p.y + ny * lateral;
    this.angle = p.angle;
    this.vx = 0; this.vy = 0; this.speed = 0;
    this.progress = track.nearest(this.x, this.y).index;
    this.prevProgress = this.progress;
    this.startProgress = this.progress;
    this.lineDist = (track.count - this.progress) % track.count;
    this.travel = 0;
  }

  // Drive one step. input: { throttle 0..1, brake 0..1, steer -1..1,
  // handbrake bool }. dt in seconds. `others` is the full car list when
  // the race runs it — slipstream needs to see the cars ahead. Returns
  // events for sound/particles.
  step(track, input, dt, others) {
    const events = { skid: false, scrape: false, bump: false, boosted: false, drafted: false };
    const spec = this.spec;
    const near = track.nearest(this.x, this.y, this.progress);
    this.offRoad = near.dist > ROAD_HALF - 4;
    this.progress = near.index;

    // Slipstream: riding a rival's wake gives +25% top speed while tucked
    // in. It refreshes every step the car stays in the cone and decays
    // 0.25 s after falling out, so the wake reads as a state, not a flicker.
    const target = !this.offRoad ? draftBehind(this, others) : null;
    if (target) {
      if (this.draft <= 0) events.drafted = true;
      this.draft = 0.25;
      this.draftTarget = target;
    } else if (this.draft > 0) {
      this.draft -= dt;
      if (this.draft <= 0) this.draftTarget = null;
    }
    const drafting = this.draft > 0;

    // Boost pads: crossing a glowing pad on the road (not the grass beside
    // it) gives 1.2 s at +35% top speed, then a 4 s cooldown per car.
    if (this.boostCd > 0) this.boostCd -= dt;
    if (this.boost > 0) this.boost -= dt;
    if (!this.offRoad && this.boost <= 0 && this.boostCd <= 0 && padAtSample(this.progress, track.count)) {
      this.boost = 1.2;
      this.boostCd = 4;
      events.boosted = true;
    }

    // Steering: sharper at low speed, lazier at full tilt, numb while spun.
    const steerTarget = this.spin > 0 ? 0 : input.steer;
    this.steer += (steerTarget - this.steer) * Math.min(1, dt * 9);
    const speedFactor = Math.max(0.65, 1 - Math.abs(this.speed) / (spec.top * 1.8));
    const grip = this.offRoad ? 2.0 : spec.grip;
    this.angle += this.steer * spec.turn * speedFactor * dt * Math.sign(this.speed || 1);
    if (this.spin > 0) this.spin -= dt;

    // Longitudinal: throttle, brake/reverse, drag, off-road bogging.
    // A live pad boost raises the top speed and the acceleration; a
    // slipstream adds a smaller top-speed lift on top of it.
    const boosting = this.boost > 0;
    const top = (this.offRoad ? spec.top * 0.52 : spec.top) * (boosting ? 1.35 : 1) * (drafting ? 1.25 : 1);
    if (input.throttle > 0 && this.speed < top) {
      this.speed += spec.accel * (boosting ? 1.4 : 1) * (drafting ? 1.15 : 1) * input.throttle * dt * (1 - this.speed / (top * 1.15));
    }
    if (input.brake > 0) {
      if (this.speed > 8) this.speed -= 720 * input.brake * dt;
      else this.speed -= 190 * input.brake * dt; // reverse, capped below
      if (this.speed < -150) this.speed = -150;
    }
    const drag = this.offRoad ? 0.9 : 0.22;
    this.speed -= this.speed * drag * dt;
    if (Math.abs(this.speed) < 4 && input.throttle === 0 && input.brake === 0) this.speed = 0;

    // Velocity chases heading * speed; the lag is the drift.
    const wantVx = Math.cos(this.angle) * this.speed;
    const wantVy = Math.sin(this.angle) * this.speed;
    const k = Math.min(1, grip * dt * (input.handbrake ? 0.45 : 1));
    this.vx += (wantVx - this.vx) * k;
    this.vy += (wantVy - this.vy) * k;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    // The world ends: a car that leaves the map south of the circuit stops
    // at the edge instead of driving into the void past it.
    if (this.x < 24) { this.x = 24; if (this.vx < 0) this.vx = 0; this.speed *= 0.9; }
    if (this.x > WORLD_W - 24) { this.x = WORLD_W - 24; if (this.vx > 0) this.vx = 0; this.speed *= 0.9; }
    if (this.y < 24) { this.y = 24; if (this.vy < 0) this.vy = 0; this.speed *= 0.9; }
    if (this.y > WORLD_H - 24) { this.y = WORLD_H - 24; if (this.vy > 0) this.vy = 0; this.speed *= 0.9; }

    // How sideways are we? Drives smoke, sound and the drift readout.
    const vel = Math.hypot(this.vx, this.vy);
    if (vel > 60) {
      const along = (this.vx * Math.cos(this.angle) + this.vy * Math.sin(this.angle)) / vel;
      this.drift = Math.max(0, 1 - Math.abs(along));
    } else this.drift = 0;
    this.skidding = (this.drift > 0.32 && vel > 200) || (input.handbrake && vel > 220);
    if (this.skidding) events.skid = true;
    if (this.offRoad && vel > 120) events.scrape = true;
    if (this.collisionFlash > 0) this.collisionFlash -= dt;
    return events;
  }
}

// Push two overlapping cars apart and trade a little speed. Returns true
// when the hit was hard enough to deserve a sound and sparks.
export function collideCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = CAR_RADIUS * 2 - 2;
  if (d >= min || d === 0) return false;
  const nx = dx / d;
  const ny = dy / d;
  const overlap = (min - d) / 2;
  a.x -= nx * overlap; a.y -= ny * overlap;
  b.x += nx * overlap; b.y += ny * overlap;
  const relVx = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (relVx < 0) {
    const impulse = -relVx * 0.55;
    a.vx -= nx * impulse; a.vy -= ny * impulse;
    a.speed *= 0.97;
    b.vx += nx * impulse; b.vy += ny * impulse;
    b.speed *= 0.97;
    if (relVx < -90) {
      a.collisionFlash = 0.25; b.collisionFlash = 0.25;
      a.spin = Math.max(a.spin, 0.2); b.spin = Math.max(b.spin, 0.2);
      return true;
    }
  }
  return false;
}
