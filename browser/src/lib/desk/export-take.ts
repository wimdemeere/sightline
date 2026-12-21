import { strokeShown, transportAt } from "@/lib/desk/geometry";
import { paintScene } from "@/lib/desk/paint";
import { stopTakePlayback } from "@/lib/desk/player";
import { markClipExported, useDesk } from "@/lib/desk/store";
import type { Stroke, Take } from "@/lib/desk/types";
import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import { useSyncExternalStore } from "react";

let running = false;

type ExportStatus = { takeId: string | null; ratio: number; error: string | null };

let status: ExportStatus = { takeId: null, ratio: 0, error: null };
const listeners = new Set<() => void>();

function setStatus(next: ExportStatus) {
  status = next;
  listeners.forEach((listener) => listener());
}

export function getExportStatus() {
  return status;
}

export function subscribeExport(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function clearExportError() {
  if (!status.error) return;
  setStatus({ ...status, error: null });
}

export function useExportStatus() {
  return useSyncExternalStore(subscribeExport, getExportStatus, getExportStatus);
}

function fileName(clipName: string) {
  let clean = Array.from(clipName, (ch) => (ch.charCodeAt(0) < 32 ? " " : ch))
    .join("")
    .replace(/[/\\?%*:|"<>]/g, " ")
    .replace(/^\.+/, "")
    .replace(/\.+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) clean = "Clip";
  if (clean.length > 80) clean = clean.slice(0, 80).trim();
  return `${clean} voice.mp4`;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function waitFor(target: EventTarget, event: string) {
  return new Promise<void>((resolve, reject) => {
    const ok = () => {
      target.removeEventListener(event, ok);
      target.removeEventListener("error", fail);
      resolve();
    };
    const fail = () => {
      target.removeEventListener(event, ok);
      target.removeEventListener("error", fail);
      reject(new Error("The clip could not be read for export."));
    };
    target.addEventListener(event, ok);
    target.addEventListener("error", fail);
  });
}

function even(value: number) {
  const size = Math.max(2, Math.floor(value));
  return size - (size % 2);
}

function clampTime(video: HTMLVideoElement, time: number) {
  const limit = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : time + 1;
  return Math.min(Math.max(time, 0), Math.max(0, limit - 0.001));
}

function seekSettled(video: HTMLVideoElement, time: number) {
  const target = clampTime(video, time);
  return new Promise<void>((resolve) => {
    if (!video.seeking && video.readyState >= 2 && Math.abs(video.currentTime - target) <= 0.012) {
      resolve();
      return;
    }
    let tries = 0;
    let timer = 0;
    const finish = () => {
      if (video.seeking) return;
      if (Math.abs(video.currentTime - target) > 0.04 && tries < 2) {
        tries += 1;
        window.clearTimeout(timer);
        timer = window.setTimeout(giveUp, 1000);
        video.currentTime = target;
        return;
      }
      window.clearTimeout(timer);
      video.removeEventListener("seeked", finish);
      resolve();
    };
    const giveUp = () => {
      window.clearTimeout(timer);
      video.removeEventListener("seeked", finish);
      resolve();
    };
    timer = window.setTimeout(giveUp, 1000);
    video.addEventListener("seeked", finish);
    video.pause();
    try {
      video.currentTime = target;
    } catch {
      giveUp();
    }
  });
}

function waitReady(video: HTMLVideoElement) {
  if (video.readyState >= 2) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = () => {
      window.clearTimeout(timer);
      video.removeEventListener("loadeddata", done);
      video.removeEventListener("canplay", done);
      resolve();
    };
    const timer = window.setTimeout(done, 150);
    video.addEventListener("loadeddata", done, { once: true });
    video.addEventListener("canplay", done, { once: true });
  });
}

async function landFrame(video: HTMLVideoElement, time: number) {
  video.pause();
  const target = clampTime(video, time);
  if (video.seeking || video.readyState < 2 || Math.abs(video.currentTime - target) > 0.012) {
    await seekSettled(video, target);
    if (video.readyState < 2) await waitReady(video);
  }
}

async function decodeVoice(audioUrl: string, ctx: AudioContext) {
  const bytes = await (await fetch(audioUrl)).arrayBuffer();
  try {
    return await ctx.decodeAudioData(bytes.slice(0));
  } catch {
    return captureVoice(audioUrl, ctx);
  }
}

function captureVoice(audioUrl: string, ctx: AudioContext) {
  return new Promise<AudioBuffer>((resolve, reject) => {
    const audio = new Audio(audioUrl);
    const source = ctx.createMediaElementSource(audio);
    const processor = ctx.createScriptProcessor(4096, 2, 2);
    const left: Float32Array[] = [];
    const right: Float32Array[] = [];
    let settled = false;

    const cleanup = () => {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      processor.onaudioprocess = null;
      try {
        processor.disconnect();
      } catch {
        /* ignore */
      }
      try {
        source.disconnect();
      } catch {
        /* ignore */
      }
      try {
        gain.disconnect();
      } catch {
        /* ignore */
      }
    };

    processor.onaudioprocess = (event) => {
      left.push(new Float32Array(event.inputBuffer.getChannelData(0)));
      const other = event.inputBuffer.numberOfChannels > 1 ? event.inputBuffer.getChannelData(1) : event.inputBuffer.getChannelData(0);
      right.push(new Float32Array(other));
    };
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(processor);
    processor.connect(gain);
    gain.connect(ctx.destination);

    const stop = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const length = left.reduce((sum, chunk) => sum + chunk.length, 0);
      const buffer = ctx.createBuffer(2, Math.max(1, length), ctx.sampleRate);
      const l = buffer.getChannelData(0);
      const r = buffer.getChannelData(1);
      let offset = 0;
      for (let i = 0; i < left.length; i += 1) {
        l.set(left[i], offset);
        r.set(right[i], offset);
        offset += left[i].length;
      }
      resolve(buffer);
    };

    const fail = (error?: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error instanceof Error ? error : new Error("The voice recording could not be decoded for export."));
    };

    audio.onended = stop;
    audio.onerror = () => fail();
    audio.currentTime = 0;
    void ctx.resume().then(() => audio.play()).catch(fail);
  });
}

