import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import Board from "../models/Board.js";
import PersonalBoard from "../models/PersonalBoard.js";
import Room from "../models/Room.js";
import RoomMessage from "../models/RoomMessage.js";
import ApiError from "../utils/ApiError.js";

function generateRoomCode() {
  return randomBytes(5).toString("hex").toUpperCase();
}

function idString(value) {
  return value?._id?.toString() ?? value?.toString();
}

function memberCanDraw(member) {
  return member.role === "host" || member.canDraw === true;
}

function toRoomResponse(room, userId) {
  const member = room.members.find(
    (roomMember) => idString(roomMember.userId) === userId,
  );

  return {
    roomId: room._id.toString(),
    roomCode: room.roomCode,
    roomName: room.roomName,
    role: member.role,
    membershipStatus: member.membershipStatus,
    canDraw: memberCanDraw(member),
    isPresenter: room.presenterId.toString() === userId,
    hostId: room.hostId.toString(),
    presenterId: room.presenterId.toString(),
    permissions: room.permissions,
  };
}

async function findActiveRoom(roomId) {
  if (!mongoose.isValidObjectId(roomId)) {
    throw new ApiError(400, "INVALID_ROOM_ID", "Invalid room ID");
  }

  const room = await Room.findById(roomId);
  if (!room) {
    throw new ApiError(404, "ROOM_NOT_FOUND", "Room not found");
  }
  if (room.status !== "active") {
    throw new ApiError(409, "ROOM_NOT_ACTIVE", "This room is no longer active");
  }

  return room;
}

function requireHost(room, hostId, action) {
  const hostMember = room.members?.find(
    (member) => idString(member.userId) === hostId,
  );
  if (
    room.hostId.toString() !== hostId ||
    (hostMember && hostMember.membershipStatus !== "accepted")
  ) {
    throw new ApiError(403, "HOST_REQUIRED", `Only the host can ${action}`);
  }
}

async function archiveRoomForMember(room, member, board) {
  await PersonalBoard.findOneAndUpdate(
    {
      ownerId: member.userId,
      archivedFromRoomId: room._id,
    },
    {
      $set: {
        boardName: room.roomName,
        objects: board?.objects ?? [],
        thumbnail: board?.thumbnail ?? null,
        version: 0,
      },
      $setOnInsert: {
        ownerId: member.userId,
        archivedFromRoomId: room._id,
      },
    },
    { upsert: true, new: true, runValidators: true },
  );
}

export async function createRoomForUser(userId, roomName) {
  const hostId = new mongoose.Types.ObjectId(userId);
  const roomCode = generateRoomCode();
  const room = await Room.create({
    roomCode,
    roomName: roomName?.trim() || `Whiteboard ${roomCode}`,
    hostId,
    members: [
      {
        userId: hostId,
        role: "host",
        membershipStatus: "accepted",
        canDraw: true,
      },
    ],
    presenterId: hostId,
    permissions: { allowAllToDraw: false },
    status: "active",
  });

  return toRoomResponse(room, userId);
}

export async function renameRoomForHost(roomId, hostId, roomName) {
  if (!mongoose.isValidObjectId(roomId)) {
    throw new ApiError(400, "INVALID_ROOM_ID", "Invalid room ID");
  }
  if (typeof roomName !== "string" || roomName.trim().length === 0 || roomName.trim().length > 80) {
    throw new ApiError(400, "INVALID_ROOM_NAME", "Room name must be between 1 and 80 characters");
  }

  const room = await Room.findById(roomId);
  if (!room) {
    throw new ApiError(404, "ROOM_NOT_FOUND", "Room not found");
  }
  requireHost(room, hostId, "rename the room");
  room.roomName = roomName.trim();
  await room.save();
  return { roomId: room._id.toString(), roomName: room.roomName };
}

export async function joinRoomForUser(userId, roomCode) {
  const room = await Room.findOne({ roomCode });
  if (!room) {
    throw new ApiError(404, "ROOM_NOT_FOUND", "Room not found");
  }
  if (room.status !== "active") {
    throw new ApiError(409, "ROOM_NOT_ACTIVE", "This room is no longer active");
  }

  let member = room.members.find(
    (roomMember) => idString(roomMember.userId) === userId,
  );
  if (!member) {
    member = {
      userId: new mongoose.Types.ObjectId(userId),
      role: "participant",
      membershipStatus: "waiting",
      canDraw: false,
      connectionStatus: "online",
    };
    room.members.push(member);
    room.pendingRequests.push({
      userId: new mongoose.Types.ObjectId(userId),
      status: "waiting",
    });
    await room.save();
  } else if (member.membershipStatus === "left") {
    member.connectionStatus = "online";
    if (userId === room.hostId.toString()) {
      member.membershipStatus = "accepted";
    } else {
      member.membershipStatus = "waiting";
      room.pendingRequests.push({
        userId: new mongoose.Types.ObjectId(userId),
        status: "waiting",
      });
    }
    await room.save();
  } else if (
    member.membershipStatus === "waiting" &&
    !room.pendingRequests.some(
      (request) => idString(request.userId) === userId,
    )
  ) {
    room.pendingRequests.push({
      userId: new mongoose.Types.ObjectId(userId),
      status: "waiting",
    });
    await room.save();
  }

  return toRoomResponse(room, userId);
}

