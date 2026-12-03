/**
 * Original Multi-Movement Procedural Film Score (Web Audio API)
 * Adapts timbre, harmony, and rhythmic pace seamlessly across the 30s Chengdu -> Earth journey.
 */
export class EvolutionFilmScore {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private delayNode: DelayNode | null = null;
  private padFilter: BiquadFilterNode | null = null;
  private muted = false;
  private lastChordIdx = -1;
  private lastPulseIdx = -1;
  private lastMelodyIdx = -1;

  // 7 Harmonic Movements mapped cleanly to the 30s story arc (D Major / B Minor cinematic palette)
  private readonly chords = [
    { start: 0.0, root: 61.74, notes: [123.47, 185.0, 220.0, 293.66], cutoff: 520 },      // 2D GIS: Bm7
    { start: 3.8, root: 49.0, notes: [146.83, 196.0, 246.94, 369.99], cutoff: 950 },      // 3D Terrain & City: Gmaj7
    { start: 8.6, root: 73.42, notes: [146.83, 220.0, 293.66, 369.99], cutoff: 1250 },    // Command Hall 32:9: Dmaj7
    { start: 12.2, root: 55.0, notes: [164.81, 220.0, 277.18, 329.63], cutoff: 1500 },    // VR Sandbox Big Data: Aadd9
    { start: 16.0, root: 61.74, notes: [146.83, 185.0, 246.94, 369.99, 440.0], cutoff: 1950 }, // AI Agents Over Chengdu: Bm9
    { start: 20.5, root: 49.0, notes: [146.83, 196.0, 293.66, 369.99, 493.88], cutoff: 2400 }, // AI Evolution: Gmaj9
    { start: 24.2, root: 73.42, notes: [146.83, 220.0, 293.66, 369.99, 440.0, 587.33], cutoff: 2900 }, // Earth & Satellites: Dmaj9 Epic
  ];

  private readonly motif = [
    293.66, 369.99, 440.0, 587.33, 554.37, 440.0, 369.99, 329.63,
    293.66, 392.0, 493.88, 587.33, 659.25, 587.33, 493.88, 440.0,
  ];

  public ensureUnlocked(): boolean {
    if (typeof window === 'undefined') return false;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : 0.44, this.ctx.currentTime);

      // Spacious cinematic delay bus
      this.delayNode = this.ctx.createDelay(1.2);
      this.delayNode.delayTime.value = 0.34;
      const fb = this.ctx.createGain();
      fb.gain.value = 0.35;
      const dFilter = this.ctx.createBiquadFilter();
      dFilter.type = 'lowpass';
      dFilter.frequency.value = 2200;

      this.delayNode.connect(dFilter);
      dFilter.connect(fb);
      fb.connect(this.delayNode);
      dFilter.connect(this.masterGain);

