const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const queueController = require("../controllers/queueController");

const router = express.Router();

router.post("/:slug/join", authMiddleware, queueController.joinQueue);
router.get("/:slug/status", authMiddleware, queueController.getStatus);
router.delete("/:slug/leave", authMiddleware, queueController.leaveQueue);

module.exports = router;
