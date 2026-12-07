import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import {
  createRoom as createRoomController,
  listRoomMembers as listRoomMembersController,
  approveRoomRequest as approveRoomRequestController,
  joinRoom,
  rejectRoomRequest as rejectRoomRequestController,
} from "../src/controllers/roomController.js";
import Board from "../src/models/Board.js";
import PersonalBoard from "../src/models/PersonalBoard.js";
import Room from "../src/models/Room.js";
import RoomMessage from "../src/models/RoomMessage.js";
import { getUserSocketRoom } from "../src/sockets/index.js";
import {
  acceptRoomRequest,
  assignPresenter,
  assignRoomHostToConnectedMember,
  createRoomForUser,
  endRoomIfEmpty,
  endRoomForUser,
  getPendingRequests,
  getDrawingPermission,
  getRoomMembers,
  leaveRoomForUser,
  joinRoomForUser,
  renameRoomForHost,
  rejectRoomRequest,
  setMemberDrawPermission,
} from "../src/services/roomService.js";

test("room creation stores the authenticated user as host and presenter", async () => {
  const previousCreate = Room.create;
  const userId = new mongoose.Types.ObjectId().toString();
  let created;
  Room.create = async (values) => {
    created = values;
    return {
      _id: new mongoose.Types.ObjectId(),
      ...values,
      members: values.members,
    };
  };

  try {
    const result = await createRoomForUser(userId, "Project kickoff");

    assert.match(result.roomCode, /^[A-F0-9]{10}$/);
    assert.equal(result.role, "host");
    assert.equal(result.hostId, userId);
    assert.equal(result.presenterId, userId);
    assert.equal(result.membershipStatus, "accepted");
    assert.equal(result.canDraw, true);
    assert.equal(result.permissions.allowAllToDraw, false);
    assert.equal(created.roomName, "Project kickoff");
    assert.equal(created.hostId.toString(), userId);
    assert.equal(created.members[0].userId.toString(), userId);
    assert.equal(created.members[0].role, "host");
  } finally {
    Room.create = previousCreate;
  }
});

test("room creation does not join the host's dashboard socket to live updates", async () => {
  const previousCreate = Room.create;
  const userId = new mongoose.Types.ObjectId().toString();
  const roomId = new mongoose.Types.ObjectId();
  let ioRequested = false;
  let responseStatus;
  Room.create = async (values) => ({ _id: roomId, ...values });

  try {
    await createRoomController(
      {
        app: {
          get() {
            ioRequested = true;
            return { in: () => assert.fail("room creation should not join live sockets") };
          },
        },
        body: { roomName: "Live session" },
        userId,
      },
      {
        status(status) {
          responseStatus = status;
          return this;
        },
        json() {},
      },
      (error) => {
        assert.ifError(error);
      },
    );

    assert.equal(responseStatus, 201);
    assert.equal(ioRequested, false);
  } finally {
    Room.create = previousCreate;
  }
});

test("approved members are notified but do not join the room until opening its board", async () => {
  const previousFindById = Room.findById;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId().toString();
  const participantId = new mongoose.Types.ObjectId().toString();
  const participant = {
    userId: new mongoose.Types.ObjectId(participantId),
    role: "participant",
    membershipStatus: "waiting",
  };
  const room = {
    _id: roomId,
    hostId: new mongoose.Types.ObjectId(hostId),
    status: "active",
    members: [participant],
    pendingRequests: [{ userId: participant.userId, status: "waiting" }],
    async save() {},
  };
  const events = [];
  Room.findById = async () => room;
  const io = {
    in(target) {
      assert.equal(target, roomId.toString());
      return {
        async fetchSockets() {
          return [];
        },
      };
    },
    to(target) {
      return {
        emit(event, payload) {
          events.push({ target, event, payload });
        },
      };
    },
  };

  try {
    await approveRoomRequestController(
      {
        app: { get: () => io },
        params: { roomId: roomId.toString(), userId: participantId },
        userId: hostId,
      },
      {
        status(status) {
          assert.equal(status, 200);
          return this;
        },
        json() {},
      },
      (error) => {
        assert.ifError(error);
      },
    );

    assert.equal(participant.membershipStatus, "accepted");
    assert.ok(events.some(({ target, event }) => (
      target === getUserSocketRoom(participantId) && event === "room:accepted"
    )));
  } finally {
    Room.findById = previousFindById;
  }
});

