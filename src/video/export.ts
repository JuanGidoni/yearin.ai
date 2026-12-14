// MP4 export in the browser, the same on macOS, Windows and Linux. Frames come straight from the timeline into
// WebCodecs (hardware encoder when there is one) with several frames in flight; mediabunny only muxes. No server,
// no ffmpeg to install.
// The file is made to play wherever people share it: H.264 video and AAC audio. Browsers without a native AAC
// encoder (Firefox, Chrome on Linux, Safari before 26) get a WASM build of FFmpeg's, loaded only then. An encoder
// that says yes and then fails (some Windows GPUs and a 1080×1920 portrait frame) hands over to the next one.
import { AudioBufferSource, BufferTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output, canEncodeAudio, getFirstEncodableAudioCodec } from "mediabunny";
import { FPS, H, W, type Timeline } from "./render.ts";

type Codec = "avc" | "hevc" | "vp9" | "av1";
type AudioCodec = "aac" | "opus";
const CANDIDATES: [Codec, string][] = [
  ["avc", "avc1.640033"], // High 5.1: 1080×1920 at 30 fps
  ["avc", "avc1.4d0033"],
  ["avc", "avc1.420033"],
  ["hevc", "hvc1.1.6.L123.B0"],
  ["vp9", "vp09.00.41.08"],
  ["av1", "av01.0.09M.08"],
];
const BITRATE = 6_000_000; // ceiling; variable bitrate keeps black frames tiny
const ATTEMPTS = 5;

export interface Exported {
  blob: Blob;
  /** H.264 plays everywhere; anything else is a fallback some apps won't take */
  video: Codec;
  /** null when the video has no sound (none chosen, or no encoder at all) */
  audio: AudioCodec | null;
}

interface Setup {
  codec: Codec;
  config: VideoEncoderConfig;
}

/** every setup this browser says it can run, best first: each codec on hardware, then in software */
async function videoSetups(): Promise<Setup[]> {
  const candidates: Setup[] = [];
  for (const [codec, string] of CANDIDATES)
    for (const hardwareAcceleration of ["prefer-hardware", "prefer-software", "no-preference"] as const)
      candidates.push({
        codec,
        config: {
          codec: string,
          width: W,
          height: H,
          bitrate: BITRATE,
          bitrateMode: "variable",
          framerate: FPS,
          latencyMode: "quality",
          hardwareAcceleration,
          ...(codec === "avc" ? { avc: { format: "avc" } } : codec === "hevc" ? ({ hevc: { format: "hevc" } } as any) : {}),
        },
      });
  const supported = await Promise.all(candidates.map((s) => VideoEncoder.isConfigSupported(s.config).then((r) => r.supported).catch(() => false)));
  return candidates.filter((_, i) => supported[i]);
}

let aacReady: Promise<void> | null = null;
/** AAC first, natively or through the WASM encoder; Opus only if that fails to load */
async function audioCodec(music: AudioBuffer, skip: AudioCodec[] = []): Promise<AudioCodec | null> {
  const opts = { numberOfChannels: music.numberOfChannels, sampleRate: music.sampleRate };
  if (!skip.includes("aac") && !(await canEncodeAudio("aac", opts).catch(() => false)))
    await (aacReady ??= import("@mediabunny/aac-encoder").then((m) => m.registerAacEncoder()).catch(() => {}));
  const codecs = (["aac", "opus"] as const).filter((c) => !skip.includes(c));
  return codecs.length ? ((await getFirstEncodableAudioCodec([...codecs], opts).catch(() => null)) as AudioCodec | null) : null;
}

class AudioFailure extends Error {}

