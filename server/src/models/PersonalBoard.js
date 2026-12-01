import mongoose from "mongoose";

const { Schema } = mongoose;

const personalBoardSchema = new Schema(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    archivedFromRoomId: {
      type: Schema.Types.ObjectId,
      ref: "Room",
      default: null,
    },
    boardName: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 80,
    },
    objects: {
      type: [Schema.Types.Mixed],
      default: [],
    },
    thumbnail: {
      type: String,
      default: null,
    },
    version: {
      type: Number,
      min: 0,
      default: 0,
      required: true,
      validate: {
        validator: Number.isInteger,
        message: "Board version must be an integer.",
      },
    },
  },
  {
    collection: "personalboards",
    timestamps: true,
    versionKey: false,
  },
);

personalBoardSchema.index({ ownerId: 1, updatedAt: -1 });
personalBoardSchema.index(
  { ownerId: 1, archivedFromRoomId: 1 },
  {
    unique: true,
    partialFilterExpression: { archivedFromRoomId: { $type: "objectId" } },
  },
);

const PersonalBoard = mongoose.models.PersonalBoard
  ?? mongoose.model("PersonalBoard", personalBoardSchema);

export default PersonalBoard;