test("only the host can rename a room board", async () => {
  const previousFindById = Room.findById;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const room = {
    _id: roomId,
    hostId,
    roomName: "Old name",
    async save() {},
  };
  Room.findById = async () => room;

  try {
    const result = await renameRoomForHost(roomId.toString(), hostId.toString(), "  New name  ");
    assert.equal(room.roomName, "New name");
    assert.deepEqual(result, {
      roomId: roomId.toString(),
      roomName: "New name",
    });

    await assert.rejects(
      renameRoomForHost(
        roomId.toString(),
        new mongoose.Types.ObjectId().toString(),
        "Another name",
      ),
      (error) => {
        assert.equal(error.statusCode, 403);
        assert.equal(error.code, "HOST_REQUIRED");
        return true;
      },
    );
  } finally {
    Room.findById = previousFindById;
  }
});

test("joining an existing room stores one participant membership", async () => {
  const previousFindOne = Room.findOne;
  const userId = new mongoose.Types.ObjectId().toString();
  const room = {
    _id: new mongoose.Types.ObjectId(),
    roomCode: "ABC123",
    roomName: "Whiteboard ABC123",
    hostId: new mongoose.Types.ObjectId(),
    presenterId: new mongoose.Types.ObjectId(),
    permissions: { allowAllToDraw: false },
    status: "active",
    members: [],
    pendingRequests: [],
    saves: 0,
    async save() {
      this.saves += 1;
    },
  };
  Room.findOne = async (filter) => {
    assert.deepEqual(filter, { roomCode: "ABC123" });
    return room;
  };

  try {
    const firstResult = await joinRoomForUser(userId, "ABC123");
    const secondResult = await joinRoomForUser(userId, "ABC123");

    assert.equal(firstResult.role, "participant");
    assert.equal(secondResult.role, "participant");
    assert.equal(firstResult.membershipStatus, "waiting");
    assert.equal(secondResult.membershipStatus, "waiting");
    assert.equal(room.members.length, 1);
    assert.equal(room.members[0].userId.toString(), userId);
    assert.equal(room.members[0].role, "participant");
    assert.equal(room.members[0].membershipStatus, "waiting");
    assert.equal(room.saves, 1);
    assert.equal(room.pendingRequests.length, 1);
    assert.equal(room.pendingRequests[0].userId.toString(), userId);
    assert.equal(room.pendingRequests[0].status, "waiting");
  } finally {
    Room.findOne = previousFindOne;
  }
});

test("host can list pending requests with requester details", async () => {
  const previousFindOne = Room.findOne;
  const roomId = new mongoose.Types.ObjectId().toString();
  const hostId = new mongoose.Types.ObjectId().toString();
  const userId = new mongoose.Types.ObjectId();
  const requestedAt = new Date();
  let filter;
  Room.findOne = (query) => {
    filter = query;
    return {
      async populate(options) {
        assert.deepEqual(options, {
          path: "pendingRequests.userId",
          select: "displayName",
        });
        return {
          pendingRequests: [{
            userId: {
              _id: userId,
              displayName: "Ada Lovelace",
            },
            requestedAt,
            status: "waiting",
          }],
        };
      },
    };
  };

  try {
    const requests = await getPendingRequests(roomId, hostId);

    assert.deepEqual(filter, { _id: roomId, hostId, status: "active" });
    assert.deepEqual(requests, [{
      userId: userId.toString(),
      displayName: "Ada Lovelace",
      requestedAt,
      status: "waiting",
    }]);
  } finally {
    Room.findOne = previousFindOne;
  }
});

test("room member responses expose the persistent microphone lock", async () => {
  const previousFindById = Room.findById;
  const roomId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const room = {
    _id: roomId,
    presenterId: userId,
    status: "active",
    members: [{
      userId: { _id: userId, displayName: "Host" },
      role: "host",
      membershipStatus: "accepted",
      microphoneLocked: true,
    }],
  };
  Room.findById = () => ({
    async populate(options) {
      assert.deepEqual(options, {
        path: "members.userId",
        select: "displayName",
      });
      return room;
    },
  });

  try {
    const members = await getRoomMembers(roomId.toString(), userId.toString());
    assert.equal(members[0].microphoneLocked, true);
  } finally {
    Room.findById = previousFindById;
  }
});

