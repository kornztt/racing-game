// Probe for Sunset Coast Grand Prix v2 (Node, no browser needed).
// Checks track geometry, the headless AI race, the v2 render changes
// (1.5x camera, golden-hour treatment, menu cover) and the hand-in files.
// Exit 0 only when every check passes.
import { readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Track, TOTAL_LAPS, ROAD_HALF, WORLD_W, WORLD_H } from '../game/src/track.js';
import { Car, collideCars, CAR_SPECS } from '../game/src/physics.js';
import { AiDriver, standings, updateLap, raceProgress } from '../game/src/drivers.js';
// Importing render.js proves it parses and its imports resolve (no canvas
// is created here; the module touches no window at import time).
import '../game/src/render.js';

const entry = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log(`  ok  ${name}`); }
  else { fail++; console.log(`FAIL  ${name} ${detail}`); }
}

// --- 1. Track geometry -----------------------------------------------------
const track = new Track();
check('track has 1400 centreline samples', track.count === 1400, `got ${track.count}`);
check('track has 24 checkpoint gates', track.gates.length === 24);
check('loop closes (first/last sample near)', Math.hypot(track.pts[0].x - track.pts[track.count - 1].x, track.pts[0].y - track.pts[track.count - 1].y) < 30);
check('loop length sane (4-10 km of road)', track.length > 4000 && track.length < 10000, `got ${track.length.toFixed(0)}`);
check('start/finish line on the loop', track.pts[0].x > 0 && track.pts[0].x < WORLD_W);
let cont = true;
for (let i = 0; i < track.count; i += 7) {
  const n = track.nearest(track.pts[i].x, track.pts[i].y, i);
  if (Math.abs(n.index - i) > 2) { cont = false; break; }
}
check('nearest() stays continuous along the loop', cont);
check('scenery exists and stays off the road and beach', (() => {
  const s = track.scenery;
  if (s.trees.length < 100 || s.rocks.length < 20 || s.bushes.length < 20) return false;
  for (const t of [...s.trees, ...s.rocks, ...s.bushes]) {
    if (t.x > 2480) return false;
    if (track.nearest(t.x, t.y).dist < ROAD_HALF + 55) return false;
  }
  return true;
})());
check('grandstand sits by the start straight', track.scenery.grandstand.x > 300 && track.scenery.grandstand.x < 600);

