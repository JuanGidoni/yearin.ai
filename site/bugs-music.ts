// Chiptune soundtrack for the bug-squashing easter egg (bugs.ts), scored like a space-opera film on a
// console sound chip: a title tune, the main theme, one theme per boss, the double and triple boss fights
// and the credits.
// The chip plays live: two pulse channels (lead and an arpeggio that also does shimmering pads, each with
// its own duty cycle), a triangle bass and LFSR noise drums, with volume stepped once per 1/60 s frame.
// The lead can echo itself on a delay, the old trick for a sense of space. Songs are step patterns,
// scheduled a little ahead of the audio clock and looped. All of it is original music.

export interface Song {
  name: string;
  bpm: number;
  /** tonic, MIDI, around octave 3 */
  key: number;
  /** the lead's scale */
  scale: number[];
  /** steps per bar: 16 (4/4 in 16ths) unless set; 14 is 7/8 */
  steps?: number;
  /** one triad per bar, semitones from the tonic (borrowed chords welcome: that's the film sound) */
  chords: number[][];
  /** one string per bar: base-36 scale degree counted from the tonic ("7" is the octave), "-" holds, "." rests */
  lead: string[];
  /** every bar, over its chord: R root, T third, F fifth, O octave; "-" holds, "." rests */
  bass: string;
  /** every bar: x plays the chord as an arpeggio, "-" holds it */
  arp: string;
  kick: string;
  snare: string;
  hat: string;
  /** pulse duty of the lead and the arpeggio */
  duty?: [number, number];
  /** frames per arpeggio note: 2 is a fast chip arpeggio, 4 or more a slow shimmer */
  arpRate?: number;
  /** the lead repeats itself this many steps later, quieter */
  echo?: number;
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const LYDIAN = [0, 2, 4, 6, 7, 9, 11];
const HARMONIC = [0, 2, 3, 5, 7, 8, 11];
const PHRYGIAN = [0, 1, 3, 5, 7, 8, 10];
const M = (r: number) => [r, r + 4, r + 7];
const m = (r: number) => [r, r + 3, r + 7];

export const TITLE: Song = {
  name: "Hyperspace Lobby",
  bpm: 92,
  key: 50,
  scale: LYDIAN,
  chords: [M(0), M(2), M(0), M(2)],
  lead: [
    "7-------b-------",
    "a-------9---8---",
    "7-------e-------",
    "d-----c-b-------",
    "9---b---e---d---",
    "c-------a-------",
    "b---9---b---e---",
    "e---------------",
  ],
  bass: "R-------F-------",
  arp: "x---------------",
  kick: "x...............",
  snare: "................",
  hat: "....x.......x...",
  duty: [0.25, 0.125],
  arpRate: 5,
  echo: 3,
};

/** the main theme: it starts when you press play and carries on through every regular wave */
export const MAIN: Song = {
  name: "Launch Window",
  bpm: 120,
  key: 55,
  scale: MAJOR,
  chords: [M(0), M(10), M(5), M(0), M(0), M(8), M(10), M(0)],
  lead: [
    "7-9-b---e-------",
    "c---b---a-------",
    "a-c-e---c---a---",
    "b-----a-9-8-7---",
    "e---e-d-e---b---",
    "e-------b-------",
    "a---c---a---8---",
    "b---9---e-------",
  ],
  bass: "R-R-R-R-R-R-O-F-",
  arp: "x-x-x-x-x-x-x-x-",
  kick: "x-------x-------",
  snare: "----x-------x-x-",
  hat: "x-x-x-x-x-x-x-x-",
  duty: [0.5, 0.25],
  echo: 3,
};

/** wave 12: two CEOs at once */
export const DUO: Song = {
  name: "Hostile Takeover",
  bpm: 150,
  key: 54,
  scale: HARMONIC,
  chords: [m(0), M(8), m(5), M(7)],
  lead: [
    "7-8-9-7-b-9-8-7-",
    "5---7---9---c---",
    "a-9-8-a-c-a-9-8-",
    "6---8---b---d---",
    "e-d-c-b-c-b-9-b-",
    "c---b---9---7---",
    "a-c-e-c-a-c-e-c-",
    "b-----a-b-----d-",
  ],
  bass: "RR-RR-RR-RR-RR-R",
  arp: "xxxxxxxxxxxxxxxx",
  kick: "x---x---x---x---",
  snare: "----x-------x---",
  hat: "-x-x-x-x-x-x-x-x",
  duty: [0.25, 0.125],
};

/** the last wave: all three of them */
export const FINALE: Song = {
  name: "Board Meeting",
  bpm: 128,
  key: 52,
  scale: PHRYGIAN,
  chords: [m(0), M(1), m(0), M(8)],
  lead: [
    "7---8---7-------",
    "8---9---a---8---",
    "b---a---9---8---",
    "7-----------e---",
    "e---f---e---c---",
    "f---g---h---f---",
    "i---h---g---f---",
    "e---------------",
  ],
  bass: "R--R--R-R--R--R-",
  arp: "x-xx-xx-x-xx-xx-",
  kick: "x-------x--x----",
  snare: "----x-------x---",
  hat: "x-x-x-x-x-x-x-x-",
  duty: [0.125, 0.25],
  echo: 2,
};

/** you won: the credits */
export const CREDITS: Song = {
  name: "Credits",
  bpm: 108,
  key: 53,
  scale: LYDIAN,
  chords: [M(0), M(2), m(9), M(7)],
  lead: [
    "7-------9---b---",
    "a-------9-------",
    "c---b---9---7---",
    "b---------------",
    "e---d---c---b---",
    "a---c---e-------",
    "c---e---f-------",
    "e-------d-------",
  ],
  bass: "R-------O-------",
  arp: "x---x---x---x---",
  kick: "x---------x-----",
  snare: "................",
  hat: "--x---x---x---x-",
  duty: [0.125, 0.25],
  arpRate: 3,
  echo: 3,
};

/** one theme per boss: a bombastic march to Mars, a hypnotic singularity, a careful tune in 7/8 */
export const BOSS_SONGS: Record<string, Song> = {
  elon: {
    name: "Mars or Bust",
    bpm: 150,
    key: 50,
    scale: HARMONIC,
    chords: [m(0), M(10), M(8), M(7)],
    lead: [
      "7-b-e---d-c-b---",
      "c---b---a---9---",
      "a---c---e---c---",
      "b---8---6---b---",
      "e---e-d-e---b---",
      "c---b---a---9---",
      "a-c-e-c-a-c-e-c-",
      "d-----b-----8---",
    ],
    bass: "R-RRR-RRR-RRR-RR",
    arp: "x.x.x.x.x.x.x.x.",
    kick: "x-xx-xx-x-xx-xx-",
    snare: "----x-------x---",
    hat: "x-x-x-x-x-x-x-x-",
    duty: [0.5, 0.125],
  },
  sam: {
    name: "Singularity",
    bpm: 126,
    key: 53,
    scale: LYDIAN,
    chords: [M(0), M(2), m(9), M(7)],
    lead: [
      "7---9---b---d---",
      "8---a---c---e---",
      "c-b-c-e-c-b-9-b-",
      "b---------------",
      "e-d-e-c-e-d-e-c-",
      "f-e-f-d-f-e-f-d-",
      "c-a-c-e-h-e-c-a-",
      "b-----a-9-------",
    ],
    bass: "R-O-R-O-R-O-R-O-",
    arp: "xxxxxxxxxxxxxxxx",
    kick: "x---x---x---x---",
    snare: "----x-------x---",
    hat: "--x---x---x---x-",
    duty: [0.125, 0.25],
    echo: 2,
  },
  dario: {
    name: "Constitution",
    bpm: 116,
    key: 55,
    scale: DORIAN,
    steps: 14,
    chords: [m(0), M(5), m(0), m(7)],
    lead: [
      "7---9---b-----",
      "a---9---8-----",
      "7---9---b---c-",
      "b---a---8-----",
      "e---d---c-----",
      "c---b---a-----",
      "9---a---b-c-d-",
      "e-------------",
    ],
    bass: "R---F---R-O-F-",
    arp: "x-x-x-x-x-x-x-",
    kick: "x-------x-x---",
    snare: "----x-------x-",
    hat: "x-x-x-x-x-x-x-",
    duty: [0.125, 0.25],
    echo: 2,
  },
};

// ── the chip ─────────────────────────────────────────────────────────────────────────
const FRAME = 1 / 60;
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);
const BASS: Record<string, [number, number]> = { R: [0, 0], T: [1, 0], F: [2, 0], O: [0, 12] };