export async function getPendingRequests(roomId, hostId) {
  if (!mongoose.isValidObjectId(roomId)) {
    throw new ApiError(400, "INVALID_ROOM_ID", "Invalid room ID");
  }

  const room = await Room.findOne({
    _id: roomId,
    hostId,
    status: "active",
  }).populate({
    path: "pendingRequests.userId",
    select: "displayName",
  });

  if (!room) {
    throw new ApiError(404, "ROOM_NOT_FOUND", "Room not found");
  }

  return room.pendingRequests
    .filter((request) => request.status === "waiting")
    .map((request) => {
      const userId = idString(request.userId);
      if (!userId || !request.userId.displayName) return null;
      return {
        userId,
        displayName: request.userId.displayName,
        requestedAt: request.requestedAt,
        status: request.status,
      };
    })
    .filter(Boolean);
}

export async function acceptRoomRequest(roomId, hostId, participantId) {
  if (!mongoose.isValidObjectId(participantId)) {
    throw new ApiError(400, "INVALID_REQUEST", "Invalid user ID");
  }

  const room = await findActiveRoom(roomId);
  requireHost(room, hostId, "approve requests");

  const participant = room.members.find(
    (member) =>
      idString(member.userId) === participantId &&
      member.membershipStatus === "waiting",
  );
  const pendingRequest = room.pendingRequests.find(
    (request) => idString(request.userId) === participantId,
  );
  if (!pendingRequest || !participant) {
    throw new ApiError(404, "REQUEST_NOT_FOUND", "Pending request not found");
  }

  participant.membershipStatus = "accepted";
  room.pendingRequests = room.pendingRequests.filter(
    (request) => idString(request.userId) !== participantId,
  );
  await room.save();

  return {
    roomId: room._id.toString(),
    userId: participantId,
    membershipStatus: "accepted",
  };
}

export async function rejectRoomRequest(roomId, hostId, participantId) {
  if (!mongoose.isValidObjectId(participantId)) {
    throw new ApiError(400, "INVALID_REQUEST", "Invalid user ID");
  }

  const room = await findActiveRoom(roomId);
  requireHost(room, hostId, "reject requests");

  const participant = room.members.find(
    (member) =>
      idString(member.userId) === participantId &&
      member.membershipStatus === "waiting",
  );
  const pendingRequest = room.pendingRequests.find(
    (request) => idString(request.userId) === participantId,
  );
  if (!pendingRequest || !participant) {
    throw new ApiError(404, "REQUEST_NOT_FOUND", "Pending request not found");
  }

  participant.membershipStatus = "left";
  participant.connectionStatus = "offline";
  room.pendingRequests = room.pendingRequests.filter(
    (request) => idString(request.userId) !== participantId,
  );
  await room.save();

  return {
    roomId: room._id.toString(),
    userId: participantId,
    membershipStatus: "rejected",
  };
}

export async function getRoomMembers(roomId, userId) {
  if (!mongoose.isValidObjectId(roomId)) {
    throw new ApiError(400, "INVALID_ROOM_ID", "Invalid room ID");
  }

  const room = await Room.findById(roomId).populate({
    path: "members.userId",
    select: "displayName",
  });
  if (!room || room.status !== "active") {
    throw new ApiError(404, "ROOM_NOT_FOUND", "Room not found");
  }

  const requester = room.members.find(
    (member) => idString(member.userId) === userId,
  );
  if (!requester || requester.membershipStatus !== "accepted") {
    throw new ApiError(403, "ROOM_MEMBERSHIP_REQUIRED", "Room membership required");
  }

  return room.members
    .filter((member) => member.membershipStatus === "accepted")
    .map((member) => {
      const memberId = idString(member.userId);
      if (!memberId) return null;
      return {
        userId: memberId,
        displayName: member.userId.displayName ?? "Room member",
        role: member.role,
        canDraw: memberCanDraw(member),
        microphoneLocked: member.microphoneLocked === true,
        isPresenter: room.presenterId.toString() === memberId,
      };
    })
    .filter(Boolean);
}

