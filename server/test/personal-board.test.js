import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import PersonalBoard from "../src/models/PersonalBoard.js";
import { validateCreatePersonalBoard } from "../src/middleware/personalBoardValidationMiddleware.js";
import {
  createPersonalBoard,
  deletePersonalBoard,
  getPersonalBoard,
  listPersonalBoards,
  savePersonalBoard,
} from "../src/services/personalBoardService.js";

test("personal board creation requires a non-empty trimmed name", () => {
  const validate = (body) => {
    let status;
    let nextCalled = false;
    const req = { body };
    const res = {
      status(value) {
        status = value;
        return this;
      },
      json(value) {
        this.body = value;
        return this;
      },
    };

    validateCreatePersonalBoard(req, res, () => {
      nextCalled = true;
    });
    return { req, res, status, nextCalled };
  };

  const valid = validate({ boardName: "  Planning  " });
  assert.equal(valid.nextCalled, true);
  assert.equal(valid.req.body.boardName, "Planning");

  const invalid = validate({ boardName: "   " });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.nextCalled, false);
});

test("personal boards are created for their owner and listed with previews", async () => {
  const previousCreate = PersonalBoard.create;
  const previousFind = PersonalBoard.find;
  const userId = new mongoose.Types.ObjectId();
  const boardId = new mongoose.Types.ObjectId();
  const archivedRoomId = new mongoose.Types.ObjectId();
  const updatedAt = new Date();
  let created;
  PersonalBoard.create = async (values) => {
    created = values;
    return { _id: boardId, ...values, version: 0, updatedAt };
  };
  PersonalBoard.find = (filter) => {
    assert.deepEqual(filter, { ownerId: userId.toString() });
    return {
      select(fields) {
        assert.equal(fields, "_id boardName thumbnail updatedAt archivedFromRoomId");
        return this;
      },
      sort(order) {
        assert.deepEqual(order, { updatedAt: -1 });
        return this;
      },
      lean: async () => [{
        _id: boardId,
        boardName: "Planning",
        thumbnail: "data:image/jpeg;base64,ZmFrZQ==",
        updatedAt,
        archivedFromRoomId: archivedRoomId,
      }],
    };
  };

  try {
    const createdBoard = await createPersonalBoard(userId.toString(), "Planning");
    const boards = await listPersonalBoards(userId.toString());

    assert.equal(created.ownerId.toString(), userId.toString());
    assert.equal(created.boardName, "Planning");
    assert.equal(createdBoard.boardId, boardId.toString());
    assert.equal(createdBoard.version, 0);
    assert.equal(boards[0].boardId, boardId.toString());
    assert.equal(boards[0].boardType, "personal");
    assert.equal(boards[0].updatedAt, updatedAt);
    assert.equal(boards[0].archivedFromRoomId, archivedRoomId.toString());
  } finally {
    PersonalBoard.create = previousCreate;
    PersonalBoard.find = previousFind;
  }
});

test("personal boards can only be opened by their owner", async () => {
  const previousFindOne = PersonalBoard.findOne;
  const userId = new mongoose.Types.ObjectId().toString();
  const boardId = new mongoose.Types.ObjectId().toString();
  PersonalBoard.findOne = (filter) => {
    assert.deepEqual(filter, { _id: boardId, ownerId: userId });
    return { lean: async () => null };
  };

  try {
    await assert.rejects(
      getPersonalBoard(boardId, userId),
      (error) => {
        assert.equal(error.statusCode, 404);
        assert.equal(error.code, "BOARD_NOT_FOUND");
        return true;
      },
    );
  } finally {
    PersonalBoard.findOne = previousFindOne;
  }
});

test("personal board owners can permanently delete their own boards", async () => {
  const previousFindOneAndDelete = PersonalBoard.findOneAndDelete;
  const userId = new mongoose.Types.ObjectId().toString();
  const boardId = new mongoose.Types.ObjectId().toString();
  PersonalBoard.findOneAndDelete = async (filter) => {
    assert.deepEqual(filter, { _id: boardId, ownerId: userId });
    return { _id: boardId };
  };

  try {
    assert.deepEqual(await deletePersonalBoard(boardId, userId), { boardId });

    PersonalBoard.findOneAndDelete = async () => null;
    await assert.rejects(
      deletePersonalBoard(boardId, userId),
      (error) => {
        assert.equal(error.statusCode, 404);
        assert.equal(error.code, "BOARD_NOT_FOUND");
        return true;
      },
    );
  } finally {
    PersonalBoard.findOneAndDelete = previousFindOneAndDelete;
  }
});

test("personal board saves use optimistic versions and reject stale edits", async () => {
  const previousFindOneAndUpdate = PersonalBoard.findOneAndUpdate;
  const previousExists = PersonalBoard.exists;
  const userId = new mongoose.Types.ObjectId().toString();
  const boardId = new mongoose.Types.ObjectId().toString();
  const objects = [{ id: "shape-1", type: "rectangle", x: 10, y: 20 }];
  const thumbnail = "data:image/jpeg;base64,ZmFrZQ==";
  let filter;
  let update;
  PersonalBoard.findOneAndUpdate = (query, changes) => {
    filter = query;
    update = changes;
    return {
      lean: async () => ({
        _id: boardId,
        boardName: "Planning",
        objects,
        thumbnail,
        version: 1,
      }),
    };
  };
  PersonalBoard.exists = async (filter) => (
    filter.archivedFromRoomId ? null : true
  );

  try {
    const result = await savePersonalBoard(
      boardId,
      userId,
      objects,
      thumbnail,
      0,
    );

    assert.deepEqual(filter, {
      _id: boardId,
      ownerId: userId,
      archivedFromRoomId: null,
      version: { $in: [0, null] },
    });
    assert.deepEqual(update.$set, { objects, thumbnail });
    assert.equal(update.$inc.version, 1);
    assert.equal(result.board.version, 1);

    PersonalBoard.findOneAndUpdate = () => ({ lean: async () => null });
    await assert.rejects(
      savePersonalBoard(boardId, userId, objects, thumbnail, 0),
      (error) => {
        assert.equal(error.statusCode, 409);
        assert.equal(error.code, "BOARD_VERSION_CONFLICT");
        return true;
      },
    );
  } finally {
    PersonalBoard.findOneAndUpdate = previousFindOneAndUpdate;
    PersonalBoard.exists = previousExists;
  }
});

test("archived meeting boards cannot be edited", async () => {
  const previousFindOneAndUpdate = PersonalBoard.findOneAndUpdate;
  const previousExists = PersonalBoard.exists;
  const userId = new mongoose.Types.ObjectId().toString();
  const boardId = new mongoose.Types.ObjectId().toString();
  PersonalBoard.findOneAndUpdate = () => ({ lean: async () => null });
  PersonalBoard.exists = async () => true;

  try {
    await assert.rejects(
      savePersonalBoard(
        boardId,
        userId,
        [{ id: "shape-1", type: "rectangle" }],
        "data:image/jpeg;base64,ZmFrZQ==",
        0,
      ),
      (error) => {
        assert.equal(error.statusCode, 403);
        assert.equal(error.code, "ARCHIVED_BOARD_READ_ONLY");
        return true;
      },
    );
  } finally {
    PersonalBoard.findOneAndUpdate = previousFindOneAndUpdate;
    PersonalBoard.exists = previousExists;
  }
});
