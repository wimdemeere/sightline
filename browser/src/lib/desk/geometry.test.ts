import assert from "node:assert/strict";
import test from "node:test";
import { angleDeg, formatClock, frameFocus, moveRect, resizeRect, strokeShown, transportAt, visiblePoints } from "./geometry.ts";
import type { Stroke } from "./types.ts";

test("angleDeg returns the interior angle", () => {
  assert.equal(angleDeg({ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 }), 90);
  assert.equal(angleDeg({ x: -1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 }), 180);
  assert.equal(angleDeg({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 }), 0);
});

test("formatClock uses centiseconds", () => {
  assert.equal(formatClock(0), "0:00.00");
  assert.equal(formatClock(65.186), "1:05.18");
});

test("transportAt interpolates a playing segment and holds a pause", () => {
  const marks = [
    { wall: 0, videoT: 2, rate: 0.25, playing: true },
    { wall: 4000, videoT: 3, rate: 0.25, playing: false },
  ];
  assert.deepEqual(transportAt(marks, 2000), { videoT: 2.5, rate: 0.25, playing: true, view: undefined });
  assert.deepEqual(transportAt(marks, 5000), { videoT: 3, rate: 0.25, playing: false, view: undefined });
});

test("frameFocus keeps the full picture at 100% and enlarges around the looked-at point", () => {
  assert.deepEqual(frameFocus(undefined, 200, 100), { x: 0, y: 0, w: 200, h: 100 });
  assert.deepEqual(frameFocus({ z: 2, x: 0.5, y: 0.5 }, 200, 100), { x: -100, y: -50, w: 400, h: 200 });
});

test("frame marks show only near their timestamp", () => {
  const stroke = { hold: "frame", t: 1, wallStart: null } as Stroke;
  assert.equal(strokeShown(stroke, 1, 30, null), true);
  assert.equal(strokeShown(stroke, 2, 30, null), false);
});

test("a voice-note stroke reveals along its points", () => {
  const stroke = {
    tool: "freehand",
    wallStart: 0,
    wallEnd: 300,
    points: [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
    pointWalls: [0, 300],
    hold: "keep",
    t: 0,
  } as Stroke;
  assert.equal(strokeShown(stroke, 0, 30, 10), true);
  assert.equal(visiblePoints(stroke, 10).length, 1);
  assert.equal(visiblePoints(stroke, 300).length, 2);
});

test("a rectangle can move and resize from a corner", () => {
  const points = [
    { x: 0.25, y: 0.25 },
    { x: 0.5, y: 0.5 },
  ];
  const moved = moveRect(points, 0.25, 0);
  assert.equal(moved[0].x, 0.5);
  assert.equal(moved[0].y, 0.25);
  assert.equal(moved[1].x, 0.75);
  const resized = resizeRect(points, "se", { x: 0.8, y: 0.9 });
  assert.deepEqual(resized[0], { x: 0.25, y: 0.25 });
  assert.deepEqual(resized[1], { x: 0.8, y: 0.9 });
});
