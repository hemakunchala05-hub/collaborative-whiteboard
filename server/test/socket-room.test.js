import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import Room from "../src/models/Room.js";
import registerSocketHandlers, {
  broadcastRoomParticipants,
  canSendRoomLaser,
  getConnectedRoomUserIds,
  joinAuthenticatedSocketRoom,
  leaveAuthenticatedSocketRoom,
  normalizeLaserStroke,
} from "../src/sockets/index.js";

test("socket can join an active room only after membership is persisted", async () => {
  const previousExists = Room.exists;
  const userId = new mongoose.Types.ObjectId().toString();
  const roomId = new mongoose.Types.ObjectId().toString();
  let membershipFilter;
  let joinedRoom;
  Room.exists = async (filter) => {
    membershipFilter = filter;
    return { _id: roomId };
  };
  const socket = {
    data: { user: { id: userId } },
    async join(id) {
      joinedRoom = id;
    },
  };

  try {
    const result = await joinAuthenticatedSocketRoom(socket, roomId);

    assert.deepEqual(membershipFilter, {
      _id: roomId,
      status: "active",
      members: {
        $elemMatch: {
          userId,
          membershipStatus: "accepted",
        },
      },
    });
    assert.equal(joinedRoom, roomId);
    assert.deepEqual(result, { roomId });
  } finally {
    Room.exists = previousExists;
  }
});

test("new socket connections join the user room, not every accepted meeting", () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const joinedRooms = [];
  const socketHandlers = new Map();
  const socket = {
    id: "test-socket",
    data: { user: { id: userId } },
    join: async (id) => joinedRooms.push(id),
    on: (event, handler) => socketHandlers.set(event, handler),
    emit: () => {},
  };
  const io = {
    on(event, handler) {
      assert.equal(event, "connection");
      this.connectionHandler = handler;
    },
  };

  registerSocketHandlers(io);
  io.connectionHandler(socket);
  assert.deepEqual(joinedRooms, [`user:${userId}`]);
  assert.equal(socketHandlers.has("room:leave"), true);
});

test("socket can leave a live room and canonicalizes its room ID", async () => {
  const roomId = new mongoose.Types.ObjectId();
  let leftRoom;
  const socket = {
    rooms: new Set([roomId.toString()]),
    async leave(id) {
      leftRoom = id;
    },
  };

  const result = await leaveAuthenticatedSocketRoom(socket, roomId.toString().toUpperCase());
  assert.equal(leftRoom, roomId.toString());
  assert.deepEqual(result, { roomId: roomId.toString(), left: true });
});

test("socket cannot join a room without persisted membership", async () => {
  const previousExists = Room.exists;
  Room.exists = async () => null;
  let joinCalled = false;
  const socket = {
    data: { user: { id: new mongoose.Types.ObjectId().toString() } },
    async join() {
      joinCalled = true;
    },
  };

  try {
    await assert.rejects(
      joinAuthenticatedSocketRoom(
        socket,
        new mongoose.Types.ObjectId().toString(),
      ),
      (error) => {
        assert.equal(error.statusCode, 403);
        assert.equal(error.code, "ROOM_MEMBERSHIP_REQUIRED");
        return true;
      },
    );
    assert.equal(joinCalled, false);
  } finally {
    Room.exists = previousExists;
  }
});

test("socket rejects malformed room IDs", async () => {
  await assert.rejects(
    joinAuthenticatedSocketRoom(
      { data: { user: { id: new mongoose.Types.ObjectId().toString() } } },
      "not-a-room-id",
    ),
    (error) => {
      assert.equal(error.statusCode, 400);
      assert.equal(error.code, "INVALID_ROOM_ID");
      return true;
    },
  );
});

test("room participant presence reports unique authenticated socket users", async () => {
  const roomId = new mongoose.Types.ObjectId().toString();
  const firstUserId = new mongoose.Types.ObjectId().toString();
  const secondUserId = new mongoose.Types.ObjectId().toString();
  const emitted = [];
  const io = {
    in(id) {
      assert.equal(id, roomId);
      return {
        async fetchSockets() {
          return [
            { data: { user: { id: firstUserId } } },
            { data: { user: { id: firstUserId } } },
            { data: { user: { id: secondUserId } } },
            { data: {} },
          ];
        },
      };
    },
    to(id) {
      assert.equal(id, roomId);
      return {
        emit(event, payload) {
          emitted.push({ event, payload });
        },
      };
    },
  };

  assert.deepEqual(await getConnectedRoomUserIds(io, roomId), [
    firstUserId,
    secondUserId,
  ]);
  assert.deepEqual(await broadcastRoomParticipants(io, roomId), [
    firstUserId,
    secondUserId,
  ]);
  assert.deepEqual(emitted, [{
    event: "room:participants:updated",
    payload: { roomId, userIds: [firstUserId, secondUserId] },
  }]);
});

