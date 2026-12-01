import assert from "node:assert/strict";
import test from "node:test";
import { setVoiceMicrophoneEnabled } from "../src/services/voiceService.js";

test("a host microphone lock prevents a participant from enabling their microphone", async () => {
  let enabled = false;
  const room = {
    localParticipant: {
      async setMicrophoneEnabled(value) {
        enabled = value;
      },
    },
  };

  await assert.rejects(
    setVoiceMicrophoneEnabled(room, true, true),
    /host has locked your microphone/,
  );
  assert.equal(enabled, false);
});

test("a participant can disable their microphone while host-locked", async () => {
  let enabled = true;
  const room = {
    localParticipant: {
      async setMicrophoneEnabled(value) {
        enabled = value;
      },
    },
  };

  await setVoiceMicrophoneEnabled(room, false, true);

  assert.equal(enabled, false);
});
