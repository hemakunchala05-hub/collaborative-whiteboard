import { Router } from "express";
import {
  createBoard,
  deleteBoard,
  getBoard,
  listMyBoards,
  saveBoard,
} from "../controllers/personalBoardController.js";
import verifyToken from "../middleware/authMiddleware.js";
import { validateCreatePersonalBoard } from "../middleware/personalBoardValidationMiddleware.js";
import { validateBoardSave } from "../middleware/roomValidationMiddleware.js";

const personalBoardRouter = Router();

personalBoardRouter.post("/", verifyToken, validateCreatePersonalBoard, createBoard);
personalBoardRouter.get("/mine", verifyToken, listMyBoards);
personalBoardRouter.get("/:boardId", verifyToken, getBoard);
personalBoardRouter.delete("/:boardId", verifyToken, deleteBoard);
personalBoardRouter.put("/:boardId", verifyToken, validateBoardSave, saveBoard);

export default personalBoardRouter;
