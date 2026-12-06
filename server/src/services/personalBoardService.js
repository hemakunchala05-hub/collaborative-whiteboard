import mongoose from "mongoose";
import PersonalBoard from "../models/PersonalBoard.js";
import ApiError from "../utils/ApiError.js";
import { validateBoardSnapshot } from "./boardSnapshot.js";

function idString(value) {
  return value?._id?.toString() ?? value?.toString();
}

function toBoardResponse(board) {
  return {
    boardId: idString(board._id),
    boardName: board.boardName,
    objects: board.objects ?? [],
    thumbnail: board.thumbnail ?? null,
    version: board.version ?? 0,
    updatedAt: board.updatedAt ?? null,
    archivedFromRoomId: idString(board.archivedFromRoomId) ?? null,
  };
}

function validateBoardId(boardId) {
  if (!mongoose.isValidObjectId(boardId)) {
    throw new ApiError(400, "INVALID_BOARD_ID", "Invalid board ID");
  }
}

export async function createPersonalBoard(userId, boardName) {
  const board = await PersonalBoard.create({
    ownerId: new mongoose.Types.ObjectId(userId),
    boardName: boardName.trim(),
  });
  return toBoardResponse(board);
}

export async function listPersonalBoards(userId) {
  const boards = await PersonalBoard.find({ ownerId: userId })
    .select("_id boardName thumbnail updatedAt archivedFromRoomId")
    .sort({ updatedAt: -1 })
    .lean();

  return boards.map((board) => ({
    boardId: idString(board._id),
    boardName: board.boardName,
    thumbnail: board.thumbnail ?? null,
    updatedAt: board.updatedAt ?? null,
    archivedFromRoomId: idString(board.archivedFromRoomId) ?? null,
    boardType: "personal",
  }));
}

export async function getPersonalBoard(boardId, userId) {
  validateBoardId(boardId);

  const board = await PersonalBoard.findOne({ _id: boardId, ownerId: userId }).lean();
  if (!board) {
    throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");
  }

  return { board: toBoardResponse(board) };
}

export async function deletePersonalBoard(boardId, userId) {
  validateBoardId(boardId);

  const board = await PersonalBoard.findOneAndDelete({
    _id: boardId,
    ownerId: userId,
  });
  if (!board) {
    throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");
  }

  return { boardId };
}

export async function savePersonalBoard(
  boardId,
  userId,
  objects,
  thumbnail,
  expectedVersion,
) {
  validateBoardId(boardId);
  validateBoardSnapshot(objects, thumbnail, expectedVersion);

  const versionFilter = expectedVersion === 0 ? { $in: [0, null] } : expectedVersion;
  const board = await PersonalBoard.findOneAndUpdate(
    {
      _id: boardId,
      ownerId: userId,
      archivedFromRoomId: null,
      version: versionFilter,
    },
    { $set: { objects, thumbnail }, $inc: { version: 1 } },
    { new: true, runValidators: true },
  ).lean();

  if (!board) {
    const archived = await PersonalBoard.exists({
      _id: boardId,
      ownerId: userId,
      archivedFromRoomId: { $ne: null },
    });
    if (archived) {
      throw new ApiError(
        403,
        "ARCHIVED_BOARD_READ_ONLY",
        "Archived meeting boards are read-only",
      );
    }

    const exists = await PersonalBoard.exists({ _id: boardId, ownerId: userId });
    if (!exists) {
      throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");
    }
    throw new ApiError(
      409,
      "BOARD_VERSION_CONFLICT",
      "The board changed elsewhere. Reload it before saving again.",
    );
  }

  return { board: toBoardResponse(board) };
}
