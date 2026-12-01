import { z } from "zod";

const createPersonalBoardSchema = z
  .object({
    boardName: z.string().trim().min(1).max(80),
  })
  .strict();

export function validateCreatePersonalBoard(req, res, next) {
  const result = createPersonalBoardSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({
      error: "Validation failed",
      details: result.error.issues.map(({ path, message, code }) => ({
        field: path.join("."),
        message,
        code,
      })),
    });
  }

  req.body = result.data;
  return next();
}
