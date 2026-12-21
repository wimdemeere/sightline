import type { Point, Stroke, TransportMark } from "@/lib/desk/types";

export function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

export function formatClock(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const cs = Math.min(99, Math.floor((seconds - Math.floor(seconds)) * 100));
  return `${m}:${s.toString().padStart(2, "0")}.${cs.toString().padStart(2, "0")}`;
}

/** Interior angle at `vertex`, in degrees, 0–180. */
export function angleDeg(a: Point, vertex: Point, c: Point) {
  const v1x = a.x - vertex.x;
  const v1y = a.y - vertex.y;
  const v2x = c.x - vertex.x;
  const v2y = c.y - vertex.y;
  const m1 = Math.hypot(v1x, v1y);
  const m2 = Math.hypot(v2x, v2y);
  if (m1 < 1e-6 || m2 < 1e-6) return 0;
  const cos = clamp((v1x * v2x + v1y * v2y) / (m1 * m2), -1, 1);
  return Math.round((Math.acos(cos) * 180) / Math.PI);
}

export function transportAt(marks: TransportMark[], wall: number) {
  if (marks.length === 0) return { videoT: 0, rate: 1, playing: false };
  let index = 0;
  for (let i = 0; i < marks.length; i += 1) {
    if (marks[i].wall <= wall) index = i;
    else break;
  }
  const mark = marks[index];
  const view = mark.view;
  if (!mark.playing) return { videoT: mark.videoT, rate: mark.rate, playing: false, view };
  const dt = Math.max(0, wall - mark.wall) / 1000;
  return { videoT: mark.videoT + dt * mark.rate, rate: mark.rate, playing: true, view };
}

/** Where the full video sits on the export when the recording was zoomed. */
export function frameFocus(view: { z: number; x: number; y: number } | undefined, width: number, height: number) {
  const z = !view || view.z <= 1.001 ? 1 : view.z;
  const x = view?.x ?? 0.5;
  const y = view?.y ?? 0.5;
  const w = width * z;
  const h = height * z;
  return { x: width / 2 - x * w, y: height / 2 - y * h, w, h };
}

export function strokeShown(
  stroke: Stroke,
  time: number,
  fps: number,
  revealWall: number | null,
  takeId?: string | null,
) {
  if (takeId != null && stroke.takeId != null && stroke.takeId !== takeId) return false;
  if (revealWall == null) {
    if (stroke.wallErased != null) return false;
  } else if (stroke.wallErased != null && revealWall >= stroke.wallErased) {
    return false;
  }
  if (revealWall != null && stroke.wallStart != null) return revealWall >= stroke.wallStart - 1;
  if (stroke.hold === "keep") return time + 0.001 >= stroke.t;
  // Half a frame, with a small floor so low-fps clips still catch the stroke.
  const span = Math.max(0.5 / Math.max(fps, 1), 0.02);
  return Math.abs(time - stroke.t) <= span;
}

export function visiblePoints(stroke: Stroke, revealWall: number | null): Point[] {
  if (revealWall == null || stroke.wallStart == null) return stroke.points;
  if (revealWall < stroke.wallStart) return [];
  const end = stroke.wallEnd ?? stroke.wallStart;
  if (stroke.tool === "freehand" && stroke.pointWalls && stroke.pointWalls.length === stroke.points.length) {
    const points: Point[] = [];
    for (let i = 0; i < stroke.points.length; i += 1) {
      if ((stroke.pointWalls[i] ?? stroke.wallStart) <= revealWall) points.push(stroke.points[i]);
    }
    return points;
  }
  if (revealWall >= end || stroke.points.length < 2) return stroke.points;
  const start = stroke.wallStart;
  const u = end === start ? 1 : clamp((revealWall - start) / (end - start), 0, 1);
  if (stroke.tool === "angle" && stroke.points.length >= 3) {
    const [a, vertex, c] = stroke.points;
    return [a, vertex, { x: vertex.x + (c.x - vertex.x) * u, y: vertex.y + (c.y - vertex.y) * u }];
  }
  const [a, b] = stroke.points;
  return [a, { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }];
}

export function normPoint(clientX: number, clientY: number, rect: DOMRect): Point | null {
  if (rect.width < 1 || rect.height < 1) return null;
  const x = (clientX - rect.left) / rect.width;
  const y = (clientY - rect.top) / rect.height;
  if (x < -0.05 || y < -0.05 || x > 1.05 || y > 1.05) return null;
  return { x: clamp(x, 0, 1), y: clamp(y, 0, 1) };
}

export function contentBox(
  videoWidth: number,
  videoHeight: number,
  videoRect: DOMRect,
  frameRect: DOMRect,
) {
  const width = videoRect.width;
  const height = videoRect.height;
  const offsetLeft = videoRect.left - frameRect.left;
  const offsetTop = videoRect.top - frameRect.top;
  if (!videoWidth || !videoHeight || !width || !height) {
    return { left: offsetLeft, top: offsetTop, width, height };
  }
  const scale = Math.min(width / videoWidth, height / videoHeight);
  const w = videoWidth * scale;
  const h = videoHeight * scale;
  return {
    left: offsetLeft + (width - w) / 2,
    top: offsetTop + (height - h) / 2,
    width: w,
    height: h,
  };
}