export async function setMemberDrawPermission(
  roomId,
  hostId,
  participantId,
  canDraw,
) {
  if (!mongoose.isValidObjectId(participantId) || typeof canDraw !== "boolean") {
    throw new ApiError(400, "INVALID_REQUEST", "Invalid drawing permission request");
  }

  const room = await findActiveRoom(roomId);
  requireHost(room, hostId, "change drawing permissions");

  const member = room.members.find(
    (roomMember) => idString(roomMember.userId) === participantId,
  );
  if (!member || member.membershipStatus !== "accepted") {
    throw new ApiError(404, "ROOM_MEMBER_NOT_FOUND", "Accepted room member not found");
  }
  if (member.role === "host") {
    throw new ApiError(409, "HOST_ALWAYS_CAN_DRAW", "The host can always draw");
  }

  member.canDraw = canDraw;
  await room.save();

  return {
    roomId: room._id.toString(),
    userId: participantId,
    canDraw: memberCanDraw(member),
  };
}

export async function assignPresenter(roomId, hostId, participantId) {
  if (!mongoose.isValidObjectId(participantId)) {
    throw new ApiError(400, "INVALID_REQUEST", "Invalid user ID");
  }

  const room = await findActiveRoom(roomId);
  requireHost(room, hostId, "assign the presenter");

  const newPresenter = room.members.find(
    (member) =>
      idString(member.userId) === participantId &&
      member.membershipStatus === "accepted",
  );
  if (!newPresenter) {
    throw new ApiError(404, "ROOM_MEMBER_NOT_FOUND", "Accepted room member not found");
  }

  const previousPresenterId = room.presenterId.toString();
  const previousPresenter = room.members.find(
    (member) => idString(member.userId) === previousPresenterId,
  );
  if (previousPresenter && previousPresenter !== newPresenter) {
    if (previousPresenter.role === "presenter") {
      previousPresenter.role = "participant";
    }
  }

  newPresenter.role = newPresenter.role === "host" ? "host" : "presenter";
  room.presenterId = newPresenter.userId;
  await room.save();

  return {
    roomId: room._id.toString(),
    presenterId: participantId,
    previousPresenterId,
  };
}

async function archiveAndDeleteRoom(room) {
  const board = await Board.findOne({ roomId: room._id }).lean();
  const retainedMembers = room.members.filter((member) =>
    member.membershipStatus === "accepted",
  );
  for (const member of retainedMembers) {
    await archiveRoomForMember(room, member, board);
  }
  const savedArchives = await PersonalBoard.find({
    archivedFromRoomId: room._id,
  })
    .select("ownerId")
    .lean();

  const userIds = new Set(
    room.members
      .filter((member) => ["accepted", "left", "waiting"].includes(member.membershipStatus))
      .map((member) => idString(member.userId))
      .filter(Boolean),
  );
  for (const request of room.pendingRequests) {
    const userId = idString(request.userId);
    if (userId) userIds.add(userId);
  }

  await RoomMessage.deleteMany({ roomId: room._id });
  await Board.deleteOne({ roomId: room._id });
  await Room.deleteOne({ _id: room._id });

  return {
    roomId: room._id.toString(),
    userIds: Array.from(userIds),
    archivedUserIds: savedArchives
      .map((archive) => idString(archive.ownerId))
      .filter(Boolean),
    status: "ended",
  };
}

export async function endRoomIfEmpty(roomId) {
  const room = await Room.findOneAndUpdate(
    { _id: roomId, status: "active" },
    { $set: { status: "ending" } },
    { new: true },
  );
  if (room) return archiveAndDeleteRoom(room);

  const endingRoom = await Room.findOne({ _id: roomId, status: "ending" });
  return endingRoom ? archiveAndDeleteRoom(endingRoom) : null;
}

export async function assignRoomHostToConnectedMember(roomId, connectedUserIds) {
  if (connectedUserIds.length === 0) return null;
  const room = await Room.findOne({ _id: roomId, status: "active" });
  if (!room) return null;

  const currentHostId = idString(room.hostId);
  if (connectedUserIds.includes(currentHostId)) return null;

  const newHost = room.members.find((member) =>
    member.membershipStatus === "accepted" &&
    connectedUserIds.includes(idString(member.userId)),
  );
  if (!newHost) return null;

  const previousHost = room.members.find(
    (member) => idString(member.userId) === currentHostId,
  );
  if (previousHost) {
    previousHost.role = "participant";
    previousHost.canDraw = false;
  }
  newHost.role = "host";
  newHost.canDraw = true;
  room.hostId = newHost.userId;
  await room.save();

  return {
    roomId: room._id.toString(),
    hostId: idString(newHost.userId),
  };
}

