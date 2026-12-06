import mongoose from "mongoose";
import Room from "../models/Room.js";
import ApiError from "../utils/ApiError.js";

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

export async function joinAuthenticatedSocketRoom(socket, roomId) {
  if (!mongoose.isValidObjectId(roomId)) {
    throw new ApiError(400, "INVALID_ROOM_ID", "Invalid room ID");
  }
  const canonicalRoomId = new mongoose.Types.ObjectId(roomId).toString();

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
        await broadcastRoomParticipants(io, result.roomId);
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
        if (result.left) await broadcastRoomParticipants(io, result.roomId);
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
          broadcastRoomParticipants(io, roomId).catch((error) => {
            console.error(`Room participant presence update failed for ${roomId}:`, error);
          });
        }, 0);
      }
    });
  });
}