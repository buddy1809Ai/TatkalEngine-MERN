const express = require("express");
const dropController = require("../controllers/dropController");
const optionalAuthMiddleware = require("../middleware/optionalAuthMiddleware");

const router = express.Router();

router.get("/", dropController.listDrops);
router.get("/stations", dropController.listStations);
router.get("/:slug", optionalAuthMiddleware, dropController.getDropBySlug);
router.get("/:slug/units", dropController.getDropUnits);

module.exports = router;
