import mongoose from "mongoose";
import Board from "../models/Board.js";
import Room from "../models/Room.js";
import ApiError from "../utils/ApiError.js";
import { validateBoardSnapshot } from "./boardSnapshot.js";

function idString(value) {
  return value?._id?.toString() ?? value?.toString();
}

function getAcceptedMember(room, userId) {
  const member = room.members.find(
    (roomMember) => idString(roomMember.userId) === userId,
  );
  if (!member || member.membershipStatus !== "accepted") {
    throw new ApiError(403, "ROOM_MEMBERSHIP_REQUIRED", "Room membership required");
  }
  return member;
}

function getRoomMember(room, userId) {
  const member = room.members.find(
    (roomMember) => idString(roomMember.userId) === userId,
  );
  if (!member || !["accepted", "left"].includes(member.membershipStatus)) {
    throw new ApiError(403, "ROOM_MEMBERSHIP_REQUIRED", "Room membership required");
  }
  return member;
}

function toBoardResponse(board) {
  return {
    objects: board?.objects ?? [],
    thumbnail: board?.thumbnail ?? null,
    version: board?.version ?? 0,
    updatedAt: board?.updatedAt ?? null,
  };
}

export async function listRoomsForUser(userId) {
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const rooms = await Room.find({
    members: {
      $elemMatch: {
        userId: userObjectId,
        membershipStatus: "accepted",
      },
    },
  }).lean();

  if (rooms.length === 0) return [];

  const boards = await Board.find({
    roomId: { $in: rooms.map((room) => room._id) },
  })
    .select("roomId thumbnail version updatedAt")
    .lean();
  const boardsByRoomId = new Map(
    boards.map((board) => [idString(board.roomId), board]),
  );

  return rooms
    .map((room) => {
      const userIsHost = idString(room.hostId) === userId;
      const member = room.members.find(
        (roomMember) => idString(roomMember.userId) === userId,
      );
      const board = boardsByRoomId.get(idString(room._id));
      return {
        roomId: idString(room._id),
        roomCode: room.roomCode,
        roomName: room.roomName,
        role: userIsHost ? "host" : member?.role ?? "participant",
        membershipStatus: member?.membershipStatus,
        status: room.status,
        canDraw:
          member?.membershipStatus === "accepted" &&
          room.status === "active" &&
          (userIsHost ||
            member?.canDraw === true ||
            room.permissions?.allowAllToDraw === true),
        hostId: idString(room.hostId),
        createdAt: room.createdAt,
        updatedAt: board?.updatedAt ?? room.createdAt,
        thumbnail: board?.thumbnail ?? null,
      };
    })
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
}

export async function getRoomBoard(roomId, userId) {
  if (!mongoose.isValidObjectId(roomId)) {
    throw new ApiError(400, "INVALID_ROOM_ID", "Invalid room ID");
  }

  const room = await Room.findById(roomId).lean();
  if (!room) {
    throw new ApiError(404, "ROOM_NOT_FOUND", "Room not found");
  }
  const member = room.status === "active"
    ? getAcceptedMember(room, userId)
    : getRoomMember(room, userId);
  const board = await Board.findOne({ roomId: room._id }).lean();

  return {
    room: {
      roomId: idString(room._id),
      roomCode: room.roomCode,
      roomName: room.roomName,
      role: idString(room.hostId) === userId ? "host" : member.role,
      membershipStatus: member.membershipStatus,
      status: room.status,
      canDraw:
        member.membershipStatus === "accepted" &&
        room.status === "active" &&
        (idString(room.hostId) === userId ||
          member.canDraw === true ||
          room.permissions?.allowAllToDraw === true),
      hostId: idString(room.hostId),
    },
    board: toBoardResponse(board),
  };
}

export async function saveRoomBoard(
  roomId,
  userId,
  objects,
  thumbnail,
  expectedVersion,
) {
  if (!mongoose.isValidObjectId(roomId)) {
    throw new ApiError(400, "INVALID_ROOM_ID", "Invalid room ID");
  }
  validateBoardSnapshot(objects, thumbnail, expectedVersion);

  const room = await Room.findById(roomId);
  if (!room) {
    throw new ApiError(404, "ROOM_NOT_FOUND", "Room not found");
  }
  const member = getAcceptedMember(room, userId);
  if (room.status !== "active") {
    throw new ApiError(409, "ROOM_ENDED", "Ended room boards are read-only");
  }
  const isHost = idString(room.hostId) === userId;
  if (
    !isHost &&
    member.canDraw !== true &&
    room.permissions?.allowAllToDraw !== true
  ) {
    throw new ApiError(
      403,
      "DRAW_PERMISSION_REQUIRED",
      "The host has not granted you drawing permission",
    );
  }

  let board;
  try {
    const versionFilter =
      expectedVersion === 0 ? { $in: [0, null] } : expectedVersion;
    board = await Board.findOneAndUpdate(
      { roomId: room._id, version: versionFilter },
      {
        $set: {
          objects,
          thumbnail,
          lastEditedBy: new mongoose.Types.ObjectId(userId),
        },
        $inc: { version: 1 },
      },
      {
        new: true,
        upsert: expectedVersion === 0,
        runValidators: true,
        setDefaultsOnInsert: true,
      },
    ).lean();
  } catch (error) {
    if (error?.code === 11000) {
      throw new ApiError(
        409,
        "BOARD_VERSION_CONFLICT",
        "The board changed elsewhere. Reload it before saving again.",
      );
    }
    throw error;
  }

  if (!board) {
    throw new ApiError(
      409,
      "BOARD_VERSION_CONFLICT",
      "The board changed elsewhere. Reload it before saving again.",
    );
  }

  return {
    roomId: room._id.toString(),
    board: toBoardResponse(board),
  };
}

export async function deleteEndedRoomForUser(roomId, userId) {
  if (!mongoose.isValidObjectId(roomId)) {
    throw new ApiError(400, "INVALID_ROOM_ID", "Invalid room ID");
  }

  const room = await Room.findById(roomId);
  if (!room) {
    throw new ApiError(404, "ROOM_NOT_FOUND", "Room not found");
  }
  if (room.status === "active") {
    throw new ApiError(409, "ROOM_ACTIVE", "A room board cannot be deleted while its session is active");
  }

  const member = room.members.find(
    (roomMember) =>
      idString(roomMember.userId) === userId &&
      ["accepted", "left"].includes(roomMember.membershipStatus),
  );
  if (!member) {
    throw new ApiError(404, "ROOM_MEMBER_NOT_FOUND", "Room board not found");
  }

  room.members = room.members.filter(
    (roomMember) => idString(roomMember.userId) !== userId,
  );
  if (room.members.some((roomMember) =>
    ["accepted", "left"].includes(roomMember.membershipStatus),
  )) {
    await room.save();
  } else {
    await Board.deleteOne({ roomId: room._id });
    await Room.deleteOne({ _id: room._id });
  }

  return { roomId };
}