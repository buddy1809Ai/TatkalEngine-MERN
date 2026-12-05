const express = require("express");
const authController = require("../controllers/authController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();

router.post("/register", authController.register);
router.post("/login", authController.login);
router.post("/demo", authController.demoLogin);
router.get("/google/config", authController.getGoogleConfig);
router.post("/google", authController.googleLogin);
router.post("/google/link", authMiddleware, authController.linkGoogle);
router.get("/me", authMiddleware, authController.getMe);

module.exports = router;
