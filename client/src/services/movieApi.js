import { apiRequest } from "./api";

const LIST_CACHE_TTL_MS = 60 * 1000;
const DETAILS_CACHE_TTL_MS = 20 * 1000;
const listResponseCache = new Map();
const inflightListRequests = new Map();
const detailsResponseCache = new Map();
const inflightDetailsRequests = new Map();

function buildListQueryKey({
  category = "ALL",
  language = "ALL",
  genre = "ALL",
  city = "Nagpur",
  search = "",
  page = 1,
  limit = 20
} = {}) {
  return [
    category || "ALL",
    language || "ALL",
    genre || "ALL",
    String(city || "Nagpur").toLowerCase(),
    String(search || "").trim().toLowerCase(),
    Number(page || 1),
    Number(limit || 20)
  ].join("|");
}

export function peekCachedMoviesList(params = {}) {
  const key = buildListQueryKey(params);
  const entry = listResponseCache.get(key);
  if (entry && entry.expiresAt > Date.now()) {
    return entry.data;
  }
  return null;
}

export function invalidateMovieClientCaches() {
  detailsResponseCache.clear();
}

export function listMovies({
  category = "ALL",
  language = "ALL",
  genre = "ALL",
  city = "Nagpur",
  search = "",
  page = 1,
  limit = 20
} = {}) {
  const queryArgs = { category, language, genre, city, search, page, limit };
  const key = buildListQueryKey(queryArgs);
  const cached = listResponseCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return Promise.resolve(cached.data);
  }
  if (inflightListRequests.has(key)) {
    return inflightListRequests.get(key);
  }

  const params = new URLSearchParams();
  if (category && category !== "ALL") params.set("category", category);
  if (language && language !== "ALL") params.set("language", language);
  if (genre && genre !== "ALL") params.set("genre", genre);
  if (city) params.set("city", city);
  if (search && search.trim()) params.set("search", search.trim());
  if (page && Number(page) > 1) params.set("page", String(page));
  if (limit && Number(limit) > 0 && Number(limit) !== 20) params.set("limit", String(limit));
  const qs = params.toString();

  const reqPromise = apiRequest(`/api/movies${qs ? `?${qs}` : ""}`)
    .then((res) => {
      if (res?.catalogSource === "TMDB" || !res?.tmdbConfigured) {
        listResponseCache.set(key, {
          data: res,
          expiresAt: Date.now() + LIST_CACHE_TTL_MS
        });
      }
      return res;
    })
    .finally(() => {
      inflightListRequests.delete(key);
    });

  inflightListRequests.set(key, reqPromise);
  return reqPromise;
}

export function getMovieImages(slug) {
  return apiRequest(`/api/movies/${encodeURIComponent(slug)}/images`);
}

export function listCinemas({ city = "" } = {}) {
  const qs = city ? `?city=${encodeURIComponent(city)}` : "";
  return apiRequest(`/api/movies/cinemas${qs}`);
}

export function peekCachedMovieDetails(slug, { city = "Nagpur", dateIso = "" } = {}) {
  const key = `${slug}|${String(city || "Nagpur").toLowerCase()}|${dateIso || ""}`;
  const cached = detailsResponseCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }
  return null;
}

export function getMovieDetails(slug, { city = "Nagpur", dateIso = "" } = {}) {
  const cleanSlug = encodeURIComponent(slug);
  const key = `${slug}|${String(city || "Nagpur").toLowerCase()}|${dateIso || ""}`;
  const cached = detailsResponseCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return Promise.resolve(cached.data);
  }
  if (inflightDetailsRequests.has(key)) {
    return inflightDetailsRequests.get(key);
  }

  const params = new URLSearchParams();
  if (city) params.set("city", city);
  if (dateIso) params.set("dateIso", dateIso);
  const qs = params.toString();

  const reqPromise = apiRequest(`/api/movies/${cleanSlug}${qs ? `?${qs}` : ""}`)
    .then((res) => {
      detailsResponseCache.set(key, {
        data: res,
        expiresAt: Date.now() + DETAILS_CACHE_TTL_MS
      });
      return res;
    })
    .finally(() => {
      inflightDetailsRequests.delete(key);
    });

  inflightDetailsRequests.set(key, reqPromise);
  return reqPromise;
}

export function prefetchMovieDetails(slug, { city = "Nagpur" } = {}) {
  if (!slug) return;
  getMovieDetails(slug, { city }).catch(() => {});
}

export function getShowSeats(showId, token = null) {
  return apiRequest(`/api/movies/shows/${encodeURIComponent(showId)}/seats`, {
    ...(token ? { token } : {})
  });
}

export function holdShowSeats(showId, seatIds, token) {
  invalidateMovieClientCaches();
  return apiRequest(`/api/movies/shows/${encodeURIComponent(showId)}/hold`, {
    method: "POST",
    token,
    body: { seatIds }
  });
}

export function getHoldSummary(holdToken, token) {
  return apiRequest(`/api/movies/holds/${encodeURIComponent(holdToken)}`, {
    token
  });
}

export function confirmMovieBooking(
  { holdToken, paymentMethod, simulateFailure = false },
  token,
  idempotencyKey
) {
  invalidateMovieClientCaches();
  return apiRequest("/api/movies/confirm", {
    method: "POST",
    token,
    headers: {
      "Idempotency-Key": idempotencyKey
    },
    body: {
      holdToken,
      paymentMethod,
      ...(simulateFailure ? { simulateFailure: true } : {})
    }
  });
}

export function getMyMovieBookings(token) {
  return apiRequest("/api/movies/bookings/my", { token });
}

export function getMovieBookingByRef(ref, token) {
  return apiRequest(`/api/movies/bookings/ref/${encodeURIComponent(ref)}`, { token });
}

export function cancelMovieBooking(bookingId, token) {
  invalidateMovieClientCaches();
  return apiRequest(`/api/movies/bookings/${encodeURIComponent(bookingId)}/cancel`, {
    method: "POST",
    token
  });
}
