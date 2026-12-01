import {
  createPersonalBoard,
  deletePersonalBoard,
  getPersonalBoard,
  listPersonalBoards,
  savePersonalBoard,
} from "../services/personalBoardService.js";

export async function createBoard(req, res, next) {
  try {
    const board = await createPersonalBoard(req.userId, req.body.boardName);
    return res.status(201).json({ board });
  } catch (error) {
    return next(error);
  }
}

export async function listMyBoards(req, res, next) {
  try {
    const boards = await listPersonalBoards(req.userId);
    return res.status(200).json({ boards });
  } catch (error) {
    return next(error);
  }
}

export async function getBoard(req, res, next) {
  try {
    const result = await getPersonalBoard(req.params.boardId, req.userId);
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}

export async function deleteBoard(req, res, next) {
  try {
    const result = await deletePersonalBoard(req.params.boardId, req.userId);
    return res.status(200).json({ board: result });
  } catch (error) {
    return next(error);
  }
}

export async function saveBoard(req, res, next) {
  try {
    const result = await savePersonalBoard(
      req.params.boardId,
      req.userId,
      req.body.objects,
      req.body.thumbnail,
      req.body.expectedVersion,
    );
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}
