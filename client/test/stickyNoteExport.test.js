import assert from "node:assert/strict";
import test from "node:test";
import { saveStickyNote } from "../src/services/stickyNoteExport.js";

async function withNavigator(value, callback) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value,
  });
  try {
    return await callback();
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "navigator", descriptor);
    else delete globalThis.navigator;
  }
}

test("sticky note save uses the device share sheet when available", async () => {
  let shared;
  const result = await withNavigator({
    share: async (content) => {
      shared = content;
    },
  }, () => saveStickyNote("Discuss the launch date"));

  assert.equal(result, "shared");
  assert.deepEqual(shared, {
    title: "Whiteboard sticky note",
    text: "Discuss the launch date",
  });
});

test("sticky note save copies text when the share sheet is unavailable", async () => {
  let copied;
  const result = await withNavigator({
    clipboard: {
      writeText: async (text) => {
        copied = text;
      },
    },
  }, () => saveStickyNote("Remember the action items"));

  assert.equal(result, "copied");
  assert.equal(copied, "Remember the action items");
});