interface Note {
  len: number; // in steps
  v: number; // MIDI for the lead, index into the triad for the bass
  oct: number;
}
interface Compiled {
  steps: number;
  lead: Map<number, Note>[];
  bass: Map<number, Note>;
  arp: Map<number, Note>;
}
/** Patterns into note events: where each note starts and how many steps it lasts. */
function compile(song: Song): Compiled {
  const steps = song.steps || 16;
  const note = (d: number) => song.key + 12 * Math.floor(d / 7) + song.scale[d % 7];
  const events = (bar: string, read: (ch: string) => [number, number] | null) => {
    const out = new Map<number, Note>();
    let last: Note | null = null;
    for (let s = 0; s < steps; s++) {
      const ch = bar[s] || ".";
      if (ch === "-") {
        if (last) last.len++;
        continue;
      }
      const r = ch === "." ? null : read(ch);
      last = r ? { len: 1, v: r[0], oct: r[1] } : null;
      if (last) out.set(s, last);
    }
    return out;
  };
  return {
    steps,
    lead: song.lead.map((bar) => events(bar, (ch) => [note(parseInt(ch, 36)), 0])),
    bass: events(song.bass, (ch) => BASS[ch] || null),
    arp: events(song.arp, (ch) => (ch === "x" ? [0, 0] : null)),
  };
}

