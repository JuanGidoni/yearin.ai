// Original soundtracks synthesized with Web Audio, rendered offline once and reused for the preview and
// the export. Both use the same timeline as the canvas.
import { pixelScore } from "./pixel.ts";
import { effectNotes, SPARKS } from "./fx.ts";
import { BEAT, type Timeline } from "./render.ts";

import type { TrackId } from "./tracks.ts";

const midi = (m: number) => 440 * 2 ** ((m - 69) / 12);

const MAX_CACHE = 2;
const cache = new Map<string, Promise<AudioBuffer | null>>();
/** Same track and scene layout → same soundtrack: rendered once. 48 kHz: what every encoder takes, Opus included. */
export function renderMusic(track: TrackId, tl: Timeline, sampleRate = 48000): Promise<AudioBuffer | null> {
  if (track === "none") return Promise.resolve(null);
  const layout = tl.scenes.map(({ id, start, reveals, fx }) => [id, start, reveals, fx]);
  const key = JSON.stringify([track, tl.duration, layout, sampleRate]);
  let hit = cache.get(key);
  if (!hit) {
    hit = track === "neon" ? neon(tl, sampleRate) : pixel(tl, sampleRate);
    cache.set(key, hit);
    if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value!);
    hit.catch(() => cache.delete(key));
  }
  return hit;
}

/** Context, master bus with fades and a compressor, and the small sound-chip kit the tracks share. */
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
  const filter = (type: BiquadFilterType, freq: number, q: number, out: AudioNode) => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(out);
    return f;
  };
  /** A pulse wave with its upper harmonics trimmed: the higher the falloff, the softer. */
  const pulse = (duty: number, falloff: number) => {
    const real = new Float32Array(24);
    for (let k = 1; k < real.length; k++) real[k] = Math.sin(k * Math.PI * duty) / k ** falloff;
    return ctx.createPeriodicWave(real, new Float32Array(real.length));
  };
  const osc = (wave: PeriodicWave | OscillatorType, hz: number) => {
    const o = ctx.createOscillator();
    if (typeof wave === "string") o.type = wave as OscillatorType;
    else o.setPeriodicWave(wave);
    o.frequency.value = hz;
    return o;
  };
  const voice = (src: AudioScheduledSourceNode, out: AudioNode, at: number, peak: number, attack: number, sustain: number, length: number, release: number) => {
    const g = ctx.createGain();
    const end = at + Math.max(length, attack + 0.01);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(Math.max(1e-4, peak * sustain), end);
    g.gain.setTargetAtTime(0, end, release / 4);
    src.connect(g).connect(out);
    src.start(at);
    src.stop(end + release);
  };
  // the long mode of a 15-bit LFSR, as a sound chip makes its noise
  const lfsr = ctx.createBuffer(1, sampleRate, sampleRate);
  const data = lfsr.getChannelData(0);
  for (let i = 0, reg = 1; i < data.length; i++) {
    reg = (reg >> 1) | (((reg ^ (reg >> 1)) & 1) << 14);
    data[i] = reg & 1 ? 1 : -1;
  }
  const hiss = () => {
    const src = ctx.createBufferSource();
    src.buffer = lfsr;
    src.loop = true;
    return src;
  };
  return { ctx, master, bus, filter, pulse, osc, voice, hiss };
}
type Kit = ReturnType<typeof setup>;

/** The low effects of fx.ts (counters, pixel text, the static, the burst), on any track. */
function effects({ bus, filter, pulse, osc, voice, hiss }: Kit, tl: Timeline, sparks: number[], gain = 1) {
  const out = [bus(0.12 * gain, -0.35), bus(0.12 * gain, 0.35)];
  const crackle = filter("highpass", 2600, 0.6, bus(0.08 * gain));
  const round = pulse(0.5, 1.5);
  const thin = pulse(0.125, 1.4);
  for (const { part, at, length, pitch, level } of effectNotes(tl.scenes, sparks)) {
    switch (part) {
      case "tick":
        voice(osc(round, midi(pitch)), out[pitch % 2], at, level, 0.001, 0.05, length, 0.01);
        break;
      case "chirp": {
        // a blip that drops a little in pitch, like a pixel landing
        const o = osc(thin, midi(pitch));
        o.frequency.setValueAtTime(midi(pitch), at);
        o.frequency.exponentialRampToValueAtTime(midi(pitch - 5), at + length);
        voice(o, out[pitch % 2], at, level, 0.002, 0.1, length, 0.01);
        break;
      }
      case "crackle":
        voice(hiss(), crackle, at, level, 0.001, 0.05, length, 0.01);
        break;
      case "fizz": {
        const f = filter("lowpass", 9000, 0.7, out[0]);
        f.frequency.setValueAtTime(9000, at);
        f.frequency.exponentialRampToValueAtTime(700, at + length);
        voice(hiss(), f, at, level * 0.5, 0.01, 0.02, length, 0.05);
        break;
      }
    }
  }
}

