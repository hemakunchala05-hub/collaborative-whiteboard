import jwt from "jsonwebtoken";
import User from "../models/User.js";
import bcrypt from "bcryptjs";
import ApiError from "../utils/ApiError.js";

const SALT_ROUNDS = 10;
const SESSION_DURATION_MS = 3 * 60 * 60 * 1000;

export async function hashPassword(password) {
  return bcrypt.hash(password, SALT_ROUNDS);
}

export function createAuthToken(user, tokenVersion = user.tokenVersion ?? 0) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new ApiError(
      500,
      "AUTH_NOT_CONFIGURED",
      "Authentication is not configured",
    );
  }

  return jwt.sign(
    {
      sub: user._id.toString(),
      email: user.email,
      userType: user.userType,
      tokenVersion,
    },
    secret,
    { expiresIn: "3h", algorithm: "HS256" },
  );
}

export async function registerUser(displayName, email, password) {
  const hashedPassword = await hashPassword(password);

  const savedUser = await User.create({
    displayName,
    email: email.trim().toLowerCase(),
    hashed_password: hashedPassword,
    userType: "Registered",
  });

  return {
    user: {
      id: savedUser._id.toString(),
      displayName: savedUser.displayName,
      email: savedUser.email,
      userType: savedUser.userType,
    },
  };
}

export async function loginUser({ email, password }) {
  const user = await User.findOne({
    email: email.trim().toLowerCase(),
  }).select("+hashed_password");
  if (!user) {
    throw new ApiError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }

  if (
    typeof user.hashed_password !== "string" ||
    user.hashed_password.length === 0
  ) {
    throw new ApiError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }

  const isPasswordValid = await bcrypt.compare(password, user.hashed_password);
  if (!isPasswordValid) {
    throw new ApiError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }

  if (!user.isActive) {
    throw new ApiError(403, "ACCOUNT_INACTIVE", "This account is inactive");
  }

  const now = new Date();
  const tokenVersion = user.tokenVersion ?? 0;
  const token = createAuthToken(user, tokenVersion + 1);
  const activeUser = await User.findOneAndUpdate(
    {
      _id: user._id,
      isActive: true,
      tokenVersion,
      $or: [
        { activeSessionExpiresAt: { $exists: false } },
        { activeSessionExpiresAt: null },
        { activeSessionExpiresAt: { $lte: now } },
      ],
    },
    {
      $set: { activeSessionExpiresAt: new Date(now.getTime() + SESSION_DURATION_MS) },
      $inc: { tokenVersion: 1 },
    },
    { new: true },
  );
  if (!activeUser) {
    throw new ApiError(
      409,
      "SESSION_ALREADY_ACTIVE",
      "This account already has an active sign-in",
    );
  }

  return {
    token,
    user: {
      id: user._id.toString(),
      displayName: user.displayName,
      email: user.email,
      userType: user.userType,
    },
  };
}

export async function logoutUser(userId) {
  const user = await User.findByIdAndUpdate(userId, {
    $inc: { tokenVersion: 1 },
    $unset: { activeSessionExpiresAt: "" },
  });
  if (!user) {
    throw new ApiError(401, "INVALID_TOKEN", "Invalid or expired token");
  }
}
