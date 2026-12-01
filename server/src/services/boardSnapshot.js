import ApiError from "../utils/ApiError.js";

const MAX_BOARD_BYTES = 14 * 1024 * 1024;

export function validateBoardSnapshot(objects, thumbnail, expectedVersion) {
  if (!Array.isArray(objects) || !Number.isInteger(expectedVersion) || expectedVersion < 0) {
    throw new ApiError(400, "INVALID_BOARD", "Invalid board snapshot");
  }

  const objectIds = new Set();
  for (const object of objects) {
    if (
      !object ||
      typeof object !== "object" ||
      typeof object.id !== "string" ||
      typeof object.type !== "string" ||
      objectIds.has(object.id)
    ) {
      throw new ApiError(400, "INVALID_BOARD", "Board objects must have unique IDs and types");
    }
    objectIds.add(object.id);
  }

  const snapshotBytes = Buffer.byteLength(JSON.stringify(objects), "utf8");
  const thumbnailBytes = Buffer.byteLength(thumbnail ?? "", "utf8");
  if (snapshotBytes + thumbnailBytes > MAX_BOARD_BYTES) {
    throw new ApiError(413, "BOARD_TOO_LARGE", "Board snapshot exceeds the storage limit");
  }
}
