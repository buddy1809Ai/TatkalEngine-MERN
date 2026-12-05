import { useState, useEffect, useCallback } from "react";
import {
  Search,
  MapPin,
  Star,
  Clock,
  Play,
  Ticket,
  Clapperboard,
  RotateCcw,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Info
} from "lucide-react";
import * as movieApi from "../../services/movieApi";
import MoviePoster from "./MoviePoster";
import TrailerModal from "./TrailerModal";

const DISCOVERY_TABS = [
  { id: "NOW_SHOWING", label: "Now Showing" },
  { id: "POPULAR", label: "Popular" },
  { id: "UPCOMING", label: "Upcoming" },
  { id: "TOP_RATED", label: "Top Rated" },
  { id: "TRENDING", label: "Trending" },
  { id: "ALL", label: "All Movies" }
];

const DEFAULT_CATALOG_STATE = {
  movies: [],
  featured: null,
  page: 1,
  totalPages: 1,
  totalResults: 0,
  availableCities: ["Nagpur", "Mumbai", "Pune"],
  availableLanguages: [],
  availableGenres: [],
  catalogSource: null,
  tmdbConfigured: false,
  tmdbFallbackNotice: null,
  attribution: "This product uses the TMDB API but is not endorsed or certified by TMDB."
};

function mapCatalogPayload(res) {
  return {
    movies: res.movies || [],
    featured: res.featured || res.movies?.[0] || null,
    page: res.page || 1,
    totalPages: res.totalPages || 1,
    totalResults: res.totalResults || res.movies?.length || 0,
    availableCities: res.availableCities || ["Nagpur", "Mumbai", "Pune"],
    availableLanguages: res.availableLanguages || [],
    availableGenres: res.availableGenres || [],
    catalogSource: res.catalogSource || "LOCAL_FALLBACK",
    tmdbConfigured: Boolean(res.tmdbConfigured),
    tmdbFallbackNotice: res.tmdbFallbackNotice || null,
    attribution:
      res.attribution ||
      "This product uses the TMDB API but is not endorsed or certified by TMDB."
  };
}

