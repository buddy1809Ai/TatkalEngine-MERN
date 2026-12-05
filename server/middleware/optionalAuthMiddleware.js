const User = require("../models/User");
const { verifyAuthToken } = require("../utils/jwt");
const { extractBearerToken } = require("./authMiddleware");

/**
 * Attaches safe authenticated user if a valid Bearer JWT is supplied,
 * otherwise lets the request proceed cleanly as anonymous.
 */
async function optionalAuthMiddleware(req, res, next) {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    req.user = null;
    return next();
  }

  try {
    const payload = verifyAuthToken(token);
    const user = await User.findById(payload.sub).select("_id name email isDemoPersona createdAt");
    if (user) {
      req.user = {
        id: String(user._id),
        _id: user._id,
        name: user.name,
        email: user.email,
        isDemoPersona: Boolean(user.isDemoPersona),
        createdAt: user.createdAt
      };
    } else {
      req.user = null;
    }
  } catch {
    req.user = null;
  }

  return next();
}

module.exports = optionalAuthMiddleware;
