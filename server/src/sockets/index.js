import mongoose from "mongoose";
import Room from "../models/Room.js";
import RoomMessage from "../models/RoomMessage.js";
import ApiError from "../utils/ApiError.js";
import {
  assignRoomHostToConnectedMember,
  endRoomIfEmpty,
} from "../services/roomService.js";

export const ROOM_EMPTY_GRACE_PERIOD_MS = 5 * 60 * 1000;

const roomEndTimers = new Map();
const roomsEnding = new Set();

export function normalizeLaserStroke(stroke) {
  if (
    !stroke ||
    typeof stroke.id !== "string" ||
    stroke.id.length === 0 ||
    stroke.id.length > 100 ||
    !Array.isArray(stroke.points) ||
    stroke.points.length < 2 ||
    stroke.points.length > 2000 ||
    stroke.points.length % 2 !== 0 ||
    !stroke.points.every((point) => (
      Number.isFinite(point) && Math.abs(point) <= 10_000_000
    ))
  ) return null;

  return {
    id: stroke.id,
    type: "laser",
    points: stroke.points,
    strokeWidth: 3,
    opacity: 1,
    tension: 0.45,
  };
}

export async function canSendRoomLaser(socket, roomId) {
  socket.data ??= {};
  socket.data.laserRoomAccess ??= new Map();
  const cached = socket.data.laserRoomAccess.get(roomId);
  if (cached?.expiresAt > Date.now()) {
    return cached.promise ?? cached.allowed;
  }

  const userId = socket.data.user.id;
  const pendingAccess = Room.findOne({
    _id: roomId,
    status: "active",
    members: {
      $elemMatch: {
        userId,
        membershipStatus: "accepted",
      },
    },
  })
    .select("hostId members.userId members.canDraw members.membershipStatus")
    .lean()
    .then((room) => {
      const member = room?.members.find((candidate) =>
        candidate.userId.toString() === userId,
      );
      return Boolean(
        member &&
        member.membershipStatus === "accepted" &&
        (room.hostId.toString() === userId || member.canDraw),
      );
    });

  socket.data.laserRoomAccess.set(roomId, {
    expiresAt: Date.now() + 1000,
    promise: pendingAccess,
  });
  const allowed = await pendingAccess;
  socket.data.laserRoomAccess.set(roomId, {
    expiresAt: Date.now() + 1000,
    allowed,
  });
  return allowed;
}

export function normalizePresenterCursor(cursor) {
  if (
    !cursor ||
    !Number.isFinite(cursor.x) ||
    !Number.isFinite(cursor.y) ||
    Math.abs(cursor.x) > 10_000_000 ||
    Math.abs(cursor.y) > 10_000_000
  ) return null;

  return { x: cursor.x, y: cursor.y };
}

export function normalizeRoomChatText(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length > 0 && text.length <= 2000 ? text : null;
}

async function getRoomChatContext(roomId, userId) {
  const room = await Room.findOne({
    _id: roomId,
    status: "active",
    members: {
      $elemMatch: {
        userId,
        membershipStatus: "accepted",
      },
    },
  })
    .select("members.userId members.membershipStatus")
    .lean();

  if (!room) return null;
  const members = room.members.map((member) => ({
    userId: member.userId.toString(),
    membershipStatus: member.membershipStatus,
  }));
  return members.some((member) =>
    member.userId === userId && member.membershipStatus === "accepted",
  )
    ? members
    : null;
}

function isAcceptedRoomChatRecipient(members, recipientId, senderId) {
  return Boolean(
    recipientId &&
    recipientId !== senderId &&
    members?.some((member) =>
      member.userId === recipientId && member.membershipStatus === "accepted",
    ),
  );
}

function roomChatFailure(code, error) {
  return { ok: false, code, error };
}

function toRoomChatMessage(message, roomId) {
  return {
    id: message._id.toString(),
    roomId,
    senderId: message.senderId.toString(),
    recipientId: message.recipientId?.toString() ?? null,
    text: message.text,
    createdAt: message.createdAt.toISOString(),
  };
}

