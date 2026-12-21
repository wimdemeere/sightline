import { angleDeg, frameFocus, visiblePoints } from "@/lib/desk/geometry";
import type { Draft, PenId, Stroke } from "@/lib/desk/types";

const PEN: Record<PenId, string> = {
  amber: "#ffe14a",
  chalk: "#f4f0e6",
  red: "#ff3b30",
  blue: "#3da5ff",
};

type Place = { x: number; y: number; w: number; h: number };

function px(point: { x: number; y: number }, place: Place) {
  return { x: place.x + point.x * place.w, y: place.y + point.y * place.h };
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(radius, 0.5), 0, Math.PI * 2);
  ctx.fill();
}

function ink(ctx: CanvasRenderingContext2D, from: { x: number; y: number }, to: { x: number; y: number }, radius: number) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.01) {
    dot(ctx, from.x, from.y, radius);
    return;
  }
  const nx = (-dy / len) * radius;
  const ny = (dx / len) * radius;
  ctx.beginPath();
  ctx.moveTo(from.x + nx, from.y + ny);
  ctx.lineTo(to.x + nx, to.y + ny);
  ctx.lineTo(to.x - nx, to.y - ny);
  ctx.lineTo(from.x - nx, from.y - ny);
  ctx.closePath();
  ctx.fill();
  dot(ctx, from.x, from.y, radius);
  dot(ctx, to.x, to.y, radius);
}

function trace(ctx: CanvasRenderingContext2D, points: { x: number; y: number }[], place: Place, radius: number) {
  if (points.length === 0) return;
  const first = px(points[0], place);
  if (points.length === 1) {
    dot(ctx, first.x, first.y, radius);
    return;
  }
  for (let i = 1; i < points.length; i += 1) ink(ctx, px(points[i - 1], place), px(points[i], place), radius);
}

function arrowHead(
  ctx: CanvasRenderingContext2D,
  from: { x: number; y: number },
  to: { x: number; y: number },
  weight: number,
) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const len = 14 + weight * 2;
  const spread = 0.42;
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(to.x - len * Math.cos(angle - spread), to.y - len * Math.sin(angle - spread));
  ctx.lineTo(to.x - len * Math.cos(angle + spread), to.y - len * Math.sin(angle + spread));
  ctx.closePath();
  ctx.fill();
}

function drawAngle(
  ctx: CanvasRenderingContext2D,
  points: { x: number; y: number }[],
  place: Place,
  color: string,
  scale: number,
) {
  if (points.length < 2) return;
  const mapped = points.map((point) => px(point, place));
  const radius = Math.max(ctx.lineWidth / 2, 1);
  for (let i = 1; i < mapped.length; i += 1) ink(ctx, mapped[i - 1], mapped[i], radius);
  if (points.length < 3) return;
  const [a, vertex, c] = mapped;
  const start = Math.atan2(a.y - vertex.y, a.x - vertex.x);
  let delta = Math.atan2(c.y - vertex.y, c.x - vertex.x) - start;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  const arc = 22 * scale;
  const steps = Math.max(6, Math.ceil(Math.abs(delta) / 0.25));
  let previous = { x: vertex.x + Math.cos(start) * arc, y: vertex.y + Math.sin(start) * arc };
  for (let i = 1; i <= steps; i += 1) {
    const turn = start + (delta * i) / steps;
    const next = { x: vertex.x + Math.cos(turn) * arc, y: vertex.y + Math.sin(turn) * arc };
    ink(ctx, previous, next, radius);
    previous = next;
  }
  const degrees = angleDeg(points[0], points[1], points[2]);
  const label = `${degrees}°`;
  ctx.font = `600 ${14 * scale}px Instrument Sans, sans-serif`;
  const pad = 6;
  const metrics = ctx.measureText(label);
  const x = vertex.x + 14;
  const y = vertex.y - 14;
  ctx.fillStyle = "rgba(20, 19, 17, 0.82)";
  ctx.beginPath();
  ctx.roundRect(x - pad, y - 14, metrics.width + pad * 2, 22, 4);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillText(label, x, y + 2);
}

