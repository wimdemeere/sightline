import { clamp } from "@/lib/desk/geometry";
import {
  bumpClock,
  clock,
  draft,
  ensureLoop,
  media,
  playback,
  requestRepaint,
  session,
  viewNow,
} from "@/lib/desk/runtime";
import { useDesk } from "@/lib/desk/store";
import type { Slot } from "@/lib/desk/types";

export const takeAudio: { el: HTMLAudioElement | null } = { el: null };
let takeToken = 0;

export function nextTakeToken() {
  takeToken += 1;
  return takeToken;
}

export function currentTakeToken() {
  return takeToken;
}

export function durationOf(video: HTMLVideoElement | null, fallback = 0) {
  if (video && Number.isFinite(video.duration) && video.duration > 0 && video.duration !== Infinity) return video.duration;
  return fallback;
}

export function stopTakePlayback() {
  takeToken += 1;
  playback.driving = false;
  playback.paused = false;
  playback.revealWall = null;
  takeAudio.el?.pause();
  takeAudio.el = null;
  if (useDesk.getState().playingTakeId) useDesk.getState().setPlayingTake(null);
  requestRepaint();
}

export function toggleTakePaused() {
  const audio = takeAudio.el;
  if (!audio) return;
  playback.paused = !playback.paused;
  if (playback.paused) {
    audio.pause();
    media.primary?.pause();
    media.secondary?.pause();
  } else {
    void audio.play().catch(() => undefined);
    ensureLoop();
  }
  bumpClock();
}

function logTransport(videoT?: number, force = false) {
  if (!session.recording || playback.driving) return;
  const video = media.primary;
  if (!video) return;
  const wall = performance.now() - session.t0;
  const view = { z: viewNow.z, x: viewNow.x, y: viewNow.y };
  const mark = {
    wall,
    videoT: videoT ?? video.currentTime ?? 0,
    rate: video.playbackRate || 1,
    playing: !video.paused,
    view,
  };
  const last = session.marks.at(-1);
  const viewChanged =
    !last?.view || Math.abs(last.view.z - view.z) > 0.02 || Math.abs(last.view.x - view.x) > 0.004 || Math.abs(last.view.y - view.y) > 0.004;
  const moved =
    force ||
    !last ||
    Math.abs(last.videoT - mark.videoT) >= 0.015 ||
    last.playing !== mark.playing ||
    last.rate !== mark.rate ||
    viewChanged;
  if (!moved) return;
  if (
    !force &&
    last &&
    !viewChanged &&
    wall - last.wall < 40 &&
    Math.abs(last.videoT - mark.videoT) < 0.015 &&
    last.playing === mark.playing &&
    last.rate === mark.rate
  ) {
    return;
  }
  session.marks.push(mark);
}

export function noteTransport(slot: Slot) {
  if (slot === "primary") logTransport();
}

export function followSecondary() {
  if (session.recording && !playback.driving && media.primary && !media.primary.paused) {
    const last = session.marks.at(-1);
    const wall = performance.now() - session.t0;
    if (!last || wall - last.wall >= 300) logTransport(undefined, true);
  }
  const { linked, sync } = useDesk.getState();
  const primary = media.primary;
  const secondary = media.secondary;
  if (!linked || !sync || !primary || !secondary || playback.driving || secondary.ended) return;
  const limit = durationOf(secondary, Number.POSITIVE_INFINITY);
  const target = clamp(sync.s + (primary.currentTime - sync.p), 0, limit === Number.POSITIVE_INFINITY ? 1e9 : Math.max(0, limit - 0.001));
  if (Math.abs(secondary.currentTime - target) > 0.05) secondary.currentTime = target;
  if (secondary.playbackRate !== primary.playbackRate) secondary.playbackRate = primary.playbackRate;
  if (primary.paused) {
    if (!secondary.paused) secondary.pause();
  } else if (secondary.paused) {
    void secondary.play().catch(() => undefined);
  }
}

export function seekPrimary(time: number) {
  if (playback.driving) stopTakePlayback();
  const video = media.primary;
  if (!video) return;
  const clip = useDesk.getState().clips.find((item) => item.id === useDesk.getState().primaryId);
  const limit = durationOf(video, clip?.duration ?? time);
  const next = clamp(time, 0, Math.max(0, limit - 0.001));
  const prev = video.currentTime || 0;
  video.currentTime = next;
  const state = useDesk.getState();
  if (state.linked && media.secondary) {
    const secondaryLimit = durationOf(media.secondary, next);
    const base = state.sync ? state.sync.s + (next - state.sync.p) : (media.secondary.currentTime || 0) + (next - prev);
    const secondaryNext = clamp(base, 0, Math.max(0, secondaryLimit - 0.001));
    media.secondary.currentTime = secondaryNext;
    state.setSync({ p: next, s: secondaryNext });
  }
  clock.primary = next;
  bumpClock();
  logTransport(next);
  ensureLoop();
  requestRepaint();
}

