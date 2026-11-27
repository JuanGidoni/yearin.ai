// MP4 export in the browser. Frames come straight from the timeline into WebCodecs (hardware encoder when
// there is one) with several frames in flight; mediabunny only muxes. No server, no ffmpeg.
import { AudioBufferSource, BufferTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output, getFirstEncodableAudioCodec } from "mediabunny";
import { FPS, H, W, type Timeline } from "./render.ts";

type Codec = "avc" | "hevc" | "vp9" | "av1";
const CANDIDATES: [Codec, string][] = [
  ["avc", "avc1.640033"], // High 5.1: 1080×1920 at 30 fps
  ["avc", "avc1.4d0033"],
  ["avc", "avc1.420033"],
  ["hevc", "hvc1.1.6.L123.B0"],
  ["vp9", "vp09.00.41.08"],
  ["av1", "av01.0.09M.08"],
];
const BITRATE = 6_000_000; // ceiling; variable bitrate keeps black frames tiny

async function pickEncoder(): Promise<{ codec: Codec; config: VideoEncoderConfig } | null> {
  for (const [codec, string] of CANDIDATES) {
    for (const hardwareAcceleration of ["prefer-hardware", "no-preference"] as const) {
      const config: VideoEncoderConfig = {
        codec: string,
        width: W,
        height: H,
        bitrate: BITRATE,
        bitrateMode: "variable",
        framerate: FPS,
        latencyMode: "quality",
        hardwareAcceleration,
        ...(codec === "avc" ? { avc: { format: "avc" } } : codec === "hevc" ? ({ hevc: { format: "hevc" } } as any) : {}),
      };
      try {
        if ((await VideoEncoder.isConfigSupported(config)).supported) return { codec, config };
      } catch {}
    }
  }
  return null;
}

export async function exportMP4(tl: Timeline, music: AudioBuffer | null, onProgress: (p: number) => void, signal?: AbortSignal): Promise<Blob> {
  if (typeof VideoEncoder === "undefined") throw new Error("This browser can't encode video. Try the latest Chrome, Edge, Safari or Firefox.");
  const picked = await pickEncoder();
  if (!picked) throw new Error("No video encoder available in this browser.");
  const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(W, H) : Object.assign(document.createElement("canvas"), { width: W, height: H });
  const ctx = canvas.getContext("2d", { alpha: false }) as CanvasRenderingContext2D;

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  const video = new EncodedVideoPacketSource(picked.codec);
  output.addVideoTrack(video, { frameRate: FPS });
  let audio: AudioBufferSource | null = null;
  if (music) {
    const audioCodec = await getFirstEncodableAudioCodec(["aac", "opus"], { numberOfChannels: music.numberOfChannels, sampleRate: music.sampleRate });
    if (audioCodec) {
      audio = new AudioBufferSource({ codec: audioCodec, bitrate: 192_000 });
      output.addAudioTrack(audio);
    }
  }
  await output.start();
  const audioDone = audio && music ? audio.add(music) : Promise.resolve();

  // packets must reach the muxer in order: chain them
  let muxing: Promise<void> = Promise.resolve();
  let failure: unknown = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxing = muxing.then(() => video.add(EncodedPacket.fromEncodedChunk(chunk), meta));
    },
    error: (e) => (failure = e),
  });
  encoder.configure(picked.config);

  const frames = Math.round(tl.duration * FPS);
  const step = 1_000_000 / FPS;
  try {
    for (let i = 0; i < frames; i++) {
      if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
      if (failure) throw failure;
      tl.draw(ctx, i / FPS);
      const frame = new VideoFrame(canvas as any, { timestamp: Math.round(i * step), duration: Math.round(step) });
      encoder.encode(frame, { keyFrame: i % (FPS * 2) === 0 });
      frame.close();
      // keep a few frames in flight: enough to saturate the encoder, little memory
      while (encoder.encodeQueueSize > 6) await new Promise((r) => encoder.addEventListener("dequeue", r, { once: true }));
      if (i % 10 === 0) onProgress((i / frames) * 0.97);
    }
    await encoder.flush();
    await muxing;
    await audioDone;
  } catch (e) {
    if (encoder.state !== "closed") encoder.close();
    await output.cancel();
    throw e;
  }
  encoder.close();
  video.close();
  audio?.close();
  await output.finalize();
  onProgress(1);
  return new Blob([(output.target as BufferTarget).buffer!], { type: "video/mp4" });
}