test("room members API includes live Socket.IO presence", async () => {
  const previousFindById = Room.findById;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const participantId = new mongoose.Types.ObjectId();
  const room = {
    _id: roomId,
    presenterId: hostId,
    status: "active",
    members: [
      {
        userId: { _id: hostId, displayName: "Host" },
        role: "host",
        membershipStatus: "accepted",
        canDraw: true,
        microphoneLocked: false,
      },
      {
        userId: { _id: participantId, displayName: "Participant" },
        role: "participant",
        membershipStatus: "accepted",
        canDraw: false,
        microphoneLocked: true,
      },
    ],
  };
  Room.findById = () => ({
    async populate() {
      return room;
    },
  });
  const io = {
    in(id) {
      assert.equal(id, roomId.toString());
      return {
        async fetchSockets() {
          return [{ data: { user: { id: participantId.toString() } } }];
        },
      };
    },
  };
  const response = {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };

  try {
    await listRoomMembersController(
      {
        params: { roomId: roomId.toString() },
        userId: hostId.toString(),
        app: { get: () => io },
      },
      response,
      (error) => {
        throw error;
      },
    );

    assert.equal(response.statusCode, 200);
    assert.deepEqual(
      response.body.members.map(({ userId, isConnected }) => [userId, isConnected]),
      [
        [hostId.toString(), false],
        [participantId.toString(), true],
      ],
    );
    assert.equal(response.body.members[1].microphoneLocked, true);
  } finally {
    Room.findById = previousFindById;
  }
});

test("host approval accepts the participant and removes the pending request", async () => {
  const previousFindById = Room.findById;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const participantId = new mongoose.Types.ObjectId();
  const member = {
    userId: participantId,
    role: "participant",
    membershipStatus: "waiting",
  };
  const room = {
    _id: roomId,
    hostId,
    status: "active",
    members: [member],
    pendingRequests: [{ userId: participantId, status: "waiting" }],
    saves: 0,
    async save() {
      this.saves += 1;
    },
  };
  Room.findById = async (id) => {
    assert.equal(id, roomId.toString());
    return room;
  };

  try {
    const result = await acceptRoomRequest(
      roomId.toString(),
      hostId.toString(),
      participantId.toString(),
    );

    assert.deepEqual(result, {
      roomId: roomId.toString(),
      userId: participantId.toString(),
      membershipStatus: "accepted",
    });
    assert.equal(member.membershipStatus, "accepted");
    assert.deepEqual(room.pendingRequests, []);
    assert.equal(room.saves, 1);
  } finally {
    Room.findById = previousFindById;
  }
});

test("only the room host can accept a pending request", async () => {
  const previousFindById = Room.findById;
  const room = {
    _id: new mongoose.Types.ObjectId(),
    hostId: new mongoose.Types.ObjectId(),
    status: "active",
    members: [],
    pendingRequests: [],
    async save() {
      assert.fail("unauthorized host must not save changes");
    },
  };
  Room.findById = async () => room;

  try {
    await assert.rejects(
      acceptRoomRequest(
        room._id.toString(),
        new mongoose.Types.ObjectId().toString(),
        new mongoose.Types.ObjectId().toString(),
      ),
      (error) => {
        assert.equal(error.statusCode, 403);
        assert.equal(error.code, "HOST_REQUIRED");
        return true;
      },
    );
  } finally {
    Room.findById = previousFindById;
  }
});

test("host can reject a pending request so the participant may request again", async () => {
  const previousFindById = Room.findById;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const participantId = new mongoose.Types.ObjectId();
  const participant = {
    userId: participantId,
    role: "participant",
    membershipStatus: "waiting",
    connectionStatus: "online",
  };
  const room = {
    _id: roomId,
    hostId,
    status: "active",
    members: [participant],
    pendingRequests: [{ userId: participantId, status: "waiting" }],
    saves: 0,
    async save() {
      this.saves += 1;
    },
  };
  Room.findById = async (id) => {
    assert.equal(id, roomId.toString());
    return room;
  };

  try {
    const result = await rejectRoomRequest(
      roomId.toString(),
      hostId.toString(),
      participantId.toString(),
    );

    assert.equal(result.membershipStatus, "rejected");
    assert.equal(participant.membershipStatus, "left");
    assert.equal(participant.connectionStatus, "offline");
    assert.deepEqual(room.pendingRequests, []);
    assert.equal(room.saves, 1);
  } finally {
    Room.findById = previousFindById;
  }
});

test("host can grant drawing permission to an accepted participant", async () => {
  const previousFindById = Room.findById;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const participantId = new mongoose.Types.ObjectId();
  const participant = {
    userId: participantId,
    role: "participant",
    membershipStatus: "accepted",
    canDraw: false,
  };
  const room = {
    _id: roomId,
    hostId,
    status: "active",
    members: [participant],
    async save() {},
  };
  Room.findById = async () => room;

  try {
    const result = await setMemberDrawPermission(
      roomId.toString(),
      hostId.toString(),
      participantId.toString(),
      true,
    );

    assert.equal(result.canDraw, true);
    assert.equal(participant.canDraw, true);
  } finally {
    Room.findById = previousFindById;
  }
});

