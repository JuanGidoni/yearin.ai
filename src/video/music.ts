// Original soundtracks synthesized with Web Audio, rendered offline once and reused for the preview and
// the export. All at 120 BPM so scene changes land on beats; every scene change gets a hit.
import { BEAT } from "./render.ts";

export type TrackId = "pixel" | "neon" | "none";
export const TRACKS: { id: TrackId; name: string }[] = [
  { id: "pixel", name: "8-bit" },
  { id: "neon", name: "Neon" },
  { id: "none", name: "No music" },
];

const midi = (m: number) => 440 * 2 ** ((m - 69) / 12);

const cache = new Map<string, Promise<AudioBuffer | null>>();
/** Same track and scene layout → same soundtrack: rendered once. 48 kHz: what every encoder takes, Opus included. */
export function renderMusic(track: TrackId, duration: number, cues: number[], sampleRate = 48000): Promise<AudioBuffer | null> {
  if (track === "none") return Promise.resolve(null);
  const key = `${track}|${duration}|${cues.join(",")}|${sampleRate}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = (track === "neon" ? neon : pixel)(duration, cues, sampleRate);
    cache.set(key, hit);
    hit.catch(() => cache.delete(key));
  }
  return hit;
}

/** Context, master bus with fades and a compressor, and white noise. */
function setup(duration: number, sampleRate: number, level = 0.8) {
  const ctx = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);
  const master = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 8;
  comp.ratio.value = 4;
  comp.attack.value = 0.004;
  comp.release.value = 0.12;
  master.connect(comp).connect(ctx.destination);
  master.gain.setValueAtTime(0, 0);
  master.gain.linearRampToValueAtTime(level, 0.3);
  master.gain.setValueAtTime(level, Math.max(0.5, duration - 2.2));
  master.gain.linearRampToValueAtTime(0, duration - 0.05);
  const bus = (gain: number, pan = 0) => {
    const g = ctx.createGain();
    g.gain.value = gain;
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p).connect(master);
    } else g.connect(master);
    return g;
  };
  return { ctx, master, bus };
}

// ════════════════════════════════════════════════════════════════════════════════════
// 8-bit: a home-console sound chip. Two pulse channels (12.5% and 25% duty), a triangle bass, an LFSR
// noise channel, volume in 1/60 s steps, fast three-note arpeggios. No filters, no reverb.
// C major, I–V–vi–IV, with a lead melody, power-up blips on scene changes and a stage-clear jingle.
// ════════════════════════════════════════════════════════════════════════════════════
const FRAME = 1 / 60;
const PX_CHORDS = [
  [60, 64, 67], // C
  [55, 59, 62], // G
  [57, 60, 64], // Am
  [53, 57, 60], // F
];
const PX_ROOTS = [36, 43, 45, 41];
// lead: two 4-bar phrases in 8ths (0 = rest, -1 = hold)
const LEAD = [
  [76, -1, 79, -1, 84, -1, 83, 79],
  [74, -1, 79, -1, 83, -1, 81, 79],
  [72, -1, 76, -1, 81, -1, 79, 76],
  [77, -1, 81, -1, 84, -1, 86, 84],
  [84, -1, 84, 83, 84, -1, 79, -1],
  [83, -1, 83, 81, 83, -1, 79, -1],
  [81, -1, 79, 76, 79, -1, 76, 74],
  [72, -1, 74, -1, 76, -1, 79, -1],
];

async function pixel(duration: number, cues: number[], sampleRate: number): Promise<AudioBuffer> {
  const { ctx, bus } = setup(duration, sampleRate, 0.62);
  const waves = new Map<number, PeriodicWave>();
  // pulse wave of a given duty cycle, from its Fourier series
  const pulseWave = (duty: number) => {
    let w = waves.get(duty);
    if (!w) {
      const n = 48;
      const real = new Float32Array(n), imag = new Float32Array(n);
      for (let k = 1; k < n; k++) real[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
      w = ctx.createPeriodicWave(real, imag);
      waves.set(duty, w);
    }
    return w;
  };
  // NES-style noise: a 15-bit LFSR; "metal" uses the short 93-step loop for hats
  const lfsr = (short: boolean) => {
    const b = ctx.createBuffer(1, sampleRate, sampleRate);
    const d = b.getChannelData(0);
    let reg = 1, v = 1;
    const period = 6; // samples per LFSR clock
    for (let i = 0; i < d.length; i++) {
      if (i % period === 0) {
        const bit = (reg ^ (reg >> (short ? 6 : 1))) & 1;
        reg = (reg >> 1) | (bit << 14);
        v = reg & 1 ? 1 : -1;
      }
      d[i] = v;
    }
    return b;
  };
  const noiseLong = lfsr(false);
  const noiseShort = lfsr(true);

  const lead = bus(0.13, -0.15);
  const arp = bus(0.09, 0.2);
  const tri = bus(0.32);
  const drums = bus(0.22);
  const fx = bus(0.12);

  /** Volume that steps down once per frame, like a sound chip's envelope. */
  const stepDecay = (g: AudioParam, t: number, from: number, frames: number) => {
    for (let f = 0; f <= frames; f++) g.setValueAtTime(from * (1 - f / frames) ** 1.5, t + f * FRAME);
  };
  const noise = (t: number, short: boolean, rate: number, vol: number, frames: number) => {
    const src = ctx.createBufferSource();
    src.buffer = short ? noiseShort : noiseLong;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    stepDecay(g.gain, t, vol, frames);
    src.connect(g).connect(drums);
    src.start(t, (t * 0.731) % 0.5);
    src.stop(t + frames * FRAME + 0.02);
  };
  const kick = (t: number) => {
    // a pulse dropping fast in pitch plus a dull noise burst: the classic chip kick
    const o = ctx.createOscillator();
    o.setPeriodicWave(pulseWave(0.5));
    for (let f = 0; f < 6; f++) o.frequency.setValueAtTime(220 / (1 + f * 0.9), t + f * FRAME);
    const g = ctx.createGain();
    stepDecay(g.gain, t, 0.55, 7);
    o.connect(g).connect(drums);
    o.start(t);
    o.stop(t + 8 * FRAME);
    noise(t, false, 0.25, 0.5, 4);
  };
  const blip = (t: number, notes: number[], every: number, vol: number, duty = 0.5) => {
    const o = ctx.createOscillator();
    o.setPeriodicWave(pulseWave(duty));
    const g = ctx.createGain();
    notes.forEach((n, i) => {
      o.frequency.setValueAtTime(midi(n), t + i * every);
      g.gain.setValueAtTime(vol * (1 - (i / notes.length) * 0.4), t + i * every);
    });
    g.gain.setValueAtTime(0, t + notes.length * every);
    o.connect(g).connect(fx);
    o.start(t);
    o.stop(t + notes.length * every + 0.02);
  };

  const groove = cues[1] ?? 3; // drums and bass with the first stat
  const melody = cues[2] ?? groove + 4; // the lead enters a scene later
  const finale = cues[cues.length - 1] ?? duration - 5;
  const lastCue = cues[cues.length - 2] ?? finale;
  const end = duration - 2.6;
  const bars = Math.ceil(duration / (BEAT * 4));

  // ── arp channel: one oscillator per bar, frequency stepping through the chord every 2 frames
  for (let bar = 0; bar < bars; bar++) {
    const t0 = bar * BEAT * 4;
    if (t0 >= end) break;
    const chord = PX_CHORDS[bar % 4].map((n) => n + 12);
    const o = ctx.createOscillator();
    o.setPeriodicWave(pulseWave(0.25));
    const g = ctx.createGain();
    const len = Math.min(BEAT * 4, end - t0);
    const step = 2 * FRAME;
    for (let i = 0, t = t0; t < t0 + len; i++, t += step) o.frequency.setValueAtTime(midi(chord[i % 3] + (i % 6 >= 3 ? 12 : 0)), t);
    // gate on 16ths for a pumping arp, quieter in the intro
    const vol = t0 < groove ? 0.9 : 1;
    for (let s = 0; s < 16; s++) {
      const t = t0 + (s * BEAT) / 4;
      if (t >= t0 + len) break;
      g.gain.setValueAtTime(vol, t);
      g.gain.setValueAtTime(vol * 0.55, t + 3 * FRAME);
      g.gain.setValueAtTime(vol * 0.3, t + 6 * FRAME);
    }
    g.gain.setValueAtTime(0, t0 + len);
    o.connect(g).connect(arp);
    o.start(t0);
    o.stop(t0 + len + 0.01);
  }

  // ── triangle bass: octave-bouncing 8ths, one oscillator for the whole song
  {
    const o = ctx.createOscillator();
    o.type = "triangle";
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, 0);
    for (let b = Math.round(groove / BEAT); b * BEAT < end; b++) {
      const bar = Math.floor(b / 4);
      const root = PX_ROOTS[bar % 4];
      const inBreak = b * BEAT >= lastCue - 1 && b * BEAT < lastCue;
      for (let h = 0; h < 2; h++) {
        const t = b * BEAT + (h * BEAT) / 2;
        o.frequency.setValueAtTime(midi(root + (h ? 12 : 0)), t);
        g.gain.setValueAtTime(inBreak ? 0 : 1, t);
        g.gain.setValueAtTime(0, t + BEAT / 2 - 2 * FRAME);
      }
    }
    o.connect(g).connect(tri);
    o.start(groove);
    o.stop(end);
  }

  // ── lead: one 12.5% pulse, notes as frequency steps, gentle vibrato on held notes
  {
    const o = ctx.createOscillator();
    o.setPeriodicWave(pulseWave(0.125));
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, 0);
    const startBar = Math.ceil(melody / (BEAT * 4));
    for (let bar = startBar; (bar + 1) * BEAT * 4 <= end + BEAT * 2; bar++) {
      const phrase = LEAD[(bar - startBar) % LEAD.length];
      for (let e = 0; e < 8; e++) {
        const t = bar * BEAT * 4 + (e * BEAT) / 2;
        if (t >= end || (t >= lastCue - 1 && t < lastCue)) {
          g.gain.setValueAtTime(0, t);
          continue;
        }
        const n = phrase[e];
        if (n === 0) g.gain.setValueAtTime(0, t);
        else if (n > 0) {
          o.frequency.setValueAtTime(midi(n), t);
          o.detune.setValueAtTime(0, t);
          g.gain.setValueAtTime(1, t);
          g.gain.setValueAtTime(0.78, t + 4 * FRAME);
        } else {
          // held: vibrato every 4 frames
          for (let f = 0; f < 15; f += 4) o.detune.setValueAtTime(f % 8 ? 18 : -18, t + f * FRAME);
        }
        if (phrase[e + 1] !== -1) g.gain.setValueAtTime(0, t + BEAT / 2 - 2 * FRAME);
      }
    }
    g.gain.setValueAtTime(0, end);
    o.connect(g).connect(lead);
    o.start(melody);
    o.stop(end + 0.05);
  }

  // ── drums: kick on 1 and 3, snare on 2 and 4, metallic hats on 8ths; a roll into the reveal
  for (let b = Math.round(groove / BEAT); b * BEAT < end; b++) {
    const t = b * BEAT;
    if (t >= lastCue - 1 && t < lastCue) {
      const n = 4 + Math.round((t - (lastCue - 1)) * 8);
      for (let k = 0; k < n; k++) noise(t + (k * BEAT) / n, false, 0.9, 0.35 + (k / n) * 0.4, 4);
      continue;
    }
    if (b % 2 === 0) kick(t);
    else noise(t, false, 0.7, 0.75, 10);
    noise(t + BEAT / 2, true, 1.6, 0.28, 2);
    if (b % 4 === 3) noise(t + (BEAT * 3) / 4, true, 1.6, 0.2, 2);
  }

  // ── a boot chime as the logo appears, power-ups on scene changes, a sweep into the reveal, a stage-clear jingle
  blip(0.12, [72, 79, 84, 91], 0.06, 0.5, 0.5);
  blip(0.42, [96], 0.25, 0.35, 0.125);
  for (const c of cues) if (c > 0) blip(c, [72, 76, 79, 84, 88], FRAME * 2, 0.55, 0.5);
  {
    const t0 = Math.max(0, lastCue - 1);
    const notes: number[] = [];
    for (let i = 0; i < 24; i++) notes.push(60 + i);
    blip(t0, notes, 1 / 24, 0.35, 0.25);
  }
  const jingle = Math.max(finale + 1, duration - 2.6);
  blip(jingle, [67, 72, 76, 79, 84], 0.09, 0.7, 0.5);
  blip(jingle + 0.45, [84, 88, 91, 96, 84, 88, 91, 96, 84, 88, 91, 96, 84, 88, 91, 96], 2 * FRAME, 0.55, 0.25);
  {
    // final chord: arpeggiated C major ringing down in steps
    const o = ctx.createOscillator();
    o.setPeriodicWave(pulseWave(0.25));
    const g = ctx.createGain();
    const t0 = jingle + 0.45;
    const chord = [72, 76, 79, 84];
    for (let i = 0; i < 90; i++) o.frequency.setValueAtTime(midi(chord[i % 4]), t0 + i * 2 * FRAME);
    stepDecay(g.gain, t0, 0.5, 120);
    o.connect(g).connect(lead);
    o.start(t0);
    o.stop(t0 + 2.2);
  }
  return ctx.startRendering();
}

// ════════════════════════════════════════════════════════════════════════════════════
// Neon: chiptune-house in A minor (Am–F–C–G): saw pads, a filtered square arp with echo, pumping bass.
// ════════════════════════════════════════════════════════════════════════════════════
const CHORDS = [
  [57, 60, 64], // Am
  [53, 57, 60], // F
  [48, 52, 55], // C
  [55, 59, 62], // G
];
const ROOTS = [45, 41, 36, 43];

async function neon(duration: number, cues: number[], sampleRate: number): Promise<AudioBuffer> {
  const { ctx, master, bus } = setup(duration, sampleRate, 0.8);
  const noise = ctx.createBuffer(1, sampleRate, sampleRate);
  const nd = noise.getChannelData(0);
  let seed = 7;
  for (let i = 0; i < nd.length; i++) {
    seed = (seed * 16807) % 2147483647;
    nd[i] = (seed / 2147483647) * 2 - 1;
  }
  const drums = bus(0.9);
  const fx = bus(0.5);
  // one filter per instrument (automated), not one per note: biquads are what costs time offline
  const lowpass = (out: AudioNode, freq: number, q = 4) => {
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(out);
    return f;
  };
  const bassBus = lowpass(bus(0.5), 560, 5);
  const arpOut = bus(0.16);
  const arpFilter = lowpass(arpOut, 900);
  const panner = (pan: number) => {
    const g = ctx.createGain();
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p).connect(arpFilter);
    } else g.connect(arpFilter);
    return g;
  };
  const arpL = panner(-0.35);
  const arpR = panner(0.35);
  const padFilter = lowpass(bus(0.11), 500, 0.8);

  // a gentle echo on the arp for space
  const delay = ctx.createDelay(1);
  delay.delayTime.value = BEAT * 0.75;
  const fb = ctx.createGain();
  fb.gain.value = 0.32;
  const wet = ctx.createGain();
  wet.gain.value = 0.35;
  delay.connect(fb).connect(delay);
  delay.connect(wet).connect(master);
  arpFilter.connect(delay);

  const env = (g: GainNode, t: number, peak: number, attack: number, decay: number) => {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  };
  // noise voices share one filter per color (hat, clap, roll, crash)
  const filters = new Map<string, BiquadFilterNode>();
  const noiseHit = (t: number, out: AudioNode, type: BiquadFilterType, freq: number, peak: number, decay: number, q = 0.7) => {
    const key = `${type}${freq}${q}`;
    let f = filters.get(key);
    if (!f) {
      f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      f.connect(out);
      filters.set(key, f);
    }
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const g = ctx.createGain();
    env(g, t, peak, 0.002, decay);
    src.connect(g).connect(f);
    src.start(t, (t * 0.37) % 0.5);
    src.stop(t + decay + 0.05);
  };
  const kick = (t: number, peak = 1) => {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(160, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.13);
    const g = ctx.createGain();
    env(g, t, peak, 0.002, 0.34);
    o.connect(g).connect(drums);
    o.start(t);
    o.stop(t + 0.4);
  };
  const tone = (t: number, freq: number, type: OscillatorType, out: AudioNode, peak: number, decay: number) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    env(g, t, peak, 0.004, decay);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + decay + 0.05);
  };

  const groove = cues[1] ?? 3; // drums enter with the first stat
  arpFilter.frequency.setValueAtTime(900, 0);
  arpFilter.frequency.linearRampToValueAtTime(2700, groove);
  arpFilter.frequency.setValueAtTime(3400, groove);
  padFilter.frequency.setValueAtTime(500, 0);
  padFilter.frequency.linearRampToValueAtTime(1400, groove);
  padFilter.frequency.setValueAtTime(1500, groove);
  const finale = cues[cues.length - 1] ?? duration - 5;
  const lastCue = cues[cues.length - 2] ?? finale;
  const beats = Math.floor(duration / BEAT);

  for (let b = 0; b < beats; b++) {
    const t = b * BEAT;
    const bar = Math.floor(b / 4);
    const chord = CHORDS[bar % 4];
    const root = ROOTS[bar % 4];
    const inBreak = t >= lastCue - 1 && t < lastCue; // tension before the reveal
    const ending = t >= duration - 2.5;

    // pad: one long chord per bar (two detuned saws per note into the shared filter)
    if (b % 4 === 0) {
      for (const n of chord)
        for (const d of [-7, 7]) {
          const o = ctx.createOscillator();
          o.type = "sawtooth";
          o.frequency.value = midi(n);
          o.detune.value = d;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(0.5, t + 0.35);
          g.gain.setValueAtTime(0.5, t + BEAT * 4 - 0.3);
          g.gain.linearRampToValueAtTime(0.0001, t + BEAT * 4 + 0.1);
          o.connect(g).connect(padFilter);
          o.start(t);
          o.stop(t + BEAT * 4 + 0.15);
        }
    }

    // arp: 16ths over chord tones, an octave up
    if (!ending) {
      const pattern = [0, 1, 2, 1, 0, 2, 1, 2];
      for (let s = 0; s < 4; s++) {
        const step = (b % 2) * 4 + s;
        const note = chord[pattern[step] % 3] + 12 + (step === 3 || step === 7 ? 12 : 0);
        const tt = t + s * (BEAT / 4);
        tone(tt, midi(note), "square", step % 2 ? arpR : arpL, t < groove ? 0.5 : 0.8, 0.11);
      }
    }

    if (t < groove || ending) continue;

    if (!inBreak) {
      kick(t, b % 4 === 0 ? 1 : 0.85);
      noiseHit(t + BEAT / 2, drums, "highpass", 8000, 0.22, 0.05); // offbeat hat
      if (b % 2 === 1) {
        noiseHit(t, drums, "bandpass", 1900, 0.45, 0.16, 1.2); // clap
        tone(t, 190, "triangle", drums, 0.25, 0.08);
      }
      // bass: pumping 8ths, octave jump on the "and"
      tone(t + 0.02, midi(root), "sawtooth", bassBus, 0.7, BEAT / 2 - 0.06);
      tone(t + BEAT / 2, midi(root + 12), "sawtooth", bassBus, 0.55, BEAT / 2 - 0.06);
    } else {
      // snare roll that speeds up into the archetype
      const n = 4 + Math.round(((t - (lastCue - 1)) / 1) * 8);
      for (let k = 0; k < n; k++) noiseHit(t + (k * BEAT) / n, drums, "bandpass", 2200, 0.18 + (k / n) * 0.25, 0.07, 1.4);
    }
  }

  // a hit and a crash on every scene change; a riser into the groove and into the reveal
  for (const c of cues) {
    if (c <= 0) continue;
    noiseHit(c, fx, "highpass", 3500, 0.45, 1.3, 0.5);
    tone(c, 55, "sine", fx, 0.9, 0.9);
  }
  for (const target of [groove, lastCue]) {
    const start = Math.max(0, target - 1.5);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = 2;
    f.frequency.setValueAtTime(400, start);
    f.frequency.exponentialRampToValueAtTime(7000, target);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(0.35, target - 0.02);
    g.gain.linearRampToValueAtTime(0, target);
    src.connect(f).connect(g).connect(fx);
    src.start(start);
    src.stop(target + 0.05);
  }
  // final chord rings out
  const endAt = Math.max(finale, duration - 2.5);
  for (const n of [45, 57, 60, 64, 69]) tone(endAt, midi(n), "triangle", padFilter, 0.9, 2.4);

  return ctx.startRendering();
}
