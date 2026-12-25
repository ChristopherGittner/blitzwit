/**
 * All music and sound effects are synthesized live with the Web Audio API.
 * No recorded samples are used, so there are no third-party audio licenses to track:
 * every melody, beat and effect here is original to Blitzwit (MIT licensed with the code).
 */

export type Track = 'lobby' | 'question' | 'podium';
export type Sfx =
  | 'join'
  | 'click'
  | 'tick'
  | 'correct'
  | 'wrong'
  | 'reveal'
  | 'whoosh'
  | 'drumroll'
  | 'fanfare'
  | 'start'
  | 'cannon'
  | 'buzz';

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

interface TrackDef {
  bpm: number;
  /** Chords as MIDI root + intervals, one per bar. */
  chords: number[][];
  /** Bass pattern per 16 steps: semitone offset from chord root, or null. */
  bass: (number | null)[];
  /** Lead melody, 16 steps per bar for each bar: MIDI note or null. */
  lead: (number | null)[][];
  leadWave: OscillatorType;
  kick: number[];
  snare: number[];
  hat: number[];
  /** Arpeggio on 16ths using chord tones. */
  arp?: boolean;
  /**
   * The full song: the 4-bar loop above is part "A"; extra parts make the loop ~30 s long
   * instead of repeating every few seconds.
   */
  song?: Section[];
}

type Layer = 'kick' | 'snare' | 'hat' | 'bass' | 'lead' | 'arp' | 'stabs';

interface Section {
  /** Chords for this section (defaults to the track's chords). */
  chords?: number[][];
  /** Lead rows for this section (defaults to the track's lead). */
  lead?: (number | null)[][];
  /** Layers that stay silent in this section. */
  mute?: Layer[];
  /** Force the arpeggio on (true) or off (false). */
  arp?: boolean;
  /** Snare fill in the last bar. */
  fill?: boolean;
  /** Transpose the lead by semitones (e.g. 12 = an octave up). */
  leadShift?: number;
}

/** One bar of the arranged song. */
interface Bar {
  chord: number[];
  lead?: (number | null)[];
  mute: Set<Layer>;
  arp: boolean;
  fill: boolean;
}

/**
 * Generate an original melody from chord tones: `shape` holds indexes into the chord
 * (0 = root, 1 = third, ...; 4 = octave), null = rest. Used for the extra song parts.
 */
function melody(chords: number[][], shapes: (number | null)[][], octave = 24): (number | null)[][] {
  return chords.map(([root, ...ivs], bar) => {
    const tones = [0, ...ivs, 12, 12 + (ivs[0] ?? 4), 12 + (ivs[1] ?? 7)];
    return shapes[bar % shapes.length].map((i) => (i === null ? null : root + octave + tones[Math.min(i, tones.length - 1)]));
  });
}

function arrange(def: TrackDef): Bar[] {
  const parts: Section[] = def.song ?? [{}];
  const bars: Bar[] = [];
  for (const part of parts) {
    const chords = part.chords ?? def.chords;
    const lead = part.lead ?? def.lead;
    chords.forEach((chord, i) => {
      const row = lead[i % Math.max(lead.length, 1)];
      bars.push({
        chord,
        lead: row && part.leadShift ? row.map((n) => (n === null ? null : n + part.leadShift!)) : row,
        mute: new Set(part.mute ?? []),
        arp: part.arp ?? !!def.arp,
        fill: !!part.fill && i === chords.length - 1,
      });
    });
  }
  return bars;
}