async function aacRate(buffer: AudioBuffer) {
  if (buffer.sampleRate === 44100 || buffer.sampleRate === 48000) return buffer;
  const offline = new OfflineAudioContext(buffer.numberOfChannels, Math.ceil(buffer.duration * 48000), 48000);
  const source = offline.createBufferSource();
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start();
  return offline.startRendering();
}

function encodePcm(encoder: AudioEncoder, buffer: AudioBuffer, durationUs: number) {
  const channels = buffer.numberOfChannels;
  const rate = buffer.sampleRate;
  const usable = Math.min(buffer.length, Math.max(1, Math.round((durationUs / 1_000_000) * rate)));
  const sources = Array.from({ length: channels }, (_, index) => buffer.getChannelData(index));
  const packet = 1024;
  let offset = 0;
  while (offset < usable) {
    const frames = Math.min(packet, usable - offset);
    const data = new Float32Array(frames * channels);
    for (let channel = 0; channel < channels; channel += 1) {
      data.set(sources[channel].subarray(offset, offset + frames), channel * frames);
    }
    const audioData = new AudioData({
      format: "f32-planar",
      sampleRate: rate,
      numberOfFrames: frames,
      numberOfChannels: channels,
      timestamp: Math.round((offset / rate) * 1_000_000),
      data,
    });
    encoder.encode(audioData);
    audioData.close();
    offset += frames;
  }
}

function buildPaintKey(
  view: { z: number; x: number; y: number } | undefined,
  visible: Stroke[],
  wall: number,
) {
  const v = view && view.z > 1.001 ? `${view.z.toFixed(3)}:${view.x.toFixed(4)}:${view.y.toFixed(4)}` : "1";
  if (visible.length === 0) return v;
  const parts = visible.map((stroke) => {
    const end = stroke.wallEnd ?? stroke.wallStart;
    const animating = stroke.wallStart != null && end != null && wall < end;
    return animating ? `${stroke.id}@${Math.round(wall)}` : stroke.id;
  });
  return `${v}|${parts.join(",")}`;
}

