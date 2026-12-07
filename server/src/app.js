import express from "express";
import cors from "cors";
import authRoutes from "./routes/authRoutes.js";
import personalBoardRoutes from "./routes/personalBoardRoutes.js";
import roomRoutes from "./routes/roomRoutes.js";
import errorMiddleware from "./middleware/errorMiddleware.js";
import { getAllowedOrigins } from "./config/cors.js";

const app = express();

app.use(cors({ origin: getAllowedOrigins() }));
app.put(
  "/api/rooms/:roomId/board",
  express.json({ limit: "15mb" }),
);
app.put(
  "/api/boards/:boardId",
  express.json({ limit: "15mb" }),
);
app.use(express.json({ limit: "16kb" }));
app.use("/api/auth", authRoutes);
app.use("/api/boards", personalBoardRoutes);
app.use("/api/rooms", roomRoutes);

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use((_req, res) => {
  res.status(404).json({ error: "Route not found", code: "NOT_FOUND" });
});

app.use(errorMiddleware);

export default app;