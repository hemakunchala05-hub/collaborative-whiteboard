import assert from "node:assert/strict";
import test from "node:test";
import { mergeBoardObjects } from "./boardSync.js";

test("board snapshots merge independent edits from two participants", () => {
  const base = [
    { id: "shared", type: "rectangle", x: 0 },
    { id: "removed", type: "ellipse", x: 10 },
  ];
  const local = [
    { id: "shared", type: "rectangle", x: 0 },
    { id: "local", type: "stroke", points: [0, 0, 10, 10] },
  ];
  const remote = [
    { id: "shared", type: "rectangle", x: 4 },
    { id: "removed", type: "ellipse", x: 10 },
    { id: "remote", type: "stroke", points: [10, 10, 20, 20] },
  ];

  assert.deepEqual(mergeBoardObjects(base, local, remote), [
    { id: "shared", type: "rectangle", x: 4 },
    { id: "remote", type: "stroke", points: [10, 10, 20, 20] },
    { id: "local", type: "stroke", points: [0, 0, 10, 10] },
  ]);
});

test("local edits and deletions win when both participants change the same object", () => {
  const base = [
    { id: "updated", type: "rectangle", x: 0 },
    { id: "deleted", type: "ellipse", x: 10 },
  ];

  assert.deepEqual(
    mergeBoardObjects(
      base,
      [{ id: "updated", type: "rectangle", x: 2 }],
      [
        { id: "updated", type: "rectangle", x: 4 },
        { id: "deleted", type: "ellipse", x: 11 },
      ],
    ),
    [{ id: "updated", type: "rectangle", x: 2 }],
  );
});
