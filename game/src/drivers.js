// Sunset Coast Grand Prix — drivers.
// Human input (keyboard) and the four AI drivers, plus the race bookkeeping
// that turns raw track positions into laps, positions and results: gate
// order, the start/finish line, and the rubber band that keeps the field
// close for a whole race.

import { TOTAL_LAPS } from './track.js';

// --- Human input -----------------------------------------------------------
export class Keyboard {
  constructor() {
    this.keys = new Set();
    this.onKey = (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      if (e.type === 'keydown') this.keys.add(e.key.toLowerCase());
      else this.keys.delete(e.key.toLowerCase());
    };
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKey);
    window.addEventListener('blur', () => this.keys.clear());
  }

  read() {
    const k = this.keys;
    const up = k.has('arrowup') || k.has('w');
    const down = k.has('arrowdown') || k.has('s');
    const left = k.has('arrowleft') || k.has('a');
    const right = k.has('arrowright') || k.has('d');
    return {
      throttle: up ? 1 : 0,
      brake: down ? 1 : 0,
      steer: (left ? -1 : 0) + (right ? 1 : 0),
      handbrake: k.has(' '),
    };
  }

  pressed(key) { return this.keys.has(key); }
}

// --- AI drivers ------------------------------------------------------------
// Each AI aims at a point ahead on the centreline with its own racing line
// (a fixed lateral offset), brakes for the bend it can see coming, and gets
// a small rubber band: a touch faster when behind the player, a touch
// slower when ahead, so the field never strings out.
export class AiDriver {
  constructor(car, skill, lane) {
    this.car = car;
    this.skill = skill; // 0.86..0.99 of the car's pace
    this.lane = lane; // lateral offset from the centreline, px
    this.wobble = Math.random() * Math.PI * 2;
    this.mistake = 0; // seconds of wobble after a small error
  }

  read(track, dt, rubber, cars) {
    const car = this.car;
    const count = track.count;
    // Pure pursuit: aim at a point ahead on the centreline. The lookahead
    // shrinks when the road bends — aiming 170 px ahead through a hairpin
    // draws a chord straight across the infield, so the car must follow
    // the arc instead.
    const bendNear = track.maxCurveAhead(car.progress, 300);
    const look = bendNear > 0.15
      ? 14 + Math.floor(Math.abs(car.speed) / 60)
      : 22 + Math.floor(Math.abs(car.speed) / 26);
    const target = track.pts[(car.progress + look) % count];
    // Off the road, forget the racing line: aim straight at the centreline
    // and slow down until back on the asphalt.
    this.wobble += dt * 0.9;
    let lane = this.lane + Math.sin(this.wobble) * 10;
    if (car.offRoad) lane = 0;
    if (this.mistake > 0) { this.mistake -= dt; lane += Math.sin(this.wobble * 7) * 14; }
    else if (Math.random() < dt * 0.012) this.mistake = 0.7;
    // Slipstream discipline: if a rival sits right ahead in the draft
    // cone, tuck in behind them — match their line and hold the gap —
    // instead of swerving around them. The v4 pack turned into a
    // demolition derby because the draft pulled trailers in while the
    // old avoid threw them sideways into each other. Only swerve when
    // the car ahead is offset, never when it is straight ahead in the
    // wake — that is where the draft lives.
    let avoid = 0;
    let lift = false;
    let tooClose = false;
    if (cars) {
      let follow = null;
      for (const other of cars) {
        if (other === car || other.finished) continue;
        const dx = other.x - car.x;
        const dy = other.y - car.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 26 || dist > 130) continue;
        const fx = Math.cos(car.angle), fy = Math.sin(car.angle);
        if ((dx * fx + dy * fy) / dist < 0.86) continue;
        if (Math.cos(other.angle) * fx + Math.sin(other.angle) * fy < 0.85) continue;
        follow = { other, fwd: dx * fx + dy * fy };
        break;
      }
      if (follow) {
        // Hold the gap: lift off under 58 px, brake under 40. Do NOT
        // match the leader's line — converging every trailer onto one
        // lateral piled the v4 pack into a single knot at the apex.
        // Each car keeps its own lane; the cone is wide enough that the
        // draft still forms across the two-line pack. The 58 px hold
        // keeps the train inside the 130 px draft cone: at 70 the gaps
        // stretched past it and the cones went dark.
        if (follow.fwd < 58) lift = true;
        if (follow.fwd < 40) tooClose = true;
      } else {
        for (const other of cars) {
          if (other === car || other.finished) continue;
          const dx = other.x - car.x;
          const dy = other.y - car.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 95) continue;
          const forward = dx * Math.cos(car.angle) + dy * Math.sin(car.angle);
          const lateral = -dx * Math.sin(car.angle) + dy * Math.cos(car.angle);
          if (forward > 0 && forward < 95 && Math.abs(lateral) < 46) {
            avoid = lateral >= 0 ? -34 : 34;
            if (forward < 58 && Math.abs(lateral) < 42) lift = true;
            break;
          }
        }
      }
    }
    const nx = Math.cos(target.angle + Math.PI / 2);
    const ny = Math.sin(target.angle + Math.PI / 2);
    const tx = target.x + nx * (lane + avoid);
    const ty = target.y + ny * (lane + avoid);
    const dx = tx - car.x;
    const dy = ty - car.y;
    const want = Math.atan2(dy, dx);
    let diff = want - car.angle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    // Brake for the bend ahead; the sharper the bend, the earlier and the
    // slower. A hairpin taken at straight speed runs wide off the road, and
    // an S-bend needs the car slow before the first turn, not during it.
    const bend = track.maxCurveAhead(car.progress, 520);
    const cornerSpeed = 560 - Math.min(440, bend * 2000);
    let targetSpeed = Math.min(car.spec.top, cornerSpeed) * this.skill * rubber;
    if (car.offRoad) targetSpeed = Math.min(targetSpeed, 240);
    // Already sliding sideways: lift off and brake until the car is
    // pointing where it is going again, instead of sliding wider.
    const sliding = car.drift > 0.28 && Math.abs(car.speed) > 220;
    return {
      throttle: !sliding && !lift && car.speed < targetSpeed ? 1 : 0,
      brake: sliding || tooClose || car.speed > targetSpeed + 40 ? 1 : 0,
      steer: Math.max(-1, Math.min(1, diff * 3.0)),
      handbrake: false,
    };
  }
}

