const mongoose = require("mongoose");

const MOVIE_SOURCES = ["TMDB", "LOCAL_FALLBACK"];
const MOVIE_CATEGORIES = ["NOW_SHOWING", "UPCOMING", "POPULAR", "TOP_RATED", "TRENDING"];

const castMemberSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    role: { type: String, default: "Cast", trim: true }
  },
  { _id: false }
);

const movieSchema = new mongoose.Schema(
  {
    externalMovieId: {
      type: String,
      required: [true, "externalMovieId is required"],
      unique: true,
      trim: true
    },
    slug: {
      type: String,
      required: [true, "Movie slug is required"],
      unique: true,
      lowercase: true,
      trim: true
    },
    source: {
      type: String,
      enum: MOVIE_SOURCES,
      default: "LOCAL_FALLBACK"
    },
    title: {
      type: String,
      required: [true, "Movie title is required"],
      trim: true
    },
    tagline: {
      type: String,
      default: "",
      trim: true
    },
    overview: {
      type: String,
      default: "",
      trim: true
    },
    posterUrl: {
      type: String,
      default: "",
      trim: true
    },
    backdropUrl: {
      type: String,
      default: "",
      trim: true
    },
    releaseDate: {
      type: String,
      default: "",
      trim: true
    },
    releaseYear: {
      type: Number,
      default: 2026
    },
    runtimeMinutes: {
      type: Number,
      default: 140,
      min: 1
    },
    durationLabel: {
      type: String,
      default: "2h 20m",
      trim: true
    },
    rating: {
      type: Number,
      default: 8.0,
      min: 0,
      max: 10
    },
    voteCountLabel: {
      type: String,
      default: "12K",
      trim: true
    },
    genres: {
      type: [String],
      default: []
    },
    language: {
      type: String,
      default: "Hindi",
      trim: true
    },
    certification: {
      type: String,
      default: "UA",
      trim: true
    },
    categories: {
      type: [String],
      enum: MOVIE_CATEGORIES,
      default: ["NOW_SHOWING"]
    },
    cast: {
      type: [castMemberSchema],
      default: []
    },
    trailerUrl: {
      type: String,
      default: "",
      trim: true
    },
    youtubeTrailerKey: {
      type: String,
      default: "",
      trim: true
    },
    galleryImages: {
      type: [String],
      default: []
    },
    isFeatured: {
      type: Boolean,
      default: false
    }
  },
  { timestamps: true }
);

movieSchema.index({ categories: 1, rating: -1 });
movieSchema.index({ language: 1, title: 1 });

module.exports = mongoose.model("Movie", movieSchema);
module.exports.MOVIE_SOURCES = MOVIE_SOURCES;
module.exports.MOVIE_CATEGORIES = MOVIE_CATEGORIES;
