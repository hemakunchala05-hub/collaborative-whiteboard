import { useCallback, useEffect, useRef, useState } from "react";
import InfiniteCanvas from "./components/whiteboard/InfiniteCanvas.jsx";
import TopNavigation from "./components/layout/TopNavigation.jsx";
import LeftToolPanel from "./components/layout/LeftToolPanel.jsx";
import BottomCanvasControls from "./components/layout/BottomCanvasControls.jsx";
import ShapePropertiesToolbar from "./components/whiteboard/ShapePropertiesToolbar.jsx";
import DrawingToolbar from "./components/whiteboard/DrawingToolbar.jsx";
import TextToolbar from "./components/whiteboard/TextToolbar.jsx";
import StickyNoteToolbar from "./components/whiteboard/StickyNoteToolbar.jsx";
import ConnectorToolbar from "./components/whiteboard/ConnectorToolbar.jsx";
import EraserToolbar from "./components/whiteboard/EraserToolbar.jsx";
import LaserPointerToolbar from "./components/whiteboard/LaserPointerToolbar.jsx";
import ShapeToolToolbar from "./components/whiteboard/ShapeToolToolbar.jsx";
import ImageToolbar from "./components/whiteboard/ImageToolbar.jsx";
import ImagePropertiesToolbar from "./components/whiteboard/ImagePropertiesToolbar.jsx";
import { createBoardThumbnail, exportBoard } from "./services/boardExport.js";
import {
  acceptRoomRequest,
  assignPresenter,
  getPendingRequests,
  getPersonalBoard,
  getRoomMembers,
  rejectRoomRequest,
  getRoomBoard,
  savePersonalBoard,
  saveRoomBoard,
  setMemberDrawPermission,
} from "./services/authService.js";
import { getSocket } from "./services/socketService.js";
import RoomRequestsDialog from "./components/room/RoomRequestsDialog.jsx";
import RoomParticipantsPopover from "./components/room/RoomParticipantsPopover.jsx";
import RoomChatPanel from "./components/room/RoomChatPanel.jsx";
import { mergeBoardObjects } from "./services/boardSync.js";
import { saveStickyNote } from "./services/stickyNoteExport.js";

function describeError(error) {
  const details = error.details
    ?.map(({ field, message }) => `${field || "request"}: ${message}`)
    .join("; ");
  return details ? `${error.message}: ${details}` : error.message;
}

function cloneObjects(sourceObjects) {
  const selectedIds = new Set(sourceObjects.map((object) => object.id));
  const idMap = new Map(sourceObjects.map((object) => [object.id, crypto.randomUUID()]));
  return sourceObjects.map((object) => ({
    ...object,
    id: idMap.get(object.id),
    x: (object.x ?? 0) + 24,
    y: (object.y ?? 0) + 24,
    ...(object.type === "connector" && {
      sourceShapeId: selectedIds.has(object.sourceShapeId)
        ? idMap.get(object.sourceShapeId)
        : object.sourceShapeId,
      targetShapeId: selectedIds.has(object.targetShapeId)
        ? idMap.get(object.targetShapeId)
        : object.targetShapeId,
    }),
  }));
}

