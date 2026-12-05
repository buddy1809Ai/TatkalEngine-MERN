const Movie = require("../models/Movie");
const Cinema = require("../models/Cinema");
const MovieShow = require("../models/MovieShow");
const MovieSeat = require("../models/MovieSeat");
const { DEMO_FALLBACK_MOVIES, DEMO_CINEMAS } = require("./movieFallbackData");
const { ensureShowsForMovie, getIsoDateOffset } = require("./movieSeedService");
const { createHttpError } = require("../middleware/errorHandler");

const TMDB_BASE_URL = "https://api.themoviedb.org/3";
const DEFAULT_TMDB_IMAGE_BASE_URL = "https://image.tmdb.org/t/p/";
const CACHE_TTL_MS = 15 * 60 * 1000;
const CONFIG_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_PAGE_SIZE = 20;

const SUPPORTED_INDIAN_LANGUAGES = [
  "Bengali",
  "English",
  "Hindi",
  "Kannada",
  "Malayalam",
  "Marathi",
  "Punjabi",
  "Tamil",
  "Telugu"
];

const INDIAN_ORIGINAL_LANG_CODES = new Set(["hi", "mr", "ta", "te", "ml", "kn", "bn", "pa"]);

const tmdbCache = new Map();
const tmdbPageSyncCache = new Map();
const listMoviesCache = new Map();
const LIST_CACHE_TTL_MS = 60 * 1000;
let fallbackSanitizedOnce = false;
let cachedTmdbImageBase = {
  baseUrl: DEFAULT_TMDB_IMAGE_BASE_URL,
  expiresAt: 0
};

const GENRE_MAP = {
  28: "Action",
  12: "Adventure",
  16: "Animation",
  35: "Comedy",
  80: "Crime",
  99: "Documentary",
  18: "Drama",
  10751: "Family",
  14: "Fantasy",
  36: "History",
  27: "Horror",
  10402: "Music",
  9648: "Mystery",
  10749: "Romance",
  878: "Sci-Fi",
  53: "Thriller"
};

const GENRE_NAME_TO_ID = Object.fromEntries(
  Object.entries(GENRE_MAP).map(([id, name]) => [name.toLowerCase(), id])
);

const LANG_CODE_MAP = {
  hi: "Hindi",
  mr: "Marathi",
  te: "Telugu",
  ta: "Tamil",
  ml: "Malayalam",
  kn: "Kannada",
  en: "English",
  pa: "Punjabi",
  bn: "Bengali"
};

const LANG_NAME_TO_CODE = Object.fromEntries(
  Object.entries(LANG_CODE_MAP).map(([code, name]) => [name.toLowerCase(), code])
);

const TMDB_ATTRIBUTION_TEXT =
  "This product uses the TMDB API but is not endorsed or certified by TMDB.";

function slugifyTitle(title, idSuffix = "") {
  const base = String(title || "movie")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return idSuffix ? `${base}-${idSuffix}` : base || "movie";
}

function formatRuntime(minutes = 138) {
  const mins = Math.max(45, Number(minutes) || 138);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

function getTmdbApiKey() {
  const key = String(process.env.TMDB_API_KEY || "").trim();
  if (!key || /<.*>|your[-_]/i.test(key) || key.length <= 8) {
    return null;
  }
  return key;
}

function getCatalogHealthMetadata() {
  const configured = Boolean(getTmdbApiKey());
  return {
    provider: configured ? "TMDB" : "LOCAL_FALLBACK",
    tmdbConfigured: configured,
    fallbackAvailable: true,
    attribution: TMDB_ATTRIBUTION_TEXT
  };
}

/**
 * Safely constructs an image URL from TMDB base URL + size + path without double-prepending
 * or masking null/empty paths as valid posters.
 */
function buildTmdbImageUrl(rawPath, size = "w500", secureBaseUrl = DEFAULT_TMDB_IMAGE_BASE_URL) {
  if (!rawPath || typeof rawPath !== "string") {
    return "";
  }
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed === "null" || trimmed === "undefined" || trimmed.startsWith("/posters/")) {
    return "";
  }

  // Normalize protocol-relative URLs cleanly
  const normalizedUrl = trimmed.startsWith("//") ? `https:${trimmed}` : trimmed;
  if (/^https?:\/\//i.test(normalizedUrl)) {
    const dupHttpIdx = normalizedUrl.lastIndexOf("https://");
    const deduped = dupHttpIdx > 0 ? normalizedUrl.slice(dupHttpIdx) : normalizedUrl;
    return deduped.replace(/(image\.tmdb\.org\/t\/p\/)(?:t\/p\/)+/i, "$1");
  }

  const cleanBase = String(secureBaseUrl || DEFAULT_TMDB_IMAGE_BASE_URL).replace(/\/+$/, "");
  const cleanSize = String(size || "w500").replace(/^\/+|\/+$/g, "");
  // Guard against callers passing `/t/p/<size>/abc.jpg` relative paths
  const withoutTpPrefix = trimmed.replace(/^\/?t\/p\/[^/]+(?=\/)/i, "");
  const cleanPath = withoutTpPrefix.startsWith("/") ? withoutTpPrefix : `/${withoutTpPrefix}`;
  return `${cleanBase}/${cleanSize}${cleanPath}`;
}