export default function MoviesHomePage({
  city,
  onCityChange,
  onSelectMovie
}) {
  const [category, setCategory] = useState("NOW_SHOWING");
  const [language, setLanguage] = useState("ALL");
  const [genre, setGenre] = useState("ALL");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [page, setPage] = useState(1);

  const [catalog, setCatalog] = useState(() => {
    const cached = movieApi.peekCachedMoviesList({
      category: "NOW_SHOWING",
      language: "ALL",
      genre: "ALL",
      city,
      search: "",
      page: 1
    });
    return cached ? mapCatalogPayload(cached) : DEFAULT_CATALOG_STATE;
  });
  const [loading, setLoading] = useState(
    () =>
      !movieApi.peekCachedMoviesList({
        category: "NOW_SHOWING",
        language: "ALL",
        genre: "ALL",
        city,
        search: "",
        page: 1
      })
  );
  const [error, setError] = useState("");
  const [trailerMovie, setTrailerMovie] = useState(null);

  const loadMovies = useCallback(async () => {
    const queryParams = {
      category,
      language,
      genre,
      city,
      search: appliedSearch,
      page
    };
    const cached = movieApi.peekCachedMoviesList(queryParams);
    if (cached) {
      setCatalog(mapCatalogPayload(cached));
      setLoading(false);
      setError("");
      return;
    }

    setLoading(true);
    try {
      const res = await movieApi.listMovies(queryParams);
      setCatalog(mapCatalogPayload(res));
      setError("");
    } catch (err) {
      setError(err.message || "Failed to load movie catalog.");
    } finally {
      setLoading(false);
    }
  }, [category, language, genre, city, appliedSearch, page]);

  useEffect(() => {
    loadMovies();
  }, [loadMovies]);

  const handleCategoryChange = (tabId) => {
    setCategory(tabId);
    setPage(1);
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  const handleResetFilters = () => {
    setCategory("NOW_SHOWING");
    setLanguage("ALL");
    setGenre("ALL");
    setSearchInput("");
    setAppliedSearch("");
    setPage(1);
  };

  const spotlight = catalog.featured;

  return (
    <div className="space-y-6">
      {/* Hero Banner Section */}
      <section className="overflow-hidden rounded-3xl border border-[#E5E7F2] bg-white shadow-[0_12px_32px_rgba(23,26,59,0.06)]">
        <div className="relative bg-gradient-to-br from-white via-[#F8F9FF] to-[#F3F0FF] p-5 sm:p-8">
          <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
            {/* Left Copy + Search Controls */}
            <div className="space-y-5 lg:col-span-7">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DDD6FE] bg-[#F3F0FF] px-3 py-1 text-[11px] font-bold text-[#6035E8]">
                  <Clapperboard className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {error
                      ? "Catalog Connection Error"
                      : catalog.catalogSource === "TMDB"
                      ? "Live TMDB India Discovery • Demo Showtimes"
                      : catalog.catalogSource === "LOCAL_FALLBACK"
                      ? "Fallback Local Catalog • Simulated Cinemas"
                      : "Cinema Discovery • Simulated Showtimes"}
                  </span>
                </span>
              </div>

              <div>
                <h1 className="text-2xl font-extrabold tracking-tight text-[#171A3B] sm:text-4xl">
                  Book Movie Tickets in a{" "}
                  <span className="text-[#6035E8]">Few Clicks</span>
                </h1>
                <p className="mt-2 max-w-xl text-xs leading-relaxed text-[#6B7190] sm:text-sm">
                  Explore movies across Indian & international cinema, select local demo multiplex showtimes in{" "}
                  <strong className="text-[#171A3B]">{city}</strong>, and lock seats atomically.
                </p>
              </div>

              {/* Search & City Bar */}
              <form
                onSubmit={handleSearchSubmit}
                className="flex flex-col gap-2.5 rounded-2xl border border-[#E5E7F2] bg-white p-2.5 shadow-sm sm:flex-row sm:items-center"
              >
                <div className="flex items-center gap-2 rounded-xl border border-[#E5E7F2] bg-[#F8F9FF] px-3 py-2 sm:w-44">
                  <MapPin className="h-4 w-4 shrink-0 text-[#6035E8]" aria-hidden="true" />
                  <select
                    aria-label="Select City"
                    value={city}
                    onChange={(e) => {
                      onCityChange(e.target.value);
                      setPage(1);
                    }}
                    className="w-full bg-transparent text-xs font-bold text-[#171A3B] outline-none"
                  >
                    {catalog.availableCities.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-1 items-center gap-2 rounded-xl border border-[#E5E7F2] bg-[#F8F9FF] px-3 py-2">
                  <Search className="h-4 w-4 shrink-0 text-[#6B7190]" aria-hidden="true" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSearchInput(val);
                      if (!val.trim() && appliedSearch) {
                        setPage(1);
                        setAppliedSearch("");
                      }
                    }}
                    placeholder="Search movies, cinemas, genres or languages..."
                    aria-label="Search movies"
                    className="w-full bg-transparent text-xs font-medium text-[#171A3B] placeholder-[#6B7190] outline-none"
                  />
                </div>

                <button
                  type="submit"
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#6035E8] px-5 text-xs font-bold text-white shadow-sm transition hover:bg-[#4B25C9]"
                >
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Search</span>
                </button>
              </form>
            </div>

            {/* Right Illustration + Featured Movie Card */}
            <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2 lg:col-span-5">
              <div className="hidden overflow-hidden rounded-2xl border border-[#E5E7F2] bg-white p-2 sm:block">
                <img
                  src="/images/movie-hero-popcorn.jpg"
                  alt="Cinema popcorn and violet movie tickets illustration"
                  className="h-48 w-full rounded-xl object-cover"
                />
              </div>

              {spotlight && (
                <div className="rounded-2xl border border-[#E5E7F2] bg-white p-3.5 shadow-sm">
                  <div className="flex items-start gap-3">
                    <MoviePoster
                      src={spotlight.posterUrl}
                      title={spotlight.title}
                      eager
                      className="aspect-[2/3] w-20 shrink-0 rounded-xl border border-[#E5E7F2]"
                    />
                    <div className="min-w-0 flex-1">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#F3F0FF] px-2 py-0.5 text-[10px] font-bold text-[#6035E8]">
                        <Sparkles className="h-2.5 w-2.5" aria-hidden="true" /> Featured
                      </span>
                      <h2 className="mt-1 truncate text-sm font-extrabold text-[#171A3B]">
                        {spotlight.title}
                      </h2>
                      <p className="mt-0.5 truncate text-[11px] font-medium text-[#6B7190]">
                        {(spotlight.genres || []).slice(0, 2).join(", ")} • {spotlight.durationLabel}
                      </p>
                      <div className="mt-1.5 flex items-center gap-2 text-[11px] font-bold">
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[#B45309]">
                          <Star className="h-3 w-3 fill-[#F5B82E] text-[#F5B82E]" />
                          {Number(spotlight.rating || 0).toFixed(1)}
                        </span>
                        <span className="text-[#6B7190]">{spotlight.language}</span>
                      </div>
                    </div>
                  </div>

                  <p className="mt-2.5 line-clamp-2 text-[11px] leading-relaxed text-[#6B7190]">
                    {spotlight.overview}
                  </p>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectMovie(spotlight)}
                      className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#6035E8] px-3 text-xs font-bold text-white transition hover:bg-[#4B25C9]"
                    >
                      <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Book Tickets</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrailerMovie(spotlight)}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-[#E5E7F2] bg-[#F8F9FF] px-3 text-xs font-semibold text-[#171A3B] hover:bg-[#F3F0FF]"
                    >
                      <Play className="h-3.5 w-3.5 text-[#6035E8]" aria-hidden="true" />
                      <span>Trailer</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {catalog.tmdbFallbackNotice && (
        <div className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-[#B45309]">
          <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{catalog.tmdbFallbackNotice}</span>
        </div>
      )}

      {/* Discovery Filter Bar */}
      <section className="flex flex-col gap-3 rounded-2xl border border-[#E5E7F2] bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Movie Discovery Categories">
          {DISCOVERY_TABS.map((tab) => {
            const active = category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleCategoryChange(tab.id)}
                className={`min-h-[40px] rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                  active
                    ? "bg-[#6035E8] text-white shadow-sm"
                    : "border border-[#E5E7F2] bg-[#F8F9FF] text-[#6B7190] hover:bg-[#F3F0FF] hover:text-[#171A3B]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by language"
            value={language}
            onChange={(e) => {
              setLanguage(e.target.value);
              setPage(1);
            }}
            className="min-h-[40px] rounded-xl border border-[#E5E7F2] bg-[#F8F9FF] px-3 text-xs font-semibold text-[#171A3B] outline-none focus:border-[#6035E8]"
          >
            <option value="ALL">All Languages</option>
            {catalog.availableLanguages.map((lang) => (
              <option key={lang} value={lang}>
                {lang}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by genre"
            value={genre}
            onChange={(e) => {
              setGenre(e.target.value);
              setPage(1);
            }}
            className="min-h-[40px] rounded-xl border border-[#E5E7F2] bg-[#F8F9FF] px-3 text-xs font-semibold text-[#171A3B] outline-none focus:border-[#6035E8]"
          >
            <option value="ALL">All Genres</option>
            {catalog.availableGenres.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>

          {(category !== "NOW_SHOWING" ||
            language !== "ALL" ||
            genre !== "ALL" ||
            appliedSearch ||
            page > 1) && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#E5E7F2] bg-white px-3 text-xs font-semibold text-[#6035E8] hover:bg-[#F3F0FF]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </section>

      {/* Results Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div>
          <h2 className="text-lg font-extrabold text-[#171A3B]">
            {appliedSearch
              ? `Results for "${appliedSearch}" in ${city}`
              : `${DISCOVERY_TABS.find((t) => t.id === category)?.label || "Movies"} in ${city}`}
          </h2>
          <p className="text-xs text-[#6B7190]">
            {error
              ? "Movie catalog could not be loaded from backend."
              : `Showing ${catalog.movies.length} of ${catalog.totalResults} result(s) (Page ${catalog.page} of ${catalog.totalPages}) • ${
                  catalog.catalogSource === "TMDB"
                    ? "TMDB Catalog"
                    : catalog.catalogSource === "LOCAL_FALLBACK"
                    ? "Seeded Fallback Catalog"
                    : "Loading Catalog..."
                }`}
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-[#E5484D]"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={loadMovies}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-red-300 bg-white px-3 text-xs font-bold text-[#E5484D] hover:bg-red-100"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Movies Poster Grid */}
      {loading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {[1, 2, 3, 4, 5].map((idx) => (
            <div
              key={idx}
              className="h-80 animate-pulse rounded-2xl border border-[#E5E7F2] bg-white p-3"
            />
          ))}
        </div>
      ) : catalog.movies.length === 0 ? (
        <div className="rounded-2xl border border-[#E5E7F2] bg-white p-10 text-center shadow-sm">
          <p className="text-base font-extrabold text-[#171A3B]">No matching movies found</p>
          <p className="mt-1 text-xs text-[#6B7190]">
            Try clearing your search keyword, switching languages, or returning to Page 1.
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="mt-4 inline-flex min-h-[42px] items-center rounded-xl bg-[#6035E8] px-5 text-xs font-bold text-white hover:bg-[#4B25C9]"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {catalog.movies.map((movie, idx) => {
            const isUpcoming =
              movie.categories?.includes("UPCOMING") && !movie.categories?.includes("NOW_SHOWING");
            return (
              <article
                key={movie.slug}
                onMouseEnter={() => movieApi.prefetchMovieDetails(movie.slug, { city })}
                className="group flex flex-col overflow-hidden rounded-2xl border border-[#E5E7F2] bg-white shadow-sm transition hover:-translate-y-0.5 hover:border-[#6035E8]/40 hover:shadow-[0_12px_28px_rgba(96,53,232,0.12)]"
              >
                <button
                  type="button"
                  onClick={() => onSelectMovie(movie)}
                  onFocus={() => movieApi.prefetchMovieDetails(movie.slug, { city })}
                  className="relative w-full overflow-hidden text-left"
                >
                  <MoviePoster
                    src={movie.posterUrl}
                    title={movie.title}
                    eager={idx < 5}
                    className="aspect-[2/3] w-full transition duration-300 group-hover:scale-[1.02]"
                  />
                  <div className="absolute left-2.5 top-2.5 flex items-center gap-1 rounded-full bg-[#171A3B]/85 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur-sm">
                    <span>{movie.certification || "UA"}</span>
                  </div>
                  <div className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-white/95 px-2 py-0.5 text-[11px] font-extrabold text-[#171A3B] shadow">
                    <Star className="h-3 w-3 fill-[#F5B82E] text-[#F5B82E]" aria-hidden="true" />
                    <span>{Number(movie.rating || 0).toFixed(1)}</span>
                  </div>
                </button>

                <div className="flex flex-1 flex-col justify-between p-3.5">
                  <div>
                    <h3 className="line-clamp-1 text-sm font-extrabold text-[#171A3B]">
                      {movie.title}
                    </h3>
                    <p className="mt-0.5 line-clamp-1 text-[11px] font-medium text-[#6B7190]">
                      {(movie.genres || []).slice(0, 2).join(" • ")}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#6B7190]">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {movie.durationLabel}
                      </span>
                      <span>•</span>
                      <span className="font-semibold text-[#171A3B]">{movie.language}</span>
                    </div>
                  </div>

                  <div className="mt-3 space-y-2">
                    <div className="flex items-center justify-between text-[10px] font-bold">
                      <span
                        className={`rounded-full px-2 py-0.5 ${
                          isUpcoming
                            ? "bg-[#F3F0FF] text-[#6035E8]"
                            : "bg-emerald-50 text-[#21A366]"
                        }`}
                      >
                        {isUpcoming ? "Advance Open" : "Tickets Open"}
                      </span>
                      <span className="text-[#6B7190]">{movie.releaseYear}</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectMovie(movie)}
                      className="min-h-[38px] w-full rounded-xl bg-[#6035E8] text-xs font-bold text-white transition hover:bg-[#4B25C9]"
                    >
                      Book Tickets
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Pagination Bar */}
      {catalog.totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1 sm:gap-3">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#E5E7F2] bg-white px-3 text-xs font-bold text-[#171A3B] shadow-sm hover:bg-[#F3F0FF] disabled:opacity-45 sm:px-4"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>Previous</span>
          </button>

          <span className="rounded-xl bg-white px-3 py-2 text-xs font-bold text-[#6035E8] ring-1 ring-[#E5E7F2] sm:px-4">
            Page {catalog.page} of {catalog.totalPages}
          </span>

          <button
            type="button"
            disabled={page >= catalog.totalPages || loading}
            onClick={() => setPage((p) => Math.min(catalog.totalPages, p + 1))}
            className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#E5E7F2] bg-white px-3 text-xs font-bold text-[#171A3B] shadow-sm hover:bg-[#F3F0FF] disabled:opacity-45 sm:px-4"
          >
            <span>Next</span>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* TMDB Official Attribution & Data Boundary Notice */}
      <footer className="rounded-2xl border border-[#E5E7F2] bg-white p-4 shadow-sm sm:flex sm:items-center sm:justify-between sm:gap-4">
        <div className="flex items-center gap-3">
          <div className="inline-flex shrink-0 items-center rounded-xl bg-[#032541] px-3 py-1.5 text-[11px] font-extrabold tracking-wider text-[#01B4E4]">
            TMDB
          </div>
          <div className="text-xs text-[#6B7190]">
            <p className="font-bold text-[#171A3B]">{catalog.attribution}</p>
            <p className="mt-0.5 text-[11px]">
              Movie metadata and official posters come from TMDB when configured (or our local fallback catalog offline). All multiplex showtimes, seat availability, locks, payments, and e-tickets are simulated inside TatkalEngine&apos;s own MongoDB database.
            </p>
          </div>
        </div>
      </footer>

      <TrailerModal
        movie={trailerMovie}
        isOpen={Boolean(trailerMovie)}
        onClose={() => setTrailerMovie(null)}
      />
    </div>
  );
}
