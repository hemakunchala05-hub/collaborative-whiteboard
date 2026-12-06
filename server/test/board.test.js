import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import { saveBoard as saveRoomBoardController } from "../src/controllers/boardController.js";
import Board from "../src/models/Board.js";
import Room from "../src/models/Room.js";
import { validateBoardSave } from "../src/middleware/roomValidationMiddleware.js";
import {
  getRoomBoard,
  deleteEndedRoomForUser,
  listRoomsForUser,
  saveRoomBoard,
} from "../src/services/boardService.js";

function makeRoom({ roomId, hostId, userId, status = "ended", canDraw = false }) {
  return {
    _id: roomId,
    hostId,
    roomCode: "ABC123",
    roomName: "Planning board",
    status,
    permissions: { allowAllToDraw: false },
    members: [{
      userId,
      role: "participant",
      membershipStatus: "accepted",
      canDraw,
    }],
  };
}

test("accepted members can edit active boards when drawing is permitted", async () => {
  const previousFindById = Room.findById;
  const previousFindOneAndUpdate = Board.findOneAndUpdate;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const objects = [{ id: "shape-1", type: "rectangle", x: 10, y: 20 }];
  const updatedBoard = {
    objects,
    thumbnail: "data:image/jpeg;base64,ZmFrZQ==",
    version: 5,
    updatedAt: new Date(),
  };
  let filter;
  let update;
  Room.findById = async () => makeRoom({
    roomId,
    hostId,
    userId,
    status: "active",
    canDraw: true,
  });
  Board.findOneAndUpdate = (query, changes) => {
    filter = query;
    update = changes;
    return { lean: async () => updatedBoard };
  };

  try {
    const result = await saveRoomBoard(
      roomId.toString(),
      userId.toString(),
      objects,
      updatedBoard.thumbnail,
      4,
    );

    assert.equal(filter.roomId.toString(), roomId.toString());
    assert.equal(filter.version, 4);
    assert.deepEqual(update.$set.objects, objects);
    assert.equal(update.$inc.version, 1);
    assert.equal(result.board.version, 5);
  } finally {
    Room.findById = previousFindById;
    Board.findOneAndUpdate = previousFindOneAndUpdate;
  }
});

test("active-room board edits still require drawing permission", async () => {
  const previousFindById = Room.findById;
  const previousFindOneAndUpdate = Board.findOneAndUpdate;
  const roomId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  Room.findById = async () => makeRoom({
    roomId,
    hostId: new mongoose.Types.ObjectId(),
    userId,
    status: "active",
  });
  Board.findOneAndUpdate = () => {
    assert.fail("board writes must not run without permission");
  };

  try {
    await assert.rejects(
      saveRoomBoard(
        roomId.toString(),
        userId.toString(),
        [{ id: "shape-1", type: "rectangle" }],
        "data:image/jpeg;base64,ZmFrZQ==",
        0,
      ),
      (error) => {
        assert.equal(error.statusCode, 403);
        assert.equal(error.code, "DRAW_PERMISSION_REQUIRED");
        return true;
      },
    );
  } finally {
    Room.findById = previousFindById;
    Board.findOneAndUpdate = previousFindOneAndUpdate;
  }
});

test("stale board versions return a conflict instead of overwriting newer edits", async () => {
  const previousFindById = Room.findById;
  const previousFindOneAndUpdate = Board.findOneAndUpdate;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  Room.findById = async () => makeRoom({
    roomId,
    hostId,
    userId,
    status: "active",
    canDraw: true,
  });
  Board.findOneAndUpdate = () => ({ lean: async () => null });

  try {
    await assert.rejects(
      saveRoomBoard(
        roomId.toString(),
        userId.toString(),
        [{ id: "shape-1", type: "rectangle" }],
        "data:image/jpeg;base64,ZmFrZQ==",
        2,
      ),
      (error) => {
        assert.equal(error.statusCode, 409);
        assert.equal(error.code, "BOARD_VERSION_CONFLICT");
        return true;
      },
    );
  } finally {
    Room.findById = previousFindById;
    Board.findOneAndUpdate = previousFindOneAndUpdate;
  }
});

