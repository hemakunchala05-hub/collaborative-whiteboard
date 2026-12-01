import { Room, RoomEvent, Track } from "livekit-client";

const API_URL = import.meta.env?.VITE_SERVER_URL ?? "http://localhost:3000";

async function authenticatedRequest(path, token, method = "POST", body) {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.error ?? `Request failed (${response.status})`);
  }
  return result;
}

export async function requestVoiceToken(token, roomId) {
  const result = await authenticatedRequest(
    `/api/rooms/${encodeURIComponent(roomId)}/voice-token`,
    token,
  );
  return result.voice;
}

export async function setVoiceMicrophoneLock(token, roomId, userId, locked) {
  const result = await authenticatedRequest(
    `/api/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(userId)}/microphone-lock`,
    token,
    "PUT",
    { locked },
  );
  return result.microphoneLock;
}

export async function connectVoiceRoom(serverUrl, token) {
  const room = new Room();
  try {
    await room.connect(serverUrl, token, { autoSubscribe: true });
    return room;
  } catch (error) {
    await room.disconnect();
    throw error;
  }
}

export async function setVoiceMicrophoneEnabled(room, enabled, microphoneLocked) {
  if (typeof enabled !== "boolean") {
    throw new TypeError("Microphone state must be a boolean");
  }
  if (enabled && microphoneLocked) {
    throw new Error("The host has locked your microphone");
  }
  return room.localParticipant.setMicrophoneEnabled(enabled);
}

export function attachRemoteAudio(room, container) {
  const attachedTracks = new Set();
  const attachTrack = (track) => {
    if (track.kind !== Track.Kind.Audio || attachedTracks.has(track)) return;
    const element = track.attach();
    element.autoplay = true;
    container.append(element);
    attachedTracks.add(track);
  };
  const detachTrack = (track) => {
    if (!attachedTracks.delete(track)) return;
    track.detach().forEach((element) => element.remove());
  };

  room.on(RoomEvent.TrackSubscribed, attachTrack);
  room.on(RoomEvent.TrackUnsubscribed, detachTrack);
  for (const participant of room.remoteParticipants.values()) {
    for (const publication of participant.trackPublications.values()) {
      if (publication.track) attachTrack(publication.track);
    }
  }

  return () => {
    room.off(RoomEvent.TrackSubscribed, attachTrack);
    room.off(RoomEvent.TrackUnsubscribed, detachTrack);
    for (const track of attachedTracks) {
      track.detach().forEach((element) => element.remove());
    }
    attachedTracks.clear();
  };
}