export async function canSendPresenterCursor(socket, roomId) {
  socket.data ??= {};
  socket.data.presenterCursorAccess ??= new Map();
  const cached = socket.data.presenterCursorAccess.get(roomId);
  if (cached?.expiresAt > Date.now()) {
    return cached.promise ?? cached.allowed;
  }

  const userId = socket.data.user.id;
  const pendingAccess = Room.findOne({
    _id: roomId,
    status: "active",
    presenterId: userId,
    members: {
      $elemMatch: {
        userId,
        membershipStatus: "accepted",
      },
    },
  })
    .select("hostId presenterId permissions.allowAllToDraw members.userId members.canDraw members.membershipStatus")
    .lean()
    .then((room) => {
      const member = room?.members.find(
        (candidate) => candidate.userId.toString() === userId,
      );
      return Boolean(
        room &&
        member?.membershipStatus === "accepted" &&
        (room.hostId.toString() === userId ||
          member.canDraw === true ||
          room.permissions?.allowAllToDraw === true),
      );
    });

  socket.data.presenterCursorAccess.set(roomId, {
    expiresAt: Date.now() + 300,
    promise: pendingAccess,
  });
  const allowed = await pendingAccess;
  socket.data.presenterCursorAccess.set(roomId, {
    expiresAt: Date.now() + 300,
    allowed,
  });
  return allowed;
}

export function getUserSocketRoom(userId) {
  return `user:${userId}`;
}

export async function getConnectedRoomUserIds(io, roomId) {
  const sockets = await io.in(roomId).fetchSockets();
  return [...new Set(
    sockets
      .map((socket) => socket.data?.user?.id)
      .filter((userId) => typeof userId === "string"),
  )];
}

export async function broadcastRoomParticipants(io, roomId) {
  const userIds = await getConnectedRoomUserIds(io, roomId);
  io.to(roomId).emit("room:participants:updated", { roomId, userIds });
  return userIds;
}

export function cancelScheduledRoomEnd(roomId) {
  const timer = roomEndTimers.get(roomId);
  if (timer) clearTimeout(timer);
  roomEndTimers.delete(roomId);
}

export async function broadcastRoomEnded(io, result) {
  for (const userId of result.userIds) {
    io.to(getUserSocketRoom(userId)).emit("room:ended", {
      roomId: result.roomId,
      boardCopied: result.archivedUserIds.includes(userId),
    });
  }
  await io.in(result.roomId).disconnectSockets(true);
}

export function scheduleRoomEndIfEmpty(
  io,
  roomId,
  delayMs = ROOM_EMPTY_GRACE_PERIOD_MS,
) {
  cancelScheduledRoomEnd(roomId);
  const timer = setTimeout(async () => {
    if (roomEndTimers.get(roomId) !== timer) return;

    try {
      const userIds = await getConnectedRoomUserIds(io, roomId);
      if (roomEndTimers.get(roomId) !== timer) return;
      io.to(roomId).emit("room:participants:updated", { roomId, userIds });
      if (roomEndTimers.get(roomId) !== timer) return;

      if (userIds.length > 0) {
        cancelScheduledRoomEnd(roomId);
        const hostUpdate = await assignRoomHostToConnectedMember(roomId, userIds);
        if (hostUpdate) {
          io.to(roomId).emit("room:members:updated", { roomId });
          io.to(getUserSocketRoom(hostUpdate.hostId)).emit(
            "room:host:updated",
            hostUpdate,
          );
        }
        return;
      }

      roomEndTimers.delete(roomId);
      roomsEnding.add(roomId);
      try {
        const result = await endRoomIfEmpty(roomId);
        if (result) await broadcastRoomEnded(io, result);
      } finally {
        roomsEnding.delete(roomId);
      }
    } catch (error) {
      console.error(`Empty room cleanup failed for ${roomId}:`, error);
      if (roomEndTimers.get(roomId) === timer) {
        roomEndTimers.delete(roomId);
      }
      if (!roomEndTimers.has(roomId)) {
        scheduleRoomEndIfEmpty(io, roomId, 30_000);
      }
    }
  }, delayMs);
  timer.unref?.();
  roomEndTimers.set(roomId, timer);
}