function distToSegment(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  if (len < 1e-8) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len, 0, 1);
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export type RectHandle = "nw" | "ne" | "sw" | "se" | "move";

export function rectBounds(points: Point[]) {
  if (points.length < 2) return null;
  const x = Math.min(points[0].x, points[1].x);
  const y = Math.min(points[0].y, points[1].y);
  return { x, y, w: Math.abs(points[1].x - points[0].x), h: Math.abs(points[1].y - points[0].y) };
}

export function rectHandleAt(points: Point[], p: Point, hx: number, hy: number): RectHandle | null {
  const box = rectBounds(points);
  if (!box || box.w < 1e-4 || box.h < 1e-4) return null;
  const corners: { id: Exclude<RectHandle, "move">; x: number; y: number }[] = [
    { id: "nw", x: box.x, y: box.y },
    { id: "ne", x: box.x + box.w, y: box.y },
    { id: "sw", x: box.x, y: box.y + box.h },
    { id: "se", x: box.x + box.w, y: box.y + box.h },
  ];
  for (const corner of corners) {
    if (Math.abs(corner.x - p.x) <= hx && Math.abs(corner.y - p.y) <= hy) return corner.id;
  }
  if (p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h) return "move";
  return null;
}

export function moveRect(points: Point[], dx: number, dy: number): Point[] {
  const box = rectBounds(points);
  if (!box) return points;
  const x = clamp(box.x + dx, 0, Math.max(0, 1 - box.w));
  const y = clamp(box.y + dy, 0, Math.max(0, 1 - box.h));
  return [
    { x, y },
    { x: x + box.w, y: y + box.h },
  ];
}

export function resizeRect(points: Point[], handle: Exclude<RectHandle, "move">, to: Point): Point[] {
  const box = rectBounds(points);
  if (!box) return points;
  let x0 = box.x;
  let y0 = box.y;
  let x1 = box.x + box.w;
  let y1 = box.y + box.h;
  const x = clamp(to.x, 0, 1);
  const y = clamp(to.y, 0, 1);
  if (handle === "nw" || handle === "sw") x0 = x;
  else x1 = x;
  if (handle === "nw" || handle === "ne") y0 = y;
  else y1 = y;
  if (Math.abs(x1 - x0) < 0.012) x1 = x0 + (x1 >= x0 ? 0.012 : -0.012);
  if (Math.abs(y1 - y0) < 0.012) y1 = y0 + (y1 >= y0 ? 0.012 : -0.012);
  return [
    { x: clamp(Math.min(x0, x1), 0, 1), y: clamp(Math.min(y0, y1), 0, 1) },
    { x: clamp(Math.max(x0, x1), 0, 1), y: clamp(Math.max(y0, y1), 0, 1) },
  ];
}

export function strokeHits(stroke: Stroke, p: Point, threshold: number) {
  const pts = stroke.points;
  if (pts.length === 0) return false;
  if (stroke.tool === "text" && pts[0]) return Math.hypot(pts[0].x - p.x, pts[0].y - p.y) < threshold * 2.4;
  if (stroke.tool === "circle" && pts.length >= 2) {
    const cx = (pts[0].x + pts[1].x) / 2;
    const cy = (pts[0].y + pts[1].y) / 2;
    const rx = Math.max(Math.abs(pts[1].x - pts[0].x) / 2, 1e-4);
    const ry = Math.max(Math.abs(pts[1].y - pts[0].y) / 2, 1e-4);
    const normalized = Math.hypot((p.x - cx) / rx, (p.y - cy) / ry);
    return Math.abs(normalized - 1) < threshold / Math.min(rx, ry);
  }
  if (stroke.tool === "rect") {
    const box = rectBounds(pts);
    if (!box) return false;
    const corners = [
      { x: box.x, y: box.y },
      { x: box.x + box.w, y: box.y },
      { x: box.x + box.w, y: box.y + box.h },
      { x: box.x, y: box.y + box.h },
    ];
    for (let i = 0; i < corners.length; i += 1) {
      if (distToSegment(p, corners[i], corners[(i + 1) % corners.length]) <= threshold) return true;
    }
    return false;
  }
  if (pts.length === 1) return Math.hypot(pts[0].x - p.x, pts[0].y - p.y) < threshold;
  for (let i = 0; i < pts.length - 1; i += 1) {
    if (distToSegment(p, pts[i], pts[i + 1]) <= threshold) return true;
  }
  return false;
}

export function snapFps(measured: number) {
  const common = [24, 25, 30, 50, 60, 120, 240];
  let best = common[0];
  for (const fps of common) {
    if (Math.abs(fps - measured) < Math.abs(best - measured)) best = fps;
  }
  return Math.abs(best - measured) <= 3 ? best : Math.max(1, Math.round(measured));
}