test("non-host cannot grant drawing permission", async () => {
  const previousFindById = Room.findById;
  const room = {
    _id: new mongoose.Types.ObjectId(),
    hostId: new mongoose.Types.ObjectId(),
    status: "active",
    members: [{
      userId: new mongoose.Types.ObjectId(),
      role: "participant",
      membershipStatus: "accepted",
      canDraw: false,
    }],
    async save() {
      assert.fail("non-host must not change permissions");
    },
  };
  Room.findById = async () => room;

  try {
    await assert.rejects(
      setMemberDrawPermission(
        room._id.toString(),
        new mongoose.Types.ObjectId().toString(),
        room.members[0].userId.toString(),
        true,
      ),
      (error) => {
        assert.equal(error.statusCode, 403);
        assert.equal(error.code, "HOST_REQUIRED");
        return true;
      },
    );
  } finally {
    Room.findById = previousFindById;
  }
});

test("drawing permission rejects members who have not been approved", async () => {
  const previousFindById = Room.findById;
  const room = {
    _id: new mongoose.Types.ObjectId(),
    status: "active",
    members: [{
      userId: new mongoose.Types.ObjectId(),
      role: "participant",
      membershipStatus: "accepted",
      canDraw: false,
    }],
  };
  Room.findById = async () => room;

  try {
    await assert.rejects(
      getDrawingPermission(
        room._id.toString(),
        new mongoose.Types.ObjectId().toString(),
      ),
      (error) => {
        assert.equal(error.statusCode, 403);
        assert.equal(error.code, "ROOM_MEMBERSHIP_REQUIRED");
        return true;
      },
    );
    await assert.rejects(
      getDrawingPermission(
        room._id.toString(),
        room.members[0].userId.toString(),
      ),
      (error) => {
        assert.equal(error.statusCode, 403);
        assert.equal(error.code, "DRAW_PERMISSION_REQUIRED");
        return true;
      },
    );
  } finally {
    Room.findById = previousFindById;
  }
});

test("presenter assignment stays separate from drawing permission", async () => {
  const previousFindById = Room.findById;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const previousPresenterId = new mongoose.Types.ObjectId();
  const nextPresenterId = new mongoose.Types.ObjectId();
  const previousPresenter = {
    userId: previousPresenterId,
    role: "presenter",
    membershipStatus: "accepted",
    canDraw: false,
  };
  const nextPresenter = {
    userId: nextPresenterId,
    role: "participant",
    membershipStatus: "accepted",
    canDraw: false,
  };
  const room = {
    _id: roomId,
    hostId,
    presenterId: previousPresenterId,
    status: "active",
    members: [previousPresenter, nextPresenter],
    async save() {},
  };
  Room.findById = async () => room;

  try {
    await assignPresenter(
      roomId.toString(),
      hostId.toString(),
      nextPresenterId.toString(),
    );

    assert.equal(room.presenterId.toString(), nextPresenterId.toString());
    assert.equal(previousPresenter.role, "participant");
    assert.equal(nextPresenter.role, "presenter");
    assert.equal(nextPresenter.canDraw, false);
  } finally {
    Room.findById = previousFindById;
  }
});

test("leaving removes the user's membership and returns the presenter badge to host", async () => {
  const previousFindById = Room.findById;
  const previousBoardFindOne = Board.findOne;
  const previousArchiveUpsert = PersonalBoard.findOneAndUpdate;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const participantId = new mongoose.Types.ObjectId();
  const participant = {
    userId: participantId,
    role: "presenter",
    membershipStatus: "accepted",
    connectionStatus: "online",
    canDraw: true,
  };
  const room = {
    _id: roomId,
    hostId,
    presenterId: participantId,
    status: "active",
    members: [
      {
        userId: hostId,
        role: "host",
        membershipStatus: "accepted",
        connectionStatus: "online",
      },
      participant,
    ],
    pendingRequests: [{ userId: participantId }],
    async save() {},
  };
  const snapshot = [{ id: "shape-1", type: "rectangle" }];
  let archivedCopy;
  Room.findById = async () => room;
  Board.findOne = () => ({
    lean: async () => ({ objects: snapshot, thumbnail: null }),
  });
  PersonalBoard.findOneAndUpdate = async (filter, update) => {
    archivedCopy = { filter, update };
  };

  try {
    const result = await leaveRoomForUser(roomId.toString(), participantId.toString());

    assert.equal(participant.membershipStatus, "left");
    assert.equal(participant.connectionStatus, "offline");
    assert.equal(participant.role, "participant");
    assert.equal(room.presenterId.toString(), hostId.toString());
    assert.deepEqual(room.pendingRequests, []);
    assert.equal(result.newPresenterId, hostId.toString());
    assert.deepEqual(archivedCopy.filter, {
      ownerId: participantId,
      archivedFromRoomId: roomId,
    });
    assert.deepEqual(archivedCopy.update.$set.objects, snapshot);
  } finally {
    Room.findById = previousFindById;
    Board.findOne = previousBoardFindOne;
    PersonalBoard.findOneAndUpdate = previousArchiveUpsert;
  }
});