test("accepted members can reopen ended boards", async () => {
  const previousFindById = Room.findById;
  const previousFindOne = Board.findOne;
  const roomId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const room = makeRoom({
    roomId,
    hostId: new mongoose.Types.ObjectId(),
    userId,
  });
  const objects = [{ id: "shape-1", type: "ellipse", x: 15, y: 25 }];
  Room.findById = () => ({ lean: async () => room });
  Board.findOne = () => ({
    lean: async () => ({
      objects,
      thumbnail: "data:image/jpeg;base64,ZmFrZQ==",
      version: 3,
      updatedAt: new Date(),
    }),
  });

  try {
    const result = await getRoomBoard(roomId.toString(), userId.toString());

    assert.equal(result.room.status, "ended");
    assert.equal(result.room.canDraw, false);
    assert.deepEqual(result.board.objects, objects);
    assert.equal(result.board.version, 3);
  } finally {
    Room.findById = previousFindById;
    Board.findOne = previousFindOne;
  }
});

test("room history contains accepted rooms and their board previews", async () => {
  const previousFind = Room.find;
  const previousBoardFind = Board.find;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const thumbnail = "data:image/jpeg;base64,ZmFrZQ==";
  const room = {
    _id: roomId,
    hostId,
    roomCode: "ABC123",
    roomName: "Planning board",
    status: "ended",
    createdAt: new Date("2025-01-01T00:00:00Z"),
    permissions: { allowAllToDraw: false },
    members: [{
      userId,
      role: "participant",
      membershipStatus: "accepted",
      canDraw: false,
    }],
  };
  const updatedAt = new Date("2025-02-01T00:00:00Z");
  Room.find = (filter) => {
    assert.deepEqual(filter, {
      members: {
        $elemMatch: {
          userId,
          membershipStatus: "accepted",
        },
      },
    });
    return { lean: async () => [room] };
  };
  Board.find = (filter) => {
    assert.deepEqual(filter, { roomId: { $in: [roomId] } });
    return {
      select(fields) {
        assert.equal(fields, "roomId thumbnail version updatedAt");
        return this;
      },
      lean: async () => [{ roomId, thumbnail, updatedAt }],
    };
  };

  try {
    const rooms = await listRoomsForUser(userId.toString());
    assert.equal(rooms.length, 1);
    assert.equal(rooms[0].roomName, "Planning board");
    assert.equal(rooms[0].status, "ended");
    assert.equal(rooms[0].membershipStatus, "accepted");
    assert.equal(rooms[0].canDraw, false);
    assert.equal(rooms[0].thumbnail, thumbnail);
    assert.equal(rooms[0].updatedAt, updatedAt);
  } finally {
    Room.find = previousFind;
    Board.find = previousBoardFind;
  }
});

test("members who left cannot reopen the active room board", async () => {
  const previousFindById = Room.findById;
  const previousFindOne = Board.findOne;
  const roomId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const room = makeRoom({
    roomId,
    hostId: new mongoose.Types.ObjectId(),
    userId,
    status: "active",
    canDraw: true,
  });
  room.members[0].membershipStatus = "left";
  Room.findById = () => ({ lean: async () => room });
  Board.findOne = () => assert.fail("left members should use their private archive");

  try {
    await assert.rejects(
      getRoomBoard(roomId.toString(), userId.toString()),
      (error) => {
        assert.equal(error.statusCode, 403);
        assert.equal(error.code, "ROOM_MEMBERSHIP_REQUIRED");
        return true;
      },
    );
  } finally {
    Room.findById = previousFindById;
    Board.findOne = previousFindOne;
  }
});

test("members who left see their private archive instead of the active room", async () => {
  const previousFind = Room.find;
  const previousBoardFind = Board.find;
  const userId = new mongoose.Types.ObjectId();
  Room.find = (filter) => {
    assert.deepEqual(filter, {
      members: {
        $elemMatch: {
          userId,
          membershipStatus: "accepted",
        },
      },
    });
    return { lean: async () => [] };
  };
  Board.find = () => assert.fail("no active rooms should be returned");

  try {
    const rooms = await listRoomsForUser(userId.toString());
    assert.deepEqual(rooms, []);
  } finally {
    Room.find = previousFind;
    Board.find = previousBoardFind;
  }
});