// F major: F, Dm, Bb, C  (I - vi - IV - V)
const LOBBY: TrackDef = {
  bpm: 116,
  chords: [
    [53, 0, 4, 7],
    [50, 0, 3, 7],
    [46, 0, 4, 7],
    [48, 0, 4, 7],
  ],
  bass: [0, null, null, 12, null, null, 0, null, 7, null, null, 12, null, 7, null, null],
  lead: [
    [77, null, 79, 81, null, 79, 77, null, 72, null, 74, null, 77, null, null, null],
    [74, null, 77, 81, null, 77, 74, null, 72, null, 69, null, 74, null, null, null],
    [74, null, 77, 79, null, 77, 74, null, 70, null, 72, null, 74, null, 77, null],
    [76, null, 79, 84, null, 81, 79, null, 76, null, 72, null, 79, null, null, null],
  ],
  leadWave: 'square',
  kick: [0, 6, 8],
  snare: [4, 12],
  hat: [2, 6, 10, 14],
};

// A minor driving loop: Am, F, G, E
const QUESTION: TrackDef = {
  bpm: 138,
  chords: [
    [57, 0, 3, 7],
    [53, 0, 4, 7],
    [55, 0, 4, 7],
    [52, 0, 4, 7],
  ],
  bass: [0, null, 0, null, 0, null, 12, null, 0, null, 0, null, 0, 12, 0, null],
  lead: [[], [], [], []],
  leadWave: 'triangle',
  kick: [0, 4, 8, 12],
  snare: [],
  hat: [0, 2, 4, 6, 8, 10, 12, 14, 15],
  arp: true,
};

// C major celebration: C, G, Am, F
const PODIUM: TrackDef = {
  bpm: 124,
  chords: [
    [48, 0, 4, 7],
    [55, 0, 4, 7],
    [57, 0, 3, 7],
    [53, 0, 4, 7],
  ],
  bass: [0, null, 12, null, 0, null, 12, null, 0, null, 12, null, 0, 7, 12, null],
  lead: [
    [84, null, 79, null, 76, null, 79, 84, null, null, 86, null, 84, null, null, null],
    [83, null, 79, null, 74, null, 79, 83, null, null, 86, null, 83, null, null, null],
    [81, null, 76, null, 72, null, 76, 81, null, null, 84, null, 81, null, 79, null],
    [77, null, 81, null, 84, null, 81, 77, null, 79, null, 81, 84, null, null, null],
  ],
  leadWave: 'square',
  kick: [0, 8, 10],
  snare: [4, 12],
  hat: [2, 6, 10, 14],
};

// Laid-back loop: Dm7, G7, Cmaj7, Am7 with a soft sine lead.
const CHILL: TrackDef = {
  bpm: 88,
  chords: [
    [50, 0, 3, 7, 10],
    [55, 0, 4, 7, 10],
    [48, 0, 4, 7, 11],
    [57, 0, 3, 7, 10],
  ],
  bass: [0, null, null, null, null, null, 7, null, 12, null, null, null, 10, null, null, null],
  lead: [
    [null, null, 77, null, 76, null, 74, null, null, null, 72, null, null, null, null, null],
    [null, null, 74, null, 77, null, 79, null, null, null, 77, null, 74, null, null, null],
    [null, null, 76, null, 79, null, 83, null, null, null, 81, null, 79, null, null, null],
    [null, null, 76, null, 72, null, 74, null, null, null, 69, null, null, null, null, null],
  ],
  leadWave: 'sine',
  kick: [0, 7, 10],
  snare: [4, 12],
  hat: [2, 6, 10, 14],
};

// Chiptune: Cm, Ab, Bb, G with fast square arpeggios.
const ARCADE: TrackDef = {
  bpm: 150,
  chords: [
    [48, 0, 3, 7],
    [44, 0, 4, 7],
    [46, 0, 4, 7],
    [43, 0, 4, 7],
  ],
  bass: [0, null, 12, null, 0, null, 12, null, 0, null, 12, null, 0, 12, 7, 12],
  lead: [
    [84, null, null, 82, null, null, 79, null, 75, null, 79, null, 82, null, null, null],
    [80, null, null, 79, null, null, 75, null, 72, null, 75, null, 80, null, null, null],
    [82, null, null, 80, null, null, 77, null, 74, null, 77, null, 82, null, 84, null],
    [83, null, null, 79, null, null, 74, null, 71, null, 74, null, 79, null, 83, null],
  ],
  leadWave: 'square',
  kick: [0, 4, 8, 12],
  snare: [4, 12],
  hat: [0, 2, 4, 6, 8, 10, 12, 14],
  arp: true,
};

