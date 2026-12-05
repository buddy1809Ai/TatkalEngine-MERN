const bcrypt = require("bcryptjs");
const User = require("../models/User");
const { signAuthToken } = require("../utils/jwt");
const { createHttpError } = require("../middleware/errorHandler");
const { verifyGoogleIdToken } = require("./googleAuthService");

const DEMO_PERSONAS = {
  aman: "aman@tatkalengine.dev",
  priya: "priya@tatkalengine.dev"
};

function sanitizeUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    authProvider: user.authProvider || "LOCAL",
    emailVerified: Boolean(user.emailVerified),
    avatarUrl: user.avatarUrl || "",
    hasGoogleLinked: Boolean(user.googleId),
    isDemoPersona: Boolean(user.isDemoPersona),
    createdAt: user.createdAt
  };
}

function validateEmail(email) {
  const normalized = String(email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw createHttpError(400, "Please provide a valid email address.", "INVALID_EMAIL");
  }
  return normalized;
}

async function registerUser({ name, email, password }) {
  const cleanName = String(name || "").trim();
  if (cleanName.length < 2 || cleanName.length > 80) {
    throw createHttpError(400, "Name must be between 2 and 80 characters.", "INVALID_NAME");
  }

  const normalizedEmail = validateEmail(email);
  const rawPassword = String(password || "");
  if (rawPassword.length < 6) {
    throw createHttpError(400, "Password must be at least 6 characters.", "WEAK_PASSWORD");
  }

  const existing = await User.findOne({ email: normalizedEmail }).select("_id");
  if (existing) {
    throw createHttpError(409, "An account with this email already exists.", "EMAIL_ALREADY_EXISTS");
  }

  const passwordHash = await bcrypt.hash(rawPassword, 10);

  let created;
  try {
    created = await User.create({
      name: cleanName,
      email: normalizedEmail,
      passwordHash,
      authProvider: "LOCAL",
      isDemoPersona: false
    });
  } catch (err) {
    if (err.code === 11000) {
      throw createHttpError(409, "An account with this email already exists.", "EMAIL_ALREADY_EXISTS");
    }
    throw err;
  }

  return {
    token: signAuthToken(created._id),
    user: sanitizeUser(created)
  };
}

async function loginUser({ email, password }) {
  const rawEmail = String(email || "").trim().toLowerCase();
  const rawPassword = String(password || "");

  if (!rawEmail || !rawPassword) {
    throw createHttpError(400, "Email and password are required.", "MISSING_CREDENTIALS");
  }

  const user = await User.findOne({ email: rawEmail });
  if (!user) {
    throw createHttpError(401, "Invalid email or password.", "INVALID_CREDENTIALS");
  }

  if (!user.passwordHash) {
    throw createHttpError(
      401,
      "This account uses Sign in with Google. Please sign in using Google.",
      "GOOGLE_ONLY_ACCOUNT"
    );
  }

  const matches = await bcrypt.compare(rawPassword, user.passwordHash);
  if (!matches) {
    throw createHttpError(401, "Invalid email or password.", "INVALID_CREDENTIALS");
  }

  return {
    token: signAuthToken(user._id),
    user: sanitizeUser(user)
  };
}

async function loginDemoPersona({ persona }) {
  const key = String(persona || "").trim().toLowerCase();
  const targetEmail = DEMO_PERSONAS[key];

  if (!targetEmail) {
    throw createHttpError(
      400,
      "Unsupported demo persona. Supported personas: Aman, Priya.",
      "INVALID_DEMO_PERSONA"
    );
  }

  const user = await User.findOne({ email: targetEmail, isDemoPersona: true });
  if (!user) {
    throw createHttpError(
      404,
      `Seeded demo persona '${persona}' not found. Run npm run seed first.`,
      "DEMO_PERSONA_NOT_SEEDED"
    );
  }

  const demoPassword = process.env.DEMO_USER_PASSWORD || "Demo@1234";
  const passwordValid = await bcrypt.compare(demoPassword, user.passwordHash);
  if (!passwordValid) {
    throw createHttpError(401, "Demo persona credentials verification failed.", "INVALID_CREDENTIALS");
  }

  return {
    token: signAuthToken(user._id),
    user: sanitizeUser(user)
  };
}