test("ended room boards are read-only", async () => {
  const previousFindById = Room.findById;
  const previousFindOneAndUpdate = Board.findOneAndUpdate;
  const roomId = new mongoose.Types.ObjectId();
  const hostId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  Room.findById = async () => makeRoom({ roomId, hostId, userId });
  Board.findOneAndUpdate = () => {
    assert.fail("ended room boards must not be updated");
  };

  try {
    await assert.rejects(
      saveRoomBoard(
        roomId.toString(),
        userId.toString(),
        [{ id: "shape-1", type: "rectangle" }],
        "data:image/jpeg;base64,ZmFrZQ==",
        0,
      ),
      (error) => {
        assert.equal(error.statusCode, 409);
        assert.equal(error.code, "ROOM_ENDED");
        return true;
      },
    );
  } finally {
    Room.findById = previousFindById;
    Board.findOneAndUpdate = previousFindOneAndUpdate;
  }
});

test("users can remove an ended room from their history without deleting other members' copies", async () => {
  const previousFindById = Room.findById;
  const previousRoomDeleteOne = Room.deleteOne;
  const previousBoardDeleteOne = Board.deleteOne;
  const roomId = new mongoose.Types.ObjectId();
  const firstUserId = new mongoose.Types.ObjectId();
  const secondUserId = new mongoose.Types.ObjectId();
  const room = {
    _id: roomId,
    status: "ended",
    members: [
      { userId: firstUserId, membershipStatus: "accepted" },
      { userId: secondUserId, membershipStatus: "left" },
    ],
    saves: 0,
    async save() {
      this.saves += 1;
    },
  };
  let roomDeleteCount = 0;
  let boardDeleteCount = 0;
  Room.findById = async () => room;
  Room.deleteOne = async () => {
    roomDeleteCount += 1;
  };
  Board.deleteOne = async () => {
    boardDeleteCount += 1;
  };

  try {
    await deleteEndedRoomForUser(roomId.toString(), firstUserId.toString());
    assert.equal(room.members.length, 1);
    assert.equal(room.saves, 1);
    assert.equal(roomDeleteCount, 0);
    assert.equal(boardDeleteCount, 0);

    await deleteEndedRoomForUser(roomId.toString(), secondUserId.toString());
    assert.equal(room.members.length, 0);
    assert.equal(roomDeleteCount, 1);
    assert.equal(boardDeleteCount, 1);
  } finally {
    Room.findById = previousFindById;
    Room.deleteOne = previousRoomDeleteOne;
    Board.deleteOne = previousBoardDeleteOne;
  }
});

test("active room boards cannot be deleted", async () => {
  const previousFindById = Room.findById;
  const roomId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  Room.findById = async () => ({
    _id: roomId,
    status: "active",
    members: [{ userId, membershipStatus: "accepted" }],
  });

  try {
    await assert.rejects(
      deleteEndedRoomForUser(roomId.toString(), userId.toString()),
      (error) => {
        assert.equal(error.statusCode, 409);
        assert.equal(error.code, "ROOM_ACTIVE");
        return true;
      },
    );
  } finally {
    Room.findById = previousFindById;
  }
});