test("host can leave while the room stays active and another member presents", async () => {
  const previousFindById = Room.findById;
  const previousRandom = Math.random;
  const previousBoardFindOne = Board.findOne;
  const previousArchiveUpsert = PersonalBoard.findOneAndUpdate;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const participantId = new mongoose.Types.ObjectId();
  const otherParticipantId = new mongoose.Types.ObjectId();
  const host = {
    userId: hostId,
    role: "host",
    membershipStatus: "accepted",
    connectionStatus: "online",
  };
  const participant = {
    userId: participantId,
    role: "participant",
    membershipStatus: "accepted",
    connectionStatus: "online",
  };
  const otherParticipant = {
    userId: otherParticipantId,
    role: "participant",
    membershipStatus: "accepted",
    connectionStatus: "online",
  };
  const room = {
    _id: roomId,
    hostId,
    presenterId: hostId,
    status: "active",
    members: [host, participant, otherParticipant],
    pendingRequests: [],
    async save() {},
  };
  Math.random = () => 0.99;
  let archivedOwnerId;
  Room.findById = async () => room;
  Board.findOne = () => ({
    lean: async () => ({ objects: [], thumbnail: null }),
  });
  PersonalBoard.findOneAndUpdate = async (filter) => {
    archivedOwnerId = filter.ownerId.toString();
  };

  try {
    const result = await leaveRoomForUser(roomId.toString(), hostId.toString());

    assert.equal(room.status, "active");
    assert.equal(host.membershipStatus, "left");
    assert.equal(host.connectionStatus, "offline");
    assert.equal(room.hostId.toString(), otherParticipantId.toString());
    assert.equal(host.role, "participant");
    assert.equal(host.canDraw, false);
    assert.equal(participant.role, "participant");
    assert.equal(otherParticipant.role, "host");
    assert.equal(otherParticipant.canDraw, true);
    assert.equal(room.presenterId.toString(), otherParticipantId.toString());
    assert.equal(result.newPresenterId, otherParticipantId.toString());
    assert.equal(result.newHostId, otherParticipantId.toString());
    assert.equal(result.hostId, otherParticipantId.toString());
    assert.equal(archivedOwnerId, hostId.toString());
  } finally {
    Room.findById = previousFindById;
    Math.random = previousRandom;
    Board.findOne = previousBoardFindOne;
    PersonalBoard.findOneAndUpdate = previousArchiveUpsert;
  }
});

test("a host leaving an otherwise empty room ends it instead of leaving it without a host", async () => {
  const previousFindById = Room.findById;
  const previousBoardFindOne = Board.findOne;
  const previousBoardDeleteOne = Board.deleteOne;
  const previousRoomDeleteOne = Room.deleteOne;
  const previousRoomMessageDeleteMany = RoomMessage.deleteMany;
  const previousArchiveUpsert = PersonalBoard.findOneAndUpdate;
  const previousArchiveFind = PersonalBoard.find;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const room = {
    _id: roomId,
    hostId,
    presenterId: hostId,
    status: "active",
    members: [{
      userId: hostId,
      role: "host",
      membershipStatus: "accepted",
      connectionStatus: "online",
    }],
    pendingRequests: [],
    async save() {},
  };
  let roomDeleted = false;
  Room.findById = async () => room;
  Board.findOne = () => ({ lean: async () => null });
  Board.deleteOne = async () => {};
  Room.deleteOne = async () => {
    roomDeleted = true;
  };
  RoomMessage.deleteMany = async () => {};
  PersonalBoard.findOneAndUpdate = async () => {};
  PersonalBoard.find = () => ({
    select() {
      return this;
    },
    lean: async () => [{ ownerId: hostId }],
  });

  try {
    const result = await leaveRoomForUser(roomId.toString(), hostId.toString());

    assert.equal(result.status, "ended");
    assert.equal(room.status, "ending");
    assert.equal(roomDeleted, true);
    assert.deepEqual(result.archivedUserIds, [hostId.toString()]);
  } finally {
    Room.findById = previousFindById;
    Board.findOne = previousBoardFindOne;
    Board.deleteOne = previousBoardDeleteOne;
    Room.deleteOne = previousRoomDeleteOne;
    RoomMessage.deleteMany = previousRoomMessageDeleteMany;
    PersonalBoard.findOneAndUpdate = previousArchiveUpsert;
    PersonalBoard.find = previousArchiveFind;
  }
});

