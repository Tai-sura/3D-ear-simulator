import { PathologyId } from '../data/phase2Data';

/**
 * Safe, mute-by-default Web Audio API pure-tone synthesizer with capped gain (<= 0.14)
 * and smooth anti-click envelopes. Only constructs AudioContext upon user gesture.
 */
export class EarAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private filterNode: BiquadFilterNode | null = null;
  private osc1: OscillatorNode | null = null;
  private gain1: GainNode | null = null;
  private osc2: OscillatorNode | null = null;
  private gain2: GainNode | null = null;

  private enabled = false;
  private freq1 = 1000;
  private freq2: number | null = null;
  private soundDb = 65;
  private pathology: PathologyId = 'normal';

  public isEnabled(): boolean {
    return this.enabled;
  }

  public async setEnabled(next: boolean): Promise<boolean> {
    this.enabled = next;
    if (next) {
      this.ensureGraph();
      if (this.ctx && this.ctx.state === 'suspended') {
        await this.ctx.resume().catch(() => undefined);
      }
    }
    this.syncAudioParams();
    return this.enabled;
  }

  public update(params: {
    frequencyHz?: number;
    secondFrequencyHz?: number | null;
    soundDb?: number;
    pathology?: PathologyId;
  }): void {
    if (params.frequencyHz !== undefined) this.freq1 = params.frequencyHz;
    if (params.secondFrequencyHz !== undefined) this.freq2 = params.secondFrequencyHz;
    if (params.soundDb !== undefined) this.soundDb = params.soundDb;
    if (params.pathology !== undefined) this.pathology = params.pathology;
    this.syncAudioParams();
  }

  private ensureGraph(): void {
    if (this.ctx || typeof window === 'undefined') return;
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;

    const ctx = new AC();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 12000;
    filter.Q.value = 0.7;

    const master = ctx.createGain();
    master.gain.value = 0;

    const g1 = ctx.createGain();
    g1.gain.value = 0.5;
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.value = this.freq1;
    o1.connect(g1).connect(filter);

    const g2 = ctx.createGain();
    g2.gain.value = 0;
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = this.freq2 ?? 300;
    o2.connect(g2).connect(filter);

    filter.connect(master).connect(ctx.destination);
    o1.start();
    o2.start();

    this.ctx = ctx;
    this.filterNode = filter;
    this.masterGain = master;
    this.osc1 = o1;
    this.gain1 = g1;
    this.osc2 = o2;
    this.gain2 = g2;
  }

  private computeSafeTargetGain(): number {
    if (!this.enabled) return 0;
    // Map 20..120 dB smoothly into conservative headphone-safe 0.008..0.12 ceiling
    const norm = Math.max(0, Math.min(1, (this.soundDb - 20) / 90));
    let base = 0.006 + Math.pow(norm, 1.35) * 0.114;

    if (this.pathology === 'blockedEustachian') {
      base *= 0.36;
    } else if (this.pathology === 'conductiveLoss') {
      base *= 0.22;
    } else if (this.pathology === 'nihl' && this.freq1 > 2200) {
      const atten = Math.max(0.14, 1 - (this.freq1 - 2200) / 5000);
      base *= atten;
    } else if (this.pathology === 'boneConduction') {
      base *= 0.88;
    }

    return Math.min(0.13, base);
  }

  private syncAudioParams(): void {
    if (!this.ctx || !this.masterGain || !this.filterNode || !this.osc1 || !this.osc2 || !this.gain1 || !this.gain2) {
      return;
    }
    const t = this.ctx.currentTime;
    this.osc1.frequency.setTargetAtTime(this.freq1, t, 0.025);

    if (this.freq2 !== null) {
      this.osc2.frequency.setTargetAtTime(this.freq2, t, 0.025);
      this.gain1.gain.setTargetAtTime(0.46, t, 0.03);
      this.gain2.gain.setTargetAtTime(0.46, t, 0.03);
    } else {
      this.gain1.gain.setTargetAtTime(0.92, t, 0.03);
      this.gain2.gain.setTargetAtTime(0.0, t, 0.03);
    }

    const cutoff =
      this.pathology === 'blockedEustachian'
        ? 950
        : this.pathology === 'conductiveLoss'
        ? 2200
        : this.pathology === 'nihl'
        ? 1850
        : 14000;
    this.filterNode.frequency.setTargetAtTime(cutoff, t, 0.04);

    const targetGain = this.computeSafeTargetGain();
    this.masterGain.gain.setTargetAtTime(targetGain, t, 0.04);
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.masterGain = null;
    this.filterNode = null;
    this.osc1 = null;
    this.gain1 = null;
    this.osc2 = null;
    this.gain2 = null;
  }
}