test("room board saves broadcast snapshots to the room", async () => {
  const previousFindById = Room.findById;
  const previousFindOneAndUpdate = Board.findOneAndUpdate;
  const roomId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const objects = [{ id: "shape-1", type: "rectangle" }];
  const board = {
    objects,
    thumbnail: "data:image/jpeg;base64,ZmFrZQ==",
    version: 1,
    updatedAt: new Date(),
  };
  const room = makeRoom({
    roomId,
    hostId: userId,
    userId,
    status: "active",
  });
  const emissions = [];
  Room.findById = async () => room;
  Board.findOneAndUpdate = () => ({ lean: async () => board });

  try {
    await saveRoomBoardController(
      {
        app: {
          get: () => ({
            to(target) {
              return {
                emit(eventName, payload) {
                  emissions.push({ target, eventName, payload });
                },
              };
            },
          }),
        },
        params: { roomId: roomId.toString() },
        userId: userId.toString(),
        body: {
          objects,
          thumbnail: board.thumbnail,
          expectedVersion: 0,
        },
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

    assert.deepEqual(emissions, [{
      target: roomId.toString(),
      eventName: "room:board:updated",
      payload: { roomId: roomId.toString(), board },
    }]);
  } finally {
    Room.findById = previousFindById;
    Board.findOneAndUpdate = previousFindOneAndUpdate;
  }
});

test("board-save validation rejects invalid image sources and malformed strokes", () => {
  const invalidBodies = [
    {
      objects: [{
        id: "image-1",
        type: "image",
        x: 0,
        y: 0,
        width: 20,
        height: 20,
        src: "javascript:alert(1)",
      }],
      thumbnail: "data:image/jpeg;base64,ZmFrZQ==",
      expectedVersion: 0,
    },
    {
      objects: [{
        id: "stroke-1",
        type: "stroke",
        points: [0, 0, 10],
      }],
      thumbnail: "data:image/jpeg;base64,ZmFrZQ==",
      expectedVersion: 0,
    },
    {
      objects: [{
        id: "connector-1",
        type: "connector",
        sourceShapeId: "shape-a",
        targetShapeId: "shape-b",
        sourceAnchor: { x: 1.1, y: 0.5 },
      }],
      thumbnail: "data:image/jpeg;base64,ZmFrZQ==",
      expectedVersion: 0,
    },
    {
      objects: [{
        id: "text-1",
        type: "text",
        x: 0,
        y: 0,
        width: 100,
        height: 50,
        text: "Text",
        boxShape: "hexagon",
      }],
      thumbnail: "data:image/jpeg;base64,ZmFrZQ==",
      expectedVersion: 0,
    },
    {
      objects: [{
        id: "sticky-1",
        type: "sticky",
        x: 10,
        y: 20,
        width: 220,
        height: 180,
      }],
      thumbnail: "data:image/jpeg;base64,ZmFrZQ==",
      expectedVersion: 0,
    },
    {
      objects: [{
        id: "sticky-opacity",
        type: "sticky",
        x: 10,
        y: 20,
        width: 220,
        height: 180,
        text: "Opacity must stay in range",
        backgroundOpacity: 1.2,
      }],
      thumbnail: "data:image/jpeg;base64,ZmFrZQ==",
      expectedVersion: 0,
    },
  ];

  for (const body of invalidBodies) {
    let responseStatus;
    let continued = false;
    const response = {
      status(status) {
        responseStatus = status;
        return this;
      },
      json() {},
    };

    validateBoardSave(
      { body },
      response,
      () => {
        continued = true;
      },
    );

    assert.equal(responseStatus, 400);
    assert.equal(continued, false);
  }
});

test("board-save validation accepts tap strokes and tall local images", () => {
  const body = {
    objects: [
      {
        id: "tap",
        type: "stroke",
        points: [5, 5, 5, 5],
        strokeWidth: 3,
      },
      {
        id: "tall-image",
        type: "image",
        x: 10,
        y: 10,
        width: 260,
        height: 0.0325,
        aspectRatio: 8000,
        src: "https://example.com/image.jpg",
      },
      {
        id: "elbow-connector",
        type: "connector",
        sourceShapeId: "shape-a",
        targetShapeId: "shape-b",
        sourceAnchor: { x: 0.35, y: 0 },
        targetAnchor: { x: 1, y: 0.62 },
        route: "elbow",
        arrowStyle: "end",
      },
      {
        id: "ellipse-text",
        type: "text",
        x: 10,
        y: 10,
        width: 100,
        height: 50,
        text: "Text",
        boxShape: "ellipse",
      },
      {
        id: "sticky-note",
        type: "sticky",
        x: 30,
        y: 40,
        width: 220,
        height: 180,
        text: "Remember the next steps",
        background: "#fff2a8",
        backgroundOpacity: 0.72,
        textColor: "#40351b",
      },
    ],
    thumbnail: "data:image/jpeg;base64,ZmFrZQ==",
    expectedVersion: 0,
  };
  let continued = false;
  const response = {
    status() {
      assert.fail("valid board content should pass validation");
    },
    json() {},
  };

  validateBoardSave({ body }, response, () => {
    continued = true;
  });

  assert.equal(continued, true);
});
