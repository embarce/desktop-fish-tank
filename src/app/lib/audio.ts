import { defaultSoundMix, isSoundSilent, normalizeSoundMix, type SoundMix } from '../domain/sound';

type Channel = 'current' | 'rain' | 'bubbles' | 'warm' | 'piano';
interface Track { source: AudioBufferSourceNode; gain: GainNode; kind: string; }
const CHANNELS: readonly Channel[] = ['current', 'rain', 'bubbles', 'warm', 'piano'];

/** Only synthesized sound: no audio file is loaded or fetched. Sound is opt-in. */
export class PondAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private tracks = new Map<Channel, Track>();
  private mix: SoundMix = defaultSoundMix();
  private suspendTimer = 0;
  enabled = false;
  ambient = false;

  /** Existing callers only pass enabled/ambient; new callers also pass the saved mix. */
  set({ enabled, ambient, mix }: { enabled: boolean; ambient?: boolean; mix?: SoundMix }): void {
    this.enabled = enabled;
    if (ambient !== undefined) this.ambient = ambient;
    if (mix) this.mix = normalizeSoundMix(mix);
    if (!enabled || isSoundSilent(this.mix)) { this.silence(); return; }
    this.applyMix();
  }

  setMix(mix: SoundMix): void {
    this.mix = normalizeSoundMix(mix);
    if (this.enabled) {
      if (isSoundSilent(this.mix)) this.silence();
      else this.applyMix();
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof AudioContext === 'undefined') return null;
    try {
      const ctx = new AudioContext();
      const master = ctx.createGain(); master.gain.value = 0;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -18; limiter.knee.value = 18; limiter.ratio.value = 6; limiter.attack.value = .01; limiter.release.value = .25;
      master.connect(limiter).connect(ctx.destination);
      this.ctx = ctx; this.master = master;
      return ctx;
    } catch { this.enabled = false; return null; }
  }

  private applyMix(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.master) return;
    window.clearTimeout(this.suspendTimer);
    void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime((this.mix.master / 100) * .72, now, .12);
    for (const channel of CHANNELS) {
      const level = this.mix[channel];
      const existing = this.tracks.get(channel);
      if (level <= 0) {
        if (existing) {
          existing.gain.gain.setTargetAtTime(0, now, .08);
          this.stopTrack(existing, 280);
          this.tracks.delete(channel);
        }
        continue;
      }
      const kind = channel === 'warm' ? this.mix.warmSource : 'default';
      if (existing && existing.kind !== kind) {
        existing.gain.gain.setTargetAtTime(0, now, .06);
        this.stopTrack(existing, 220);
        this.tracks.delete(channel);
      }
      const track = this.tracks.get(channel) ?? this.createTrack(channel, kind);
      if (!track) continue;
      this.tracks.set(channel, track);
      track.gain.gain.setTargetAtTime((level / 100) * .24, now, .12);
    }
  }

  private createTrack(channel: Channel, kind: string): Track | null {
    const ctx = this.ctx, master = this.master;
    if (!ctx || !master) return null;
    try {
      const source = ctx.createBufferSource(); source.buffer = this.makeBuffer(channel, kind); source.loop = true;
      const gain = ctx.createGain(); gain.gain.value = 0;
      let node: AudioNode = source;
      if (channel === 'current') {
        const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 420; filter.Q.value = .35;
        const wobble = ctx.createOscillator(); const wobbleGain = ctx.createGain();
        wobble.frequency.value = .06; wobbleGain.gain.value = 70; wobble.connect(wobbleGain).connect(filter.frequency); wobble.start();
        node = node.connect(filter);
      } else if (channel === 'rain') {
        const filter = ctx.createBiquadFilter(); filter.type = 'bandpass'; filter.frequency.value = 1900; filter.Q.value = .55;
        node = node.connect(filter);
      } else if (channel === 'bubbles') {
        const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 1500;
        node = node.connect(filter);
      } else if (channel === 'warm') {
        const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = kind === 'tape' ? 1100 : 680;
        node = node.connect(filter);
      } else {
        const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 1250; filter.Q.value = .4;
        node = node.connect(filter);
      }
      node.connect(gain).connect(master);
      source.start();
      return { source, gain, kind };
    } catch { return null; }
  }

  private makeBuffer(channel: Channel, kind: string): AudioBuffer {
    const ctx = this.ctx!;
    const seconds = channel === 'piano' ? 16 : 5;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    if (channel === 'current') {
      let last = 0;
      for (let i = 0; i < length; i++) { last = (last + (Math.random() - .5) * .018) * .997; data[i] = last * 2.2 + Math.sin(i / ctx.sampleRate * .24) * .006; }
    } else if (channel === 'rain') {
      for (let i = 0; i < length; i++) data[i] = (Math.random() - .5) * .055;
      const drops = Math.floor(seconds * 24);
      for (let d = 0; d < drops; d++) {
        const at = Math.floor(Math.random() * (length - 500)); const amp = .08 + Math.random() * .12;
        for (let k = 0; k < 220; k++) data[at + k]! += Math.sin(k * .13) * amp * Math.exp(-k / 45);
      }
    } else if (channel === 'bubbles') {
      const pops = Math.floor(seconds * 2.4);
      for (let p = 0; p < pops; p++) {
        const at = Math.floor(Math.random() * (length - 1400)); const amp = .12 + Math.random() * .12; const freq = 170 + Math.random() * 160;
        for (let k = 0; k < 900; k++) data[at + k]! += Math.sin(k / ctx.sampleRate * Math.PI * 2 * (freq + k * .22)) * amp * Math.exp(-k / 110);
      }
    } else if (channel === 'warm') {
      let last = 0;
      for (let i = 0; i < length; i++) {
        last = (last + (Math.random() - .5) * (kind === 'tape' ? .012 : .025)) * .996;
        data[i] = last * (kind === 'tape' ? 1.25 : 2.1) + (Math.random() - .5) * (kind === 'tape' ? .022 : .008);
      }
      if (kind === 'fire') for (let c = 0; c < 28; c++) { const at = Math.floor(Math.random() * (length - 300)); for (let k = 0; k < 90; k++) data[at + k]! += (Math.random() - .5) * .18 * Math.exp(-k / 18); }
      else for (let i = 0; i < length; i++) data[i]! *= .82 + .18 * Math.sin(i / ctx.sampleRate * Math.PI * 2 * .7);
    } else {
      // Original sparse pentatonic notes; no sampled or copyrighted melody.
      const scale = [261.63, 293.66, 329.63, 392, 440, 523.25];
      for (let n = 0; n < 16; n++) {
        const at = Math.floor((n * 2 + Math.random() * 2) * ctx.sampleRate);
        if (at >= length - 1000) continue;
        const freq = scale[(n * 3 + Math.floor(n / 4)) % scale.length]!; const amp = .055 + (n % 3) * .012;
        for (let k = 0; k < Math.floor(ctx.sampleRate * 2.6) && at + k < length; k++) {
          const t = k / ctx.sampleRate; const env = Math.min(1, t * 18) * Math.exp(-t * 1.8);
          data[at + k]! += (Math.sin(2 * Math.PI * freq * t) * .65 + Math.sin(2 * Math.PI * freq * 2 * t) * .2) * amp * env;
        }
      }
    }
    return buffer;
  }

  private stopTrack(track: Track, delay: number): void {
    window.setTimeout(() => { try { track.source.stop(); } catch { /* already stopped */ } track.source.disconnect(); track.gain.disconnect(); }, delay);
  }

  private silence(): void {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(0, now, .09);
    for (const track of this.tracks.values()) this.stopTrack(track, 260);
    this.tracks.clear();
    window.clearTimeout(this.suspendTimer);
    this.suspendTimer = window.setTimeout(() => { if (!this.enabled) void this.ctx?.suspend().catch(() => {}); }, 320);
  }

  fadeOut(seconds: number): void {
    if (!this.enabled) return;
    this.enabled = false;
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime, hold = Math.max(.2, seconds);
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(0, now + hold);
    for (const track of this.tracks.values()) this.stopTrack(track, Math.ceil(hold * 1000) + 60);
    this.tracks.clear();
  }

  async tone(kind: 'food' | 'ripple' | 'soft'): Promise<void> {
    if (!this.enabled || !this.mix.feedback) return;
    try {
      const ctx = this.ensureContext(); if (!ctx || !this.master) return;
      if (ctx.state !== 'running') await ctx.resume();
      const tone = ctx.createOscillator(); const gain = ctx.createGain(); const now = ctx.currentTime;
      tone.type = 'sine'; tone.frequency.setValueAtTime(kind === 'food' ? 520 : 390, now);
      tone.frequency.exponentialRampToValueAtTime(kind === 'food' ? 880 : 230, now + .085);
      gain.gain.setValueAtTime(.0001, now); gain.gain.exponentialRampToValueAtTime(.055, now + .012); gain.gain.exponentialRampToValueAtTime(.0001, now + .11);
      tone.connect(gain).connect(this.master); tone.start(now); tone.stop(now + .12);
    } catch { this.enabled = false; }
  }

  /** Very soft bubble-pop for hot water; never an alarm or beep. Only audible when water sound is on. */
  bubblePop(strength = .4): void {
    if (!this.enabled || !this.mix.feedback || !this.ctx || !this.master || this.ctx.state !== 'running') return;
    try {
      const ctx = this.ctx, now = ctx.currentTime;
      const tone = ctx.createOscillator(); const gain = ctx.createGain();
      tone.type = 'sine'; tone.frequency.setValueAtTime(180 + Math.random() * 90, now);
      tone.frequency.exponentialRampToValueAtTime(320 + Math.random() * 130, now + .055);
      gain.gain.setValueAtTime(.0001, now);
      gain.gain.exponentialRampToValueAtTime(.012 * Math.max(.1, strength), now + .008);
      gain.gain.exponentialRampToValueAtTime(.0001, now + .085);
      tone.connect(gain).connect(this.master); tone.start(now); tone.stop(now + .1);
    } catch { /* audio is optional; never interrupt the tank */ }
  }

  shutdown(): void {
    window.clearTimeout(this.suspendTimer);
    this.enabled = false;
    for (const track of this.tracks.values()) { try { track.source.stop(); } catch { /* already stopped */ } }
    this.tracks.clear();
    void this.ctx?.close().catch(() => {});
    this.ctx = null; this.master = null;
  }
}
