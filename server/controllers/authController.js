const asyncHandler = require("../utils/asyncHandler");
const authService = require("../services/authService");
const { getConfiguredGoogleClientId } = require("../services/googleAuthService");

const register = asyncHandler(async (req, res) => {
  const { name, email, password } = req.body || {};
  const result = await authService.registerUser({ name, email, password });

  res.status(201).json({
    success: true,
    token: result.token,
    user: result.user
  });
});

const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};
  const result = await authService.loginUser({ email, password });

  res.status(200).json({
    success: true,
    token: result.token,
    user: result.user
  });
});

const demoLogin = asyncHandler(async (req, res) => {
  const { persona } = req.body || {};
  const result = await authService.loginDemoPersona({ persona });

  res.status(200).json({
    success: true,
    token: result.token,
    user: result.user
  });
});

const googleLogin = asyncHandler(async (req, res) => {
  const { idToken, credential } = req.body || {};
  const result = await authService.authenticateWithGoogle({
    idToken: idToken || credential
  });

  res.status(result.isNewUser ? 201 : 200).json({
    success: true,
    isNewUser: result.isNewUser,
    token: result.token,
    user: result.user
  });
});

const linkGoogle = asyncHandler(async (req, res) => {
  const { idToken, credential } = req.body || {};
  const result = await authService.linkGoogleToAuthenticatedUser({
    currentUserId: req.user._id,
    idToken: idToken || credential
  });

  res.status(200).json({
    success: true,
    user: result.user
  });
});

const getGoogleConfig = asyncHandler(async (req, res) => {
  const clientId = getConfiguredGoogleClientId();
  res.status(200).json({
    success: true,
    configured: Boolean(clientId),
    enabled: Boolean(clientId),
    clientId: clientId || ""
  });
});

const getMe = asyncHandler(async (req, res) => {
  res.status(200).json({
    success: true,
    user: authService.sanitizeUser(req.user)
  });
});

module.exports = {
  register,
  login,
  demoLogin,
  googleLogin,
  linkGoogle,
  getGoogleConfig,
  getMe
};