function drawStroke(ctx: CanvasRenderingContext2D, stroke: Stroke, points: { x: number; y: number }[], place: Place, scale: number) {
  if (points.length === 0) return;
  const color = PEN[stroke.pen];
  const weight = stroke.size * (place.w / 720);
  const radius = Math.max(weight / 2, 1);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = weight;
  if (stroke.tool === "circle" && points.length >= 2) {
    const a = px(points[0], place);
    const b = px(points[1], place);
    const rx = Math.abs(b.x - a.x) / 2;
    const ry = Math.abs(b.y - a.y) / 2;
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(rx, 0.5), Math.max(ry, 0.5), 0, 0, Math.PI * 2);
    ctx.ellipse(cx, cy, Math.max(rx - radius, 0), Math.max(ry - radius, 0), 0, 0, Math.PI * 2, true);
    ctx.fill("evenodd");
    return;
  }
  if (stroke.tool === "rect" && points.length >= 2) {
    const a = px(points[0], place);
    const b = px(points[1], place);
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    const w = Math.abs(b.x - a.x);
    const h = Math.abs(b.y - a.y);
    ink(ctx, { x, y }, { x: x + w, y }, radius);
    ink(ctx, { x: x + w, y }, { x: x + w, y: y + h }, radius);
    ink(ctx, { x: x + w, y: y + h }, { x, y: y + h }, radius);
    ink(ctx, { x, y: y + h }, { x, y }, radius);
    return;
  }
  if (stroke.tool === "angle") {
    drawAngle(ctx, points, place, color, scale);
    return;
  }
  if (stroke.tool === "text" && points[0]) {
    const at = px(points[0], place);
    ctx.font = `600 ${Math.max(16, stroke.size * 6) * scale}px Instrument Sans, sans-serif`;
    ctx.fillText(stroke.text ?? "", at.x, at.y);
    return;
  }
  trace(ctx, points, place, radius);
  if (stroke.tool === "arrow" && points.length >= 2) {
    arrowHead(ctx, px(points[0], place), px(points[points.length - 1], place), weight);
  }
}

export function paintScene(
  canvas: HTMLCanvasElement,
  opts: {
    strokes: Stroke[];
    draft: Draft | null;
    revealWall: number | null;
    clipId: string;
    background?: CanvasImageSource | null;
    focus?: { z: number; x: number; y: number };
  },
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const width = canvas.clientWidth || canvas.width;
  const height = canvas.clientHeight || canvas.height;
  const place = frameFocus(opts.focus, width, height);
  const scale = place.w / Math.max(1, width);
  const dpr = canvas.width / Math.max(1, width);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (opts.background) {
    if (scale <= 1.001 && Math.abs(place.x) < 0.5 && Math.abs(place.y) < 0.5) ctx.drawImage(opts.background, 0, 0, width, height);
    else {
      ctx.fillStyle = "#141311";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(opts.background, place.x, place.y, place.w, place.h);
    }
  }
  for (const stroke of opts.strokes) {
    if (stroke.clipId !== opts.clipId) continue;
    drawStroke(ctx, stroke, visiblePoints(stroke, opts.revealWall), place, scale);
  }
  const draft = opts.draft;
  if (!draft || draft.clipId !== opts.clipId) return;
  const preview = draft.cursor && draft.tool === "angle" ? [...draft.points, draft.cursor] : draft.points;
  drawStroke(
    ctx,
    {
      id: "draft",
      clipId: draft.clipId,
      t: 0,
      tool: draft.tool,
      pen: draft.pen,
      size: draft.size,
      hold: "frame",
      points: preview,
      wallStart: null,
      wallEnd: null,
      pointWalls: null,
    },
    preview,
    place,
    scale,
  );
}
