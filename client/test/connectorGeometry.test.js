import assert from "node:assert/strict";
import test from "node:test";
import {
  getShapeAnchorPoint,
  projectPointToShapeEdge,
} from "../src/whiteboard/utils/connectorGeometry.js";

test("projects connector points to the chosen rectangle edge", () => {
  const shape = { type: "rectangle", x: 10, y: 20, width: 100, height: 60 };
  const anchor = projectPointToShapeEdge(shape, { x: 44, y: 21 });

  assert.deepEqual(anchor, { x: 0.34, y: 0 });
  assert.deepEqual(getShapeAnchorPoint(shape, anchor), { x: 44, y: 20 });
});

test("keeps connector anchors on ellipse outlines", () => {
  const shape = { type: "ellipse", x: 10, y: 20, width: 100, height: 60 };
  const anchor = projectPointToShapeEdge(shape, { x: 60, y: 50 });
  const point = getShapeAnchorPoint(shape, anchor);
  const equation =
    ((point.x - 60) / 50) ** 2 +
    ((point.y - 50) / 30) ** 2;

  assert.ok(Math.abs(equation - 1) < 1e-10);
});

test("uses a text box's selected shape for connector anchors", () => {
  const shape = {
    type: "text",
    boxShape: "ellipse",
    x: 10,
    y: 20,
    width: 100,
    height: 60,
  };
  const anchor = projectPointToShapeEdge(shape, { x: 80, y: 30 });
  const point = getShapeAnchorPoint(shape, anchor);
  const equation =
    ((point.x - 60) / 50) ** 2 +
    ((point.y - 50) / 30) ** 2;

  assert.ok(Math.abs(equation - 1) < 1e-10);
});

test("projects connector points onto rounded rectangle corners", () => {
  const shape = {
    type: "roundedRect",
    x: 10,
    y: 20,
    width: 100,
    height: 60,
    cornerRadius: 12,
  };
  const anchor = projectPointToShapeEdge(shape, { x: 11, y: 21 });
  const point = getShapeAnchorPoint(shape, anchor);
  const distanceFromCornerCenter = Math.hypot(point.x - 22, point.y - 32);

  assert.ok(Math.abs(distanceFromCornerCenter - 12) < 1e-10);
});

test("projects connector points onto polygon shape edges", () => {
  const shape = { type: "triangle", x: 10, y: 20, width: 100, height: 100 };
  const anchor = projectPointToShapeEdge(shape, { x: 55, y: 65 });
  const point = getShapeAnchorPoint(shape, anchor);
  const vertices = [
    { x: 60, y: 20 },
    { x: 103.30127018922194, y: 95 },
    { x: 16.69872981077806, y: 95 },
  ];
  const edgeDistances = vertices.map((start, index) => {
    const end = vertices[(index + 1) % vertices.length];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    return Math.abs(dx * (start.y - point.y) - (start.x - point.x) * dy) /
      Math.hypot(dx, dy);
  });

  assert.ok(Math.min(...edgeDistances) < 1e-10);
});

test("rotates connector edge anchors with their shape", () => {
  const shape = {
    type: "rectangle",
    x: 10,
    y: 20,
    width: 100,
    height: 60,
    rotation: 90,
  };
  const anchor = projectPointToShapeEdge(shape, { x: 90, y: 30 });
  const point = getShapeAnchorPoint(shape, anchor);

  assert.ok(
    Math.abs(point.x - 90) < 1e-10 &&
    Math.abs(point.y - 30) < 1e-10,
  );
});

test("preserves legacy side-based connector anchors", () => {
  const shape = { type: "rectangle", x: 10, y: 20, width: 100, height: 60 };

  assert.deepEqual(getShapeAnchorPoint(shape, undefined, "right"), { x: 110, y: 50 });
});