export default function App({
  token,
  currentUserId,
  room,
  personalBoard,
  onBack,
  onRoomUpdate,
  onPersonalBoardUpdate,
  onRename,
  onEndRoom,
  onLeaveRoom,
}) {
  const boardId = room?.roomId ?? personalBoard?.boardId;
  const roomId = room?.roomId;
  const isPersonalBoard = Boolean(personalBoard);
  const isArchivedMeeting = Boolean(personalBoard?.archivedFromRoomId);
  const isReadOnly = isArchivedMeeting ||
    room?.status === "ended" ||
    (room?.status === "active" && !room.canDraw);
  const boardName = room?.roomName ?? personalBoard?.boardName;
  const [tool, setTool] = useState("select");
  const [gridVisible, setGridVisible] = useState(true);
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  const [objects, setObjectsState] = useState([]);
  const [history, setHistory] = useState({ past: [], future: [] });
  const objectsRef = useRef(objects);
  const historyRef = useRef(history);
  const clipboardRef = useRef([]);
  const objectNodeRefs = useRef({});
  const [selectedIds, setSelectedIds] = useState([]);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [stickyNoteSaveMessage, setStickyNoteSaveMessage] = useState({
    noteId: null,
    message: "",
  });
  const [isSavingStickyNote, setIsSavingStickyNote] = useState(false);
  const [drawingColor, setDrawingColor] = useState("#17243b");
  const [drawingSize, setDrawingSize] = useState(3);
  const [drawingOpacity, setDrawingOpacity] = useState(1);
  const [smartDrawing, setSmartDrawing] = useState(false);
  const [eraserSize, setEraserSize] = useState(24);
  const [laserDuration, setLaserDuration] = useState(3);
  const [shapeType, setShapeType] = useState("rectangle");
  const [connectorOptions, setConnectorOptions] = useState({
    route: "straight",
    arrowStyle: "none",
  });
  const [imageError, setImageError] = useState("");
  const [boardReady, setBoardReady] = useState(!boardId);
  const [boardLoadError, setBoardLoadError] = useState("");
  const [isLeaving, setIsLeaving] = useState(false);
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);
  const [leaveDialogError, setLeaveDialogError] = useState("");
  const [saveState, setSaveState] = useState(boardId ? "loading" : undefined);
  const [saveError, setSaveError] = useState("");
  const [saveCycle, setSaveCycle] = useState(0);
  const [roomRequests, setRoomRequests] = useState([]);
  const [activeRoomPopover, setActiveRoomPopover] = useState(null);
  const [roomRequestsLoading, setRoomRequestsLoading] = useState(false);
  const [roomRequestsError, setRoomRequestsError] = useState("");
  const [processingRequest, setProcessingRequest] = useState(null);
  const [roomMembers, setRoomMembers] = useState([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatRecipient, setChatRecipient] = useState(null);
  const [roomChatUnread, setRoomChatUnread] = useState(false);
  const [privateChatUnreadIds, setPrivateChatUnreadIds] = useState(() => new Set());
  const [roomMembersLoading, setRoomMembersLoading] = useState(false);
  const [roomMembersError, setRoomMembersError] = useState("");
  const [roomMemberAction, setRoomMemberAction] = useState(null);
  const [voiceState, setVoiceState] = useState("disconnected");
  const [voiceError, setVoiceError] = useState("");
  const [voiceMicrophones, setVoiceMicrophones] = useState({});
  const [speakingUserIds, setSpeakingUserIds] = useState([]);
  const [remoteLaserStrokes, setRemoteLaserStrokes] = useState([]);
  const [presenterCursor, setPresenterCursor] = useState(null);
  const boardVersionRef = useRef(0);
  const lastSavedSnapshotRef = useRef("[]");
  const laserTimeoutsRef = useRef(new Map());
  const presenterCursorTimeoutsRef = useRef(new Map());
  const lastPresenterCursorEmitAtRef = useRef(-Infinity);
  const voiceRoomRef = useRef(null);
  const voiceAudioContainerRef = useRef(null);
  const chatConversationRef = useRef({ open: false, recipientId: null });
  const chatUnreadRequestRef = useRef(0);
  const saveInProgressRef = useRef(false);
  const savePromiseRef = useRef(Promise.resolve());
  const queuedSaveRef = useRef(false);
  const boardConflictRef = useRef(false);
  const leavingRef = useRef(false);
  chatConversationRef.current = {
    open: chatOpen,
    recipientId: chatRecipient?.userId ?? null,
  };

  const loadRoomRequests = useCallback(async () => {
    if (!roomId || room?.role !== "host" || room.status !== "active") return;
    setRoomRequestsLoading(true);
    setRoomRequestsError("");
    try {
      const result = await getPendingRequests(token, roomId);
      setRoomRequests((current) => {
        const requestsByUserId = new Map(
          result.requests.map((request) => [request.userId, request]),
        );
        current.forEach((request) => requestsByUserId.set(request.userId, request));
        return [...requestsByUserId.values()];
      });
    } catch (error) {
      setRoomRequestsError(error.message);
    } finally {
      setRoomRequestsLoading(false);
    }
  }, [room?.role, room?.status, roomId, token]);

  useEffect(() => {
    if (!roomId || room?.role !== "host" || room.status !== "active") return undefined;
    const socket = getSocket();
    const handleRoomRequest = ({ roomId: requestedRoomId, user }) => {
      if (requestedRoomId !== roomId || !user?.id) return;
      setRoomRequests((current) => (
        current.some((request) => request.userId === user.id)
          ? current
          : [...current, {
              userId: user.id,
              displayName: user.displayName ?? "Room member",
            }]
      ));
      setRoomRequestsError("");
    };

    socket.on("room:request", handleRoomRequest);
    void loadRoomRequests();
    return () => socket.off("room:request", handleRoomRequest);
  }, [loadRoomRequests, room?.role, room?.status, roomId]);

  const handleRoomRequestAction = useCallback(async (request, action) => {
    if (!roomId) return;
    setProcessingRequest({ userId: request.userId, action });
    setRoomRequestsError("");
    try {
      if (action === "allow") {
        await acceptRoomRequest(token, roomId, request.userId);
      } else {
        await rejectRoomRequest(token, roomId, request.userId);
      }
      setRoomRequests((current) => current.filter((item) => item.userId !== request.userId));
    } catch (error) {
      setRoomRequestsError(error.message);
    } finally {
      setProcessingRequest(null);
    }
  }, [roomId, token]);

  const refreshRoomMembers = useCallback(async () => {
    if (!roomId || room?.status !== "active") return;
    setRoomMembersLoading(true);
    setRoomMembersError("");
    try {
      const result = await getRoomMembers(token, roomId);
      setRoomMembers(result.members);
      const currentMember = result.members.find(
        (member) => member.userId === currentUserId,
      );
      if (currentMember) {
        onRoomUpdate?.({
          canDraw: currentMember.canDraw,
          isPresenter: currentMember.isPresenter,
          role: currentMember.role,
          hostId: result.hostId ?? room?.hostId,
        });
      }
    } catch (error) {
      setRoomMembersError(error.message);
    } finally {
      setRoomMembersLoading(false);
    }
  }, [currentUserId, onRoomUpdate, room?.hostId, room?.status, roomId, token]);

  const updateVoiceState = useCallback((liveKitRoom) => {
    if (!liveKitRoom) return;
    const participants = [
      liveKitRoom.localParticipant,
      ...liveKitRoom.remoteParticipants.values(),
    ];
    setVoiceMicrophones(Object.fromEntries(
      participants.map((participant) => [
        participant.identity,
        participant.isMicrophoneEnabled,
      ]),
    ));
    setSpeakingUserIds(
      liveKitRoom.activeSpeakers.map((participant) => participant.identity),
    );
    setVoiceState("connected");
  }, []);

  useEffect(() => {
    if (!roomId || room?.status !== "active") {
      setRoomMembers([]);
      return undefined;
    }

    const socket = getSocket();
    const handleMembersUpdated = ({ roomId: updatedRoomId }) => {
      if (updatedRoomId === roomId) void refreshRoomMembers();
    };
    const handleParticipantsUpdated = ({ roomId: updatedRoomId, userIds }) => {
      if (updatedRoomId !== roomId || !Array.isArray(userIds)) return;
      const connectedUserIds = new Set(userIds);
      setRoomMembers((current) => current.map((member) => ({
        ...member,
        isConnected: connectedUserIds.has(member.userId),
      })));
    };
    const handleMicrophoneLockUpdated = (microphoneLock) => {
      if (microphoneLock.roomId !== roomId) return;
      setRoomMembers((current) => current.map((member) => (
        member.userId === microphoneLock.userId
          ? { ...member, microphoneLocked: microphoneLock.microphoneLocked }
          : member
      )));
      if (
        microphoneLock.userId === currentUserId &&
        microphoneLock.microphoneLocked &&
        voiceRoomRef.current?.localParticipant.isMicrophoneEnabled
      ) {
        void import("./services/voiceService.js")
          .then(({ setVoiceMicrophoneEnabled }) => (
            setVoiceMicrophoneEnabled(voiceRoomRef.current, false, true)
          ))
          .then(() => updateVoiceState(voiceRoomRef.current))
          .catch((error) => setVoiceError(error.message));
      }
    };

    socket.on("room:members:updated", handleMembersUpdated);
    socket.on("room:participants:updated", handleParticipantsUpdated);
    socket.on("voice:microphone-lock-updated", handleMicrophoneLockUpdated);
    void refreshRoomMembers();
    return () => {
      socket.off("room:members:updated", handleMembersUpdated);
      socket.off("room:participants:updated", handleParticipantsUpdated);
      socket.off("voice:microphone-lock-updated", handleMicrophoneLockUpdated);
    };
  }, [currentUserId, refreshRoomMembers, room?.status, roomId, updateVoiceState]);

  useEffect(() => {
    if (!roomId || room?.status !== "active") {
      setRoomChatUnread(false);
      setPrivateChatUnreadIds(new Set());
      return undefined;
    }

    let active = true;
    const socket = getSocket();
    const loadUnreadState = () => {
      const requestId = ++chatUnreadRequestRef.current;
      socket.timeout(5000).emit("room:chat:unread", { roomId }, (timeoutError, result) => {
        if (!active || requestId !== chatUnreadRequestRef.current) return;
        if (timeoutError || !result?.ok) {
          console.error(
            "Could not load unread chat state:",
            timeoutError ?? result?.error ?? "Unknown error",
          );
          return;
        }
        setRoomChatUnread(result.roomUnread === true);
        setPrivateChatUnreadIds(new Set(result.privateUnreadUserIds ?? []));
      });
    };
    const handleMessage = (message) => {
      if (message.roomId !== roomId || message.senderId === currentUserId) return;
      const conversation = chatConversationRef.current;
      if (message.recipientId == null) {
        if (!(conversation.open && conversation.recipientId == null)) {
          setRoomChatUnread(true);
        }
      } else if (message.recipientId === currentUserId) {
        if (!(conversation.open && conversation.recipientId === message.senderId)) {
          setPrivateChatUnreadIds((current) => new Set(current).add(message.senderId));
        }
      }
    };
    const handleUnreadUpdated = ({ roomId: updatedRoomId }) => {
      if (updatedRoomId === roomId) loadUnreadState();
    };
    const handleRoomPresenceUpdated = ({ roomId: updatedRoomId }) => {
      if (updatedRoomId === roomId) loadUnreadState();
    };

    setRoomChatUnread(false);
    setPrivateChatUnreadIds(new Set());
    socket.on("room:chat:message", handleMessage);
    socket.on("room:chat:unread:updated", handleUnreadUpdated);
    socket.on("room:participants:updated", handleRoomPresenceUpdated);
    loadUnreadState();
    return () => {
      active = false;
      socket.off("room:chat:message", handleMessage);
      socket.off("room:chat:unread:updated", handleUnreadUpdated);
      socket.off("room:participants:updated", handleRoomPresenceUpdated);
    };
  }, [currentUserId, room?.status, roomId]);

  useEffect(() => {
    if (!roomId || room?.status !== "active") return undefined;
    let cancelled = false;
    let connectedRoom;
    let detachAudio;
    let events = [];
    let RoomEvent;
    const update = () => updateVoiceState(connectedRoom);
    const handleVoiceDisconnected = () => {
      if (voiceRoomRef.current === connectedRoom) voiceRoomRef.current = null;
      setVoiceState("disconnected");
      setVoiceMicrophones({});
      setSpeakingUserIds([]);
    };

    setVoiceState("connecting");
    setVoiceError("");
    void (async () => {
      try {
        const [liveKitClient, voiceService] = await Promise.all([
          import("livekit-client"),
          import("./services/voiceService.js"),
        ]);
        if (cancelled) return;
        ({ RoomEvent } = liveKitClient);
        events = [
          RoomEvent.ActiveSpeakersChanged,
          RoomEvent.ParticipantConnected,
          RoomEvent.ParticipantDisconnected,
          RoomEvent.TrackMuted,
          RoomEvent.TrackUnmuted,
          RoomEvent.LocalTrackPublished,
          RoomEvent.LocalTrackUnpublished,
          RoomEvent.Reconnected,
        ];
        const { serverUrl, token: voiceToken } =
          await voiceService.requestVoiceToken(token, roomId);
        if (cancelled) {
          return;
        }
        const liveKitRoom = await voiceService.connectVoiceRoom(serverUrl, voiceToken);
        if (cancelled) {
          void liveKitRoom.disconnect();
          return;
        }
        connectedRoom = liveKitRoom;
        voiceRoomRef.current = liveKitRoom;
        detachAudio = voiceService.attachRemoteAudio(
          liveKitRoom,
          voiceAudioContainerRef.current,
        );
        for (const event of events) liveKitRoom.on(event, update);
        liveKitRoom.on(RoomEvent.Disconnected, handleVoiceDisconnected);
        update();
      } catch (error) {
        if (!cancelled) {
          setVoiceState("error");
          setVoiceError(error.message);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (connectedRoom) {
        for (const event of events) connectedRoom.off(event, update);
        if (RoomEvent) {
          connectedRoom.off(RoomEvent.Disconnected, handleVoiceDisconnected);
        }
        detachAudio?.();
        if (voiceRoomRef.current === connectedRoom) voiceRoomRef.current = null;
        void connectedRoom.disconnect();
      }
      setVoiceState("disconnected");
      setVoiceMicrophones({});
      setSpeakingUserIds([]);
    };
  }, [room?.status, roomId, token, updateVoiceState]);

  const handleRoomMemberAction = useCallback(async (member, action) => {
    if (!roomId || room?.role !== "host") return;
    setRoomMemberAction({ userId: member.userId, action });
    setRoomMembersError("");
    try {
      if (action === "drawing") {
        await setMemberDrawPermission(token, roomId, member.userId, !member.canDraw);
      } else if (action === "microphone") {
        const { setVoiceMicrophoneLock } = await import("./services/voiceService.js");
        await setVoiceMicrophoneLock(
          token,
          roomId,
          member.userId,
          !member.microphoneLocked,
        );
      } else if (action === "presenter") {
        await assignPresenter(
          token,
          roomId,
          member.isPresenter ? room.hostId : member.userId,
        );
      }
      await refreshRoomMembers();
    } catch (error) {
      setRoomMembersError(error.message);
    } finally {
      setRoomMemberAction(null);
    }
  }, [refreshRoomMembers, room?.hostId, room?.role, roomId, token]);

  const handleOwnMicrophoneToggle = useCallback(async () => {
    const liveKitRoom = voiceRoomRef.current;
    if (!liveKitRoom) {
      setVoiceError("Voice connection is not ready.");
      return;
    }
    const ownMember = roomMembers.find((member) => member.userId === currentUserId);
    const enabled = Boolean(voiceMicrophones[currentUserId]);
    try {
      const { setVoiceMicrophoneEnabled } = await import("./services/voiceService.js");
      await setVoiceMicrophoneEnabled(
        liveKitRoom,
        !enabled,
        ownMember?.microphoneLocked === true,
      );
      updateVoiceState(liveKitRoom);
      setVoiceError("");
    } catch (error) {
      setVoiceError(error.message);
    }
  }, [currentUserId, roomMembers, updateVoiceState, voiceMicrophones]);

  const sendRoomLaserUpdate = useCallback((stroke) => {
    if (
      !roomId ||
      room?.status !== "active" ||
      (room.role !== "host" && !room.canDraw)
    ) return;
    getSocket().volatile.emit("room:laser:update", {
      roomId,
      stroke: { id: stroke.id, points: stroke.points },
    });
  }, [room?.canDraw, room?.role, room?.status, roomId]);

  const finishRoomLaser = useCallback((strokeId, durationMs) => {
    if (
      !roomId ||
      room?.status !== "active" ||
      (room.role !== "host" && !room.canDraw)
    ) return;
    getSocket().emit("room:laser:end", { roomId, strokeId, durationMs });
  }, [room?.canDraw, room?.role, room?.status, roomId]);

  const showPresenterCursor = useCallback((cursor) => {
    setPresenterCursor(cursor);
    const previousTimeout = presenterCursorTimeoutsRef.current.get(cursor.userId);
    if (previousTimeout) window.clearTimeout(previousTimeout);
    const timeout = window.setTimeout(() => {
      setPresenterCursor((current) => (
        current?.userId === cursor.userId ? null : current
      ));
      presenterCursorTimeoutsRef.current.delete(cursor.userId);
    }, 1400);
    presenterCursorTimeoutsRef.current.set(cursor.userId, timeout);
  }, []);

  const clearPresenterCursor = useCallback((userId) => {
    const timeout = presenterCursorTimeoutsRef.current.get(userId);
    if (timeout) window.clearTimeout(timeout);
    presenterCursorTimeoutsRef.current.delete(userId);
    setPresenterCursor((current) => (
      current?.userId === userId ? null : current
    ));
  }, []);

  const sendPresenterCursorUpdate = useCallback((point) => {
    if (
      !roomId ||
      room?.status !== "active" ||
      room?.isPresenter !== true ||
      (room.role !== "host" && !room.canDraw)
    ) return;
    const now = performance.now();
    if (now - lastPresenterCursorEmitAtRef.current < 50) return;
    lastPresenterCursorEmitAtRef.current = now;
    const cursor = { userId: currentUserId, x: point.x, y: point.y };
    showPresenterCursor(cursor);
    getSocket().volatile.emit("room:presenter:cursor:update", {
      roomId,
      x: point.x,
      y: point.y,
    });
  }, [currentUserId, room?.canDraw, room?.isPresenter, room?.role, room?.status, roomId, showPresenterCursor]);

  const finishPresenterCursor = useCallback(() => {
    if (
      roomId &&
      room?.status === "active" &&
      room?.isPresenter === true &&
      (room.role === "host" || room.canDraw)
    ) {
      getSocket().volatile.emit("room:presenter:cursor:end", { roomId });
    }
    clearPresenterCursor(currentUserId);
  }, [clearPresenterCursor, currentUserId, room?.canDraw, room?.isPresenter, room?.role, room?.status, roomId]);

  useEffect(() => () => {
    presenterCursorTimeoutsRef.current.forEach((timeout) => window.clearTimeout(timeout));
    presenterCursorTimeoutsRef.current.clear();
  }, []);

  useEffect(() => {
    setPresenterCursor(null);
    presenterCursorTimeoutsRef.current.forEach((timeout) => window.clearTimeout(timeout));
    presenterCursorTimeoutsRef.current.clear();
    if (!roomId || room?.status !== "active") return undefined;
    const socket = getSocket();
    const handleCursorUpdate = ({ roomId: eventRoomId, userId, x, y }) => {
      if (
        eventRoomId !== roomId ||
        typeof userId !== "string" ||
        userId === currentUserId ||
        !Number.isFinite(x) ||
        !Number.isFinite(y)
      ) return;
      showPresenterCursor({ userId, x, y });
    };
    const handleCursorEnd = ({ roomId: eventRoomId, userId }) => {
      if (eventRoomId === roomId && typeof userId === "string") {
        clearPresenterCursor(userId);
      }
    };

    socket.on("room:presenter:cursor:update", handleCursorUpdate);
    socket.on("room:presenter:cursor:end", handleCursorEnd);
    return () => {
      socket.off("room:presenter:cursor:update", handleCursorUpdate);
      socket.off("room:presenter:cursor:end", handleCursorEnd);
    };
  }, [clearPresenterCursor, currentUserId, room?.status, roomId, showPresenterCursor]);

  const applyRemoteRoomBoard = useCallback((serverBoard) => {
    const remoteObjects = serverBoard.objects ?? [];
    const previousSnapshot = JSON.parse(lastSavedSnapshotRef.current);
    const localObjects = objectsRef.current;
    const hasLocalChanges =
      JSON.stringify(localObjects) !== lastSavedSnapshotRef.current;
    const mergedObjects = hasLocalChanges
      ? mergeBoardObjects(previousSnapshot, localObjects, remoteObjects)
      : remoteObjects;

    boardVersionRef.current = serverBoard.version;
    lastSavedSnapshotRef.current = JSON.stringify(remoteObjects);
    boardConflictRef.current = false;
    objectsRef.current = mergedObjects;
    historyRef.current = { past: [], future: [] };
    setObjectsState(mergedObjects);
    setHistory(historyRef.current);
    setSaveError("");
    setSaveState(
      JSON.stringify(mergedObjects) === JSON.stringify(remoteObjects)
        ? "saved"
        : "saving",
    );
    if (JSON.stringify(mergedObjects) !== JSON.stringify(remoteObjects)) {
      setSaveCycle((current) => current + 1);
    }
    onRoomUpdate?.({
      thumbnail: serverBoard.thumbnail,
      updatedAt: serverBoard.updatedAt,
    });
  }, [onRoomUpdate]);

  useEffect(() => {
    if (!roomId || room?.status !== "active") return undefined;
    const socket = getSocket();
    const handleRoomBoardUpdate = ({ roomId: updatedRoomId, board }) => {
      if (
        updatedRoomId !== roomId ||
        !board ||
        saveInProgressRef.current ||
        board.version <= boardVersionRef.current
      ) {
        return;
      }
      applyRemoteRoomBoard(board);
    };

    socket.on("room:board:updated", handleRoomBoardUpdate);
    return () => socket.off("room:board:updated", handleRoomBoardUpdate);
  }, [applyRemoteRoomBoard, room?.status, roomId]);

  useEffect(() => {
    setRemoteLaserStrokes([]);
    if (!roomId || room?.status !== "active") return undefined;
    const socket = getSocket();
    const clearTimer = (key) => {
      const timeout = laserTimeoutsRef.current.get(key);
      if (timeout) window.clearTimeout(timeout);
      laserTimeoutsRef.current.delete(key);
    };
    const removeStroke = (key) => {
      clearTimer(key);
      setRemoteLaserStrokes((current) => current.filter((stroke) => stroke.key !== key));
    };
    const handleLaserUpdate = ({ roomId: eventRoomId, userId, stroke }) => {
      if (
        eventRoomId !== roomId ||
        !userId ||
        !stroke?.id ||
        !Array.isArray(stroke.points)
      ) return;
      const key = `${userId}:${stroke.id}`;
      setRemoteLaserStrokes((current) => [
        ...current.filter((item) => item.key !== key),
        { ...stroke, key },
      ]);
      clearTimer(key);
      laserTimeoutsRef.current.set(key, window.setTimeout(
        () => removeStroke(key),
        1500,
      ));
    };
    const handleLaserEnd = ({ roomId: eventRoomId, userId, strokeId, durationMs }) => {
      if (eventRoomId !== roomId || !userId || !strokeId) return;
      const key = `${userId}:${strokeId}`;
      clearTimer(key);
      if (!Number.isFinite(durationMs) || durationMs <= 0) {
        removeStroke(key);
        return;
      }
      laserTimeoutsRef.current.set(key, window.setTimeout(
        () => removeStroke(key),
        durationMs,
      ));
    };

    socket.on("room:laser:update", handleLaserUpdate);
    socket.on("room:laser:end", handleLaserEnd);
    return () => {
      socket.off("room:laser:update", handleLaserUpdate);
      socket.off("room:laser:end", handleLaserEnd);
      laserTimeoutsRef.current.forEach((timeout) => window.clearTimeout(timeout));
      laserTimeoutsRef.current.clear();
    };
  }, [room?.status, roomId]);

  const loadBoard = useCallback(async () => {
    if (!boardId || !token) return;
    setBoardReady(false);
    setBoardLoadError("");
    setSaveState("loading");
    try {
      const result = isPersonalBoard
        ? await getPersonalBoard(token, boardId)
        : await getRoomBoard(token, boardId);
      const loadedObjects = result.board.objects ?? [];
      objectsRef.current = loadedObjects;
      historyRef.current = { past: [], future: [] };
      setObjectsState(loadedObjects);
      setHistory(historyRef.current);
      setSelectedIds([]);
      setView({ x: 0, y: 0, scale: 1 });
      boardVersionRef.current = result.board.version ?? 0;
      lastSavedSnapshotRef.current = JSON.stringify(loadedObjects);
      boardConflictRef.current = false;
      setSaveError("");
      setSaveState("saved");
      setBoardReady(true);
      if (isPersonalBoard) {
        onPersonalBoardUpdate?.({
          thumbnail: result.board.thumbnail,
          updatedAt: result.board.updatedAt,
        });
      } else {
        onRoomUpdate?.({
          ...result.room,
          thumbnail: result.board.thumbnail,
          updatedAt: result.board.updatedAt,
        });
      }
    } catch (error) {
      setBoardLoadError(error.message);
      setSaveError(error.message);
      setSaveState("error");
    }
  }, [boardId, isPersonalBoard, onPersonalBoardUpdate, onRoomUpdate, token]);

  useEffect(() => {
    if (boardId) void loadBoard();
  }, [boardId, loadBoard]);

  const persistSnapshot = useCallback(async (snapshot) => {
    setSaveState("saving");
    setSaveError("");
    let pendingSnapshot = snapshot;
    let baselineSnapshot = JSON.parse(lastSavedSnapshotRef.current);
    let expectedVersion = boardVersionRef.current;

    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const serializedSnapshot = JSON.stringify(pendingSnapshot);
        try {
          const thumbnail = createBoardThumbnail(pendingSnapshot, objectNodeRefs.current);
          const result = isPersonalBoard
            ? await savePersonalBoard(
                token,
                boardId,
                pendingSnapshot,
                thumbnail,
                expectedVersion,
              )
            : await saveRoomBoard(
                token,
                boardId,
                pendingSnapshot,
                thumbnail,
                expectedVersion,
              );
          boardVersionRef.current = result.board.version;
          lastSavedSnapshotRef.current = serializedSnapshot;
          const updates = {
            thumbnail: result.board.thumbnail,
            updatedAt: result.board.updatedAt,
          };
          if (isPersonalBoard) onPersonalBoardUpdate?.(updates);
          else onRoomUpdate?.(updates);
          return true;
        } catch (error) {
          if (isPersonalBoard || error.status !== 409 || attempt === 2) throw error;

          const latest = await getRoomBoard(token, boardId);
          const remoteObjects = latest.board.objects ?? [];
          const remoteSnapshot = JSON.stringify(remoteObjects);
          pendingSnapshot = mergeBoardObjects(
            baselineSnapshot,
            objectsRef.current,
            remoteObjects,
          );
          baselineSnapshot = remoteObjects;
          expectedVersion = latest.board.version;
          boardVersionRef.current = latest.board.version;
          lastSavedSnapshotRef.current = remoteSnapshot;
          objectsRef.current = pendingSnapshot;
          setObjectsState(pendingSnapshot);
          historyRef.current = { past: [], future: [] };
          setHistory(historyRef.current);
          boardConflictRef.current = false;
          onRoomUpdate?.({
            thumbnail: latest.board.thumbnail,
            updatedAt: latest.board.updatedAt,
          });
          if (JSON.stringify(pendingSnapshot) === remoteSnapshot) {
            setSaveState("saved");
            return true;
          }
        }
      }
    } catch (error) {
      if (error.status === 409) {
        boardConflictRef.current = true;
        setSaveState("conflict");
      } else {
        setSaveState("error");
      }
      setSaveError(describeError(error));
      throw error;
    }
  }, [boardId, isPersonalBoard, onPersonalBoardUpdate, onRoomUpdate, token]);

  useEffect(() => {
    if (
      !boardId ||
      !token ||
      !boardReady ||
      isReadOnly ||
      boardConflictRef.current
    ) return undefined;
    const snapshot = objects;
    const serializedSnapshot = JSON.stringify(snapshot);
    if (serializedSnapshot === lastSavedSnapshotRef.current) return undefined;

    const timer = window.setTimeout(async () => {
      if (saveInProgressRef.current) {
        queuedSaveRef.current = true;
        return;
      }

      saveInProgressRef.current = true;
      const savePromise = persistSnapshot(snapshot);
      savePromiseRef.current = savePromise;
      try {
        await savePromise;
        if (JSON.stringify(objectsRef.current) === serializedSnapshot) {
          setSaveState("saved");
        } else {
          queuedSaveRef.current = true;
        }
      } catch {
        return;
      } finally {
        saveInProgressRef.current = false;
        if (queuedSaveRef.current && !boardConflictRef.current) {
          queuedSaveRef.current = false;
          setSaveCycle((current) => current + 1);
        }
      }
    }, 800);

    return () => window.clearTimeout(timer);
  }, [boardId, boardReady, isReadOnly, objects, persistSnapshot, saveCycle]);

  const flushBoardChanges = useCallback(async () => {
    if (saveInProgressRef.current) {
      try {
        await savePromiseRef.current;
      } catch {
        // A failed autosave is retried below unless it was a version conflict.
      }
    }

    if (boardConflictRef.current) {
      throw new Error("Reload this board before leaving because another edit was saved.");
    }

    const latestSnapshot = objectsRef.current;
    if (JSON.stringify(latestSnapshot) !== lastSavedSnapshotRef.current) {
      saveInProgressRef.current = true;
      const savePromise = persistSnapshot(latestSnapshot);
      savePromiseRef.current = savePromise;
      try {
        await savePromise;
      } finally {
        saveInProgressRef.current = false;
      }
    }
  }, [persistSnapshot]);

  const handleBack = useCallback(async () => {
    if (!onBack || leavingRef.current) return;
    if (!boardId || !token) {
      onBack();
      return;
    }

    leavingRef.current = true;
    setIsLeaving(true);
    try {
      await flushBoardChanges();
      onBack();
    } catch (error) {
      setSaveError(describeError(error));
      leavingRef.current = false;
      setIsLeaving(false);
    }
  }, [boardId, flushBoardChanges, onBack, token]);

  const handleEndRoom = useCallback(async () => {
    if (!onEndRoom || leavingRef.current) return;
    leavingRef.current = true;
    setIsLeaving(true);
    try {
      await flushBoardChanges();
      await onEndRoom();
    } catch (error) {
      setSaveError(describeError(error));
      throw error;
    } finally {
      leavingRef.current = false;
      setIsLeaving(false);
    }
  }, [flushBoardChanges, onEndRoom]);

  const handleLeaveRoom = useCallback(async () => {
    if (!onLeaveRoom || leavingRef.current) return;
    leavingRef.current = true;
    setIsLeaving(true);
    try {
      await flushBoardChanges();
      await onLeaveRoom();
      onBack?.();
    } catch (error) {
      setSaveError(describeError(error));
      throw error;
    } finally {
      leavingRef.current = false;
      setIsLeaving(false);
    }
  }, [flushBoardChanges, onBack, onLeaveRoom]);

  const confirmLeaveRoom = async () => {
    setLeaveDialogError("");
    try {
      await handleLeaveRoom();
    } catch (error) {
      setLeaveDialogError(describeError(error));
    }
  };

  const setObjects = useCallback((update) => {
    const previous = objectsRef.current;
    const next = typeof update === "function" ? update(previous) : update;
    if (next === previous || (
      next.length === previous.length &&
      next.every((object, index) => object === previous[index])
    )) return;

    objectsRef.current = next;
    const nextHistory = {
      past: [...historyRef.current.past, previous].slice(-50),
      future: [],
    };
    historyRef.current = nextHistory;
    setObjectsState(next);
    setHistory(nextHistory);
  }, []);

  const undo = useCallback(() => {
    const { past, future } = historyRef.current;
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    const nextHistory = {
      past: past.slice(0, -1),
      future: [objectsRef.current, ...future].slice(0, 50),
    };
    objectsRef.current = previous;
    historyRef.current = nextHistory;
    setObjectsState(previous);
    setHistory(nextHistory);
    setSelectedIds([]);
  }, []);

  const redo = useCallback(() => {
    const { past, future } = historyRef.current;
    if (future.length === 0) return;
    const next = future[0];
    const nextHistory = {
      past: [...past, objectsRef.current].slice(-50),
      future: future.slice(1),
    };
    objectsRef.current = next;
    historyRef.current = nextHistory;
    setObjectsState(next);
    setHistory(nextHistory);
    setSelectedIds([]);
  }, []);

  const pasteObjects = useCallback((sourceObjects = clipboardRef.current) => {
    if (sourceObjects.length === 0) return;
    const copies = cloneObjects(sourceObjects);
    setObjects((current) => [...current, ...copies]);
    setSelectedIds(copies.map((object) => object.id));
  }, [setObjects]);

  const centerCanvas = useCallback(() => {
    setView((current) => ({ ...current, x: 0, y: 0 }));
  }, []);

  const fitToScreen = useCallback(() => {
    setView({ x: 0, y: 0, scale: 1 });
  }, []);

  const zoomBy = useCallback((factor) => {
    setView((current) => ({
      ...current,
      scale: Math.min(4, Math.max(0.1, current.scale * factor)),
    }));
  }, []);

  const updateObject = useCallback((id, patch) => {
    setObjects((current) =>
      current.map((object) => (
        object.id === id ? { ...object, ...patch } : object
      )),
    );
  }, []);

  const updateSelected = useCallback((patch) => {
    setObjects((current) =>
      current.map((object) => (
        selectedIds.includes(object.id) ? { ...object, ...patch } : object
      )),
    );
  }, [selectedIds]);

  const duplicateSelected = useCallback(() => {
    const copies = cloneObjects(
      objectsRef.current.filter((object) => selectedIds.includes(object.id)),
    );
    setObjects((current) => [...current, ...copies]);
    setSelectedIds(copies.map((object) => object.id));
  }, [selectedIds, setObjects]);

  const deleteSelected = useCallback(() => {
    setObjects((current) => current.filter((object) => !selectedIds.includes(object.id)));
    setSelectedIds([]);
  }, [selectedIds]);

  const moveSelectedInStack = useCallback((direction) => {
    setObjects((current) => {
      const selected = new Set(selectedIds);
      if (direction === "forward") {
        const next = [...current];
        for (let index = next.length - 2; index >= 0; index -= 1) {
          if (selected.has(next[index].id) && !selected.has(next[index + 1].id)) {
            [next[index], next[index + 1]] = [next[index + 1], next[index]];
          }
        }
        return next;
      }

      const next = [...current];
      for (let index = 1; index < next.length; index += 1) {
        if (selected.has(next[index].id) && !selected.has(next[index - 1].id)) {
          [next[index], next[index - 1]] = [next[index - 1], next[index]];
        }
      }
      return next;
    });
  }, [selectedIds]);

  const toggleLockSelected = useCallback(() => {
    const shouldLock = objects
      .filter((object) => selectedIds.includes(object.id))
      .some((object) => !object.locked);
    updateSelected({ locked: shouldLock });
  }, [objects, selectedIds, updateSelected]);

  const addImage = useCallback((src, width, height, source) => {
    if (
      width <= 0 ||
      height <= 0 ||
      width > 8000 ||
      height > 8000 ||
      width * height > 40_000_000
    ) {
      setImageError("Image dimensions must be at most 8,000 px per side and 40 megapixels.");
      return;
    }
    const maxWidth = 260;
    const maxHeight = 200;
    const ratio = Math.min(1, maxWidth / width, maxHeight / height);
    const object = {
      id: crypto.randomUUID(),
      type: "image",
      src,
      source,
      x: (window.innerWidth / 2 - view.x) / view.scale - width * ratio / 2,
      y: ((window.innerHeight - 64) / 2 - view.y) / view.scale - height * ratio / 2,
      width: width * ratio,
      height: height * ratio,
      aspectRatio: width / height,
      opacity: 1,
      rotation: 0,
      locked: false,
    };
    setObjects((current) => [...current, object]);
    setSelectedIds([object.id]);
    setTool("select");
    setImageError("");
  }, [setObjects, view]);

  const handleImageFile = useCallback((file) => {
    setImageError("");
    if (!file) return;
    const supportedTypes = ["image/png", "image/jpeg", "image/webp", "image/gif"];
    if (!supportedTypes.includes(file.type)) {
      setImageError("Choose a PNG, JPEG, WebP, or GIF image.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setImageError("Image files must be 10 MiB or smaller.");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setImageError("Could not read the selected image.");
    reader.onload = () => {
      const image = new window.Image();
      image.onerror = () => setImageError("The selected file is not a readable image.");
      image.onload = () => addImage(String(reader.result), image.naturalWidth, image.naturalHeight, "file");
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }, [addImage]);

  const handleImageUrl = useCallback((value) => {
    setImageError("");
    let url;
    try {
      url = new URL(value);
    } catch {
      setImageError("Enter a valid image URL.");
      return;
    }
    if (url.protocol !== "https:" || url.username || url.password) {
      setImageError("Use an HTTPS image URL without embedded credentials.");
      return;
    }
    const image = new window.Image();
    image.onerror = () => setImageError("Could not load that image. Check the URL and host access.");
    image.onload = () => addImage(url.href, image.naturalWidth, image.naturalHeight, "url");
    image.src = url.href;
  }, [addImage]);

  const handleShortcuts = useCallback((event) => {
    if (isReadOnly) return;
    const target = event.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target?.isContentEditable
    ) return;

    const key = event.key.toLowerCase();
    const modifier = event.metaKey || event.ctrlKey;
    if (modifier && key === "z") {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if (modifier && key === "y") {
      event.preventDefault();
      redo();
      return;
    }
    if (modifier && key === "c") {
      clipboardRef.current = objectsRef.current.filter((object) => selectedIds.includes(object.id));
      return;
    }
    if (modifier && key === "x") {
      clipboardRef.current = objectsRef.current.filter((object) => selectedIds.includes(object.id));
      if (clipboardRef.current.length > 0) deleteSelected();
      event.preventDefault();
      return;
    }
    if (modifier && key === "v") {
      event.preventDefault();
      pasteObjects();
      return;
    }
    if (modifier && key === "d") {
      event.preventDefault();
      duplicateSelected();
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && selectedIds.length > 0) {
      event.preventDefault();
      deleteSelected();
      return;
    }
    if (!modifier && key === "r") {
      setShapeType("rectangle");
      setSelectedIds([]);
      setTool("shapes");
      return;
    }
    if (!modifier && key === "o") {
      setShapeType("ellipse");
      setSelectedIds([]);
      setTool("shapes");
      return;
    }
    if (!modifier && key === "e") {
      setSelectedIds([]);
      setTool("eraser");
      return;
    }
    const toolByKey = {
      v: "select", h: "hand", p: "pen",
      t: "text", n: "sticky",
    };
    if (!modifier && toolByKey[key]) {
      if (key === "n") setSelectedIds([]);
      setTool(toolByKey[key]);
    }
  }, [deleteSelected, duplicateSelected, isReadOnly, pasteObjects, redo, selectedIds, undo]);

  const changeTool = useCallback((nextTool) => {
    setTool(nextTool);
    if (["image", "connector", "shapes", "eraser", "laser", "sticky"].includes(nextTool)) {
      setSelectedIds([]);
    }
    if (nextTool !== "image") setImageError("");
  }, []);

  const updateConnectorOptions = useCallback((updates) => {
    setConnectorOptions((current) => ({ ...current, ...updates }));
  }, []);

  const handleSaveStickyNote = useCallback(async (note) => {
    setStickyNoteSaveMessage({ noteId: note.id, message: "" });
    setIsSavingStickyNote(true);
    try {
      const method = await saveStickyNote(note.text);
      if (method === "copied") {
        setStickyNoteSaveMessage({
          noteId: note.id,
          message: "Copied. Paste the note into your notes app.",
        });
      } else if (method === "downloaded") {
        setStickyNoteSaveMessage({ noteId: note.id, message: "Downloaded as a text file." });
      } else {
        setStickyNoteSaveMessage({ noteId: note.id, message: "Shared successfully." });
      }
    } catch (error) {
      if (error?.name !== "AbortError") {
        console.error("Could not save sticky note.", error);
        setStickyNoteSaveMessage(
          {
            noteId: note.id,
            message: error instanceof Error
              ? `Could not save note: ${error.message}`
              : "Could not save note.",
          },
        );
      }
    } finally {
      setIsSavingStickyNote(false);
    }
  }, []);

  const handleExport = useCallback(async (format) => {
    setIsExporting(true);
    setExportError("");
    try {
      await exportBoard(objectsRef.current, objectNodeRefs.current, format);
      return true;
    } catch (error) {
      console.error("Could not export the whiteboard.", error);
      setExportError("Export failed. Try again or check that board images can be accessed.");
      return false;
    } finally {
      setIsExporting(false);
    }
  }, []);

  useEffect(() => {
    window.addEventListener("keydown", handleShortcuts);
    return () => window.removeEventListener("keydown", handleShortcuts);
  }, [handleShortcuts]);

  return (
    <div className={`workspace-shell ${isReadOnly ? "workspace-shell--readonly" : ""}`}>
      <TopNavigation
        boardName={boardName}
        canRename={room?.role === "host" && !isReadOnly}
        onRename={onRename}
        onBack={handleBack}
        onEndRoom={handleEndRoom}
        onLeaveRoom={() => {
          setLeaveDialogError("");
          setLeaveDialogOpen(true);
        }}
        canLeaveRoom={
          room?.membershipStatus !== "left" &&
          room?.status === "active"
        }
        leaveRoomLabel={room?.role === "host" ? "Leave meeting" : "Leave room"}
        roomCode={room?.roomCode}
        isHost={room?.role === "host"}
        showShare={Boolean(room)}
        roomIsActive={room?.status === "active"}
        readOnly={isReadOnly}
        readOnlyMessage={
          isArchivedMeeting || room?.status === "ended"
            ? "Read-only meeting archive: export board or share notes"
            : undefined
        }
        saveState={saveState}
        saveError={saveError}
        onRetrySave={() => setSaveCycle((current) => current + 1)}
        onReloadBoard={loadBoard}
        canUndo={history.past.length > 0 && !isReadOnly}
        canRedo={history.future.length > 0 && !isReadOnly}
        onUndo={undo}
        onRedo={redo}
        onExport={handleExport}
        isExporting={isExporting}
        exportError={exportError}
      />
      {room?.status === "active" && room.membershipStatus !== "left" && (
        <div className="room-floating-widgets">
          <RoomChatPanel
            roomId={roomId}
            roomName={room.roomName}
            members={roomMembers}
            currentUserId={currentUserId}
            open={chatOpen}
            recipient={chatRecipient}
            hasUnread={roomChatUnread}
            onToggle={() => {
              if (chatOpen) {
                setChatOpen(false);
                setChatRecipient(null);
              } else {
                setChatRecipient(null);
                setActiveRoomPopover(null);
                setChatOpen(true);
              }
            }}
            onClose={() => {
              setChatOpen(false);
              setChatRecipient(null);
            }}
            onBackToRoom={() => setChatRecipient(null)}
          />
          {room.role === "host" && (
            <RoomRequestsDialog
              roomName={room.roomName}
              requests={roomRequests}
              open={activeRoomPopover === "requests"}
              error={roomRequestsError}
              loading={roomRequestsLoading}
              processingRequest={processingRequest}
              onToggle={() => {
                setChatOpen(false);
                setChatRecipient(null);
                setActiveRoomPopover((current) => (
                  current === "requests" ? null : "requests"
                ));
              }}
              onAllow={(request) => void handleRoomRequestAction(request, "allow")}
              onReject={(request) => void handleRoomRequestAction(request, "reject")}
            />
          )}
          <RoomParticipantsPopover
            roomName={room.roomName}
            members={roomMembers.map((member) => ({
              ...member,
              isMicrophoneEnabled: voiceMicrophones[member.userId] ?? null,
              isSpeaking: speakingUserIds.includes(member.userId),
            }))}
            currentUserId={currentUserId}
            unreadPrivateChatIds={privateChatUnreadIds}
            isHost={room.role === "host"}
            open={activeRoomPopover === "participants"}
            loading={roomMembersLoading}
            error={roomMembersError}
            voiceState={voiceState}
            voiceError={voiceError}
            actionBusy={roomMemberAction}
            onToggle={() => {
              setChatOpen(false);
              setChatRecipient(null);
              setActiveRoomPopover((current) => (
                current === "participants" ? null : "participants"
              ));
            }}
            onToggleDrawing={(member) => void handleRoomMemberAction(member, "drawing")}
            onToggleMicrophoneLock={(member) => void handleRoomMemberAction(member, "microphone")}
            onTogglePresenter={(member) => void handleRoomMemberAction(member, "presenter")}
            onToggleOwnMicrophone={() => void handleOwnMicrophoneToggle()}
            onChat={(member) => {
              setChatRecipient(member);
              setChatOpen(true);
              setActiveRoomPopover(null);
            }}
          />
        </div>
      )}
      <div className="voice-audio-container" ref={voiceAudioContainerRef} aria-hidden="true" />
      {(room || personalBoard) && (!boardReady || boardLoadError || isLeaving) && (
        <div className="board-loading-overlay" role="status">
          {isLeaving ? (
            <p>Saving board changes…</p>
          ) : boardLoadError ? (
            <>
              <p>Could not load this board: {boardLoadError}</p>
              <button type="button" onClick={loadBoard}>Try again</button>
              <button type="button" onClick={handleBack}>Back to boards</button>
            </>
          ) : (
            <p>Loading saved board…</p>
          )}
        </div>
      )}
      <LeftToolPanel activeTool={isReadOnly ? "select" : tool} onToolChange={changeTool} />
      <main className="canvas-region" aria-label="Infinite whiteboard canvas">
        <InfiniteCanvas
          tool={isReadOnly ? "select" : tool}
          onToolChange={changeTool}
          shapeType={shapeType}
          connectorRoute={connectorOptions.route}
          connectorArrowStyle={connectorOptions.arrowStyle}
          eraserSize={eraserSize}
          laserDuration={laserDuration}
          view={view}
          onViewChange={setView}
          gridVisible={gridVisible}
          objects={objects}
          setObjects={setObjects}
          selectedIds={selectedIds}
          setSelectedIds={setSelectedIds}
          updateObject={updateObject}
          deleteSelected={deleteSelected}
          drawingColor={drawingColor}
          drawingSize={drawingSize}
          drawingOpacity={drawingOpacity}
          smartDrawing={smartDrawing}
          remoteLaserStrokes={remoteLaserStrokes}
          onLaserUpdate={sendRoomLaserUpdate}
          onLaserEnd={finishRoomLaser}
          readOnly={isReadOnly}
          presenterCursor={presenterCursor}
          onPresenterCursorUpdate={sendPresenterCursorUpdate}
          onPresenterCursorEnd={finishPresenterCursor}
          onImageError={setImageError}
          objectNodeRefs={objectNodeRefs}
        />
      </main>
      {!isReadOnly && tool === "image" && (
        <ImageToolbar
          onUpload={handleImageFile}
          onAddUrl={handleImageUrl}
          error={imageError}
          onClearError={() => setImageError("")}
        />
      )}
      {!isReadOnly && (tool === "pen" || tool === "highlighter") && (
        <DrawingToolbar
          tool={tool}
          color={drawingColor}
          onColorChange={setDrawingColor}
          size={tool === "highlighter" ? Math.max(drawingSize, 16) : drawingSize}
          onSizeChange={setDrawingSize}
          opacity={tool === "highlighter" ? Math.min(drawingOpacity, 0.35) : drawingOpacity}
          onOpacityChange={setDrawingOpacity}
          smartDrawing={smartDrawing}
          onSmartDrawingChange={setSmartDrawing}
          onClear={() => setObjects((current) => current.filter((object) =>
            !["stroke", "highlighter", "arrow"].includes(object.type),
          ))}
        />
      )}
      {!isReadOnly && tool === "eraser" && (
        <EraserToolbar size={eraserSize} onSizeChange={setEraserSize} />
      )}
      {!isReadOnly && tool === "laser" && (
        <LaserPointerToolbar
          duration={laserDuration}
          onDurationChange={setLaserDuration}
        />
      )}
      {!isReadOnly && tool === "connector" && (
        <ConnectorToolbar
          route={connectorOptions.route}
          arrowStyle={connectorOptions.arrowStyle}
          onOptionsChange={updateConnectorOptions}
        />
      )}
      {!isReadOnly && tool === "shapes" && (
        <ShapeToolToolbar
          shapeType={shapeType}
          onShapeTypeChange={setShapeType}
        />
      )}
      {selectedIds.length > 0 && (
        (() => {
          const selectedObjects = objects.filter((object) => selectedIds.includes(object.id));
          const stickyObject = selectedObjects.find((object) => object.type === "sticky");
          if (stickyObject) {
            if (selectedObjects.length !== 1) return null;
            return (
              <StickyNoteToolbar
                object={stickyObject}
                onChange={updateSelected}
                onDelete={deleteSelected}
                onSave={() => void handleSaveStickyNote(stickyObject)}
                saveMessage={stickyNoteSaveMessage.noteId === stickyObject.id
                  ? stickyNoteSaveMessage.message
                  : ""}
                isSaving={isSavingStickyNote}
                readOnly={isReadOnly}
              />
            );
          }
          if (isReadOnly) return null;
          const imageObject = selectedObjects.find((object) => object.type === "image");
          if (imageObject) {
            return (
              <ImagePropertiesToolbar
                onDuplicate={duplicateSelected}
                onDelete={deleteSelected}
                onBringForward={() => moveSelectedInStack("forward")}
                onSendBackward={() => moveSelectedInStack("backward")}
              />
            );
          }
          const connectorObject = selectedObjects.find((object) => object.type === "connector");
          if (connectorObject) {
            return (
              <ConnectorToolbar
                object={connectorObject}
                onChange={updateSelected}
                onDelete={deleteSelected}
              />
            );
          }
          const textObject = selectedObjects.find((object) => object.type === "text");
          if (textObject) {
            return (
              <TextToolbar
                object={textObject}
                onChange={updateSelected}
                onDelete={deleteSelected}
              />
            );
          }
          return (
            <ShapePropertiesToolbar
              objects={selectedObjects}
              onChange={updateSelected}
              onDuplicate={duplicateSelected}
              onDelete={deleteSelected}
              onToggleLock={toggleLockSelected}
            />
          );
        })()
      )}
      <BottomCanvasControls
        scale={view.scale}
        gridVisible={gridVisible}
        onGridVisibleChange={setGridVisible}
        onZoomIn={() => zoomBy(1.2)}
        onZoomOut={() => zoomBy(1 / 1.2)}
        onFit={fitToScreen}
        onCenter={centerCanvas}
      />
      {leaveDialogOpen && (
        <div className="delete-board-overlay">
          <section
            className="delete-board-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="leave-room-title"
            aria-describedby="leave-room-description"
          >
            <p className="eyebrow">Leave meeting</p>
            <h2 id="leave-room-title">You are leaving this room</h2>
            <p id="leave-room-description">
              Leaving saves a read-only copy of this board to your dashboard. You can export it or delete it, but you will no longer be able to edit the meeting board.
              {room?.role === "host" && " If other participants remain, host controls will pass to one of them and the meeting will stay active."}
            </p>
            {leaveDialogError && (
              <p className="form-message form-message--error" role="alert">{leaveDialogError}</p>
            )}
            <div className="delete-board-dialog__actions">
              <button
                className="quiet-button"
                type="button"
                disabled={isLeaving}
                onClick={() => setLeaveDialogOpen(false)}
              >
                Stay in room
              </button>
              <button
                className="delete-board-confirm"
                type="button"
                disabled={isLeaving}
                onClick={() => void confirmLeaveRoom()}
              >
                {isLeaving ? "Leaving…" : "Leave room"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}