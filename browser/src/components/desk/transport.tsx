import { Button } from "@/components/ui/button";
import { formatClock } from "@/lib/desk/geometry";
import { playingNow, seekPrimary, setPlaybackRate, stepFrames, togglePlay } from "@/lib/desk/player";
import { clock, clockVersion, subscribeClock } from "@/lib/desk/runtime";
import { useDesk } from "@/lib/desk/store";
import { RATES } from "@/lib/desk/types";
import { Pause, Play, SkipBack, SkipForward, Volume2, VolumeX } from "lucide-react";
import { useSyncExternalStore } from "react";

export function Transport() {
  useSyncExternalStore(subscribeClock, clockVersion, clockVersion);
  const rate = useDesk((state) => state.rate);
  const primary = useDesk((state) => state.clips.find((clip) => clip.id === state.primaryId) ?? null);
  const clipAudio = useDesk((state) => state.clipAudio);
  const setClipAudio = useDesk((state) => state.setClipAudio);
  const recording = useDesk((state) => state.recording);
  const playingTakeId = useDesk((state) => state.playingTakeId);
  const playing = playingNow();
  const time = clock.primary;

  return (
    <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-t border-line px-3 py-2">
      <Button variant="quiet" size="icon" aria-label={playing ? "Pause" : "Play"} onClick={togglePlay} disabled={!primary}>
        {playing ? <Pause className="size-5" /> : <Play className="size-5" />}
      </Button>
      <Button variant="ghost" size="icon" aria-label="Previous frame" onClick={() => stepFrames(-1)} disabled={!primary}>
        <SkipBack className="size-5" />
      </Button>
      <Button variant="ghost" size="icon" aria-label="Next frame" onClick={() => stepFrames(1)} disabled={!primary}>
        <SkipForward className="size-5" />
      </Button>
      <div className="flex items-center gap-1">
        {RATES.map((value) => (
          <Button
            key={value}
            size="sm"
            variant={rate === value ? "active" : "ghost"}
            aria-pressed={rate === value}
            disabled={!primary}
            onClick={() => setPlaybackRate(value)}
          >
            {value}×
          </Button>
        ))}
      </div>
      <p className="min-w-24 px-2 text-sm tabular-nums text-fg" aria-live="off">
        {formatClock(time)}
        <span className="text-muted"> / {formatClock(primary?.duration ?? 0)}</span>
      </p>
      <Button
        variant={clipAudio && !recording ? "active" : "ghost"}
        size="icon"
        aria-label={clipAudio ? "Mute clip audio" : "Play clip audio"}
        aria-pressed={clipAudio}
        disabled={!primary || recording}
        onClick={() => setClipAudio(!clipAudio)}
      >
        {clipAudio && !recording ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
      </Button>
      {playingTakeId ? <p className="text-sm text-accent">Playing voice note</p> : null}
      {recording ? (
        <p className="flex items-center gap-2 text-sm text-record">
          <span className="rec-dot size-2 rounded-full bg-record" aria-hidden />
          Voice and drawing
        </p>
      ) : null}
    </div>
  );
}

export function jumpBy(seconds: number) {
  seekPrimary(clock.primary + seconds);
}