type Bus = { gain: GainNode; lead: GainNode; arp: GainNode; bass: GainNode; drums: GainNode };

export class Music {
  ac: AudioContext;
  out: GainNode;
  /** tempo multiplier, read on every step: later waves, a boss's second phase, vibe mode */
  speed = 1;
  /** the arpeggio jumps an octave (vibe mode) */
  bright = false;
  song: Song | null = null;
  private waves = new Map<number, PeriodicWave>();
  private noiseLong: AudioBuffer;
  private noiseShort: AudioBuffer;
  private bus: Bus | null = null;
  private c: Compiled | null = null;
  private step = 0;
  private next = 0;
  private timer = 0;
  private muted = false;
  private ducked = false;
  private level = 0.11;

  constructor(ac: AudioContext) {
    this.ac = ac;
    this.out = ac.createGain();
    this.out.gain.value = this.level;
    this.out.connect(ac.destination);
    this.noiseLong = this.lfsr(false);
    this.noiseShort = this.lfsr(true);
  }

  /** Switch songs (the old one fades out); the same song keeps playing where it is. */
  play(song: Song) {
    if (song === this.song && this.bus) return;
    this.fade(0.25);
    this.song = song;
    this.c = compile(song);
    const gain = this.ac.createGain();
    gain.connect(this.out);
    const ch = (v: number) => {
      const g = this.ac.createGain();
      g.gain.value = v;
      g.connect(gain);
      return g;
    };
    this.bus = { gain, lead: ch(0.13), arp: ch(0.055), bass: ch(0.3), drums: ch(0.16) };
    this.step = 0;
    this.next = this.ac.currentTime + 0.08;
    this.run();
  }
  stop(fade = 0.3) {
    this.fade(fade);
    this.song = null;
  }
  pause() {
    clearInterval(this.timer);
    this.timer = 0;
    this.bus?.gain.gain.setTargetAtTime(0, this.ac.currentTime, 0.02);
  }
  resume() {
    if (!this.bus || this.timer) return;
    const t = this.ac.currentTime;
    this.bus.gain.gain.cancelScheduledValues(t);
    this.bus.gain.gain.setValueAtTime(1, t);
    this.next = t + 0.06;
    this.run();
  }
  setMuted(on: boolean) {
    this.muted = on;
    this.volume();
  }
  /** quieter while you pick an upgrade */
  duck(on: boolean) {
    if (on === this.ducked) return;
    this.ducked = on;
    this.volume();
  }
  close() {
    this.stop(0.05);
  }

