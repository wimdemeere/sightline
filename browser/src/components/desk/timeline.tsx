import { formatClock } from "@/lib/desk/geometry";
import { seekPrimary } from "@/lib/desk/player";
import { clock, clockVersion, subscribeClock } from "@/lib/desk/runtime";
import { useDesk } from "@/lib/desk/store";
import { useRef } from "react";
import { useSyncExternalStore } from "react";

export function Timeline() {
  useSyncExternalStore(subscribeClock, clockVersion, clockVersion);
  const trackRef = useRef<HTMLDivElement>(null);
  const primaryId = useDesk((state) => state.primaryId);
  const primary = useDesk((state) => state.clips.find((clip) => clip.id === primaryId) ?? null);
  const allBookmarks = useDesk((state) => state.bookmarks);
  const bookmarks = allBookmarks.filter((mark) => mark.clipId === primaryId);
  const duration = primary?.duration || 0;
  const ratio = duration > 0 ? Math.min(1, clock.primary / duration) : 0;

  function seekAt(clientX: number) {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || duration <= 0) return;
    const next = ((clientX - rect.left) / rect.width) * duration;
    seekPrimary(next);
  }

  return (
    <div className="shrink-0 border-t border-line px-3 py-3">
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Timeline"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration * 100)}
        aria-valuenow={Math.round(clock.primary * 100)}
        aria-valuetext={formatClock(clock.primary)}
        className="relative h-8 cursor-pointer rounded-md bg-surface-2"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          seekAt(event.clientX);
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) seekAt(event.clientX);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") seekPrimary(clock.primary - 1 / (primary?.fps || 30));
          if (event.key === "ArrowRight") seekPrimary(clock.primary + 1 / (primary?.fps || 30));
        }}
      >
        <div className="absolute inset-y-0 left-0 rounded-md bg-accent/25" style={{ width: `${ratio * 100}%` }} />
        <div className="absolute inset-y-1 w-0.5 bg-accent" style={{ left: `calc(${ratio * 100}% - 1px)` }} />
        {bookmarks.map((mark) => (
          <button
            key={mark.id}
            type="button"
            className="absolute top-0 h-full w-4 -translate-x-1/2"
            style={{ left: `${duration > 0 ? (mark.t / duration) * 100 : 0}%` }}
            aria-label={`${mark.label}, ${formatClock(mark.t)}`}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => seekPrimary(mark.t)}
          >
            <span className="mx-auto block h-full w-0.5 bg-fg" />
          </button>
        ))}
      </div>
    </div>
  );
}
