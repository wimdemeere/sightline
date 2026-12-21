import { Button } from "@/components/ui/button";
import { clamp, contentBox, moveRect, normPoint, rectBounds, rectHandleAt, resizeRect, snapFps, strokeHits, strokeShown } from "@/lib/desk/geometry";
import type { RectHandle } from "@/lib/desk/geometry";
import { paintScene } from "@/lib/desk/paint";
import { activeRevealWall, noteTransport, stopTakePlayback } from "@/lib/desk/player";
import { draft, ensureLoop, media, onRepaint, playback, requestRepaint, session, sessionWall, setViewNow, viewNow } from "@/lib/desk/runtime";
import { useDesk } from "@/lib/desk/store";
import type { Clip, PenId, PenSize, Point } from "@/lib/desk/types";
import { Minus, Move, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

function useClip(id: string | null) {
  return useDesk((state) => state.clips.find((clip) => clip.id === id) ?? null);
}

function currentTakeId(state: ReturnType<typeof useDesk.getState>, clipId: string) {
  if (state.playingTakeId) return state.playingTakeId;
  if (session.recording) return session.takeId;
  const latest = state.takes.filter((take) => take.clipId === clipId).at(-1);
  return latest?.id ?? null;
}

export function Stage({
  busy,
  onImport,
  onPractice,
}: {
  busy: boolean;
  onImport: () => void;
  onPractice: () => void;
}) {
  const primaryId = useDesk((state) => state.primaryId);
  const primary = useClip(primaryId);
  const ready = useDesk((state) => state.ready);

  if (!primary) {
    return (
      <div className="flex h-full items-center justify-center px-6">
        <div className="max-w-md text-center">
          <h2 className="text-2xl font-semibold tracking-tight">Review a clip</h2>
          <p className="mt-2 text-pretty text-muted">
            Slow it down, step a frame, draw the angle, and talk over the picture.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            <Button variant="solid" onClick={onImport} disabled={!ready || busy}>
              Import a video
            </Button>
            <Button variant="quiet" onClick={onPractice} disabled={!ready || busy}>
              {busy ? "Preparing…" : "Practice clip"}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full min-h-0">
      <Film clip={primary} />
    </div>
  );
}

function Film({ clip }: { clip: Clip }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLInputElement>(null);
  const textLock = useRef(false);
  const textDraftRef = useRef<{ point: Point; value: string } | null>(null);
  const openedAt = useRef(0);
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const viewDrag = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const selectedRef = useRef<string | null>(null);
  const adjustRef = useRef<{ id: string; mode: RectHandle; origin: Point; beforePoints: Point[] } | null>(null);
  const zoomAtRef = useRef<(nextZoom: number, clientX: number, clientY: number) => void>(() => undefined);
  const [textDraft, setTextDraft] = useState<{ point: Point; value: string } | null>(null);
  const [box, setBox] = useState({ left: 0, top: 0, width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [movingView, setMovingView] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const clipAudio = useDesk((state) => state.clipAudio);
  const recording = useDesk((state) => state.recording);
  const tool = useDesk((state) => state.tool);
  textDraftRef.current = textDraft;
  selectedRef.current = selectedId;

  function setView(nextZoom: number, nextPan: { x: number; y: number }) {
    const frame = frameRef.current;
    const z = clamp(nextZoom, 1, 6);
    let next = { x: 0, y: 0 };
    if (frame && z > 1) {
      const minX = frame.clientWidth - frame.clientWidth * z;
      const minY = frame.clientHeight - frame.clientHeight * z;
      next = { x: clamp(nextPan.x, minX, 0), y: clamp(nextPan.y, minY, 0) };
    }
    zoomRef.current = z;
    panRef.current = next;
    setZoom(z);
    setPan(next);
    if (z === 1) setMovingView(false);
  }

  function zoomAt(nextZoom: number, clientX: number, clientY: number) {
    const frame = frameRef.current;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const current = zoomRef.current;
    const origin = panRef.current;
    const z = clamp(nextZoom, 1, 6);
    const ux = (x - origin.x) / current;
    const uy = (y - origin.y) / current;
    setView(z, { x: x - ux * z, y: y - uy * z });
  }

  function zoomBy(factor: number) {
    const frame = frameRef.current;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    zoomAt(zoomRef.current * factor, rect.left + rect.width / 2, rect.top + rect.height / 2);
  }

  zoomAtRef.current = zoomAt;

  function publishView() {
    const frame = frameRef.current;
    const z = zoomRef.current;
    const origin = panRef.current;
    let x = 0.5;
    let y = 0.5;
    if (frame && box.width > 1 && box.height > 1) {
      const vx = (frame.clientWidth / 2 - origin.x) / Math.max(z, 0.001);
      const vy = (frame.clientHeight / 2 - origin.y) / Math.max(z, 0.001);
      x = clamp((vx - box.left) / box.width, 0, 1);
      y = clamp((vy - box.top) / box.height, 0, 1);
    }
    const changed = Math.abs(viewNow.z - z) > 0.02 || Math.abs(viewNow.x - x) > 0.004 || Math.abs(viewNow.y - y) > 0.004;
    setViewNow(z, x, y);
    if (changed && session.recording) noteTransport("primary");
  }

  useEffect(() => {
    publishView();
  }, [zoom, pan.x, pan.y, box.left, box.top, box.width, box.height, clip.id]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || typeof video.requestVideoFrameCallback !== "function") return;
    media.primary = video;
    video.playbackRate = useDesk.getState().rate;
    return () => {
      if (media.primary === video) media.primary = null;
    };
  }, [clip.id]);

  useEffect(() => {
    const frame = frameRef.current;
    const view = viewRef.current;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!frame || !view || !video || !canvas) return;

    const layout = () => {
      const width = view.clientWidth;
      const height = view.clientHeight;
      const next = contentBox(video.videoWidth, video.videoHeight, new DOMRect(0, 0, width, height), new DOMRect(0, 0, width, height));
      setBox(next);
      canvas.style.left = `${next.left}px`;
      canvas.style.top = `${next.top}px`;
      canvas.style.width = `${next.width}px`;
      canvas.style.height = `${next.height}px`;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const bitmapWidth = Math.max(1, Math.round(next.width * dpr));
      const bitmapHeight = Math.max(1, Math.round(next.height * dpr));
      if (canvas.width !== bitmapWidth) canvas.width = bitmapWidth;
      if (canvas.height !== bitmapHeight) canvas.height = bitmapHeight;
      requestRepaint();
    };

    layout();
    const observer = new ResizeObserver(layout);
    observer.observe(frame);
    video.addEventListener("loadedmetadata", layout);
    return () => {
      observer.disconnect();
      video.removeEventListener("loadedmetadata", layout);
    };
  }, [clip.id]);

  useEffect(() => {
    setView(1, { x: 0, y: 0 });
    setSelectedId(null);
  }, [clip.id]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.08 : 1 / 1.08;
      zoomAtRef.current(zoomRef.current * factor, event.clientX, event.clientY);
    };
    frame.addEventListener("wheel", onWheel, { passive: false });
    return () => frame.removeEventListener("wheel", onWheel);
  }, [clip.id]);

  useEffect(() => {
    // Cancel an open text draft when the tool changes or the clip switches.
    if (tool !== "text") {
      if (textDraft) {
        textDraftRef.current = null;
        setTextDraft(null);
      }
    }
  }, [tool, clip.id]);

  useEffect(() => {
    if (!textDraft) return;
    const frame = requestAnimationFrame(() => textRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [textDraft?.point.x, textDraft?.point.y]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;
    const paint = () => {
      const state = useDesk.getState();
      const time = video.currentTime || 0;
      const reveal = activeRevealWall();
      const activeTakeId = currentTakeId(state, clip.id);
      const strokes = state.strokes.filter((stroke) => stroke.clipId === clip.id && strokeShown(stroke, time, clip.fps, reveal, activeTakeId));
      paintScene(canvas, {
        strokes,
        draft: draft.current,
        revealWall: reveal,
        clipId: clip.id,
      });
      const live = textDraftRef.current;
      if (!live?.value) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const dpr = canvas.width / Math.max(1, canvas.clientWidth);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const pen = useDesk.getState().pen;
      const colors = { amber: "#ffe14a", chalk: "#f4f0e6", red: "#ff3b30", blue: "#3da5ff" };
      const unit = Math.max(1, canvas.clientWidth) / 720;
      const fontSize = Math.max(12, Math.max(16, useDesk.getState().penSize * 6) * unit);
      ctx.fillStyle = colors[pen];
      ctx.font = `600 ${fontSize}px Instrument Sans, sans-serif`;
      ctx.fillText(live.value, live.point.x * canvas.clientWidth, live.point.y * canvas.clientHeight);
    };
    const paintWithHandles = () => {
      paint();
      if (useDesk.getState().tool !== "rect" || !selectedRef.current) return;
      const selected = useDesk.getState().strokes.find((stroke) => stroke.id === selectedRef.current && stroke.clipId === clip.id);
      const time = video.currentTime || 0;
      if (!selected || !strokeShown(selected, time, clip.fps, activeRevealWall(), currentTakeId(useDesk.getState(), clip.id))) return;
      const bounds = rectBounds(selected.points);
      const ctx = canvas.getContext("2d");
      if (!bounds || !ctx) return;
      const dpr = canvas.width / Math.max(1, canvas.clientWidth);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const corners = [
        { x: bounds.x, y: bounds.y },
        { x: bounds.x + bounds.w, y: bounds.y },
        { x: bounds.x, y: bounds.y + bounds.h },
        { x: bounds.x + bounds.w, y: bounds.y + bounds.h },
      ];
      ctx.lineWidth = 1;
      ctx.fillStyle = "#f4f0e6";
      ctx.strokeStyle = "#141311";
      for (const corner of corners) {
        const x = corner.x * canvas.clientWidth - 5;
        const y = corner.y * canvas.clientHeight - 5;
        ctx.fillRect(x, y, 10, 10);
        ctx.strokeRect(x, y, 10, 10);
      }
    };
    paintWithHandles();
    return onRepaint(paintWithHandles);
  }, [clip.id, clip.fps]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let last = -1;
    const deltas: number[] = [];
    let stopped = false;
    const onFrame: VideoFrameRequestCallback = (_now, meta) => {
      if (stopped) return;
      if (last >= 0) {
        const delta = meta.mediaTime - last;
        if (delta > 0.008 && delta < 0.08) deltas.push(delta);
      }
      last = meta.mediaTime;
      if (deltas.length < 10) {
        video.requestVideoFrameCallback(onFrame);
        return;
      }
      const average = deltas.reduce((sum, value) => sum + value, 0) / deltas.length;
      const fps = snapFps(1 / average);
      const current = useDesk.getState().clips.find((item) => item.id === clip.id);
      if (current && Math.abs(current.fps - fps) >= 1) useDesk.getState().setFps(clip.id, fps);
    };
    video.requestVideoFrameCallback(onFrame);
    return () => {
      stopped = true;
    };
  }, [clip.id]);

  function eventPoint(event: React.PointerEvent<HTMLCanvasElement>) {
    return normPoint(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect());
  }

  function commitDraft() {
    const current = draft.current;
    draft.current = null;
    if (!current || current.clipId !== clip.id) {
      requestRepaint();
      return;
    }
    if (current.tool !== "freehand" && current.points.length < 2) {
      requestRepaint();
      return;
    }
    const state = useDesk.getState();
    const wallStart = current.pointWalls[0] ?? null;
    const wallEndRaw = sessionWall();
    const wallEnd = wallStart != null && wallEndRaw != null ? Math.max(wallStart, wallEndRaw) : wallEndRaw;
    const id = crypto.randomUUID();
    state.addStroke({
      id,
      clipId: clip.id,
      t: videoRef.current?.currentTime || 0,
      tool: current.tool,
      pen: current.pen,
      size: current.size,
      hold: session.recording ? "keep" : state.hold,
      points: current.points,
      wallStart,
      wallEnd: wallStart == null ? null : wallEnd,
      pointWalls: current.pointWalls.length ? current.pointWalls : null,
      takeId: session.recording ? session.takeId : null,
      wallErased: null,
    });
    if (current.tool === "rect") setSelectedId(id);
  }

  function eraseAt(point: Point) {
    const state = useDesk.getState();
    const time = videoRef.current?.currentTime || 0;
    const reveal = activeRevealWall();
    const hit = [...state.strokes]
      .reverse()
      .find((stroke) => stroke.clipId === clip.id && strokeShown(stroke, time, clip.fps, reveal, currentTakeId(state, clip.id)) && strokeHits(stroke, point, 0.03));
    if (hit) {
      state.removeStroke(hit.id);
      if (hit.id === selectedRef.current) setSelectedId(null);
    }
  }

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (playback.driving) stopTakePlayback();
    if (movingView && zoomRef.current > 1) {
      viewDrag.current = { x: event.clientX, y: event.clientY, panX: panRef.current.x, panY: panRef.current.y };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    const point = eventPoint(event);
    if (!point) return;
    const state = useDesk.getState();
    if (state.tool === "rect") {
      const canvas = event.currentTarget;
      const hx = Math.max(0.02, 14 / Math.max(1, canvas.clientWidth));
      const hy = Math.max(0.02, 14 / Math.max(1, canvas.clientHeight));
      const time = videoRef.current?.currentTime || 0;
      const reveal = activeRevealWall();
      const visible = state.strokes.filter(
        (stroke) => stroke.clipId === clip.id && stroke.tool === "rect" && strokeShown(stroke, time, clip.fps, reveal, currentTakeId(state, clip.id)),
      );
      const selected = visible.find((stroke) => stroke.id === selectedRef.current);
      const selectedMode = selected ? rectHandleAt(selected.points, point, hx, hy) : null;
      const under = selectedMode && selected ? selected : [...visible].reverse().find((stroke) => rectHandleAt(stroke.points, point, hx, hy));
      const mode = under ? rectHandleAt(under.points, point, hx, hy) : null;
      if (under && mode) {
        setSelectedId(under.id);
        adjustRef.current = { id: under.id, mode, origin: point, beforePoints: under.points.map((item) => ({ ...item })) };
        event.currentTarget.setPointerCapture(event.pointerId);
        return;
      }
      setSelectedId(null);
    }
    if (state.tool === "eraser") {
      eraseAt(point);
      return;
    }
    if (state.tool === "text") {
      event.preventDefault();
      openedAt.current = performance.now();
      const existing = textDraftRef.current;
      if (existing?.value.trim()) stampText(existing);
      textLock.current = false;
      const next = { point, value: "" };
      textDraftRef.current = next;
      setTextDraft(next);
      return;
    }
    if (state.tool === "angle") {
      placeAngle(point, state.pen, state.penSize);
      return;
    }
    const wall = sessionWall();
    draft.current = {
      clipId: clip.id,
      tool: state.tool,
      pen: state.pen,
      size: state.penSize,
      points: [point],
      pointWalls: wall == null ? [] : [wall],
      cursor: point,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    ensureLoop();
    requestRepaint();
  }

  function placeAngle(point: Point, pen: PenId, size: PenSize) {
    const state = useDesk.getState();
    const wall = sessionWall();
    const current = draft.current;
    if (!current || current.tool !== "angle" || current.clipId !== clip.id) {
      draft.current = {
        clipId: clip.id,
        tool: "angle",
        pen,
        size,
        points: [point],
        pointWalls: wall == null ? [] : [wall],
        cursor: null,
      };
      requestRepaint();
      return;
    }
    current.points = [...current.points, point];
    if (wall != null) current.pointWalls = [...current.pointWalls, wall];
    if (current.points.length < 3) {
      requestRepaint();
      return;
    }
    const wallStart = current.pointWalls[0] ?? null;
    const wallEnd = wallStart != null && wall != null ? Math.max(wallStart, wall) : wall;
    state.addStroke({
      id: crypto.randomUUID(),
      clipId: clip.id,
      t: videoRef.current?.currentTime || 0,
      tool: "angle",
      pen: current.pen,
      size: current.size,
      hold: session.recording ? "keep" : state.hold,
      points: current.points,
      wallStart,
      wallEnd: wallStart == null ? null : wallEnd,
      pointWalls: current.pointWalls.length ? current.pointWalls : null,
      takeId: session.recording ? session.takeId : null,
      wallErased: null,
    });
    draft.current = null;
  }

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (viewDrag.current) {
      const drag = viewDrag.current;
      setView(zoomRef.current, { x: drag.panX + event.clientX - drag.x, y: drag.panY + event.clientY - drag.y });
      return;
    }
    const adjust = adjustRef.current;
    if (adjust) {
      const point = eventPoint(event);
      if (!point) return;
      const points =
        adjust.mode === "move"
          ? moveRect(adjust.beforePoints, point.x - adjust.origin.x, point.y - adjust.origin.y)
          : resizeRect(adjust.beforePoints, adjust.mode, point);
      useDesk.getState().moveStroke(adjust.id, points);
      return;
    }
    const current = draft.current;
    if (!current || current.clipId !== clip.id) return;
    const point = eventPoint(event);
    if (!point) return;
    if (current.tool === "angle") {
      current.cursor = point;
      requestRepaint();
      return;
    }
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const wall = sessionWall();
    if (current.tool === "freehand") {
      const last = current.points.at(-1);
      if (last && Math.hypot(last.x - point.x, last.y - point.y) < 0.002) return;
      current.points = [...current.points, point];
      if (wall != null) current.pointWalls = [...current.pointWalls, wall];
    } else {
      current.points = [current.points[0], point];
      if (wall != null) current.pointWalls = [current.pointWalls[0] ?? wall, wall];
    }
    requestRepaint();
  }

  function stampText(draftText: { point: Point; value: string } | null) {
    const value = draftText?.value.trim();
    if (!draftText || !value) return;
    const state = useDesk.getState();
    const wall = sessionWall();
    state.addStroke({
      id: crypto.randomUUID(),
      clipId: clip.id,
      t: videoRef.current?.currentTime || 0,
      tool: "text",
      pen: state.pen,
      size: state.penSize,
      hold: session.recording ? "keep" : state.hold,
      points: [draftText.point],
      text: value,
      wallStart: wall,
      wallEnd: wall,
      pointWalls: null,
      takeId: session.recording ? session.takeId : null,
      wallErased: null,
    });
  }

  function commitText() {
    if (textLock.current) return;
    textLock.current = true;
    const draftText = textDraftRef.current;
    textDraftRef.current = null;
    setTextDraft(null);
    stampText(draftText);
    requestRepaint();
  }

  return (
    <div ref={frameRef} className="relative h-full min-h-0 overflow-hidden bg-bg">
      <div
        ref={viewRef}
        className="absolute inset-0"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: "0 0" }}
      >
      <video
        ref={videoRef}
        className="h-full w-full object-contain"
        src={clip.url}
        playsInline
        preload="auto"
        muted={!clipAudio || recording}
        onPlay={() => {
          noteTransport("primary");
          ensureLoop();
        }}
        onPause={() => noteTransport("primary")}
        onSeeked={() => {
          noteTransport("primary");
          requestRepaint();
        }}
        onRateChange={() => noteTransport("primary")}
      />
      <canvas
        ref={canvasRef}
        className="absolute z-10 touch-none"
        style={{ cursor: movingView ? "grab" : undefined }}
        aria-label={movingView ? "Move the zoomed video" : tool === "eraser" ? "Erase marks" : "Draw on the video"}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => {
          if (viewDrag.current) {
            viewDrag.current = null;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
            return;
          }
          if (adjustRef.current) {
            const adjust = adjustRef.current;
            adjustRef.current = null;
            const current = useDesk.getState().strokes.find((stroke) => stroke.id === adjust.id);
            if (current) useDesk.getState().commitStrokeReplace({ ...current, points: adjust.beforePoints });
            if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
            return;
          }
          if (draft.current?.tool === "angle") return;
          if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
          commitDraft();
        }}
        onPointerCancel={() => {
          if (viewDrag.current) {
            viewDrag.current = null;
            return;
          }
          if (adjustRef.current) {
            const adjust = adjustRef.current;
            adjustRef.current = null;
            useDesk.getState().moveStroke(adjust.id, adjust.beforePoints);
            return;
          }
          draft.current = null;
          requestRepaint();
        }}
      />
      </div>
      {textDraft ? (
        <input
          ref={textRef}
          className="absolute z-30 h-11 w-44 rounded-md border border-accent bg-surface px-2 text-sm text-fg shadow-lg"
          style={{
            left: Math.max(8, Math.min(pan.x + (box.left + textDraft.point.x * box.width) * zoom, (frameRef.current?.clientWidth ?? 400) - 184)),
            top: Math.max(8, Math.min(pan.y + (box.top + textDraft.point.y * box.height) * zoom, (frameRef.current?.clientHeight ?? 300) - 52)),
          }}
          placeholder="Type, then Enter"
          aria-label="Text mark"
          value={textDraft.value}
          onPointerDown={(event) => event.stopPropagation()}
          onChange={(event) => {
            const next = { ...textDraft, value: event.target.value };
            textDraftRef.current = next;
            setTextDraft(next);
            requestRepaint();
          }}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter") {
              event.preventDefault();
              commitText();
            }
            if (event.key === "Escape") {
              event.preventDefault();
              textLock.current = true;
              textDraftRef.current = null;
              setTextDraft(null);
              requestRepaint();
            }
          }}
          onBlur={() => {
            const generation = openedAt.current;
            window.setTimeout(() => {
              if (openedAt.current !== generation) return;
              if (performance.now() - generation < 300) {
                textRef.current?.focus();
                return;
              }
              if (document.activeElement === textRef.current) return;
              commitText();
            }, 0);
          }}
        />
      ) : null}
      <div className="absolute right-3 bottom-3 z-20 flex items-center gap-1 rounded-md bg-bg/80 p-1">
        <Button size="icon" variant="ghost" aria-label="Zoom out" title="Zoom out" onClick={() => zoomBy(1 / 1.25)}>
          <Minus className="size-4" />
        </Button>
        <button
          type="button"
          className="min-w-14 rounded-md px-1 text-sm tabular-nums text-fg"
          aria-label="Reset zoom"
          title="Reset zoom"
          onClick={() => setView(1, { x: 0, y: 0 })}
        >
          {Math.round(zoom * 100)}%
        </button>
        <Button size="icon" variant="ghost" aria-label="Zoom in" title="Zoom in" onClick={() => zoomBy(1.25)}>
          <Plus className="size-4" />
        </Button>
        <Button
          size="icon"
          variant={movingView ? "active" : "ghost"}
          aria-label="Move the zoomed video"
          aria-pressed={movingView}
          title="Drag the video"
          onClick={() => setMovingView((value) => !value)}
        >
          <Move className="size-4" />
        </Button>
      </div>
      <p className="pointer-events-none absolute bottom-3 left-3 z-20 max-w-[40%] truncate rounded-md bg-bg/75 px-2 py-1 text-xs text-muted">
        {clip.name}
      </p>
    </div>
  );
}
