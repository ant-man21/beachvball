// Every sound is made here from noise and tones: no audio files.
export class Sound {
  on = true;
  private ac: AudioContext | null = null;
  private out!: GainNode;
  private hiss!: AudioBuffer;

  /** Browsers only allow sound after a touch. */
  unlock(): void {
    if (!this.on) return;
    if (!this.ac) {
      try { this.ac = new AudioContext(); } catch { return; }
      const ac = this.ac;
      this.out = ac.createGain();
      this.out.gain.value = 0.55;
      this.out.connect(ac.destination);
      this.hiss = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = this.hiss.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ac.state === 'suspended') void this.ac.resume();
  }
  private noise(kind: BiquadFilterType, f0: number, f1: number, secs: number, vol: number, attack = 0.002, wait = 0): void {
    if (!this.ac || !this.on) return;
    const t = this.ac.currentTime + wait, s = this.ac.createBufferSource(), f = this.ac.createBiquadFilter(), g = this.ac.createGain();
    s.buffer = this.hiss; s.loop = true;
    f.type = kind; f.Q.value = 0.9;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + secs);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random() * 0.5); s.stop(t + secs + 0.02);
  }
  private tone(kind: OscillatorType, f0: number, f1: number, secs: number, vol: number, wait = 0): void {
    if (!this.ac || !this.on) return;
    const t = this.ac.currentTime + wait, o = this.ac.createOscillator(), g = this.ac.createGain();
    o.type = kind;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + secs);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
    o.connect(g).connect(this.out);
    o.start(t); o.stop(t + secs + 0.02);
  }

  bump(good: boolean): void { this.tone('sine', good ? 230 : 170, 90, 0.13, 0.7); this.noise('lowpass', 1400, 300, 0.07, 0.35); }
  set(good: boolean): void { this.tone('sine', good ? 520 : 380, 260, 0.08, 0.35); this.noise('bandpass', 2400, 1200, 0.04, 0.2); }
  /** The crack of a hit: k is how clean, 0..1. */
  spike(k: number): void {
    this.noise('highpass', 1800, 700, 0.06 + k * 0.05, 0.5 + k * 0.5);
    this.tone('triangle', 330 + k * 60, 55, 0.16 + k * 0.08, 0.9);
    if (k > 0.8) this.tone('sine', 95, 38, 0.32, 0.9);
  }
  block(): void { this.tone('square', 190, 70, 0.12, 0.35); this.noise('bandpass', 900, 300, 0.12, 0.8); }
  sand(hard: boolean): void { this.noise('lowpass', hard ? 2600 : 1200, 200, hard ? 0.34 : 0.18, hard ? 0.9 : 0.4); if (hard) this.tone('sine', 110, 40, 0.24, 0.8); }
  jump(): void { this.noise('bandpass', 500, 1500, 0.13, 0.16, 0.03); }
  wobble(): void { this.tone('sine', 900, 620, 0.07, 0.12); }
  miss(): void { this.noise('bandpass', 1600, 500, 0.16, 0.3, 0.03); }
  net(): void { this.noise('bandpass', 700, 400, 0.18, 0.4); }
  whistle(): void { this.tone('square', 2300, 2350, 0.16, 0.05); this.tone('square', 2300, 2280, 0.3, 0.05, 0.2); }
  crowd(k: number): void { this.noise('bandpass', 700, 1300, 0.9 + k, 0.12 + k * 0.28, 0.16); if (k > 0.6) this.noise('bandpass', 1700, 2300, 1.1, 0.12, 0.25, 0.1); }
  tick(): void { this.tone('square', 660, 880, 0.05, 0.08); }
  point(yours: boolean): void { const n = yours ? [523, 659, 784] : [330, 294]; n.forEach((f, i) => this.tone('square', f, f, 0.1, 0.09, i * 0.09)); }
}
