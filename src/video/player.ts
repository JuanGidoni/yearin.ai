// Plays a Timeline on a canvas, in sync with its soundtrack (the audio clock drives the frames).
import { W, H, FPS, buildTimeline, type Timeline, type VideoOptions } from "./render.ts";
import type { Stats } from "../shared/types.ts";

export class Player {
  tl!: Timeline;
  private soundtrack?: Promise<AudioBuffer | null>;
  // A silent preview needs neither the synthesis code nor a full stereo PCM buffer.
  get music() {
    const { tl, opts: { music } } = this;
    return this.soundtrack ??= music === "none" ? Promise.resolve(null)
      : import("./music.ts").then(({ renderMusic }) => renderMusic(music, tl)).catch(() => null);
  }
  pos = 0;
  playing = false;
  muted = false;
  loop = false;
  onTick: (t: number, d: number) => void = () => {};
  onState: (playing: boolean) => void = () => {};
  private ctx: CanvasRenderingContext2D;
  private actx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private src: AudioBufferSourceNode | null = null;
  private audioSeq = 0;
  private ro: ResizeObserver;
  private startAt = 0;
  private wall = 0;
  private raf = 0;
  private poster = 0;

  constructor(public canvas: HTMLCanvasElement, public stats: Stats, public opts: VideoOptions) {
    this.ctx = canvas.getContext("2d", { alpha: false })!;
    this.resize();
    this.rebuild();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
  }

  rebuild() {
    const at = this.tl ? this.pos / this.tl.duration : -1;
    this.tl = buildTimeline(this.stats, this.opts);
    const summary = this.tl.scenes.find((s) => s.id === "summary");
    this.poster = summary ? summary.start + 3.2 : this.tl.duration / 2;
    this.soundtrack = undefined;
    if (at >= 0) this.pos = Math.min(this.tl.duration - 0.01, at * this.tl.duration);
    else this.pos = this.poster;
    this.seek(this.pos);
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(90, Math.round(r.width * dpr));
    const h = Math.round((w * H) / W);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      if (this.tl) this.draw();
    }
  }

  draw() {
    const s = this.canvas.width / W;
    this.ctx.setTransform(s, 0, 0, s, 0, 0);
    this.ctx.imageSmoothingEnabled = true;
    this.tl.draw(this.ctx, this.pos);
    this.onTick(this.pos, this.tl.duration);
  }

  play() {
    if (this.playing) return;
    if (this.pos >= this.tl.duration - 0.05 || this.pos === this.poster) this.pos = 0;
    this.playing = true;
    this.onState(true);
    this.wall = performance.now() - this.pos * 1000;
    // pictures start right away on the wall clock; sound joins when the browser allows it
    if (!this.muted) this.ensureAudio();
    let frame = -1;
    const tick = () => {
      if (!this.playing) return;
      // follow the audio clock when we have one so picture and sound never drift
      this.pos = this.src && this.actx ? this.actx.currentTime - this.startAt : (performance.now() - this.wall) / 1000;
      if (this.pos >= this.tl.duration) {
        if (this.loop) {
          this.pos = 0;
          this.wall = performance.now();
          this.restartAudio();
        } else {
          this.pause();
          this.pos = this.poster;
          this.draw();
          return;
        }
      }
      const next = Math.floor(this.pos * FPS);
      if (next !== frame) {
        frame = next;
        this.draw();
      }
      this.raf = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(tick);
  }

  private ensureAudio() {
    if (!this.actx) {
      try {
        this.actx = new AudioContext();
        this.gain = this.actx.createGain();
        this.gain.connect(this.actx.destination);
      } catch {
        return;
      }
    }
    if (this.gain) this.gain.gain.value = this.muted ? 0 : 1;
    // resume() stays pending until a user gesture: never await it on the hot path
    if (this.actx.state === "running") {
      if (this.playing && !this.src) this.restartAudio();
    } else
      this.actx.resume().then(
        () => {
          if (this.playing && !this.src) this.restartAudio();
        },
        () => {},
      );
  }

  private async restartAudio() {
    this.stopAudio();
    const seq = this.audioSeq;
    // a suspended context (no user gesture yet) has a frozen clock: run on the wall clock instead
    if (this.muted || !this.actx || !this.gain || this.actx.state !== "running") return;
    const buf = await this.music;
    if (seq !== this.audioSeq || !buf || !this.playing || !this.actx || !this.gain) return;
    const src = this.actx.createBufferSource();
    src.buffer = buf;
    src.connect(this.gain);
    this.startAt = this.actx.currentTime - this.pos;
    src.start(0, Math.max(0, this.pos));
    this.src = src;
  }
  private stopAudio() {
    this.audioSeq++;
    try {
      this.src?.stop();
    } catch {}
    this.src = null;
  }

  pause() {
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.stopAudio();
    this.onState(false);
  }
  toggle() {
    this.playing ? this.pause() : this.play();
  }
  seek(t: number) {
    this.pos = Math.max(0, Math.min(this.tl.duration - 0.01, t));
    this.wall = performance.now() - this.pos * 1000;
    if (this.playing) this.restartAudio();
    this.draw();
  }
  setMuted(m: boolean) {
    this.muted = m;
    if (this.gain) this.gain.gain.value = m ? 0 : 1;
    if (m) {
      this.stopAudio();
      this.wall = performance.now() - this.pos * 1000;
    } else if (this.playing) this.ensureAudio();
  }
  destroy() {
    this.pause();
    this.ro.disconnect();
    this.actx?.close().catch(() => {});
    this.actx = null;
    this.gain = null;
  }

}
