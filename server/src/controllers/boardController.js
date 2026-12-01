import {
  deleteEndedRoomForUser,
  getRoomBoard,
  listRoomsForUser,
  saveRoomBoard,
} from "../services/boardService.js";

export async function listMyRooms(req, res, next) {
  try {
    const rooms = await listRoomsForUser(req.userId);
    return res.status(200).json({ rooms });
  } catch (error) {
    return next(error);
  }
}

export async function getBoard(req, res, next) {
  try {
    const result = await getRoomBoard(req.params.roomId, req.userId);
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}

export async function saveBoard(req, res, next) {
  try {
    const result = await saveRoomBoard(
      req.params.roomId,
      req.userId,
      req.body.objects,
      req.body.thumbnail,
      req.body.expectedVersion,
    );
    const io = req.app.get("io");
    io?.to(result.roomId).emit("room:board:updated", {
      roomId: result.roomId,
      board: result.board,
    });
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}

export async function deleteRoomBoard(req, res, next) {
  try {
    const result = await deleteEndedRoomForUser(req.params.roomId, req.userId);
    return res.status(200).json({ room: result });
  } catch (error) {
    return next(error);
  }
}