test("laser payloads are normalized and reject malformed paths", () => {
  assert.deepEqual(normalizeLaserStroke({
    id: "laser-1",
    points: [10, 20, -30, 40],
    stroke: "red",
    strokeWidth: 1000,
  }), {
    id: "laser-1",
    type: "laser",
    points: [10, 20, -30, 40],
    strokeWidth: 3,
    opacity: 1,
    tension: 0.45,
  });
  assert.equal(normalizeLaserStroke({ id: "bad", points: [1, Infinity] }), null);
  assert.equal(normalizeLaserStroke({ id: "bad", points: [1] }), null);
});

test("laser relay requires accepted room access and drawing permission", async () => {
  const previousFindOne = Room.findOne;
  const userId = new mongoose.Types.ObjectId().toString();
  const roomId = new mongoose.Types.ObjectId().toString();
  let filter;
  Room.findOne = (query) => {
    filter = query;
    return {
      select(selection) {
        assert.equal(
          selection,
          "hostId members.userId members.canDraw members.membershipStatus",
        );
        return {
          lean: async () => ({
            hostId: new mongoose.Types.ObjectId(),
            members: [{
              userId: new mongoose.Types.ObjectId(userId),
              membershipStatus: "accepted",
              canDraw: true,
            }],
          }),
        };
      },
    };
  };
  const socket = { data: { user: { id: userId } } };

  try {
    assert.equal(await canSendRoomLaser(socket, roomId), true);
    assert.deepEqual(filter, {
      _id: roomId,
      status: "active",
      members: {
        $elemMatch: {
          userId,
          membershipStatus: "accepted",
        },
      },
    });
  } finally {
    Room.findOne = previousFindOne;
  }
});

test("authorized room laser updates are relayed to other room sockets", async () => {
  const previousFind = Room.find;
  const previousFindOne = Room.findOne;
  const userId = new mongoose.Types.ObjectId().toString();
  const roomId = new mongoose.Types.ObjectId().toString();
  const socketHandlers = new Map();
  const relayedEvents = [];
  Room.find = () => ({
    select: () => ({ lean: async () => [] }),
  });
  Room.findOne = () => ({
    select: () => ({
      lean: async () => ({
        hostId: new mongoose.Types.ObjectId(),
        members: [{
          userId: new mongoose.Types.ObjectId(userId),
          membershipStatus: "accepted",
          canDraw: true,
        }],
      }),
    }),
  });
  const io = {
    on(event, handler) {
      assert.equal(event, "connection");
      this.connectionHandler = handler;
    },
    to(targetRoomId) {
      assert.equal(targetRoomId, roomId);
      return {
        except(socketId) {
          assert.equal(socketId, "sender-socket");
          return {
            emit(event, payload) {
              relayedEvents.push({ event, payload });
            },
          };
        },
      };
    },
  };
  const socket = {
    id: "sender-socket",
    data: { user: { id: userId } },
    rooms: new Set([roomId]),
    join: async () => {},
    on(event, handler) {
      socketHandlers.set(event, handler);
    },
    emit: () => {},
  };

  try {
    registerSocketHandlers(io);
    io.connectionHandler(socket);
    await socketHandlers.get("room:laser:update")({
      roomId,
      stroke: { id: "laser-2", points: [1, 2, 3, 4] },
    });

    assert.deepEqual(relayedEvents, [{
      event: "room:laser:update",
      payload: {
        roomId,
        userId,
        stroke: {
          id: "laser-2",
          type: "laser",
          points: [1, 2, 3, 4],
          strokeWidth: 3,
          opacity: 1,
          tension: 0.45,
        },
      },
    }]);
  } finally {
    Room.find = previousFind;
    Room.findOne = previousFindOne;
  }
});
