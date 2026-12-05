import { useState, useEffect, useCallback } from "react";
import {
  ArrowLeft,
  Star,
  Clock,
  Calendar,
  MapPin,
  Play,
  Heart,
  Sparkles,
  CheckCircle2,
  Users
} from "lucide-react";
import * as movieApi from "../../services/movieApi";
import MoviePoster from "./MoviePoster";
import TrailerModal from "./TrailerModal";

function formatDatePill(isoDate) {
  const dt = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(dt.getTime())) {
    return { dayName: "SHOW", dayNum: isoDate, month: "" };
  }
  return {
    dayName: dt.toLocaleDateString("en-IN", { weekday: "short" }).toUpperCase(),
    dayNum: String(dt.getDate()).padStart(2, "0"),
    month: dt.toLocaleDateString("en-IN", { month: "short" }).toUpperCase()
  };
}

export default function MovieDetailsPage({
  movieSlug,
  city,
  onCityChange,
  initialDate = "",
  onDateChange,
  onBackToMovies,
  onSelectShow
}) {
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [detailTab, setDetailTab] = useState("SHOWTIMES");
  const [watchlisted, setWatchlisted] = useState(false);
  const [trailerOpen, setTrailerOpen] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);

  const [payload, setPayload] = useState(() =>
    movieApi.peekCachedMovieDetails(movieSlug, { city, dateIso: initialDate })
  );
  const [loading, setLoading] = useState(
    () => !movieApi.peekCachedMovieDetails(movieSlug, { city, dateIso: initialDate })
  );
  const [error, setError] = useState("");

  useEffect(() => {
    setBackdropFailed(false);
  }, [movieSlug]);

  const loadMovieDetails = useCallback(async () => {
    if (!movieSlug) return;
    const cached = movieApi.peekCachedMovieDetails(movieSlug, {
      city,
      dateIso: selectedDate
    });
    if (cached) {
      setPayload(cached);
      setLoading(false);
      setError("");
      return;
    }

    setLoading(true);
    try {
      const res = await movieApi.getMovieDetails(movieSlug, {
        city,
        dateIso: selectedDate
      });
      setPayload(res);
      if (res.selectedDate && res.selectedDate !== selectedDate) {
        onDateChange?.(res.selectedDate);
      }
      setError("");
    } catch (err) {
      setError(err.message || "Failed to load movie showtimes.");
    } finally {
      setLoading(false);
    }
  }, [movieSlug, city, selectedDate]);

  useEffect(() => {
    loadMovieDetails();
  }, [loadMovieDetails]);

  if (loading && !payload) {
    return (
      <div className="space-y-4">
        <div className="h-64 animate-pulse rounded-3xl border border-[#E5E7F2] bg-white p-6" />
        <div className="h-44 animate-pulse rounded-2xl border border-[#E5E7F2] bg-white p-6" />
      </div>
    );
  }

  if (error || !payload?.movie) {
    return (
      <div role="alert" className="rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm">
        <p className="text-sm font-bold text-[#E5484D]">{error || "Movie not found."}</p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={loadMovieDetails}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#E5E7F2] bg-[#F8F9FF] px-4 text-xs font-bold text-[#171A3B] hover:bg-[#F3F0FF]"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={onBackToMovies}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#6035E8] px-5 text-xs font-bold text-white hover:bg-[#4B25C9]"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Movies
          </button>
        </div>
      </div>
    );
  }

  const { movie, cinemas = [], availableDates = [], availableCities = ["Nagpur"] } = payload;

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBackToMovies}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E5E7F2] bg-white px-3.5 text-xs font-bold text-[#171A3B] shadow-sm transition hover:bg-[#F3F0FF] hover:text-[#6035E8]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to All Movies</span>
        </button>

        <div className="flex items-center gap-2 rounded-xl border border-[#E5E7F2] bg-white px-3 py-1.5 text-xs font-bold text-[#171A3B]">
          <MapPin className="h-3.5 w-3.5 text-[#6035E8]" aria-hidden="true" />
          <select
            aria-label="City selector"
            value={city}
            onChange={(e) => onCityChange(e.target.value)}
            className="bg-transparent text-xs font-bold text-[#171A3B] outline-none"
          >
            {availableCities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Hero Selected Movie Card */}
      <section className="relative overflow-hidden rounded-3xl border border-[#E5E7F2] bg-white shadow-[0_12px_32px_rgba(23,26,59,0.06)]">
        <div className="pointer-events-none absolute inset-0">
          {(movie.backdropUrl || movie.posterUrl) && !backdropFailed && (
            <img
              src={movie.backdropUrl || movie.posterUrl}
              alt=""
              loading="lazy"
              onError={() => setBackdropFailed(true)}
              className="h-full w-full object-cover opacity-20"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-r from-white via-white/95 to-[#F3F0FF]/85" />
        </div>

        <div className="relative z-10 flex flex-col gap-6 p-5 sm:flex-row sm:items-center sm:p-7">
          <MoviePoster
            src={movie.posterUrl}
            title={movie.title}
            eager
            className="mx-auto aspect-[2/3] w-40 shrink-0 rounded-2xl border border-[#E5E7F2] shadow-lg sm:mx-0 sm:w-44"
          />

          <div className="flex-1 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-extrabold text-[#B45309]">
                <Star className="h-3.5 w-3.5 fill-[#F5B82E] text-[#F5B82E]" aria-hidden="true" />
                {Number(movie.rating || 8).toFixed(1)}/10 ({movie.voteCountLabel || "12K"} Votes)
              </span>
              <span className="rounded-full bg-[#F3F0FF] px-2.5 py-1 text-xs font-bold text-[#6035E8]">
                {movie.language}
              </span>
              <span className="rounded-full border border-[#E5E7F2] bg-white px-2.5 py-1 text-xs font-semibold text-[#171A3B]">
                {movie.certification || "UA"}
              </span>
            </div>

            <h1 className="text-2xl font-extrabold tracking-tight text-[#171A3B] sm:text-3xl">
              {movie.title}
            </h1>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-[#6B7190]">
              <span>{(movie.genres || []).join(", ")}</span>
              <span>•</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 text-[#6035E8]" aria-hidden="true" />
                {movie.durationLabel}
              </span>
              {movie.releaseDate && (
                <>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5 text-[#6035E8]" aria-hidden="true" />
                    Release: {movie.releaseDate}
                  </span>
                </>
              )}
            </div>

            <p className="max-w-3xl text-xs leading-relaxed text-[#171A3B] sm:text-sm">
              {movie.overview}
            </p>

            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setTrailerOpen(true)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#6035E8] px-5 text-xs font-bold text-white shadow-sm transition hover:bg-[#4B25C9]"
              >
                <Play className="h-3.5 w-3.5 fill-white" aria-hidden="true" />
                <span>Watch Trailer</span>
              </button>

              <button
                type="button"
                onClick={() => setWatchlisted((prev) => !prev)}
                className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-4 text-xs font-bold transition ${
                  watchlisted
                    ? "border-[#6035E8] bg-[#F3F0FF] text-[#6035E8]"
                    : "border-[#E5E7F2] bg-white text-[#171A3B] hover:bg-[#F8F9FF]"
                }`}
              >
                <Heart
                  className={`h-3.5 w-3.5 ${watchlisted ? "fill-[#6035E8] text-[#6035E8]" : ""}`}
                  aria-hidden="true"
                />
                <span>{watchlisted ? "Added to Watchlist" : "Add to Watchlist"}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#E5E7F2] pb-2">
        {[
          { id: "SHOWTIMES", label: "Showtimes & Cinemas" },
          { id: "ABOUT", label: "About the Film" },
          { id: "CAST", label: "Cast & Crew" }
        ].map((tab) => {
          const active = detailTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setDetailTab(tab.id)}
              className={`min-h-[40px] rounded-xl px-4 text-xs font-bold transition ${
                active
                  ? "bg-[#6035E8] text-white"
                  : "text-[#6B7190] hover:bg-white hover:text-[#171A3B]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {detailTab === "ABOUT" ? (
        <section className="rounded-2xl border border-[#E5E7F2] bg-white p-6 shadow-sm">
          <h2 className="text-base font-extrabold text-[#171A3B]">About {movie.title}</h2>
          {movie.tagline && (
            <p className="mt-1 text-xs font-semibold italic text-[#6035E8]">"{movie.tagline}"</p>
          )}
          <p className="mt-3 text-sm leading-relaxed text-[#6B7190]">{movie.overview}</p>
          <div className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div className="rounded-xl border border-[#E5E7F2] bg-[#F8F9FF] p-3">
              <div className="text-[#6B7190]">Language</div>
              <div className="mt-0.5 font-bold text-[#171A3B]">{movie.language}</div>
            </div>
            <div className="rounded-xl border border-[#E5E7F2] bg-[#F8F9FF] p-3">
              <div className="text-[#6B7190]">Duration</div>
              <div className="mt-0.5 font-bold text-[#171A3B]">{movie.durationLabel}</div>
            </div>
            <div className="rounded-xl border border-[#E5E7F2] bg-[#F8F9FF] p-3">
              <div className="text-[#6B7190]">Certification</div>
              <div className="mt-0.5 font-bold text-[#171A3B]">{movie.certification || "UA"}</div>
            </div>
            <div className="rounded-xl border border-[#E5E7F2] bg-[#F8F9FF] p-3">
              <div className="text-[#6B7190]">Catalog Source</div>
              <div className="mt-0.5 font-bold text-[#6035E8]">
                {movie.source === "TMDB" ? "TMDB Metadata" : "Demo Curated"}
              </div>
            </div>
          </div>

          {movie.galleryImages?.length > 0 && (
            <div className="mt-5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B7190]">
                Official Stills
              </h3>
              <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {movie.galleryImages.slice(0, 3).map((url, idx) => (
                  <img
                    key={`${url}-${idx}`}
                    src={url}
                    alt={`${movie.title} still ${idx + 1}`}
                    loading="lazy"
                    className="aspect-video w-full rounded-xl border border-[#E5E7F2] object-cover"
                  />
                ))}
              </div>
            </div>
          )}
        </section>
      ) : detailTab === "CAST" ? (
        <section className="rounded-2xl border border-[#E5E7F2] bg-white p-6 shadow-sm">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-[#171A3B]">
            <Users className="h-4 w-4 text-[#6035E8]" /> Cast & Credits
          </h2>
          {movie.cast?.length ? (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
              {movie.cast.map((member) => (
                <div
                  key={`${member.name}-${member.role}`}
                  className="flex items-center gap-3 rounded-xl border border-[#E5E7F2] bg-[#F8F9FF] p-3.5"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#6035E8] text-xs font-extrabold text-white">
                    {member.name.charAt(0)}
                  </div>
                  <div>
                    <div className="text-xs font-extrabold text-[#171A3B]">{member.name}</div>
                    <div className="text-[11px] text-[#6B7190]">as {member.role}</div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-xs text-[#6B7190]">
              Featured theatrical release starring ensemble cast. Switch to Showtimes to select your cinema.
            </p>
          )}
        </section>
      ) : (
        <div className="space-y-4">
          {/* Date Selector + Legend */}
          <div className="flex flex-col gap-3 rounded-2xl border border-[#E5E7F2] bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
              {availableDates.map((iso) => {
                const pill = formatDatePill(iso);
                const effectiveSelectedDate = selectedDate || payload?.selectedDate || "";
                const active = effectiveSelectedDate === iso;
                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => {
                      setSelectedDate(iso);
                      onDateChange?.(iso);
                    }}
                    className={`flex min-w-[66px] flex-col items-center rounded-xl border px-3 py-2 text-center transition ${
                      active
                        ? "border-[#6035E8] bg-[#6035E8] text-white shadow-sm"
                        : "border-[#E5E7F2] bg-[#F8F9FF] text-[#171A3B] hover:border-[#6035E8]/40 hover:bg-[#F3F0FF]"
                    }`}
                  >
                    <span
                      className={`text-[10px] font-bold ${
                        active ? "text-white/85" : "text-[#6B7190]"
                      }`}
                    >
                      {pill.dayName}
                    </span>
                    <span className="text-base font-extrabold leading-tight">{pill.dayNum}</span>
                    <span
                      className={`text-[10px] font-bold ${
                        active ? "text-white/85" : "text-[#6B7190]"
                      }`}
                    >
                      {pill.month}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-[#6B7190]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#21A366]" /> Available
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#F5B82E]" /> Filling Fast
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#C8CBD6]" /> Sold Out
              </span>
            </div>
          </div>

          {/* Cinema & Showtime Cards */}
          {cinemas.length === 0 ? (
            <div className="rounded-2xl border border-[#E5E7F2] bg-white p-8 text-center text-xs text-[#6B7190]">
              No demo shows found for {city} on {selectedDate}. Try choosing another date or city above.
            </div>
          ) : (
            <div className="space-y-4">
              {cinemas.map((cinema) => (
                <article
                  key={cinema.id}
                  className="rounded-2xl border border-[#E5E7F2] bg-white p-5 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#F3F0FF] pb-3.5">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-extrabold text-[#171A3B]">{cinema.name}</h3>
                        <span className="rounded-full bg-[#F3F0FF] px-2.5 py-0.5 text-[10px] font-bold text-[#6035E8]">
                          Demo Schedule
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#6B7190]">
                        {cinema.areaAddress} • {cinema.distanceKm} km away
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {(cinema.supportedFormats || []).map((fmt) => (
                        <span
                          key={fmt}
                          className="rounded-lg border border-[#E5E7F2] bg-[#F8F9FF] px-2 py-0.5 text-[10px] font-bold text-[#171A3B]"
                        >
                          {fmt}
                        </span>
                      ))}
                      {(cinema.amenities || []).slice(0, 2).map((am) => (
                        <span
                          key={am}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-[#21A366]"
                        >
                          <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                          {am}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2.5">
                    {cinema.shows.map((show) => {
                      const soldOut = show.status === "SOLD_OUT" || show.availableSeats === 0;
                      const fillingFast = show.status === "FILLING_FAST";
                      const minPrice = Math.min(
                        ...(show.seatTiers || []).map((t) => Number(t.priceInr || 220))
                      );

                      return (
                        <button
                          key={show.id}
                          type="button"
                          disabled={soldOut}
                          onClick={() => onSelectShow({ movie, cinema, show })}
                          className={`group flex min-w-[132px] flex-col items-start rounded-xl border px-3.5 py-2.5 text-left transition ${
                            soldOut
                              ? "cursor-not-allowed border-[#E5E7F2] bg-[#F1F3F9] opacity-60"
                              : fillingFast
                              ? "border-amber-300 bg-amber-50/40 hover:border-[#6035E8] hover:bg-[#F3F0FF]"
                              : "border-[#E5E7F2] bg-[#F8F9FF] hover:border-[#6035E8] hover:bg-[#F3F0FF]"
                          }`}
                        >
                          <div className="flex w-full items-center justify-between gap-2">
                            <span
                              className={`text-sm font-extrabold ${
                                soldOut
                                  ? "text-[#6B7190]"
                                  : "text-[#21A366] group-hover:text-[#6035E8]"
                              }`}
                            >
                              {show.showtime}
                            </span>
                            <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-[#171A3B] ring-1 ring-[#E5E7F2]">
                              {show.format}
                            </span>
                          </div>
                          <div className="mt-1 flex w-full items-center justify-between gap-2 text-[10px] font-semibold text-[#6B7190]">
                            <span>{show.language}</span>
                            <span className="font-mono text-[#171A3B]">₹{minPrice}+</span>
                          </div>
                          <div className="mt-1 text-[10px] font-medium text-[#6B7190]">
                            {soldOut
                              ? "Sold Out"
                              : `${show.availableSeats}/${show.totalSeats} open`}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </article>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E7F2] bg-white px-4 py-2.5 text-[11px] text-[#6B7190]">
            <span className="inline-flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#6035E8]" aria-hidden="true" />
              <span>
                Demo cinema showtimes for educational simulation — seat holds & tickets run on TatkalEngine&apos;s MongoDB inventory.
              </span>
            </span>
            <span className="font-semibold text-[#171A3B]">
              {payload.attribution || "This product uses the TMDB API but is not endorsed or certified by TMDB."}
            </span>
          </div>
        </div>
      )}

      <TrailerModal
        movie={movie}
        isOpen={trailerOpen}
        onClose={() => setTrailerOpen(false)}
      />
    </div>
  );
}