      this.padFilter = this.ctx.createBiquadFilter();
      this.padFilter.type = 'lowpass';
      this.padFilter.frequency.value = 600;
      this.padFilter.Q.value = 0.7;
      this.padFilter.connect(this.masterGain);

      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx.state === 'running';
  }

  public isBlocked(): boolean {
    return !this.ctx || this.ctx.state !== 'running';
  }

  public setMuted(mute: boolean) {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.44, this.ctx.currentTime, 0.08);
    }
  }

  public resetTracking() {
    this.lastChordIdx = -1;
    this.lastPulseIdx = -1;
    this.lastMelodyIdx = -1;
  }

  public suspend() {
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  public dispose() {
    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.masterGain = null;
    this.delayNode = null;
    this.padFilter = null;
  }

  public update(t: number, isPlaying: boolean) {
    if (!isPlaying || this.muted || !this.ctx || this.ctx.state !== 'running') return;

    // 1. Chord & Orchestral Swell transitions
    let cIdx = 0;
    for (let i = this.chords.length - 1; i >= 0; i--) {
      if (t >= this.chords[i].start) {
        cIdx = i;
        break;
      }
    }
    if (cIdx !== this.lastChordIdx) {
      this.lastChordIdx = cIdx;
      this.playChordPad(this.chords[cIdx], cIdx === this.chords.length - 1 ? 6.2 : 4.8);
    }

    // 2. Scene-Responsive Rhythmic Pulse (Purposeful tech pulse inside Command Hall & AI Agent phases!)
    const inTechPulse = t >= 7.8 && t <= 23.6;
    if (inTechPulse) {
      // Slightly faster cadence when AI Agents accelerate above Chengdu (16s..23.6s)
      const pulseStep = t >= 16.0 ? 0.28 : 0.36;
      const pIdx = Math.floor(t / pulseStep);
      if (pIdx !== this.lastPulseIdx) {
        this.lastPulseIdx = pIdx;
        const root = this.chords[cIdx].root * 2;
        this.playTechPulse(pIdx % 4 === 0 ? root : root * 1.5, pIdx % 4 === 0 ? 0.14 : 0.065);
      }
    }

    // 3. Evolving Crystalline Piano / Orbital Chime Motif
    const melStep = t < 8.6 ? 0.56 : t < 16.0 ? 0.42 : t < 24.0 ? 0.34 : 0.52;
    const mIdx = Math.floor(t / melStep);
    if (mIdx !== this.lastMelodyIdx) {
      this.lastMelodyIdx = mIdx;
      const base = this.motif[mIdx % this.motif.length];
      const oct = t >= 24.0 ? 2 : t >= 16.0 && mIdx % 3 === 0 ? 2 : t < 3.8 ? 0.5 : 1;
      const intensity = t >= 24.0 ? 0.95 : 0.72 + (t / 30) * 0.25;
      this.playPluckNote(base * oct, intensity, t >= 24.0);
    }
  }

  private playChordPad(chord: { root: number; notes: number[]; cutoff: number }, dur: number) {
    if (!this.ctx || !this.padFilter || !this.masterGain) return;
    const now = this.ctx.currentTime;

    this.padFilter.frequency.cancelScheduledValues(now);
    this.padFilter.frequency.setTargetAtTime(chord.cutoff, now, 1.1);

    // Warm Cello / Sub-Foundation
    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(chord.root, now);
    subG.gain.setValueAtTime(0.001, now);
    subG.gain.linearRampToValueAtTime(0.24, now + 0.75);
    subG.gain.exponentialRampToValueAtTime(0.001, now + dur);
    sub.connect(subG);
    subG.connect(this.padFilter);
    sub.start(now);
    sub.stop(now + dur + 0.06);

    // Layered Lush Warm Strings
    chord.notes.forEach((f, i) => {
      if (!this.ctx || !this.padFilter) return;
      const o1 = this.ctx.createOscillator();
      const o2 = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o1.type = 'sawtooth';
      o2.type = 'sine';
      o1.frequency.setValueAtTime(f * (1 + (i % 2 === 0 ? 0.0024 : -0.0024)), now);
      o2.frequency.setValueAtTime(f, now);

      const peak = 0.056 / Math.sqrt(chord.notes.length);
      g.gain.setValueAtTime(0.0008, now);
      g.gain.linearRampToValueAtTime(peak, now + 1.0);
      g.gain.exponentialRampToValueAtTime(0.0008, now + dur);

      o1.connect(g);
      o2.connect(g);
      g.connect(this.padFilter);
      o1.start(now);
      o2.start(now);
      o1.stop(now + dur + 0.06);
      o2.stop(now + dur + 0.06);
    });
  }

  private playTechPulse(freq: number, amp: number) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(920, now);
    filt.frequency.exponentialRampToValueAtTime(220, now + 0.22);

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(amp, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    osc.connect(filt);
    filt.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  private playPluckNote(freq: number, intensity: number, orbitalBell: boolean) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    const filt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = orbitalBell ? 'sine' : 'triangle';
    overtone.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    overtone.frequency.setValueAtTime(freq * (orbitalBell ? 3 : 2), now);

    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(orbitalBell ? 4200 : 2400, now);
    filt.frequency.exponentialRampToValueAtTime(580, now + 1.45);

    const vol = (orbitalBell ? 0.055 : 0.072) * intensity;
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.016);
    g.gain.exponentialRampToValueAtTime(0.0005, now + (orbitalBell ? 2.2 : 1.55));

    const ovGain = this.ctx.createGain();
    ovGain.gain.value = orbitalBell ? 0.16 : 0.22;

    osc.connect(filt);
    overtone.connect(ovGain);
    ovGain.connect(filt);
    filt.connect(g);
    g.connect(this.masterGain);
    if (this.delayNode) g.connect(this.delayNode);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + 2.3);
    overtone.stop(now + 2.3);
  }
}