function resetTmdbCacheForTests() {
  tmdbCache.clear();
  tmdbPageSyncCache.clear();
  listMoviesCache.clear();
  fallbackSanitizedOnce = false;
  cachedTmdbImageBase = {
    baseUrl: DEFAULT_TMDB_IMAGE_BASE_URL,
    expiresAt: 0
  };
}

function isTmdbBearerToken(apiKey) {
  const parts = String(apiKey || "").split(".");
  return parts.length === 3 && String(apiKey).length > 60;
}

async function fetchTmdbJson(
  endpointPath,
  { retryOnRateLimit = true, retryOnNetworkError = true } = {}
) {
  const apiKey = getTmdbApiKey();
  if (!apiKey) return null;

  const cacheKey = `${endpointPath}`;
  const cached = tmdbCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const useBearer = isTmdbBearerToken(apiKey);
  const sep = endpointPath.includes("?") ? "&" : "?";
  const url = useBearer
    ? `${TMDB_BASE_URL}${endpointPath}`
    : `${TMDB_BASE_URL}${endpointPath}${sep}api_key=${encodeURIComponent(apiKey)}`;

  let res;
  try {
    res = await fetch(url, {
      headers: {
        Accept: "application/json",
        ...(useBearer ? { Authorization: `Bearer ${apiKey}` } : {})
      },
      signal: AbortSignal.timeout(6000)
    });
  } catch (networkErr) {
    if (retryOnNetworkError) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return fetchTmdbJson(endpointPath, {
        retryOnRateLimit,
        retryOnNetworkError: false
      });
    }
    throw networkErr;
  }

  if (res.status === 429 && retryOnRateLimit) {
    const retryAfterSec = Math.min(2, Number(res.headers.get("retry-after") || 1));
    await new Promise((resolve) => setTimeout(resolve, Math.max(100, retryAfterSec * 250)));
    return fetchTmdbJson(endpointPath, {
      retryOnRateLimit: false,
      retryOnNetworkError
    });
  }

  if (res.status >= 500 && res.status < 600 && retryOnNetworkError) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    return fetchTmdbJson(endpointPath, {
      retryOnRateLimit,
      retryOnNetworkError: false
    });
  }

  if (!res.ok) {
    const err = new Error(`TMDB HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  tmdbCache.set(cacheKey, {
    data,
    expiresAt: Date.now() + CACHE_TTL_MS
  });
  return data;
}

async function getTmdbImageBaseUrl() {
  if (cachedTmdbImageBase.expiresAt > Date.now()) {
    return cachedTmdbImageBase.baseUrl;
  }

  try {
    const config = await fetchTmdbJson("/configuration");
    const secureUrl = config?.images?.secure_base_url;
    if (secureUrl && typeof secureUrl === "string" && secureUrl.startsWith("https://")) {
      cachedTmdbImageBase = {
        baseUrl: secureUrl,
        expiresAt: Date.now() + CONFIG_TTL_MS
      };
      return secureUrl;
    }
  } catch {
    // Fall back cleanly to TMDB official CDN base URL
  }

  cachedTmdbImageBase = {
    baseUrl: DEFAULT_TMDB_IMAGE_BASE_URL,
    expiresAt: Date.now() + CACHE_TTL_MS
  };
  return DEFAULT_TMDB_IMAGE_BASE_URL;
}

function mapTmdbItemToMovieDoc(
  item,
  categoryTag = "NOW_SHOWING",
  imageBaseUrl = DEFAULT_TMDB_IMAGE_BASE_URL
) {
  const externalMovieId = `tmdb-${item.id}`;
  const slug = slugifyTitle(item.title || item.original_title, item.id);
  const langLabel = LANG_CODE_MAP[item.original_language] || String(item.original_language || "Hindi").toUpperCase();
  const genres = Array.isArray(item.genre_ids)
    ? item.genre_ids.map((gid) => GENRE_MAP[gid]).filter(Boolean)
    : Array.isArray(item.genres)
    ? item.genres.map((g) => g.name).filter(Boolean)
    : [];
  const runtimeMinutes = Number(item.runtime) || 140;

  // Preserve strict null/missing poster honesty: never prepend base URL to null or assign unrelated artwork
  const posterUrl = buildTmdbImageUrl(item.poster_path, "w500", imageBaseUrl);
  const backdropUrl =
    buildTmdbImageUrl(item.backdrop_path, "w1280", imageBaseUrl) ||
    posterUrl;

  return {
    externalMovieId,
    slug,
    source: "TMDB",
    title: item.title || item.original_title || "Untitled Film",
    tagline: item.tagline || "",
    overview: item.overview || "Synopsis unavailable from TMDB for this listing.",
    posterUrl,
    backdropUrl,
    releaseDate: item.release_date || getIsoDateOffset(0),
    releaseYear: Number(String(item.release_date || "2026").slice(0, 4)) || 2026,
    runtimeMinutes,
    durationLabel: item.runtime ? formatRuntime(runtimeMinutes) : "Feature Film",
    rating: Number(Number(item.vote_average || 0).toFixed(1)),
    voteCountLabel: item.vote_count
      ? item.vote_count >= 1000
        ? `${Math.round(item.vote_count / 1000)}K`
        : `${item.vote_count}`
      : "New",
    genres: genres.length ? genres : ["Drama"],
    language: langLabel,
    certification: item.adult ? "A" : "UA",
    categories: [categoryTag],
    trailerUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(
      `${item.title || ""} Official Trailer`
    )}`,
    isFeatured: Number(item.popularity || 0) > 80
  };
}

