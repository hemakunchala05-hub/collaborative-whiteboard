import { Router } from "express";
import {
  approveRoomRequest,
  createRoom,
  endRoom,
  leaveRoom,
  joinRoom,
  listRoomMembers,
  listPendingRequests,
  rejectRoomRequest,
  updateDrawPermission,
  updatePresenter,
  renameRoom,
} from "../controllers/roomController.js";
import {
  deleteRoomBoard,
  getBoard,
  listMyRooms,
  saveBoard,
} from "../controllers/boardController.js";
import {
  createVoiceToken,
  updateMemberMicrophoneLock,
} from "../controllers/voiceController.js";
import verifyToken from "../middleware/authMiddleware.js";
import {
  validateDrawPermission,
  validateJoinRoom,
  validateMicrophoneLock,
  validatePresenter,
  validateCreateRoom,
  validateRenameRoom,
  validateBoardSave,
} from "../middleware/roomValidationMiddleware.js";

const roomRouter = Router();

roomRouter.post("/", verifyToken, validateCreateRoom, createRoom);
roomRouter.get("/mine", verifyToken, listMyRooms);
roomRouter.post("/join", verifyToken, validateJoinRoom, joinRoom);
roomRouter.get("/:roomId/board", verifyToken, getBoard);
roomRouter.put("/:roomId/board", verifyToken, validateBoardSave, saveBoard);
roomRouter.patch("/:roomId/name", verifyToken, validateRenameRoom, renameRoom);
roomRouter.get("/:roomId/requests", verifyToken, listPendingRequests);
roomRouter.post(
  "/:roomId/requests/:userId/accept",
  verifyToken,
  approveRoomRequest,
);
roomRouter.post(
  "/:roomId/requests/:userId/reject",
  verifyToken,
  rejectRoomRequest,
);
roomRouter.get("/:roomId/members", verifyToken, listRoomMembers);
roomRouter.post("/:roomId/voice-token", verifyToken, createVoiceToken);
roomRouter.put(
  "/:roomId/members/:userId/microphone-lock",
  verifyToken,
  validateMicrophoneLock,
  updateMemberMicrophoneLock,
);
roomRouter.put(
  "/:roomId/members/:userId/draw-permission",
  verifyToken,
  validateDrawPermission,
  updateDrawPermission,
);
roomRouter.put(
  "/:roomId/presenter",
  verifyToken,
  validatePresenter,
  updatePresenter,
);
roomRouter.post("/:roomId/leave", verifyToken, leaveRoom);
roomRouter.delete("/:roomId", verifyToken, deleteRoomBoard);
roomRouter.post("/:roomId/end", verifyToken, endRoom);

export default roomRouter;