export async function leaveRoomForUser(roomId, userId) {
  const room = await findActiveRoom(roomId);
  const member = room.members.find(
    (roomMember) => idString(roomMember.userId) === userId,
  );
  if (!member || member.membershipStatus === "left") {
    throw new ApiError(404, "ROOM_MEMBER_NOT_FOUND", "Room member not found");
  }

  const wasHost = room.hostId.toString() === userId;
  const previousHostId = room.hostId.toString();
  const wasPresenter = room.presenterId.toString() === userId;
  const nextHostCandidates = wasHost
    ? room.members.filter((candidate) => (
      candidate.membershipStatus === "accepted" &&
      idString(candidate.userId) !== userId
    ))
    : [];
  const nextHost = nextHostCandidates.length > 0
    ? nextHostCandidates[Math.floor(Math.random() * nextHostCandidates.length)]
    : null;
  const board = member.membershipStatus === "accepted"
    ? await Board.findOne({ roomId: room._id }).lean()
    : null;
  if (member.membershipStatus === "accepted") {
    await archiveRoomForMember(room, member, board);
  }

  member.membershipStatus = "left";
  member.connectionStatus = "offline";
  room.pendingRequests = room.pendingRequests.filter(
    (request) => idString(request.userId) !== userId,
  );

  let newPresenterId = null;
  if (wasHost && nextHost) {
    member.role = "participant";
    member.canDraw = false;
    nextHost.role = "host";
    nextHost.canDraw = true;
    room.hostId = nextHost.userId;
  }
  if (wasPresenter) {
    if (member.role === "presenter") member.role = "participant";
    const nextPresenter = nextHost && wasHost
      ? nextHost
      : room.members.find((candidate) => (
        candidate.membershipStatus === "accepted" &&
        idString(candidate.userId) !== userId
      ));
    if (nextPresenter) {
      room.presenterId = nextPresenter.userId;
      if (nextPresenter.role === "participant") nextPresenter.role = "presenter";
      newPresenterId = idString(nextPresenter.userId);
    } else {
      room.presenterId = room.hostId;
      newPresenterId = room.hostId.toString();
    }
  }

  const acceptedMembers = room.members.filter(
    (candidate) => candidate.membershipStatus === "accepted",
  );
  if (acceptedMembers.length === 0) {
    room.status = "ending";
    await room.save();
    return archiveAndDeleteRoom(room);
  }

  let newHost = acceptedMembers.find(
    (candidate) => idString(candidate.userId) === room.hostId.toString(),
  );
  if (!newHost) {
    newHost = acceptedMembers[0];
    const previousHost = room.members.find(
      (candidate) => idString(candidate.userId) === room.hostId.toString(),
    );
    if (previousHost) {
      previousHost.role = "participant";
      previousHost.canDraw = false;
    }
    newHost.role = "host";
    newHost.canDraw = true;
    room.hostId = newHost.userId;
  }

  await room.save();
  return {
    roomId: room._id.toString(),
    userId,
    newPresenterId,
    hostId: room.hostId.toString(),
    newHostId: idString(newHost.userId) !== previousHostId
      ? idString(newHost.userId)
      : null,
  };
}

export async function endRoomForUser(roomId, hostId) {
  const room = await findActiveRoom(roomId);
  requireHost(room, hostId, "end the meeting");
  const endingRoom = await Room.findOneAndUpdate(
    { _id: room._id, hostId, status: "active" },
    { $set: { status: "ending" } },
    { new: true },
  );
  if (!endingRoom) {
    throw new ApiError(409, "ROOM_NOT_ACTIVE", "This room is no longer active");
  }
  return archiveAndDeleteRoom(endingRoom);
}

export async function getDrawingPermission(roomId, userId) {
  const room = await findActiveRoom(roomId);
  const member = room.members.find(
    (roomMember) =>
      idString(roomMember.userId) === userId &&
      roomMember.membershipStatus === "accepted",
  );
  if (!member) {
    throw new ApiError(403, "ROOM_MEMBERSHIP_REQUIRED", "Room membership required");
  }
  if (!memberCanDraw(member)) {
    throw new ApiError(
      403,
      "DRAW_PERMISSION_REQUIRED",
      "The host has not granted you drawing permission",
    );
  }

  return { roomId: room._id.toString(), userId, canDraw: true };
}
