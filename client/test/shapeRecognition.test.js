import assert from "node:assert/strict";
import test from "node:test";
import { recognizeStroke } from "../src/components/whiteboard/shapeRecognition.js";

function samplePolygon(vertices, pointsPerEdge = 20) {
  const points = [];
  vertices.forEach((start, index) => {
    const end = vertices[(index + 1) % vertices.length];
    for (let step = 0; step < pointsPerEdge; step += 1) {
      const amount = step / pointsPerEdge;
      points.push({
        x: start.x + (end.x - start.x) * amount,
        y: start.y + (end.y - start.y) * amount,
      });
    }
  });
  points.push(vertices[0]);
  return points;
}

test("recognizes a slightly uneven hand-drawn rectangle", () => {
  const points = samplePolygon([
    { x: 20, y: 25 },
    { x: 250, y: 25 },
    { x: 250, y: 150 },
    { x: 20, y: 150 },
  ]);
  points.forEach((point, index) => {
    if (index > 0 && index < points.length - 1) {
      point.x += Math.sin(index * 1.7) * 2;
      point.y += Math.cos(index * 1.3) * 2;
    }
  });

  assert.equal(recognizeStroke(points)?.type, "rectangle");
});

test("recognizes an elongated ellipse", () => {
  const points = Array.from({ length: 121 }, (_, index) => {
    const angle = (index / 120) * Math.PI * 2;
    const wobble = 1 + 0.025 * Math.sin(angle * 5);
    return {
      x: 180 + Math.cos(angle) * 145 * wobble,
      y: 110 + Math.sin(angle) * 62 * wobble,
    };
  });

  assert.equal(recognizeStroke(points)?.type, "ellipse");
});

test("keeps circles and squares distinct", () => {
  const circle = Array.from({ length: 101 }, (_, index) => {
    const angle = (index / 100) * Math.PI * 2;
    return {
      x: 120 + Math.cos(angle) * 80,
      y: 120 + Math.sin(angle) * 80,
    };
  });
  const square = samplePolygon([
    { x: 20, y: 20 },
    { x: 220, y: 20 },
    { x: 220, y: 220 },
    { x: 20, y: 220 },
  ]);

  assert.equal(recognizeStroke(circle)?.type, "ellipse");
  assert.equal(recognizeStroke(square)?.type, "rectangle");
});

test("recognizes triangles and diamonds", () => {
  const triangle = samplePolygon([
    { x: 140, y: 10 },
    { x: 260, y: 205 },
    { x: 20, y: 205 },
  ]);
  const diamond = samplePolygon([
    { x: 140, y: 10 },
    { x: 260, y: 110 },
    { x: 140, y: 210 },
    { x: 20, y: 110 },
  ]);

  assert.equal(recognizeStroke(triangle)?.type, "triangle");
  assert.equal(recognizeStroke(diamond)?.type, "diamond");
});

test("does not convert an open scribble to a shape", () => {
  const scribble = Array.from({ length: 40 }, (_, index) => ({
    x: index * 5,
    y: 60 + Math.sin(index * 1.8) * 28,
  }));

  assert.equal(recognizeStroke(scribble), null);
});
