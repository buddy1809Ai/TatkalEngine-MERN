const asyncHandler = require("../utils/asyncHandler");
const queueService = require("../services/queueService");

const joinQueue = asyncHandler(async (req, res) => {
  const result = await queueService.joinQueue({
    dropSlug: req.params.slug,
    user: req.user
  });

  res.status(result.created ? 201 : 200).json({
    success: true,
    created: result.created,
    ...result.ticket
  });
});

const getStatus = asyncHandler(async (req, res) => {
  const snapshot = await queueService.getQueueStatus({
    dropSlug: req.params.slug,
    user: req.user
  });

  res.status(200).json({
    success: true,
    ...snapshot
  });
});

const leaveQueue = asyncHandler(async (req, res) => {
  const io = req.app.get("io") || null;
  const result = await queueService.leaveQueue({
    dropSlug: req.params.slug,
    user: req.user,
    io
  });

  res.status(200).json({
    success: true,
    ...result
  });
});

module.exports = {
  joinQueue,
  getStatus,
  leaveQueue
};