// --- Race bookkeeping ------------------------------------------------------
// Distance past the start line, in samples: negative before the line, one
// whole loop per lap. Stands on the car's unwrapped travel, so a progress
// jump from sliding across the infield cannot lose a lap or a gate.
export function pastLine(track, car) {
  return car.travel - car.lineDist;
}

// Total progress around the loop, in samples, counting completed laps.
export function raceProgress(track, car) {
  return pastLine(track, car);
}

// Standing order: furthest along the race wins; finished cars first.
export function standings(track, cars) {
  return [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return raceProgress(track, b) - raceProgress(track, a);
  });
}

// Advance lap/gate state after a car moves. A lap counts when the car's
// unwrapped travel carries it over the line; a gate counts when travel
// carries it over the gate's place on its lap. Cutting the track cannot
// skip a lap, and sliding across the infield cannot lose one either.
export function updateLap(track, car, lapStartTime) {
  let d = car.progress - car.prevProgress;
  if (d < -track.count / 2) d += track.count;
  if (d > track.count / 2) d -= track.count;
  car.travel += d;
  const line = pastLine(track, car);
  let lapTime = 0;
  while (car.lap <= TOTAL_LAPS && line >= car.lap * track.count) {
    lapTime = car.raceTime - lapStartTime;
    car.lapTimes.push(lapTime);
    if (car.bestLap === 0 || lapTime < car.bestLap) car.bestLap = lapTime;
    car.lap += 1;
    if (car.lap > TOTAL_LAPS) {
      car.finished = true;
      car.finishTime = car.raceTime;
    } else {
      car.gate = 1; // gate 0 of the new lap is the line just crossed
    }
  }
  if (!car.finished) {
    // Next gate's place on this lap, in the same unwrapped space. A car
    // placed mid-lap (a screenshot preset) may already be past several
    // gates; catching up in one call is correct. 24 means "every gate of
    // this lap passed, waiting for the line" — it only resets when the
    // lap itself turns over, never back to 0 mid-lap.
    while (car.gate < track.gates.length) {
      const gatePos = (car.lap - 1) * track.count + track.gates[car.gate];
      if (line < gatePos) break;
      car.gate += 1;
    }
  }
  return lapTime;
}
