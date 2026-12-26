/**
 * Procedural Web Audio synthesizer for Drives Road.
 * Generates engine RPM hum, tire drift screech, nitro hiss, and horn with zero external files.
 */
export class EngineSound {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private screechGain: GainNode | null = null;
  private nitroGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private enabled = false;

  public start(enable: boolean): void {
    this.enabled = enable;
    if (!enable) {
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
      }
      return;
    }

    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.25;
      this.masterGain.connect(this.ctx.destination);

      // Engine harmonic oscillator pair
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.0;
      const engineFilter = this.ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 420;
      this.engineGain.connect(engineFilter);
      engineFilter.connect(this.masterGain);
      this.engineFilter = engineFilter;

      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 55;
      this.engineOsc.connect(this.engineGain);
      this.engineOsc.start();

      this.engineSubOsc = this.ctx.createOscillator();
      this.engineSubOsc.type = 'triangle';
      this.engineSubOsc.frequency.value = 28;
      this.engineSubOsc.connect(this.engineGain);
      this.engineSubOsc.start();

      // Shared white noise buffer for tire screech & nitro boost
      const bufSize = this.ctx.sampleRate * 1.5;
      const noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

      // Drift tire screech (bandpass noise)
      const screechSrc = this.ctx.createBufferSource();
      screechSrc.buffer = noiseBuf;
      screechSrc.loop = true;
      const screechFilter = this.ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.value = 1450;
      screechFilter.Q.value = 6.5;
      this.screechGain = this.ctx.createGain();
      this.screechGain.gain.value = 0;
      screechSrc.connect(screechFilter);
      screechFilter.connect(this.screechGain);
      this.screechGain.connect(this.masterGain);
      screechSrc.start();

      // Nitro whoosh (highpass noise)
      const nitroSrc = this.ctx.createBufferSource();
      nitroSrc.buffer = noiseBuf;
      nitroSrc.loop = true;
      const nitroFilter = this.ctx.createBiquadFilter();
      nitroFilter.type = 'bandpass';
      nitroFilter.frequency.value = 620;
      nitroFilter.Q.value = 1.1;
      this.nitroGain = this.ctx.createGain();
      this.nitroGain.gain.value = 0;
      nitroSrc.connect(nitroFilter);
      nitroFilter.connect(this.nitroGain);
      this.nitroGain.connect(this.masterGain);
      nitroSrc.start();

      // Speed-dependent aerodynamic wind & road rush ambience
      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;
      const windFilter = this.ctx.createBiquadFilter();
      windFilter.type = 'lowpass';
      windFilter.frequency.value = 520;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0;
      windSrc.connect(windFilter);
      windFilter.connect(this.windGain);
      this.windGain.connect(this.masterGain);
      windSrc.start();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(0.24, this.ctx.currentTime, 0.1);
    }
  }

  public update(
    speedRatio: number,
    throttle: boolean,
    drifting: boolean,
    boosting: boolean,
    volume = 1,
    opts?: { speedMs?: number; interiorMuffle?: boolean }
  ): void {
    if (!this.ctx || !this.enabled || !this.engineOsc || !this.engineSubOsc || !this.engineGain || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const clamped = Math.max(0, Math.min(1.2, speedRatio));
    const baseFreq = 46 + clamped * 145 + (boosting ? 35 : 0);
    const muffle = opts?.interiorMuffle ? 0.58 : 1.0;

    this.masterGain.gain.setTargetAtTime(0.22 * volume, t, 0.08);
    this.engineOsc.frequency.setTargetAtTime(baseFreq, t, 0.07);
    this.engineSubOsc.frequency.setTargetAtTime(baseFreq * 0.5, t, 0.07);
    this.engineGain.gain.setTargetAtTime((throttle ? 0.28 : 0.11) * (opts?.interiorMuffle ? 0.78 : 1.0), t, 0.1);
    this.engineFilter?.frequency.setTargetAtTime((380 + clamped * 260) * muffle, t, 0.08);

    this.screechGain?.gain.setTargetAtTime((drifting ? 0.18 : 0) * muffle, t, 0.05);
    this.nitroGain?.gain.setTargetAtTime(boosting ? 0.22 : 0, t, 0.06);
    const windAmt = Math.min(0.16, ((opts?.speedMs ?? 0) / 60) * 0.16) * (opts?.interiorMuffle ? 0.45 : 1.0);
    this.windGain?.gain.setTargetAtTime(windAmt, t, 0.12);
  }

  public triggerShift(): void {
    if (!this.ctx || !this.enabled || !this.engineGain) return;
    const t = this.ctx.currentTime;
    // Brief authentic torque-cut dip during transmission shift
    this.engineGain.gain.setValueAtTime(0.05, t);
    this.engineGain.gain.linearRampToValueAtTime(0.26, t + 0.11);
  }

  public horn(): void {
    if (!this.ctx || !this.enabled || !this.masterGain) return;
    const t = this.ctx.currentTime;
    for (const freq of [392, 494]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.36);
    }
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
