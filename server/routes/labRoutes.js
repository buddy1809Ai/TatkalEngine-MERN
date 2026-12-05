const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const labController = require("../controllers/labController");

const router = express.Router();

// Every lab endpoint strictly requires authentication
router.use(authMiddleware);

router.post("/disposable-unit", labController.provisionDisposableUnit);
router.post("/naive-vs-safe", labController.runNaiveVsSafe);
router.post("/storm", labController.runConcurrencyStorm);
router.post("/movie-storm", labController.runMovieStorm);
router.post("/movie-concurrency-demo", labController.runMovieConcurrencyDemo);
router.get("/telemetry", labController.getTelemetry);
router.post("/reset", labController.resetLab);

module.exports = router;
