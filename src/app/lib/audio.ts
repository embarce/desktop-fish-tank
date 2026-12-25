/** Only synthesized sound: no audio file is loaded or fetched. Sound is opt-in. */
export class PondAudio {
  private ctx: AudioContext | null = null;
  enabled = false;
  ambient = false;
  private ambience: AudioBufferSourceNode | null = null;
  set({ enabled, ambient }: { enabled: boolean; ambient?: boolean }): void {
    this.enabled = enabled;
    if (ambient !== undefined) this.ambient = ambient;
    if (!enabled || !this.ambient) { this.ambience?.stop(); this.ambience = null; }
    else if (this.ctx && !this.ambience) this.bubbles();
  }
  async tone(kind: 'food' | 'ripple' | 'soft'): Promise<void> {
    if (!this.enabled) return;
    try {
      const ctx = this.ctx ?? (this.ctx = new AudioContext());
      if (ctx.state !== 'running') await ctx.resume();
      const tone = ctx.createOscillator(); const gain = ctx.createGain(); const now = ctx.currentTime;
      tone.type = 'sine'; tone.frequency.setValueAtTime(kind === 'food' ? 520 : 390, now);
      tone.frequency.exponentialRampToValueAtTime(kind === 'food' ? 880 : 230, now + .085);
      gain.gain.setValueAtTime(.0001, now); gain.gain.exponentialRampToValueAtTime(.055, now + .012); gain.gain.exponentialRampToValueAtTime(.0001, now + .11);
      tone.connect(gain).connect(ctx.destination); tone.start(now); tone.stop(now + .12);
    } catch { this.enabled = false; }
  }
  /** Very soft bubble-pop for hot water; never an alarm or beep. Only audible when water sound is on. */
  bubblePop(strength = .4): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    try {
      const ctx = this.ctx, now = ctx.currentTime;
      const tone = ctx.createOscillator(); const gain = ctx.createGain();
      tone.type = 'sine'; tone.frequency.setValueAtTime(180 + Math.random() * 90, now);
      tone.frequency.exponentialRampToValueAtTime(320 + Math.random() * 130, now + .055);
      gain.gain.setValueAtTime(.0001, now);
      gain.gain.exponentialRampToValueAtTime(.012 * Math.max(.1, strength), now + .008);
      gain.gain.exponentialRampToValueAtTime(.0001, now + .085);
      tone.connect(gain).connect(ctx.destination); tone.start(now); tone.stop(now + .1);
    } catch { /* audio is optional; never interrupt the tank */ }
  }
  private bubbles(): void {
    if (!this.ctx || !this.ambient || !this.enabled) return;
    const length = this.ctx.sampleRate * 2; const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate); const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) { last = (last + (Math.random() - .5) * .015) * .998; data[i] = last + Math.sin(i * .025) * .006; }
    const sound = this.ctx.createBufferSource(); sound.buffer = buffer; sound.loop = true;
    const filter = this.ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 400;
    const gain = this.ctx.createGain(); gain.gain.value = .12;
    sound.connect(filter).connect(gain).connect(this.ctx.destination); sound.start(); this.ambience = sound;
  }
}
