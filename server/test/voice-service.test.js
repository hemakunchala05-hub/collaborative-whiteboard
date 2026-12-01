import assert from "node:assert/strict";
import test from "node:test";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { RoomServiceClient, TrackSource } from "livekit-server-sdk";
import Room from "../src/models/Room.js";
import {
  createRoomVoiceToken,
  setMemberMicrophoneLock,
} from "../src/services/voiceService.js";

function setLiveKitEnvironment() {
  const previous = {
    LIVEKIT_URL: process.env.LIVEKIT_URL,
    LIVEKIT_API_KEY: process.env.LIVEKIT_API_KEY,
    LIVEKIT_API_SECRET: process.env.LIVEKIT_API_SECRET,
  };
  process.env.LIVEKIT_URL = "wss://voice.example.test";
  process.env.LIVEKIT_API_KEY = "test-api-key";
  process.env.LIVEKIT_API_SECRET = "test-api-secret";
  return () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

function makeRoom({ roomId, hostId, members }) {
  return {
    _id: roomId,
    hostId,
    members,
    status: "active",
    saves: 0,
    async save() {
      this.saves += 1;
    },
  };
}

test("voice tokens are scoped to accepted room members and honor microphone locks", async () => {
  const previousFindById = Room.findById;
  const restoreEnvironment = setLiveKitEnvironment();
  const roomId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId().toString();
  const room = makeRoom({
    roomId,
    hostId: new mongoose.Types.ObjectId(),
    members: [{
      userId: new mongoose.Types.ObjectId(userId),
      membershipStatus: "accepted",
      microphoneLocked: true,
    }],
  });
  Room.findById = async () => room;

  try {
    const voice = await createRoomVoiceToken(roomId.toString(), userId);
    const claims = jwt.decode(voice.token);

    assert.equal(voice.serverUrl, "wss://voice.example.test");
    assert.equal(voice.identity, userId);
    assert.equal(voice.microphoneLocked, true);
    assert.equal(claims.video.room, `room-${roomId}`);
    assert.equal(claims.video.canPublish, false);
    assert.equal(claims.video.canPublishData, false);
    assert.deepEqual(claims.video.canPublishSources, []);
  } finally {
    Room.findById = previousFindById;
    restoreEnvironment();
  }
});

test("voice tokens reject users without accepted membership", async () => {
  const previousFindById = Room.findById;
  const restoreEnvironment = setLiveKitEnvironment();
  const roomId = new mongoose.Types.ObjectId();
  const room = makeRoom({ roomId, hostId: new mongoose.Types.ObjectId(), members: [] });
  Room.findById = async () => room;

  try {
    await assert.rejects(
      createRoomVoiceToken(roomId.toString(), new mongoose.Types.ObjectId().toString()),
      (error) => error.code === "ROOM_MEMBERSHIP_REQUIRED",
    );
  } finally {
    Room.findById = previousFindById;
    restoreEnvironment();
  }
});

test("host can persist a microphone lock for a disconnected accepted member", async () => {
  const previousFindById = Room.findById;
  const previousListParticipants = RoomServiceClient.prototype.listParticipants;
  const previousUpdateParticipant = RoomServiceClient.prototype.updateParticipant;
  const restoreEnvironment = setLiveKitEnvironment();
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const memberId = new mongoose.Types.ObjectId();
  const member = {
    userId: memberId,
    membershipStatus: "accepted",
    microphoneLocked: false,
  };
  const room = makeRoom({ roomId, hostId, members: [member] });
  let updated = false;
  Room.findById = async () => room;
  RoomServiceClient.prototype.listParticipants = async () => [];
  RoomServiceClient.prototype.updateParticipant = async () => {
    updated = true;
  };

  try {
    const result = await setMemberMicrophoneLock(
      roomId.toString(),
      hostId.toString(),
      memberId.toString(),
      true,
    );

    assert.equal(result.microphoneLocked, true);
    assert.equal(member.microphoneLocked, true);
    assert.equal(room.saves, 1);
    assert.equal(updated, false);
  } finally {
    Room.findById = previousFindById;
    RoomServiceClient.prototype.listParticipants = previousListParticipants;
    RoomServiceClient.prototype.updateParticipant = previousUpdateParticipant;
    restoreEnvironment();
  }
});

test("host lock changes update connected LiveKit publishing permissions", async () => {
  const previousFindById = Room.findById;
  const previousListParticipants = RoomServiceClient.prototype.listParticipants;
  const previousUpdateParticipant = RoomServiceClient.prototype.updateParticipant;
  const restoreEnvironment = setLiveKitEnvironment();
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const memberId = new mongoose.Types.ObjectId();
  const member = {
    userId: memberId,
    membershipStatus: "accepted",
    microphoneLocked: false,
  };
  const room = makeRoom({ roomId, hostId, members: [member] });
  const permissionUpdates = [];
  Room.findById = async () => room;
  RoomServiceClient.prototype.listParticipants = async () => [
    { identity: memberId.toString() },
  ];
  RoomServiceClient.prototype.updateParticipant = async (_room, _identity, options) => {
    permissionUpdates.push(options.permission);
  };

  try {
    await setMemberMicrophoneLock(
      roomId.toString(),
      hostId.toString(),
      memberId.toString(),
      true,
    );
    await setMemberMicrophoneLock(
      roomId.toString(),
      hostId.toString(),
      memberId.toString(),
      false,
    );

    assert.equal(permissionUpdates[0].canPublish, false);
    assert.deepEqual(permissionUpdates[0].canPublishSources, []);
    assert.equal(permissionUpdates[1].canPublish, true);
    assert.deepEqual(permissionUpdates[1].canPublishSources, [TrackSource.MICROPHONE]);
    assert.equal(member.microphoneLocked, false);
    assert.equal(room.saves, 2);
  } finally {
    Room.findById = previousFindById;
    RoomServiceClient.prototype.listParticipants = previousListParticipants;
    RoomServiceClient.prototype.updateParticipant = previousUpdateParticipant;
    restoreEnvironment();
  }
});

test("only the host can change an accepted member's microphone lock", async () => {
  const previousFindById = Room.findById;
  const restoreEnvironment = setLiveKitEnvironment();
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const memberId = new mongoose.Types.ObjectId();
  const room = makeRoom({
    roomId,
    hostId,
    members: [{ userId: memberId, membershipStatus: "accepted" }],
  });
  Room.findById = async () => room;

  try {
    await assert.rejects(
      setMemberMicrophoneLock(
        roomId.toString(),
        new mongoose.Types.ObjectId().toString(),
        memberId.toString(),
        true,
      ),
      (error) => error.code === "HOST_REQUIRED",
    );
    assert.equal(room.saves, 0);
  } finally {
    Room.findById = previousFindById;
    restoreEnvironment();
  }
});