  private volume() {
    const t = this.ac.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(this.muted ? 0 : this.level * (this.ducked ? 0.65 : 1), t, 0.05);
  }
  private run() {
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.tick(), 25);
    this.tick();
  }
  private fade(fade: number) {
    clearInterval(this.timer);
    this.timer = 0;
    const b = this.bus;
    if (!b) return;
    this.bus = null;
    const t = this.ac.currentTime, g = b.gain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0, t + fade);
    setTimeout(() => b.gain.disconnect(), (fade + 0.5) * 1000);
  }
  private tick() {
    const song = this.song, c = this.c, bus = this.bus;
    if (!song || !c || !bus) return;
    const now = this.ac.currentTime;
    if (this.next < now - 0.2) this.next = now + 0.05; // fell behind (throttled timer): skip ahead
    while (this.next < now + 0.12) {
      const dur = 60 / (song.bpm * this.speed) / 4;
      if (!this.muted) this.play1(song, c, bus, this.step, this.next, dur);
      this.next += dur;
      this.step++;
    }
  }
  private play1(song: Song, c: Compiled, bus: Bus, i: number, t: number, dur: number) {
    const bar = Math.floor(i / c.steps), s = i % c.steps;
    const chord = song.chords[bar % song.chords.length];
    const [dLead, dArp] = song.duty || [0.25, 0.25];
    const lead = c.lead[bar % c.lead.length].get(s);
    if (lead) {
      this.pulse(bus.lead, t, lead.len * dur, lead.v, dLead, 1);
      // the echo: the same note a little later, quieter, on the other duty
      if (song.echo) this.pulse(bus.lead, t + song.echo * dur, Math.min(lead.len, 4) * dur, lead.v, dArp, 0.32);
    }
    const bass = c.bass.get(s);
    if (bass) this.triangle(bus.bass, t, bass.len * dur, song.key - 12 + chord[bass.v] + bass.oct);
    const arp = c.arp.get(s);
    if (arp) this.arp(bus.arp, t, arp.len * dur * 0.92, chord.map((n) => song.key + 12 + n + (this.bright ? 12 : 0)), dArp, song.arpRate || 2);
    if (song.kick[s] === "x") this.kick(bus.drums, t);
    if (song.snare[s] === "x") this.noise(bus.drums, t, false, 0.9, 0.75, 9);
    if (song.hat[s] === "x") this.noise(bus.drums, t, true, 2.2, 0.3, 2);
  }

  // ── voices ──
  private wave(duty: number) {
    let w = this.waves.get(duty);
    if (!w) {
      // a pulse of this duty cycle from its Fourier series
      const n = 40, real = new Float32Array(n), imag = new Float32Array(n);
      for (let k = 1; k < n; k++) real[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
      w = this.ac.createPeriodicWave(real, imag);
      this.waves.set(duty, w);
    }
    return w;
  }
  private lfsr(short: boolean) {
    const rate = this.ac.sampleRate, b = this.ac.createBuffer(1, rate, rate), d = b.getChannelData(0);
    let reg = 1, v = 1;
    for (let i = 0; i < d.length; i++) {
      if (i % 6 === 0) {
        const bit = (reg ^ (reg >> (short ? 6 : 1))) & 1;
        reg = (reg >> 1) | (bit << 14);
        v = reg & 1 ? 1 : -1;
      }
      d[i] = v;
    }
    return b;
  }
  private pulse(dest: AudioNode, t: number, dur: number, n: number, duty: number, vol: number) {
    const o = this.ac.createOscillator(), g = this.ac.createGain(), end = t + dur * 0.92;
    o.setPeriodicWave(this.wave(duty));
    o.frequency.value = hz(n);
    g.gain.setValueAtTime(vol, t);
    g.gain.setValueAtTime(vol * 0.8, t + 2 * FRAME);
    g.gain.setValueAtTime(vol * 0.65, t + 5 * FRAME);
    // long notes fade a little, like a chip envelope stepping down
    if (dur > 0.5) g.gain.setValueAtTime(vol * 0.5, t + dur * 0.6);
    g.gain.setValueAtTime(0, end);
    // and get a delayed vibrato
    if (dur > 0.25) for (let k = 0, tt = t + 0.14; tt < end; k++, tt += 2 * FRAME) o.detune.setValueAtTime(Math.sin(k * 0.8) * 14, tt);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(end + 0.02);
  }
  private triangle(dest: AudioNode, t: number, dur: number, n: number) {
    const o = this.ac.createOscillator(), g = this.ac.createGain(), end = t + dur * 0.85;
    o.type = "triangle";
    o.frequency.value = hz(n);
    g.gain.setValueAtTime(1, t);
    g.gain.setValueAtTime(0, end);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(end + 0.02);
  }
  /** a chord as one voice stepping through its notes; slow steps and a long hold make a shimmering pad */
  private arp(dest: AudioNode, t: number, dur: number, notes: number[], duty: number, rate: number) {
    const o = this.ac.createOscillator(), g = this.ac.createGain();
    o.setPeriodicWave(this.wave(duty));
    for (let i = 0, tt = t; tt < t + dur; i++, tt += rate * FRAME) o.frequency.setValueAtTime(hz(notes[i % notes.length]), tt);
    g.gain.setValueAtTime(1, t);
    g.gain.setValueAtTime(0.55, t + 3 * FRAME);
    g.gain.setValueAtTime(rate > 2 ? 0.45 : 0.3, t + 6 * FRAME);
    g.gain.setValueAtTime(0, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  private noise(dest: AudioNode, t: number, short: boolean, rate: number, vol: number, frames: number) {
    const src = this.ac.createBufferSource(), g = this.ac.createGain();
    src.buffer = short ? this.noiseShort : this.noiseLong;
    src.playbackRate.value = rate;
    for (let f = 0; f <= frames; f++) g.gain.setValueAtTime(vol * (1 - f / frames) ** 1.5, t + f * FRAME);
    src.connect(g).connect(dest);
    src.start(t, (t * 0.731) % 0.5);
    src.stop(t + frames * FRAME + 0.02);
  }
  /** a pulse diving in pitch plus a dull noise burst: the classic chip kick */
  private kick(dest: AudioNode, t: number) {
    const o = this.ac.createOscillator(), g = this.ac.createGain();
    o.setPeriodicWave(this.wave(0.5));
    for (let f = 0; f < 6; f++) o.frequency.setValueAtTime(220 / (1 + f * 0.9), t + f * FRAME);
    for (let f = 0; f <= 7; f++) g.gain.setValueAtTime(0.55 * (1 - f / 7) ** 1.5, t + f * FRAME);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + 8 * FRAME);
    this.noise(dest, t, false, 0.25, 0.45, 4);
  }
}