async function encode(tl: Timeline, setup: Setup, music: AudioBuffer | null, audioCodecId: AudioCodec | null, onProgress: (p: number) => void, signal?: AbortSignal): Promise<Blob> {
  const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(W, H) : Object.assign(document.createElement("canvas"), { width: W, height: H });
  const ctx = canvas.getContext("2d", { alpha: false }) as CanvasRenderingContext2D;

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  const video = new EncodedVideoPacketSource(setup.codec);
  output.addVideoTrack(video, { frameRate: FPS });
  let audio: AudioBufferSource | null = null;
  if (music && audioCodecId) {
    audio = new AudioBufferSource({ codec: audioCodecId, bitrate: 192_000 });
    output.addAudioTrack(audio);
  }
  await output.start();
  let audioError: unknown = null;
  const audioDone = audio && music ? audio.add(music).catch((e) => void (audioError = e)) : Promise.resolve();

  // packets must reach the muxer in order: chain them
  let muxing: Promise<void> = Promise.resolve();
  let failure: unknown = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxing = muxing.then(() => video.add(EncodedPacket.fromEncodedChunk(chunk), meta));
    },
    error: (e) => (failure = e),
  });
  // wait for the encoder to take a frame; the timeout covers browsers without the `dequeue` event
  const drained = () =>
    new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(t);
        encoder.removeEventListener("dequeue", done);
        resolve();
      };
      const t = setTimeout(done, 40);
      encoder.addEventListener("dequeue", done);
    });

  const frames = Math.round(tl.duration * FPS);
  const step = 1_000_000 / FPS;
  try {
    encoder.configure(setup.config);
    for (let i = 0; i < frames; i++) {
      if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
      if (failure) throw failure;
      if (audioError) throw new AudioFailure(String(audioError));
      tl.draw(ctx, i / FPS);
      const frame = new VideoFrame(canvas as any, { timestamp: Math.round(i * step), duration: Math.round(step) });
      try {
        encoder.encode(frame, { keyFrame: i % (FPS * 2) === 0 });
      } finally {
        frame.close();
      }
      // keep a few frames in flight: enough to saturate the encoder, little memory
      while (encoder.encodeQueueSize > 6 && !failure) await drained();
      if (i % 10 === 0) onProgress((i / frames) * 0.97);
    }
    await encoder.flush();
    if (failure) throw failure;
    await muxing;
    await audioDone;
    if (audioError) throw new AudioFailure(String(audioError));
  } catch (e) {
    if (encoder.state !== "closed") encoder.close();
    await output.cancel().catch(() => {});
    throw e;
  }
  encoder.close();
  video.close();
  audio?.close();
  await output.finalize();
  return new Blob([(output.target as BufferTarget).buffer!], { type: "video/mp4" });
}

export async function exportMP4(tl: Timeline, music: AudioBuffer | null, onProgress: (p: number) => void, signal?: AbortSignal): Promise<Exported> {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined")
    throw new Error("This browser can't make videos. Open the page in Chrome, Edge, Safari 16.4+ or Firefox 130+.");
  const setups = await videoSetups();
  if (!setups.length) throw new Error("This browser has no video encoder. Try Chrome or Edge.");
  let audio = music ? await audioCodec(music) : null;
  const skipped: AudioCodec[] = [];

  let k = 0, last: unknown = null;
  for (let attempt = 0; attempt < ATTEMPTS && k < setups.length; attempt++) {
    try {
      const blob = await encode(tl, setups[k], music, audio, onProgress, signal);
      onProgress(1);
      return { blob, video: setups[k].codec, audio };
    } catch (e: any) {
      if (signal?.aborted || e?.name === "AbortError") throw e;
      last = e;
      onProgress(0);
      if (e instanceof AudioFailure && audio && music) {
        console.warn(`yearin.ai: the ${audio} audio encoder failed, trying another`, e);
        skipped.push(audio);
        audio = await audioCodec(music, skipped);
      } else {
        console.warn(`yearin.ai: ${setups[k].config.codec} (${setups[k].config.hardwareAcceleration}) failed, trying the next encoder`, e);
        k++;
      }
    }
  }
  throw new Error(`Video export failed${last instanceof Error && last.message ? `: ${last.message}` : ""}`);
}
