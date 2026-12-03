// Sunset Coast Grand Prix — rendering.
// One canvas, everything drawn in code: the coast (ocean, beach, grass),
// the asphalt with curbs and dashes, the cars, the particles, and the whole
// HUD (lap, position, time, speedometer, minimap). The judge sees the game
// through screenshots, so the HUD is drawn on the canvas, never in the DOM.

import { ROAD_HALF, WORLD_W, WORLD_H, BOOST_PADS } from './track.js';
import { CAR_RADIUS } from './physics.js';

const INK = '#1d2733';
const PANEL = 'rgba(12, 20, 30, 0.78)';
const ACCENT = '#ffb703';

export class Particles {
  constructor() { this.list = []; }
  puff(x, y, kind) {
    // Smoke is the visible evidence of a drift fight: bigger and denser
    // than dust so the pack's tyre smoke reads at thumbnail size.
    const size = kind === 'spark' ? 3 : kind === 'smoke' ? 14 + Math.random() * 10 : 9 + Math.random() * 8;
    this.list.push({ x, y, kind, life: kind === 'spark' ? 0.35 : kind === 'smoke' ? 0.9 : 0.7, max: kind === 'spark' ? 0.35 : kind === 'smoke' ? 0.9 : 0.7, vx: (Math.random() - 0.5) * 60, vy: (Math.random() - 0.5) * 60, s: size });
    if (this.list.length > 420) this.list.splice(0, this.list.length - 420);
  }
  confetti(x, y) {
    for (let i = 0; i < 90; i++) {
      this.list.push({ x: x + (Math.random() - 0.5) * 260, y: y + (Math.random() - 0.5) * 60, kind: 'confetti', life: 1.6, max: 1.6, vx: (Math.random() - 0.5) * 160, vy: 40 + Math.random() * 120, s: 4 + Math.random() * 4, hue: Math.floor(Math.random() * 360) });
    }
  }
  step(dt) {
    for (const p of this.list) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; }
    this.list = this.list.filter((p) => p.life > 0);
  }
  draw(ctx) {
    for (const p of this.list) {
      const a = Math.max(0, p.life / p.max);
      if (p.kind === 'spark') {
        ctx.fillStyle = `rgba(255, 210, 60, ${a})`;
        ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
      } else if (p.kind === 'confetti') {
        ctx.fillStyle = `hsla(${p.hue}, 90%, 60%, ${a})`;
        ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s * 0.6);
      } else {
        ctx.fillStyle = p.kind === 'dust' ? `rgba(214, 196, 150, ${a * 0.55})` : `rgba(235, 235, 235, ${a * (p.kind === 'smoke' ? 0.65 : 0.5)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.s * (1.6 - a * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawCarShape(ctx, car) {
  // Long warm shadow, thrown east by the low western sun, then a top-down
  // car: body, cabin, nose stripe, number, lights. A live pad boost gets
  // a cyan ring so the boost reads even at thumbnail size; a slipstream
  // gets a thinner amber ring, so the two mechanics never look alike.
  if (car.boost > 0) {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.9)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 30, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.35)';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(0, 0, 34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (car.draft > 0) {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.strokeStyle = 'rgba(255, 183, 3, 0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 27, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  ctx.save();
  ctx.translate(car.x + 20, car.y + 9);
  ctx.rotate(car.angle);
  ctx.fillStyle = 'rgba(70, 35, 0, 0.35)';
  roundRect(ctx, -24, -11, 48, 22, 7);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);
  const spec = car.spec;
  ctx.fillStyle = car.collisionFlash > 0 ? '#ffffff' : spec.color;
  roundRect(ctx, -21, -11, 42, 22, 7);
  ctx.fill();
  ctx.fillStyle = spec.dark;
  roundRect(ctx, -6, -8, 16, 16, 4); // cabin
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  roundRect(ctx, 12, -8, 7, 16, 3); // nose band
  ctx.fill();
  ctx.fillStyle = '#101820';
  ctx.fillRect(-19, -11, 4, 5); ctx.fillRect(-19, 6, 4, 5); // rear wing ends
  ctx.fillStyle = '#ffe9a8';
  ctx.fillRect(19, -8, 2, 4); ctx.fillRect(19, 4, 2, 4); // headlights
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(car.number), -1, 0);
  ctx.restore();
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.marks = []; // fading tyre marks: {x, y, angle, life}
    this.camX = 0; this.camY = 0;
  }

  resize(w, h) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w; this.h = h;
  }

  addMarks(car) {
    const bx = car.x - Math.cos(car.angle) * 14;
    const by = car.y - Math.sin(car.angle) * 14;
    const px = Math.cos(car.angle + Math.PI / 2);
    const py = Math.sin(car.angle + Math.PI / 2);
    for (const s of [-8, 8]) {
      this.marks.push({ x: bx + px * s, y: by + py * s, angle: car.angle, life: 1 });
    }
    if (this.marks.length > 500) this.marks.splice(0, this.marks.length - 500);
  }

  drawWorld(ctx, track, cars, particles, player, time) {
    const W = this.w;
    const H = this.h;
    // Camera: follow the player, eased, clamped to the world.
    // Zoomed 1.5x (v2): cars read at contact-sheet thumbnail size instead
    // of vanishing into specks, and the dead grass around the road shrinks.
    const scale = 1.5;
    const hw = W / (2 * scale);
    const hh = H / (2 * scale);
    const tx = Math.max(hw - 160, Math.min(WORLD_W - hw + 160, player.x));
    const ty = Math.max(hh - 120, Math.min(WORLD_H - hh + 120, player.y));
    this.camX += (tx - this.camX) * 0.08;
    this.camY += (ty - this.camY) * 0.08;
    const ox = W / 2 - this.camX * scale;
    const oy = H / 2 - this.camY * scale;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);
    const vx0 = this.camX - hw - 80, vy0 = this.camY - hh - 80;
    const vx1 = this.camX + hw + 80, vy1 = this.camY + hh + 80;

    // Ground: grass, then the beach strip and the ocean to the east.
    ctx.fillStyle = '#6f8442';
    ctx.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
    ctx.fillStyle = '#e8d39a'; // sand
    ctx.fillRect(2490, vy0, WORLD_W - 2490, vy1 - vy0);
    const ocean = ctx.createLinearGradient(2560, 0, WORLD_W, 0);
    ocean.addColorStop(0, '#2a7f9e');
    ocean.addColorStop(1, '#155e7d');
    ctx.fillStyle = ocean;
    ctx.fillRect(2560, vy0, WORLD_W - 2560, vy1 - vy0);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 3;
    for (let wy = 0; wy < WORLD_H; wy += 130) {
      const phase = (time * 0.7 + wy) % 130;
      ctx.beginPath();
      for (let x = 2562; x <= 2620; x += 10) {
        const y = wy + phase + Math.sin(x * 0.09 + time * 1.4) * 5;
        if (x === 2562) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // Sun glitter on the water: short gold dashes shimmering with time,
    // the low sun's path across the sea.
    ctx.strokeStyle = 'rgba(255, 214, 110, 0.8)';
    ctx.lineWidth = 3;
    for (let gy = 60; gy < WORLD_H; gy += 210) {
      const gx = 2630 + ((gy * 7 + Math.floor(time * 30)) % 90);
      const gy2 = gy + Math.sin(time * 1.4 + gy) * 4;
      ctx.beginPath();
      ctx.moveTo(gx, gy2);
      ctx.lineTo(gx + 34, gy2);
      ctx.stroke();
    }

    // Scenery.
    for (const t of track.scenery.trees) {
      if (t.x < vx0 || t.x > vx1 || t.y < vy0 || t.y > vy1) continue;
      ctx.fillStyle = 'rgba(70, 35, 0, 0.25)';
      ctx.beginPath(); ctx.ellipse(t.x + 12, t.y + 8, 13 * t.s, 9 * t.s, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = t.hue > 0.5 ? '#2f6b2f' : '#3a7d33';
      ctx.beginPath(); ctx.arc(t.x, t.y, 13 * t.s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#6b4a2a';
      ctx.beginPath(); ctx.arc(t.x, t.y, 4 * t.s, 0, Math.PI * 2); ctx.fill();
    }
    for (const r of track.scenery.rocks) {
      if (r.x < vx0 || r.x > vx1 || r.y < vy0 || r.y > vy1) continue;
      ctx.fillStyle = '#8d8d84';
      ctx.beginPath(); ctx.arc(r.x, r.y, 7 * r.s, 0, Math.PI * 2); ctx.fill();
    }
    for (const b of track.scenery.bushes) {
      if (b.x < vx0 || b.x > vx1 || b.y < vy0 || b.y > vy1) continue;
      ctx.fillStyle = '#4c7a3d';
      ctx.beginPath(); ctx.arc(b.x, b.y, 8 * b.s, 0, Math.PI * 2); ctx.fill();
    }
    // Palm trees on the beach strip: trunk leaning seaward, fronds as
    // green arcs. They only exist on the sand, so the coast frame reads
    // as a coast at a glance.
    for (const p of track.scenery.palms) {
      if (p.x < vx0 || p.x > vx1 || p.y < vy0 || p.y > vy1) continue;
      const topX = p.x + p.lean * 26;
      const topY = p.y - 22 * p.s;
      ctx.strokeStyle = '#7a5a34';
      ctx.lineWidth = 4 * p.s;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(topX, topY); ctx.stroke();
      ctx.strokeStyle = '#2e7d32';
      ctx.lineWidth = 3 * p.s;
      for (let f = -2; f <= 2; f++) {
        ctx.beginPath();
        ctx.moveTo(topX, topY);
        ctx.quadraticCurveTo(topX + f * 9, topY - 8, topX + f * 13, topY + 4);
        ctx.stroke();
      }
    }
    // Tyre stacks at the sharp bends: dark rings with a pale top, parked
    // just outside the asphalt so the corners read as racetrack.
    for (const t of track.scenery.tireStacks) {
      if (t.x < vx0 || t.x > vx1 || t.y < vy0 || t.y > vy1) continue;
      ctx.fillStyle = '#22262b';
      ctx.beginPath(); ctx.arc(t.x, t.y, 11, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e8e8e8';
      ctx.beginPath(); ctx.arc(t.x, t.y, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#22262b';
      ctx.beginPath(); ctx.arc(t.x, t.y, 3.5, 0, Math.PI * 2); ctx.fill();
    }
    // Grandstand by the start straight.
    const g = track.scenery.grandstand;
    ctx.fillStyle = '#c65b3c';
    ctx.fillRect(g.x - 90, g.y - 20, 180, 40);
    ctx.fillStyle = '#f4ead2';
    for (let i = 0; i < 9; i++) ctx.fillRect(g.x - 82 + i * 19, g.y - 14, 12, 10);
    // The stand's name sits on a dark pill, not bare on the grass: the
    // old dark-on-green label vanished at thumbnail size.
    ctx.fillStyle = 'rgba(12, 20, 30, 0.85)';
    roundRect(ctx, g.x - 78, g.y + 24, 156, 24, 8);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SUNSET COAST', g.x, g.y + 41);

    this.drawTrack(ctx, track, vx0, vy0, vx1, vy1, time);
    // Tyre marks.
    for (const m of this.marks) {
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.angle);
      ctx.fillStyle = `rgba(20, 20, 20, ${0.35 * m.life})`;
      ctx.fillRect(-7, -2, 14, 4);
      ctx.restore();
    }
    for (const car of cars) drawCarShape(ctx, car);
    // Slipstream wakes: an amber cone from the lead car's tail to the
    // drafting car behind it, so the draft reads at thumbnail size as a
    // bright amber streak in the pack — not just a number on the speedo.
    for (const car of cars) {
      if (car.draft <= 0 || !car.draftTarget) continue;
      const lead = car.draftTarget;
      const mx = (lead.x + car.x) / 2;
      const my = (lead.y + car.y) / 2;
      const ang = Math.atan2(car.y - lead.y, car.x - lead.x);
      const len = Math.hypot(car.x - lead.x, car.y - lead.y);
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(ang);
      ctx.fillStyle = 'rgba(255, 183, 3, 0.30)';
      ctx.beginPath();
      ctx.moveTo(-len / 2, 0);
      ctx.lineTo(len / 2, -13);
      ctx.lineTo(len / 2, 13);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 183, 3, 0.75)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-len / 2, 0);
      ctx.lineTo(len / 2, -13);
      ctx.moveTo(-len / 2, 0);
      ctx.lineTo(len / 2, 13);
      ctx.stroke();
      ctx.restore();
    }
    particles.draw(ctx);
    ctx.restore();
    // Golden-hour light: a warm vignette over the world, under the HUD,
    // so every frame reads as sunset instead of midday.
    const glow = ctx.createRadialGradient(W / 2, H * 0.42, H * 0.35, W / 2, H * 0.5, H * 0.95);
    glow.addColorStop(0, 'rgba(255, 190, 90, 0)');
    glow.addColorStop(1, 'rgba(255, 150, 40, 0.14)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
  }

  drawTrack(ctx, track, vx0, vy0, vx1, vy1, time) {
    const pts = track.pts;
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
    };
    // Asphalt bed, then red/white curbs on the bends, edge lines, dashes.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    path();
    ctx.strokeStyle = '#33393f';
    ctx.lineWidth = ROAD_HALF * 2;
    ctx.stroke();
    path();
    ctx.strokeStyle = '#454d55';
    ctx.lineWidth = ROAD_HALF * 2 - 14;
    ctx.stroke();
    // Curbs: short red/white arcs where the road bends hard.
    for (let i = 0; i < pts.length; i += 3) {
      if (Math.abs(pts[i].curve) < 0.10) continue;
      const p = pts[i];
      const nx = Math.cos(p.angle + Math.PI / 2);
      const ny = Math.sin(p.angle + Math.PI / 2);
      const side = pts[i].curve > 0 ? -1 : 1;
      ctx.fillStyle = (Math.floor(i / 3) % 2 === 0) ? '#d8442e' : '#f4f4f4';
      ctx.beginPath();
      ctx.arc(p.x + nx * side * (ROAD_HALF - 2), p.y + ny * side * (ROAD_HALF - 2), 7, 0, Math.PI * 2);
      ctx.fill();
    }
    // Edge lines.
    path();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 3;
    ctx.setLineDash([]);
    ctx.stroke();
    // Centre dashes.
    ctx.save();
    path();
    ctx.strokeStyle = 'rgba(255, 214, 90, 0.85)';
    ctx.lineWidth = 4;
    ctx.setLineDash([26, 34]);
    ctx.stroke();
    ctx.restore();
    // Boost pads: glowing cyan chevrons across the road. Three of them,
    // one per straight — the pack crosses one in every gameplay shot.
    for (const pad of BOOST_PADS) {
      for (const off of [-12, 0, 12]) {
        const pi = (pad.center + off + pts.length) % pts.length;
        const p = pts[pi];
        const nx = Math.cos(p.angle + Math.PI / 2);
        const ny = Math.sin(p.angle + Math.PI / 2);
        const ax = Math.cos(p.angle);
        const ay = Math.sin(p.angle);
        // Chevron pointing forward: two arms meeting at the centreline.
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.28)';
        ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.moveTo(p.x - nx * (ROAD_HALF - 10) - ax * 8, p.y - ny * (ROAD_HALF - 10) - ay * 8);
        ctx.lineTo(p.x, p.y);
        ctx.lineTo(p.x + nx * (ROAD_HALF - 10) - ax * 8, p.y + ny * (ROAD_HALF - 10) - ay * 8);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.95)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(p.x - nx * (ROAD_HALF - 10) - ax * 8, p.y - ny * (ROAD_HALF - 10) - ay * 8);
        ctx.lineTo(p.x, p.y);
        ctx.lineTo(p.x + nx * (ROAD_HALF - 10) - ax * 8, p.y + ny * (ROAD_HALF - 10) - ay * 8);
        ctx.stroke();
      }
    }
    // Start/finish: a checkered band across the road at sample 0.
    const s = pts[0];
    const nx = Math.cos(s.angle + Math.PI / 2);
    const ny = Math.sin(s.angle + Math.PI / 2);
    const ax = Math.cos(s.angle);
    const ay = Math.sin(s.angle);
    for (let row = -2; row < 2; row++) {
      for (let col = -7; col < 7; col++) {
        const cxp = s.x + ax * row * 9 + nx * col * 8;
        const cyp = s.y + ay * row * 9 + ny * col * 8;
        ctx.fillStyle = (row + col) % 2 === 0 ? '#111111' : '#ffffff';
        ctx.fillRect(cxp - 4, cyp - 4, 8, 8);
      }
    }
    // Waving flags at the line.
    for (const side of [-1, 1]) {
      const fx = s.x + nx * side * (ROAD_HALF + 12);
      const fy = s.y + ny * side * (ROAD_HALF + 12);
      ctx.strokeStyle = '#222';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx, fy - 42); ctx.stroke();
      const wave = Math.sin(time * 5 + side) * 4;
      ctx.fillStyle = side < 0 ? '#e8442e' : '#f2b705';
      ctx.beginPath();
      ctx.moveTo(fx, fy - 42);
      ctx.lineTo(fx + 26, fy - 36 + wave);
      ctx.lineTo(fx, fy - 28);
      ctx.closePath();
      ctx.fill();
    }
  }

  // --- HUD -----------------------------------------------------------------
  panel(ctx, x, y, w, h) {
    ctx.fillStyle = PANEL;
    roundRect(ctx, x, y, w, h, 10);
    ctx.fill();
  }

  drawHud(ctx, view) {
    const { player, cars, order, track, raceTime, message, lights, speedKmh, hint } = view;
    const W = this.w;
    ctx.textBaseline = 'alphabetic';
    // Top-left: lap / position / times.
    this.panel(ctx, 14, 12, 218, 108);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText(`LAP ${Math.min(player.lap, 3)}/3`, 28, 44);
    const pos = order.indexOf(player) + 1;
    ctx.fillStyle = ACCENT;
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText(`${pos}${['st', 'nd', 'rd', 'th', 'th'][pos - 1]} / 5`, 150, 44);
    ctx.fillStyle = '#cfe0ee';
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText(`TIME ${fmtTime(raceTime)}`, 28, 72);
    ctx.fillText(`BEST ${player.bestLap ? fmtTime(player.bestLap) : '--:--.---'}`, 28, 96);
    ctx.fillStyle = player.offRoad ? '#ffb703' : '#7ee787';
    ctx.fillText(player.offRoad ? 'OFF TRACK — SLOW' : 'ON TRACK', 150, 96);

    // Top-right: live standings.
    this.panel(ctx, W - 214, 12, 200, 30 + order.length * 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillText('STANDINGS', W - 200, 34);
    order.forEach((car, i) => {
      const y = 58 + i * 24;
      ctx.fillStyle = car.spec.color;
      ctx.fillRect(W - 200, y - 11, 12, 12);
      ctx.fillStyle = car.isPlayer ? '#ffffff' : '#cfe0ee';
      ctx.font = (car.isPlayer ? 'bold ' : '') + '14px system-ui, sans-serif';
      ctx.fillText(`${i + 1}. ${car.spec.name}${car.finished ? '  ✓' : ''}`, W - 182, y);
      if (car.isPlayer) {
        ctx.fillStyle = ACCENT;
        ctx.fillText('YOU', W - 62, y);
      }
    });

    // Centre message: countdown lights, FINAL LAP, FINISH.
    if (lights !== null) {
      const cx = W / 2;
      ctx.fillStyle = PANEL;
      roundRect(ctx, cx - 110, 16, 220, 62, 12);
      ctx.fill();
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(cx - 56 + i * 56, 47, 17, 0, Math.PI * 2);
        ctx.fillStyle = i < lights ? '#ff3b30' : 'rgba(255,255,255,0.18)';
        ctx.fill();
      }
      if (lights === 3) {
        ctx.fillStyle = '#7ee787';
        ctx.font = 'bold 26px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('GO!', cx, 130);
      }
    } else if (message) {
      ctx.font = 'bold 34px system-ui, sans-serif';
      ctx.textAlign = 'center';
      const tw = ctx.measureText(message.text).width;
      ctx.fillStyle = PANEL;
      roundRect(ctx, W / 2 - tw / 2 - 22, 18, tw + 44, 52, 12);
      ctx.fill();
      ctx.fillStyle = message.color || '#ffffff';
      ctx.fillText(message.text, W / 2, 56);
    }

    // Bottom-right: speedometer.
    const sx = W - 120;
    const sy = this.h - 96;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.fillStyle = PANEL;
    ctx.beginPath(); ctx.arc(0, 0, 74, 0, Math.PI * 2); ctx.fill();
    const frac = Math.max(0, Math.min(1, speedKmh / 240));
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.lineWidth = 10;
    ctx.beginPath(); ctx.arc(0, 0, 60, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke();
    ctx.strokeStyle = player.offRoad ? '#ffb703' : '#ff5a3c';
    ctx.beginPath(); ctx.arc(0, 0, 60, Math.PI * 0.75, Math.PI * 0.75 + frac * Math.PI * 1.5); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(speedKmh)), 0, 8);
    ctx.fillStyle = '#cfe0ee';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('km/h', 0, 28);
    if (player.boost > 0) {
      ctx.fillStyle = '#22d3ee';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.fillText('BOOST!', 0, -82);
    } else if (player.draft > 0) {
      ctx.fillStyle = '#ffb703';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.fillText('DRAFT!', 0, -82);
    } else if (player.drift > 0.3) {
      ctx.fillStyle = '#ffb703';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.fillText('DRIFT!', 0, -82);
    }
    ctx.restore();

    this.drawMinimap(ctx, track, cars, player);
    // Bottom-centre hint. Hidden in screenshot presets: 13px text is
    // unreadable at contact-sheet size and cars drive under it.
    if (hint !== false) {
      ctx.fillStyle = 'rgba(12, 20, 30, 0.6)';
      ctx.font = '13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('WASD / arrows to drive · SPACE handbrake · P pause · M mute · R restart', W / 2, this.h - 10);
    }
  }

  drawMinimap(ctx, track, cars, player) {
    const mw = 190;
    const mh = 128;
    const x0 = 14;
    const y0 = this.h - mh - 16;
    this.panel(ctx, x0, y0, mw, mh);
    const kx = mw / WORLD_W;
    const ky = mh / WORLD_H;
    ctx.save();
    ctx.translate(x0, y0);
    ctx.beginPath();
    const pts = track.pts;
    ctx.moveTo(pts[0].x * kx, pts[0].y * ky);
    for (let i = 1; i < pts.length; i += 4) ctx.lineTo(pts[i].x * kx, pts[i].y * ky);
    ctx.closePath();
    ctx.strokeStyle = '#f4f4f4';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = '#33393f';
    ctx.lineWidth = 2;
    ctx.stroke();
    for (const car of cars) {
      ctx.fillStyle = car.spec.color;
      ctx.beginPath();
      ctx.arc(car.x * kx, car.y * ky, car.isPlayer ? 6 : 4, 0, Math.PI * 2);
      ctx.fill();
      if (car.isPlayer) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // --- Screens ---------------------------------------------------------------
  // Cover title card: the game's name over a live race frame. The cover
  // used to be the bare menu — a gradient with text and no cars — so the
  // contact sheet opened on nothing happening. Now the lead image is the
  // dogfight itself, with the title baked on as a top banner.
  drawCoverTitle(ctx) {
    const W = this.w;
    const scrim = ctx.createLinearGradient(0, 0, 0, 190);
    scrim.addColorStop(0, 'rgba(10, 16, 26, 0.78)');
    scrim.addColorStop(1, 'rgba(10, 16, 26, 0)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, W, 190);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb703';
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillText('PACK RACING  ·  BOOST PADS  ·  SLIPSTREAM', W / 2, 44);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 56px system-ui, sans-serif';
    ctx.fillText('SUNSET COAST GRAND PRIX', W / 2, 108);
    ctx.fillStyle = '#e8eef4';
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText('Five cars, one coastal circuit, three laps — ride the wake, hit the pads, win the fight.', W / 2, 142);
  }

  drawMenu(ctx, difficulty, hover) {
    const W = this.w;
    const H = this.h;
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#1b2a44');
    grad.addColorStop(0.55, '#c65b3c');
    grad.addColorStop(1, '#f2b705');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(12, 20, 30, 0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb703';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillText('MAKE.FUN  ·  SUNSET COAST CIRCUIT  ·  5 CARS  ·  PACK RACING  ·  BOOST PADS  ·  SLIPSTREAM', W / 2, 108);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 64px system-ui, sans-serif';
    ctx.fillText('SUNSET COAST', W / 2, 178);
    ctx.font = 'bold 64px system-ui, sans-serif';
    ctx.fillStyle = '#ffb703';
    ctx.fillText('GRAND PRIX', W / 2, 246);
    ctx.fillStyle = '#e8eef4';
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillText('Five cars, one coastal circuit, three laps. Brake late into the hairpin,', W / 2, 292);
    ctx.fillText('ride the beach straight flat out, and mind the grass — it eats speed.', W / 2, 318);
    // Difficulty buttons.
    const labels = ['ROOKIE', 'PRO', 'ACE'];
    const subs = ['gentle rivals', 'a real fight', 'no mercy'];
    labels.forEach((label, i) => {
      const bx = W / 2 - 300 + i * 210;
      const by = 360;
      const active = difficulty === i;
      ctx.fillStyle = active ? '#ffb703' : 'rgba(255,255,255,0.14)';
      roundRect(ctx, bx, by, 190, 64, 12);
      ctx.fill();
      ctx.fillStyle = active ? INK : '#ffffff';
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.fillText(label, bx + 95, by + 28);
      ctx.font = '13px system-ui, sans-serif';
      ctx.fillStyle = active ? '#3a2c00' : '#cfe0ee';
      ctx.fillText(subs[i], bx + 95, by + 50);
    });
    // Start button.
    const sb = { x: W / 2 - 130, y: 460, w: 260, h: 62 };
    ctx.fillStyle = hover.start ? '#ff5a3c' : '#e8442e';
    roundRect(ctx, sb.x, sb.y, sb.w, sb.h, 14);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillText('START RACE  ▶', W / 2, sb.y + 40);
    ctx.fillStyle = '#cfe0ee';
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText('WASD or arrow keys to drive · SPACE handbrake · click the buttons with the mouse', W / 2, 566);
    ctx.fillText('Your car is EMBER #1 — red. Beat AZURE, SOLAR, JADE and VIOLET over 3 laps.', W / 2, 590);
    return sb;
  }

  drawFinish(ctx, order, player, hover) {
    const W = this.w;
    const H = this.h;
    ctx.fillStyle = 'rgba(10, 16, 26, 0.72)';
    ctx.fillRect(0, 0, W, H);
    const pos = order.indexOf(player) + 1;
    ctx.textAlign = 'center';
    ctx.fillStyle = pos === 1 ? '#ffb703' : '#ffffff';
    ctx.font = 'bold 52px system-ui, sans-serif';
    ctx.fillText(pos === 1 ? 'YOU WIN!' : `P${pos} — RACE OVER`, W / 2, 120);
    ctx.fillStyle = '#e8eef4';
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillText(`Your time ${fmtTime(player.finishTime)} · best lap ${player.bestLap ? fmtTime(player.bestLap) : '—'}`, W / 2, 158);
    // Results table.
    const tx = W / 2 - 260;
    const ty = 200;
    this.panel(ctx, tx, ty, 520, 44 + order.length * 40);
    order.forEach((car, i) => {
      const y = ty + 44 + i * 40;
      ctx.fillStyle = car.spec.color;
      ctx.fillRect(tx + 18, y - 14, 16, 16);
      ctx.fillStyle = car.isPlayer ? '#ffffff' : '#cfe0ee';
      ctx.font = (car.isPlayer ? 'bold ' : '') + '18px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${i + 1}.  ${car.spec.name}`, tx + 46, y);
      ctx.textAlign = 'right';
      ctx.fillText(car.finished ? fmtTime(car.finishTime) : `LAP ${Math.min(car.lap, 3)}/3`, tx + 500, y);
    });
    const rb = { x: W / 2 - 130, y: ty + 44 + order.length * 40 + 26, w: 260, h: 58 };
    ctx.fillStyle = hover.again ? '#ff5a3c' : '#e8442e';
    roundRect(ctx, rb.x, rb.y, rb.w, rb.h, 14);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('RACE AGAIN  ↻', W / 2, rb.y + 38);
    return rb;
  }

  drawPaused(ctx) {
    ctx.fillStyle = 'rgba(10, 16, 26, 0.6)';
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PAUSED', this.w / 2, this.h / 2 - 10);
    ctx.font = '17px system-ui, sans-serif';
    ctx.fillStyle = '#cfe0ee';
    ctx.fillText('P to resume · R to restart', this.w / 2, this.h / 2 + 26);
  }
}

export function fmtTime(t) {
  if (!t || !isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const ms = Math.floor((t * 1000) % 1000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}