/**
 * Authenticates or provisions a user from a verified Google ID token.
 * Matches returning Google accounts strictly by stable Google subject (`googleId`).
 * Rejects silent merges with existing password accounts cleanly (409 ACCOUNT_LINK_REQUIRED).
 */
async function authenticateWithGoogle({ idToken }) {
  const verified = await verifyGoogleIdToken(idToken);

  // 1. Returning Google user located cleanly by immutable Google subject identifier
  let user = await User.findOne({ googleId: verified.googleId });
  if (user) {
    let changed = false;
    if (!user.emailVerified) {
      user.emailVerified = true;
      changed = true;
    }
    if (verified.avatarUrl && user.avatarUrl !== verified.avatarUrl) {
      user.avatarUrl = verified.avatarUrl;
      changed = true;
    }
    if (verified.name && (!user.name || user.name === "Google User")) {
      user.name = verified.name;
      changed = true;
    }
    if (changed) await user.save();

    return {
      isNewUser: false,
      token: signAuthToken(user._id),
      user: sanitizeUser(user)
    };
  }

  // 2. Guard against silent email collision / takeover of an existing local password account
  const existingByEmail = await User.findOne({ email: verified.email }).select("_id googleId authProvider");
  if (existingByEmail) {
    throw createHttpError(
      409,
      "An account with this email already exists using email/password sign-in. Sign in with your password first to link your Google identity.",
      "ACCOUNT_LINK_REQUIRED"
    );
  }

  // 3. Provision brand-new verified Google user safely
  try {
    user = await User.create({
      name: verified.name,
      email: verified.email,
      authProvider: "GOOGLE",
      googleId: verified.googleId,
      emailVerified: true,
      avatarUrl: verified.avatarUrl,
      isDemoPersona: false
    });
  } catch (err) {
    if (err.code === 11000) {
      // Handle narrow concurrent signup race gracefully
      const raceUser = await User.findOne({ googleId: verified.googleId });
      if (raceUser) {
        return {
          isNewUser: false,
          token: signAuthToken(raceUser._id),
          user: sanitizeUser(raceUser)
        };
      }
      throw createHttpError(409, "Account with this Google ID or email already exists.", "DUPLICATE_ACCOUNT");
    }
    throw err;
  }

  return {
    isNewUser: true,
    token: signAuthToken(user._id),
    user: sanitizeUser(user)
  };
}

/**
 * Links a verified Google account onto an ALREADY authenticated account (requires password-login session first).
 */
async function linkGoogleToAuthenticatedUser({ currentUserId, idToken }) {
  const verified = await verifyGoogleIdToken(idToken);
  const currentUser = await User.findById(currentUserId);
  if (!currentUser) {
    throw createHttpError(404, "Authenticated user not found.", "USER_NOT_FOUND");
  }

  if (currentUser.email !== verified.email) {
    throw createHttpError(
      403,
      "Google account email must match your authenticated TatkalEngine account email to link.",
      "LINK_EMAIL_MISMATCH"
    );
  }

  const alreadyUsed = await User.findOne({ googleId: verified.googleId }).select("_id");
  if (alreadyUsed && String(alreadyUsed._id) !== String(currentUser._id)) {
    throw createHttpError(
      409,
      "This Google identity is already linked to another user account.",
      "GOOGLE_ALREADY_LINKED"
    );
  }

  currentUser.googleId = verified.googleId;
  currentUser.emailVerified = true;
  if (verified.avatarUrl) currentUser.avatarUrl = verified.avatarUrl;
  currentUser.authProvider = currentUser.passwordHash ? "LOCAL_AND_GOOGLE" : "GOOGLE";
  await currentUser.save();

  return {
    user: sanitizeUser(currentUser)
  };
}

module.exports = {
  registerUser,
  loginUser,
  loginDemoPersona,
  authenticateWithGoogle,
  linkGoogleToAuthenticatedUser,
  sanitizeUser,
  DEMO_PERSONAS
};