async function ensureLocalFallbackMoviesExist() {
  const count = await Movie.countDocuments({ source: "LOCAL_FALLBACK" });
  if (count === 0) {
    for (const item of DEMO_FALLBACK_MOVIES) {
      const { palette, symbol, ...cleanMovie } = item;
      await Movie.updateOne(
        { slug: cleanMovie.slug },
        { $setOnInsert: cleanMovie },
        { upsert: true }
      );
    }
    return;
  }

  // Ensure legacy artificial `/posters/*.svg` artwork URLs are stripped from fallback docs
  await Movie.updateMany(
    {
      source: "LOCAL_FALLBACK",
      $or: [{ posterUrl: /^\/posters\//i }, { backdropUrl: /^\/posters\//i }]
    },
    { $set: { posterUrl: "", backdropUrl: "" } }
  );
}

function buildTmdbEndpointForQuery({
  category = "NOW_SHOWING",
  search = "",
  language = "ALL",
  genre = "ALL",
  page = 1
}) {
  const safePage = Math.max(1, Math.min(500, Number.parseInt(page, 10) || 1));
  const cleanSearch = String(search || "").trim();

  if (cleanSearch) {
    return {
      endpoint: `/search/movie?query=${encodeURIComponent(cleanSearch)}&region=IN&include_adult=false&page=${safePage}`,
      categoryTag: "POPULAR",
      appliedFiltersInQuery: false
    };
  }

  const normalizedCat = String(category || "NOW_SHOWING").trim().toUpperCase();
  const langCode = LANG_NAME_TO_CODE[String(language || "").trim().toLowerCase()] || null;
  const genreId = GENRE_NAME_TO_ID[String(genre || "").trim().toLowerCase()] || null;

  if (langCode || genreId) {
    const params = new URLSearchParams({
      region: "IN",
      include_adult: "false",
      page: String(safePage)
    });
    if (langCode) params.set("with_original_language", langCode);
    if (genreId) params.set("with_genres", String(genreId));

    const todayIso = getIsoDateOffset(0);
    let categoryTag = "POPULAR";
    if (normalizedCat === "TOP_RATED") {
      categoryTag = "TOP_RATED";
      params.set("sort_by", "vote_average.desc");
      params.set("vote_count.gte", "50");
    } else if (normalizedCat === "UPCOMING") {
      categoryTag = "UPCOMING";
      params.set("sort_by", "popularity.desc");
      params.set("primary_release_date.gte", todayIso);
    } else if (normalizedCat === "NOW_SHOWING") {
      categoryTag = "NOW_SHOWING";
      params.set("sort_by", "popularity.desc");
      params.set("primary_release_date.lte", todayIso);
    } else if (normalizedCat === "TRENDING") {
      categoryTag = "TRENDING";
      params.set("sort_by", "popularity.desc");
    } else {
      params.set("sort_by", "popularity.desc");
    }

    return {
      endpoint: `/discover/movie?${params.toString()}`,
      categoryTag,
      appliedFiltersInQuery: true
    };
  }

  switch (normalizedCat) {
    case "UPCOMING":
      return {
        endpoint: `/movie/upcoming?region=IN&page=${safePage}`,
        categoryTag: "UPCOMING",
        appliedFiltersInQuery: false
      };
    case "POPULAR":
      return {
        endpoint: `/movie/popular?region=IN&page=${safePage}`,
        categoryTag: "POPULAR",
        appliedFiltersInQuery: false
      };
    case "TOP_RATED":
      return {
        endpoint: `/movie/top_rated?region=IN&page=${safePage}`,
        categoryTag: "TOP_RATED",
        appliedFiltersInQuery: false
      };
    case "TRENDING":
      return {
        endpoint: `/trending/movie/week?page=${safePage}`,
        categoryTag: "TRENDING",
        appliedFiltersInQuery: false
      };
    case "NOW_SHOWING":
    case "ALL":
    default:
      return {
        endpoint: `/movie/now_playing?region=IN&page=${safePage}`,
        categoryTag: "NOW_SHOWING",
        appliedFiltersInQuery: false
      };
  }
}

async function syncTmdbPageBestEffort({
  category = "NOW_SHOWING",
  search = "",
  language = "ALL",
  genre = "ALL",
  page = 1
} = {}) {
  const apiKey = getTmdbApiKey();
  if (!apiKey) {
    return {
      usedTmdb: false,
      source: "LOCAL_FALLBACK",
      tmdbExternalIds: [],
      appliedFiltersInQuery: false,
      page: 1,
      totalPages: 1,
      totalResults: 0
    };
  }

  try {
    const { endpoint, categoryTag, appliedFiltersInQuery } = buildTmdbEndpointForQuery({
      category,
      search,
      language,
      genre,
      page
    });

    const pageSyncKey = `${endpoint}:${categoryTag}`;
    const syncedCacheHit = tmdbPageSyncCache.get(pageSyncKey);
    if (syncedCacheHit && syncedCacheHit.expiresAt > Date.now()) {
      return syncedCacheHit.data;
    }

    const [imageBaseUrl, payload] = await Promise.all([
      getTmdbImageBaseUrl(),
      fetchTmdbJson(endpoint)
    ]);
    const rawResults = Array.isArray(payload?.results) ? payload.results : [];

    // Deduplicate results strictly by TMDB movie ID cleanly
    const seenIds = new Set();
    const deduped = [];
    for (const item of rawResults) {
      if (!item || !item.id) continue;
      const extId = `tmdb-${item.id}`;
      if (seenIds.has(extId)) continue;
      seenIds.add(extId);
      deduped.push(item);
    }

    // Prioritize Indian releases within the fetched page while preserving relative rank order
    const prioritized = [
      ...deduped.filter((item) => INDIAN_ORIGINAL_LANG_CODES.has(item.original_language)),
      ...deduped.filter((item) => !INDIAN_ORIGINAL_LANG_CODES.has(item.original_language))
    ];

    const syncedExternalIds = [];
    const bulkOps = [];
    for (const item of prioritized) {
      const mapped = mapTmdbItemToMovieDoc(item, categoryTag, imageBaseUrl);
      syncedExternalIds.push(mapped.externalMovieId);

      const { categories, ...fieldsToRefresh } = mapped;
      bulkOps.push({
        updateOne: {
          filter: { externalMovieId: mapped.externalMovieId },
          update: {
            $set: fieldsToRefresh,
            $addToSet: { categories: categoryTag }
          },
          upsert: true
        }
      });
    }

    if (bulkOps.length > 0) {
      await Movie.bulkWrite(bulkOps, { ordered: false });
    }

    const syncResult = {
      usedTmdb: true,
      source: "TMDB",
      tmdbExternalIds: syncedExternalIds,
      appliedFiltersInQuery,
      page: Number(payload?.page || page || 1),
      totalPages: Math.max(1, Math.min(500, Number(payload?.total_pages || 1))),
      totalResults: Number(payload?.total_results ?? syncedExternalIds.length)
    };
    tmdbPageSyncCache.set(pageSyncKey, {
      data: syncResult,
      expiresAt: Date.now() + CACHE_TTL_MS
    });
    return syncResult;
  } catch (err) {
    return {
      usedTmdb: false,
      source: "LOCAL_FALLBACK",
      tmdbError: err.message,
      tmdbExternalIds: [],
      appliedFiltersInQuery: false,
      page: 1,
      totalPages: 1,
      totalResults: 0
    };
  }
}

function serializeMovieSummary(doc) {
  const rawPoster = String(doc.posterUrl || "").trim();
  const rawBackdrop = String(doc.backdropUrl || "").trim();
  return {
    id: String(doc._id),
    externalMovieId: doc.externalMovieId,
    slug: doc.slug,
    source: doc.source,
    title: doc.title,
    tagline: doc.tagline || "",
    overview: doc.overview || "",
    posterUrl: rawPoster.startsWith("/posters/") ? "" : rawPoster,
    backdropUrl: rawBackdrop.startsWith("/posters/") ? "" : rawBackdrop,
    releaseDate: doc.releaseDate,
    releaseYear: doc.releaseYear,
    runtimeMinutes: doc.runtimeMinutes,
    durationLabel: doc.durationLabel,
    rating: doc.rating,
    voteCountLabel: doc.voteCountLabel || "12K",
    genres: doc.genres || [],
    language: doc.language,
    certification: doc.certification || "UA",
    categories: doc.categories || ["NOW_SHOWING"],
    cast: doc.cast || [],
    trailerUrl: doc.trailerUrl || "",
    youtubeTrailerKey: doc.youtubeTrailerKey || "",
    galleryImages: doc.galleryImages || [],
    isFeatured: Boolean(doc.isFeatured)
  };
}

async function listMovies({
  category = "ALL",
  language = "ALL",
  genre = "ALL",
  city = "Nagpur",
  search = "",
  page = 1,
  limit = DEFAULT_PAGE_SIZE
} = {}) {
  const normalizedCat = String(category || "ALL").trim().toUpperCase();
  const normalizedLang = String(language || "ALL").trim();
  const normalizedGenre = String(genre || "ALL").trim();
  const cleanCity = String(city || "Nagpur").trim();
  const cleanSearch = String(search || "").trim();
  const requestedPage = Math.max(1, Number.parseInt(page, 10) || 1);
  const pageLimit = Math.max(1, Math.min(DEFAULT_PAGE_SIZE, Number.parseInt(limit, 10) || DEFAULT_PAGE_SIZE));
  const hasTmdbKey = Boolean(getTmdbApiKey());

  const listCacheKey = [
    hasTmdbKey ? "TMDB" : "FB",
    normalizedCat,
    normalizedLang,
    normalizedGenre,
    cleanCity.toLowerCase(),
    cleanSearch.toLowerCase(),
    requestedPage,
    pageLimit
  ].join("|");
  const cachedList = listMoviesCache.get(listCacheKey);
  if (cachedList && cachedList.expiresAt > Date.now()) {
    return cachedList.data;
  }

  const [syncInfo] = await Promise.all([
    syncTmdbPageBestEffort({
      category: normalizedCat,
      search: cleanSearch,
      language: normalizedLang,
      genre: normalizedGenre,
      page: requestedPage
    }),
    ensureShowsForFallbackCinemaSeed()
  ]);

  let movies = [];
  let totalPages = 1;
  let totalResults = 0;

  if (syncInfo.usedTmdb) {
    if (syncInfo.tmdbExternalIds.length > 0) {
      const tmdbDocs = await Movie.find({
        externalMovieId: { $in: syncInfo.tmdbExternalIds }
      }).lean();
      const docMap = new Map(tmdbDocs.map((d) => [d.externalMovieId, d]));
      movies = syncInfo.tmdbExternalIds.map((extId) => docMap.get(extId)).filter(Boolean);

      if (!syncInfo.appliedFiltersInQuery) {
        if (normalizedLang && normalizedLang.toUpperCase() !== "ALL") {
          movies = movies.filter(
            (m) => String(m.language || "").toLowerCase() === normalizedLang.toLowerCase()
          );
        }
        if (normalizedGenre && normalizedGenre.toUpperCase() !== "ALL") {
          const gLower = normalizedGenre.toLowerCase();
          movies = movies.filter((m) =>
            (m.genres || []).some((g) => g.toLowerCase().includes(gLower))
          );
        }
      }
    }
    totalPages = syncInfo.totalPages;
    totalResults = syncInfo.totalResults;
  } else {
    await ensureLocalFallbackMoviesExist();
    // Fallback query against LOCAL_FALLBACK catalog cleanly
    const filter = { source: "LOCAL_FALLBACK" };
    if (normalizedCat && normalizedCat !== "ALL") {
      if (normalizedCat === "TRENDING") {
        filter.categories = "POPULAR";
      } else {
        filter.categories = normalizedCat;
      }
    }
    if (normalizedLang && normalizedLang.toUpperCase() !== "ALL") {
      filter.language = new RegExp(`^${normalizedLang.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
    }
    if (normalizedGenre && normalizedGenre.toUpperCase() !== "ALL") {
      filter.genres = new RegExp(normalizedGenre.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    }

    let fallbackAll = await Movie.find(filter)
      .sort({ isFeatured: -1, rating: -1, title: 1 })
      .lean();

    if (cleanSearch) {
      const escaped = cleanSearch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      const matchingCinemas = await Cinema.find({
        $or: [{ name: regex }, { areaAddress: regex }]
      })
        .select("_id")
        .lean();

      let cinemaMovieIds = new Set();
      if (matchingCinemas.length > 0) {
        const shows = await MovieShow.find({
          cinemaId: { $in: matchingCinemas.map((c) => c._id) }
        })
          .select("movieId")
          .lean();
        cinemaMovieIds = new Set(shows.map((s) => String(s.movieId)));
      }

      fallbackAll = fallbackAll.filter(
        (m) =>
          regex.test(m.title) ||
          regex.test(m.language) ||
          (m.genres || []).some((g) => regex.test(g)) ||
          cinemaMovieIds.has(String(m._id))
      );
    }

    totalResults = fallbackAll.length;
    totalPages = Math.max(1, Math.ceil(totalResults / pageLimit));
    const boundedPage = Math.min(requestedPage, totalPages);
    const startIdx = (boundedPage - 1) * pageLimit;
    movies = fallbackAll.slice(startIdx, startIdx + pageLimit);
  }

  const sourceScopeFilter = syncInfo.usedTmdb ? { source: "TMDB" } : { source: "LOCAL_FALLBACK" };
  const [allCinemas, allDocs] = await Promise.all([
    Cinema.find({}).select("city distanceKm").sort({ city: 1, distanceKm: 1 }).lean(),
    Movie.find(sourceScopeFilter).select("language genres").lean()
  ]);
  const availableCities = Array.from(new Set(allCinemas.map((c) => c.city)));

  const languages = Array.from(
    new Set([
      ...SUPPORTED_INDIAN_LANGUAGES,
      ...allDocs.map((d) => d.language).filter(Boolean)
    ])
  ).sort();
  const genres = Array.from(
    new Set([...Object.values(GENRE_MAP), ...allDocs.flatMap((d) => d.genres || [])])
  ).sort();

  const serialized = movies.map(serializeMovieSummary);
  const featured =
    serialized.find((m) => m.isFeatured && m.posterUrl) ||
    serialized.find((m) => m.posterUrl) ||
    serialized[0] ||
    null;

  const responsePayload = {
    catalogSource: syncInfo.usedTmdb ? "TMDB" : "LOCAL_FALLBACK",
    tmdbConfigured: Boolean(getTmdbApiKey()),
    tmdbFallbackNotice:
      syncInfo.tmdbError
        ? "TMDB temporarily unavailable; displaying seeded local catalog."
        : !getTmdbApiKey()
        ? "TMDB_API_KEY is not configured; displaying seeded local catalog with neutral placeholders."
        : null,
    attribution: TMDB_ATTRIBUTION_TEXT,
    city: cleanCity,
    page: syncInfo.usedTmdb ? syncInfo.page : Math.min(requestedPage, totalPages),
    totalPages,
    totalResults,
    pageSize: pageLimit,
    availableCities: availableCities.length ? availableCities : ["Nagpur"],
    availableLanguages: languages,
    availableGenres: genres,
    featured,
    count: serialized.length,
    movies: serialized
  };

  // Never pin transient LOCAL_FALLBACK responses in RAM when TMDB_API_KEY is active
  if (serialized.length > 0 && (syncInfo.usedTmdb || !hasTmdbKey)) {
    listMoviesCache.set(listCacheKey, {
      data: responsePayload,
      expiresAt: Date.now() + LIST_CACHE_TTL_MS
    });
  }

  return responsePayload;
}

async function enrichTmdbMovieDocumentIfNeeded(movie) {
  if (!movie || movie.source !== "TMDB" || !getTmdbApiKey()) {
    return movie;
  }

  const needsDetail = !movie.cast || movie.cast.length === 0 || !movie.galleryImages?.length;
  if (!needsDetail) return movie;

  try {
    const tmdbId = String(movie.externalMovieId || "").replace("tmdb-", "");
    if (!tmdbId) return movie;

    const imageBaseUrl = await getTmdbImageBaseUrl();
    const detail = await fetchTmdbJson(
      `/movie/${encodeURIComponent(tmdbId)}?append_to_response=credits,videos,images`
    );
    if (!detail) return movie;

    if (detail.runtime) {
      movie.runtimeMinutes = detail.runtime;
      movie.durationLabel = formatRuntime(detail.runtime);
    }
    if (detail.tagline) movie.tagline = detail.tagline;
    if (detail.overview) movie.overview = detail.overview;
    if (detail.poster_path) {
      movie.posterUrl = buildTmdbImageUrl(detail.poster_path, "w500", imageBaseUrl);
    }
    if (detail.backdrop_path) {
      movie.backdropUrl = buildTmdbImageUrl(detail.backdrop_path, "w1280", imageBaseUrl);
    }
    if (Array.isArray(detail.genres) && detail.genres.length > 0) {
      movie.genres = detail.genres.map((g) => g.name).filter(Boolean);
    }
    if (Array.isArray(detail.credits?.cast)) {
      movie.cast = detail.credits.cast.slice(0, 6).map((c) => ({
        name: c.name,
        role: c.character || "Cast"
      }));
    }
    if (Array.isArray(detail.videos?.results)) {
      const trailer =
        detail.videos.results.find(
          (v) => v.site === "YouTube" && (v.type === "Trailer" || v.type === "Teaser")
        ) || detail.videos.results.find((v) => v.site === "YouTube");
      if (trailer?.key) {
        movie.youtubeTrailerKey = trailer.key;
        movie.trailerUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(trailer.key)}`;
      }
    }
    if (Array.isArray(detail.images?.backdrops)) {
      movie.galleryImages = detail.images.backdrops
        .slice(0, 6)
        .map((img) => buildTmdbImageUrl(img.file_path, "w780", imageBaseUrl))
        .filter(Boolean);
    }
    await movie.save();
  } catch {
    // Graceful degradation keeps existing Movie fields cleanly
  }

  return movie;
}

async function getMovieImages({ slug }) {
  await ensureLocalFallbackMoviesExist();
  const cleanSlug = String(slug || "").trim().toLowerCase();
  const movie = await Movie.findOne({ slug: cleanSlug });
  if (!movie) {
    throw createHttpError(404, `Movie '${slug}' not found.`, "MOVIE_NOT_FOUND");
  }

  await enrichTmdbMovieDocumentIfNeeded(movie);
  return {
    slug: movie.slug,
    title: movie.title,
    source: movie.source,
    posterUrl: movie.posterUrl || "",
    backdropUrl: movie.backdropUrl || "",
    galleryImages: movie.galleryImages || []
  };
}

async function getMovieDetailsAndShowtimes({
  slug,
  city = "Nagpur",
  dateIso = ""
} = {}) {
  const cleanSlug = String(slug || "").trim().toLowerCase();
  let movie = await Movie.findOne({ slug: cleanSlug });

  if (!movie) {
    await ensureLocalFallbackMoviesExist();
    movie = await Movie.findOne({ slug: cleanSlug });
  }

  if (!movie) {
    throw createHttpError(404, `Movie '${slug}' not found.`, "MOVIE_NOT_FOUND");
  }

  const targetCity = String(city || "Nagpur").trim();
  const cityRegex = new RegExp(`^${targetCity.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");

  await Promise.all([
    enrichTmdbMovieDocumentIfNeeded(movie),
    ensureShowsForMovie(movie, { city: targetCity })
  ]);

  const [allShowsForMovie, allCinemas] = await Promise.all([
    MovieShow.find({ movieId: movie._id, city: cityRegex })
      .sort({ dateIso: 1, minutesFromMidnight: 1 })
      .lean(),
    Cinema.find({}).sort({ distanceKm: 1 }).lean()
  ]);

  const availableDates = Array.from(new Set(allShowsForMovie.map((s) => s.dateIso))).sort();
  const selectedDate =
    dateIso && availableDates.includes(dateIso) ? dateIso : availableDates[0] || getIsoDateOffset(0);

  const dayShows = allShowsForMovie.filter((s) => s.dateIso === selectedDate);
  const dayCinemaIdSet = new Set(dayShows.map((s) => String(s.cinemaId)));
  const cinemas = allCinemas.filter((c) => dayCinemaIdSet.has(String(c._id)));

  const showIds = dayShows.map((s) => s._id);
  const now = new Date();
  const agg = showIds.length
    ? await MovieSeat.aggregate([
        { $match: { showId: { $in: showIds }, isLabDisposable: { $ne: true } } },
        {
          $group: {
            _id: "$showId",
            totalSeats: { $sum: 1 },
            availableSeats: {
              $sum: {
                $cond: [
                  {
                    $or: [
                      { $eq: ["$status", "AVAILABLE"] },
                      { $and: [{ $eq: ["$status", "HELD"] }, { $lte: ["$holdExpiresAt", now] }] }
                    ]
                  },
                  1,
                  0
                ]
              }
            }
          }
        }
      ])
    : [];
  const countsMap = new Map(agg.map((a) => [String(a._id), a]));

  const cinemasWithShows = cinemas.map((cinema) => {
    const showsForCinema = dayShows
      .filter((s) => String(s.cinemaId) === String(cinema._id))
      .map((s) => {
        const stat = countsMap.get(String(s._id)) || {
          totalSeats: s.totalSeats || 94,
          availableSeats: s.totalSeats || 94
        };
        const ratio = stat.totalSeats > 0 ? stat.availableSeats / stat.totalSeats : 1;
        const dynamicStatus =
          stat.availableSeats === 0
            ? "SOLD_OUT"
            : ratio < 0.35
            ? "FILLING_FAST"
            : "OPEN";

        return {
          id: String(s._id),
          showCode: s.showCode,
          dateIso: s.dateIso,
          showtime: s.showtime,
          screenName: s.screenName,
          language: s.language,
          format: s.format,
          seatTiers: s.seatTiers,
          convenienceFeePerTicketInr: s.convenienceFeePerTicketInr,
          totalSeats: stat.totalSeats,
          availableSeats: stat.availableSeats,
          status: dynamicStatus
        };
      });

    return {
      id: String(cinema._id),
      slug: cinema.slug,
      name: cinema.name,
      brand: cinema.brand,
      city: cinema.city,
      areaAddress: cinema.areaAddress,
      distanceKm: cinema.distanceKm,
      supportedFormats: cinema.supportedFormats || ["2D"],
      amenities: cinema.amenities || [],
      isDemoRecord: true,
      shows: showsForCinema
    };
  });

  const availableCities = Array.from(new Set(allCinemas.map((c) => c.city)));

  return {
    movie: serializeMovieSummary(movie),
    attribution: TMDB_ATTRIBUTION_TEXT,
    city: targetCity,
    availableCities: availableCities.length ? availableCities : DEMO_CINEMAS.map((c) => c.city),
    selectedDate,
    availableDates,
    cinemas: cinemasWithShows
  };
}

async function listCinemas({ city = "" } = {}) {
  await ensureShowsForFallbackCinemaSeed();
  const filter = city ? { city: new RegExp(`^${String(city).trim()}$`, "i") } : {};
  const docs = await Cinema.find(filter).sort({ city: 1, distanceKm: 1 }).lean();
  return docs.map((c) => ({
    id: String(c._id),
    slug: c.slug,
    name: c.name,
    brand: c.brand,
    city: c.city,
    areaAddress: c.areaAddress,
    distanceKm: c.distanceKm,
    supportedFormats: c.supportedFormats,
    amenities: c.amenities,
    isDemoRecord: Boolean(c.isDemoRecord)
  }));
}

async function ensureShowsForFallbackCinemaSeed() {
  const existingCount = await Cinema.countDocuments();
  if (existingCount >= DEMO_CINEMAS.length) return;

  await Cinema.bulkWrite(
    DEMO_CINEMAS.map((cinemaDef) => ({
      updateOne: {
        filter: { slug: cinemaDef.slug },
        update: { $setOnInsert: cinemaDef },
        upsert: true
      }
    })),
    { ordered: false }
  );
}

async function warmInitialCatalog() {
  try {
    await listMovies({ category: "NOW_SHOWING", city: "Nagpur", page: 1 });
  } catch {
    // Best-effort warmup should never fail server startup
  }
}

async function verifyTmdbConnection() {
  const apiKey = getTmdbApiKey();
  if (!apiKey) {
    return {
      keyConfigured: false,
      tmdbConnection: "FAILED",
      activeProvider: "LOCAL_FALLBACK",
      reason: "TMDB_API_KEY is not configured in the backend environment."
    };
  }

  try {
    const config = await fetchTmdbJson("/configuration");
    if (config?.images) {
      return {
        keyConfigured: true,
        tmdbConnection: "SUCCESS",
        activeProvider: "TMDB",
        reason: null
      };
    }
    return {
      keyConfigured: true,
      tmdbConnection: "FAILED",
      activeProvider: "LOCAL_FALLBACK",
      reason: "Unexpected TMDB configuration response."
    };
  } catch (err) {
    return {
      keyConfigured: true,
      tmdbConnection: "FAILED",
      activeProvider: "LOCAL_FALLBACK",
      reason: err.message
    };
  }
}

module.exports = {
  listMovies,
  getMovieDetailsAndShowtimes,
  getMovieImages,
  listCinemas,
  serializeMovieSummary,
  getTmdbApiKey,
  getCatalogHealthMetadata,
  verifyTmdbConnection,
  warmInitialCatalog,
  buildTmdbImageUrl,
  resetTmdbCacheForTests,
  TMDB_ATTRIBUTION_TEXT
};
