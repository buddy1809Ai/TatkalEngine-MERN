const jwt = require("jsonwebtoken");

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || !secret.trim()) {
    const err = new Error("Server authentication configuration missing: JWT_SECRET is not set.");
    err.statusCode = 500;
    err.code = "JWT_CONFIG_ERROR";
    throw err;
  }
  return secret.trim();
}

function getJwtExpiry() {
  return (process.env.JWT_EXPIRES_IN || "7d").trim();
}

function signAuthToken(userId) {
  return jwt.sign({}, getJwtSecret(), {
    subject: String(userId),
    expiresIn: getJwtExpiry()
  });
}

function verifyAuthToken(token) {
  return jwt.verify(token, getJwtSecret());
}

module.exports = {
  signAuthToken,
  verifyAuthToken,
  getJwtExpiry
};