// 8-bit: the score of pixel.ts played on a small sound chip. A 25% pulse lead with a dotted-eighth echo, a
// thinner pulse a third below it in the chorus, chiming square bells for the reveals, soft pulse stabs and
// pads, a triangle bass and LFSR noise drums. Upper harmonics are trimmed at the source to keep it gentle.
async function pixel(tl: Timeline, sampleRate: number): Promise<AudioBuffer> {
  const kit = setup(tl.duration, sampleRate, 0.9);
  const { ctx, bus, filter, pulse, osc, voice, hiss } = kit;
  const waves = { lead: pulse(0.25, 1.25), alto: pulse(0.125, 1.4), bell: pulse(0.5, 1.5), stab: pulse(0.375, 1.9), pad: pulse(0.3, 2.3) };
  const lead = bus(0.12, -0.08);
  const alto = bus(0.06, 0.3);
  const bell = bus(0.075, 0.2);
  const stab = [bus(0.035, -0.4), bus(0.035, 0.4)];
  const pad = [bus(0.03, -0.3), bus(0.03, 0.3)];
  const bass = bus(0.22);
  const kick = bus(0.36);
  const body = bus(0.12);
  // one filter per drum colour, not one per hit: biquads are what costs time offline
  const snare = filter("bandpass", 1900, 0.8, bus(0.2));
  const hat = filter("highpass", 7200, 0.7, bus(0.08, 0.15));
  const crash = filter("highpass", 4200, 0.5, bus(0.05, -0.12));
  const swish = bus(0.05);

  // Two darker repeats of the lead and one of the bells, on dotted eighths.
  const echo = (input: AudioNode, beats: number, pan: number, gain: number, cutoff: number) => {
    const delay = ctx.createDelay(1);
    delay.delayTime.value = BEAT * beats;
    input.connect(delay).connect(filter("lowpass", cutoff, 0.7, bus(gain, pan)));
  };
  echo(lead, 0.75, 0.45, 0.22, 2200);
  echo(lead, 1.5, -0.45, 0.1, 1500);
  echo(bell, 0.75, -0.4, 0.18, 2600);

  for (const { part, at, length, pitch, level } of pixelScore(tl.scenes)) {
    switch (part) {
      case "lead":
      case "alto": {
        const o = osc(waves[part], midi(pitch));
        if (length > 0.3) {
          // a small scoop into long notes, then a vibrato that fades in
          o.detune.setValueAtTime(-20, at);
          o.detune.linearRampToValueAtTime(0, at + 0.04);
          for (let t = 0.2; t < length + 0.1; t += 0.03)
            o.detune.linearRampToValueAtTime(7 * Math.min(1, (t - 0.2) / 0.2) * Math.sin((t - 0.2) * 11 * Math.PI), at + t);
        }
        voice(o, part === "lead" ? lead : alto, at, level, 0.008, 0.55, length, 0.09);
        break;
      }
      case "bell":
        voice(osc(waves.bell, midi(pitch)), bell, at, level, 0.002, 0.03, length, 0.05);
        break;
      case "stab":
        voice(osc(waves.stab, midi(pitch)), stab[pitch % 2], at, level, 0.004, 0.3, length, 0.05);
        break;
      case "pad":
        voice(osc(waves.pad, midi(pitch)), pad[pitch % 2], at, level, 0.06, 0.6, length, 0.3);
        break;
      case "bass":
        voice(osc("triangle", midi(pitch)), bass, at, level, 0.004, 0.6, length, 0.03);
        break;
      case "kick": {
        const o = osc("triangle", 150);
        o.frequency.setValueAtTime(150, at);
        o.frequency.exponentialRampToValueAtTime(48, at + 0.07);
        voice(o, kick, at, level, 0.002, 0.05, 0.14, 0.04);
        break;
      }
      case "snare": {
        voice(hiss(), snare, at, level, 0.002, 0.03, 0.12, 0.03);
        const o = osc("triangle", 230);
        o.frequency.setValueAtTime(230, at);
        o.frequency.exponentialRampToValueAtTime(150, at + 0.05);
        voice(o, body, at, level, 0.002, 0.1, 0.06, 0.02);
        break;
      }
      case "hat":
        voice(hiss(), hat, at, level, 0.001, 0.03, length, 0.015);
        break;
      case "crash":
        voice(hiss(), crash, at, level, 0.002, 0.003, Math.min(length, 1.5), 0.1);
        break;
      case "swish": {
        // band-passed noise rising with the pixel wipe, cut at the scene change
        const f = filter("bandpass", 700, 1.2, swish);
        f.frequency.setValueAtTime(700, at);
        f.frequency.exponentialRampToValueAtTime(6500, at + length);
        const g = ctx.createGain();
        g.gain.setValueAtTime(1e-4, at);
        g.gain.exponentialRampToValueAtTime(level, at + length);
        g.gain.setTargetAtTime(0, at + length, 0.012);
        const src = hiss();
        src.connect(g).connect(f);
        src.start(at);
        src.stop(at + length + 0.08);
        break;
      }
    }
  }
  effects(kit, tl, SPARKS.pixel);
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

async function neon(tl: Timeline, sampleRate: number): Promise<AudioBuffer> {
  const { duration, cues } = tl;
  const kit = setup(duration, sampleRate, 0.8);
  const { ctx, master, bus } = kit;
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

  // a little louder than on the chip: the saws and the four-on-the-floor cover more
  effects(kit, tl, SPARKS.neon, 1.4);

  return ctx.startRendering();
}
