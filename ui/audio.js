/**
 * Local Web Audio synthesizer for FocusLock chimes, siren alarm, and reward fanfare.
 * Zero audio files needed; works 100% offline.
 */
class FocusAudio {
  constructor() {
    this.ctx = null;
    this.sirenTimer = null;
  }

  _ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone(freq, durationMs = 150, type = "sine", volume = 0.15) {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationMs / 1000 + 0.03);
  }

  playWarning() {
    this.tone(580, 130, "triangle", 0.14);
    setTimeout(() => this.tone(480, 150, "triangle", 0.14), 160);
  }

  playFanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => setTimeout(() => this.tone(f, 220, "triangle", 0.18), i * 130));
  }

  startSiren(volume = 0.22) {
    if (this.sirenTimer) return;
    let hi = true;
    const fire = () => {
      this.tone(hi ? 980 : 720, 280, "sawtooth", Math.max(0.05, Math.min(0.35, volume)));
      hi = !hi;
    };
    fire();
    this.sirenTimer = setInterval(fire, 420);
  }

  stopSiren() {
    if (this.sirenTimer) {
      clearInterval(this.sirenTimer);
      this.sirenTimer = null;
    }
  }
}

window.focusAudio = new FocusAudio();
