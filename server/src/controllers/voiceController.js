import {
  createRoomVoiceToken,
  setMemberMicrophoneLock,
} from "../services/voiceService.js";
import ApiError from "../utils/ApiError.js";

export async function createVoiceToken(req, res, next) {
  try {
    const voice = await createRoomVoiceToken(req.params.roomId, req.userId);
    return res.status(200).json({ voice });
  } catch (error) {
    return next(error);
  }
}

export async function updateMemberMicrophoneLock(req, res, next) {
  try {
    const io = req.app.get("io");
    if (!io) {
      throw new ApiError(
        503,
        "SOCKET_NOT_CONFIGURED",
        "Live room service is not configured",
      );
    }

    const microphoneLock = await setMemberMicrophoneLock(
      req.params.roomId,
      req.userId,
      req.params.userId,
      req.body.locked,
    );
    io.to(microphoneLock.roomId).emit(
      "voice:microphone-lock-updated",
      microphoneLock,
    );
    io.to(microphoneLock.roomId).emit("room:members:updated", {
      roomId: microphoneLock.roomId,
    });

    return res.status(200).json({ microphoneLock });
  } catch (error) {
    return next(error);
  }
}
