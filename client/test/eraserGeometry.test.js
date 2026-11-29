import assert from "node:assert/strict";
import test from "node:test";
import { eraseStrokeAtPoint } from "../src/components/whiteboard/eraserGeometry.js";

test("erases only the part of a pen stroke under the brush", () => {
  const stroke = {
    id: "stroke-1",
    type: "stroke",
    points: [0, 0, 100, 0],
    stroke: "#17243b",
    strokeWidth: 3,
  };

  const fragments = eraseStrokeAtPoint(stroke, { x: 50, y: 0 }, 10);

  assert.equal(fragments.length, 2);
  assert.deepEqual(fragments[0].points, [0, 0, 40, 0]);
  assert.deepEqual(fragments[1].points, [60, 0, 100, 0]);
  assert.equal(fragments[0].stroke, stroke.stroke);
});

test("preserves a stroke outside the eraser brush", () => {
  const stroke = { id: "stroke-1", type: "stroke", points: [0, 0, 100, 0] };

  assert.deepEqual(eraseStrokeAtPoint(stroke, { x: 50, y: 30 }, 10), [stroke]);
});