// ---------- full songs (~30 s each) ----------

// Shared rhythmic shapes for generated melodies (indexes into chord tones).
const SHAPE_HOP: (number | null)[][] = [
  [4, null, 2, null, 1, null, 2, 4, null, null, 5, null, 4, null, null, null],
  [2, null, 1, null, 0, null, 1, 2, null, null, 4, null, 2, null, 1, null],
];
const SHAPE_CALL: (number | null)[][] = [
  [0, null, 1, null, 2, null, 4, null, null, null, 2, null, null, null, null, null],
  [5, null, 4, null, 2, null, 1, null, null, null, 0, null, 1, null, null, null],
];
const SHAPE_SING: (number | null)[][] = [
  [null, null, 2, null, null, 1, null, null, 2, null, 4, null, null, null, null, null],
  [null, null, 4, null, null, 2, null, null, 1, null, 0, null, null, null, null, null],
];

const LOBBY_B = [
  [46, 0, 4, 7],
  [48, 0, 4, 7],
  [50, 0, 3, 7],
  [48, 0, 4, 7],
];
LOBBY.song = [
  {},
  { lead: melody(LOBBY.chords, SHAPE_HOP), fill: true },
  { chords: LOBBY_B, lead: melody(LOBBY_B, SHAPE_CALL), arp: true },
  { mute: ['kick', 'snare'], lead: melody(LOBBY.chords, SHAPE_SING), fill: true },
];

const QUESTION_B = [
  [53, 0, 4, 7],
  [55, 0, 4, 7],
  [57, 0, 3, 7],
  [57, 0, 3, 7],
];
QUESTION.song = [
  { mute: ['lead'] },
  { lead: melody(QUESTION.chords, SHAPE_CALL, 12), fill: true },
  { chords: QUESTION_B, lead: melody(QUESTION_B, SHAPE_HOP, 12) },
  { mute: ['kick'], lead: melody(QUESTION.chords, SHAPE_SING, 24), fill: true },
];

const PODIUM_B = [
  [53, 0, 4, 7],
  [55, 0, 4, 7],
  [52, 0, 3, 7],
  [57, 0, 3, 7],
];
PODIUM.song = [
  {},
  { leadShift: 0, arp: true, fill: true },
  { chords: PODIUM_B, lead: melody(PODIUM_B, SHAPE_HOP) },
  { mute: ['kick'], lead: melody(PODIUM.chords, SHAPE_CALL), arp: true, fill: true },
];

const CHILL_B = [
  [53, 0, 4, 7, 11],
  [52, 0, 3, 7, 10],
  [50, 0, 3, 7, 10],
  [55, 0, 4, 7, 10],
];
CHILL.song = [
  { mute: ['kick'] },
  { fill: false },
  { chords: CHILL_B, lead: melody(CHILL_B, SHAPE_SING) },
];

const ARCADE_B = [
  [41, 0, 3, 7],
  [44, 0, 4, 7],
  [46, 0, 4, 7],
  [43, 0, 4, 7],
];
ARCADE.song = [
  {},
  { leadShift: 12, fill: true },
  { chords: ARCADE_B, lead: melody(ARCADE_B, SHAPE_HOP) },
  { mute: ['kick', 'snare'], lead: melody(ARCADE.chords, SHAPE_CALL) },
  { lead: melody(ARCADE_B, SHAPE_CALL), fill: true },
];

