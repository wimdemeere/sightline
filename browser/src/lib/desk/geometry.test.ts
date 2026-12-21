import assert from "node:assert/strict";
import test from "node:test";
import { angleDeg, formatClock, frameFocus, moveRect, resizeRect, strokeShown, transportAt, visiblePoints } from "./geometry.ts";
import type { Stroke } from "./types.ts";

test("angleDeg measures a right angle", () => {
  assert.equal(angleDeg({ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }), 90);
});

test("formatClock formats minutes, seconds and hundredths", () => {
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

test("transportAt stays accurate with periodic sync marks during long playback", () => {
  const marks = [
    { wall: 0, videoT: 0, rate: 1, playing: true },
    { wall: 300, videoT: 0.295, rate: 1, playing: true },
    { wall: 600, videoT: 0.59, rate: 1, playing: true },
    { wall: 900, videoT: 0.885, rate: 1, playing: true },
  ];
  const at750 = transportAt(marks, 750);
  assert.ok(Math.abs(at750.videoT - 0.74) < 1e-6);
  assert.equal(at750.playing, true);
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

test("erased strokes stay visible in replay/export before wallErased and hide at or after wallErased", () => {
  const stroke = {
    hold: "keep",
    t: 1,
    wallStart: 1000,
    wallEnd: 1200,
    wallErased: 5000,
    takeId: "take-1",
  } as Stroke;
  // Hidden immediately in live editing (revealWall === null)
  assert.equal(strokeShown(stroke, 2, 30, null, "take-1"), false);
  // Visible during replay/export between wallStart and wallErased
  assert.equal(strokeShown(stroke, 2, 30, 500, "take-1"), false);
  assert.equal(strokeShown(stroke, 2, 30, 1500, "take-1"), true);
  assert.equal(strokeShown(stroke, 2, 30, 4999, "take-1"), true);
  // Hidden at and after wallErased
  assert.equal(strokeShown(stroke, 2, 30, 5000, "take-1"), false);
  assert.equal(strokeShown(stroke, 2, 30, 8000, "take-1"), false);
});

test("takeId filters strokes to the active take while keeping shared pre-drawn strokes", () => {
  const takeOneStroke = {
    hold: "keep",
    t: 0,
    wallStart: 100,
    wallEnd: 200,
    takeId: "take-1",
    wallErased: null,
  } as Stroke;
  const sharedStroke = {
    hold: "keep",
    t: 0,
    wallStart: null,
    wallEnd: null,
    takeId: null,
    wallErased: null,
  } as Stroke;
  assert.equal(strokeShown(takeOneStroke, 1, 30, 500, "take-1"), true);
  assert.equal(strokeShown(takeOneStroke, 1, 30, 500, "take-2"), false);
  assert.equal(strokeShown(sharedStroke, 1, 30, 500, "take-1"), true);
  assert.equal(strokeShown(sharedStroke, 1, 30, 500, "take-2"), true);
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
