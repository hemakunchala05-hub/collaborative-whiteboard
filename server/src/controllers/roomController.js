import {
  assignPresenter,
  acceptRoomRequest,
  createRoomForUser,
  endRoomForUser,
  getPendingRequests,
  getRoomMembers,
  joinRoomForUser,
  leaveRoomForUser,
  renameRoomForHost,
  rejectRoomRequest as rejectRoomRequestForHost,
  setMemberDrawPermission,
} from "../services/roomService.js";
import {
  broadcastRoomEnded,
  broadcastRoomParticipants,
  cancelScheduledRoomEnd,
  getConnectedRoomUserIds,
  getUserSocketRoom,
  refreshRoomPresence,
} from "../sockets/index.js";
import ApiError from "../utils/ApiError.js";

export async function createRoom(req, res, next) {
  try {
    const room = await createRoomForUser(req.userId, req.body.roomName);
    return res.status(201).json({ room });
  } catch (error) {
    return next(error);
  }
}

export async function renameRoom(req, res, next) {
  try {
    const room = await renameRoomForHost(
      req.params.roomId,
      req.userId,
      req.body.roomName,
    );
    const io = req.app.get("io");
    io?.to(room.roomId).emit("room:renamed", room);
    return res.status(200).json({ room });
  } catch (error) {
    return next(error);
  }
}

export async function joinRoom(req, res, next) {
  try {
    const io = req.app.get("io");
    if (!io) {
      throw new ApiError(
        503,
        "SOCKET_NOT_CONFIGURED",
        "Live room service is not configured",
      );
    }

    const room = await joinRoomForUser(req.userId, req.body.roomCode);
    if (room.membershipStatus === "waiting") {
      io.to(getUserSocketRoom(room.hostId)).emit("room:request", {
        roomId: room.roomId,
        user: {
          id: req.user.id,
          displayName: req.user.displayName,
        },
      });
    }
    return res.status(200).json({ room });
  } catch (error) {
    return next(error);
  }
}

export async function listPendingRequests(req, res, next) {
  try {
    const requests = await getPendingRequests(req.params.roomId, req.userId);
    return res.status(200).json({ requests });
  } catch (error) {
    return next(error);
  }
}

export async function approveRoomRequest(req, res, next) {
  try {
    const io = req.app.get("io");
    if (!io) {
      throw new ApiError(
        503,
        "SOCKET_NOT_CONFIGURED",
        "Live room service is not configured",
      );
    }

    const approval = await acceptRoomRequest(
      req.params.roomId,
      req.userId,
      req.params.userId,
    );
    const userRoom = getUserSocketRoom(approval.userId);
    await broadcastRoomParticipants(io, approval.roomId);
    io.to(approval.roomId).emit("room:members:updated", {
      roomId: approval.roomId,
    });
    io.to(userRoom).emit("room:accepted", {
      roomId: approval.roomId,
      userId: approval.userId,
    });

    return res.status(200).json({ room: approval });
  } catch (error) {
    return next(error);
  }
}

export async function rejectRoomRequest(req, res, next) {
  try {
    const io = req.app.get("io");
    if (!io) {
      throw new ApiError(
        503,
        "SOCKET_NOT_CONFIGURED",
        "Live room service is not configured",
      );
    }

    const rejection = await rejectRoomRequestForHost(
      req.params.roomId,
      req.userId,
      req.params.userId,
    );
    io.to(getUserSocketRoom(rejection.userId)).emit("room:rejected", {
      roomId: rejection.roomId,
      userId: rejection.userId,
    });
    io.to(rejection.roomId).emit("room:members:updated", {
      roomId: rejection.roomId,
      rejectedUserId: rejection.userId,
    });

    return res.status(200).json({ room: rejection });
  } catch (error) {
    return next(error);
  }
}

export async function listRoomMembers(req, res, next) {
  try {
    const roomId = req.params.roomId;
    const members = await getRoomMembers(roomId, req.userId);
    const io = req.app.get("io");
    const connectedUserIds = new Set(
      io ? await getConnectedRoomUserIds(io, roomId) : [],
    );
    return res.status(200).json({
      hostId: members.find((member) => member.role === "host")?.userId ?? null,
      members: members.map((member) => ({
        ...member,
        isConnected: connectedUserIds.has(member.userId),
      })),
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateDrawPermission(req, res, next) {
  try {
    const io = req.app.get("io");
    if (!io) {
      throw new ApiError(
        503,
        "SOCKET_NOT_CONFIGURED",
        "Live room service is not configured",
      );
    }

    const permission = await setMemberDrawPermission(
      req.params.roomId,
      req.userId,
      req.params.userId,
      req.body.canDraw,
    );
    io.to(permission.roomId).emit("room:members:updated", {
      roomId: permission.roomId,
    });

    return res.status(200).json({ permission });
  } catch (error) {
    return next(error);
  }
}

export async function updatePresenter(req, res, next) {
  try {
    const io = req.app.get("io");
    if (!io) {
      throw new ApiError(
        503,
        "SOCKET_NOT_CONFIGURED",
        "Live room service is not configured",
      );
    }

    const presenter = await assignPresenter(
      req.params.roomId,
      req.userId,
      req.body.userId,
    );
    io.to(presenter.roomId).emit("room:presenter:cursor:end", {
      roomId: presenter.roomId,
      userId: presenter.previousPresenterId,
    });
    io.to(presenter.roomId).emit("room:members:updated", {
      roomId: presenter.roomId,
    });

    return res.status(200).json({ presenter });
  } catch (error) {
    return next(error);
  }
}

export async function leaveRoom(req, res, next) {
  try {
    const io = req.app.get("io");
    if (!io) {
      throw new ApiError(
        503,
        "SOCKET_NOT_CONFIGURED",
        "Live room service is not configured",
      );
    }

    const result = await leaveRoomForUser(req.params.roomId, req.userId);
    if (result.status === "ended") {
      cancelScheduledRoomEnd(result.roomId);
      await broadcastRoomEnded(io, result);
      return res.status(200).json({ room: result });
    }

    io.to(result.roomId).emit("room:members:updated", {
      roomId: result.roomId,
      leftUserId: result.userId,
      presenterId: result.newPresenterId,
      hostId: result.hostId,
    });
    const userRoom = getUserSocketRoom(result.userId);
    io.to(userRoom).emit("room:left", {
      roomId: result.roomId,
      userId: result.userId,
    });
    await io.in(userRoom).socketsLeave(result.roomId);
    await refreshRoomPresence(io, result.roomId);
    if (result.newHostId) {
      io.to(getUserSocketRoom(result.newHostId)).emit("room:host:updated", {
        roomId: result.roomId,
        hostId: result.hostId,
      });
    }

    return res.status(200).json({ room: result });
  } catch (error) {
    return next(error);
  }
}

export async function endRoom(req, res, next) {
  try {
    const io = req.app.get("io");
    if (!io) {
      throw new ApiError(
        503,
        "SOCKET_NOT_CONFIGURED",
        "Live room service is not configured",
      );
    }

    const result = await endRoomForUser(req.params.roomId, req.userId);
    cancelScheduledRoomEnd(result.roomId);
    await broadcastRoomEnded(io, result);

    return res.status(200).json({ room: result });
  } catch (error) {
    return next(error);
  }
}