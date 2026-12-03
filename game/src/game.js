// Sunset Coast Grand Prix — the game itself.
// State machine (menu → countdown → racing → finished), the race loop,
// the grid, the messages, and the screenshot presets (?shot=…) that stage
// a real moment of the race for the camera. Physics lives in physics.js,
// drivers in drivers.js, drawing in render.js, sound in audio.js.

import { Track, TOTAL_LAPS, ROAD_HALF } from './track.js';
import { Car, collideCars, CAR_SPECS } from './physics.js';
import { Keyboard, AiDriver, standings, updateLap, raceProgress } from './drivers.js';
import { SoundBank } from './audio.js';
import { Renderer, Particles, fmtTime } from './render.js';

const DIFFICULTY = [
  { name: 'ROOKIE', skill: 0.87 },
  { name: 'PRO', skill: 0.94 },
  { name: 'ACE', skill: 1.0 },
];

// Where each grid slot sits: just behind the start line, two abreast.
function gridSlot(track, slot) {
  const back = 26 + Math.floor(slot / 2) * 34;
  const index = (track.count - back) % track.count;
  return { index, lateral: slot % 2 === 0 ? -24 : 24 };
}

export class Game {
  constructor(canvas) {
    this.track = new Track();
    this.renderer = new Renderer(canvas);
    this.particles = new Particles();
    this.sound = new SoundBank();
    this.keys = new Keyboard();
    this.canvas = canvas;
    this.difficulty = 1; // PRO
    this.state = 'menu';
    this.shotMode = null;
    this.mouse = { x: 0, y: 0 };
    this.hover = { start: false, again: false };
    this.message = null;
    this.messageUntil = 0;
    this.raceTime = 0;
    this.countdown = 0;
    this.lights = null;
    this.beepStep = 0;
    this.finishAt = 0;
    this.time = 0;
    this.lastTs = 0;
    this.cars = [];
    this.drivers = [];
    this.player = null;
    this.order = [];
    this.startButton = null;
    this.againButton = null;
    this.presetDone = false;

    const params = new URLSearchParams(location.search);
    this.shotMode = params.get('shot');
    this.autoplay = params.get('autoplay') === '1' || !!this.shotMode;
    if (params.get('seed')) this.seed = Number(params.get('seed'));

    canvas.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - r.left;
      this.mouse.y = e.clientY - r.top;
      this.updateHover();
    });
    canvas.addEventListener('click', (e) => {
      this.sound.unlock();
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      if (this.state === 'menu') {
        if (this.startButton && x >= this.startButton.x && x <= this.startButton.x + this.startButton.w
          && y >= this.startButton.y && y <= this.startButton.y + this.startButton.h) {
          this.startRace();
          return;
        }
        // Difficulty buttons: same geometry as the menu draws them.
        for (let i = 0; i < 3; i++) {
          const bx = this.renderer.w / 2 - 300 + i * 210;
          if (x >= bx && x <= bx + 190 && y >= 360 && y <= 424) { this.difficulty = i; return; }
        }
      } else if (this.state === 'finished') {
        if (this.againButton && x >= this.againButton.x && x <= this.againButton.x + this.againButton.w
          && y >= this.againButton.y && y <= this.againButton.y + this.againButton.h) {
          this.toMenu();
        }
      }
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && this.state === 'menu') this.startRace();
      if (e.key === 'p' || e.key === 'P') {
        if (this.state === 'racing') this.state = 'paused';
        else if (this.state === 'paused') this.state = 'racing';
      }
      if (e.key === 'r' || e.key === 'R') {
        if (this.state === 'racing' || this.state === 'paused' || this.state === 'finished') this.startRace();
      }
      if (e.key === 'm' || e.key === 'M') this.sound.muted = !this.sound.muted;
    });
    window.addEventListener('resize', () => this.renderer.resize(window.innerWidth, window.innerHeight));
    this.renderer.resize(window.innerWidth, window.innerHeight);
    this.setupGrid();
    if (this.shotMode) this.applyShotPreset();
    else if (this.autoplay) this.startRace();
    requestAnimationFrame((ts) => this.frame(ts));
  }

  updateHover() {
    if (this.state === 'menu' && this.startButton) {
      const b = this.startButton;
      this.hover.start = this.mouse.x >= b.x && this.mouse.x <= b.x + b.w && this.mouse.y >= b.y && this.mouse.y <= b.y + b.h;
    }
    if (this.state === 'finished' && this.againButton) {
      const b = this.againButton;
      this.hover.again = this.mouse.x >= b.x && this.mouse.x <= b.x + b.w && this.mouse.y >= b.y && this.mouse.y <= b.y + b.h;
    }
  }

  setupGrid() {
    this.cars = CAR_SPECS.map((_, i) => new Car(i, i === 0));
    // Player starts at the back of the grid: overtaking is the game.
    const gridOrder = [1, 2, 3, 4, 0];
    gridOrder.forEach((carIndex, slot) => {
      const car = this.cars[carIndex];
      const { index, lateral } = gridSlot(this.track, slot);
      car.placeAt(this.track, index, lateral);
      car.lap = 1; car.gate = 0; car.lapTimes = []; car.raceTime = 0;
      car.finished = false; car.finishTime = 0; car.bestLap = 0; car.lapStart = 0;
      car.prevProgress = car.progress;
    });
    this.player = this.cars[0];
    this.drivers = this.cars.map((car, i) => {
      if (i === 0) return null; // player, unless autopilot is on
      const lanes = [-22, 14, -12, 22];
      return new AiDriver(car, DIFFICULTY[this.difficulty].skill * (0.97 + i * 0.012), lanes[i - 1]);
    });
    this.playerDriver = new AiDriver(this.player, 0.985, 0);
    this.order = standings(this.track, this.cars);
    this.raceTime = 0;
    this.message = null;
    this.finishAt = 0;
    // Camera starts on the grid.
    this.renderer.camX = this.player.x;
    this.renderer.camY = this.player.y;
  }

  startRace() {
    this.sound.unlock();
    this.setupGrid();
    this.state = 'countdown';
    this.countdown = 0;
    this.lights = 0;
    this.beepStep = 0;
  }

  toMenu() {
    this.setupGrid();
    this.state = 'menu';
  }

  showMessage(text, color, seconds) {
    this.message = { text, color };
    this.messageUntil = this.time + seconds;
  }

  // --- Screenshot presets: stage a genuine race moment ---------------------
  // Cars are placed by progress and the race is pre-simulated, so the frame
  // the camera takes is a real render of the game running, not a still.
  applyShotPreset() {
    const mode = this.shotMode;
    this.setupGrid();
    const place = (car, sampleIndex, lateral, speed) => {
      car.placeAt(this.track, sampleIndex, lateral);
      car.angle = this.track.pts[sampleIndex].angle;
      car.speed = speed;
      car.vx = Math.cos(car.angle) * speed;
      car.vy = Math.sin(car.angle) * speed;
      car.prevProgress = car.progress;
      // Travel in the same unwrapped space updateLap judges: the car is
      // (lap-1) whole loops plus `progress` samples past the line.
      car.travel = (car.lap - 1) * this.track.count + car.progress + car.lineDist;
    };
    const hairpin = this.track.nearest(2350, 500).index;
    if (mode === 'menu') {
      // The title screen itself: the sunset gradient, the game's name in
      // 64px type, the difficulty choice. It is the cover — the one frame
      // in the field that says what the game is.
      this.state = 'menu';
    } else if (mode === 'start') {
      this.state = 'countdown';
      this.countdown = 1.7; // two lights lit; GO follows 0.7 s later
      this.lights = 2;
      this.beepStep = 2;
    } else if (mode === 'pack') {
      // Lap 2, all five cars nose-to-tail through the hairpin — the
      // dogfight, not a parade. 11-sample gaps are one car length plus a
      // breath; the hairpin-exit pad sits just past the apex so the pack
      // crosses it as the camera takes the frame.
      this.state = 'racing';
      this.raceTime = 74;
      const slots = [0, 1, 2, 3, 4];
      slots.forEach((ci, k) => {
        const car = this.cars[ci];
        car.lap = 2; car.gate = 13;
        car.raceTime = 74; car.lapStart = 38;
        car.bestLap = 24.318; car.lapTimes = [24.318];
        place(car, (hairpin - k * 11 + this.track.count) % this.track.count, (k % 2 === 0 ? -16 : 16), 270);
      });
      this.simulate(0.9);
    } else if (mode === 'coast') {
      // Lap 2, player leading down the beach straight, ocean on the right.
      // The pack is staged tight (11-sample gaps, one car length) and
      // placed 80 samples ahead of the beach pad, so after the 0.5 s
      // pre-sim and the live window the pack is straddling the glowing
      // pad when the camera takes the frame — on the road, sea beside
      // them — not already wide into the grass at the hairpin.
      this.state = 'racing';
      this.raceTime = 52;
      const beach = this.track.nearest(2490, 1100).index;
      this.cars.forEach((car, ci) => {
        car.lap = 2; car.gate = 9;
        car.raceTime = 52; car.lapStart = 27;
        car.bestLap = 24.318; car.lapTimes = [24.318];
        const behind = 80 + ci * 11;
        place(car, (beach - behind + this.track.count) % this.track.count, ci === 0 ? 0 : (ci % 2 ? 20 : -26), 430 - ci * 12);
      });
      this.simulate(0.5);
    } else if (mode === 'finish') {
      // Final lap, player about to cross the line with the pack tight
      // behind — 10-sample gaps, so all five cars and the start pad just
      // past the line are in the frame when the confetti flies.
      this.state = 'racing';
      this.raceTime = 148;
      this.cars.forEach((car, ci) => {
        car.lap = 3; car.gate = 0;
        car.raceTime = 148; car.lapStart = 101;
        car.bestLap = 23.841; car.lapTimes = [24.318, 23.841];
        const behind = 12 + ci * 10;
        place(car, (this.track.count - behind) % this.track.count, ci === 0 ? 6 : (ci % 2 ? 24 : -20), 500 - ci * 16);
      });
      this.simulate(0.15);
    } else {
      this.startRace();
    }
    this.presetDone = true;
  }

  // Run the race forward headlessly (autopilot for every car) so a preset
  // frame shows cars mid-corner with tyre marks and smoke, not parked.
  simulate(seconds) {
    const dt = 1 / 60;
    for (let t = 0; t < seconds; t += dt) this.stepRace(dt, true);
  }

  stepRace(dt, headless) {
    this.raceTime += dt;
    this.time += dt;
    const playerProg = raceProgress(this.track, this.player);
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      if (car.finished) continue;
      car.prevProgress = car.progress;
      car.raceTime = this.raceTime;
      let input;
      if (i === 0 && !this.autoplay && !headless) input = this.keys.read();
      else {
        const driver = i === 0 ? this.playerDriver : this.drivers[i];
        const rubber = i === 0 ? 1 : 1 + Math.max(-0.04, Math.min(0.05, (playerProg - raceProgress(this.track, car)) / 1400));
        input = driver.read(this.track, dt, rubber, this.cars);
      }
      const events = car.step(this.track, input, dt);
      if (!headless && events.skid) this.sound.skid(Math.min(1, car.drift));
      if (events.boosted && !headless) {
        for (let k = 0; k < 6; k++) this.particles.puff(car.x, car.y, 'spark');
      }
      // Tyre marks and drift smoke are visual race state, so they are laid
      // down in headless pre-simulation too — a staged pack shot must show
      // the fight already in progress, not a clean road. Only sound stays
      // live-only.
      if (car.skidding) {
        this.renderer.addMarks(car);
        if (Math.random() < 0.6) this.particles.puff(car.x - Math.cos(car.angle) * 16, car.y - Math.sin(car.angle) * 16, 'smoke');
      }
      if (car.offRoad && Math.abs(car.speed) > 120 && Math.random() < 0.4) {
        this.particles.puff(car.x - Math.cos(car.angle) * 16, car.y - Math.sin(car.angle) * 16, 'dust');
      }
      const lapTime = updateLap(this.track, car, car.lapStart || 0);
      if (lapTime > 0) {
        car.lapStart = car.raceTime;
        if (car.finished && car === this.player) {
          this.showMessage('FINISH!', '#7ee787', 999);
          if (!headless) { this.sound.fanfare(); this.particles.confetti(this.player.x, this.player.y); }
          this.finishAt = this.time + 1.6;
        } else if (car === this.player) {
          if (car.lap === TOTAL_LAPS) this.showMessage('FINAL LAP', '#ffb703', 3);
          else this.showMessage(`LAP ${car.lap}/3 — ${fmtTime(lapTime)}`, '#ffffff', 2.5);
          if (!headless) this.sound.gateChime();
        }
      }
    }
    // Car-to-car collisions.
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) {
        if (collideCars(this.cars[i], this.cars[j])) {
          if (!headless) {
            this.sound.bump(true);
            const mx = (this.cars[i].x + this.cars[j].x) / 2;
            const my = (this.cars[i].y + this.cars[j].y) / 2;
            for (let k = 0; k < 6; k++) this.particles.puff(mx, my, 'spark');
          }
        }
      }
    }
    this.order = standings(this.track, this.cars);
    this.particles.step(dt);
    for (const m of this.renderer.marks) m.life -= dt * 0.25;
    this.renderer.marks = this.renderer.marks.filter((m) => m.life > 0);
    if (!headless && this.player) {
      this.sound.engine(Math.abs(this.player.speed) / this.player.spec.top, this.state === 'racing');
      if (this.player.skidding) this.sound.skid(Math.min(1, this.player.drift));
    }
  }

  frame(ts) {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.033, Math.max(0.001, (ts - this.lastTs) / 1000 || 0.016));
    this.lastTs = ts;
    const ctx = this.renderer.ctx;
    const W = this.renderer.w;
    const H = this.renderer.h;

    if (this.state === 'menu') {
      this.renderer.drawWorld(ctx, this.track, this.cars, this.particles, this.player, this.time);
      this.time += dt;
      this.startButton = this.renderer.drawMenu(ctx, this.difficulty, this.hover);
    } else if (this.state === 'countdown') {
      this.countdown += dt;
      this.time += dt;
      const step = Math.floor(this.countdown / 0.8);
      // The 2.4 s mark is the green light whatever the step bookkeeping
      // says, so a preset can never leave the race stuck on red.
      if (this.countdown >= 2.4 || (step !== this.beepStep && step <= 3)) {
        this.beepStep = Math.max(this.beepStep, step);
        this.lights = Math.min(3, step);
        if (!this.shotMode && step >= 1) this.sound.countBeep(step === 3);
        if (this.countdown >= 2.4) { this.lights = 3; this.state = 'racing'; this.raceTime = 0; }
      }
      this.renderer.drawWorld(ctx, this.track, this.cars, this.particles, this.player, this.time);
      this.drawRaceHud(ctx, this.lights);
    } else if (this.state === 'racing') {
      this.stepRace(dt, false);
      this.renderer.drawWorld(ctx, this.track, this.cars, this.particles, this.player, this.time);
      // The green light and GO! linger briefly after the start, so the
      // start reads as a start instead of vanishing on the first frame.
      this.drawRaceHud(ctx, this.raceTime < 1.2 ? 3 : null);
      if (this.finishAt && this.time >= this.finishAt && !this.shotMode) {
        this.state = 'finished';
      }
    } else if (this.state === 'paused') {
      this.renderer.drawWorld(ctx, this.track, this.cars, this.particles, this.player, this.time);
      this.drawRaceHud(ctx, null);
      this.renderer.drawPaused(ctx);
    } else if (this.state === 'finished') {
      this.renderer.drawWorld(ctx, this.track, this.cars, this.particles, this.player, this.time);
      this.againButton = this.renderer.drawFinish(ctx, this.order, this.player, this.hover);
    }
    if (this.shotMode && !window.__shotReady) window.__shotReady = true;
  }

  drawRaceHud(ctx, lightsOverride) {
    const player = this.player;
    const speedKmh = Math.abs(player.speed) * 0.36;
    const msg = this.time < this.messageUntil ? this.message : null;
    this.renderer.drawHud(ctx, {
      player,
      cars: this.cars,
      order: this.order,
      track: this.track,
      raceTime: this.raceTime,
      message: msg,
      lights: lightsOverride === undefined ? null : lightsOverride,
      speedKmh,
      // Screenshot presets hide the hint bar: 13px text is unreadable at
      // contact-sheet size and cars drive under it.
      hint: !this.shotMode,
    });
  }
}