export async function refreshRoomPresence(io, roomId) {
  const userIds = await broadcastRoomParticipants(io, roomId);
  if (userIds.length === 0) {
    scheduleRoomEndIfEmpty(io, roomId);
    return userIds;
  }

  cancelScheduledRoomEnd(roomId);
  if (roomsEnding.has(roomId)) return userIds;

  const hostUpdate = await assignRoomHostToConnectedMember(roomId, userIds);
  if (hostUpdate) {
    io.to(roomId).emit("room:members:updated", { roomId });
    io.to(getUserSocketRoom(hostUpdate.hostId)).emit(
      "room:host:updated",
      hostUpdate,
    );
  }
  return userIds;
}

export async function initializeRoomLifecycles(io) {
  const activeRooms = await Room.find({ status: { $in: ["active", "ending"] } })
    .select("_id")
    .lean();
  for (const room of activeRooms) {
    scheduleRoomEndIfEmpty(io, room._id.toString());
  }
}

export async function joinAuthenticatedSocketRoom(socket, roomId) {
  if (!mongoose.isValidObjectId(roomId)) {
    throw new ApiError(400, "INVALID_ROOM_ID", "Invalid room ID");
  }
  const canonicalRoomId = new mongoose.Types.ObjectId(roomId).toString();
  if (roomsEnding.has(canonicalRoomId)) {
    throw new ApiError(409, "ROOM_ENDING", "This room is being closed");
  }

  const isMember = await Room.exists({
    _id: canonicalRoomId,
    status: "active",
    members: {
      $elemMatch: {
        userId: socket.data.user.id,
        membershipStatus: "accepted",
      },
    },
  });
  if (!isMember) {
    throw new ApiError(
      403,
      "ROOM_MEMBERSHIP_REQUIRED",
      "Join the room before connecting to its live session",
    );
  }

  if (roomsEnding.has(canonicalRoomId)) {
    throw new ApiError(409, "ROOM_ENDING", "This room is being closed");
  }
  cancelScheduledRoomEnd(canonicalRoomId);
  await socket.join(canonicalRoomId);
  return { roomId: canonicalRoomId };
}

export async function leaveAuthenticatedSocketRoom(socket, roomId) {
  if (!mongoose.isValidObjectId(roomId)) {
    throw new ApiError(400, "INVALID_ROOM_ID", "Invalid room ID");
  }
  const canonicalRoomId = new mongoose.Types.ObjectId(roomId).toString();
  if (!socket.rooms?.has(canonicalRoomId)) {
    return { roomId: canonicalRoomId, left: false };
  }
  await socket.leave(canonicalRoomId);
  return { roomId: canonicalRoomId, left: true };
}