const LOBBY_STYLES: Record<string, TrackDef> = { bouncy: LOBBY, chill: CHILL, arcade: ARCADE };
const TRACKS: Record<Track, TrackDef> = { lobby: LOBBY, question: QUESTION, podium: PODIUM };

class AudioEngine {
  private ctx?: AudioContext;
  private master?: GainNode;
  private musicBus?: GainNode;
  private sfxBus?: GainNode;
  private noise?: AudioBuffer;
  private current?: Track;
  private step = 0;
  private nextTime = 0;
  private schedTimer?: number;
  musicOn = localStorage.getItem('bw.music') !== 'off';
  sfxOn = localStorage.getItem('bw.sfx') !== 'off';
  private listeners = new Set<() => void>();

  /** Must be called from a user gesture at least once (browser autoplay rules). */
  unlock(): void {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.8;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(this.ctx.destination);
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = this.musicOn ? 0.45 : 0;
      this.musicBus.connect(this.master);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = this.sfxOn ? 0.9 : 0;
      this.sfxBus.connect(this.master);
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  get unlocked(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach((l) => l());
  }

  setMusic(on: boolean) {
    this.musicOn = on;
    localStorage.setItem('bw.music', on ? 'on' : 'off');
    if (this.ctx && this.musicBus) this.musicBus.gain.setTargetAtTime(on ? 0.45 : 0, this.ctx.currentTime, 0.05);
    this.emit();
  }

  setSfx(on: boolean) {
    this.sfxOn = on;
    localStorage.setItem('bw.sfx', on ? 'on' : 'off');
    if (this.ctx && this.sfxBus) this.sfxBus.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.05);
    this.emit();
  }

  // ---------- music ----------

  private style = 'bouncy';

  /** Pick the lobby loop: bouncy, chill or arcade. */
  setStyle(style: string): void {
    if (!LOBBY_STYLES[style] || style === this.style) return;
    this.style = style;
    if (this.current === 'lobby') {
      this.current = undefined;
      this.play('lobby');
    }
  }

  /** Uploaded soundtracks (URLs) that replace the built-in loop for a track. */
  private custom: Partial<Record<Track, string>> = {};
  private file?: { el: HTMLAudioElement; node: MediaElementAudioSourceNode; url: string };

  /** Use uploaded files for some tracks; tracks without one keep the built-in music. */
  setCustom(custom: Partial<Record<Track, string | undefined>>): void {
    const next: Partial<Record<Track, string>> = {};
    for (const k of Object.keys(custom) as Track[]) if (custom[k]) next[k] = custom[k];
    const changed = this.current && next[this.current] !== this.custom[this.current];
    this.custom = next;
    if (changed) {
      const track = this.current!;
      this.current = undefined;
      this.play(track);
    }
  }

  private stopFile() {
    if (!this.file) return;
    const { el, node } = this.file;
    el.pause();
    el.removeAttribute('src');
    el.load();
    node.disconnect();
    this.file = undefined;
  }

  private playFile(url: string, delay: number) {
    if (!this.ctx || !this.musicBus) return;
    const el = new Audio();
    el.loop = true;
    el.preload = 'auto';
    el.src = url;
    const node = this.ctx.createMediaElementSource(el);
    node.connect(this.musicBus);
    const file = { el, node, url };
    this.file = file;
    const start = () => {
      if (this.file !== file) return;
      el.play().catch(() => {
        /* autoplay blocked or file broken: stay silent */
      });
    };
    if (delay > 0) window.setTimeout(start, delay * 1000);
    else start();
  }

  /** Switch music. `delay` (seconds) leaves room for a jingle before the new track starts. */
  play(track: Track | null, delay = 0): void {
    if (track === this.current) return;
    this.current = track ?? undefined;
    if (this.schedTimer) window.clearInterval(this.schedTimer);
    this.schedTimer = undefined;
    this.stopFile();
    if (!track || !this.ctx) return;
    const url = this.custom[track];
    if (url) return this.playFile(url, delay);
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.1 + delay;
    this.schedTimer = window.setInterval(() => this.scheduler(), 25);
  }

