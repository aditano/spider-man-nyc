/** Lightweight procedural SFX via Web Audio API (original / CC0-style). */
export class GameAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this._amb = null;
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  startAmbience() {
    const ctx = this.ensure();
    if (!ctx || this._amb) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 280;
    osc.type = 'sawtooth';
    osc.frequency.value = 55;
    gain.gain.value = 0.018;
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    this._amb = { osc, gain };
  }

  swingAttach() {
    this._blip(880, 0.08, 'triangle', 0.08);
    this._noiseBurst(0.05, 0.04);
  }

  swingRelease() {
    this._blip(320, 0.12, 'sine', 0.06);
  }

  zip() {
    this._sweep(400, 1200, 0.18, 0.07);
  }

  collect() {
    this._blip(660, 0.06, 'square', 0.05);
    setTimeout(() => this._blip(990, 0.08, 'square', 0.05), 60);
  }

  land() {
    this._noiseBurst(0.08, 0.05);
  }

  _blip(freq, dur, type, vol) {
    const ctx = this.ensure();
    if (!ctx || !this.enabled) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.02);
  }

  _sweep(from, to, dur, vol) {
    const ctx = this.ensure();
    if (!ctx || !this.enabled) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(from, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(to, ctx.currentTime + dur);
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.02);
  }

  _noiseBurst(dur, vol) {
    const ctx = this.ensure();
    if (!ctx || !this.enabled) return;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = buffer;
    gain.gain.value = vol;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }
}
