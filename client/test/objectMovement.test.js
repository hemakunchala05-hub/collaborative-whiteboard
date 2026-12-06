import assert from "node:assert/strict";
import test from "node:test";
import { translateObjects } from "../src/whiteboard/utils/objectMovement.js";

test("moves every selected object by the same delta and leaves others unchanged", () => {
  const objects = [
    { id: "shape-a", x: 10, y: 20 },
    { id: "text-b", x: 50, y: 60 },
    { id: "shape-c", x: 90, y: 100 },
  ];
  const positions = new Map([
    ["shape-a", { x: 10, y: 20 }],
    ["text-b", { x: 50, y: 60 }],
  ]);

  assert.deepEqual(
    translateObjects(objects, positions, { x: 15, y: -5 }),
    [
      { id: "shape-a", x: 25, y: 15 },
      { id: "text-b", x: 65, y: 55 },
      { id: "shape-c", x: 90, y: 100 },
    ],
  );
});