function waitQueue(encoder: VideoEncoder) {
  if (encoder.encodeQueueSize < 6) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, 2000);
    encoder.addEventListener(
      "dequeue",
      () => {
        window.clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

export function exportVoiceNote(takeId: string, onProgress?: (ratio: number) => void): Promise<void> {
  if (running) return Promise.reject(new Error("An export is already running."));
  if (typeof VideoEncoder === "undefined" || typeof AudioEncoder === "undefined") {
    return Promise.reject(new Error("This browser cannot save an MP4 file."));
  }
  const state = useDesk.getState();
  const take = state.takes.find((item) => item.id === takeId);
  const clip = state.clips.find((item) => item.id === take?.clipId);
  if (!take || !clip) return Promise.reject(new Error("That voice note is no longer available."));

  running = true;
  setStatus({ takeId, ratio: 0, error: null });
  stopTakePlayback();
  const audioCtx = new AudioContext();
  void audioCtx.resume().catch(() => undefined);

  const report = (ratio: number) => {
    setStatus({ takeId, ratio, error: null });
    onProgress?.(ratio);
  };

  return recordTake(take, clip.name, clip.url, clip.fps || 30, audioCtx, report).then(
    () => {
      markClipExported(clip.id);
      setStatus({ takeId: null, ratio: 0, error: null });
    },
    (error: unknown) => {
      const message = error instanceof Error ? error.message : "The export failed.";
      setStatus({ takeId: null, ratio: 0, error: message });
      throw error;
    },
  ).finally(() => {
    running = false;
    void audioCtx.close().catch(() => undefined);
  });
}

async function recordTake(
  take: Take,
  clipName: string,
  clipUrl: string,
  clipFps: number,
  audioCtx: AudioContext,
  onProgress?: (ratio: number) => void,
) {
  const voice = await aacRate(await decodeVoice(take.audioUrl, audioCtx));
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = clipUrl;
  video.style.position = "fixed";
  video.style.left = "-9999px";
  video.style.top = "0";
  video.style.width = "320px";
  video.style.height = "180px";
  video.style.opacity = "0.001";
  video.style.pointerEvents = "none";
  document.body.append(video);

  let videoEncoder: VideoEncoder | null = null;
  let audioEncoder: AudioEncoder | null = null;
  let scene: HTMLCanvasElement | null = null;
  try {
    if (video.readyState < 2) await waitFor(video, "loadeddata");
    const rawW = video.videoWidth || 1280;
    const rawH = video.videoHeight || 720;
    const downscale = Math.min(1, 1920 / rawW, 1080 / rawH);
    const width = even(rawW * downscale);
    const height = even(rawH * downscale);
    video.pause();
    const plate = document.createElement("canvas");
    plate.width = width;
    plate.height = height;
    const plateCtx = plate.getContext("2d", { alpha: false });
    scene = document.createElement("canvas");
    scene.width = width;
    scene.height = height;
    const sceneCtx = scene.getContext("2d", { alpha: false });
    if (!plateCtx || !sceneCtx) throw new Error("The picture could not be recorded.");

    const fps = 30;
    const durationUs = Math.max(frameUs(fps), Math.round(take.durationMs * 1000));
    const frameCount = Math.max(1, Math.round((durationUs / 1_000_000) * fps));
    const frameDuration = Math.round(1_000_000 / fps);

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: { codec: "avc", width, height, frameRate: fps },
      audio: { codec: "aac", numberOfChannels: voice.numberOfChannels, sampleRate: voice.sampleRate },
      fastStart: "in-memory",
      firstTimestampBehavior: "strict",
    });

    let encoderError: Error | null = null;
    const fail = (error: unknown) => {
      encoderError = error instanceof Error ? error : new Error("The export encoder failed.");
    };
    videoEncoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: fail,
    });
    const videoConfig: VideoEncoderConfig = {
      codec: "avc1.640033",
      width,
      height,
      bitrate: Math.round(Math.min(10_000_000, Math.max(2_500_000, width * height * 3))),
      framerate: fps,
      latencyMode: "realtime",
      avc: { format: "avc" },
    };
    if (!(await VideoEncoder.isConfigSupported(videoConfig)).supported) {
      videoConfig.codec = "avc1.42E01E";
      if (!(await VideoEncoder.isConfigSupported(videoConfig)).supported) throw new Error("This browser cannot save an MP4 file.");
    }
    videoEncoder.configure(videoConfig);

    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: fail,
    });
    const audioConfig: AudioEncoderConfig = {
      codec: "mp4a.40.2",
      numberOfChannels: voice.numberOfChannels,
      sampleRate: voice.sampleRate,
      bitrate: 128_000,
    };
    if (!(await AudioEncoder.isConfigSupported(audioConfig)).supported) throw new Error("This browser cannot save the voice into an MP4.");
    audioEncoder.configure(audioConfig);
    encodePcm(audioEncoder, voice, durationUs);
    if (encoderError) throw encoderError;
    await audioEncoder.flush();

    const drawn = useDesk.getState().strokes.filter((stroke) => stroke.clipId === take.clipId);
    let shown = Number.NaN;
    let lastPaintKey = "";
    for (let index = 0; index < frameCount; index += 1) {
      if (encoderError) throw encoderError;
      const wall = (index / fps) * 1000;
      const transport = transportAt(take.marks, wall);
      let plateDirty = false;
      if (!Number.isFinite(shown) || Math.abs(shown - transport.videoT) > 0.012) {
        await landFrame(video, transport.videoT);
        if (!video.seeking && video.readyState >= 2) {
          plateCtx.drawImage(video, 0, 0, width, height);
          plateDirty = true;
        }
        shown = transport.videoT;
      }
      const visible = drawn.filter((stroke) => strokeShown(stroke, transport.videoT, clipFps, wall, take.id));
      const paintKey = buildPaintKey(transport.view, visible, wall);
      if (plateDirty || paintKey !== lastPaintKey) {
        paintScene(scene, {
          strokes: visible,
          draft: null,
          revealWall: wall,
          clipId: take.clipId,
          background: plate,
          focus: transport.view && transport.view.z > 1.001 ? transport.view : undefined,
        });
        lastPaintKey = paintKey;
      }
      const frame = new VideoFrame(scene, { timestamp: index * frameDuration, duration: frameDuration });
      videoEncoder.encode(frame, { keyFrame: index % (fps * 2) === 0 });
      frame.close();
      await waitQueue(videoEncoder);
      onProgress?.(Math.min(0.99, (index + 1) / frameCount));
    }
    await videoEncoder.flush();
    if (encoderError) throw encoderError;
    muxer.finalize();
    const bytes = target.buffer;
    if (!bytes || bytes.byteLength < 1000) throw new Error("The export file was empty.");
    download(new Blob([bytes], { type: "video/mp4" }), fileName(clipName));
    onProgress?.(1);
  } finally {
    videoEncoder?.close();
    audioEncoder?.close();
    video.pause();
    video.removeAttribute("src");
    video.load();
    video.remove();
  }
}

function frameUs(fps: number) {
  return Math.round(1_000_000 / fps);
}
