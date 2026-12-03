// Sunset Coast Grand Prix — sound.
// Everything is synthesised with WebAudio: no audio files, no network.
// Engine hum follows speed, skids hiss, bumps thud, gates chime and the
// start lights beep. Silent until the first user gesture (browsers demand
// it) and entirely skipped in screenshot mode.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.skidGain = null;
    this.lastSkid = 0;
  }

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    } catch { this.ctx = null; return; }
    // Engine: two detuned saws through a low-pass, pitch follows speed.
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 55;
    const osc2 = this.ctx.createOscillator();
    osc2.type = 'square';
    osc2.frequency.value = 28;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    const g2 = this.ctx.createGain();
    g2.gain.value = 0.4;
    this.engineOsc.connect(filter);
    osc2.connect(g2); g2.connect(filter);
    filter.connect(this.engineGain);
    this.engineGain.connect(this.ctx.destination);
    this.engineOsc.start(); osc2.start();
    this.engineOsc2 = osc2;
    // Skid: looped filtered noise, gain driven by the game each frame.
    const len = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf; noise.loop = true;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.7;
    this.skidGain = this.ctx.createGain();
    this.skidGain.gain.value = 0;
    noise.connect(bp); bp.connect(this.skidGain);
    this.skidGain.connect(this.ctx.destination);
    noise.start();
  }

  engine(speedRatio, racing) {
    if (!this.ctx || this.muted) return;
    const target = racing ? 0.05 + speedRatio * 0.075 : 0;
    this.engineGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    const f = 52 + speedRatio * 165;
    this.engineOsc.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.06);
    this.engineOsc2.frequency.setTargetAtTime(f * 0.5 + 3, this.ctx.currentTime, 0.06);
  }

  skid(amount) {
    if (!this.ctx || this.muted) return;
    const now = performance.now();
    if (now - this.lastSkid < 50) return;
    this.lastSkid = now;
    this.skidGain.gain.setTargetAtTime(amount * 0.16, this.ctx.currentTime, 0.05);
  }

  blip(freq, dur, type, vol) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type || 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol || 0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.ctx.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }

  countBeep(final) { this.blip(final ? 880 : 440, final ? 0.5 : 0.16, 'square', 0.12); }
  gateChime() { this.blip(660, 0.12, 'sine', 0.12); setTimeout(() => this.blip(990, 0.18, 'sine', 0.1), 70); }
  bump(hard) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(hard ? 110 : 80, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.18);
    g.gain.setValueAtTime(hard ? 0.5 : 0.25, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(g); g.connect(this.ctx.destination);
    o.start(t); o.stop(t + 0.22);
  }

  fanfare() {
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.blip(f, 0.4, 'triangle', 0.16), i * 130));
  }
}
