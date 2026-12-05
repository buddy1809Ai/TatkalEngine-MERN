import { useState, useEffect } from "react";
import { X, ExternalLink, Film, Star, Clock } from "lucide-react";

export default function TrailerModal({ movie, isOpen, onClose }) {
  const [backdropFailed, setBackdropFailed] = useState(false);
  const backdropSrc = movie?.backdropUrl || movie?.posterUrl || "";

  useEffect(() => {
    setBackdropFailed(false);
  }, [backdropSrc, isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !movie) return null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#171A3B]/55 p-3 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trailer-modal-title"
    >
      <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#E5E7F2] bg-white shadow-2xl">
        <div className="relative h-56 w-full overflow-hidden bg-[#171A3B] sm:h-64">
          {backdropSrc && !backdropFailed && (
            <img
              src={backdropSrc}
              alt={`${movie.title} backdrop`}
              loading="lazy"
              onError={() => setBackdropFailed(true)}
              className="h-full w-full object-cover opacity-80"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#171A3B] via-[#171A3B]/45 to-transparent" />

          <button
            type="button"
            onClick={onClose}
            aria-label="Close trailer modal"
            className="absolute right-3 top-3 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-[#171A3B] shadow hover:bg-white"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="absolute bottom-4 left-5 right-5 flex items-end justify-between gap-4 text-white">
            <div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#6035E8] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide">
                <Film className="h-3 w-3" aria-hidden="true" /> Trailer Preview
              </span>
              <h2 id="trailer-modal-title" className="mt-1.5 text-xl font-extrabold sm:text-2xl">
                {movie.title}
              </h2>
            </div>
            <div className="hidden shrink-0 items-center gap-2 text-xs font-semibold sm:flex">
              <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1">
                <Star className="h-3.5 w-3.5 fill-[#F5B82E] text-[#F5B82E]" />
                {Number(movie.rating || 8).toFixed(1)}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1">
                <Clock className="h-3.5 w-3.5" />
                {movie.durationLabel}
              </span>
            </div>
          </div>
        </div>

        <div className="space-y-4 p-5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7190]">
            <span className="rounded-lg bg-[#F3F0FF] px-2.5 py-1 font-semibold text-[#6035E8]">
              {movie.language}
            </span>
            <span>{(movie.genres || []).join(" • ")}</span>
            <span>•</span>
            <span>{movie.certification || "UA"}</span>
            {movie.releaseDate && (
              <>
                <span>•</span>
                <span>Release: {movie.releaseDate}</span>
              </>
            )}
          </div>

          <p className="text-sm leading-relaxed text-[#171A3B]">{movie.overview}</p>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E7F2] bg-[#F8F9FF] p-3.5 text-xs">
            <span className="text-[#6B7190]">
              Watch the official theatrical trailer search in a separate tab (keeps your selected movie active here).
            </span>
            <div className="flex items-center gap-2">
              {movie.trailerUrl && (
                <a
                  href={movie.trailerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#6035E8] px-4 text-xs font-bold text-white transition hover:bg-[#4B25C9]"
                >
                  <span>Open Trailer</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] rounded-xl border border-[#E5E7F2] bg-white px-4 text-xs font-semibold text-[#171A3B] hover:bg-[#F3F0FF]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
