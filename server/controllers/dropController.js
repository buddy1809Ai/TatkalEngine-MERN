const asyncHandler = require("../utils/asyncHandler");
const dropService = require("../services/dropService");
const { searchStations } = require("../data/indianRailwayStations");

const listStations = asyncHandler(async (req, res) => {
  const stations = searchStations(req.query?.q || "");
  res.status(200).json({
    success: true,
    disclaimer: "Illustrative demo Indian Railway stations — not a complete official directory.",
    count: stations.length,
    stations
  });
});

const listDrops = asyncHandler(async (req, res) => {
  const { category, search } = req.query;
  const drops = await dropService.listDrops({ category, search });

  res.status(200).json({
    success: true,
    count: drops.length,
    drops
  });
});

const getDropBySlug = asyncHandler(async (req, res) => {
  const drop = await dropService.getDropDetails({
    slug: req.params.slug,
    currentUser: req.user
  });

  res.status(200).json({
    success: true,
    drop
  });
});

const getDropUnits = asyncHandler(async (req, res) => {
  const { section, page, limit } = req.query;
  const result = await dropService.getDropUnits({
    slug: req.params.slug,
    section,
    page,
    limit
  });

  res.status(200).json({
    success: true,
    ...result
  });
});

module.exports = {
  listStations,
  listDrops,
  getDropBySlug,
  getDropUnits
};
