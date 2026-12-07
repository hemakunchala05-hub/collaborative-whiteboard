import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import Room from "../src/models/Room.js";
import RoomMessage from "../src/models/RoomMessage.js";
import registerSocketHandlers, {
  broadcastRoomParticipants,
  canSendPresenterCursor,
  canSendRoomLaser,
  cancelScheduledRoomEnd,
  getConnectedRoomUserIds,
  ROOM_EMPTY_GRACE_PERIOD_MS,
  joinAuthenticatedSocketRoom,
  leaveAuthenticatedSocketRoom,
  normalizeLaserStroke,
  normalizePresenterCursor,
  normalizeRoomChatText,
  scheduleRoomEndIfEmpty,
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

test("empty rooms are scheduled for end after the five-minute grace period", async () => {
  const previousFindOneAndUpdate = Room.findOneAndUpdate;
  const previousFindOne = Room.findOne;
  const roomId = new mongoose.Types.ObjectId().toString();
  const events = [];
  let endAttempted = false;
  const io = {
    in(id) {
      assert.equal(id, roomId);
      return {
        async fetchSockets() {
          return [];
        },
      };
    },
    to(id) {
      assert.equal(id, roomId);
      return {
        emit(event, payload) {
          events.push({ event, payload });
        },
      };
    },
  };
  Room.findOneAndUpdate = async (filter) => {
    assert.deepEqual(filter, { _id: roomId, status: "active" });
    endAttempted = true;
    return null;
  };
  Room.findOne = async () => null;

  try {
    assert.equal(ROOM_EMPTY_GRACE_PERIOD_MS, 5 * 60 * 1000);
    scheduleRoomEndIfEmpty(io, roomId, 5);
    await new Promise((resolve) => setTimeout(resolve, 25));

    assert.equal(endAttempted, true);
    assert.ok(events.some(({ event, payload }) =>
      event === "room:participants:updated" &&
      payload.userIds.length === 0,
    ));
  } finally {
    cancelScheduledRoomEnd(roomId);
    Room.findOneAndUpdate = previousFindOneAndUpdate;
    Room.findOne = previousFindOne;
  }
});

test("a reconnect during the grace period prevents automatic room cleanup", async () => {
  const previousFindOneAndUpdate = Room.findOneAndUpdate;
  const previousFindOne = Room.findOne;
  const roomId = new mongoose.Types.ObjectId().toString();
  const userId = new mongoose.Types.ObjectId().toString();
  let endAttempted = false;
  Room.findOneAndUpdate = async () => {
    endAttempted = true;
    return null;
  };
  Room.findOne = async () => null;
  const io = {
    in() {
      return {
        async fetchSockets() {
          return [{ data: { user: { id: userId } } }];
        },
      };
    },
    to() {
      return { emit() {} };
    },
  };

  try {
    scheduleRoomEndIfEmpty(io, roomId, 5);
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(endAttempted, false);
  } finally {
    cancelScheduledRoomEnd(roomId);
    Room.findOneAndUpdate = previousFindOneAndUpdate;
    Room.findOne = previousFindOne;
  }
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

test("presenter cursor coordinates are validated", () => {
  assert.deepEqual(normalizePresenterCursor({ x: 120, y: -40 }), { x: 120, y: -40 });
  assert.equal(normalizePresenterCursor({ x: Infinity, y: 1 }), null);
  assert.equal(normalizePresenterCursor({ x: 10_000_001, y: 1 }), null);
});

test("room chat text is trimmed and bounded", () => {
  assert.equal(normalizeRoomChatText("  hello  "), "hello");
  assert.equal(normalizeRoomChatText("   "), null);
  assert.equal(normalizeRoomChatText("x".repeat(2001)), null);
  assert.equal(normalizeRoomChatText({ text: "hello" }), null);
});

test("private room messages are stored and delivered only to the two users", async () => {
  const previousFindOne = Room.findOne;
  const previousCreate = RoomMessage.create;
  const senderId = new mongoose.Types.ObjectId().toString();
  const recipientId = new mongoose.Types.ObjectId().toString();
  const roomId = new mongoose.Types.ObjectId().toString();
  const savedId = new mongoose.Types.ObjectId();
  const socketHandlers = new Map();
  const emitted = [];
  let createdMessage;
  Room.findOne = (query) => {
    assert.deepEqual(query, {
      _id: roomId,
      status: "active",
      members: {
        $elemMatch: {
          userId: senderId,
          membershipStatus: "accepted",
        },
      },
    });
    return {
      select: () => ({
        lean: async () => ({
          members: [
            { userId: new mongoose.Types.ObjectId(senderId), membershipStatus: "accepted" },
            { userId: new mongoose.Types.ObjectId(recipientId), membershipStatus: "accepted" },
          ],
        }),
      }),
    };
  };
  RoomMessage.create = async (values) => {
    createdMessage = values;
    return {
      _id: savedId,
      ...values,
      createdAt: new Date("2026-12-06T12:00:00.000Z"),
    };
  };
  const io = {
    on(event, handler) {
      assert.equal(event, "connection");
      this.connectionHandler = handler;
    },
    to(target) {
      return {
        to(nextTarget) {
          emitted.push({ target, nextTarget });
          return {
            emit(event, payload) {
              emitted.push({ event, payload });
            },
          };
        },
      };
    },
  };
  const socket = {
    id: "chat-sender",
    data: { user: { id: senderId } },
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
    let acknowledgement;
    await socketHandlers.get("room:chat:send")(
      { roomId, recipientId, text: "  private hello  " },
      (result) => {
        acknowledgement = result;
      },
    );

    assert.deepEqual(createdMessage, {
      roomId,
      senderId,
      recipientId,
      text: "private hello",
      readBy: [senderId],
    });
    assert.deepEqual(emitted, [
      { target: `user:${senderId}`, nextTarget: `user:${recipientId}` },
      {
        event: "room:chat:message",
        payload: {
          id: savedId.toString(),
          roomId,
          senderId,
          recipientId,
          text: "private hello",
          createdAt: "2026-12-06T12:00:00.000Z",
        },
      },
    ]);
    assert.equal(acknowledgement.ok, true);
    assert.equal(acknowledgement.message.id, savedId.toString());
  } finally {
    Room.findOne = previousFindOne;
    RoomMessage.create = previousCreate;
  }
});

test("room messages are stored and broadcast to the room", async () => {
  const previousFindOne = Room.findOne;
  const previousCreate = RoomMessage.create;
  const senderId = new mongoose.Types.ObjectId().toString();
  const roomId = new mongoose.Types.ObjectId().toString();
  const savedId = new mongoose.Types.ObjectId();
  const socketHandlers = new Map();
  const emitted = [];
  Room.findOne = () => ({
    select: () => ({
      lean: async () => ({
        members: [{
          userId: new mongoose.Types.ObjectId(senderId),
          membershipStatus: "accepted",
        }],
      }),
    }),
  });
  RoomMessage.create = async (values) => ({
    _id: savedId,
    ...values,
    createdAt: new Date("2026-12-06T12:00:00.000Z"),
  });
  const io = {
    on(_event, handler) {
      this.connectionHandler = handler;
    },
    to(target) {
      assert.equal(target, roomId);
      return {
        emit(event, payload) {
          emitted.push({ event, payload });
        },
      };
    },
  };
  const socket = {
    id: "group-chat-sender",
    data: { user: { id: senderId } },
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
    await socketHandlers.get("room:chat:send")(
      { roomId, text: "Hello everyone" },
      () => {},
    );

    assert.deepEqual(emitted, [{
      event: "room:chat:message",
      payload: {
        id: savedId.toString(),
        roomId,
        senderId,
        recipientId: null,
        text: "Hello everyone",
        createdAt: "2026-12-06T12:00:00.000Z",
      },
    }]);
  } finally {
    Room.findOne = previousFindOne;
    RoomMessage.create = previousCreate;
  }
});

test("room chat rejects direct messages to non-members", async () => {
  const previousFindOne = Room.findOne;
  const previousCreate = RoomMessage.create;
  const senderId = new mongoose.Types.ObjectId().toString();
  const recipientId = new mongoose.Types.ObjectId().toString();
  const roomId = new mongoose.Types.ObjectId().toString();
  const socketHandlers = new Map();
  let createCalled = false;
  Room.findOne = () => ({
    select: () => ({
      lean: async () => ({
        members: [{
          userId: new mongoose.Types.ObjectId(senderId),
          membershipStatus: "accepted",
        }],
      }),
    }),
  });
  RoomMessage.create = async () => {
    createCalled = true;
  };
  const io = {
    on(_event, handler) {
      this.connectionHandler = handler;
    },
    to: () => ({ emit: () => {} }),
  };
  const socket = {
    id: "chat-sender",
    data: { user: { id: senderId } },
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
    let acknowledgement;
    await socketHandlers.get("room:chat:send")(
      { roomId, recipientId, text: "private hello" },
      (result) => {
        acknowledgement = result;
      },
    );

    assert.equal(acknowledgement.ok, false);
    assert.equal(acknowledgement.code, "CHAT_RECIPIENT_INVALID");
    assert.equal(createCalled, false);
  } finally {
    Room.findOne = previousFindOne;
    RoomMessage.create = previousCreate;
  }
});

test("room chat history returns only the selected private conversation in order", async () => {
  const previousFindOne = Room.findOne;
  const previousFind = RoomMessage.find;
  const userId = new mongoose.Types.ObjectId().toString();
  const recipientId = new mongoose.Types.ObjectId().toString();
  const roomId = new mongoose.Types.ObjectId().toString();
  const earlierId = new mongoose.Types.ObjectId();
  const laterId = new mongoose.Types.ObjectId();
  const earlierTime = new Date("2026-12-06T12:00:00.000Z");
  const laterTime = new Date("2026-12-06T12:01:00.000Z");
  const socketHandlers = new Map();
  Room.findOne = () => ({
    select: () => ({
      lean: async () => ({
        members: [
          { userId: new mongoose.Types.ObjectId(userId), membershipStatus: "accepted" },
          { userId: new mongoose.Types.ObjectId(recipientId), membershipStatus: "accepted" },
        ],
      }),
    }),
  });
  RoomMessage.find = (filter) => {
    assert.deepEqual(filter, {
      roomId,
      $or: [
        { senderId: userId, recipientId },
        { senderId: recipientId, recipientId: userId },
      ],
    });
    return {
      sort: (sort) => {
        assert.deepEqual(sort, { createdAt: -1, _id: -1 });
        return {
          limit: (limit) => {
            assert.equal(limit, 100);
            return {
              lean: async () => [
                {
                  _id: laterId,
                  senderId: new mongoose.Types.ObjectId(recipientId),
                  recipientId: new mongoose.Types.ObjectId(userId),
                  text: "Later",
                  createdAt: laterTime,
                },
                {
                  _id: earlierId,
                  senderId: new mongoose.Types.ObjectId(userId),
                  recipientId: new mongoose.Types.ObjectId(recipientId),
                  text: "Earlier",
                  createdAt: earlierTime,
                },
              ],
            };
          },
        };
      },
    };
  };
  const io = {
    on(_event, handler) {
      this.connectionHandler = handler;
    },
  };
  const socket = {
    id: "chat-reader",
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
    let acknowledgement;
    await socketHandlers.get("room:chat:history")(
      { roomId, recipientId },
      (result) => {
        acknowledgement = result;
      },
    );

    assert.equal(acknowledgement.ok, true);
    assert.deepEqual(
      acknowledgement.messages.map(({ id, text }) => ({ id, text })),
      [
        { id: earlierId.toString(), text: "Earlier" },
        { id: laterId.toString(), text: "Later" },
      ],
    );
  } finally {
    Room.findOne = previousFindOne;
    RoomMessage.find = previousFind;
  }
});

test("room chat unread state separates room messages from private senders", async () => {
  const previousFindOne = Room.findOne;
  const previousCountDocuments = RoomMessage.countDocuments;
  const previousDistinct = RoomMessage.distinct;
  const userId = new mongoose.Types.ObjectId().toString();
  const recipientId = new mongoose.Types.ObjectId().toString();
  const roomId = new mongoose.Types.ObjectId().toString();
  let roomFilter;
  Room.findOne = (filter) => {
    roomFilter = filter;
    return {
      select: () => ({
        lean: async () => ({
          members: [
            { userId: new mongoose.Types.ObjectId(userId), membershipStatus: "accepted" },
            { userId: new mongoose.Types.ObjectId(recipientId), membershipStatus: "accepted" },
          ],
        }),
      }),
    };
  };
  RoomMessage.countDocuments = async (filter) => {
    assert.deepEqual(filter, {
      roomId,
      recipientId: null,
      senderId: { $ne: userId },
      readBy: { $ne: new mongoose.Types.ObjectId(userId) },
    });
    return 2;
  };
  RoomMessage.distinct = async (field, filter) => {
    assert.equal(field, "senderId");
    assert.deepEqual(filter, {
      roomId,
      recipientId: userId,
      senderId: { $ne: userId },
      readBy: { $ne: new mongoose.Types.ObjectId(userId) },
    });
    return [new mongoose.Types.ObjectId(recipientId)];
  };
  const socketHandlers = new Map();
  const io = { on: (_event, handler) => { io.connectionHandler = handler; } };
  const socket = {
    id: "chat-reader",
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
    let acknowledgement;
    await socketHandlers.get("room:chat:unread")(
      { roomId },
      (result) => {
        acknowledgement = result;
      },
    );

    assert.equal(roomFilter.status, "active");
    assert.deepEqual(acknowledgement, {
      ok: true,
      roomUnread: true,
      privateUnreadUserIds: [recipientId],
    });
  } finally {
    Room.findOne = previousFindOne;
    RoomMessage.countDocuments = previousCountDocuments;
    RoomMessage.distinct = previousDistinct;
  }
});

test("reading a private chat marks only that inbox conversation as read", async () => {
  const previousFindOne = Room.findOne;
  const previousUpdateMany = RoomMessage.updateMany;
  const userId = new mongoose.Types.ObjectId().toString();
  const senderId = new mongoose.Types.ObjectId().toString();
  const roomId = new mongoose.Types.ObjectId().toString();
  const socketHandlers = new Map();
  const emitted = [];
  Room.findOne = () => ({
    select: () => ({
      lean: async () => ({
        members: [
          { userId: new mongoose.Types.ObjectId(userId), membershipStatus: "accepted" },
          { userId: new mongoose.Types.ObjectId(senderId), membershipStatus: "accepted" },
        ],
      }),
    }),
  });
  RoomMessage.updateMany = async (filter, update) => {
    assert.deepEqual(filter, {
      roomId,
      senderId,
      recipientId: userId,
      readBy: { $ne: new mongoose.Types.ObjectId(userId) },
    });
    assert.deepEqual(update, {
      $addToSet: { readBy: new mongoose.Types.ObjectId(userId) },
    });
  };
  const io = {
    on(_event, handler) {
      this.connectionHandler = handler;
    },
    to(target) {
      assert.equal(target, `user:${userId}`);
      return {
        emit(event, payload) {
          emitted.push({ event, payload });
        },
      };
    },
  };
  const socket = {
    id: "chat-reader",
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
    let acknowledgement;
    await socketHandlers.get("room:chat:read")(
      { roomId, recipientId: senderId },
      (result) => {
        acknowledgement = result;
      },
    );

    assert.deepEqual(acknowledgement, { ok: true });
    assert.deepEqual(emitted, [{
      event: "room:chat:unread:updated",
      payload: { roomId },
    }]);
  } finally {
    Room.findOne = previousFindOne;
    RoomMessage.updateMany = previousUpdateMany;
  }
});

test("presenter cursor relay requires the current presenter and drawing access", async () => {
  const previousFindOne = Room.findOne;
  const userId = new mongoose.Types.ObjectId().toString();
  const roomId = new mongoose.Types.ObjectId().toString();
  const room = {
    hostId: new mongoose.Types.ObjectId(),
    presenterId: new mongoose.Types.ObjectId(userId),
    permissions: { allowAllToDraw: false },
    members: [{
      userId: new mongoose.Types.ObjectId(userId),
      membershipStatus: "accepted",
      canDraw: true,
    }],
  };
  const socketHandlers = new Map();
  const relayedEvents = [];
  Room.findOne = (query) => {
    assert.deepEqual(query, {
      _id: roomId,
      status: "active",
      presenterId: userId,
      members: {
        $elemMatch: {
          userId,
          membershipStatus: "accepted",
        },
      },
    });
    return {
      select(selection) {
        assert.equal(
          selection,
          "hostId presenterId permissions.allowAllToDraw members.userId members.canDraw members.membershipStatus",
        );
        return { lean: async () => room };
      },
    };
  };
  const io = {
    on(event, handler) {
      assert.equal(event, "connection");
      this.connectionHandler = handler;
    },
    to(targetRoomId) {
      assert.equal(targetRoomId, roomId);
      return {
        except(socketId) {
          assert.equal(socketId, "presenter-socket");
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
    id: "presenter-socket",
    data: { user: { id: userId } },
    rooms: new Set([roomId]),
    join: async () => {},
    on(event, handler) {
      socketHandlers.set(event, handler);
    },
    emit: () => {},
  };

  try {
    assert.equal(await canSendPresenterCursor(socket, roomId), true);
    registerSocketHandlers(io);
    io.connectionHandler(socket);
    await socketHandlers.get("room:presenter:cursor:update")({
      roomId,
      x: 25,
      y: 60,
    });
    await socketHandlers.get("room:presenter:cursor:end")({ roomId });

    assert.deepEqual(relayedEvents, [
      {
        event: "room:presenter:cursor:update",
        payload: { roomId, userId, x: 25, y: 60 },
      },
      {
        event: "room:presenter:cursor:end",
        payload: { roomId, userId },
      },
    ]);
  } finally {
    Room.findOne = previousFindOne;
  }
});

test("non-presenters cannot send presenter cursors", async () => {
  const previousFindOne = Room.findOne;
  const userId = new mongoose.Types.ObjectId().toString();
  const roomId = new mongoose.Types.ObjectId().toString();
  let filter;
  Room.findOne = (query) => {
    filter = query;
    return {
      select: () => ({ lean: async () => null }),
    };
  };

  try {
    assert.equal(
      await canSendPresenterCursor(
        { data: { user: { id: userId } } },
        roomId,
      ),
      false,
    );
    assert.equal(filter.presenterId, userId);
  } finally {
    Room.findOne = previousFindOne;
  }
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