  private scheduler() {
    if (!this.ctx || !this.current) return;
    const def = this.current === 'lobby' ? LOBBY_STYLES[this.style] : TRACKS[this.current];
    const stepDur = 60 / def.bpm / 4;
    while (this.nextTime < this.ctx.currentTime + 0.12) {
      this.scheduleStep(def, this.step, this.nextTime, stepDur);
      this.nextTime += stepDur;
      this.step = (this.step + 1) % (16 * this.barsFor(def).length);
    }
  }

  private arranged = new Map<TrackDef, Bar[]>();
  private barsFor(def: TrackDef): Bar[] {
    let bars = this.arranged.get(def);
    if (!bars) {
      bars = arrange(def);
      this.arranged.set(def, bars);
    }
    return bars;
  }

  private scheduleStep(def: TrackDef, step: number, t: number, stepDur: number) {
    const bars = this.barsFor(def);
    const bar = bars[Math.floor(step / 16) % bars.length];
    const s = step % 16;
    const [root, ...ivs] = bar.chord;
    const on = (l: Layer) => !bar.mute.has(l);
    const bus = this.musicBus!;
    if (on('kick') && def.kick.includes(s)) this.kick(t, bus, 0.9);
    const fillHit = bar.fill && s >= 12;
    if (on('snare') && (def.snare.includes(s) || fillHit)) this.snare(t, bus, fillHit ? 0.2 + (s - 12) * 0.06 : 0.35);
    if (on('hat') && def.hat.includes(s)) this.hat(t, bus, s % 4 === 2 ? 0.18 : 0.1);
    const b = def.bass[s];
    if (on('bass') && b !== null && b !== undefined) this.tone(midi(root - 12 + b), t, stepDur * 1.6, 'sawtooth', 0.22, bus, 500);
    // Chord stabs on the off-beats.
    if (on('stabs') && (s === 2 || s === 10)) {
      for (const iv of ivs) this.tone(midi(root + 12 + iv), t, stepDur * 1.2, 'triangle', 0.07, bus, 2500);
    }
    if (on('arp') && bar.arp) {
      const tones = [0, ...ivs, 12];
      const note = root + 12 + tones[s % tones.length];
      this.tone(midi(note), t, stepDur * 0.9, 'square', 0.05, bus, 3000);
    }
    const lead = on('lead') ? bar.lead?.[s] : undefined;
    if (lead) this.tone(midi(lead), t, stepDur * 1.8, def.leadWave, 0.07, bus, 3500, true);
  }

  // ---------- instruments ----------