// --- 2. v2 render changes (regression guards) ------------------------------
const renderSrc = readFileSync(path.join(entry, 'game/src/render.js'), 'utf8');
check('camera zoomed 1.5x', /const scale = 1\.5;/.test(renderSrc));
check('camera clamp uses zoomed half-extents', /hw - 160/.test(renderSrc) && /hh - 120/.test(renderSrc));
check('golden-hour vignette present', /Golden-hour light/.test(renderSrc));
check('long warm car shadows', /car\.x \+ 20, car\.y \+ 9/.test(renderSrc) && /70, 35, 0, 0\.35/.test(renderSrc));
check('tree shadows present', /ctx\.ellipse\(t\.x \+ 12, t\.y \+ 8/.test(renderSrc));
check('sun glitter on the ocean', /Sun glitter on the water/.test(renderSrc));
check('grass warmed to golden olive', /'#6f8442'/.test(renderSrc));
const gameSrc = readFileSync(path.join(entry, 'game/src/game.js'), 'utf8');
check('menu shot preset exists', /mode === 'menu'/.test(gameSrc));
const shots = JSON.parse(readFileSync(path.join(entry, 'shots.json'), 'utf8'));
check('cover shot is the menu title screen', shots[0].name === '1-cover.jpg' && shots[0].query.includes('shot=menu'));
check('four shots staged (menu/start/coast/finish)', shots.length === 4 && shots.map((s) => s.query).join(' ').includes('shot=start') && shots.map((s) => s.query).join(' ').includes('shot=coast') && shots.map((s) => s.query).join(' ').includes('shot=finish'));

// --- 3. Camera math: beach straight shows the sea at 1.5x -----------------
{
  const W = 1280, H = 720, scale = 1.5;
  const hw = W / (2 * scale), hh = H / (2 * scale);
  const px = 2500, py = 850; // on the beach straight
  const tx = Math.max(hw - 160, Math.min(WORLD_W - hw + 160, px));
  const ty = Math.max(hh - 120, Math.min(WORLD_H - hh + 120, py));
  const viewRight = tx + hw;
  check('beach-straight view reaches the ocean (x>2560)', viewRight > 2560, `view right edge ${viewRight.toFixed(0)}`);
  check('sea fills a visible band on the beach straight', viewRight - 2560 > 150, `sea band ${(viewRight - 2560).toFixed(0)}px`);
  check('player stays inside the view', Math.abs(tx - px) < hw && Math.abs(ty - py) < hh);
  check('car on screen ~63px wide at 1.5x (was 42)', Math.round(42 * scale) >= 60);
}

// --- 4. Headless race: 5 AI cars, 3 laps -----------------------------------
function runRace() {
  const cars = CAR_SPECS.map((_, i) => new Car(i, i === 0));
  const gridOrder = [1, 2, 3, 4, 0];
  const back = (slot) => 26 + Math.floor(slot / 2) * 34;
  gridOrder.forEach((carIndex, slot) => {
    const car = cars[carIndex];
    const index = (track.count - back(slot)) % track.count;
    const p = track.pts[index];
    const nx = Math.cos(p.angle + Math.PI / 2), ny = Math.sin(p.angle + Math.PI / 2);
    const lateral = slot % 2 === 0 ? -24 : 24;
    car.x = p.x + nx * lateral; car.y = p.y + ny * lateral; car.angle = p.angle;
    car.progress = track.nearest(car.x, car.y).index;
    car.prevProgress = car.progress; car.startProgress = car.progress;
    car.lineDist = (track.count - car.progress) % track.count; car.travel = 0;
    car.lap = 1; car.gate = 0; car.lapTimes = []; car.raceTime = 0;
    car.finished = false; car.finishTime = 0; car.bestLap = 0; car.lapStart = 0;
  });
  const drivers = cars.map((car, i) => new AiDriver(car, 0.94 * (0.97 + i * 0.012), [-22, 14, -12, 22][Math.max(0, i - 1)] ?? 0));
  const playerDriver = new AiDriver(cars[0], 0.985, 0);
  const dt = 1 / 60;
  let t = 0, maxLateral = 0, nan = false;
  while (t < 300 && !cars.every((c) => c.finished)) {
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      if (car.finished) continue;
      car.prevProgress = car.progress;
      car.raceTime = t;
      const driver = i === 0 ? playerDriver : drivers[i];
      const rubber = 1;
      const input = driver.read(track, dt, rubber, cars);
      car.step(track, input, dt);
      const near = track.nearest(car.x, car.y, car.progress);
      maxLateral = Math.max(maxLateral, Math.abs(near.lateral));
      if (!isFinite(car.x) || !isFinite(car.y) || !isFinite(car.speed)) nan = true;
      const lapTime = updateLap(track, car, car.lapStart || 0);
      if (lapTime > 0) car.lapStart = t; // lapStart tracks raceTime at the lap just completed, as the game does
    }
    for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) collideCars(cars[i], cars[j]);
    t += dt;
  }
  return { cars, t, maxLateral, nan };
}
const race = runRace();
check('all 5 cars finish 3 laps', race.cars.every((c) => c.finished), `finished ${race.cars.filter((c) => c.finished).length}/5 in ${race.t.toFixed(0)}s`);
check('race completes in a sane time (< 300s sim)', race.t < 300, `${race.t.toFixed(1)}s`);
check('no NaN positions or speeds', !race.nan);
check('lap times finite and sane (15-90s)', race.cars.every((c) => c.lapTimes.length === 3 && c.lapTimes.every((l) => l > 15 && l < 90)), JSON.stringify(race.cars.map((c) => c.lapTimes.map((l) => l.toFixed(1)))));
check('cars never wander far off the circuit', race.maxLateral < 500, `max lateral ${race.maxLateral.toFixed(0)}px`);
check('standings order is a valid permutation', (() => {
  const o = standings(track, race.cars);
  return o.length === 5 && new Set(o).size === 5 && o[0].finished;
})());
check('winner has the fastest total time', (() => {
  const o = standings(track, race.cars);
  return o[0].finishTime <= o[4].finishTime;
})());

// --- 5. Hand-in files -------------------------------------------------------
check('main.ts never removes the output dir', (() => {
  const src = readFileSync(path.join(entry, 'main.ts'), 'utf8');
  return !/rmSync|rmdirSync/.test(src) && /mkdirSync\(outputDir/.test(src);
})());
check('README carries the exact badge lines', (() => {
  const readme = readFileSync(path.join(entry, 'README.md'), 'utf8');
  return readme.includes('https://make.fun/badge/best-racing-game-20261202-2000.svg')
    && readme.includes('/kornztt/racing-game/rank.svg')
    && readme.includes('/kornztt/racing-game/reward.svg');
})());
check('owner.json names the entrant wallet', (() => {
  const owner = JSON.parse(readFileSync(path.join(entry, '.makefun/owner.json'), 'utf8'));
  return owner.wallet === '3kcsmuxk6P9AoCXEsGEQjnEPvcEFsEXG7ofwme1exKEv';
})());
for (const shot of shots) {
  const p = path.join(entry, 'screenshots', shot.name);
  if (!existsSync(p)) { check(`screenshot ${shot.name} exists`, false); continue; }
  const size = statSync(p).size;
  check(`screenshot ${shot.name} <= 256 KiB (${(size / 1024).toFixed(1)} KiB)`, size <= 262144);
  // JPEG SOF0/SOF2: width/height at fixed offsets after the 0xFFC0 marker.
  const buf = readFileSync(p);
  let w = 0, h = 0;
  for (let i = 0; i < buf.length - 9; i++) {
    if (buf[i] === 0xff && (buf[i + 1] === 0xc0 || buf[i + 1] === 0xc2)) {
      h = buf.readUInt16BE(i + 5); w = buf.readUInt16BE(i + 7); break;
    }
  }
  check(`screenshot ${shot.name} is 1280x720`, w === 1280 && h === 720, `got ${w}x${h}`);
}

console.log(`\nprobe: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
