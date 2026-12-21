export type PenId = "amber" | "chalk" | "red" | "blue";
export type PenSize = 2 | 4 | 8;
export type Hold = "frame" | "keep";
export type Tool = "freehand" | "line" | "arrow" | "circle" | "rect" | "angle" | "text" | "eraser";
export type DrawTool = Exclude<Tool, "eraser" | "text">;
export type Layout = "single" | "split" | "overlay";
export type Slot = "primary" | "secondary";

export type Point = { x: number; y: number };

export type Stroke = {
  id: string;
  clipId: string;
  t: number;
  tool: Exclude<Tool, "eraser">;
  pen: PenId;
  size: PenSize;
  hold: Hold;
  points: Point[];
  text?: string;
  wallStart: number | null;
  wallEnd: number | null;
  pointWalls: number[] | null;
  takeId?: string | null;
  wallErased?: number | null;
};

export type Bookmark = {
  id: string;
  clipId: string;
  t: number;
  label: string;
};

export type Clip = {
  id: string;
  name: string;
  url: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  createdAt: number;
};

export type TransportMark = {
  wall: number;
  videoT: number;
  rate: number;
  playing: boolean;
  view?: { z: number; x: number; y: number };
};

export type Take = {
  id: string;
  clipId: string;
  audioUrl: string;
  marks: TransportMark[];
  durationMs: number;
  createdAt: number;
  linked: boolean;
  sync: { p: number; s: number } | null;
  secondaryId: string | null;
};

export type Edit =
  | { kind: "add"; stroke: Stroke }
  | { kind: "remove"; stroke: Stroke }
  | { kind: "replace"; before: Stroke; after: Stroke }
  | { kind: "clear"; strokes: Stroke[] }
  | { kind: "eraseBatch"; before: Stroke[]; after: Stroke[] }
  | { kind: "addBookmark"; bookmark: Bookmark }
  | { kind: "removeBookmark"; bookmark: Bookmark }
  | { kind: "renameBookmark"; id: string; before: string; after: string };

export type Draft = {
  clipId: string;
  tool: DrawTool;
  pen: PenId;
  size: PenSize;
  points: Point[];
  pointWalls: number[];
  cursor: Point | null;
};

export const RATES = [0.1, 0.25, 0.5, 1] as const;
