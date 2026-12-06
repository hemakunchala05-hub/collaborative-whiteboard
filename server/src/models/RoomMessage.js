import mongoose from "mongoose";

const { Schema } = mongoose;

const roomMessageSchema = new Schema(
  {
    roomId: {
      type: Schema.Types.ObjectId,
      ref: "Room",
      required: true,
    },
    senderId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    recipientId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    text: {
      type: String,
      required: true,
      maxlength: 2000,
    },
    readBy: {
      type: [{
        type: Schema.Types.ObjectId,
        ref: "User",
      }],
      default: [],
    },
    createdAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
  },
  {
    collection: "room_messages",
    versionKey: false,
  },
);

roomMessageSchema.index({ roomId: 1, recipientId: 1, createdAt: 1 });
roomMessageSchema.index({ roomId: 1, senderId: 1, recipientId: 1, createdAt: 1 });
roomMessageSchema.index({ roomId: 1, recipientId: 1, readBy: 1 });

const RoomMessage = mongoose.models.RoomMessage
  ?? mongoose.model("RoomMessage", roomMessageSchema);

export default RoomMessage;