export function seekSecondary(time: number) {
  const video = media.secondary;
  if (!video) return;
  const limit = durationOf(video, time);
  const next = clamp(time, 0, Math.max(0, limit - 0.001));
  video.pause();
  video.currentTime = next;
  const state = useDesk.getState();
  if (state.linked && media.primary) state.setSync({ p: media.primary.currentTime || 0, s: next });
  clock.secondary = next;
  bumpClock();
  requestRepaint();
}

export function stepFrames(frames: number) {
  if (playback.driving) stopTakePlayback();
  const video = media.primary;
  const clip = useDesk.getState().clips.find((item) => item.id === useDesk.getState().primaryId);
  if (!video || !clip) return;
  video.pause();
  const frame = 1 / Math.max(clip.fps, 1);
  seekPrimary((video.currentTime || 0) + frames * frame);
}

export function togglePlay() {
  if (useDesk.getState().playingTakeId) {
    toggleTakePaused();
    return;
  }
  const video = media.primary;
  if (!video) return;
  if (video.paused) {
    void video.play().catch(() => undefined);
    if (useDesk.getState().linked) void media.secondary?.play().catch(() => undefined);
  } else {
    video.pause();
    if (useDesk.getState().linked) media.secondary?.pause();
  }
  ensureLoop();
}

export function setPlaybackRate(rate: number) {
  if (media.primary) media.primary.playbackRate = rate;
  if (useDesk.getState().linked && media.secondary) media.secondary.playbackRate = rate;
  useDesk.getState().setRate(rate);
  logTransport();
}

export function toggleLink() {
  const state = useDesk.getState();
  if (!state.secondaryId) return;
  if (state.linked) {
    state.setLinked(false, null);
    return;
  }
  state.setLinked(true, {
    p: media.primary?.currentTime || 0,
    s: media.secondary?.currentTime || 0,
  });
  if (media.primary && media.secondary) media.secondary.playbackRate = media.primary.playbackRate;
}

let recorder: MediaRecorder | null = null;
let recordStream: MediaStream | null = null;
let chunks: Blob[] = [];

let stopping = false;

function finishRecording() {
  recordStream?.getTracks().forEach((track) => track.stop());
  recordStream = null;
  recorder = null;
  chunks = [];
  session.recording = false;
  session.marks = [];
  session.clipId = null;
  session.takeId = null;
  useDesk.getState().setRecording(false);
  requestRepaint();
}

export async function toggleRecording() {
  if (session.recording || stopping) {
    await stopRecording();
    return;
  }
  // Refuse to start a new recording while an export is in flight.
  const exportStatus = (await import("@/lib/desk/export-take")).getExportStatus();
  if (exportStatus.takeId) {
    useDesk.getState().setMicMessage("Finish or cancel the current export before recording.");
    return;
  }
  const state = useDesk.getState();
  if (!state.primaryId || !media.primary) {
    state.setMicMessage("Import a clip before recording a voice note.");
    return;
  }
  if (playback.driving) stopTakePlayback();
  try {
    recordStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    });
  } catch {
    useDesk.getState().setMicMessage("Allow the microphone to record a voice note.");
    return;
  }
  chunks = [];
  const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
  recorder = new MediaRecorder(recordStream, mime ? { mimeType: mime } : undefined);
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  const video = media.primary;
  session.recording = true;
  session.t0 = performance.now();
  session.clipId = state.primaryId;
  session.takeId = crypto.randomUUID();
  session.marks = [
    {
      wall: 0,
      videoT: video?.currentTime || 0,
      rate: video?.playbackRate || state.rate,
      playing: !!video && !video.paused,
      view: { z: viewNow.z, x: viewNow.x, y: viewNow.y },
    },
  ];
  draft.current = null;
  recorder.start(200);
  useDesk.getState().setRecording(true);
  useDesk.getState().setMicMessage(null);
  ensureLoop();
}

function stopRecording() {
  if (stopping) return Promise.resolve();
  const rec = recorder;
  if (!rec || rec.state === "inactive") {
    finishRecording();
    return Promise.resolve();
  }
  stopping = true;
  // Snapshot before the async onstop so a second toggle cannot race the clear.
  const marks = session.marks.slice();
  const clipId = session.clipId;
  const takeId = session.takeId || crypto.randomUUID();
  const t0 = session.t0;
  return new Promise<void>((resolve) => {
    rec.onstop = () => {
      try {
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        const current = useDesk.getState();
        if (blob.size > 0 && clipId) {
          current.addTake(
            {
              id: takeId,
              clipId,
              audioUrl: URL.createObjectURL(blob),
              marks,
              durationMs: Math.max(0, performance.now() - t0),
              createdAt: Date.now(),
              linked: current.linked,
              sync: current.sync,
              secondaryId: current.secondaryId,
            },
            blob,
          );
        }
      } finally {
        finishRecording();
        stopping = false;
        resolve();
      }
    };
    try {
      rec.stop();
    } catch {
      finishRecording();
      stopping = false;
      resolve();
    }
  });
}

export function playingNow() {
  if (useDesk.getState().playingTakeId) return !playback.paused;
  return !!media.primary && !media.primary.paused;
}

export function activeRevealWall() {
  return playback.driving ? playback.revealWall : null;
}
