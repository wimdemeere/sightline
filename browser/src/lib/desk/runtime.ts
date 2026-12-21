import type { Draft, Slot, TransportMark } from "@/lib/desk/types";

export const media: Record<Slot, HTMLVideoElement | null> = {
  primary: null,
  secondary: null,
};

export const session = {
  recording: false,
  t0: 0,
  marks: [] as TransportMark[],
  clipId: null as string | null,
  takeId: null as string | null,
};

export const playback = {
  driving: false,
  paused: false,
  revealWall: null as number | null,
};

export const draft: { current: Draft | null } = { current: null };

export const viewNow = { z: 1, x: 0.5, y: 0.5 };

export function setViewNow(z: number, x: number, y: number) {
  viewNow.z = z;
  viewNow.x = x;
  viewNow.y = y;
}

export const clock = {
  primary: 0,
  secondary: 0,
  primaryPlaying: false,
};

let version = 0;
const clockListeners = new Set<() => void>();

export function bumpClock() {
  version += 1;
  for (const listener of clockListeners) listener();
}

export function subscribeClock(listener: () => void) {
  clockListeners.add(listener);
  return () => clockListeners.delete(listener);
}

export function clockVersion() {
  return version;
}

let lastBump = 0;
export function bumpClockSoon() {
  const now = performance.now();
  if (now - lastBump < 80) return;
  lastBump = now;
  if (media.primary) clock.primary = media.primary.currentTime;
  if (media.secondary) clock.secondary = media.secondary.currentTime;
  bumpClock();
}

const painters = new Set<() => void>();

export function onRepaint(fn: () => void) {
  painters.add(fn);
  return () => {
    painters.delete(fn);
  };
}

export function requestRepaint() {
  for (const paint of painters) paint();
}

let looping = false;
let loopFrame = 0;
let follow: (() => void) | null = null;

export function setFollow(fn: (() => void) | null) {
  follow = fn;
}

function loopActive() {
  const primaryPlaying = !!media.primary && !media.primary.paused;
  const secondaryPlaying = !!media.secondary && !media.secondary.paused;
  return primaryPlaying || secondaryPlaying || session.recording || playback.driving || draft.current != null;
}

function loopStep() {
  requestRepaint();
  if (media.primary) clock.primary = media.primary.currentTime;
  if (media.secondary) clock.secondary = media.secondary.currentTime;
  bumpClockSoon();
  follow?.();
  if (loopActive()) loopFrame = requestAnimationFrame(loopStep);
  else looping = false;
}

export function ensureLoop() {
  if (looping) return;
  looping = true;
  loopFrame = requestAnimationFrame(loopStep);
}

export function sessionWall() {
  if (!session.recording) return null;
  return performance.now() - session.t0;
}

export function cancelLoop() {
  cancelAnimationFrame(loopFrame);
  looping = false;
}