test("a host who has left cannot continue using host controls", async () => {
  const previousFindById = Room.findById;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  Room.findById = async () => ({
    _id: roomId,
    hostId,
    status: "active",
    members: [{
      userId: hostId,
      role: "host",
      membershipStatus: "left",
    }],
    async save() {},
  });

  try {
    await assert.rejects(
      renameRoomForHost(roomId.toString(), hostId.toString(), "Changed"),
      (error) => {
        assert.equal(error.statusCode, 403);
        assert.equal(error.code, "HOST_REQUIRED");
        return true;
      },
    );
  } finally {
    Room.findById = previousFindById;
  }
});

test("the sole connected accepted member becomes host when the previous host is offline", async () => {
  const previousFindOne = Room.findOne;
  const roomId = new mongoose.Types.ObjectId();
  const previousHostId = new mongoose.Types.ObjectId();
  const memberId = new mongoose.Types.ObjectId();
  const room = {
    _id: roomId,
    hostId: previousHostId,
    members: [
      { userId: previousHostId, role: "host", membershipStatus: "accepted" },
      { userId: memberId, role: "participant", membershipStatus: "accepted" },
    ],
    async save() {},
  };
  Room.findOne = async () => room;

  try {
    const result = await assignRoomHostToConnectedMember(roomId.toString(), [
      memberId.toString(),
    ]);

    assert.equal(result.hostId, memberId.toString());
    assert.equal(room.hostId.toString(), memberId.toString());
    assert.equal(room.members[0].role, "participant");
    assert.equal(room.members[1].role, "host");
    assert.equal(room.members[0].canDraw, false);
    assert.equal(room.members[1].canDraw, true);
  } finally {
    Room.findOne = previousFindOne;
  }
});

