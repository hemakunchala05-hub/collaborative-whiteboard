import mongoose from "mongoose";
import {
  AccessToken,
  RoomServiceClient,
  ServerError,
  TrackSource,
} from "livekit-server-sdk";
import Room from "../models/Room.js";
import ApiError from "../utils/ApiError.js";

function getLiveKitConfig() {
  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
  if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) {
    throw new ApiError(
      503,
      "VOICE_SERVICE_NOT_CONFIGURED",
      "Voice service is not configured",
    );
  }

  let url;
  try {
    url = new URL(LIVEKIT_URL);
  } catch {
    throw new ApiError(
      503,
      "VOICE_SERVICE_NOT_CONFIGURED",
      "Voice service URL is invalid",
    );
  }

  if (
    !["ws:", "wss:", "http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new ApiError(
      503,
      "VOICE_SERVICE_NOT_CONFIGURED",
      "Voice service URL is invalid",
    );
  }

  const websocketUrl = new URL(url);
  websocketUrl.protocol = url.protocol === "https:" || url.protocol === "wss:"
    ? "wss:"
    : "ws:";
  const apiUrl = new URL(url);
  apiUrl.protocol = url.protocol === "https:" || url.protocol === "wss:"
    ? "https:"
    : "http:";

  return {
    apiKey: LIVEKIT_API_KEY,
    apiSecret: LIVEKIT_API_SECRET,
    websocketUrl: websocketUrl.origin,
    apiUrl: apiUrl.origin,
  };
}

function findRoomMember(room, userId) {
  return room.members.find((member) => member.userId.toString() === userId);
}

function requireAcceptedMember(room, userId) {
  const member = findRoomMember(room, userId);
  if (!member || member.membershipStatus !== "accepted") {
    throw new ApiError(403, "ROOM_MEMBERSHIP_REQUIRED", "Room membership required");
  }
  return member;
}

async function findActiveVoiceRoom(roomId) {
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

export async function createRoomVoiceToken(roomId, userId) {
  const room = await findActiveVoiceRoom(roomId);
  const member = requireAcceptedMember(room, userId);
  const { apiKey, apiSecret, websocketUrl } = getLiveKitConfig();
  const roomName = `room-${room._id.toString()}`;
  const microphoneLocked = member.microphoneLocked === true;
  const token = new AccessToken(apiKey, apiSecret, {
    identity: userId,
    ttl: "10m",
  });

  token.addGrant({
    room: roomName,
    roomJoin: true,
    canSubscribe: true,
    canPublish: !microphoneLocked,
    canPublishData: false,
    canPublishSources: microphoneLocked ? [] : [TrackSource.MICROPHONE],
  });

  return {
    serverUrl: websocketUrl,
    token: await token.toJwt(),
    identity: userId,
    microphoneLocked,
  };
}

function participantPermission(microphoneLocked) {
  return {
    canSubscribe: true,
    canPublish: !microphoneLocked,
    canPublishData: false,
    canPublishSources: microphoneLocked ? [] : [TrackSource.MICROPHONE],
  };
}

export async function setMemberMicrophoneLock(
  roomId,
  hostId,
  participantId,
  locked,
) {
  if (
    !mongoose.isValidObjectId(participantId) ||
    typeof locked !== "boolean"
  ) {
    throw new ApiError(400, "INVALID_REQUEST", "Invalid microphone lock request");
  }

  const room = await findActiveVoiceRoom(roomId);
  if (room.hostId.toString() !== hostId) {
    throw new ApiError(403, "HOST_REQUIRED", "Only the host can change microphone access");
  }

  const member = requireAcceptedMember(room, participantId);
  const previousLock = member.microphoneLocked === true;
  const { apiKey, apiSecret, apiUrl } = getLiveKitConfig();
  const liveKitRoomName = `room-${room._id.toString()}`;
  const roomService = new RoomServiceClient(apiUrl, apiKey, apiSecret);
  let participantConnected = false;

  try {
    const participants = await roomService.listParticipants(liveKitRoomName);
    participantConnected = participants.some(
      (participant) => participant.identity === participantId,
    );
  } catch (error) {
    if (!(error instanceof ServerError) || error.code !== "not_found") {
      console.error("Could not check voice room participants:", error);
      throw new ApiError(
        503,
        "VOICE_SERVICE_UNAVAILABLE",
        "Could not update microphone access",
      );
    }
  }

  if (participantConnected) {
    try {
      await roomService.updateParticipant(liveKitRoomName, participantId, {
        permission: participantPermission(locked),
      });
    } catch (error) {
      if (!(error instanceof ServerError) || error.code !== "not_found") {
        console.error("Could not update voice participant permissions:", error);
        throw new ApiError(
          503,
          "VOICE_SERVICE_UNAVAILABLE",
          "Could not update microphone access",
        );
      }
      participantConnected = false;
    }
  }

  member.microphoneLocked = locked;
  try {
    await room.save();
  } catch (error) {
    if (participantConnected) {
      try {
        await roomService.updateParticipant(liveKitRoomName, participantId, {
          permission: participantPermission(previousLock),
        });
      } catch (rollbackError) {
        console.error("Could not restore voice permissions after room save failed:", rollbackError);
      }
    }
    throw error;
  }

  return {
    roomId: room._id.toString(),
    userId: participantId,
    microphoneLocked: locked,
  };
}
