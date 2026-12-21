import { clamp, transportAt } from "@/lib/desk/geometry";
import { currentTakeToken, durationOf, nextTakeToken, stopTakePlayback, takeAudio } from "@/lib/desk/player";
import { ensureLoop, media, playback } from "@/lib/desk/runtime";
import { useDesk } from "@/lib/desk/store";
import { useEffect } from "react";

function apply(video: HTMLVideoElement | null, videoT: number, rate: number, playing: boolean) {
  if (!video) return;
  const limit = durationOf(video, videoT + 1);
  const target = clamp(videoT, 0, Math.max(0, limit - 0.001));
  if (video.playbackRate !== rate) video.playbackRate = rate;
  if (!playing) {
    if (!video.paused) video.pause();
    if (Math.abs((video.currentTime || 0) - target) > 0.045) video.currentTime = target;
    return;
  }
  if (video.paused) {
    if (Math.abs((video.currentTime || 0) - target) > 0.08) video.currentTime = target;
    void video.play().catch(() => undefined);
    return;
  }
  if (Math.abs((video.currentTime || 0) - target) > 0.15) video.currentTime = target;
}

export function TakeDriver() {
  const take = useDesk((state) => state.takes.find((item) => item.id === state.playingTakeId) ?? null);

  useEffect(() => {
    if (!take) return;
    const token = nextTakeToken();
    playback.driving = true;
    playback.paused = false;
    playback.revealWall = 0;
    const audio = new Audio(take.audioUrl);
    takeAudio.el = audio;
    const started = performance.now();
    let useAudio = false;
    let frame = 0;
    const tick = () => {
      if (token !== currentTakeToken()) return;
      if (playback.paused) {
        media.primary?.pause();
        media.secondary?.pause();
      } else {
        const wall = useAudio ? audio.currentTime * 1000 : performance.now() - started;
        playback.revealWall = wall;
        const transport = transportAt(take.marks, wall);
        apply(media.primary, transport.videoT, transport.rate, transport.playing);
        if (take.linked && take.sync && media.secondary) {
          apply(media.secondary, take.sync.s + (transport.videoT - take.sync.p), transport.rate, transport.playing);
        }
        if (wall >= take.durationMs + 120) {
          stopTakePlayback();
          return;
        }
      }
      ensureLoop();
      frame = requestAnimationFrame(tick);
    };
    void audio.play().then(
      () => {
        useAudio = true;
      },
      () => {
        useAudio = false;
      },
    );
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      audio.pause();
      if (takeAudio.el === audio) takeAudio.el = null;
      if (token === currentTakeToken()) {
        playback.driving = false;
        playback.revealWall = null;
        playback.paused = false;
      }
    };
  }, [take]);

  return null;
}