test("ending a room archives a personal copy for retained members and removes shared data", async () => {
  const previousFindById = Room.findById;
  const previousFindOneAndUpdate = Room.findOneAndUpdate;
  const previousRoomDeleteOne = Room.deleteOne;
  const previousRoomMessageDeleteMany = RoomMessage.deleteMany;
  const previousBoardFindOne = Board.findOne;
  const previousBoardDeleteOne = Board.deleteOne;
  const previousArchiveUpsert = PersonalBoard.findOneAndUpdate;
  const previousArchiveFind = PersonalBoard.find;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const participantId = new mongoose.Types.ObjectId();
  const leftId = new mongoose.Types.ObjectId();
  const waitingId = new mongoose.Types.ObjectId();
  const room = {
    _id: roomId,
    hostId,
    status: "active",
    members: [
      { userId: hostId, membershipStatus: "accepted", connectionStatus: "online" },
      { userId: participantId, membershipStatus: "accepted", connectionStatus: "online" },
      { userId: leftId, membershipStatus: "left", connectionStatus: "offline" },
      { userId: waitingId, membershipStatus: "waiting", connectionStatus: "online" },
    ],
    pendingRequests: [{ userId: waitingId }],
  };
  const boardObjects = [{ id: "shape-1", type: "rectangle" }];
  const archivedCopies = [];
  let roomDeleted = false;
  let boardDeleted = false;
  let roomMessagesDeleted = false;
  Room.findById = async () => room;
  Room.findOneAndUpdate = async (filter, update) => {
    assert.deepEqual(filter, {
      _id: roomId,
      hostId: hostId.toString(),
      status: "active",
    });
    assert.deepEqual(update, { $set: { status: "ending" } });
    room.status = "ending";
    return room;
  };
  Room.deleteOne = async (filter) => {
    assert.deepEqual(filter, { _id: roomId });
    roomDeleted = true;
  };
  Board.findOne = () => ({
    lean: async () => ({
      objects: boardObjects,
      thumbnail: "data:image/jpeg;base64,ZmFrZQ==",
    }),
  });
  Board.deleteOne = async (filter) => {
    assert.deepEqual(filter, { roomId });
    boardDeleted = true;
  };
  RoomMessage.deleteMany = async (filter) => {
    assert.deepEqual(filter, { roomId });
    roomMessagesDeleted = true;
  };
  PersonalBoard.findOneAndUpdate = async (filter, update, options) => {
    archivedCopies.push({ filter, update, options });
  };
  PersonalBoard.find = (filter) => {
    assert.deepEqual(filter, { archivedFromRoomId: roomId });
    return {
      select(fields) {
        assert.equal(fields, "ownerId");
        return this;
      },
      lean: async () => [
        { ownerId: hostId },
        { ownerId: participantId },
      ],
    };
  };

  try {
    const result = await endRoomForUser(roomId.toString(), hostId.toString());

    assert.equal(result.status, "ended");
    assert.ok(result.userIds.includes(hostId.toString()));
    assert.ok(result.userIds.includes(participantId.toString()));
    assert.ok(result.userIds.includes(leftId.toString()));
    assert.ok(result.userIds.includes(waitingId.toString()));
    assert.deepEqual(
      result.archivedUserIds.sort(),
      [hostId.toString(), participantId.toString()].sort(),
    );
    assert.equal(archivedCopies.length, 2);
    assert.deepEqual(
      archivedCopies.map(({ filter }) => filter.ownerId.toString()).sort(),
      [hostId.toString(), participantId.toString()].sort(),
    );
    assert.ok(archivedCopies.every(({ update }) =>
      update.$set.objects === boardObjects,
    ));
    assert.equal(roomDeleted, true);
    assert.equal(boardDeleted, true);
    assert.equal(roomMessagesDeleted, true);
  } finally {
    Room.findById = previousFindById;
    Room.findOneAndUpdate = previousFindOneAndUpdate;
    Room.deleteOne = previousRoomDeleteOne;
    RoomMessage.deleteMany = previousRoomMessageDeleteMany;
    Board.findOne = previousBoardFindOne;
    Board.deleteOne = previousBoardDeleteOne;
    PersonalBoard.findOneAndUpdate = previousArchiveUpsert;
    PersonalBoard.find = previousArchiveFind;
  }
});

test("an empty room can be claimed and ended without a host", async () => {
  const previousFindOneAndUpdate = Room.findOneAndUpdate;
  const previousFindOne = Room.findOne;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const room = {
    _id: roomId,
    hostId,
    status: "active",
    members: [{
      userId: hostId,
      membershipStatus: "accepted",
    }],
    pendingRequests: [],
  };
  let roomDeleted = false;
  let updateFilter;
  Room.findOneAndUpdate = async (filter, update) => {
    updateFilter = filter;
    assert.deepEqual(update, { $set: { status: "ending" } });
    room.status = "ending";
    return room;
  };
  Room.findOne = async () => null;
  const previousBoardFindOne = Board.findOne;
  const previousBoardDeleteOne = Board.deleteOne;
  const previousRoomDeleteOne = Room.deleteOne;
  const previousRoomMessageDeleteMany = RoomMessage.deleteMany;
  const previousArchiveUpsert = PersonalBoard.findOneAndUpdate;
  const previousArchiveFind = PersonalBoard.find;
  Board.findOne = () => ({ lean: async () => null });
  Board.deleteOne = async () => {};
  Room.deleteOne = async () => {
    roomDeleted = true;
  };
  RoomMessage.deleteMany = async () => {};
  PersonalBoard.findOneAndUpdate = async () => {};
  PersonalBoard.find = () => ({
    select() {
      return this;
    },
    lean: async () => [{ ownerId: hostId }],
  });

  try {
    const result = await endRoomIfEmpty(roomId.toString());

    assert.deepEqual(updateFilter, { _id: roomId.toString(), status: "active" });
    assert.equal(result.status, "ended");
    assert.ok(result.userIds.includes(hostId.toString()));
    assert.deepEqual(result.archivedUserIds, [hostId.toString()]);
    assert.equal(roomDeleted, true);
  } finally {
    Room.findOneAndUpdate = previousFindOneAndUpdate;
    Room.findOne = previousFindOne;
    Board.findOne = previousBoardFindOne;
    Board.deleteOne = previousBoardDeleteOne;
    Room.deleteOne = previousRoomDeleteOne;
    RoomMessage.deleteMany = previousRoomMessageDeleteMany;
    PersonalBoard.findOneAndUpdate = previousArchiveUpsert;
    PersonalBoard.find = previousArchiveFind;
  }
});

