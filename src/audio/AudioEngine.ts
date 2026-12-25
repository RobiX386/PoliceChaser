import type { AbilityId } from '../data/vehicles';

export type MusicMood = 'menu' | 'patrol' | 'pursuit';

const AUDIO_PREFS_KEY = 'police_chaser_audio_v1';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;

  // Continuous vehicle sound nodes
  private engineSubOsc: OscillatorNode | null = null;
  private engineMainOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private sirenOsc: OscillatorNode | null = null;
  private sirenFilter: BiquadFilterNode | null = null;
  private sirenGain: GainNode | null = null;

  private screechFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // State
  private initialized = false;
  private muted = false;
  private musicEnabled = true;
  private masterVolume = 0.85;
  private sfxVolume = 1.0;
  private musicVolume = 0.85;
  private paused = true;
  private rainActive = false;
  private mood: MusicMood = 'menu';

  // Procedural Music Sequencer
  private seqTimer: number | null = null;
  private seqStep = 0;

  constructor() {
    this.loadPrefs();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.silenceVehicleLoops();
        if (this.ctx && this.ctx.state === 'running') {
          void this.ctx.suspend();
        }
      } else if (this.initialized && !this.muted && this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    });
  }

  private loadPrefs(): void {
    try {
      const raw = localStorage.getItem(AUDIO_PREFS_KEY);
      if (!raw) return;
      const p = JSON.parse(raw) as {
        muted?: boolean;
        musicEnabled?: boolean;
        masterVolume?: number;
        sfxVolume?: number;
        musicVolume?: number;
      };
      if (typeof p.muted === 'boolean') this.muted = p.muted;
      if (typeof p.musicEnabled === 'boolean') this.musicEnabled = p.musicEnabled;
      if (typeof p.masterVolume === 'number') this.masterVolume = Math.max(0, Math.min(1, p.masterVolume));
      if (typeof p.sfxVolume === 'number') this.sfxVolume = Math.max(0, Math.min(1, p.sfxVolume));
      if (typeof p.musicVolume === 'number') this.musicVolume = Math.max(0, Math.min(1, p.musicVolume));
    } catch {
      // ignore
    }
  }

  private savePrefs(): void {
    try {
      localStorage.setItem(
        AUDIO_PREFS_KEY,
        JSON.stringify({
          muted: this.muted,
          musicEnabled: this.musicEnabled,
          masterVolume: this.masterVolume,
          sfxVolume: this.sfxVolume,
          musicVolume: this.musicVolume,
        }),
      );
    } catch {
      // ignore
    }
  }

  unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended' && !document.hidden) {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;
    this.initialized = true;

    // Master bus -> SFX bus & Music bus
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;
    this.masterGain.connect(ctx.destination);

    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = this.sfxVolume;
    this.sfxGain.connect(this.masterGain);

    this.musicFilter = ctx.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 1200;

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = this.musicEnabled ? 0.24 * this.musicVolume : 0;
    this.musicFilter.connect(this.musicGain);
    this.musicGain.connect(this.masterGain);

    // Pre-generate 2s white noise buffer for tire screech, crashes, and percussion
    const bufLen = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const ch = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      ch[i] = Math.random() * 2 - 1;
    }

    // 1. Dual-oscillator warm engine loop (starts silent!)
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 280;
    this.engineFilter.Q.value = 2.2;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;

    this.engineSubOsc = ctx.createOscillator();
    this.engineSubOsc.type = 'triangle';
    this.engineSubOsc.frequency.value = 46;

    this.engineMainOsc = ctx.createOscillator();
    this.engineMainOsc.type = 'sawtooth';
    this.engineMainOsc.frequency.value = 92;

    const mainMix = ctx.createGain();
    mainMix.gain.value = 0.45;

    this.engineSubOsc.connect(this.engineFilter);
    this.engineMainOsc.connect(mainMix);
    mainMix.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.sfxGain);

    this.engineSubOsc.start();
    this.engineMainOsc.start();

    // 2. Smooth filtered police siren (starts silent!)
    this.sirenFilter = ctx.createBiquadFilter();
    this.sirenFilter.type = 'bandpass';
    this.sirenFilter.frequency.value = 900;
    this.sirenFilter.Q.value = 1.4;

    this.sirenGain = ctx.createGain();
    this.sirenGain.gain.value = 0;

    this.sirenOsc = ctx.createOscillator();
    this.sirenOsc.type = 'triangle';
    this.sirenOsc.frequency.value = 660;
    this.sirenOsc.connect(this.sirenFilter);
    this.sirenFilter.connect(this.sirenGain);
    this.sirenGain.connect(this.sfxGain);
    this.sirenOsc.start();

    // 3. Looping tire screech noise (starts silent!)
    const screechSrc = ctx.createBufferSource();
    screechSrc.buffer = this.noiseBuffer;
    screechSrc.loop = true;

    this.screechFilter = ctx.createBiquadFilter();
    this.screechFilter.type = 'bandpass';
    this.screechFilter.frequency.value = 1850;
    this.screechFilter.Q.value = 6.5;

    this.screechGain = ctx.createGain();
    this.screechGain.gain.value = 0;

    screechSrc.connect(this.screechFilter);
    this.screechFilter.connect(this.screechGain);
    this.screechGain.connect(this.sfxGain);
    screechSrc.start();

    // 4. Soft ambient rain bed (starts silent, fades in during rainy missions!)
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = this.noiseBuffer;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1450;
    rainFilter.Q.value = 0.55;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    rainSrc.connect(rainFilter);
    rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.sfxGain);
    rainSrc.start();

    this.startMusicLoop();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.savePrefs();
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, this.ctx.currentTime, 0.04);
    }
    return this.muted;
  }

  toggleMusic(): boolean {
    this.musicEnabled = !this.musicEnabled;
    this.savePrefs();
    this.applyMusicBus();
    return this.musicEnabled;
  }

  setMasterVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.masterVolume > 0.01 && this.muted) this.muted = false;
    this.savePrefs();
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, this.ctx.currentTime, 0.04);
    }
  }

  setSfxVolume(vol: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, vol));
    this.savePrefs();
    if (this.ctx && this.sfxGain) {
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.04);
    }
  }

  setMusicVolume(vol: number): void {
    this.musicVolume = Math.max(0, Math.min(1, vol));
    if (this.musicVolume > 0.01 && !this.musicEnabled) this.musicEnabled = true;
    this.savePrefs();
    this.applyMusicBus();
  }

  getVolumes(): { master: number; sfx: number; music: number } {
    return {
      master: this.masterVolume,
      sfx: this.sfxVolume,
      music: this.musicVolume,
    };
  }

  isMuted(): boolean {
    return this.muted;
  }

  isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  private applyMusicBus(): void {
    if (!this.ctx || !this.musicFilter || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const targetCutoff = this.paused || this.mood === 'menu' ? 720 : this.mood === 'patrol' ? 1600 : 3200;
    const baseMoodGain = this.paused || this.mood === 'menu' ? 0.18 : this.mood === 'patrol' ? 0.22 : 0.28;
    const targetVol = !this.musicEnabled ? 0 : baseMoodGain * this.musicVolume;
    this.musicFilter.frequency.setTargetAtTime(targetCutoff, now, 0.18);
    this.musicGain.gain.setTargetAtTime(targetVol, now, 0.18);
  }

  setRainAmbience(active: boolean): void {
    this.rainActive = active;
    if (!this.ctx || !this.rainGain) return;
    const target = active && !this.paused && !this.muted ? 0.055 : 0;
    this.rainGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.25);
  }

  /**
   * Immediately fades out engine, siren, and tire screech whenever any menu/map/garage is open
   * and transitions the music filter cleanly between Menu, Patrol, and Pursuit moods!
   */
  setContextState(paused: boolean, mood: MusicMood): void {
    this.paused = paused;
    this.mood = mood;
    if (!this.ctx) return;

    if (paused) {
      this.silenceVehicleLoops();
    }
    if (this.rainGain) {
      const targetRain = this.rainActive && !paused && !this.muted ? 0.055 : 0;
      this.rainGain.gain.setTargetAtTime(targetRain, this.ctx.currentTime, 0.2);
    }

    this.applyMusicBus();
  }

  private silenceVehicleLoops(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.engineGain?.gain.setTargetAtTime(0, now, 0.045);
    this.sirenGain?.gain.setTargetAtTime(0, now, 0.045);
    this.screechGain?.gain.setTargetAtTime(0, now, 0.04);
  }

  updateContinuous(opts: {
    speedRatio: number;
    boosting: boolean;
    drifting: boolean;
    lateralSpeed: number;
    sirensOn: boolean;
    time: number;
  }): void {
    if (!this.ctx || !this.engineSubOsc || !this.engineMainOsc || !this.engineGain || !this.engineFilter) {
      return;
    }

    if (this.muted || this.paused) {
      this.silenceVehicleLoops();
      return;
    }

    const now = this.ctx.currentTime;
    const absRatio = Math.min(1.5, Math.abs(opts.speedRatio));

    // Simulated 5-speed arcade gearbox RPM curve so the engine sounds dynamic & sporty!
    const gear = Math.min(4, Math.floor(absRatio * 4.2));
    const gearLocal = (absRatio * 4.2 - gear) / 1.0;
    const rpm = Math.max(0.15, Math.min(1.15, 0.28 + gearLocal * 0.65 + (opts.boosting ? 0.25 : 0)));

    const subFreq = 38 + rpm * 64 + gear * 8;
    const mainFreq = subFreq * 2.01;
    this.engineSubOsc.frequency.setTargetAtTime(subFreq, now, 0.05);
    this.engineMainOsc.frequency.setTargetAtTime(mainFreq, now, 0.05);
    this.engineFilter.frequency.setTargetAtTime(220 + rpm * 520 + (opts.boosting ? 350 : 0), now, 0.06);
    this.engineGain.gain.setTargetAtTime(0.05 + absRatio * 0.045 + (opts.boosting ? 0.03 : 0), now, 0.06);

    // Police siren (smooth cinematic wail)
    if (this.sirenOsc && this.sirenGain && this.sirenFilter) {
      if (opts.sirensOn) {
        const wail = 700 + Math.sin(opts.time * 4.4) * 230;
        this.sirenOsc.frequency.setTargetAtTime(wail, now, 0.035);
        this.sirenFilter.frequency.setTargetAtTime(wail * 1.15, now, 0.05);
        this.sirenGain.gain.setTargetAtTime(0.026, now, 0.07);
      } else {
        this.sirenGain.gain.setTargetAtTime(0, now, 0.05);
      }
    }

    // Tire screech on drift / hard cornering slip
    if (this.screechGain && this.screechFilter) {
      const slip = Math.abs(opts.lateralSpeed);
      const screechLevel =
        opts.drifting || (slip > 5.5 && absRatio > 0.3)
          ? Math.min(0.09, 0.025 + slip * 0.0055)
          : 0;
      this.screechGain.gain.setTargetAtTime(screechLevel, now, 0.05);
      this.screechFilter.frequency.setTargetAtTime(1650 + Math.min(700, slip * 45), now, 0.05);
    }
  }

  // === PROCEDURAL DYNAMIC SYNTHWAVE / ACTION MUSIC SEQUENCER ===
  private startMusicLoop(): void {
    if (this.seqTimer !== null) return;
    // 16th-note step at ~124 BPM (~121ms per step)
    const stepMs = 121;
    // D minor / Dorian action progression (D2, F2, G2, A#1 / C2)
    const pursuitBass = [73.42, 73.42, 0, 73.42, 87.31, 0, 98.0, 87.31, 65.41, 65.41, 0, 65.41, 58.27, 0, 65.41, 73.42];
    const patrolBass = [73.42, 0, 0, 73.42, 0, 0, 87.31, 0, 65.41, 0, 0, 65.41, 0, 0, 58.27, 0];
    const menuChords = [
      [146.83, 220.0, 261.63], // Dm7
      [130.81, 196.0, 246.94], // Cmaj7
      [116.54, 174.61, 220.0], // Bbmaj7
      [130.81, 196.0, 220.0],  // C6
    ];

    this.seqTimer = window.setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || this.muted || !this.musicEnabled || !this.musicFilter) {
        return;
      }
      const now = this.ctx.currentTime;
      const step = this.seqStep % 16;
      const bar = Math.floor(this.seqStep / 16) % 4;
      this.seqStep++;

      // Warm synth pad on beat 1 of every bar (all moods, lush in menu!)
      if (step === 0) {
        const chord = menuChords[bar];
        for (const freq of chord) {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, now);
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime(0.065, now + 0.18);
          g.gain.exponentialRampToValueAtTime(0.001, now + 1.85);
          osc.connect(g);
          g.connect(this.musicFilter);
          osc.start(now);
          osc.stop(now + 1.9);
        }
      }

      // Driving bassline (intense in pursuit, relaxed in patrol, subtle pulse in menu)
      const bassNotes = this.mood === 'pursuit' && !this.paused ? pursuitBass : patrolBass;
      const bassFreq = bassNotes[step];
      if (bassFreq > 0) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = this.mood === 'pursuit' && !this.paused ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(bassFreq, now);
        const amp = this.paused || this.mood === 'menu' ? 0.05 : this.mood === 'pursuit' ? 0.12 : 0.08;
        g.gain.setValueAtTime(amp, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        osc.connect(g);
        g.connect(this.musicFilter);
        osc.start(now);
        osc.stop(now + 0.15);
      }

      // Kick drum & hi-hat percussion (active during Patrol & Pursuit!)
      if (!this.paused && this.mood !== 'menu') {
        const kickHit = this.mood === 'pursuit' ? step % 4 === 0 : step === 0 || step === 8;
        if (kickHit) {
          const kick = this.ctx.createOscillator();
          const kg = this.ctx.createGain();
          kick.type = 'sine';
          kick.frequency.setValueAtTime(130, now);
          kick.frequency.exponentialRampToValueAtTime(42, now + 0.11);
          kg.gain.setValueAtTime(this.mood === 'pursuit' ? 0.24 : 0.14, now);
          kg.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
          kick.connect(kg);
          kg.connect(this.musicFilter);
          kick.start(now);
          kick.stop(now + 0.14);
        }

        // Crisp off-beat hi-hat during high-speed pursuit
        if (this.mood === 'pursuit' && step % 2 === 1 && this.noiseBuffer) {
          const hat = this.ctx.createBufferSource();
          hat.buffer = this.noiseBuffer;
          const hf = this.ctx.createBiquadFilter();
          hf.type = 'highpass';
          hf.frequency.value = 6500;
          const hg = this.ctx.createGain();
          hg.gain.setValueAtTime(0.045, now);
          hg.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
          hat.connect(hf);
          hf.connect(hg);
          hg.connect(this.musicFilter);
          hat.start(now);
          hat.stop(now + 0.05);
        }
      }
    }, stepMs);
  }

  // === ONE-SHOT SOUND EFFECTS ===
  playImpact(intensity: number): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const clamped = Math.max(0.15, Math.min(1, intensity));

    // Sub-bass collision thud
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(125 + clamped * 70, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.18);
    g.gain.setValueAtTime(0.12 + clamped * 0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.22);

    // Metallic crunch noise burst
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const nf = this.ctx.createBiquadFilter();
      nf.type = 'bandpass';
      nf.frequency.value = 900 + clamped * 1200;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.08 + clamped * 0.18, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      noise.connect(nf);
      nf.connect(ng);
      ng.connect(this.sfxGain);
      noise.start(now);
      noise.stop(now + 0.15);
    }
  }

  playPropSmash(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1600;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      src.connect(f);
      f.connect(g);
      g.connect(this.sfxGain);
      src.start(now);
      src.stop(now + 0.1);
    }
  }

  playFoliageRustle(): void {
    if (!this.ctx || !this.sfxGain || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(2400, now);
    f.frequency.exponentialRampToValueAtTime(1100, now + 0.15);
    f.Q.value = 1.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.075, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    src.connect(f);
    f.connect(g);
    g.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.17);
  }

  playCarHorn(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    for (const freq of [392, 493.88]) {
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      filter.type = 'bandpass';
      filter.frequency.value = 820;
      filter.Q.value = 1.5;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.045, now + 0.02);
      g.gain.setValueAtTime(0.045, now + 0.2);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.27);
      osc.connect(filter);
      filter.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.28);
    }
  }

  playBoostBurst(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;

    const kick = this.ctx.createOscillator();
    const kg = this.ctx.createGain();
    kick.type = 'sine';
    kick.frequency.setValueAtTime(175, now);
    kick.frequency.exponentialRampToValueAtTime(36, now + 0.18);
    kg.gain.setValueAtTime(0.32, now);
    kg.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    kick.connect(kg);
    kg.connect(this.sfxGain);
    kick.start(now);
    kick.stop(now + 0.21);

    const whoosh = this.ctx.createOscillator();
    const wg = this.ctx.createGain();
    whoosh.type = 'sawtooth';
    whoosh.frequency.setValueAtTime(200, now);
    whoosh.frequency.exponentialRampToValueAtTime(540, now + 0.1);
    whoosh.frequency.exponentialRampToValueAtTime(120, now + 0.36);
    wg.gain.setValueAtTime(0.12, now);
    wg.gain.exponentialRampToValueAtTime(0.001, now + 0.37);
    whoosh.connect(wg);
    wg.connect(this.sfxGain);
    whoosh.start(now);
    whoosh.stop(now + 0.38);
  }

  playAbility(abilityId: AbilityId): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;

    if (abilityId === 'backup_call') {
      // Police radio double chirp
      [880, 1174.66].forEach((freq, i) => {
        if (!this.ctx || !this.sfxGain) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        const t = now + i * 0.085;
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.11, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        osc.connect(g);
        g.connect(this.sfxGain);
        osc.start(t);
        osc.stop(t + 0.13);
      });
    } else if (abilityId === 'juggernaut_ram') {
      // Heavy metallic armor power-up chord
      [110, 164.81, 220].forEach((freq) => {
        if (!this.ctx || !this.sfxGain) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.linearRampToValueAtTime(freq * 1.15, now + 0.35);
        g.gain.setValueAtTime(0.08, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
        osc.connect(g);
        g.connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + 0.44);
      });
    } else if (abilityId === 'spike_strip') {
      // Metallic strip deploy rattle
      [420, 680, 520].forEach((freq, i) => {
        if (!this.ctx || !this.sfxGain) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'square';
        const t = now + i * 0.045;
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.07, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
        osc.connect(g);
        g.connect(this.sfxGain);
        osc.start(t);
        osc.stop(t + 0.07);
      });
    } else {
      // EMP Pulse electric discharge zap
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(1100, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.45);
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.49);
    }
  }

  playNearMiss(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.14);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  playRepair(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    [392, 493.88, 587.33, 783.99].forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.065;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.1, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  playTakedown(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    [440, 554.37, 659.25, 880].forEach((freq, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.07;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }

  playTakedownExplosion(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;

    // Deep cinematic sub-bass boom
    const boom = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(115, now);
    boom.frequency.exponentialRampToValueAtTime(24, now + 0.55);
    bg.gain.setValueAtTime(0.42, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
    boom.connect(bg);
    bg.connect(this.sfxGain);
    boom.start(now);
    boom.stop(now + 0.65);

    // Filtered roaring debris explosion
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1400, now);
      lp.frequency.exponentialRampToValueAtTime(220, now + 0.58);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.32, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
      noise.connect(lp);
      lp.connect(ng);
      ng.connect(this.sfxGain);
      noise.start(now);
      noise.stop(now + 0.65);
    }
  }

  playRankUp(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.08;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.42);
    });
  }

  playUiClick(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.045);
    g.gain.setValueAtTime(0.07, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  /**
   * Crisp police dispatch radio squelch + double-tone chirp for Story Mode live comms!
   */
  playRadioChirp(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    [1320, 1680].forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const t = now + i * 0.065;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.065, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.06);
    });
    if (this.noiseBuffer) {
      const sq = this.ctx.createBufferSource();
      sq.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2600;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.035, now + 0.12);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      sq.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxGain);
      sq.start(now + 0.12);
      sq.stop(now + 0.23);
    }
  }

  /** Metallic deflection clang when hitting a Heavy-Plated armored suspect without PIT/explosive. */
  playArmorClang(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    [320, 610, 940].forEach((freq, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.65, now + 0.22);
      g.gain.setValueAtTime(0.08 / (idx + 1), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.25);
    });
  }

  /** Slippery tire screech + whoosh when spinning out on an enemy Oil Slick. */
  playOilSpin(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(290, now + 0.36);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 950;
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  /** Deep procedural distant thunderclap for storm missions. */
  playThunder(): void {
    if (!this.ctx || !this.sfxGain || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(180, now);
    lp.frequency.exponentialRampToValueAtTime(52, now + 1.45);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.55);
    src.connect(lp);
    lp.connect(g);
    g.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 1.6);
  }

  dispose(): void {
    if (this.seqTimer !== null) {
      clearInterval(this.seqTimer);
      this.seqTimer = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