export default function registerSocketHandlers(io) {
  io.on("connection", (socket) => {
    console.log(`Connected: ${socket.id}`);
    socket.join(getUserSocketRoom(socket.data.user.id));
    socket.emit("connection:ready", { socketId: socket.id });

    socket.on("room:join", async (payload, acknowledge) => {
      if (typeof acknowledge !== "function") return;

      try {
        const result = await joinAuthenticatedSocketRoom(
          socket,
          payload?.roomId,
        );
        await refreshRoomPresence(io, result.roomId);
        acknowledge({ ok: true, ...result });
      } catch (error) {
        if (error instanceof ApiError) {
          acknowledge({
            ok: false,
            code: error.code,
            error: error.message,
          });
          return;
        }

        console.error("Socket room join failed:", error);
        acknowledge({
          ok: false,
          code: "ROOM_JOIN_FAILED",
          error: "Unable to join the live room",
        });
      }
    });

    socket.on("room:leave", async (payload, acknowledge) => {
      const acknowledgeResult = typeof acknowledge === "function" ? acknowledge : () => {};

      try {
        const result = await leaveAuthenticatedSocketRoom(socket, payload?.roomId);
        if (result.left) await refreshRoomPresence(io, result.roomId);
        acknowledgeResult({ ok: true, ...result });
      } catch (error) {
        if (error instanceof ApiError) {
          acknowledgeResult({
            ok: false,
            code: error.code,
            error: error.message,
          });
          return;
        }

        console.error("Socket room leave failed:", error);
        acknowledgeResult({
          ok: false,
          code: "ROOM_LEAVE_FAILED",
          error: "Unable to leave the live room",
        });
      }
    });

    socket.on("room:chat:history", async (payload, acknowledge) => {
      const respond = typeof acknowledge === "function" ? acknowledge : () => {};
      if (!mongoose.isValidObjectId(payload?.roomId)) {
        respond(roomChatFailure("INVALID_ROOM_ID", "Invalid room ID"));
        return;
      }
      const roomId = new mongoose.Types.ObjectId(payload.roomId).toString();
      const userId = socket.data.user.id;
      const recipientId = payload.recipientId == null
        ? null
        : mongoose.isValidObjectId(payload.recipientId)
          ? new mongoose.Types.ObjectId(payload.recipientId).toString()
          : undefined;
      if (recipientId === undefined) {
        respond(roomChatFailure("CHAT_RECIPIENT_INVALID", "Invalid chat recipient"));
        return;
      }
      if (!socket.rooms.has(roomId)) {
        respond(roomChatFailure(
          "ROOM_MEMBERSHIP_REQUIRED",
          "Join the active room to view its chat",
        ));
        return;
      }

      try {
        const members = await getRoomChatContext(roomId, userId);
        if (!members) {
          respond(roomChatFailure(
            "ROOM_MEMBERSHIP_REQUIRED",
            "Accepted room membership is required",
          ));
          return;
        }
        if (
          recipientId &&
          !isAcceptedRoomChatRecipient(members, recipientId, userId)
        ) {
          respond(roomChatFailure(
            "CHAT_RECIPIENT_INVALID",
            "Choose another accepted member of this room",
          ));
          return;
        }

        const filter = recipientId
          ? {
              roomId,
              $or: [
                { senderId: userId, recipientId },
                { senderId: recipientId, recipientId: userId },
              ],
            }
          : { roomId, recipientId: null };
        const messages = await RoomMessage.find(filter)
          .sort({ createdAt: -1, _id: -1 })
          .limit(100)
          .lean();
        respond({
          ok: true,
          messages: messages.reverse().map((message) => (
            toRoomChatMessage(message, roomId)
          )),
        });
      } catch (error) {
        console.error("Room chat history could not be loaded:", error);
        respond(roomChatFailure("CHAT_UNAVAILABLE", "Chat history is unavailable"));
      }
    });

    socket.on("room:chat:unread", async (payload, acknowledge) => {
      const respond = typeof acknowledge === "function" ? acknowledge : () => {};
      if (!mongoose.isValidObjectId(payload?.roomId)) {
        respond(roomChatFailure("INVALID_ROOM_ID", "Invalid room ID"));
        return;
      }
      const roomId = new mongoose.Types.ObjectId(payload.roomId).toString();
      const userId = socket.data.user.id;
      if (!socket.rooms.has(roomId)) {
        respond(roomChatFailure(
          "ROOM_MEMBERSHIP_REQUIRED",
          "Join the active room to view chat notifications",
        ));
        return;
      }

      try {
        const members = await getRoomChatContext(roomId, userId);
        if (!members) {
          respond(roomChatFailure(
            "ROOM_MEMBERSHIP_REQUIRED",
            "Accepted room membership is required",
          ));
          return;
        }
        const userObjectId = new mongoose.Types.ObjectId(userId);
        const [roomUnreadCount, privateUnreadUserIds] = await Promise.all([
          RoomMessage.countDocuments({
            roomId,
            recipientId: null,
            senderId: { $ne: userId },
            readBy: { $ne: userObjectId },
          }),
          RoomMessage.distinct("senderId", {
            roomId,
            recipientId: userId,
            senderId: { $ne: userId },
            readBy: { $ne: userObjectId },
          }),
        ]);
        const acceptedUserIds = new Set(
          members
            .filter((member) => member.membershipStatus === "accepted")
            .map((member) => member.userId),
        );
        respond({
          ok: true,
          roomUnread: roomUnreadCount > 0,
          privateUnreadUserIds: privateUnreadUserIds
            .map((senderId) => senderId.toString())
            .filter((senderId) => acceptedUserIds.has(senderId)),
        });
      } catch (error) {
        console.error("Room chat unread state could not be loaded:", error);
        respond(roomChatFailure("CHAT_UNAVAILABLE", "Chat notifications are unavailable"));
      }
    });

    socket.on("room:chat:read", async (payload, acknowledge) => {
      const respond = typeof acknowledge === "function" ? acknowledge : () => {};
      if (!mongoose.isValidObjectId(payload?.roomId)) {
        respond(roomChatFailure("INVALID_ROOM_ID", "Invalid room ID"));
        return;
      }
      const roomId = new mongoose.Types.ObjectId(payload.roomId).toString();
      const userId = socket.data.user.id;
      const recipientId = payload.recipientId == null
        ? null
        : mongoose.isValidObjectId(payload.recipientId)
          ? new mongoose.Types.ObjectId(payload.recipientId).toString()
          : undefined;
      if (recipientId === undefined) {
        respond(roomChatFailure("CHAT_RECIPIENT_INVALID", "Invalid chat recipient"));
        return;
      }
      if (!socket.rooms.has(roomId)) {
        respond(roomChatFailure(
          "ROOM_MEMBERSHIP_REQUIRED",
          "Join the active room to update chat notifications",
        ));
        return;
      }

      try {
        const members = await getRoomChatContext(roomId, userId);
        if (!members) {
          respond(roomChatFailure(
            "ROOM_MEMBERSHIP_REQUIRED",
            "Accepted room membership is required",
          ));
          return;
        }
        if (
          recipientId &&
          !isAcceptedRoomChatRecipient(members, recipientId, userId)
        ) {
          respond(roomChatFailure(
            "CHAT_RECIPIENT_INVALID",
            "Choose another accepted member of this room",
          ));
          return;
        }
        const filter = recipientId
          ? {
              roomId,
              senderId: recipientId,
              recipientId: userId,
              readBy: { $ne: new mongoose.Types.ObjectId(userId) },
            }
          : {
              roomId,
              recipientId: null,
              senderId: { $ne: userId },
              readBy: { $ne: new mongoose.Types.ObjectId(userId) },
            };
        await RoomMessage.updateMany(filter, {
          $addToSet: { readBy: new mongoose.Types.ObjectId(userId) },
        });
        io.to(getUserSocketRoom(userId)).emit("room:chat:unread:updated", { roomId });
        respond({ ok: true });
      } catch (error) {
        console.error("Room chat read state could not be updated:", error);
        respond(roomChatFailure("CHAT_UNAVAILABLE", "Chat notifications could not be updated"));
      }
    });

    socket.on("room:chat:send", async (payload, acknowledge) => {
      const respond = typeof acknowledge === "function" ? acknowledge : () => {};
      if (!mongoose.isValidObjectId(payload?.roomId)) {
        respond(roomChatFailure("INVALID_ROOM_ID", "Invalid room ID"));
        return;
      }
      const roomId = new mongoose.Types.ObjectId(payload.roomId).toString();
      const userId = socket.data.user.id;
      const text = normalizeRoomChatText(payload.text);
      const recipientId = payload.recipientId == null
        ? null
        : mongoose.isValidObjectId(payload.recipientId)
          ? new mongoose.Types.ObjectId(payload.recipientId).toString()
          : undefined;
      if (recipientId === undefined) {
        respond(roomChatFailure("CHAT_RECIPIENT_INVALID", "Invalid chat recipient"));
        return;
      }
      if (!text) {
        respond(roomChatFailure(
          "INVALID_CHAT_MESSAGE",
          "Enter a message of 1 to 2000 characters",
        ));
        return;
      }
      if (!socket.rooms.has(roomId)) {
        respond(roomChatFailure(
          "ROOM_MEMBERSHIP_REQUIRED",
          "Join the active room before sending a message",
        ));
        return;
      }
      const now = Date.now();
      if (now - (socket.data.lastRoomChatMessageAt ?? 0) < 300) {
        respond(roomChatFailure("CHAT_RATE_LIMITED", "Please wait before sending another message"));
        return;
      }
      socket.data.lastRoomChatMessageAt = now;

      try {
        const members = await getRoomChatContext(roomId, userId);
        if (!members) {
          respond(roomChatFailure(
            "ROOM_MEMBERSHIP_REQUIRED",
            "Accepted room membership is required",
          ));
          return;
        }
        if (
          recipientId &&
          !isAcceptedRoomChatRecipient(members, recipientId, userId)
        ) {
          respond(roomChatFailure(
            "CHAT_RECIPIENT_INVALID",
            "Choose another accepted member of this room",
          ));
          return;
        }

        const savedMessage = await RoomMessage.create({
          roomId,
          senderId: userId,
          recipientId,
          text,
          readBy: [userId],
        });
        const message = toRoomChatMessage(savedMessage, roomId);
        if (recipientId) {
          io.to(getUserSocketRoom(userId))
            .to(getUserSocketRoom(recipientId))
            .emit("room:chat:message", message);
        } else {
          io.to(roomId).emit("room:chat:message", message);
        }
        respond({ ok: true, message });
      } catch (error) {
        console.error("Room chat message could not be sent:", error);
        respond(roomChatFailure("CHAT_UNAVAILABLE", "Message could not be sent"));
      }
    });

    socket.on("room:presenter:cursor:update", async (payload) => {
      if (!mongoose.isValidObjectId(payload?.roomId)) return;
      const roomId = new mongoose.Types.ObjectId(payload.roomId).toString();
      const cursor = normalizePresenterCursor(payload);
      if (!cursor || !socket.rooms.has(roomId)) return;

      const now = Date.now();
      if (now - (socket.data.lastPresenterCursorUpdateAt ?? 0) < 50) return;
      socket.data.lastPresenterCursorUpdateAt = now;
      try {
        if (!await canSendPresenterCursor(socket, roomId)) return;
      } catch (error) {
        console.error("Presenter cursor authorization failed:", error);
        return;
      }

      io.to(roomId).except(socket.id).emit("room:presenter:cursor:update", {
        roomId,
        userId: socket.data.user.id,
        ...cursor,
      });
    });

    socket.on("room:presenter:cursor:end", async (payload) => {
      if (!mongoose.isValidObjectId(payload?.roomId)) return;
      const roomId = new mongoose.Types.ObjectId(payload.roomId).toString();
      if (!socket.rooms.has(roomId)) return;

      try {
        if (!await canSendPresenterCursor(socket, roomId)) return;
      } catch (error) {
        console.error("Presenter cursor authorization failed:", error);
        return;
      }

      io.to(roomId).except(socket.id).emit("room:presenter:cursor:end", {
        roomId,
        userId: socket.data.user.id,
      });
    });

    socket.on("room:laser:update", async (payload) => {
      if (!mongoose.isValidObjectId(payload?.roomId)) return;
      const roomId = new mongoose.Types.ObjectId(payload.roomId).toString();
      const stroke = normalizeLaserStroke(payload.stroke);
      if (!stroke || !socket.rooms.has(roomId)) return;

      const now = Date.now();
      if (now - (socket.data.lastLaserUpdateAt ?? 0) < 50) return;
      socket.data.lastLaserUpdateAt = now;
      try {
        if (!await canSendRoomLaser(socket, roomId)) return;
      } catch (error) {
        console.error("Laser room authorization failed:", error);
        return;
      }

      io.to(roomId).except(socket.id).emit("room:laser:update", {
        roomId,
        userId: socket.data.user.id,
        stroke,
      });
    });

    socket.on("room:laser:end", async (payload) => {
      if (
        !mongoose.isValidObjectId(payload?.roomId) ||
        typeof payload.strokeId !== "string" ||
        payload.strokeId.length === 0 ||
        payload.strokeId.length > 100
      ) return;
      const roomId = new mongoose.Types.ObjectId(payload.roomId).toString();
      if (!socket.rooms.has(roomId)) return;

      try {
        if (!await canSendRoomLaser(socket, roomId)) return;
      } catch (error) {
        console.error("Laser room authorization failed:", error);
        return;
      }

      const durationMs = Number.isFinite(payload.durationMs)
        ? Math.max(0, Math.min(10_000, Math.round(payload.durationMs)))
        : 0;
      io.to(roomId).except(socket.id).emit("room:laser:end", {
        roomId,
        userId: socket.data.user.id,
        strokeId: payload.strokeId,
        durationMs,
      });
    });

    socket.on("ping", (message) => {
      socket.emit("pong", message);
    });

    socket.on("disconnecting", () => {
      socket.data.disconnectingRoomIds = [...socket.rooms].filter(
        (roomId) => mongoose.isValidObjectId(roomId),
      );
    });

    socket.on("disconnect", (reason) => {
      console.log(`Disconnected: ${socket.id} (${reason})`);
      for (const roomId of socket.data.disconnectingRoomIds ?? []) {
        setTimeout(() => {
          refreshRoomPresence(io, roomId).catch((error) => {
            console.error(`Room participant presence update failed for ${roomId}:`, error);
          });
        }, 0);
      }
    });
  });
}