test("joining an unknown room fails without creating membership", async () => {
  const previousFindOne = Room.findOne;
  Room.findOne = async () => null;

  try {
    await assert.rejects(
      joinRoomForUser(new mongoose.Types.ObjectId().toString(), "MISSING"),
      (error) => {
        assert.equal(error.statusCode, 404);
        assert.equal(error.code, "ROOM_NOT_FOUND");
        return true;
      },
    );
  } finally {
    Room.findOne = previousFindOne;
  }
});

test("room schema defaults drawing permission to disabled", () => {
  const userId = new mongoose.Types.ObjectId();
  const room = new Room({
    roomCode: "ABC123",
    roomName: "Whiteboard ABC123",
    hostId: userId,
    presenterId: userId,
  });

  assert.equal(room.permissions.allowAllToDraw, false);
  assert.equal(room.status, "active");
  assert.deepEqual(room.members, []);
});

test("room members start with microphone unlocked", () => {
  const userId = new mongoose.Types.ObjectId();
  const room = new Room({
    roomCode: "ABC123",
    roomName: "Whiteboard ABC123",
    hostId: userId,
    presenterId: userId,
    members: [{ userId, role: "host" }],
  });

  assert.equal(room.members[0].microphoneLocked, false);
});

test("room join requests are sent directly to the host's authenticated socket", async () => {
  const previousFindOne = Room.findOne;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const requesterId = new mongoose.Types.ObjectId().toString();
  const room = {
    _id: roomId,
    roomCode: "ABC123",
    roomName: "Planning board",
    hostId,
    presenterId: hostId,
    permissions: { allowAllToDraw: false },
    status: "active",
    members: [],
    pendingRequests: [],
    async save() {},
  };
  let destination;
  let emittedEvent;
  let responseStatus;
  let responseBody;
  Room.findOne = async () => room;
  const io = {
    to(target) {
      destination = target;
      return {
        emit(eventName, payload) {
          emittedEvent = { eventName, payload };
        },
      };
    },
  };

  try {
    await joinRoom(
      {
        app: { get: () => io },
        body: { roomCode: "ABC123" },
        userId: requesterId,
        user: { id: requesterId, displayName: "Participant" },
      },
      {
        status(status) {
          responseStatus = status;
          return this;
        },
        json(body) {
          responseBody = body;
          return this;
        },
      },
      (error) => {
        assert.ifError(error);
      },
    );

    assert.equal(responseStatus, 200);
    assert.equal(responseBody.room.membershipStatus, "waiting");
    assert.equal(destination, getUserSocketRoom(hostId.toString()));
    assert.equal(emittedEvent.eventName, "room:request");
    assert.equal(emittedEvent.payload.roomId, roomId.toString());
    assert.equal(emittedEvent.payload.user.id, requesterId);
  } finally {
    Room.findOne = previousFindOne;
  }
});

test("room rejection notifies the requester through their authenticated socket", async () => {
  const previousFindById = Room.findById;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const requesterId = new mongoose.Types.ObjectId();
  const room = {
    _id: roomId,
    hostId,
    status: "active",
    members: [{
      userId: requesterId,
      role: "participant",
      membershipStatus: "waiting",
      connectionStatus: "online",
    }],
    pendingRequests: [{ userId: requesterId, status: "waiting" }],
    async save() {},
  };
  const emissions = [];
  let responseStatus;
  let responseBody;
  Room.findById = async () => room;
  const io = {
    to(target) {
      return {
        emit(eventName, payload) {
          emissions.push({ target, eventName, payload });
        },
      };
    },
  };

  try {
    await rejectRoomRequestController(
      {
        app: { get: () => io },
        params: {
          roomId: roomId.toString(),
          userId: requesterId.toString(),
        },
        userId: hostId.toString(),
      },
      {
        status(status) {
          responseStatus = status;
          return this;
        },
        json(body) {
          responseBody = body;
          return this;
        },
      },
      (error) => {
        assert.ifError(error);
      },
    );

    assert.equal(responseStatus, 200);
    assert.equal(responseBody.room.membershipStatus, "rejected");
    assert.deepEqual(emissions[0], {
      target: getUserSocketRoom(requesterId.toString()),
      eventName: "room:rejected",
      payload: {
        roomId: roomId.toString(),
        userId: requesterId.toString(),
      },
    });
  } finally {
    Room.findById = previousFindById;
  }
});