  private tone(
    freq: number,
    t: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    bus: AudioNode,
    cutoff = 4000,
    vibrato = false,
  ) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (vibrato) {
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 6;
      lfoGain.gain.value = freq * 0.006;
      lfo.connect(lfoGain).connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + dur + 0.1);
    }
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(vol * 0.4, t + dur * 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(filter).connect(g).connect(bus);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private sweep(from: number, to: number, t: number, dur: number, type: OscillatorType, vol: number, bus: AudioNode) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(bus);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private kick(t: number, bus: AudioNode, vol: number) {
    this.sweep(160, 40, t, 0.25, 'sine', vol, bus);
  }

  private noiseHit(t: number, bus: AudioNode, vol: number, dur: number, type: BiquadFilterType, freq: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise!;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(bus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  private snare(t: number, bus: AudioNode, vol: number) {
    this.noiseHit(t, bus, vol, 0.15, 'bandpass', 1800);
    this.tone(190, t, 0.08, 'triangle', vol * 0.5, bus);
  }

  private hat(t: number, bus: AudioNode, vol: number) {
    this.noiseHit(t, bus, vol, 0.04, 'highpass', 7000);
  }

  // ---------- sound effects ----------

  sfx(name: Sfx): void {
    if (!this.ctx || !this.sfxBus) return;
    const t = this.ctx.currentTime + 0.01;
    const bus = this.sfxBus;
    switch (name) {
      case 'join': {
        // Bubbly pop with a random pitch so a crowd joining sounds playful.
        const base = 600 + Math.random() * 500;
        this.sweep(base, base * 2.2, t, 0.12, 'sine', 0.35, bus);
        break;
      }
      case 'click':
        this.tone(1200, t, 0.05, 'square', 0.08, bus);
        break;
      case 'tick':
        this.tone(1500, t, 0.04, 'square', 0.12, bus, 6000);
        this.tone(750, t, 0.05, 'triangle', 0.1, bus);
        break;
      case 'correct':
        [72, 76, 79, 84].forEach((n, i) => this.tone(midi(n), t + i * 0.07, 0.25, 'square', 0.12, bus, 4000));
        this.noiseHit(t + 0.28, bus, 0.1, 0.4, 'highpass', 8000);
        break;
      case 'wrong':
        this.sweep(330, 120, t, 0.45, 'sawtooth', 0.15, bus);
        this.sweep(311, 110, t + 0.05, 0.45, 'square', 0.08, bus);
        break;
      case 'reveal':
        // A bright "ta-daa" chord with a cymbal swell.
        [60, 64, 67, 72].forEach((n) => this.tone(midi(n), t, 0.9, 'triangle', 0.12, bus, 3000));
        [67, 72, 76, 79].forEach((n) => this.tone(midi(n), t + 0.15, 1.1, 'square', 0.06, bus, 2500));
        this.noiseHit(t, bus, 0.15, 1.2, 'highpass', 6000);
        break;
      case 'whoosh': {
        const ctx = this.ctx;
        const src = ctx.createBufferSource();
        src.buffer = this.noise!;
        const f = ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.Q.value = 2;
        f.frequency.setValueAtTime(400, t);
        f.frequency.exponentialRampToValueAtTime(5000, t + 0.4);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.4, t + 0.2);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
        src.connect(f).connect(g).connect(bus);
        src.start(t);
        src.stop(t + 0.5);
        break;
      }
      case 'drumroll':
        for (let i = 0; i < 40; i++) this.snare(t + i * 0.05, bus, 0.08 + (i / 40) * 0.25);
        this.kick(t + 2, bus, 1);
        this.noiseHit(t + 2, bus, 0.3, 1.5, 'highpass', 5000);
        break;
      case 'fanfare':
        [
          [67, 0, 0.15],
          [67, 0.15, 0.15],
          [67, 0.3, 0.15],
          [72, 0.45, 0.6],
          [76, 1.05, 0.3],
          [79, 1.35, 0.9],
        ].forEach(([n, d, l]) => {
          this.tone(midi(n), t + d, l, 'sawtooth', 0.1, bus, 3000);
          this.tone(midi(n - 12), t + d, l, 'square', 0.06, bus, 2000);
        });
        break;
      case 'cannon':
        // A deep thump, the pop of the lid, and paper fluttering after it.
        this.sweep(220, 45, t, 0.3, 'sine', 0.9, bus);
        this.noiseHit(t, bus, 0.5, 0.18, 'lowpass', 1400);
        this.noiseHit(t + 0.06, bus, 0.1, 0.8, 'highpass', 6000);
        break;
      case 'buzz':
        // A loud game-show buzzer: two detuned square waves.
        this.tone(140, t, 0.55, 'square', 0.22, bus, 2500);
        this.tone(147, t, 0.55, 'sawtooth', 0.12, bus, 2500);
        break;
      case 'start':
        [60, 67, 72].forEach((n, i) => this.tone(midi(n), t + i * 0.12, 0.3, 'square', 0.12, bus));
        this.kick(t + 0.36, bus, 0.9);
        break;
    }
  }
}

export const audio = new AudioEngine();
