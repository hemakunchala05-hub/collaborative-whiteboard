import { z } from "zod";

const joinRoomSchema = z
  .object({
    roomCode: z
      .string()
      .trim()
      .min(1)
      .max(32)
      .transform((code) => code.toUpperCase()),
  })
  .strict();

const createRoomSchema = z
  .object({
    roomName: z.string().trim().min(1).max(80).optional(),
  })
  .strict();
const renameRoomSchema = z.object({ roomName: z.string().trim().min(1).max(80) }).strict();
const coordinateSchema = z.number().finite().min(-10_000_000).max(10_000_000);
const dimensionSchema = z.number().finite().positive().max(1_000_000);
const connectorAnchorSchema = z.object({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1),
}).strict();
const imageSourceSchema = z
  .string()
  .max(14 * 1024 * 1024)
  .refine((source) => {
    if (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(source)) {
      return true;
    }
    try {
      const url = new URL(source);
      return url.protocol === "https:" && !url.username && !url.password;
    } catch {
      return false;
    }
  });
const boardObjectSchema = z
  .object({
    id: z.string().min(1).max(128),
    type: z.enum([
      "rectangle",
      "roundedRect",
      "ellipse",
      "triangle",
      "diamond",
      "connector",
      "text",
      "sticky",
      "stroke",
      "highlighter",
      "arrow",
      "image",
    ]),
    x: coordinateSchema.optional(),
    y: coordinateSchema.optional(),
    width: dimensionSchema.optional(),
    height: dimensionSchema.optional(),
    rotation: z.number().finite().min(-36_000).max(36_000).optional(),
    strokeWidth: z.number().finite().min(0).max(1_000).optional(),
    opacity: z.number().finite().min(0).max(1).optional(),
    backgroundOpacity: z.number().finite().min(0).max(1).optional(),
    fontSize: z.number().finite().positive().max(1_000).optional(),
    lineHeight: z.number().finite().positive().max(10).optional(),
    cornerRadius: z.number().finite().min(0).max(10_000).optional(),
    aspectRatio: z.number().finite().positive().max(10_000).optional(),
    tension: z.number().finite().min(0).max(1).optional(),
    points: z.array(coordinateSchema).max(100_000).optional(),
    dash: z.array(z.number().finite().min(0).max(10_000)).max(32).optional(),
    src: imageSourceSchema.optional(),
    text: z.string().max(100_000).optional(),
    boxShape: z.enum(["rectangle", "roundedRect", "ellipse", "triangle", "diamond"]).optional(),
    fill: z.string().max(512).optional(),
    stroke: z.string().max(512).optional(),
    background: z.string().max(512).optional(),
    textColor: z.string().max(512).optional(),
    fontFamily: z.string().max(256).optional(),
    source: z.enum(["file", "url"]).optional(),
    sourceShapeId: z.string().max(128).optional(),
    targetShapeId: z.string().max(128).optional(),
    sourceAnchor: connectorAnchorSchema.optional(),
    targetAnchor: connectorAnchorSchema.optional(),
    sourceSide: z.enum(["top", "right", "bottom", "left"]).optional(),
    targetSide: z.enum(["top", "right", "bottom", "left"]).optional(),
    route: z.enum(["straight", "elbow", "curved"]).optional(),
    arrowStyle: z.enum(["none", "end", "both"]).optional(),
    locked: z.boolean().optional(),
    bold: z.boolean().optional(),
    italic: z.boolean().optional(),
    underline: z.boolean().optional(),
  })
  .passthrough()
  .superRefine((object, context) => {
    const requireFields = (fields) => {
      for (const field of fields) {
        if (object[field] === undefined) {
          context.addIssue({
            code: "custom",
            path: [field],
            message: `${field} is required for ${object.type} objects`,
          });
        }
      }
    };

    if (["rectangle", "roundedRect", "ellipse", "triangle", "diamond"].includes(object.type)) {
      requireFields(["x", "y", "width", "height"]);
    } else if (object.type === "text" || object.type === "sticky") {
      requireFields(["x", "y", "width", "height", "text"]);
    } else if (object.type === "image") {
      requireFields(["x", "y", "width", "height", "src"]);
    } else if (object.type === "connector") {
      requireFields(["sourceShapeId", "targetShapeId"]);
    } else {
      requireFields(["points"]);
      if (object.points && (object.points.length < 4 || object.points.length % 2 !== 0)) {
        context.addIssue({
          code: "custom",
          path: ["points"],
          message: "Stroke paths require at least two coordinate pairs",
        });
      }
    }
  });
const boardSaveSchema = z
  .object({
    objects: z.array(boardObjectSchema).max(2000),
    thumbnail: z
      .string()
      .max(400_000)
      .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/),
    expectedVersion: z.number().int().min(0),
  })
  .strict();
const drawPermissionSchema = z.object({ canDraw: z.boolean() }).strict();
const microphoneLockSchema = z.object({ locked: z.boolean() }).strict();
const presenterSchema = z
  .object({
    userId: z.string().regex(/^[a-f\d]{24}$/i),
  })
  .strict();

function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);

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
  };
}

export const validateJoinRoom = validateBody(joinRoomSchema);
export const validateDrawPermission = validateBody(drawPermissionSchema);
export const validateMicrophoneLock = validateBody(microphoneLockSchema);
export const validateCreateRoom = validateBody(createRoomSchema);
export const validateRenameRoom = validateBody(renameRoomSchema);
export const validateBoardSave = validateBody(boardSaveSchema);
export const validatePresenter = validateBody(presenterSchema);
