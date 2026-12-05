const User = require("../models/User");
const { verifyAuthToken } = require("../utils/jwt");
const { createHttpError } = require("./errorHandler");
const asyncHandler = require("../utils/asyncHandler");

function extractBearerToken(headerValue) {
  if (!headerValue || typeof headerValue !== "string") return null;
  if (!headerValue.startsWith("Bearer ")) return null;
  const token = headerValue.slice(7).trim();
  return token || null;
}

const authMiddleware = asyncHandler(async (req, res, next) => {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    throw createHttpError(401, "Authentication required. Please sign in.", "AUTH_REQUIRED");
  }

  let payload;
  try {
    payload = verifyAuthToken(token);
  } catch (err) {
    const expired = err.name === "TokenExpiredError";
    throw createHttpError(
      401,
      expired ? "Session expired. Please sign in again." : "Invalid authentication token.",
      expired ? "TOKEN_EXPIRED" : "INVALID_TOKEN"
    );
  }

  const user = await User.findById(payload.sub).select(
    "_id name email authProvider googleId emailVerified avatarUrl isDemoPersona createdAt"
  );
  if (!user) {
    throw createHttpError(401, "Authenticated user account no longer exists.", "USER_NOT_FOUND");
  }

  req.user = {
    id: String(user._id),
    _id: user._id,
    name: user.name,
    email: user.email,
    authProvider: user.authProvider || "LOCAL",
    googleId: user.googleId || null,
    emailVerified: Boolean(user.emailVerified),
    avatarUrl: user.avatarUrl || "",
    isDemoPersona: Boolean(user.isDemoPersona),
    createdAt: user.createdAt
  };

  next();
});

module.exports = authMiddleware;
module.exports.extractBearerToken = extractBearerToken;
