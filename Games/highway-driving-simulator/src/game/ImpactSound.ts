/**
 * Synthesised impact sound (WebAudio, no assets): a short filtered
 * noise burst over a low thump, volume/brightness by severity.
 * Created lazily on first impact — by then the player has gestured
 * (started driving), so the context is allowed to run. Deliberately
 * quiet; failures (autoplay policy, no audio) are swallowed.
 */
export class ImpactSound {
  private ctx: AudioContext | null = null;

  play(severity: 'minor' | 'moderate' | 'heavy'): void {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
      }
      const ctx = this.ctx;
      if (ctx.state === 'suspended') void ctx.resume();
      const now = ctx.currentTime;
      const strength = severity === 'heavy' ? 1 : severity === 'moderate' ? 0.55 : 0.28;
      const duration = 0.12 + strength * 0.22;

      // Noise burst (scrape/crunch).
      const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 1.6);
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 500 + strength * 1600;
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.16 * strength, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      noise.connect(filter).connect(noiseGain).connect(ctx.destination);
      noise.start(now);

      // Low thump (body impact).
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(95 + strength * 40, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + duration);
      const oscGain = ctx.createGain();
      oscGain.gain.setValueAtTime(0.22 * strength, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(oscGain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // Audio is feedback only; never let it break the game.
    }
  }
}
